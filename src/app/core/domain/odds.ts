import type { BettingOption, Cents, Market } from '../models/game.models';

/**
 * Apuesta mutua: el pozo de cada tipo de apuesta se reparte entre quienes
 * acertaron, en proporción a lo que apostó cada uno. Estas funciones dan
 * estimaciones para mostrar en pantalla: el reparto real lo calcula el servidor
 * al liquidar, con el pozo definitivo.
 */

/** «Paga ×N»: cuánto devuelve cada Bs apostado si gana esta opción, con el pozo actual. */
export function payoutMultiplier(market: Market, option: BettingOption): number | null {
  return option.staked > 0 ? market.pool / option.staked : null;
}

/** Lo que cobraría una apuesta NUEVA de `amount` si gana (ya sumada al pozo). */
export function estimatePayout(market: Market, option: BettingOption, amount: Cents): Cents {
  if (!Number.isInteger(amount) || amount <= 0) {
    return 0;
  }
  return Math.floor(((market.pool + amount) * amount) / (option.staked + amount));
}

const oneDecimal = new Intl.NumberFormat('es-BO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const noDecimals = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 0 });

/** ×1,8 · ×12 · ×99+ */
export function formatMultiplier(multiplier: number): string {
  if (multiplier >= 99.5) {
    return '×99+';
  }
  return `×${multiplier < 10 ? oneDecimal.format(Math.floor(multiplier * 10) / 10) : noDecimals.format(Math.floor(multiplier))}`;
}
