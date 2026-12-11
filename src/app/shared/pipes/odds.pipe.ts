import { Pipe, type PipeTransform } from '@angular/core';
import { formatMultiplier, payoutMultiplier } from '../../core/domain/odds';
import type { BettingOption, Market } from '../../core/models/game.models';

/**
 * Cuota en vivo de una opción: «×1,8» = cada Bs apostado devolvería Bs 1,80
 * si ganara ahora mismo. Sin apuestas a esa opción todavía no hay cuota.
 */
@Pipe({ name: 'odds' })
export class OddsPipe implements PipeTransform {
  transform(option: BettingOption, market: Market): string {
    const multiplier = payoutMultiplier(market, option);
    return multiplier === null ? 'Sin apuestas' : `Paga ${formatMultiplier(multiplier)}`;
  }
}
