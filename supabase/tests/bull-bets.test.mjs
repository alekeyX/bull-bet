// Pruebas de integración del backend de Bull Bets sobre PostgreSQL real (PGlite).
// Ejecutar con:  npm run test:db
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDatabase, rpc, rpcError, sqlError, runAs } from './harness.mjs';

const ADMIN_PASSWORD = 'clave-de-prueba-123';
const { db } = await createDatabase();

const ctx = { admin: '', players: {}, tokens: {} };

const bs = (value) => Math.round(value * 100);
const balanceOf = async (name) => (await rpc(db, 'get_my_state', { p_player_token: ctx.tokens[name] })).balance;
const publicState = () => rpc(db, 'get_public_state');
const roundById = async (id) => (await publicState()).rounds.find((r) => r.id === id);
const timeMarket = (round) => round.markets.find((m) => m.kind === 'TIME');
const special = (round, question) => {
  const market = round.markets.find((m) => m.kind === 'SPECIAL' && m.question === question);
  assert.ok(market, `No existe la apuesta especial "${question}"`);
  return market;
};
const sideOf = (round, question, side) => special(round, question).options.find((o) => o.kind === side);
const optionByLabel = (round, label) => {
  const option = timeMarket(round).options.find((o) => o.label === label);
  assert.ok(option, `No existe la opción "${label}"`);
  return option;
};
const betOn = (name, round, option, amount, key = randomUUID()) =>
  rpc(db, 'place_bet', {
    p_player_token: ctx.tokens[name],
    p_round_id: round.id,
    p_option_id: option.id,
    p_amount: amount,
    p_idempotency_key: key,
  });
const bet = (name, round, label, amount, key) => betOn(name, round, optionByLabel(round, label), amount, key);
const newRound = async (riderName) => {
  const riderId = ctx.players[riderName] ?? null;
  return rpc(db, 'admin_create_round', {
    p_admin_token: ctx.admin,
    p_rider_player_id: riderId,
    p_rider_name: riderId ? null : riderName,
  });
};
const addSpecial = (round, question) =>
  rpc(db, 'admin_add_special_market', { p_admin_token: ctx.admin, p_round_id: round.id, p_question: question });
const open = (round) => rpc(db, 'admin_open_betting', { p_admin_token: ctx.admin, p_round_id: round.id });
const close = (round) => rpc(db, 'admin_close_betting', { p_admin_token: ctx.admin, p_round_id: round.id });
const settleArgs = (round, seconds, outcomes = {}) => ({
  p_admin_token: ctx.admin,
  p_round_id: round.id,
  p_duration_seconds: seconds,
  p_special_outcomes: outcomes,
});
const settle = (round, seconds, outcomes) => rpc(db, 'admin_settle_round', settleArgs(round, seconds, outcomes));
const preview = (round, seconds, outcomes) => rpc(db, 'admin_preview_settlement', settleArgs(round, seconds, outcomes));
const winnersOf = (market) => market.winners.map((w) => [w.playerName, w.staked, w.prize]);
const overview = () => rpc(db, 'admin_get_overview', { p_admin_token: ctx.admin });
const assertLedgerConsistent = async () => {
  const { ledger } = await overview();
  assert.equal(ledger.consistent, true, `Libro inconsistente: ${JSON.stringify(ledger)}`);
};
const updateEvent = (initial, minimum = 500) =>
  rpc(db, 'admin_update_event', {
    p_admin_token: ctx.admin, p_name: 'Noche Bull Bets', p_minimum_bet: minimum, p_initial_balance: initial,
  });

// ---------------------------------------------------------------------------
test('arranque del evento y modo DEMO bloqueado', async () => {
  const anonBootstrap = await sqlError(
    db, `select private.bootstrap_event('X', 'una-clave-larga')`, [], 'anon');
  assert.match(anonBootstrap, /permission denied/);

  await db.query(`select private.bootstrap_event('Noche Bull Bets', $1)`, [ADMIN_PASSWORD]);
  const state = await publicState();
  assert.equal(state.event.name, 'Noche Bull Bets');
  assert.equal(state.event.mode, 'DEMO');
  assert.equal(state.event.currency, 'BOB');
  assert.equal(state.event.minimumBet, 500);
  assert.equal(state.event.initialBalance, 10000);
  assert.equal('prizePercentages' in state.event, false);

  const second = await sqlError(db, `select private.bootstrap_event('Otro', 'una-clave-larga')`);
  assert.equal(second, 'EVENT_ALREADY_EXISTS');

  const realMoney = await sqlError(db, `update public.events set mode = 'REAL'`);
  assert.match(realMoney, /events_demo_only/);
});

