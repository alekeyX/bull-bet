import { formatBs } from './money';

/** Error de la aplicación con un código estable y un mensaje listo para mostrar. */
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

const MESSAGES: Readonly<Record<string, string>> = {
  NETWORK_ERROR: 'Sin conexión con el servidor. Revisa tu internet e inténtalo de nuevo.',
  NOT_CONFIGURED: 'La aplicación aún no está conectada a Supabase.',
  EVENT_NOT_FOUND: 'Todavía no se creó el evento.',
  EVENT_FINISHED: 'El evento ya finalizó.',
  PLAYER_UNAUTHORIZED: 'Tu enlace de acceso no es válido o fue reemplazado. Pide uno nuevo al organizador.',
  ADMIN_UNAUTHORIZED: 'Tu sesión de organizador expiró. Vuelve a ingresar.',
  INVALID_CREDENTIALS: 'Contraseña incorrecta.',
  TOO_MANY_ATTEMPTS: 'Demasiados intentos fallidos. Espera unos minutos.',
  ROUND_NOT_FOUND: 'La ronda no existe.',
  ROUND_NOT_OPEN: 'Las apuestas de esta ronda están cerradas.',
  ROUND_NOT_CLOSED: 'Primero hay que cerrar las apuestas de la ronda.',
  ROUND_ALREADY_SETTLED: 'Esta ronda ya fue liquidada.',
  ROUND_NOT_CANCELLABLE: 'Esta ronda ya no se puede cancelar.',
  INVALID_ROUND_STATE: 'La ronda no está en el estado adecuado para esta acción.',
  ANOTHER_ROUND_OPEN: 'Ya hay otra ronda con las apuestas abiertas.',
  RIDER_CANNOT_BET: 'No puedes apostar en tu propia ronda.',
  OPTION_NOT_FOUND: 'La opción de apuesta no existe en esta ronda.',
  INSUFFICIENT_BALANCE: 'Saldo insuficiente para esta apuesta.',
  INVALID_AMOUNT: 'El importe no es válido.',
  IDEMPOTENCY_KEY_REQUIRED: 'No se pudo identificar la apuesta. Inténtalo de nuevo.',
  IDEMPOTENCY_KEY_REUSED: 'Detectamos un reintento con datos distintos. Vuelve a confirmar la apuesta.',
  MARKET_LOCKED: 'Las opciones de esta ronda ya no se pueden modificar.',
  OPTION_HAS_BETS: 'Esta opción ya tiene apuestas y no se puede quitar.',
  TOO_MANY_SPECIAL_OPTIONS: 'Máximo 5 apuestas especiales por ronda.',
  TIME_OPTIONS_INVALID: 'Las categorías de tiempo no cubren todos los resultados posibles.',
  INVALID_CUT_POINTS: 'Revisa los cortes de tiempo (números mayores que 0, separados por comas).',
  INVALID_DURATION: 'El tiempo debe estar entre 0 y 9999,99 segundos.',
  INVALID_SPECIAL_OUTCOMES: 'Revisa las apuestas especiales: alguna no pertenece a esta ronda.',
  SPECIAL_OUTCOME_MISSING: 'Indica Sí o No en cada apuesta especial.',
  SPECIAL_ALREADY_EXISTS: 'Esa apuesta especial ya existe en esta ronda.',
  MARKET_NOT_FOUND: 'Ese tipo de apuesta no existe.',
  INVALID_OPTION_KIND: 'Tipo de opción no válido.',
  NOTHING_TO_RESOLVE: 'Este pozo no tiene una decisión pendiente.',
  INVALID_DECISION: 'Decisión no válida.',
  INVALID_NOTE: 'Escribe un motivo de al menos 3 caracteres.',
  PLAYER_NOT_FOUND: 'El participante no existe.',
  PLAYER_NAME_TAKEN: 'Ya existe un participante con ese nombre. Prueba con otro, por ejemplo agregando tu apellido o una inicial.',
  REGISTRATION_CLOSED: 'El registro está cerrado. Pide al organizador que te añada.',
  REGISTRATION_FULL: 'Se alcanzó el máximo de participantes. Habla con el organizador.',
  INVALID_PLAYER_NAME: 'El nombre debe tener entre 1 y 40 caracteres.',
  INVALID_RIDER_NAME: 'Indica quién se sube al toro.',
  INVALID_OPTION_LABEL: 'La apuesta especial debe tener entre 3 y 80 caracteres.',
  INVALID_EVENT_NAME: 'El nombre del evento debe tener entre 1 y 80 caracteres.',
  INVALID_INITIAL_BALANCE: 'El saldo inicial debe estar entre Bs 5 y Bs 1.000.000.',
  MINIMUM_BET_ABOVE_BALANCE: 'La apuesta mínima no puede superar el saldo inicial.',
  INITIAL_BALANCE_LOCKED: 'El saldo inicial ya no se puede cambiar: hay apuestas registradas.',
  ROUNDS_IN_PROGRESS: 'Liquida o cancela las rondas en curso antes de finalizar.',
  POOLS_PENDING_DECISION: 'Hay pozos sin ganadores pendientes de decisión.',
  IMMUTABLE_RECORD: 'Ese registro ya no se puede modificar.',
};

interface ErrorLike {
  readonly message?: unknown;
  readonly details?: unknown;
  readonly code?: unknown;
  readonly name?: unknown;
}

function messageFor(code: string, detail: string | undefined): string {
  if (code === 'BET_BELOW_MINIMUM') {
    const minimum = Number(detail);
    return Number.isFinite(minimum) && minimum > 0
      ? `La apuesta mínima es ${formatBs(minimum)}.`
      : 'La apuesta es menor que el mínimo permitido.';
  }
  return MESSAGES[code] ?? 'Ocurrió un error inesperado. Inténtalo de nuevo.';
}

export function appError(code: string, detail?: string): AppError {
  return new AppError(code, messageFor(code, detail), detail);
}

/** Normaliza errores de Supabase/PostgREST, de red o desconocidos. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  const candidate: ErrorLike = typeof error === 'object' && error !== null ? (error as ErrorLike) : {};
  const rawMessage = typeof candidate.message === 'string' ? candidate.message : String(error);
  const detail = typeof candidate.details === 'string' ? candidate.details : undefined;

  if (/^[A-Z][A-Z0-9_]+$/.test(rawMessage)) {
    return appError(rawMessage, detail);
  }
  if (
    candidate.name === 'AbortError' ||
    candidate.name === 'TimeoutError' ||
    /failed to fetch|networkerror|network request failed|load failed|fetch failed|timed? ?out/i.test(rawMessage)
  ) {
    return appError('NETWORK_ERROR');
  }
  return new AppError('UNEXPECTED', messageFor('UNEXPECTED', undefined), rawMessage);
}
