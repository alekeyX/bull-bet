import type { BettingOption, Market, Resolution, Round, RoundStatus, TransactionType } from '../models/game.models';

const secondsFormatter = new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatSeconds(seconds: number): string {
  return `${secondsFormatter.format(seconds)} s`;
}

/**
 * Ronda protagonista: la que está abierta; si no, la que espera resultado; si
 * no, la próxima pendiente; si no, la última finalizada.
 */
export function pickCurrentRound(rounds: readonly Round[]): Round | null {
  return (
    rounds.find((r) => r.status === 'OPEN') ??
    rounds.find((r) => r.status === 'CLOSED') ??
    rounds.find((r) => r.status === 'PENDING') ??
    [...rounds].reverse().find((r) => r.status === 'FINISHED') ??
    null
  );
}

/** Rondas terminadas (liquidadas o canceladas), de la más reciente a la más antigua. */
export function completedRounds(rounds: readonly Round[]): Round[] {
  return rounds
    .filter((r) => r.status === 'FINISHED' || r.status === 'CANCELLED')
    .sort((a, b) => b.number - a.number);
}

/** El tipo de apuesta «¿Cuánto aguantará?» (uno por ronda). */
export function timeMarket(round: Round): Market | null {
  return round.markets.find((m) => m.kind === 'TIME') ?? null;
}

/** Apuestas especiales de Sí/No, en el orden en que se crearon. */
export function specialMarkets(round: Round): Market[] {
  return round.markets.filter((m) => m.kind === 'SPECIAL');
}

export function timeOptions(round: Round): BettingOption[] {
  return [...(timeMarket(round)?.options ?? [])];
}

/** Busca una opción en cualquiera de los tipos de apuesta de la ronda. */
export function findOption(round: Round, optionId: string | null): { market: Market; option: BettingOption } | null {
  for (const market of round.markets) {
    const option = market.options.find((o) => o.id === optionId);
    if (option) {
      return { market, option };
    }
  }
  return null;
}

/** Tipos de apuesta liquidados sin ganadores que esperan la decisión del organizador. */
export function pendingDecisionMarkets(round: Round): Market[] {
  return round.markets.filter((m) => m.result?.resolution === 'PENDING_DECISION');
}

/** Opción ganadora de un tipo de apuesta liquidado. */
export function winningOption(market: Market): BettingOption | null {
  return market.options.find((o) => o.isWinner) ?? null;
}

export function cutPointsOf(round: Round): number[] {
  return timeOptions(round)
    .map((o) => o.maximumSeconds)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);
}

/** Texto exacto del intervalo: límites inferiores incluidos. */
export function optionRangeText(option: BettingOption): string {
  if (option.kind !== 'TIME_RANGE') {
    return option.label;
  }
  const min = option.minimumSeconds ?? 0;
  if (option.maximumSeconds === null) {
    return `${formatSeconds(min)} o más`;
  }
  return `${secondsFormatter.format(min)} – ${formatSeconds(Math.max(min, option.maximumSeconds - 0.01))}`;
}

/** Parsea "10, 20, 30". Separadores: coma, punto y coma o espacio. Decimales con punto: "7.5". */
export function parseCutPoints(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).filter((part) => part.length > 0);
  if (parts.length === 0) {
    return null;
  }
  const values = parts.map(Number);
  if (values.some((v) => !Number.isFinite(v) || v <= 0 || v >= 10000 || Number(v.toFixed(2)) !== v)) {
    return null;
  }
  return [...new Set(values)].sort((a, b) => a - b);
}

export const ROUND_STATUS_LABELS: Readonly<Record<RoundStatus, string>> = {
  PENDING: 'Próxima',
  OPEN: 'Apuestas abiertas',
  CLOSED: 'Apuestas cerradas',
  FINISHED: 'Finalizada',
  CANCELLED: 'Cancelada',
};

export const RESOLUTION_LABELS: Readonly<Record<Resolution, string>> = {
  PAID: 'Pozo repartido',
  NO_BETS: 'Sin apuestas',
  PENDING_DECISION: 'Sin ganadores · pozo pendiente de decisión',
  REFUNDED: 'Sin ganadores · apuestas devueltas',
  AWARDED: 'Sin ganadores · pozo asignado por el organizador',
};

export const TRANSACTION_LABELS: Readonly<Record<TransactionType, string>> = {
  INITIAL_CREDIT: 'Saldo inicial',
  ADJUSTMENT: 'Ajuste',
  BET: 'Apuesta',
  PRIZE: 'Premio',
  REFUND: 'Reembolso',
  POOL_AWARD: 'Pozo asignado',
};