test('inicio de sesión del administrador con límite de intentos', async () => {
  const wrong = await rpc(db, 'admin_login', { p_password: 'incorrecta' });
  assert.deepEqual(wrong, { ok: false, error: 'INVALID_CREDENTIALS' });

  const login = await rpc(db, 'admin_login', { p_password: ADMIN_PASSWORD });
  assert.equal(login.ok, true);
  assert.equal(login.token.length, 48);
  ctx.admin = login.token;

  for (let i = 0; i < 8; i++) await rpc(db, 'admin_login', { p_password: `mala-${i}` });
  const blocked = await rpc(db, 'admin_login', { p_password: ADMIN_PASSWORD });
  assert.deepEqual(blocked, { ok: false, error: 'TOO_MANY_ATTEMPTS' });
  await db.exec('delete from private.admin_login_attempts');

  // Sesiones caducadas o revocadas no sirven.
  const temp = (await rpc(db, 'admin_login', { p_password: ADMIN_PASSWORD })).token;
  await rpc(db, 'admin_logout', { p_admin_token: temp });
  assert.equal(await rpcError(db, 'admin_get_overview', { p_admin_token: temp }), 'ADMIN_UNAUTHORIZED');
  assert.equal(await rpcError(db, 'admin_get_overview', { p_admin_token: 'x'.repeat(48) }), 'ADMIN_UNAUTHORIZED');
  assert.equal(await rpcError(db, 'admin_get_overview', { p_admin_token: null }), 'ADMIN_UNAUTHORIZED');
});

test('registro de participantes con saldo inicial en el libro', async () => {
  for (const name of ['Ana', 'Beto', 'Carla', 'Dani', 'Eva', 'Fede']) {
    const created = await rpc(db, 'admin_create_player', { p_admin_token: ctx.admin, p_name: name });
    ctx.players[name] = created.player.id;
    ctx.tokens[name] = created.token;
  }
  assert.equal(await balanceOf('Ana'), 10000);

  assert.equal(
    await rpcError(db, 'admin_create_player', { p_admin_token: ctx.admin, p_name: '  ana ' }),
    'PLAYER_NAME_TAKEN',
  );
  assert.equal(
    await rpcError(db, 'admin_create_player', { p_admin_token: ctx.tokens.Ana, p_name: 'Hacker' }),
    'ADMIN_UNAUTHORIZED',
  );

  // Cambiar el saldo inicial antes de la primera apuesta genera ajustes auditables.
  await updateEvent(15000);
  assert.equal(await balanceOf('Beto'), 15000);
  await updateEvent(10000);
  assert.equal(await balanceOf('Beto'), 10000);
  const adjustments = (await overview()).transactions.filter((t) => t.type === 'ADJUSTMENT');
  assert.equal(adjustments.length, 12);

  assert.equal(
    await rpcError(db, 'admin_update_event', {
      p_admin_token: ctx.admin, p_name: 'X', p_minimum_bet: 400, p_initial_balance: 10000,
    }),
    'BET_BELOW_MINIMUM',
  );
  await assertLedgerConsistent();
});

test('RLS y privilegios: la API pública no puede leer ni escribir datos sensibles', async () => {
  for (const sql of [
    'select * from public.bets',
    'select * from public.transactions',
    'select * from private.player_credentials',
    'select * from private.admin_sessions',
    `insert into public.transactions (player_id, type, amount, description) values ('${ctx.players.Ana}', 'ADJUSTMENT', 999999, 'hack')`,
    `update public.players set name = 'hack'`,
    `update public.events set initial_balance = 1`,
    `delete from public.rounds`,
    `insert into public.market_results (market_id, round_id, total_pool, winning_stake, bets_count, winners_count, resolution) values (gen_random_uuid(), gen_random_uuid(), 0, 0, 0, 0, 'NO_BETS')`,
    `insert into public.markets (round_id, kind, question, position) values (gen_random_uuid(), 'SPECIAL', 'hack', 1)`,
    `select private.player_balance('${ctx.players.Ana}')`,
    `select private.replace_time_options(gen_random_uuid(), array[1]::numeric[])`,
  ]) {
    for (const role of ['anon', 'authenticated']) {
      const error = await sqlError(db, sql, [], role);
      assert.match(error, /permission denied/, `${role} no debería poder: ${sql}`);
    }
  }

  // Lo público sí es legible (solo lectura).
  const players = await runAs(db, 'anon', 'select id, name from public.players');
  assert.equal(players.rows.length, 6);
  const columns = await sqlError(db, 'select token_hash from public.players', [], 'anon');
  assert.match(columns, /column "token_hash" does not exist/);
});

