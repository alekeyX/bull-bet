-- =============================================================================
-- Bull Bets · BORRAR TODO para empezar de cero (solo para ensayos)
-- =============================================================================
-- ⚠️  Elimina el evento, participantes, rondas, apuestas, movimientos y sesiones.
--     No se puede deshacer. No lo ejecutes durante el evento real.
-- Después, vuelve a crear el evento con scripts/bootstrap-event.sql.
-- (El libro de movimientos no admite UPDATE ni DELETE fila a fila; TRUNCATE
--  es la única vía y solo está al alcance de quien entra al SQL Editor.)

begin;
truncate table
  public.market_results,
  public.transactions,
  public.bets,
  public.betting_options,
  public.markets,
  public.rounds,
  private.player_credentials,
  private.admin_sessions,
  private.admin_login_attempts,
  private.admin_credentials,
  public.players,
  public.events
  restart identity;
commit;
