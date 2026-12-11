-- =============================================================================
-- Bull Bets · Migración 3/3 · Funciones internas y API RPC
-- =============================================================================
-- Todas las funciones públicas son SECURITY DEFINER con search_path vacío y
-- nombres totalmente calificados. Validan el token del participante o del
-- administrador ANTES de leer o escribir datos sensibles.
--
-- Códigos de error: se lanzan con errcode P0001 y el código en "message"
-- (p. ej. INSUFFICIENT_BALANCE). El frontend los traduce a mensajes en español.
--
-- Orden de bloqueos (evita interbloqueos):  ronda  ->  participante.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Utilidades internas
-- -----------------------------------------------------------------------------
create or replace function private.fail(p_code text, p_detail text default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using errcode = 'P0001', message = p_code, detail = coalesce(p_detail, p_code);
end;
$$;

create or replace function private.hash_token(p_token text)
returns bytea
language sql
immutable
strict
set search_path = ''
as $$
  select sha256(convert_to(p_token, 'UTF8'));
$$;

create or replace function private.new_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select encode(extensions.gen_random_bytes(24), 'hex');
$$;

-- Formatea segundos para etiquetas: 10 -> '10', 7.50 -> '7,5'
create or replace function private.format_seconds(p_value numeric)
returns text
language sql
immutable
strict
set search_path = ''
as $$
  select replace(trim_scale(p_value)::text, '.', ',');
$$;

create or replace function private.format_bs(p_cents bigint)
returns text
language sql
immutable
strict
set search_path = ''
as $$
  select 'Bs ' || case
    when p_cents % 100 = 0 then (p_cents / 100)::text
    else replace(to_char(p_cents / 100.0, 'FM999999990.00'), '.', ',')
  end;
$$;

-- Clave de cliente para limitar intentos de inicio de sesión.
create or replace function private.client_key()
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_headers jsonb;
  v_ip text;
begin
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;
  v_ip := coalesce(v_headers ->> 'cf-connecting-ip', v_headers ->> 'x-real-ip');
  return coalesce(nullif(btrim(v_ip), ''), 'unknown');
end;
$$;

-- Señal en tiempo real (Supabase Realtime · Broadcast desde la base de datos).
-- Se envía al confirmarse la transacción. Si Realtime no está disponible, la
-- operación de negocio NO falla: los clientes se resincronizan por otras vías.
create or replace function private.broadcast(p_event text, p_payload jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform realtime.send(p_payload, p_event, 'bull-bets', false);
exception when others then
  raise warning 'Bull Bets: no se pudo emitir la señal realtime "%": %', p_event, sqlerrm;
end;
$$;

create or replace function private.get_event()
returns public.events
language plpgsql
stable
set search_path = ''
as $$
declare
  v_event public.events;
begin
  select e.* into v_event from public.events e limit 1;
  if not found then
    perform private.fail('EVENT_NOT_FOUND', 'Todavía no se creó el evento.');
  end if;
  return v_event;
end;
$$;

create or replace function private.require_player(p_token text)
returns public.players
language plpgsql
stable
set search_path = ''
as $$
declare
  v_player public.players;
begin
  if p_token is null or char_length(p_token) not between 32 and 128 then
    perform private.fail('PLAYER_UNAUTHORIZED');
  end if;

  select p.* into v_player
  from private.player_credentials c
  join public.players p on p.id = c.player_id
  where c.token_hash = private.hash_token(p_token);

  if not found or not v_player.is_active then
    perform private.fail('PLAYER_UNAUTHORIZED');
  end if;
  return v_player;
end;
$$;

-- Devuelve el id del evento si la sesión de administrador es válida.
create or replace function private.require_admin(p_token text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_event_id uuid;
begin
  if p_token is null or char_length(p_token) not between 32 and 128 then
    perform private.fail('ADMIN_UNAUTHORIZED');
  end if;

  select s.event_id into v_event_id
  from private.admin_sessions s
  where s.token_hash = private.hash_token(p_token)
    and s.revoked_at is null
    and s.expires_at > now();

  if v_event_id is null then
    perform private.fail('ADMIN_UNAUTHORIZED');
  end if;
  return v_event_id;
end;
$$;

-- Saldo = suma del libro de movimientos. Única fuente de verdad.
create or replace function private.player_balance(p_player_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(t.amount), 0)::bigint
  from public.transactions t
  where t.player_id = p_player_id;
$$;

-- Pozo vivo de una ronda: suma de todas las apuestas no reembolsadas.
create or replace function private.round_pool(p_round_id uuid, out total bigint, out bets_count integer)
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(b.amount), 0)::bigint, count(*)::integer
  from public.bets b
  where b.round_id = p_round_id
    and b.status <> 'REFUNDED';
$$;

-- Pozo vivo de un tipo de apuesta (mercado).
create or replace function private.market_pool(p_market_id uuid, out total bigint, out bets_count integer)
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(b.amount), 0)::bigint, count(*)::integer
  from public.bets b
  join public.betting_options o on o.id = b.betting_option_id
  where o.market_id = p_market_id
    and b.status <> 'REFUNDED';
$$;

create or replace function private.require_round(p_event_id uuid, p_round_id uuid, p_lock boolean default true)
returns public.rounds
language plpgsql
set search_path = ''
as $$
declare
  v_round public.rounds;
begin
  if p_lock then
    select r.* into v_round from public.rounds r
    where r.id = p_round_id and r.event_id = p_event_id
    for update;
  else
    select r.* into v_round from public.rounds r
    where r.id = p_round_id and r.event_id = p_event_id;
  end if;

  if not found then
    perform private.fail('ROUND_NOT_FOUND');
  end if;
  return v_round;
end;
$$;

create or replace function private.clean_text(p_value text, p_min integer, p_max integer, p_error text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_clean text := regexp_replace(btrim(coalesce(p_value, '')), '\s+', ' ', 'g');
begin
  if char_length(v_clean) not between p_min and p_max then
    perform private.fail(p_error, format('Debe tener entre %s y %s caracteres.', p_min, p_max));
  end if;
  return v_clean;
end;
$$;

-- -----------------------------------------------------------------------------
-- Serialización JSON (DTOs en camelCase para el frontend)
-- -----------------------------------------------------------------------------
create or replace function private.event_json(p_event public.events)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_event.id,
    'name', p_event.name,
    'status', p_event.status,
    'mode', p_event.mode,
    'currency', p_event.currency,
    'minimumBet', p_event.minimum_bet,
    'initialBalance', p_event.initial_balance,
    'registrationOpen', p_event.registration_open,
    'createdAt', p_event.created_at
  );
$$;

-- Etiqueta legible de una opción: «Entre 10 y 20 s» o «¿Pierde el sombrero? · Sí».
create or replace function private.option_display_label(p_option_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case when m.kind = 'SPECIAL' then m.question || ' · ' || o.label else o.label end
  from public.betting_options o
  join public.markets m on m.id = o.market_id
  where o.id = p_option_id;
$$;

-- Opción con lo apostado a ella (base de las cuotas en vivo). En rondas
-- terminadas se cuentan también las apuestas devueltas después de liquidar
-- (pozos sin ganadores) para conservar la foto final del mercado.
create or replace function private.option_json(p_option public.betting_options, p_include_refunded boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_option.id,
    'roundId', p_option.round_id,
    'marketId', p_option.market_id,
    'kind', p_option.kind,
    'label', p_option.label,
    'minimumSeconds', p_option.minimum_seconds,
    'maximumSeconds', p_option.maximum_seconds,
    'position', p_option.position,
    'isWinner', p_option.is_winner,
    'staked', coalesce(sum(b.amount), 0),
    'betsCount', count(b.id)
  )
  from public.bets b
  where b.betting_option_id = p_option.id
    and (p_include_refunded or b.status <> 'REFUNDED');
$$;

-- Resultado liquidado de un mercado con sus ganadores (un registro por persona).
create or replace function private.market_result_json(p_market_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'totalPool', mr.total_pool,
    'winningStake', mr.winning_stake,
    'betsCount', mr.bets_count,
    'winnersCount', mr.winners_count,
    'resolution', mr.resolution,
    'resolutionNote', mr.resolution_note,
    'awardedPlayerId', mr.awarded_player_id,
    'awardedPlayerName', ap.name,
    'settledAt', mr.settled_at,
    'resolvedAt', mr.resolved_at,
    'winners', coalesce((
      select jsonb_agg(jsonb_build_object(
          'playerId', w.player_id,
          'playerName', w.player_name,
          'staked', w.staked,
          'prize', w.prize
        ) order by w.prize desc, w.first_time, w.first_bet)
      from (
        select b.player_id,
               p.name as player_name,
               sum(b.amount)::bigint as staked,
               sum(t.amount)::bigint as prize,
               min(b.created_at) as first_time,
               min(b.sequence_number) as first_bet
        from public.bets b
        join public.betting_options o on o.id = b.betting_option_id
        join public.transactions t on t.bet_id = b.id and t.type = 'PRIZE'
        join public.players p on p.id = b.player_id
        where o.market_id = mr.market_id
          and b.status = 'CORRECT'
        group by b.player_id, p.name
      ) w
    ), '[]'::jsonb)
  )
  from public.market_results mr
  left join public.players ap on ap.id = mr.awarded_player_id
  where mr.market_id = p_market_id;
$$;

create or replace function private.market_json(p_market public.markets, p_round_status text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_pool record;
  v_result jsonb := private.market_result_json(p_market.id);
begin
  select * into v_pool from private.market_pool(p_market.id);

  return jsonb_build_object(
    'id', p_market.id,
    'roundId', p_market.round_id,
    'kind', p_market.kind,
    'question', p_market.question,
    'position', p_market.position,
    -- En mercados liquidados el pozo es el registrado en la liquidación.
    'pool', coalesce((v_result ->> 'totalPool')::bigint, v_pool.total),
    'betsCount', coalesce((v_result ->> 'betsCount')::integer, v_pool.bets_count),
    'options', coalesce((
      select jsonb_agg(private.option_json(o, p_round_status = 'FINISHED') order by o.position, o.created_at)
      from public.betting_options o
      where o.market_id = p_market.id
    ), '[]'::jsonb),
    'result', v_result
  );
end;
$$;

create or replace function private.round_json(p_round public.rounds)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_markets jsonb;
begin
  select coalesce(jsonb_agg(private.market_json(m, p_round.status) order by m.position, m.created_at), '[]'::jsonb)
    into v_markets
  from public.markets m
  where m.round_id = p_round.id;

  return jsonb_build_object(
    'id', p_round.id,
    'number', p_round.round_number,
    'riderPlayerId', p_round.rider_player_id,
    'riderName', p_round.rider_name,
    'status', p_round.status,
    'durationSeconds', p_round.duration_seconds,
    'cancelReason', p_round.cancel_reason,
    'createdAt', p_round.created_at,
    'bettingOpenedAt', p_round.betting_opened_at,
    'bettingClosedAt', p_round.betting_closed_at,
    'finishedAt', p_round.finished_at,
    'cancelledAt', p_round.cancelled_at,
    -- Pozo de la ronda = suma de los pozos de sus tipos de apuesta.
    'pool', (select coalesce(sum((x ->> 'pool')::bigint), 0) from jsonb_array_elements(v_markets) x),
    'betsCount', (select coalesce(sum((x ->> 'betsCount')::integer), 0) from jsonb_array_elements(v_markets) x),
    'markets', v_markets
  );
end;
$$;

create or replace function private.leaderboard_json(p_event_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with stats as (
    select
      p.id,
      p.name,
      coalesce((select sum(t.amount) from public.transactions t where t.player_id = p.id), 0)::bigint as balance,
      coalesce((select sum(b.amount) from public.bets b
                where b.player_id = p.id and b.status <> 'REFUNDED'), 0)::bigint as total_bet,
      (select count(*) from public.bets b where b.player_id = p.id and b.status = 'CORRECT')::integer as correct_bets,
      coalesce((select sum(t.amount) from public.transactions t
                where t.player_id = p.id and t.type in ('PRIZE', 'POOL_AWARD')), 0)::bigint as total_prizes
    from public.players p
    where p.event_id = p_event_id
      and p.is_active
  ),
  ranked as (
    select s.*, rank() over (order by s.balance desc, s.correct_bets desc, s.total_prizes desc) as position
    from stats s
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'position', r.position,
      'playerId', r.id,
      'name', r.name,
      'balance', r.balance,
      'totalBet', r.total_bet,
      'correctBets', r.correct_bets,
      'totalPrizes', r.total_prizes
    ) order by r.position, lower(r.name)), '[]'::jsonb)
  from ranked r;
$$;

create or replace function private.bet_json(p_bet public.bets)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_bet.id,
    'roundId', p_bet.round_id,
    'roundNumber', r.round_number,
    'marketId', m.id,
    'marketKind', m.kind,
    'marketQuestion', m.question,
    'optionId', p_bet.betting_option_id,
    'optionLabel', o.label,
    'amount', p_bet.amount,
    'status', p_bet.status,
    'createdAt', p_bet.created_at,
    'sequenceNumber', p_bet.sequence_number,
    'prize', (select t.amount from public.transactions t where t.bet_id = p_bet.id and t.type = 'PRIZE')
  )
  from public.rounds r
  join public.betting_options o on o.id = p_bet.betting_option_id
  join public.markets m on m.id = o.market_id
  where r.id = p_bet.round_id;
$$;

-- Señal de apuesta: pozo de la ronda, pozo del mercado y lo apostado a cada
-- opción del mercado (para actualizar las cuotas en vivo sin recargar todo).
create or replace function private.bet_signal(p_round_id uuid, p_market_id uuid, p_player_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'roundId', p_round_id,
    'marketId', p_market_id,
    'totalPool', rp.total,
    'betsCount', rp.bets_count,
    'marketPool', mp.total,
    'marketBetsCount', mp.bets_count,
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', o.id,
          'staked', coalesce((select sum(b.amount) from public.bets b
                              where b.betting_option_id = o.id and b.status <> 'REFUNDED'), 0),
          'betsCount', (select count(*) from public.bets b
                        where b.betting_option_id = o.id and b.status <> 'REFUNDED')
        ) order by o.position)
      from public.betting_options o
      where o.market_id = p_market_id
    ), '[]'::jsonb),
    'playerId', p_player_id
  )
  from private.round_pool(p_round_id) rp, private.market_pool(p_market_id) mp;