test('ronda completa: apuestas, validaciones, idempotencia y reparto proporcional', async () => {
  let round = await newRound('Fede');
  assert.equal(round.status, 'PENDING');
  assert.deepEqual(round.markets.map((m) => [m.kind, m.question]), [['TIME', '¿Cuánto aguantará?']]);
  assert.deepEqual(
    timeMarket(round).options.map((o) => [o.label, o.minimumSeconds, o.maximumSeconds]),
    [['Menos de 10 s', 0, 10], ['Entre 10 y 20 s', 10, 20], ['Entre 20 y 30 s', 20, 30], ['30 s o más', 30, null]],
  );

  assert.equal(await rpcError(db, 'place_bet', {
    p_player_token: ctx.tokens.Ana, p_round_id: round.id, p_option_id: optionByLabel(round, 'Menos de 10 s').id,
    p_amount: 500, p_idempotency_key: randomUUID(),
  }), 'ROUND_NOT_OPEN');

  round = await open(round);
  assert.equal(round.status, 'OPEN');

  const anaKey = randomUUID();
  const first = await bet('Ana', round, 'Menos de 10 s', bs(20), anaKey);
  assert.equal(first.duplicate, false);
  assert.equal(first.balance, 8000);
  // La señal lleva lo apostado a cada opción para actualizar las cuotas en vivo.
  assert.equal(first.signal.marketPool, 2000);
  assert.deepEqual(first.signal.options.map((o) => o.staked), [2000, 0, 0, 0]);

  // Reintento de red con la misma clave: NO se duplica.
  const retry = await bet('Ana', round, 'Menos de 10 s', bs(20), anaKey);
  assert.equal(retry.duplicate, true);
  assert.equal(retry.bet.id, first.bet.id);
  assert.equal(retry.balance, 8000);
  assert.equal(await rpcError(db, 'place_bet', {
    p_player_token: ctx.tokens.Ana, p_round_id: round.id, p_option_id: optionByLabel(round, 'Entre 10 y 20 s').id,
    p_amount: bs(20), p_idempotency_key: anaKey,
  }), 'IDEMPOTENCY_KEY_REUSED');

  await bet('Beto', round, 'Entre 10 y 20 s', bs(15));
  await bet('Carla', round, 'Entre 10 y 20 s', bs(30));
  await bet('Dani', round, 'Entre 10 y 20 s', bs(10));
  await bet('Eva', round, 'Entre 20 y 30 s', bs(25));

  const anyOption = optionByLabel(round, 'Menos de 10 s').id;
  const errors = [];
  for (const attempt of [
    () => rpcError(db, 'place_bet', { p_player_token: ctx.tokens.Eva, p_round_id: round.id, p_option_id: anyOption, p_amount: 499, p_idempotency_key: randomUUID() }),
    () => rpcError(db, 'place_bet', { p_player_token: ctx.tokens.Eva, p_round_id: round.id, p_option_id: anyOption, p_amount: bs(75.01), p_idempotency_key: randomUUID() }),
    () => rpcError(db, 'place_bet', { p_player_token: ctx.tokens.Fede, p_round_id: round.id, p_option_id: anyOption, p_amount: 500, p_idempotency_key: randomUUID() }),
    () => rpcError(db, 'place_bet', { p_player_token: ctx.tokens.Eva, p_round_id: round.id, p_option_id: randomUUID(), p_amount: 500, p_idempotency_key: randomUUID() }),
    () => rpcError(db, 'place_bet', { p_player_token: 'f'.repeat(48), p_round_id: round.id, p_option_id: anyOption, p_amount: 500, p_idempotency_key: randomUUID() }),
    () => rpcError(db, 'place_bet', { p_player_token: ctx.tokens.Eva, p_round_id: round.id, p_option_id: anyOption, p_amount: 500, p_idempotency_key: null }),
  ]) {
    errors.push(await attempt());
  }
  assert.deepEqual(errors, [
    'BET_BELOW_MINIMUM', 'INSUFFICIENT_BALANCE', 'RIDER_CANNOT_BET',
    'OPTION_NOT_FOUND', 'PLAYER_UNAUTHORIZED', 'IDEMPOTENCY_KEY_REQUIRED',
  ]);

  round = await roundById(round.id);
  assert.equal(round.pool, bs(100));
  assert.equal(round.betsCount, 5);
  // Lo apostado por opción (base de las cuotas): 20 · 55 · 25 · 0.
  assert.deepEqual(timeMarket(round).options.map((o) => [o.staked, o.betsCount]), [[2000, 1], [5500, 3], [2500, 1], [0, 0]]);

  // Solo se liquida una ronda cerrada.
  assert.equal(await rpcError(db, 'admin_settle_round', settleArgs(round, 12.5)), 'ROUND_NOT_CLOSED');

  round = await close(round);
  assert.equal(round.status, 'CLOSED');
  assert.equal(await rpcError(db, 'place_bet', {
    p_player_token: ctx.tokens.Eva, p_round_id: round.id, p_option_id: anyOption,
    p_amount: 500, p_idempotency_key: randomUUID(),
  }), 'ROUND_NOT_OPEN');
  // Un reintento de una apuesta ya confirmada sigue respondiendo sin duplicar.
  assert.equal((await bet('Ana', round, 'Menos de 10 s', bs(20), anaKey)).duplicate, true);

  // Pozo Bs 100, a «Entre 10 y 20 s» se apostaron Bs 55:
  //   Beto 15/55 → 2727,27 · Carla 30/55 → 5454,54 · Dani 10/55 → 1818,18
  //   Redondeo hacia abajo (9999) y el centavo sobrante a la primera apuesta acertada (Beto).
  const plan = await preview(round, 12.5);
  assert.equal(plan.markets.length, 1);
  assert.equal(plan.markets[0].resolution, 'PAID');
  assert.equal(plan.markets[0].winningStake, 5500);
  assert.equal(plan.markets[0].winningOption.label, 'Entre 10 y 20 s');
  assert.deepEqual(winnersOf(plan.markets[0]), [['Carla', 3000, 5454], ['Beto', 1500, 2728], ['Dani', 1000, 1818]]);
  assert.equal((await roundById(round.id)).status, 'CLOSED', 'La vista previa no debe escribir');

  const settled = await settle(round, 12.5);
  assert.equal(settled.status, 'FINISHED');
  assert.equal(settled.durationSeconds, 12.5);
  assert.equal(settled.pool, bs(100));
  const result = timeMarket(settled).result;
  assert.equal(result.totalPool, bs(100));
  assert.equal(result.winnersCount, 3);
  assert.deepEqual(winnersOf(result), [['Carla', 3000, 5454], ['Beto', 1500, 2728], ['Dani', 1000, 1818]]);
  assert.equal(result.winners.reduce((sum, w) => sum + w.prize, 0), result.totalPool, 'Se reparte el pozo completo');
  assert.equal(optionByLabel(settled, 'Entre 10 y 20 s').isWinner, true);
  assert.equal(optionByLabel(settled, 'Menos de 10 s').isWinner, false);

  // Liquidación única.
  assert.equal(await rpcError(db, 'admin_settle_round', settleArgs(round, 5)), 'ROUND_ALREADY_SETTLED');

  const balances = {};
  for (const name of Object.keys(ctx.tokens)) balances[name] = await balanceOf(name);
  assert.deepEqual(balances, { Ana: 8000, Beto: 11228, Carla: 12454, Dani: 10818, Eva: 7500, Fede: 10000 });

  const anaState = await rpc(db, 'get_my_state', { p_player_token: ctx.tokens.Ana });
  assert.deepEqual([anaState.bets[0].status, anaState.bets[0].prize], ['WRONG', null]);
  const betoState = await rpc(db, 'get_my_state', { p_player_token: ctx.tokens.Beto });
  assert.deepEqual([betoState.bets[0].status, betoState.bets[0].prize, betoState.bets[0].marketKind], ['CORRECT', 2728, 'TIME']);

  const { leaderboard } = await publicState();
  assert.deepEqual(leaderboard.map((r) => [r.position, r.name]),
    [[1, 'Carla'], [2, 'Beto'], [3, 'Dani'], [4, 'Fede'], [5, 'Ana'], [6, 'Eva']]);
  assert.deepEqual(
    [leaderboard[0].balance, leaderboard[0].correctBets, leaderboard[0].totalPrizes, leaderboard[0].totalBet],
    [12454, 1, 5454, 3000],
  );
  await assertLedgerConsistent();
});

