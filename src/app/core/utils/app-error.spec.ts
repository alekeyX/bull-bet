import { AppError, toAppError } from './app-error';

describe('toAppError', () => {
  it('traduce los códigos de negocio del servidor a mensajes en español', () => {
    const error = toAppError({ message: 'INSUFFICIENT_BALANCE', details: '700', code: 'P0001' });
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe('INSUFFICIENT_BALANCE');
    expect(error.message).toContain('Saldo insuficiente');
  });

  it('incluye la apuesta mínima configurada en el mensaje', () => {
    expect(toAppError({ message: 'BET_BELOW_MINIMUM', details: '500' }).message).toBe('La apuesta mínima es Bs 5.');
  });

  it('reconoce los fallos de red y los tiempos de espera', () => {
    expect(toAppError(new TypeError('Failed to fetch')).code).toBe('NETWORK_ERROR');
    expect(toAppError({ name: 'TimeoutError', message: 'signal timed out' }).code).toBe('NETWORK_ERROR');
  });

  it('no expone mensajes técnicos desconocidos al usuario', () => {
    const error = toAppError(new Error('relation "x" does not exist'));
    expect(error.code).toBe('UNEXPECTED');
    expect(error.message).not.toContain('relation');
    expect(error.detail).toContain('relation');
  });
});
