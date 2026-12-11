import { Pipe, PipeTransform } from '@angular/core';

/** «1 apuesta», «3 apuestas»: número con el sustantivo en singular o plural. */
@Pipe({ name: 'count' })
export class CountPipe implements PipeTransform {
  transform(value: number | null | undefined, singular: string, plural = `${singular}s`): string {
    const n = value ?? 0;
    return `${n} ${n === 1 ? singular : plural}`;
  }
}