$$;

-- -----------------------------------------------------------------------------
-- Mercado: categorías de tiempo generadas a partir de puntos de corte.
-- Con cortes [10, 20, 30] se generan:
--   [0, 10)  [10, 20)  [20, 30)  [30, ∞)
-- Por construcción cubren todos los tiempos posibles sin solaparse: cada
-- resultado corresponde exactamente a una categoría.
-- -----------------------------------------------------------------------------
create or replace function private.normalize_cut_points(p_cut_points numeric[])
returns numeric[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_points numeric[];
  v_count integer;
begin
  if p_cut_points is null then
    perform private.fail('INVALID_CUT_POINTS', 'Indica al menos un punto de corte.');
  end if;

  if exists (
    select 1 from unnest(p_cut_points) as cp(value)
    where cp.value is null or cp.value <= 0 or cp.value >= 10000 or cp.value <> round(cp.value, 2)
  ) then
    perform private.fail('INVALID_CUT_POINTS', 'Los cortes deben ser mayores que 0, menores que 10000 y con 2 decimales como máximo.');
  end if;

  select array_agg(distinct cp.value order by cp.value) into v_points
  from unnest(p_cut_points) as cp(value);

  v_count := coalesce(array_length(v_points, 1), 0);
  if v_count < 1 or v_count > 9 then
    perform private.fail('INVALID_CUT_POINTS', 'Indica entre 1 y 9 puntos de corte.');
  end if;
  return v_points;
end;
$$;

create or replace function private.replace_time_options(p_round_id uuid, p_cut_points numeric[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_points numeric[] := private.normalize_cut_points(p_cut_points);
  v_count integer := array_length(v_points, 1);
  v_previous numeric := 0;
  v_label text;
  v_market_id uuid;
  i integer;
begin
  select m.id into v_market_id from public.markets m where m.round_id = p_round_id and m.kind = 'TIME';
  if v_market_id is null then
    perform private.fail('MARKET_NOT_FOUND');
  end if;

  delete from public.betting_options o where o.market_id = v_market_id;

  for i in 1 .. v_count loop
    v_label := case
      when i = 1 then format('Menos de %s s', private.format_seconds(v_points[i]))
      else format('Entre %s y %s s', private.format_seconds(v_previous), private.format_seconds(v_points[i]))
    end;
    insert into public.betting_options (round_id, market_id, kind, label, minimum_seconds, maximum_seconds, position)
    values (p_round_id, v_market_id, 'TIME_RANGE', v_label, v_previous, v_points[i], i);
    v_previous := v_points[i];
  end loop;

  insert into public.betting_options (round_id, market_id, kind, label, minimum_seconds, maximum_seconds, position)
  values (p_round_id, v_market_id, 'TIME_RANGE', format('%s s o más', private.format_seconds(v_previous)),
          v_previous, null, v_count + 1);
end;
$$;

-- Comprueba que las categorías de tiempo cubren [0, ∞) sin huecos.
create or replace function private.assert_time_options_cover(p_round_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_expected numeric := 0;
  v_option record;
  v_count integer := 0;
  v_open_ended boolean := false;
begin
  for v_option in
    select o.minimum_seconds, o.maximum_seconds
    from public.betting_options o
    where o.round_id = p_round_id and o.kind = 'TIME_RANGE'
    order by o.minimum_seconds
  loop
    if v_open_ended or v_option.minimum_seconds <> v_expected then
      perform private.fail('TIME_OPTIONS_INVALID', 'Las categorías de tiempo tienen huecos o solapamientos.');
    end if;
    v_count := v_count + 1;
    if v_option.maximum_seconds is null then
      v_open_ended := true;
    else
      v_expected := v_option.maximum_seconds;
    end if;
  end loop;

  if v_count < 2 or not v_open_ended then
    perform private.fail('TIME_OPTIONS_INVALID', 'Las categorías de tiempo deben cubrir desde 0 s hasta sin límite.');
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Liquidación: cálculo determinista compartido por la vista previa y la
-- liquidación real. Cada tipo de apuesta (mercado) se liquida por separado
-- con su propio pozo.
-- -----------------------------------------------------------------------------

-- Opciones ganadoras de la ronda: la categoría de tiempo que contiene el tiempo
-- registrado y, en cada apuesta especial, el lado «Sí» o «No» según lo ocurrido.
-- p_special_outcomes: objeto JSON {"<id del mercado especial>": true | false}
-- que debe incluir TODAS las apuestas especiales de la ronda.
create or replace function private.winning_option_ids(
  p_round_id uuid,
  p_duration numeric,
  p_special_outcomes jsonb
)
returns uuid[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_outcomes jsonb := coalesce(p_special_outcomes, '{}'::jsonb);
  v_time_ids uuid[];
  v_special_ids uuid[];
  v_key text;
begin
  if p_duration is null or p_duration < 0 or p_duration >= 10000 then
    perform private.fail('INVALID_DURATION', 'El tiempo debe estar entre 0 y 9999,99 segundos.');
  end if;
  if jsonb_typeof(v_outcomes) <> 'object' then
    perform private.fail('INVALID_SPECIAL_OUTCOMES', 'Indica Sí o No para cada apuesta especial.');
  end if;

  select array_agg(o.id) into v_time_ids
  from public.betting_options o
  where o.round_id = p_round_id
    and o.kind = 'TIME_RANGE'
    and o.minimum_seconds <= p_duration
    and (o.maximum_seconds is null or p_duration < o.maximum_seconds);

  if coalesce(array_length(v_time_ids, 1), 0) <> 1 then
    perform private.fail('TIME_OPTIONS_INVALID', 'El tiempo no corresponde a exactamente una categoría.');
  end if;

  -- Cada clave debe ser una apuesta especial de esta ronda, con valor true o false.
  for v_key in select jsonb_object_keys(v_outcomes)
  loop
    if jsonb_typeof(v_outcomes -> v_key) <> 'boolean' or not exists (
      select 1 from public.markets m
      where m.id::text = v_key and m.round_id = p_round_id and m.kind = 'SPECIAL'
    ) then
      perform private.fail('INVALID_SPECIAL_OUTCOMES', 'Una de las apuestas especiales no pertenece a esta ronda.');
    end if;
  end loop;

  if exists (
    select 1 from public.markets m
    where m.round_id = p_round_id and m.kind = 'SPECIAL' and not (v_outcomes ? m.id::text)
  ) then
    perform private.fail('SPECIAL_OUTCOME_MISSING', 'Indica si se cumplió cada apuesta especial.');
  end if;

  select coalesce(array_agg(o.id), '{}'::uuid[]) into v_special_ids
  from public.markets m
  join public.betting_options o on o.market_id = m.id
  where m.round_id = p_round_id
    and m.kind = 'SPECIAL'
    and o.kind = case when (v_outcomes ->> m.id::text)::boolean then 'YES' else 'NO' end;

  return v_time_ids || v_special_ids;
end;
$$;

-- Reparto proporcional (apuesta mutua) del pozo de un mercado:
--   premio de cada apuesta acertada = pozo × monto / total apostado a la opción ganadora,
--   redondeado hacia abajo al centavo. Los centavos que sobran se entregan de uno en
--   uno a las apuestas acertadas más tempranas (hora del servidor y número de
--   secuencia), así el pozo se reparte completo y de forma determinista.
create or replace function private.market_payouts(p_market_id uuid, p_winning_option_id uuid)
returns table (bet_id uuid, player_id uuid, amount integer, prize bigint, arrival bigint)
language sql
stable
set search_path = ''
as $$
  with pool as (
    select coalesce(sum(b.amount), 0)::bigint as total
    from public.bets b
    join public.betting_options o on o.id = b.betting_option_id
    where o.market_id = p_market_id
      and b.status <> 'REFUNDED'
  ),
  winners as (
    select b.id,
           b.player_id,
           b.amount,
           row_number() over (order by b.created_at, b.sequence_number) as arrival,
           (sum(b.amount) over ())::bigint as stake
    from public.bets b
    where b.betting_option_id = p_winning_option_id
      and b.status <> 'REFUNDED'
  ),
  floored as (
    select w.id, w.player_id, w.amount, w.arrival, (pool.total * w.amount) / w.stake as base
    from winners w
    cross join pool
  ),
  leftover as (
    select (select pool.total from pool) - coalesce(sum(f.base), 0) as cents
    from floored f
  )
  select f.id, f.player_id, f.amount, f.base + case when f.arrival <= l.cents then 1 else 0 end, f.arrival
  from floored f
  cross join leftover l
  order by f.arrival;
$$;

create or replace function private.settlement_plan(
  p_round public.rounds,
  p_duration numeric,
  p_special_outcomes jsonb
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_winning uuid[] := private.winning_option_ids(p_round.id, p_duration, p_special_outcomes);
  v_market public.markets;
  v_option public.betting_options;
  v_pool record;
  v_winners jsonb;
  v_winners_count integer;
  v_stake bigint;
  v_markets jsonb := '[]'::jsonb;
  v_total bigint := 0;
  v_bets integer := 0;
begin
  for v_market in
    select m.* from public.markets m
    where m.round_id = p_round.id
    order by m.position, m.created_at
  loop
    select o.* into v_option from public.betting_options o
    where o.market_id = v_market.id and o.id = any (v_winning);
    select * into v_pool from private.market_pool(v_market.id);

    select coalesce(jsonb_agg(jsonb_build_object(
               'playerId', w.player_id,
               'playerName', p.name,
               'staked', w.staked,
               'prize', w.prize
             ) order by w.prize desc, w.first_arrival), '[]'::jsonb),
           count(*),
           coalesce(sum(w.staked), 0)
      into v_winners, v_winners_count, v_stake
    from (
      select x.player_id,
             sum(x.amount)::bigint as staked,
             sum(x.prize)::bigint as prize,
             min(x.arrival) as first_arrival
      from private.market_payouts(v_market.id, v_option.id) x
      group by x.player_id
    ) w
    join public.players p on p.id = w.player_id;

    v_markets := v_markets || jsonb_build_array(jsonb_build_object(
      'marketId', v_market.id,
      'kind', v_market.kind,
      'question', v_market.question,
      'winningOption', jsonb_build_object('id', v_option.id, 'label', v_option.label),
      'totalPool', v_pool.total,
      'betsCount', v_pool.bets_count,
      'winningStake', v_stake,
      'resolution', case
        when v_pool.bets_count = 0 then 'NO_BETS'
        when v_winners_count = 0 then 'PENDING_DECISION'
        else 'PAID'
      end,
      'winners', v_winners
    ));
    v_total := v_total + v_pool.total;
    v_bets := v_bets + v_pool.bets_count;
  end loop;

  return jsonb_build_object(
    'roundId', p_round.id,
    'roundNumber', p_round.round_number,
    'riderName', p_round.rider_name,
    'durationSeconds', p_duration,
    'winningOptionIds', to_jsonb(v_winning),
    'totalPool', v_total,
    'betsCount', v_bets,
    'markets', v_markets
  );
end;
$$;

-- =============================================================================
-- Arranque del evento (solo desde el SQL Editor de Supabase, nunca por la API)
-- =============================================================================
create or replace function private.bootstrap_event(
  p_name text,
  p_admin_password text,
  p_initial_balance_bs integer default 100,
  p_minimum_bet_bs integer default 5
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_event_id uuid;
begin
  if exists (select 1 from public.events) then
    perform private.fail('EVENT_ALREADY_EXISTS', 'Ya existe un evento. Bull Bets gestiona un único evento.');
  end if;
  if p_admin_password is null or char_length(p_admin_password) < 10 then
    perform private.fail('ADMIN_PASSWORD_TOO_SHORT', 'La contraseña de administrador debe tener al menos 10 caracteres.');
  end if;

  insert into public.events (name, initial_balance, minimum_bet)
  values (private.clean_text(p_name, 1, 80, 'INVALID_EVENT_NAME'),
          p_initial_balance_bs * 100,
          p_minimum_bet_bs * 100)
  returning id into v_event_id;

  insert into private.admin_credentials (event_id, password_hash)
  values (v_event_id, extensions.crypt(p_admin_password, extensions.gen_salt('bf', 10)));

  return v_event_id;
end;
$$;

create or replace function private.set_admin_password(p_new_password text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_event public.events := private.get_event();
begin
  if p_new_password is null or char_length(p_new_password) < 10 then
    perform private.fail('ADMIN_PASSWORD_TOO_SHORT', 'La contraseña debe tener al menos 10 caracteres.');
  end if;
  update private.admin_credentials
     set password_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf', 10)),
         updated_at = now()
   where event_id = v_event.id;
  -- Cierra todas las sesiones abiertas.
  update private.admin_sessions set revoked_at = now()
   where event_id = v_event.id and revoked_at is null;
end;
$$;

-- =============================================================================
-- API PÚBLICA · Lectura
-- =============================================================================

-- Estado público completo: evento, rondas (con mercado, pozo y resultado) y ranking.
create or replace function public.get_public_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  select e.* into v_event from public.events e limit 1;
  if not found then
    return jsonb_build_object('event', null, 'rounds', '[]'::jsonb, 'leaderboard', '[]'::jsonb, 'serverTime', now());
  end if;

  return jsonb_build_object(
    'event', private.event_json(v_event),
    'rounds', coalesce((
      select jsonb_agg(private.round_json(r) order by r.round_number)
      from public.rounds r where r.event_id = v_event.id
    ), '[]'::jsonb),
    'leaderboard', private.leaderboard_json(v_event.id),
    'serverTime', now()
  );
end;
$$;

create or replace function public.get_leaderboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  select e.* into v_event from public.events e limit 1;
  if not found then
    return '[]'::jsonb;
  end if;
  return private.leaderboard_json(v_event.id);
end;
$$;

-- Estado privado del participante: saldo y SUS apuestas.
create or replace function public.get_my_state(p_player_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_player public.players := private.require_player(p_player_token);
begin
  return jsonb_build_object(
    'player', jsonb_build_object('id', v_player.id, 'name', v_player.name),
    'balance', private.player_balance(v_player.id),
    'totalBet', coalesce((select sum(b.amount) from public.bets b
                          where b.player_id = v_player.id and b.status <> 'REFUNDED'), 0),
    'bets', coalesce((
      select jsonb_agg(private.bet_json(b) order by b.sequence_number desc)
      from public.bets b where b.player_id = v_player.id
    ), '[]'::jsonb)
  );
end;
$$;

-- =============================================================================
-- API PÚBLICA · Apostar
-- =============================================================================
create or replace function public.place_bet(
  p_player_token text,
  p_round_id uuid,
  p_option_id uuid,
  p_amount integer,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_player public.players := private.require_player(p_player_token);
  v_event public.events;
  v_round public.rounds;
  v_option public.betting_options;
  v_existing public.bets;
  v_bet public.bets;
  v_balance bigint;
  v_pool record;
  v_signal jsonb;
begin
  if p_idempotency_key is null then
    perform private.fail('IDEMPOTENCY_KEY_REQUIRED');
  end if;
  if p_amount is null or p_amount <= 0 then
    perform private.fail('INVALID_AMOUNT');
  end if;

  -- 1) Bloqueo compartido de la ronda: impide que se cierre mientras se apuesta.
  select r.* into v_round from public.rounds r
  where r.id = p_round_id and r.event_id = v_player.event_id
  for share;
  if not found then
    perform private.fail('ROUND_NOT_FOUND');
  end if;

  -- 2) Bloqueo del participante: serializa sus apuestas (saldo atómico).
  perform 1 from public.players p where p.id = v_player.id for no key update;

  -- 3) Idempotencia: un reintento devuelve la apuesta original.
  select b.* into v_existing from public.bets b
  where b.player_id = v_player.id and b.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.round_id <> p_round_id
       or v_existing.betting_option_id <> p_option_id
       or v_existing.amount <> p_amount then
      perform private.fail('IDEMPOTENCY_KEY_REUSED');
    end if;
    select o.* into v_option from public.betting_options o where o.id = v_existing.betting_option_id;
    select * into v_pool from private.round_pool(v_existing.round_id);
    return jsonb_build_object(
      'bet', private.bet_json(v_existing),
      'balance', private.player_balance(v_player.id),
      'roundPool', v_pool.total,
      'roundBetsCount', v_pool.bets_count,
      'signal', private.bet_signal(v_existing.round_id, v_option.market_id, v_player.id),
      'duplicate', true
    );
  end if;

  -- 4) Reglas de negocio.
  select e.* into v_event from public.events e where e.id = v_player.event_id;
  if v_event.status <> 'ACTIVE' then
    perform private.fail('EVENT_FINISHED');
  end if;
  if v_round.status <> 'OPEN' then
    perform private.fail('ROUND_NOT_OPEN');
  end if;
  if v_round.rider_player_id = v_player.id then
    perform private.fail('RIDER_CANNOT_BET');
  end if;

  select o.* into v_option from public.betting_options o
  where o.id = p_option_id and o.round_id = p_round_id;
  if not found then
    perform private.fail('OPTION_NOT_FOUND');
  end if;

  if p_amount < v_event.minimum_bet then
    perform private.fail('BET_BELOW_MINIMUM', v_event.minimum_bet::text);
  end if;

  v_balance := private.player_balance(v_player.id);
  if p_amount > v_balance then
    perform private.fail('INSUFFICIENT_BALANCE', v_balance::text);
  end if;

  -- 5) Apuesta + débito en la misma transacción.
  insert into public.bets (round_id, player_id, betting_option_id, amount, idempotency_key)
  values (p_round_id, v_player.id, p_option_id, p_amount, p_idempotency_key)
  returning * into v_bet;

  insert into public.transactions (player_id, round_id, bet_id, type, amount, description)
  values (v_player.id, p_round_id, v_bet.id, 'BET', -p_amount,
          format('Apuesta ronda #%s: %s', v_round.round_number, private.option_display_label(v_option.id)));

  select * into v_pool from private.round_pool(p_round_id);
  v_signal := private.bet_signal(p_round_id, v_option.market_id, v_player.id);
  perform private.broadcast('bet', v_signal);

  return jsonb_build_object(
    'bet', private.bet_json(v_bet),
    'balance', v_balance - p_amount,
    'roundPool', v_pool.total,
    'roundBetsCount', v_pool.bets_count,
    'signal', v_signal,
    'duplicate', false
  );
end;
$$;

-- =============================================================================
-- API PÚBLICA · Sesión de administrador
-- =============================================================================
create or replace function public.admin_login(p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := private.client_key();
  v_event public.events;
  v_hash text;
  v_token text;
  v_expires timestamptz := now() + interval '24 hours';
begin
  -- Limpieza de intentos antiguos.
  delete from private.admin_login_attempts where attempted_at < now() - interval '1 day';

  if (select count(*) from private.admin_login_attempts a
      where a.client_key = v_key and not a.succeeded
        and a.attempted_at > now() - interval '15 minutes') >= 8
     or (select count(*) from private.admin_login_attempts a
         where not a.succeeded and a.attempted_at > now() - interval '15 minutes') >= 40 then
    return jsonb_build_object('ok', false, 'error', 'TOO_MANY_ATTEMPTS');
  end if;

  select e.* into v_event from public.events e limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'EVENT_NOT_FOUND');
  end if;

  select c.password_hash into v_hash from private.admin_credentials c where c.event_id = v_event.id;

  -- Se devuelve un resultado (no una excepción) para que el intento fallido quede registrado.
  if v_hash is null or p_password is null or extensions.crypt(p_password, v_hash) <> v_hash then
    insert into private.admin_login_attempts (client_key, succeeded) values (v_key, false);
    return jsonb_build_object('ok', false, 'error', 'INVALID_CREDENTIALS');
  end if;

  insert into private.admin_login_attempts (client_key, succeeded) values (v_key, true);
  delete from private.admin_sessions where expires_at < now() - interval '1 day';

  v_token := private.new_token();
  insert into private.admin_sessions (event_id, token_hash, expires_at)
  values (v_event.id, private.hash_token(v_token), v_expires);

  return jsonb_build_object('ok', true, 'token', v_token, 'expiresAt', v_expires);
end;
$$;

create or replace function public.admin_logout(p_admin_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_admin_token is null then
    return;
  end if;
  update private.admin_sessions
     set revoked_at = now()
   where token_hash = private.hash_token(p_admin_token)
     and revoked_at is null;
end;
$$;

-- =============================================================================
-- API PÚBLICA · Administración del evento
-- =============================================================================
create or replace function public.admin_update_event(
  p_admin_token text,
  p_name text,
  p_minimum_bet integer,
  p_initial_balance integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_event public.events;
  v_name text := private.clean_text(p_name, 1, 80, 'INVALID_EVENT_NAME');
  v_delta integer;
  v_player record;
begin
  select e.* into v_event from public.events e where e.id = v_event_id for update;

  if p_minimum_bet is null or p_minimum_bet < 500 then
    perform private.fail('BET_BELOW_MINIMUM', '500');
  end if;
  if p_initial_balance is null or p_initial_balance not between 500 and 100000000 then
    perform private.fail('INVALID_INITIAL_BALANCE');
  end if;
  if p_minimum_bet > p_initial_balance then
    perform private.fail('MINIMUM_BET_ABOVE_BALANCE');
  end if;

  v_delta := p_initial_balance - v_event.initial_balance;
  if v_delta <> 0 then
    -- El saldo inicial solo cambia antes de la primera apuesta, y de forma
    -- auditable: con un ajuste en el libro de cada participante.
    if exists (select 1 from public.bets b join public.rounds r on r.id = b.round_id
               where r.event_id = v_event.id) then
      perform private.fail('INITIAL_BALANCE_LOCKED');
    end if;

    for v_player in
      select p.id from public.players p where p.event_id = v_event.id order by p.id for no key update
    loop
      insert into public.transactions (player_id, type, amount, description)
      values (v_player.id, 'ADJUSTMENT', v_delta,
              format('Ajuste de saldo inicial: %s → %s',
                     private.format_bs(v_event.initial_balance), private.format_bs(p_initial_balance)));
    end loop;
  end if;

  update public.events
     set name = v_name,
         minimum_bet = p_minimum_bet,
         initial_balance = p_initial_balance
   where id = v_event.id
  returning * into v_event;

  perform private.broadcast('state', jsonb_build_object('reason', 'event_updated'));
  return private.event_json(v_event);
end;
$$;

create or replace function public.admin_finish_event(p_admin_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_event public.events;
  v_round record;
begin
  select e.* into v_event from public.events e where e.id = v_event_id for update;
  if v_event.status <> 'ACTIVE' then
    perform private.fail('EVENT_FINISHED');
  end if;

  if exists (select 1 from public.rounds r where r.event_id = v_event.id and r.status in ('OPEN', 'CLOSED')) then
    perform private.fail('ROUNDS_IN_PROGRESS', 'Liquida o cancela las rondas en curso antes de finalizar.');
  end if;
  if exists (select 1 from public.market_results mr join public.rounds r on r.id = mr.round_id
             where r.event_id = v_event.id and mr.resolution = 'PENDING_DECISION') then
    perform private.fail('POOLS_PENDING_DECISION', 'Hay pozos sin ganadores pendientes de decisión.');
  end if;

  for v_round in
    select r.id from public.rounds r where r.event_id = v_event.id and r.status = 'PENDING' for update
  loop
    update public.rounds
       set status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'Evento finalizado'
     where id = v_round.id;
  end loop;

  update public.events set status = 'FINISHED' where id = v_event.id returning * into v_event;
  perform private.broadcast('state', jsonb_build_object('reason', 'event_finished'));
  return private.event_json(v_event);
end;
$$;

-- =============================================================================
-- API PÚBLICA · Participantes
-- =============================================================================
-- Alta de un participante con su token personal y su saldo inicial.
-- La llamada debe tener bloqueado el evento (FOR UPDATE) para serializar las altas.
create or replace function private.create_player(p_event public.events, p_name text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_name text := private.clean_text(p_name, 1, 40, 'INVALID_PLAYER_NAME');
  v_player public.players;
  v_token text := private.new_token();
begin
  if p_event.status <> 'ACTIVE' then
    perform private.fail('EVENT_FINISHED');
  end if;
  if exists (select 1 from public.players p
             where p.event_id = p_event.id and lower(btrim(p.name)) = lower(v_name)) then
    perform private.fail('PLAYER_NAME_TAKEN');
  end if;

  insert into public.players (event_id, name) values (p_event.id, v_name) returning * into v_player;
  insert into private.player_credentials (player_id, token_hash)
  values (v_player.id, private.hash_token(v_token));
  insert into public.transactions (player_id, type, amount, description)
  values (v_player.id, 'INITIAL_CREDIT', p_event.initial_balance, 'Saldo inicial (créditos DEMO)');

  perform private.broadcast('state', jsonb_build_object('reason', 'players_changed'));
  return jsonb_build_object(
    'player', jsonb_build_object('id', v_player.id, 'name', v_player.name, 'isActive', v_player.is_active),
    'token', v_token
  );
end;
$$;

create or replace function public.admin_create_player(p_admin_token text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_event public.events;
begin
  select e.* into v_event from public.events e where e.id = v_event_id for update;
  return private.create_player(v_event, p_name);
end;
$$;

-- Registro propio: cualquiera con el enlace de la app se da de alta con su
-- nombre y recibe su token personal (el mismo que daría el QR del organizador).
-- El organizador puede cerrar el registro en cualquier momento.
create or replace function public.register_player(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events := private.get_event();
begin
  select e.* into v_event from public.events e where e.id = v_event.id for update;
  if v_event.status <> 'ACTIVE' then
    perform private.fail('EVENT_FINISHED');
  end if;
  if not v_event.registration_open then
    perform private.fail('REGISTRATION_CLOSED');
  end if;
  -- Tope de seguridad contra altas masivas (el evento es para 10–20 personas).
  if (select count(*) from public.players p where p.event_id = v_event.id and p.is_active) >= 100 then
    perform private.fail('REGISTRATION_FULL');
  end if;
  return private.create_player(v_event, p_name);
end;
$$;

create or replace function public.admin_set_registration_open(p_admin_token text, p_open boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_event public.events;
begin
  update public.events set registration_open = coalesce(p_open, false)
   where id = v_event_id
  returning * into v_event;
  perform private.broadcast('state', jsonb_build_object('reason', 'event_updated'));
  return private.event_json(v_event);
end;
$$;

create or replace function public.admin_rename_player(p_admin_token text, p_player_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_name text := private.clean_text(p_name, 1, 40, 'INVALID_PLAYER_NAME');
begin
  if exists (select 1 from public.players p
             where p.event_id = v_event_id and lower(btrim(p.name)) = lower(v_name) and p.id <> p_player_id) then
    perform private.fail('PLAYER_NAME_TAKEN');
  end if;
  update public.players set name = v_name where id = p_player_id and event_id = v_event_id;
  if not found then
    perform private.fail('PLAYER_NOT_FOUND');
  end if;
  perform private.broadcast('state', jsonb_build_object('reason', 'players_changed'));
end;
$$;

-- Invalida el enlace anterior y devuelve uno nuevo (p. ej. si alguien perdió el QR).
create or replace function public.admin_regenerate_player_token(p_admin_token text, p_player_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_token text := private.new_token();
  v_player public.players;
begin
  select p.* into v_player from public.players p where p.id = p_player_id and p.event_id = v_event_id;
  if not found then
    perform private.fail('PLAYER_NOT_FOUND');
  end if;

  insert into private.player_credentials (player_id, token_hash)
  values (v_player.id, private.hash_token(v_token))
  on conflict (player_id) do update set token_hash = excluded.token_hash, created_at = now();

  return jsonb_build_object(
    'player', jsonb_build_object('id', v_player.id, 'name', v_player.name, 'isActive', v_player.is_active),
    'token', v_token
  );
end;
$$;

-- Desactivar no borra nada: el participante deja de poder entrar/apostar y
-- sale del ranking, pero su libro de movimientos se conserva.
create or replace function public.admin_set_player_active(p_admin_token text, p_player_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
begin
  update public.players set is_active = coalesce(p_active, false)
   where id = p_player_id and event_id = v_event_id;
  if not found then
    perform private.fail('PLAYER_NOT_FOUND');
  end if;
  perform private.broadcast('state', jsonb_build_object('reason', 'players_changed'));
end;
$$;

-- =============================================================================
-- API PÚBLICA · Rondas
-- =============================================================================
create or replace function public.admin_create_round(
  p_admin_token text,
  p_rider_player_id uuid,
  p_rider_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_event public.events;
  v_rider_name text;
  v_round public.rounds;
  v_previous_round_id uuid;
  v_cut_points numeric[];
begin
  select e.* into v_event from public.events e where e.id = v_event_id for update;
  if v_event.status <> 'ACTIVE' then
    perform private.fail('EVENT_FINISHED');
  end if;

  if p_rider_player_id is not null then
    select p.name into v_rider_name from public.players p
    where p.id = p_rider_player_id and p.event_id = v_event.id;
    if v_rider_name is null then
      perform private.fail('PLAYER_NOT_FOUND');
    end if;
  else
    v_rider_name := private.clean_text(p_rider_name, 1, 40, 'INVALID_RIDER_NAME');
  end if;

  insert into public.rounds (event_id, round_number, rider_player_id, rider_name)
  values (
    v_event.id,
    coalesce((select max(r.round_number) from public.rounds r where r.event_id = v_event.id), 0) + 1,
    p_rider_player_id,
    v_rider_name
  )
  returning * into v_round;

  insert into public.markets (round_id, kind, question, position)
  values (v_round.id, 'TIME', '¿Cuánto aguantará?', 0);

  -- Reutiliza las categorías de la última ronda; si no hay, las del reglamento.
  select r.id into v_previous_round_id
  from public.rounds r
  where r.event_id = v_event.id and r.id <> v_round.id
  order by r.round_number desc
  limit 1;

  select array_agg(o.maximum_seconds order by o.maximum_seconds) into v_cut_points
  from public.betting_options o
  where o.round_id = v_previous_round_id and o.kind = 'TIME_RANGE' and o.maximum_seconds is not null;

  perform private.replace_time_options(v_round.id, coalesce(v_cut_points, array[10, 20, 30]::numeric[]));

  perform private.broadcast('state', jsonb_build_object(
    'reason', 'round_created', 'roundId', v_round.id, 'roundNumber', v_round.round_number,
    'riderName', v_round.rider_name));
  return private.round_json(v_round);
end;
$$;

create or replace function public.admin_set_time_options(
  p_admin_token text,
  p_round_id uuid,
  p_cut_points numeric[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_round public.rounds := private.require_round(v_event_id, p_round_id);
begin
  if v_round.status <> 'PENDING' then
    perform private.fail('MARKET_LOCKED');
  end if;
  perform private.replace_time_options(v_round.id, p_cut_points);
  perform private.broadcast('state', jsonb_build_object('reason', 'market_changed', 'roundId', v_round.id));
  return private.round_json(v_round);
end;
$$;

-- Apuesta especial de Sí/No con su propio pozo. Se puede añadir con la ronda
-- pendiente o abierta (máximo 5 por ronda).
create or replace function public.admin_add_special_market(p_admin_token text, p_round_id uuid, p_question text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_round public.rounds := private.require_round(v_event_id, p_round_id);
  v_question text := private.clean_text(p_question, 3, 80, 'INVALID_OPTION_LABEL');
  v_market public.markets;
begin
  if v_round.status not in ('PENDING', 'OPEN') then
    perform private.fail('MARKET_LOCKED');
  end if;

  if (select count(*) from public.markets m where m.round_id = v_round.id and m.kind = 'SPECIAL') >= 5 then
    perform private.fail('TOO_MANY_SPECIAL_OPTIONS');
  end if;
  if exists (select 1 from public.markets m
             where m.round_id = v_round.id and lower(m.question) = lower(v_question)) then
    perform private.fail('SPECIAL_ALREADY_EXISTS');
  end if;

  insert into public.markets (round_id, kind, question, position)
  values (
    v_round.id, 'SPECIAL', v_question,
    coalesce((select max(m.position) from public.markets m where m.round_id = v_round.id and m.kind = 'SPECIAL'), 100) + 1
  )
  returning * into v_market;

  insert into public.betting_options (round_id, market_id, kind, label, position)
  values (v_round.id, v_market.id, 'YES', 'Sí', 1),
         (v_round.id, v_market.id, 'NO', 'No', 2);

  perform private.broadcast('state', jsonb_build_object('reason', 'market_changed', 'roundId', v_round.id));
  return private.round_json(v_round);
end;
$$;

create or replace function public.admin_remove_special_market(p_admin_token text, p_market_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_market public.markets;
  v_round public.rounds;
begin
  select m.* into v_market from public.markets m where m.id = p_market_id;
  if not found or v_market.kind <> 'SPECIAL' then
    perform private.fail('MARKET_NOT_FOUND');
  end if;

  v_round := private.require_round(v_event_id, v_market.round_id);
  if v_round.status not in ('PENDING', 'OPEN') then
    perform private.fail('MARKET_LOCKED');
  end if;
  if exists (select 1 from public.bets b
             join public.betting_options o on o.id = b.betting_option_id
             where o.market_id = v_market.id) then
    perform private.fail('OPTION_HAS_BETS');
  end if;

  delete from public.betting_options where market_id = v_market.id;
  delete from public.markets where id = v_market.id;
  perform private.broadcast('state', jsonb_build_object('reason', 'market_changed', 'roundId', v_round.id));
  return private.round_json(v_round);
end;
$$;

create or replace function public.admin_open_betting(p_admin_token text, p_round_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_event public.events;
  v_round public.rounds := private.require_round(v_event_id, p_round_id);
begin
  select e.* into v_event from public.events e where e.id = v_event_id;
  if v_event.status <> 'ACTIVE' then
    perform private.fail('EVENT_FINISHED');
  end if;
  if v_round.status <> 'PENDING' then
    perform private.fail('INVALID_ROUND_STATE', v_round.status);
  end if;
  if exists (select 1 from public.rounds r where r.event_id = v_event_id and r.status = 'OPEN') then
    perform private.fail('ANOTHER_ROUND_OPEN');
  end if;
  perform private.assert_time_options_cover(v_round.id);

  update public.rounds set status = 'OPEN', betting_opened_at = now()
   where id = v_round.id
  returning * into v_round;

  perform private.broadcast('state', jsonb_build_object(
    'reason', 'round_opened', 'roundId', v_round.id, 'roundNumber', v_round.round_number,
    'riderName', v_round.rider_name));
  return private.round_json(v_round);
end;
$$;

create or replace function public.admin_close_betting(p_admin_token text, p_round_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_round public.rounds := private.require_round(v_event_id, p_round_id);
begin
  if v_round.status <> 'OPEN' then
    perform private.fail('INVALID_ROUND_STATE', v_round.status);
  end if;

  update public.rounds set status = 'CLOSED', betting_closed_at = now()
   where id = v_round.id
  returning * into v_round;

  perform private.broadcast('state', jsonb_build_object(
    'reason', 'round_closed', 'roundId', v_round.id, 'roundNumber', v_round.round_number,
    'riderName', v_round.rider_name));
  return private.round_json(v_round);
end;
$$;

-- Vista previa de la liquidación (no escribe nada).
create or replace function public.admin_preview_settlement(
  p_admin_token text,
  p_round_id uuid,
  p_duration_seconds numeric,
  p_special_outcomes jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_round public.rounds := private.require_round(v_event_id, p_round_id, false);
begin
  if v_round.status <> 'CLOSED' then
    perform private.fail('ROUND_NOT_CLOSED', v_round.status);
  end if;
  return private.settlement_plan(v_round, round(p_duration_seconds, 2), p_special_outcomes);
end;
$$;

-- Registra el tiempo y lo ocurrido en las especiales, reparte el pozo de cada
-- tipo de apuesta y finaliza la ronda. Todo en una única transacción; una
-- segunda ejecución es rechazada.
create or replace function public.admin_settle_round(
  p_admin_token text,
  p_round_id uuid,
  p_duration_seconds numeric,
  p_special_outcomes jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_round public.rounds := private.require_round(v_event_id, p_round_id);
  v_duration numeric := round(p_duration_seconds, 2);
  v_plan jsonb;
  v_winning uuid[];
  v_market jsonb;
  v_winning_option uuid;
  v_payout record;
  v_pending integer := 0;
begin
  if v_round.status = 'FINISHED' or exists (select 1 from public.market_results mr where mr.round_id = v_round.id) then
    perform private.fail('ROUND_ALREADY_SETTLED');
  end if;
  if v_round.status <> 'CLOSED' then
    perform private.fail('ROUND_NOT_CLOSED', v_round.status);
  end if;

  -- La ronda está bloqueada (FOR UPDATE) y cerrada: las apuestas ya no cambian.
  v_plan := private.settlement_plan(v_round, v_duration, p_special_outcomes);
  select array_agg(value::uuid) into v_winning
  from jsonb_array_elements_text(v_plan -> 'winningOptionIds');

  for v_market in select value from jsonb_array_elements(v_plan -> 'markets')
  loop
    v_winning_option := (v_market -> 'winningOption' ->> 'id')::uuid;

    insert into public.market_results (
      market_id, round_id, total_pool, winning_stake, bets_count, winners_count, resolution
    ) values (
      (v_market ->> 'marketId')::uuid,
      v_round.id,
      (v_market ->> 'totalPool')::integer,
      (v_market ->> 'winningStake')::integer,
      (v_market ->> 'betsCount')::integer,
      jsonb_array_length(v_market -> 'winners'),
      v_market ->> 'resolution'
    );

    for v_payout in
      select x.* from private.market_payouts((v_market ->> 'marketId')::uuid, v_winning_option) x
    loop
      insert into public.transactions (player_id, round_id, bet_id, type, amount, description)
      values (v_payout.player_id, v_round.id, v_payout.bet_id, 'PRIZE', v_payout.prize,
              format('Premio ronda #%s: %s', v_round.round_number,
                     private.option_display_label(v_winning_option)));
    end loop;

    if v_market ->> 'resolution' = 'PENDING_DECISION' then
      v_pending := v_pending + 1;
    end if;
  end loop;

  update public.betting_options
     set is_winner = (id = any (v_winning))
   where round_id = v_round.id;

  update public.bets
     set status = case when betting_option_id = any (v_winning) then 'CORRECT' else 'WRONG' end
   where round_id = v_round.id and status = 'PLACED';

  update public.rounds
     set status = 'FINISHED', duration_seconds = v_duration, finished_at = now()
   where id = v_round.id
  returning * into v_round;

  perform private.broadcast('state', jsonb_build_object(
    'reason', 'round_settled', 'roundId', v_round.id, 'roundNumber', v_round.round_number,
    'riderName', v_round.rider_name,
    'resolution', case when v_pending > 0 then 'PENDING_DECISION' else 'PAID' end));
  return private.round_json(v_round);
end;
$$;

-- Pozo de un tipo de apuesta sin ganadores: decisión explícita y auditada.
--   REFUND: devuelve cada apuesta de ese tipo a quien la hizo.
--   AWARD:  entrega el pozo completo a un participante (con motivo obligatorio).
create or replace function public.admin_resolve_unclaimed_pool(
  p_admin_token text,
  p_market_id uuid,
  p_decision text,
  p_player_id uuid,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_market public.markets;
  v_round public.rounds;
  v_result public.market_results;
  v_note text := private.clean_text(p_note, 3, 200, 'INVALID_NOTE');
  v_bet record;
  v_player public.players;
begin
  select m.* into v_market from public.markets m where m.id = p_market_id;
  if not found then
    perform private.fail('MARKET_NOT_FOUND');
  end if;
  v_round := private.require_round(v_event_id, v_market.round_id);

  select mr.* into v_result from public.market_results mr where mr.market_id = v_market.id for update;
  if not found or v_result.resolution <> 'PENDING_DECISION' then
    perform private.fail('NOTHING_TO_RESOLVE');
  end if;

  if p_decision = 'REFUND' then
    for v_bet in
      select b.* from public.bets b
      join public.betting_options o on o.id = b.betting_option_id
      where o.market_id = v_market.id and b.status = 'WRONG'
      order by b.sequence_number
      for update of b
    loop
      insert into public.transactions (player_id, round_id, bet_id, type, amount, description)
      values (v_bet.player_id, v_round.id, v_bet.id, 'REFUND', v_bet.amount,
              left(format('Devolución ronda #%s (nadie acertó): %s', v_round.round_number, v_market.question), 200));
      update public.bets set status = 'REFUNDED' where id = v_bet.id;
    end loop;

    update public.market_results
       set resolution = 'REFUNDED', resolution_note = v_note, resolved_at = now()
     where market_id = v_market.id;

  elsif p_decision = 'AWARD' then
    select p.* into v_player from public.players p where p.id = p_player_id and p.event_id = v_event_id;
    if not found then
      perform private.fail('PLAYER_NOT_FOUND');
    end if;

    insert into public.transactions (player_id, round_id, market_id, type, amount, description)
    values (v_player.id, v_round.id, v_market.id, 'POOL_AWARD', v_result.total_pool,
            left(format('Pozo «%s» de la ronda #%s asignado por el organizador: %s',
                        v_market.question, v_round.round_number, v_note), 200));

    update public.market_results
       set resolution = 'AWARDED', resolution_note = v_note, awarded_player_id = v_player.id,
           resolved_at = now()
     where market_id = v_market.id;
  else
    perform private.fail('INVALID_DECISION');
  end if;

  perform private.broadcast('state', jsonb_build_object(
    'reason', 'pool_resolved', 'roundId', v_round.id, 'roundNumber', v_round.round_number,
    'marketId', v_market.id));
  return private.round_json(v_round);
end;
$$;

-- Cancelación antes de liquidar: reembolso transaccional de todas las apuestas.
create or replace function public.admin_cancel_round(p_admin_token text, p_round_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_round public.rounds := private.require_round(v_event_id, p_round_id);
  v_reason text := private.clean_text(p_reason, 3, 200, 'INVALID_NOTE');
  v_bet record;
  v_refunded_count integer := 0;
  v_refunded_amount bigint := 0;
begin
  if v_round.status not in ('PENDING', 'OPEN', 'CLOSED') then
    perform private.fail('ROUND_NOT_CANCELLABLE', v_round.status);
  end if;

  for v_bet in
    select b.* from public.bets b
    where b.round_id = v_round.id and b.status = 'PLACED'
    order by b.sequence_number
    for update
  loop
    insert into public.transactions (player_id, round_id, bet_id, type, amount, description)
    values (v_bet.player_id, v_round.id, v_bet.id, 'REFUND', v_bet.amount,
            format('Reembolso por cancelación de la ronda #%s', v_round.round_number));
    update public.bets set status = 'REFUNDED' where id = v_bet.id;
    v_refunded_count := v_refunded_count + 1;
    v_refunded_amount := v_refunded_amount + v_bet.amount;
  end loop;

  update public.rounds
     set status = 'CANCELLED', cancelled_at = now(), cancel_reason = v_reason
   where id = v_round.id
  returning * into v_round;

  perform private.broadcast('state', jsonb_build_object(
    'reason', 'round_cancelled', 'roundId', v_round.id, 'roundNumber', v_round.round_number,
    'riderName', v_round.rider_name));
  return jsonb_build_object(
    'round', private.round_json(v_round),
    'refundedBets', v_refunded_count,
    'refundedAmount', v_refunded_amount
  );
end;
$$;

-- =============================================================================
-- API PÚBLICA · Consulta administrativa (movimientos, saldos y auditoría)
-- =============================================================================
create or replace function public.admin_get_overview(p_admin_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := private.require_admin(p_admin_token);
  v_supply bigint;
  v_balances bigint;
  v_open_bets bigint;
  v_pending_pools bigint;
begin
  -- Auditoría de conservación: lo emitido = saldos + lo retenido en pozos.
  select coalesce(sum(t.amount) filter (where t.type in ('INITIAL_CREDIT', 'ADJUSTMENT')), 0),
         coalesce(sum(t.amount), 0)
    into v_supply, v_balances
  from public.transactions t
  join public.players p on p.id = t.player_id
  where p.event_id = v_event_id;

  select coalesce(sum(b.amount), 0) into v_open_bets
  from public.bets b join public.rounds r on r.id = b.round_id
  where r.event_id = v_event_id and b.status = 'PLACED';

  select coalesce(sum(mr.total_pool), 0) into v_pending_pools
  from public.market_results mr join public.rounds r on r.id = mr.round_id
  where r.event_id = v_event_id and mr.resolution = 'PENDING_DECISION';

  return jsonb_build_object(
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', p.id,
          'name', p.name,
          'isActive', p.is_active,
          'balance', private.player_balance(p.id),
          'createdAt', p.created_at
        ) order by lower(p.name))
      from public.players p where p.event_id = v_event_id
    ), '[]'::jsonb),
    'transactions', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', x.id,
          'sequenceNumber', x.sequence_number,
          'playerId', x.player_id,
          'playerName', x.player_name,
          'roundNumber', x.round_number,
          'type', x.type,
          'amount', x.amount,
          'description', x.description,
          'createdAt', x.created_at
        ) order by x.sequence_number desc)
      from (
        select t.id, t.sequence_number, t.player_id, p.name as player_name, r.round_number,
               t.type, t.amount, t.description, t.created_at
        from public.transactions t
        join public.players p on p.id = t.player_id
        left join public.rounds r on r.id = t.round_id
        where p.event_id = v_event_id
        order by t.sequence_number desc
        limit 300
      ) x
    ), '[]'::jsonb),
    'ledger', jsonb_build_object(
      'issued', v_supply,
      'balances', v_balances,
      'heldInPools', v_supply - v_balances,
      'expectedHeld', v_open_bets + v_pending_pools,
      'consistent', (v_supply - v_balances) = (v_open_bets + v_pending_pools)
    )
  );
end;
$$;

-- =============================================================================
-- Privilegios de ejecución
-- =============================================================================
-- Nada es ejecutable por defecto...
revoke execute on all functions in schema private from public;
revoke execute on all functions in schema public from public;
revoke execute on all functions in schema public from anon, authenticated;

-- ...salvo la API explícita. Las funciones de administración exigen un token
-- de sesión válido; las de participante, su token personal.
grant execute on function
  public.get_public_state(),
  public.get_leaderboard(),
  public.get_my_state(text),
  public.place_bet(text, uuid, uuid, integer, uuid),
  public.admin_login(text),
  public.admin_logout(text),
  public.admin_update_event(text, text, integer, integer),
  public.admin_finish_event(text),
  public.admin_create_player(text, text),
  public.register_player(text),
  public.admin_set_registration_open(text, boolean),
  public.admin_rename_player(text, uuid, text),
  public.admin_regenerate_player_token(text, uuid),
  public.admin_set_player_active(text, uuid, boolean),
  public.admin_create_round(text, uuid, text),
  public.admin_set_time_options(text, uuid, numeric[]),
  public.admin_add_special_market(text, uuid, text),
  public.admin_remove_special_market(text, uuid),
  public.admin_open_betting(text, uuid),
  public.admin_close_betting(text, uuid),
  public.admin_preview_settlement(text, uuid, numeric, jsonb),
  public.admin_settle_round(text, uuid, numeric, jsonb),
  public.admin_resolve_unclaimed_pool(text, uuid, text, uuid, text),
  public.admin_cancel_round(text, uuid, text),
  public.admin_get_overview(text)
to anon, authenticated;
