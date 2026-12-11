import { makeRound, makeSpecialMarket, makeTimeMarket, timeOption } from '../testing/fixtures';
import {
  completedRounds, cutPointsOf, findOption, optionRangeText, parseCutPoints, pendingDecisionMarkets,
  pickCurrentRound, specialMarkets, timeMarket,
} from './rounds';

describe('rounds domain', () => {
  it('elige como ronda actual la abierta, luego la cerrada, luego la próxima pendiente', () => {
    const finished = makeRound(1, 'FINISHED');
    const pending = makeRound(3, 'PENDING');
    const closed = makeRound(2, 'CLOSED');
    const open = makeRound(4, 'OPEN');
    expect(pickCurrentRound([finished, closed, pending, open])?.id).toBe(open.id);
    expect(pickCurrentRound([finished, closed, pending])?.id).toBe(closed.id);
    expect(pickCurrentRound([finished, pending])?.id).toBe(pending.id);
    expect(pickCurrentRound([finished])?.id).toBe(finished.id);
    expect(pickCurrentRound([])).toBeNull();
  });

  it('lista las rondas terminadas de la más reciente a la más antigua', () => {
    const rounds = [makeRound(1, 'FINISHED'), makeRound(2, 'CANCELLED'), makeRound(3, 'OPEN'), makeRound(4, 'FINISHED')];
    expect(completedRounds(rounds).map((r) => r.number)).toEqual([4, 2, 1]);
  });

  it('muestra límites exactos sin ambigüedad (el inferior se incluye)', () => {
    expect(optionRangeText(timeOption('r', 1, 0, 10, ''))).toBe('0,00 – 9,99 s');
    expect(optionRangeText(timeOption('r', 2, 10, 20, ''))).toBe('10,00 – 19,99 s');
    expect(optionRangeText(timeOption('r', 4, 30, null, ''))).toBe('30,00 s o más');
  });

  it('interpreta los cortes de tiempo escritos por el organizador', () => {
    expect(parseCutPoints('10, 20, 30')).toEqual([10, 20, 30]);
    expect(parseCutPoints('30;10 20,20')).toEqual([10, 20, 30]);
    expect(parseCutPoints('7.5, 15')).toEqual([7.5, 15]);
    expect(parseCutPoints('')).toBeNull();
    expect(parseCutPoints('0, 10')).toBeNull();
    expect(parseCutPoints('abc')).toBeNull();
    expect(parseCutPoints('1.234')).toBeNull();
  });

  it('recupera los cortes de una ronda', () => {
    expect(cutPointsOf(makeRound(1, 'PENDING'))).toEqual([10, 20, 30]);
  });

  it('separa el tipo de apuesta de tiempo de las especiales y encuentra cualquier opción', () => {
    const hat = makeSpecialMarket('r1', 'hat', '¿Pierde el sombrero?');
    const round = makeRound(1, 'OPEN', { markets: [makeTimeMarket('r1'), hat] });
    expect(timeMarket(round)?.kind).toBe('TIME');
    expect(specialMarkets(round).map((m) => m.question)).toEqual(['¿Pierde el sombrero?']);
    expect(findOption(round, hat.options[1].id)).toEqual({ market: hat, option: hat.options[1] });
    expect(findOption(round, 'r1-o2')?.option.label).toBe('Entre 10 y 20 s');
    expect(findOption(round, 'otra')).toBeNull();
    expect(findOption(round, null)).toBeNull();
    expect(optionRangeText(hat.options[0])).toBe('Sí');
  });

  it('detecta los pozos sin ganadores que esperan decisión', () => {
    const result = {
      totalPool: 600, winningStake: 0, betsCount: 1, winnersCount: 0, resolution: 'PENDING_DECISION' as const,
      resolutionNote: null, awardedPlayerId: null, awardedPlayerName: null,
      settledAt: '2026-12-11T22:10:00Z', resolvedAt: null, winners: [],
    };
    const hat = { ...makeSpecialMarket('r1', 'hat', '¿Pierde el sombrero?', 600), result };
    const round = makeRound(1, 'FINISHED', { markets: [makeTimeMarket('r1'), hat] });
    expect(pendingDecisionMarkets(round).map((m) => m.id)).toEqual([hat.id]);
  });
});
