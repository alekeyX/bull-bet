import type { BettingOption, Market, PublicState, Round, RoundStatus } from '../models/game.models';

export function timeOption(roundId: string, position: number, min: number, max: number | null, label: string, staked = 0): BettingOption {
  return {
    id: `${roundId}-o${position}`,
    roundId,
    marketId: `${roundId}-time`,
    kind: 'TIME_RANGE',
    label,
    minimumSeconds: min,
    maximumSeconds: max,
    position,
    isWinner: null,
    staked,
    betsCount: staked > 0 ? 1 : 0,
  };
}

export function makeTimeMarket(roundId: string, overrides: Partial<Market> = {}): Market {
  const options = overrides.options ?? [
    timeOption(roundId, 1, 0, 10, 'Menos de 10 s'),
    timeOption(roundId, 2, 10, 20, 'Entre 10 y 20 s'),
    timeOption(roundId, 3, 20, 30, 'Entre 20 y 30 s'),
    timeOption(roundId, 4, 30, null, '30 s o más'),
  ];
  return {
    id: `${roundId}-time`,
    roundId,
    kind: 'TIME',
    question: '¿Cuánto aguantará?',
    position: 0,
    pool: options.reduce((sum, o) => sum + o.staked, 0),
    betsCount: options.reduce((sum, o) => sum + o.betsCount, 0),
    result: null,
    ...overrides,
    options,
  };
}

export function makeSpecialMarket(roundId: string, key: string, question: string, yes = 0, no = 0): Market {
  const marketId = `${roundId}-${key}`;
  const side = (kind: 'YES' | 'NO', staked: number, position: number): BettingOption => ({
    id: `${marketId}-${kind.toLowerCase()}`,
    roundId,
    marketId,
    kind,
    label: kind === 'YES' ? 'Sí' : 'No',
    minimumSeconds: null,
    maximumSeconds: null,
    position,
    isWinner: null,
    staked,
    betsCount: staked > 0 ? 1 : 0,
  });
  const options = [side('YES', yes, 1), side('NO', no, 2)];
  return {
    id: marketId,
    roundId,
    kind: 'SPECIAL',
    question,
    position: 100,
    pool: yes + no,
    betsCount: options.reduce((sum, o) => sum + o.betsCount, 0),
    options,
    result: null,
  };
}

export function makeRound(number: number, status: RoundStatus, overrides: Partial<Round> = {}): Round {
  const id = `r${number}`;
  return {
    id,
    number,
    riderPlayerId: null,
    riderName: `Jinete ${number}`,
    status,
    durationSeconds: status === 'FINISHED' ? 12.5 : null,
    cancelReason: null,
    createdAt: '2026-12-11T22:00:00Z',
    bettingOpenedAt: null,
    bettingClosedAt: null,
    finishedAt: null,
    cancelledAt: null,
    pool: 0,
    betsCount: 0,
    markets: [makeTimeMarket(id)],
    ...overrides,
  };
}

export function makeState(rounds: Round[]): PublicState {
  return {
    event: {
      id: 'e1',
      name: 'Noche Bull Bets',
      status: 'ACTIVE',
      mode: 'DEMO',
      currency: 'BOB',
      minimumBet: 500,
      initialBalance: 10000,
      registrationOpen: true,
      createdAt: '2026-12-11T20:00:00Z',
    },
    rounds,
    leaderboard: [],
    serverTime: '2026-12-11T22:00:00Z',
  };
}
