import { Pipe, type PipeTransform } from '@angular/core';
import { formatSeconds } from '../../core/domain/rounds';

/** 12.5 → "12,50 s" */
@Pipe({ name: 'seconds' })
export class SecondsPipe implements PipeTransform {
  transform(seconds: number | null | undefined): string {
    return seconds === null || seconds === undefined ? '—' : formatSeconds(seconds);
  }
}
