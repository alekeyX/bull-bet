// Comprueba que los scripts de supabase/scripts/ funcionan sobre las migraciones reales.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createDatabase, rpc } from './harness.mjs';

const script = (name) => readFileSync(new URL(`../scripts/${name}`, import.meta.url), 'utf8');

test('bootstrap-event.sql crea el evento DEMO y reset-event.sql permite empezar de cero', async () => {
  const { db } = await createDatabase();

  await db.exec(script('bootstrap-event.sql'));
  const login = await rpc(db, 'admin_login', { p_password: 'CAMBIA-esta-clave-larga' });
  assert.equal(login.ok, true);

  const { token } = await rpc(db, 'admin_create_player', { p_admin_token: login.token, p_name: 'Ana' });
  const round = await rpc(db, 'admin_create_round', { p_admin_token: login.token, p_rider_player_id: null, p_rider_name: 'Invitado' });
  await rpc(db, 'admin_open_betting', { p_admin_token: login.token, p_round_id: round.id });
  await rpc(db, 'place_bet', {
    p_player_token: token, p_round_id: round.id, p_option_id: round.markets[0].options[0].id, p_amount: 500, p_idempotency_key: randomUUID(),
  });

  await db.exec(script('reset-event.sql'));
  for (const table of ['public.events', 'public.players', 'public.bets', 'public.transactions', 'private.admin_sessions']) {
    const { rows } = await db.query(`select count(*)::int as n from ${table}`);
    assert.equal(rows[0].n, 0, `${table} debería quedar vacía`);
  }

  await db.exec(script('bootstrap-event.sql'));
  const state = await rpc(db, 'get_public_state');
  assert.equal(state.event.mode, 'DEMO');
  assert.equal(state.rounds.length, 0);
  assert.equal(state.leaderboard.length, 0);
});