test('varias apuestas de una persona: cada una cobra en proporción y el redondeo no pierde centavos', async () => {
  let round = await open(await newRound('Eva'));
  await bet('Ana', round, 'Menos de 10 s', 700);
  await bet('Ana', round, 'Menos de 10 s', 500);
  await bet('Beto', round, 'Menos de 10 s', 500);
  await bet('Carla', round, '30 s o más', 533);
  round = await close(round);

  // Pozo 2233 · acertado 1700:  Ana 919,47 + 656,76 · Beto 656,76 → 919 + 656 + 656 = 2231;
  // los 2 centavos sobrantes van a las dos primeras apuestas acertadas (las de Ana).
  const settled = await settle(round, 3.21);
  const result = timeMarket(settled).result;
  assert.equal(result.totalPool, 2233);
  assert.deepEqual(winnersOf(result), [['Ana', 1200, 1577], ['Beto', 500, 656]]);
  assert.equal(result.winnersCount, 2, 'Una persona cuenta una vez aunque acierte varias apuestas');
  assert.equal(result.winners.reduce((sum, w) => sum + w.prize, 0), result.totalPool);

  const anaBets = (await rpc(db, 'get_my_state', { p_player_token: ctx.tokens.Ana })).bets;
  assert.deepEqual(anaBets.slice(0, 2).map((b) => [b.amount, b.prize]), [[500, 657], [700, 920]]);
  await assertLedgerConsistent();
});

test('centavos sobrantes: hora del servidor y, ante empate exacto, número secuencial', async () => {
  let round = await open(await newRound('Ana'));
  const b1 = await bet('Carla', round, 'Entre 20 y 30 s', 500);
  const b2 = await bet('Beto', round, 'Entre 20 y 30 s', 500);
  const b3 = await bet('Dani', round, 'Entre 20 y 30 s', 500);
  const b4 = await bet('Eva', round, 'Entre 20 y 30 s', 500);
  await bet('Fede', round, 'Menos de 10 s', 502);
  round = await close(round);

  // Forzamos marcas de tiempo idénticas (solo posible desactivando la protección).
  await db.exec('alter table public.bets disable trigger bets_guard');
  await db.query(`update public.bets set created_at = '2026-12-11 22:00:00+00' where id = any($1)`,
    [[b1.bet.id, b2.bet.id, b3.bet.id]]);
  await db.query(`update public.bets set created_at = '2026-12-11 21:59:59+00' where id = $1`, [b4.bet.id]);
  await db.exec('alter table public.bets enable trigger bets_guard');
  assert.ok(b1.bet.sequenceNumber < b2.bet.sequenceNumber && b2.bet.sequenceNumber < b3.bet.sequenceNumber);

  // Pozo 2502 entre 4 apuestas iguales = 625,5 c/u → 625 y sobran 2 centavos:
  // Eva (confirmó antes) y Carla (mismo segundo que Beto y Dani, pero secuencia menor).
  const plan = await preview(round, 25);
  assert.deepEqual(plan.markets[0].winners.map((w) => [w.playerName, w.prize]),
    [['Eva', 626], ['Carla', 626], ['Beto', 625], ['Dani', 625]]);

  const settled = await settle(round, 25);
  assert.deepEqual(timeMarket(settled).result.winners.map((w) => [w.playerName, w.prize]),
    [['Eva', 626], ['Carla', 626], ['Beto', 625], ['Dani', 625]]);
  await assertLedgerConsistent();
});

