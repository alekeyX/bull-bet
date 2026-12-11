import { makeTimeMarket, timeOption } from '../testing/fixtures';
import { estimatePayout, formatMultiplier, payoutMultiplier } from './odds';

describe('apuesta mutua (cuotas en vivo)', () => {
  // Pozo Bs 100: Bs 20 a «Menos de 10 s», Bs 55 a «Entre 10 y 20 s», Bs 25 a «Entre 20 y 30 s».
  const market = makeTimeMarket('r1', {
    options: [
      timeOption('r1', 1, 0, 10, 'Menos de 10 s', 2000),
      timeOption('r1', 2, 10, 20, 'Entre 10 y 20 s', 5500),
      timeOption('r1', 3, 20, 30, 'Entre 20 y 30 s', 2500),
      timeOption('r1', 4, 30, null, '30 s o más', 0),
    ],
  });
  const [under10, mid, , over30] = market.options;

  it('la cuota es el pozo dividido entre lo apostado a esa opción', () => {
    expect(market.pool).toBe(10000);
    expect(payoutMultiplier(market, under10)).toBe(5);
    expect(payoutMultiplier(market, mid)).toBeCloseTo(1.818, 3);
    expect(payoutMultiplier(market, over30)).toBeNull();
  });

  it('estima el cobro de una apuesta nueva sumándola al pozo', () => {
    // Bs 10 más a «Entre 10 y 20 s»: pozo 110, apostado 65 → 110 × 10 / 65 = 16,92
    expect(estimatePayout(market, mid, 1000)).toBe(1692);
    // La primera apuesta a una opción vacía se llevaría todo el pozo.
    expect(estimatePayout(market, over30, 500)).toBe(10500);
    expect(estimatePayout(market, mid, 0)).toBe(0);
    expect(estimatePayout(market, mid, 12.5)).toBe(0);
  });

  it('formatea la cuota de forma corta', () => {
    expect(formatMultiplier(1.818)).toBe('×1,8');
    expect(formatMultiplier(5)).toBe('×5,0');
    expect(formatMultiplier(12.7)).toBe('×12');
    expect(formatMultiplier(250)).toBe('×99+');
  });
});
