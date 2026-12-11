-- =============================================================================
-- Bull Bets · Migración 2/3 · Row Level Security y privilegios
-- =============================================================================
-- Modelo de acceso:
--   * El frontend solo usa la clave pública (anon / publishable). Nunca service_role.
--   * Lectura directa permitida únicamente sobre datos públicos del evento.
--   * bets y transactions NO son legibles directamente: cada participante ve lo
--     suyo mediante RPC con su token; el ranking se expone agregado.
--   * Ninguna tabla admite INSERT/UPDATE/DELETE desde la API: todas las
--     escrituras pasan por funciones RPC que validan token y reglas de negocio.
-- =============================================================================

-- RLS activado en todas las tablas (también en las privadas, por defensa en profundidad).
alter table public.events          enable row level security;
alter table public.players         enable row level security;
alter table public.rounds          enable row level security;
alter table public.markets         enable row level security;
alter table public.betting_options enable row level security;
alter table public.bets            enable row level security;
alter table public.transactions    enable row level security;
alter table public.market_results  enable row level security;

alter table private.player_credentials   enable row level security;
alter table private.admin_credentials    enable row level security;
alter table private.admin_sessions       enable row level security;
alter table private.admin_login_attempts enable row level security;

-- Sin privilegios por defecto para los roles de la API.
revoke all on table
  public.events, public.players, public.rounds, public.markets, public.betting_options,
  public.bets, public.transactions, public.market_results
from anon, authenticated;

revoke all on all tables in schema private from public;
revoke all on all sequences in schema private from public;

-- Solo lectura de la información pública del evento.
grant select on table
  public.events, public.players, public.rounds, public.markets, public.betting_options,
  public.market_results
to anon, authenticated;

-- Se pueden volver a crear sin error si este archivo se ejecuta otra vez.
drop policy if exists "Evento visible para todos" on public.events;
create policy "Evento visible para todos"
  on public.events for select to anon, authenticated using (true);

drop policy if exists "Participantes visibles para todos" on public.players;
create policy "Participantes visibles para todos"
  on public.players for select to anon, authenticated using (true);

drop policy if exists "Rondas visibles para todos" on public.rounds;
create policy "Rondas visibles para todos"
  on public.rounds for select to anon, authenticated using (true);

drop policy if exists "Tipos de apuesta visibles para todos" on public.markets;
create policy "Tipos de apuesta visibles para todos"
  on public.markets for select to anon, authenticated using (true);

drop policy if exists "Opciones de apuesta visibles para todos" on public.betting_options;
create policy "Opciones de apuesta visibles para todos"
  on public.betting_options for select to anon, authenticated using (true);

drop policy if exists "Resultados visibles para todos" on public.market_results;
create policy "Resultados visibles para todos"
  on public.market_results for select to anon, authenticated using (true);

-- bets y transactions: RLS activo y SIN políticas => acceso directo denegado.
comment on table public.bets is
  'Apuestas confirmadas. Sin políticas RLS a propósito: solo accesibles mediante RPC.';
comment on table public.transactions is
  'Libro de movimientos (solo inserción). Sin políticas RLS a propósito: solo accesible mediante RPC.';
