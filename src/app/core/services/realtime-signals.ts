import type { BetSignal, OptionStake, StateReason, StateSignal } from '../models/game.models';

/**
 * Validación de las señales que llegan por Realtime. Nunca se confía en la
 * forma del mensaje: lo que no encaja se descarta.
 */
const STATE_REASONS: ReadonlySet<StateReason> = new Set<StateReason>([
  'event_updated', 'event_finished', 'players_changed', 'round_created', 'market_changed',
  'round_opened', 'round_closed', 'round_settled', 'round_cancelled', 'pool_resolved',
]);

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | null {
  return typeof value === 'object' && value !== null ? (value as Json) : null;
}

/** El contenido llega en message.payload; algunas versiones lo anidan una vez más. */
function unwrap(message: unknown): Json | null {
  const payload = asObject(asObject(message)?.['payload']);
  return asObject(payload?.['payload']) ?? payload;
}

function parseStake(value: unknown): OptionStake | null {
  const o = asObject(value);
  return o && typeof o['id'] === 'string' && typeof o['staked'] === 'number' && typeof o['betsCount'] === 'number'
    ? { id: o['id'], staked: o['staked'], betsCount: o['betsCount'] }
    : null;
}

export function parseBetSignal(message: unknown): BetSignal | null {
  const p = unwrap(message);
  if (
    !p || typeof p['roundId'] !== 'string' || typeof p['marketId'] !== 'string' ||
    typeof p['playerId'] !== 'string' || typeof p['totalPool'] !== 'number' ||
    typeof p['betsCount'] !== 'number' || typeof p['marketPool'] !== 'number' ||
    typeof p['marketBetsCount'] !== 'number' || !Array.isArray(p['options'])
  ) {
    return null;
  }
  const options = p['options'].map(parseStake);
  if (options.some((o) => o === null)) {
    return null;
  }
  return {
    roundId: p['roundId'],
    marketId: p['marketId'],
    playerId: p['playerId'],
    totalPool: p['totalPool'],
    betsCount: p['betsCount'],
    marketPool: p['marketPool'],
    marketBetsCount: p['marketBetsCount'],
    options: options as OptionStake[],
  };
}

export function parseStateSignal(message: unknown): StateSignal | null {
  const p = unwrap(message);
  const reason = p?.['reason'];
  if (!p || typeof reason !== 'string' || !STATE_REASONS.has(reason as StateReason)) {
    return null;
  }
  return {
    reason: reason as StateReason,
    roundId: typeof p['roundId'] === 'string' ? p['roundId'] : undefined,
    roundNumber: typeof p['roundNumber'] === 'number' ? p['roundNumber'] : undefined,
    riderName: typeof p['riderName'] === 'string' ? p['riderName'] : undefined,
    marketId: typeof p['marketId'] === 'string' ? p['marketId'] : undefined,
  };
}