test('sin ganadores: cada pozo queda pendiente hasta que el organizador decide', async () => {
  let round = await newRound('Beto');
  round = await addSpecial(round, '¿Se quita el sombrero?');
  round = await open(round);
  await bet('Ana', round, 'Menos de 10 s', 1000);
  await bet('Carla', round, 'Menos de 10 s', 800);
  await betOn('Dani', round, sideOf(round, '¿Se quita el sombrero?', 'YES'), 600);
  round = await close(round);
  const before = { Ana: await balanceOf('Ana'), Carla: await balanceOf('Carla'), Fede: await balanceOf('Fede') };

  // 45 s («30 s o más», sin apuestas) y el sombrero NO se cayó (nadie apostó «No»).
  const settled = await settle(round, 45, { [special(round, '¿Se quita el sombrero?').id]: false });
  const time = timeMarket(settled).result;
  const hat = special(settled, '¿Se quita el sombrero?').result;
  assert.deepEqual([time.resolution, time.totalPool, time.winners.length], ['PENDING_DECISION', 1800, 0]);
  assert.deepEqual([hat.resolution, hat.totalPool], ['PENDING_DECISION', 600]);
  assert.equal(await balanceOf('Ana'), before.Ana, 'No se reparte entre quienes no acertaron');
  await assertLedgerConsistent();
  assert.equal(await rpcError(db, 'admin_finish_event', { p_admin_token: ctx.admin }), 'POOLS_PENDING_DECISION');

  const timeId = timeMarket(settled).id;
  assert.equal(await rpcError(db, 'admin_resolve_unclaimed_pool', {
    p_admin_token: ctx.admin, p_market_id: timeId, p_decision: 'REFUND', p_player_id: null, p_note: '',
  }), 'INVALID_NOTE');

  let resolved = await rpc(db, 'admin_resolve_unclaimed_pool', {
    p_admin_token: ctx.admin, p_market_id: timeId, p_decision: 'REFUND', p_player_id: null,
    p_note: 'Nadie acertó: se devuelve todo',
  });
  assert.equal(timeMarket(resolved).result.resolution, 'REFUNDED');
  assert.equal(await balanceOf('Ana'), before.Ana + 1000);
  assert.equal(await balanceOf('Carla'), before.Carla + 800);
  assert.equal(await rpcError(db, 'admin_resolve_unclaimed_pool', {
    p_admin_token: ctx.admin, p_market_id: timeId, p_decision: 'REFUND', p_player_id: null, p_note: 'otra vez',
  }), 'NOTHING_TO_RESOLVE');

  // El otro pozo se entrega a un participante, con motivo.
  resolved = await rpc(db, 'admin_resolve_unclaimed_pool', {
    p_admin_token: ctx.admin, p_market_id: special(settled, '¿Se quita el sombrero?').id, p_decision: 'AWARD',
    p_player_id: ctx.players.Fede, p_note: 'Votación del público',
  });
  const awarded = special(resolved, '¿Se quita el sombrero?').result;
  assert.deepEqual([awarded.resolution, awarded.awardedPlayerName], ['AWARDED', 'Fede']);
  assert.equal(await balanceOf('Fede'), before.Fede + 600);
  // La foto del mercado se conserva aunque las apuestas se hayan devuelto.
  assert.equal(timeMarket(resolved).pool, 1800);
  assert.equal(optionByLabel(resolved, 'Menos de 10 s').staked, 1800);
  await assertLedgerConsistent();
});

test('cancelación con reembolso transaccional', async () => {
  let round = await open(await newRound('Carla'));
  await bet('Ana', round, 'Menos de 10 s', 1000);
  await bet('Beto', round, 'Entre 10 y 20 s', 2000);
  const before = { Ana: await balanceOf('Ana'), Beto: await balanceOf('Beto') };

  const cancelled = await rpc(db, 'admin_cancel_round', {
    p_admin_token: ctx.admin, p_round_id: round.id, p_reason: 'Falla del toro mecánico',
  });
  assert.equal(cancelled.round.status, 'CANCELLED');
  assert.equal(cancelled.refundedBets, 2);
  assert.equal(cancelled.refundedAmount, 3000);
  assert.equal(cancelled.round.pool, 0);
  assert.equal(await balanceOf('Ana'), before.Ana + 1000);
  assert.equal(await balanceOf('Beto'), before.Beto + 2000);

  assert.equal(await rpcError(db, 'admin_cancel_round', {
    p_admin_token: ctx.admin, p_round_id: round.id, p_reason: 'otra vez',
  }), 'ROUND_NOT_CANCELLABLE');
  assert.equal(await rpcError(db, 'admin_settle_round', settleArgs(round, 10)), 'ROUND_NOT_CLOSED');
  await assertLedgerConsistent();
});

