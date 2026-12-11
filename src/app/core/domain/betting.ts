import type { Cents, Round } from '../models/game.models';
import { findOption } from './rounds';
import { formatBs } from '../utils/money';

export interface BetDraft {
  readonly round: Round | null;
  readonly optionId: string | null;
  readonly amount: Cents | null;
  readonly balance: Cents;
  readonly minimumBet: Cents;
  readonly playerId: string | null;
}

/**
 * Validación previa en el cliente (solo para dar feedback inmediato).
 * La validación con autoridad la hace el servidor en place_bet.
 */
export function validateBetDraft(draft: BetDraft): string | null {
  if (!draft.round || draft.round.status !== 'OPEN') {
    return 'Las apuestas no están abiertas.';
  }
  if (draft.playerId !== null && draft.round.riderPlayerId === draft.playerId) {
    return 'No puedes apostar en tu propia ronda.';
  }
  if (!findOption(draft.round, draft.optionId)) {
    return 'Elige una predicción.';
  }
  if (draft.amount === null || !Number.isInteger(draft.amount) || draft.amount <= 0) {
    return 'Indica cuánto quieres apostar.';
  }
  if (draft.amount < draft.minimumBet) {
    return `La apuesta mínima es ${formatBs(draft.minimumBet)}.`;
  }
  if (draft.amount > draft.balance) {
    return `Saldo insuficiente: tienes ${formatBs(draft.balance)}.`;
  }
  return null;
}

/** Montos rápidos (en centavos) que caben en el saldo. */
export function quickAmounts(minimumBet: Cents, balance: Cents): Cents[] {
  const presets = [500, 1000, 2000, 5000, 10000];
  return [...new Set([minimumBet, ...presets])]
    .filter((amount) => amount >= minimumBet && amount <= balance)
    .sort((a, b) => a - b)
    .slice(0, 5);
}
