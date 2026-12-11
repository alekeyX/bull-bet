import { makeRound, makeSpecialMarket, makeTimeMarket } from '../testing/fixtures';
import { type BetDraft, quickAmounts, validateBetDraft } from './betting';

describe('validateBetDraft', () => {
  const open = makeRound(1, 'OPEN', { riderPlayerId: 'rider' });
  const base: BetDraft = {
    round: open,
    optionId: open.markets[0].options[0].id,
    amount: 1000,
    balance: 10000,
    minimumBet: 500,
    playerId: 'p1',
  };

  it('acepta una apuesta válida', () => {
    expect(validateBetDraft(base)).toBeNull();
  });

  it('rechaza apuestas fuera de una ronda abierta', () => {
    expect(validateBetDraft({ ...base, round: makeRound(1, 'CLOSED') })).toContain('no están abiertas');
    expect(validateBetDraft({ ...base, round: null })).toContain('no están abiertas');
  });

  it('impide al jinete apostar en su propia ronda', () => {
    expect(validateBetDraft({ ...base, playerId: 'rider' })).toContain('propia ronda');
  });

  it('exige una predicción de esta ronda', () => {
    expect(validateBetDraft({ ...base, optionId: null })).toContain('predicción');
    expect(validateBetDraft({ ...base, optionId: 'otra-ronda' })).toContain('predicción');
  });

  it('acepta opciones de las apuestas especiales de Sí/No', () => {
    const hat = makeSpecialMarket('r1', 'hat', '¿Pierde el sombrero?');
    const round = { ...open, markets: [makeTimeMarket('r1'), hat] };
    expect(validateBetDraft({ ...base, round, optionId: hat.options[1].id })).toBeNull();
  });

  it('aplica la apuesta mínima de Bs 5 y el saldo disponible', () => {
    expect(validateBetDraft({ ...base, amount: 499 })).toBe('La apuesta mínima es Bs 5.');
    expect(validateBetDraft({ ...base, amount: 10001 })).toContain('Saldo insuficiente');
    expect(validateBetDraft({ ...base, amount: 10000 })).toBeNull();
    expect(validateBetDraft({ ...base, amount: null })).toContain('cuánto');
  });
});

describe('quickAmounts', () => {
  it('ofrece solo montos rápidos que caben en el saldo', () => {
    expect(quickAmounts(500, 10000)).toEqual([500, 1000, 2000, 5000, 10000]);
    expect(quickAmounts(500, 1500)).toEqual([500, 1000]);
    expect(quickAmounts(700, 1500)).toEqual([700, 1000]);
    expect(quickAmounts(500, 400)).toEqual([]);
  });
});
