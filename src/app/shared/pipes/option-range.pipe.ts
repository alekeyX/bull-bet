import { Pipe, type PipeTransform } from '@angular/core';
import { optionRangeText } from '../../core/domain/rounds';
import type { BettingOption } from '../../core/models/game.models';

/** Intervalo exacto de una opción: "10,00 – 19,99 s". */
@Pipe({ name: 'optionRange' })
export class OptionRangePipe implements PipeTransform {
  transform(option: BettingOption): string {
    return optionRangeText(option);
  }
}
