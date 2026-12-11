import { Pipe, type PipeTransform } from '@angular/core';
import { formatBs } from '../../core/utils/money';

/** Centavos → "Bs 1.234,50". Con 'signed' antepone + / −. */
@Pipe({ name: 'bs' })
export class BsPipe implements PipeTransform {
  transform(cents: number | null | undefined, mode?: 'signed'): string {
    return cents === null || cents === undefined ? '—' : formatBs(cents, mode === 'signed');
  }
}