test('tipos de apuesta: categorías configurables y especiales de Sí/No con pozo propio', async () => {
  let round = await newRound('Dani');
  round = await rpc(db, 'admin_set_time_options', {
    p_admin_token: ctx.admin, p_round_id: round.id, p_cut_points: [15, 5, 7.5, 5],
  });
  assert.deepEqual(timeMarket(round).options.map((o) => o.label),
    ['Menos de 5 s', 'Entre 5 y 7,5 s', 'Entre 7,5 y 15 s', '15 s o más']);

  for (const cuts of [[], [0], [-1], [10000], [1.234]]) {
    assert.equal(await rpcError(db, 'admin_set_time_options', {
      p_admin_token: ctx.admin, p_round_id: round.id, p_cut_points: cuts,
    }), 'INVALID_CUT_POINTS', `cortes ${JSON.stringify(cuts)}`);
  }

  // La restricción de exclusión impide solapamientos incluso fuera de la API,
  // y una opción de Sí/No no puede colarse en el mercado de tiempo.
  const insertOption = (kind, min, max) => sqlError(db,
    `insert into public.betting_options (round_id, market_id, kind, label, minimum_seconds, maximum_seconds, position)
     values ($1, $2, $3, 'Colada', $4, $5, 9)`, [round.id, timeMarket(round).id, kind, min, max]);
  assert.match(await insertOption('TIME_RANGE', 6, 8), /betting_options_no_overlap/);
  assert.equal(await insertOption('YES', null, null), 'INVALID_OPTION_KIND');

  round = await addSpecial(round, '¿Se cae de cabeza?');
  assert.deepEqual(special(round, '¿Se cae de cabeza?').options.map((o) => [o.kind, o.label]), [['YES', 'Sí'], ['NO', 'No']]);
  assert.equal(await rpcError(db, 'admin_add_special_market', {
    p_admin_token: ctx.admin, p_round_id: round.id, p_question: '¿se cae de CABEZA?',
  }), 'SPECIAL_ALREADY_EXISTS');

  const other = await newRound('Eva');
  round = await open(round);
  assert.equal(await rpcError(db, 'admin_open_betting', { p_admin_token: ctx.admin, p_round_id: other.id }),
    'ANOTHER_ROUND_OPEN');
  assert.equal(await rpcError(db, 'admin_set_time_options', {
    p_admin_token: ctx.admin, p_round_id: round.id, p_cut_points: [10],
  }), 'MARKET_LOCKED');

  // Se puede añadir (y quitar si nadie apostó) una especial con la ronda abierta.
  round = await addSpecial(round, '¿Pierde el sombrero?');
  const hat = special(round, '¿Pierde el sombrero?');
  round = await rpc(db, 'admin_remove_special_market', { p_admin_token: ctx.admin, p_market_id: hat.id });
  assert.equal(round.markets.some((m) => m.id === hat.id), false);

  const head = special(round, '¿Se cae de cabeza?');
  await betOn('Ana', round, sideOf(round, '¿Se cae de cabeza?', 'YES'), 500);
  await betOn('Eva', round, sideOf(round, '¿Se cae de cabeza?', 'NO'), 1500);
  await bet('Beto', round, 'Entre 7,5 y 15 s', 500);
  await bet('Carla', round, 'Menos de 5 s', 500);
  assert.equal(await rpcError(db, 'admin_remove_special_market', { p_admin_token: ctx.admin, p_market_id: head.id }),
    'OPTION_HAS_BETS');
  round = await close(round);

  // Lo ocurrido en las especiales es obligatorio y debe referirse a esta ronda;
  // un error no deja rastro.
  for (const [outcomes, code] of [
    [{}, 'SPECIAL_OUTCOME_MISSING'],
    [{ [head.id]: true, [randomUUID()]: true }, 'INVALID_SPECIAL_OUTCOMES'],
    [{ [head.id]: 'sí' }, 'INVALID_SPECIAL_OUTCOMES'],
  ]) {
    assert.equal(await rpcError(db, 'admin_settle_round', settleArgs(round, 8, outcomes)), code);
  }
  assert.equal((await roundById(round.id)).status, 'CLOSED');

  // Cada tipo de apuesta reparte SU pozo: tiempo (Bs 10) y cabeza (Bs 20).
  const settled = await settle(round, 8, { [head.id]: true });
  assert.equal(settled.pool, 3000);
  assert.deepEqual(winnersOf(timeMarket(settled).result), [['Beto', 500, 1000]]);
  assert.deepEqual(winnersOf(special(settled, '¿Se cae de cabeza?').result), [['Ana', 500, 2000]]);
  assert.equal(sideOf(settled, '¿Se cae de cabeza?', 'YES').isWinner, true);
  assert.equal(sideOf(settled, '¿Se cae de cabeza?', 'NO').isWinner, false);

  // Una ronda nueva hereda las categorías de la ronda anterior, pero no sus especiales.
  await rpc(db, 'admin_set_time_options', { p_admin_token: ctx.admin, p_round_id: other.id, p_cut_points: [15, 40] });
  const next = await newRound('Fede');
  assert.deepEqual(timeMarket(next).options.map((o) => o.label), ['Menos de 15 s', 'Entre 15 y 40 s', '40 s o más']);
  assert.equal(next.markets.length, 1);
  await rpc(db, 'admin_cancel_round', { p_admin_token: ctx.admin, p_round_id: other.id, p_reason: 'Duplicada' });
  await rpc(db, 'admin_cancel_round', { p_admin_token: ctx.admin, p_round_id: next.id, p_reason: 'Duplicada' });
  await assertLedgerConsistent();
});

test('ronda sin apuestas', async () => {
  let round = await addSpecial(await newRound('Fede'), '¿Saluda al público?');
  round = await close(await open(round));
  const settled = await settle(round, 11, { [special(round, '¿Saluda al público?').id]: false });
  assert.deepEqual(settled.markets.map((m) => [m.kind, m.result.resolution, m.result.totalPool]),
    [['TIME', 'NO_BETS', 0], ['SPECIAL', 'NO_BETS', 0]]);
});

