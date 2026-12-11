-- =============================================================================
-- Bull Bets · Migración 1/3 · Esquema, restricciones, índices y triggers
-- =============================================================================
-- Principios:
--   * Importes SIEMPRE en centavos (integer/bigint). Bs 100 = 10000.
--   * El saldo de un participante NO se guarda: es la suma de su libro de
--     movimientos (public.transactions), que es de solo inserción.
--   * Apuestas y movimientos son inmutables (triggers).
--   * El evento opera exclusivamente en modo DEMO (restricción CHECK).
--   * Cada ronda tiene varios MERCADOS (tipos de apuesta): uno de tiempo y hasta
--     cinco especiales de Sí/No. Cada mercado tiene su propio pozo, que se
--     reparte entre las apuestas acertadas en proporción al monto apostado.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;

-- Esquema privado: secretos y funciones internas. No se expone por la API.
create schema if not exists private;
revoke all on schema private from public;
comment on schema private is 'Bull Bets: credenciales, sesiones y funciones internas. Nunca expuesto por PostgREST.';

-- -----------------------------------------------------------------------------
-- events: un único evento por proyecto
-- -----------------------------------------------------------------------------
create table public.events (
  id                       uuid primary key default gen_random_uuid(),
  name                     text not null,
  status                   text not null default 'ACTIVE',
  mode                     text not null default 'DEMO',
  currency                 text not null default 'BOB',
  minimum_bet              integer not null default 500,
  initial_balance          integer not null default 10000,
  -- Si está abierto, cada persona puede registrarse sola escribiendo su nombre.
  registration_open        boolean not null default true,
  created_at               timestamptz not null default now(),

  constraint events_name_length check (char_length(btrim(name)) between 1 and 80),
  constraint events_status_valid check (status in ('ACTIVE', 'FINISHED')),
  -- El dinero real está bloqueado a nivel de base de datos.
  constraint events_demo_only check (mode = 'DEMO'),
  constraint events_currency_bob check (currency = 'BOB'),
  -- Apuesta mínima de Bs 5 (500 centavos) como piso absoluto.
  constraint events_minimum_bet_floor check (minimum_bet >= 500),
  constraint events_initial_balance_range check (initial_balance between 500 and 100000000),
  constraint events_minimum_bet_affordable check (minimum_bet <= initial_balance)
);
comment on table public.events is 'Evento único de Bull Bets. mode=DEMO: créditos simulados, sin dinero real.';

-- Garantiza que solo exista un evento.
create unique index events_single_event on public.events ((true));

-- -----------------------------------------------------------------------------
-- players: participantes (sin registro tradicional; acceso por enlace/QR)
-- -----------------------------------------------------------------------------
create table public.players (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete restrict,
  name        text not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),

  constraint players_name_length check (char_length(btrim(name)) between 1 and 40)
);
create unique index players_event_name_unique on public.players (event_id, lower(btrim(name)));
create index players_event_idx on public.players (event_id);

