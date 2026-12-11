import { bsToCents, centsToBs, formatBs } from './money';

describe('money', () => {
  it('convierte bolivianos a centavos enteros sin errores de coma flotante', () => {
    expect(bsToCents(5)).toBe(500);
    expect(bsToCents(100)).toBe(10000);
    expect(bsToCents(0.1 + 0.2)).toBe(30);
    expect(bsToCents(19.99)).toBe(1999);
    expect(centsToBs(1999)).toBe(19.99);
  });

  it('formatea importes en Bs con decimales solo cuando hay centavos', () => {
    expect(formatBs(10000)).toBe('Bs 100');
    expect(formatBs(3333)).toBe('Bs 33,33');
    expect(formatBs(0)).toBe('Bs 0');
  });

  it('muestra el signo en el libro de movimientos', () => {
    expect(formatBs(5000, true)).toBe('+Bs 50');
    expect(formatBs(-2000, true)).toBe('−Bs 20');
    expect(formatBs(-2000)).toBe('−Bs 20');
  });
});