test('registros inmutables incluso para el propietario de la base', async () => {
  const anyBet = (await db.query('select id from public.bets limit 1')).rows[0].id;
  assert.equal(await sqlError(db, `update public.transactions set amount = 1`), 'IMMUTABLE_RECORD');
  assert.equal(await sqlError(db, `delete from public.transactions`), 'IMMUTABLE_RECORD');
  assert.equal(await sqlError(db, `update public.bets set amount = 999 where id = $1`, [anyBet]), 'IMMUTABLE_RECORD');
  assert.equal(await sqlError(db, `delete from public.bets where id = $1`, [anyBet]), 'IMMUTABLE_RECORD');
  assert.equal(await sqlError(db, `update public.bets set status = 'PLACED' where id = $1`, [anyBet]), 'INVALID_BET_TRANSITION');
  assert.equal(await sqlError(db, `update public.rounds set duration_seconds = 1 where status = 'FINISHED'`), 'IMMUTABLE_RECORD');
  assert.equal(await sqlError(db, `update public.market_results set total_pool = 1`), 'IMMUTABLE_RECORD');
  assert.equal(await sqlError(db, `delete from public.market_results`), 'IMMUTABLE_RECORD');
  const finished = `select id from public.rounds where status = 'FINISHED'`;
  assert.equal(await sqlError(db, `update public.markets set question = 'x' where round_id in (${finished})`), 'MARKET_LOCKED');
  assert.equal(await sqlError(db, `delete from public.betting_options where round_id in (${finished})`), 'MARKET_LOCKED');
  assert.equal(
    await sqlError(db, `insert into public.transactions (player_id, type, amount, description) values ($1, 'ADJUSTMENT', -999999, 'x')`,
      [ctx.players.Ana]),
    'INSUFFICIENT_BALANCE',
  );
});

test('acceso: regenerar enlace y desactivar participantes', async () => {
  const oldToken = ctx.tokens.Eva;
  const regenerated = await rpc(db, 'admin_regenerate_player_token', {
    p_admin_token: ctx.admin, p_player_id: ctx.players.Eva,
  });
  assert.equal(await rpcError(db, 'get_my_state', { p_player_token: oldToken }), 'PLAYER_UNAUTHORIZED');
  ctx.tokens.Eva = regenerated.token;
  assert.equal((await rpc(db, 'get_my_state', { p_player_token: ctx.tokens.Eva })).player.name, 'Eva');

  await rpc(db, 'admin_set_player_active', { p_admin_token: ctx.admin, p_player_id: ctx.players.Eva, p_active: false });
  assert.equal(await rpcError(db, 'get_my_state', { p_player_token: ctx.tokens.Eva }), 'PLAYER_UNAUTHORIZED');
  assert.equal((await publicState()).leaderboard.some((r) => r.name === 'Eva'), false);
  await rpc(db, 'admin_set_player_active', { p_admin_token: ctx.admin, p_player_id: ctx.players.Eva, p_active: true });
  assert.equal((await publicState()).leaderboard.some((r) => r.name === 'Eva'), true);
});

test('el saldo inicial queda bloqueado tras la primera apuesta', async () => {
  assert.equal(await rpcError(db, 'admin_update_event', {
    p_admin_token: ctx.admin, p_name: 'Noche Bull Bets', p_minimum_bet: 500, p_initial_balance: 20000,
  }), 'INITIAL_BALANCE_LOCKED');
});

test('registro propio: cada persona se da de alta con su nombre y recién entonces puede apostar', async () => {
  assert.equal((await publicState()).event.registrationOpen, true);

  // Sin registro (sin token personal) no se puede apostar.
  const round = await open(await newRound('Ana'));
  const option = timeMarket(round).options[0];
  assert.equal(await rpcError(db, 'place_bet', {
    p_player_token: null, p_round_id: round.id, p_option_id: option.id, p_amount: 500, p_idempotency_key: randomUUID(),
  }), 'PLAYER_UNAUTHORIZED');

  const gabi = await rpc(db, 'register_player', { p_name: '  Gabi  ' });
  assert.equal(gabi.player.name, 'Gabi');
  assert.match(gabi.token, /^[0-9a-f]{48}$/);
  ctx.players.Gabi = gabi.player.id;
  ctx.tokens.Gabi = gabi.token;
  const me = await rpc(db, 'get_my_state', { p_player_token: gabi.token });
  assert.deepEqual([me.player.name, me.balance], ['Gabi', 10000]);
  assert.ok((await publicState()).leaderboard.some((r) => r.name === 'Gabi'));

  // Con el token que recibió al registrarse ya puede apostar.
  const placed = await betOn('Gabi', round, option, 500);
  assert.equal(placed.balance, 9500);
  await rpc(db, 'admin_cancel_round', { p_admin_token: ctx.admin, p_round_id: round.id, p_reason: 'Prueba de registro' });
  assert.equal(await balanceOf('Gabi'), 10000);

  // Nombres únicos (sin distinguir mayúsculas ni espacios) y válidos.
  assert.equal(await rpcError(db, 'register_player', { p_name: ' ANA ' }), 'PLAYER_NAME_TAKEN');
  assert.equal(await rpcError(db, 'register_player', { p_name: '   ' }), 'INVALID_PLAYER_NAME');
  assert.equal(await rpcError(db, 'register_player', { p_name: 'x'.repeat(41) }), 'INVALID_PLAYER_NAME');

  // El organizador puede cerrar el registro; él sigue pudiendo añadir participantes.
  const closed = await rpc(db, 'admin_set_registration_open', { p_admin_token: ctx.admin, p_open: false });
  assert.equal(closed.registrationOpen, false);
  assert.equal((await publicState()).event.registrationOpen, false);
  assert.equal(await rpcError(db, 'register_player', { p_name: 'Hugo' }), 'REGISTRATION_CLOSED');
  assert.equal(await rpcError(db, 'admin_set_registration_open', { p_admin_token: ctx.tokens.Ana, p_open: true }),
    'ADMIN_UNAUTHORIZED');
  await rpc(db, 'admin_set_registration_open', { p_admin_token: ctx.admin, p_open: true });

  // Tope contra altas masivas: 100 participantes activos.
  await db.query(`insert into public.players (event_id, name)
                  select e.id, 'Relleno ' || g from public.events e, generate_series(1, 93) g`);
  assert.equal(await rpcError(db, 'register_player', { p_name: 'Hugo' }), 'REGISTRATION_FULL');
  await db.query(`delete from public.players where name like 'Relleno %'`);
  await assertLedgerConsistent();
});

