-- =============================================================================
-- Bull Bets · Crear el evento (ejecutar UNA sola vez, después de las migraciones)
-- Supabase → SQL Editor → pegar, cambiar los valores y ejecutar.
-- =============================================================================
-- · p_name: nombre que verá todo el mundo.
-- · p_admin_password: contraseña del panel del organizador (mínimo 10
--   caracteres). Se guarda con bcrypt; no queda en texto plano en la base.
--   ¡Cámbiala antes de ejecutar!
-- · p_initial_balance_bs: créditos DEMO iniciales por participante (en Bs).
-- · p_minimum_bet_bs: apuesta mínima (en Bs, no menor a 5).
-- El evento se crea siempre en modo DEMO: la base de datos no admite otro modo.
-- El saldo inicial (antes de la primera apuesta) y la apuesta mínima se pueden cambiar luego en el panel.

select private.bootstrap_event(
  p_name               => 'Noche de Toro Mecánico',
  p_admin_password     => 'CAMBIA-esta-clave-larga',
  p_initial_balance_bs => 100,
  p_minimum_bet_bs     => 5
);

-- ¿Olvidaste la contraseña? Cámbiala (cierra todas las sesiones abiertas):
-- select private.set_admin_password('otra-clave-larga-y-secreta');
