import { parseBetSignal, parseStateSignal } from './realtime-signals';

const betPayload = {
  roundId: 'r1',
  marketId: 'm1',
  totalPool: 1500,
  betsCount: 3,
  marketPool: 1000,
  marketBetsCount: 2,
  options: [{ id: 'o1', staked: 1000, betsCount: 2 }, { id: 'o2', staked: 0, betsCount: 0 }],
  playerId: 'p1',
};

describe('realtime signals', () => {
  it('lee una señal de apuesta válida con lo apostado a cada opción', () => {
    expect(parseBetSignal({ event: 'bet', payload: betPayload })).toEqual(betPayload);
  });

  it('acepta el contenido anidado una vez más', () => {
    expect(parseBetSignal({ payload: { payload: betPayload } })?.marketId).toBe('m1');
  });

  it('descarta mensajes mal formados', () => {
    expect(parseBetSignal({ payload: { roundId: 'r1', totalPool: '1500' } })).toBeNull();
    expect(parseBetSignal({ payload: { ...betPayload, options: [{ id: 'o1', staked: 'mucho' }] } })).toBeNull();
    expect(parseBetSignal({ payload: { ...betPayload, marketId: undefined } })).toBeNull();
    expect(parseBetSignal(null)).toBeNull();
    expect(parseStateSignal({ payload: { reason: 'drop_tables' } })).toBeNull();
  });

  it('lee una señal de estado conocida', () => {
    expect(parseStateSignal({ payload: { reason: 'round_opened', roundId: 'r1', roundNumber: 2, riderName: 'Ana' } })).toEqual({
      reason: 'round_opened',
      roundId: 'r1',
      roundNumber: 2,
      riderName: 'Ana',
    });
    expect(parseStateSignal({ payload: { reason: 'pool_resolved', roundId: 'r1', marketId: 'm9' } })?.marketId).toBe('m9');
  });
});