test('señales realtime: públicas, mínimas y emitidas en cada cambio', async () => {
  const messages = (await db.query('select topic, event, payload, private from realtime.test_messages order by id')).rows;
  assert.ok(messages.length > 0);
  assert.ok(messages.every((m) => m.topic === 'bull-bets' && m.private === false));
  const betSignal = messages.find((m) => m.event === 'bet');
  assert.deepEqual(Object.keys(betSignal.payload).sort(),
    ['betsCount', 'marketBetsCount', 'marketId', 'marketPool', 'options', 'playerId', 'roundId', 'totalPool']);
  assert.deepEqual(Object.keys(betSignal.payload.options[0]).sort(), ['betsCount', 'id', 'staked']);
  const reasons = new Set(messages.filter((m) => m.event === 'state').map((m) => m.payload.reason));
  for (const reason of ['players_changed', 'round_created', 'round_opened', 'round_closed', 'round_settled',
    'round_cancelled', 'pool_resolved', 'market_changed', 'event_updated']) {
    assert.ok(reasons.has(reason), `falta la señal ${reason}`);
  }
  // Una apuesta fallida no emite señal (la transacción se revierte).
  const before = messages.length;
  await rpcError(db, 'place_bet', {
    p_player_token: ctx.tokens.Ana, p_round_id: randomUUID(), p_option_id: randomUUID(),
    p_amount: 500, p_idempotency_key: randomUUID(),
  });
  const after = (await db.query('select count(*)::int as n from realtime.test_messages')).rows[0].n;
  assert.equal(after, before);
});

test('si Realtime no está disponible, las operaciones no fallan', async () => {
  const broken = `create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true)
    returns void language plpgsql as $$ begin raise exception 'realtime caído'; end $$;`;
  const healthy = `create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true)
    returns void language sql as $$
      insert into realtime.test_messages (topic, event, payload, private) values (topic, event, payload, private);
    $$;`;
  await db.exec(broken);
  try {
    const round = await open(await newRound('Ana'));
    const placed = await bet('Beto', round, 'Menos de 15 s', 500);
    assert.equal(placed.duplicate, false);
    const cancelled = await rpc(db, 'admin_cancel_round', {
      p_admin_token: ctx.admin, p_round_id: round.id, p_reason: 'Prueba sin realtime',
    });
    assert.equal(cancelled.refundedBets, 1);
  } finally {
    await db.exec(healthy);
  }
});

test('finalizar el evento y verificación final del libro', async () => {
  const round = await open(await newRound('Ana'));
  assert.equal(await rpcError(db, 'admin_finish_event', { p_admin_token: ctx.admin }), 'ROUNDS_IN_PROGRESS');
  await rpc(db, 'admin_cancel_round', { p_admin_token: ctx.admin, p_round_id: round.id, p_reason: 'Cierre de la noche' });
  await newRound('Beto'); // pendiente: se cancela sola al finalizar

  const finished = await rpc(db, 'admin_finish_event', { p_admin_token: ctx.admin });
  assert.equal(finished.status, 'FINISHED');
  assert.equal(await rpcError(db, 'admin_create_round', {
    p_admin_token: ctx.admin, p_rider_player_id: ctx.players.Ana, p_rider_name: null,
  }), 'EVENT_FINISHED');
  const state = await publicState();
  assert.equal(state.rounds.some((r) => r.status === 'PENDING'), false);

  // Saldo de cada participante = suma de su libro; total emitido = saldos + pozos retenidos.
  const { players, ledger } = await overview();
  for (const player of players) {
    const sum = (await db.query('select coalesce(sum(amount),0)::int as s from public.transactions where player_id = $1',
      [player.id])).rows[0].s;
    assert.equal(player.balance, sum);
  }
  assert.equal(ledger.consistent, true);
  assert.equal(ledger.heldInPools, 0);
  assert.equal(ledger.issued, 7 * 10000);
  assert.equal(players.reduce((s, p) => s + p.balance, 0), 70000, 'Los créditos se conservan');
  assert.equal(await rpcError(db, 'register_player', { p_name: 'Tardío' }), 'EVENT_FINISHED');
});
