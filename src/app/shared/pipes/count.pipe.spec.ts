import { CountPipe } from './count.pipe';

describe('CountPipe', () => {
  const pipe = new CountPipe();

  it('usa el singular solo para 1', () => {
    expect(pipe.transform(1, 'ronda')).toBe('1 ronda');
    expect(pipe.transform(0, 'ronda')).toBe('0 rondas');
    expect(pipe.transform(4, 'apuesta')).toBe('4 apuestas');
    expect(pipe.transform(null, 'pozo')).toBe('0 pozos');
  });
});