-- Hash SHA-256 del token de acceso personal. Tabla privada.
create table private.player_credentials (
  player_id   uuid primary key references public.players (id) on delete cascade,
  token_hash  bytea not null unique,
  created_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Administración: contraseña (bcrypt), sesiones y control de intentos
-- -----------------------------------------------------------------------------
create table private.admin_credentials (
  event_id       uuid primary key references public.events (id) on delete cascade,
  password_hash  text not null,
  updated_at     timestamptz not null default now()
);

create table private.admin_sessions (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  token_hash  bytea not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  revoked_at  timestamptz
);
create index admin_sessions_event_idx on private.admin_sessions (event_id);

create table private.admin_login_attempts (
  id            bigint generated always as identity primary key,
  client_key    text not null,
  succeeded     boolean not null,
  attempted_at  timestamptz not null default now()
);
create index admin_login_attempts_lookup_idx on private.admin_login_attempts (client_key, attempted_at);
create index admin_login_attempts_time_idx on private.admin_login_attempts (attempted_at);

-- -----------------------------------------------------------------------------
-- rounds: una ronda por cada persona que sube al toro
-- -----------------------------------------------------------------------------
create table public.rounds (
  id                 uuid primary key default gen_random_uuid(),
  event_id           uuid not null references public.events (id) on delete restrict,
  round_number       integer not null,
  rider_player_id    uuid references public.players (id) on delete restrict,
  rider_name         text not null,
  status             text not null default 'PENDING',
  duration_seconds   numeric(6, 2),
  cancel_reason      text,
  created_at         timestamptz not null default now(),
  betting_opened_at  timestamptz,
  betting_closed_at  timestamptz,
  finished_at        timestamptz,
  cancelled_at       timestamptz,

  constraint rounds_number_positive check (round_number > 0),
  constraint rounds_number_unique unique (event_id, round_number),
  constraint rounds_rider_name_length check (char_length(btrim(rider_name)) between 1 and 40),
  constraint rounds_status_valid check (status in ('PENDING', 'OPEN', 'CLOSED', 'FINISHED', 'CANCELLED')),
  constraint rounds_duration_range check (duration_seconds is null or (duration_seconds >= 0 and duration_seconds < 10000)),
  -- Coherencia entre estado y marcas de tiempo.
  constraint rounds_opened_consistency check (status in ('PENDING', 'CANCELLED') or betting_opened_at is not null),
  constraint rounds_closed_consistency check (status not in ('CLOSED', 'FINISHED') or betting_closed_at is not null),
  constraint rounds_finished_consistency check (
    (status = 'FINISHED') = (finished_at is not null and duration_seconds is not null)
  ),
  constraint rounds_cancelled_consistency check (
    (status = 'CANCELLED') = (cancelled_at is not null and cancel_reason is not null)
  )
);
-- Solo una ronda puede tener las apuestas abiertas a la vez.
create unique index rounds_single_open on public.rounds (event_id) where status = 'OPEN';
create index rounds_rider_idx on public.rounds (rider_player_id);

-- -----------------------------------------------------------------------------
-- markets: tipos de apuesta de cada ronda, cada uno con su propio pozo
--   TIME:    «¿Cuánto aguantará?». Exactamente uno por ronda.
--   SPECIAL: pregunta de Sí/No («¿Pierde el sombrero?»). Hasta cinco por ronda.
-- -----------------------------------------------------------------------------
create table public.markets (
  id          uuid primary key default gen_random_uuid(),
  round_id    uuid not null references public.rounds (id) on delete restrict,
  kind        text not null,
  question    text not null,
  position    smallint not null,
  created_at  timestamptz not null default now(),

  constraint markets_round_id_unique unique (round_id, id),
  constraint markets_kind_valid check (kind in ('TIME', 'SPECIAL')),
  constraint markets_question_length check (char_length(btrim(question)) between 1 and 80)
);
create unique index markets_one_time_per_round on public.markets (round_id) where kind = 'TIME';
create index markets_round_idx on public.markets (round_id, position);

-- -----------------------------------------------------------------------------
-- betting_options: opciones de cada mercado
--   TIME_RANGE: intervalo semiabierto [minimum_seconds, maximum_seconds)
--               maximum_seconds NULL = sin límite superior. No se solapan.
--   YES / NO:   los dos lados de una apuesta especial.
-- -----------------------------------------------------------------------------
create table public.betting_options (
  id               uuid primary key default gen_random_uuid(),
  round_id         uuid not null references public.rounds (id) on delete restrict,
  market_id        uuid not null,
  kind             text not null,
  label            text not null,
  minimum_seconds  numeric(6, 2),
  maximum_seconds  numeric(6, 2),
  position         smallint not null,
  is_winner        boolean,
  created_at       timestamptz not null default now(),

  constraint betting_options_round_id_unique unique (round_id, id),
  -- El mercado debe pertenecer a la misma ronda que la opción.
  constraint betting_options_market_in_round foreign key (round_id, market_id)
    references public.markets (round_id, id) on delete restrict,
  constraint betting_options_kind_valid check (kind in ('TIME_RANGE', 'YES', 'NO')),
  constraint betting_options_label_length check (char_length(btrim(label)) between 1 and 80),
  constraint betting_options_bounds check (
    (kind = 'TIME_RANGE'
      and minimum_seconds is not null
      and minimum_seconds >= 0
      and (maximum_seconds is null or maximum_seconds > minimum_seconds))
    or
    (kind in ('YES', 'NO') and minimum_seconds is null and maximum_seconds is null)
  ),
  -- Ningún resultado puede pertenecer a dos categorías de tiempo.
  constraint betting_options_no_overlap exclude using gist (
    round_id with =,
    numrange(minimum_seconds, maximum_seconds, '[)') with &&
  ) where (kind = 'TIME_RANGE')
);
create index betting_options_round_idx on public.betting_options (round_id, position);
create index betting_options_market_idx on public.betting_options (market_id, position);
-- Una apuesta especial tiene exactamente un lado «Sí» y un lado «No».
create unique index betting_options_one_side_per_market on public.betting_options (market_id, kind)
  where kind in ('YES', 'NO');

-- -----------------------------------------------------------------------------
-- bets: apuestas confirmadas (inmutables salvo el estado de liquidación)
-- -----------------------------------------------------------------------------
create table public.bets (
  id                 uuid primary key default gen_random_uuid(),
  sequence_number    bigint generated always as identity,
  round_id           uuid not null references public.rounds (id) on delete restrict,
  player_id          uuid not null references public.players (id) on delete restrict,
  betting_option_id  uuid not null,
  amount             integer not null,
  status             text not null default 'PLACED',
  idempotency_key    uuid not null,
  -- Hora de confirmación generada por el servidor (nunca por el dispositivo).
  created_at         timestamptz not null default clock_timestamp(),

  constraint bets_sequence_unique unique (sequence_number),
  -- La opción debe pertenecer a la misma ronda que la apuesta.
  constraint bets_option_in_round foreign key (round_id, betting_option_id)
    references public.betting_options (round_id, id) on delete restrict,
  constraint bets_amount_floor check (amount >= 500),
  constraint bets_status_valid check (status in ('PLACED', 'CORRECT', 'WRONG', 'REFUNDED')),
  -- Un reintento con la misma clave nunca crea una segunda apuesta.
  constraint bets_idempotency_unique unique (player_id, idempotency_key)
);
create index bets_round_order_idx on public.bets (round_id, created_at, sequence_number);
create index bets_player_idx on public.bets (player_id);
create index bets_option_idx on public.bets (betting_option_id);

-- -----------------------------------------------------------------------------
-- transactions: libro de movimientos (única fuente de verdad del saldo)
-- -----------------------------------------------------------------------------
create table public.transactions (
  id               uuid primary key default gen_random_uuid(),
  sequence_number  bigint generated always as identity,
  player_id        uuid not null references public.players (id) on delete restrict,
  round_id         uuid references public.rounds (id) on delete restrict,
  market_id        uuid references public.markets (id) on delete restrict,
  bet_id           uuid references public.bets (id) on delete restrict,
  type             text not null,
  amount           integer not null,
  description      text not null,
  created_at       timestamptz not null default clock_timestamp(),

  constraint transactions_sequence_unique unique (sequence_number),
  constraint transactions_type_valid check (
    type in ('INITIAL_CREDIT', 'ADJUSTMENT', 'BET', 'PRIZE', 'REFUND', 'POOL_AWARD')
  ),
  constraint transactions_amount_sign check (
    (type in ('INITIAL_CREDIT', 'PRIZE', 'REFUND', 'POOL_AWARD') and amount > 0)
    or (type = 'BET' and amount < 0)
    or (type = 'ADJUSTMENT' and amount <> 0)
  ),
  constraint transactions_references check (
    case type
      when 'BET' then bet_id is not null and round_id is not null and market_id is null
      when 'REFUND' then bet_id is not null and round_id is not null and market_id is null
      when 'PRIZE' then bet_id is not null and round_id is not null and market_id is null
      when 'POOL_AWARD' then bet_id is null and round_id is not null and market_id is not null
      else bet_id is null and round_id is null and market_id is null
    end
  ),
  constraint transactions_description_length check (char_length(description) between 1 and 200)
);
create index transactions_player_idx on public.transactions (player_id, sequence_number);
create index transactions_round_idx on public.transactions (round_id);
create index transactions_bet_idx on public.transactions (bet_id);
-- Barreras contra duplicados (doble cobro, doble premio, doble reembolso).
create unique index transactions_one_debit_per_bet on public.transactions (bet_id) where type = 'BET';
create unique index transactions_one_refund_per_bet on public.transactions (bet_id) where type = 'REFUND';
create unique index transactions_one_prize_per_bet on public.transactions (bet_id) where type = 'PRIZE';
create unique index transactions_one_award_per_market on public.transactions (market_id) where type = 'POOL_AWARD';
create unique index transactions_one_initial_credit on public.transactions (player_id) where type = 'INITIAL_CREDIT';

-- -----------------------------------------------------------------------------
-- market_results: resultado liquidado de cada mercado
--   El pozo del mercado se reparte entre las apuestas acertadas en proporción a
--   lo apostado; cada premio queda en el libro como movimiento PRIZE de su apuesta.
-- -----------------------------------------------------------------------------
create table public.market_results (
  market_id          uuid primary key,
  round_id           uuid not null references public.rounds (id) on delete restrict,
  total_pool         integer not null,
  winning_stake      integer not null,
  bets_count         integer not null,
  winners_count      integer not null,
  -- PAID: pozo repartido · NO_BETS: sin apuestas · PENDING_DECISION: nadie acertó
  -- REFUNDED / AWARDED: decisión del administrador sobre un pozo sin ganadores
  resolution         text not null,
  resolution_note    text,
  awarded_player_id  uuid references public.players (id) on delete restrict,
  settled_at         timestamptz not null default now(),
  resolved_at        timestamptz,

  constraint market_results_market_in_round foreign key (round_id, market_id)
    references public.markets (round_id, id) on delete restrict,
  constraint market_results_amounts check (
    total_pool >= 0 and bets_count >= 0 and winners_count >= 0
    and winning_stake >= 0 and winning_stake <= total_pool
  ),
  constraint market_results_resolution_valid check (
    resolution in ('PAID', 'NO_BETS', 'PENDING_DECISION', 'REFUNDED', 'AWARDED')
  ),
  constraint market_results_resolution_consistency check (
    case resolution
      when 'PAID' then winners_count > 0 and winning_stake > 0
      when 'NO_BETS' then winners_count = 0 and bets_count = 0 and total_pool = 0
      when 'PENDING_DECISION' then winners_count = 0 and winning_stake = 0 and bets_count > 0
                                   and resolved_at is null
      when 'REFUNDED' then winners_count = 0 and winning_stake = 0 and bets_count > 0
                           and resolved_at is not null and resolution_note is not null
      when 'AWARDED' then winners_count = 0 and winning_stake = 0 and bets_count > 0
                          and resolved_at is not null and resolution_note is not null
                          and awarded_player_id is not null
    end
  )
);
create index market_results_round_idx on public.market_results (round_id);
create index market_results_awarded_idx on public.market_results (awarded_player_id);

-- =============================================================================
-- Triggers de integridad
-- =============================================================================

-- Registros inmutables: libro de movimientos.
create or replace function private.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using
    errcode = 'P0001',
    message = 'IMMUTABLE_RECORD',
    detail = format('La tabla %s es de solo inserción.', tg_table_name);
end;
$$;

create trigger transactions_immutable
  before update or delete on public.transactions
  for each row execute function private.forbid_change();

-- Apuestas: solo puede cambiar el estado, y solo hacia delante.
create or replace function private.guard_bet_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = 'P0001', message = 'IMMUTABLE_RECORD',
      detail = 'Una apuesta confirmada no se puede eliminar.';
  end if;

  if (new.id, new.round_id, new.player_id, new.betting_option_id, new.amount,
      new.idempotency_key, new.created_at, new.sequence_number)
     is distinct from
     (old.id, old.round_id, old.player_id, old.betting_option_id, old.amount,
      old.idempotency_key, old.created_at, old.sequence_number) then
    raise exception using errcode = 'P0001', message = 'IMMUTABLE_RECORD',
      detail = 'Una apuesta confirmada no se puede modificar.';
  end if;

  if new.status is distinct from old.status
     and not (
       (old.status = 'PLACED' and new.status in ('CORRECT', 'WRONG', 'REFUNDED'))
       or (old.status = 'WRONG' and new.status = 'REFUNDED')
     ) then
    raise exception using errcode = 'P0001', message = 'INVALID_BET_TRANSITION',
      detail = format('Transición de apuesta no permitida: %s -> %s', old.status, new.status);
  end if;

  return new;
end;
$$;

create trigger bets_guard
  before update or delete on public.bets
  for each row execute function private.guard_bet_change();

-- Rondas: máquina de estados explícita; las rondas terminadas quedan congeladas.
create or replace function private.guard_round_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = 'P0001', message = 'IMMUTABLE_RECORD',
      detail = 'Las rondas no se eliminan; se cancelan.';
  end if;

  if new.event_id <> old.event_id or new.round_number <> old.round_number then
    raise exception using errcode = 'P0001', message = 'IMMUTABLE_RECORD',
      detail = 'No se puede cambiar el evento ni el número de la ronda.';
  end if;

  if old.status in ('FINISHED', 'CANCELLED') then
    raise exception using errcode = 'P0001', message = 'IMMUTABLE_RECORD',
      detail = 'La ronda ya terminó.';
  end if;

  if new.status is distinct from old.status
     and (old.status, new.status) not in (
       ('PENDING', 'OPEN'), ('PENDING', 'CANCELLED'),
       ('OPEN', 'CLOSED'), ('OPEN', 'CANCELLED'),
       ('CLOSED', 'FINISHED'), ('CLOSED', 'CANCELLED')
     ) then
    raise exception using errcode = 'P0001', message = 'INVALID_ROUND_TRANSITION',
      detail = format('Transición de ronda no permitida: %s -> %s', old.status, new.status);
  end if;

  return new;
end;
$$;

create trigger rounds_guard
  before update or delete on public.rounds
  for each row execute function private.guard_round_change();

-- Mercados: se congelan al abrir la ronda, salvo las apuestas especiales, que se
-- pueden añadir o quitar (sin apuestas) con la ronda abierta.
create or replace function private.guard_market_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_round_status text;
  v_row public.markets;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;
  select r.status into v_round_status from public.rounds r where r.id = v_row.round_id;

  if tg_op = 'UPDATE' then
    if v_round_status = 'PENDING' and new.round_id = old.round_id and new.kind = old.kind then
      return new;
    end if;
  elsif v_round_status = 'PENDING' or (v_round_status = 'OPEN' and v_row.kind = 'SPECIAL') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  raise exception using errcode = 'P0001', message = 'MARKET_LOCKED',
    detail = 'Los tipos de apuesta de esta ronda ya no se pueden modificar.';
end;
$$;

create trigger markets_guard
  before insert or update or delete on public.markets
  for each row execute function private.guard_market_change();

-- Opciones: siguen las reglas de su mercado y el resultado solo se marca al liquidar.
create or replace function private.guard_option_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_round_status text;
  v_market_kind text;
  v_row public.betting_options;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;
  select r.status into v_round_status from public.rounds r where r.id = v_row.round_id;

  if tg_op = 'INSERT' then
    select m.kind into v_market_kind from public.markets m where m.id = new.market_id;
    if (v_market_kind = 'TIME') <> (new.kind = 'TIME_RANGE') then
      raise exception using errcode = 'P0001', message = 'INVALID_OPTION_KIND',
        detail = 'El tipo de opción no corresponde a su mercado.';
    end if;
    if v_round_status = 'PENDING' or (v_round_status = 'OPEN' and new.kind in ('YES', 'NO')) then
      return new;
    end if;
  elsif tg_op = 'DELETE' then
    if v_round_status = 'PENDING' or (v_round_status = 'OPEN' and old.kind in ('YES', 'NO')) then
      return old;
    end if;
  else
    if (new.round_id, new.market_id, new.kind, new.label, new.minimum_seconds, new.maximum_seconds, new.position)
       is not distinct from
       (old.round_id, old.market_id, old.kind, old.label, old.minimum_seconds, old.maximum_seconds, old.position) then
      -- Solo cambia is_winner: permitido únicamente durante la liquidación.
      if v_round_status = 'CLOSED' then
        return new;
      end if;
    elsif v_round_status = 'PENDING' and new.is_winner is null and new.market_id = old.market_id then
      return new;
    end if;
  end if;

  raise exception using errcode = 'P0001', message = 'MARKET_LOCKED',
    detail = 'Las opciones de esta ronda ya no se pueden modificar.';
end;
$$;

create trigger betting_options_guard
  before insert or update or delete on public.betting_options
  for each row execute function private.guard_option_change();

-- Resultados: solo se puede resolver un pozo pendiente (una vez).
create or replace function private.guard_market_result_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = 'P0001', message = 'IMMUTABLE_RECORD',
      detail = 'Los resultados liquidados no se eliminan.';
  end if;

  if old.resolution = 'PENDING_DECISION'
     and new.resolution in ('REFUNDED', 'AWARDED')
     and (new.market_id, new.round_id, new.total_pool, new.winning_stake, new.bets_count,
          new.winners_count, new.settled_at)
         is not distinct from
         (old.market_id, old.round_id, old.total_pool, old.winning_stake, old.bets_count,
          old.winners_count, old.settled_at) then
    return new;
  end if;

  raise exception using errcode = 'P0001', message = 'IMMUTABLE_RECORD',
    detail = 'El resultado de este tipo de apuesta ya está cerrado.';
end;
$$;

create trigger market_results_guard
  before update or delete on public.market_results
  for each row execute function private.guard_market_result_change();

-- Saldo nunca negativo: red de seguridad sobre el libro de movimientos.
create or replace function private.assert_non_negative_balance()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_balance bigint;
begin
  select coalesce(sum(t.amount), 0) into v_balance
  from public.transactions t
  where t.player_id = new.player_id;

  if v_balance < 0 then
    raise exception using errcode = 'P0001', message = 'INSUFFICIENT_BALANCE',
      detail = 'El movimiento dejaría el saldo en negativo.';
  end if;
  return null;
end;
$$;

create trigger transactions_balance_guard
  after insert on public.transactions
  for each row execute function private.assert_non_negative_balance();
