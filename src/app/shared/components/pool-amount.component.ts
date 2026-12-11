import { ChangeDetectionStrategy, Component, effect, input, signal } from '@angular/core';
import { BsPipe } from '../pipes/bs.pipe';
import { IconComponent } from './icon/icon.component';

/** Importe del pozo con un pequeño destello dorado cada vez que crece. */
@Component({
  selector: 'app-pool-amount',
  imports: [BsPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="pool" [class.pool-lg]="large()">
      <app-icon name="coin" [size]="large() ? 30 : 20" />
      @if (flash() % 2 === 0) {
        <span class="pool-value num gold-text pulse">{{ amount() | bs }}</span>
      } @else {
        <span class="pool-value num gold-text pulse">{{ amount() | bs }}</span>
      }
    </span>
  `,
})
export class PoolAmountComponent {
  readonly amount = input.required<number>();
  readonly large = input(false);
  /** Al cambiar, el bloque se recrea y la animación CSS vuelve a ejecutarse. */
  protected readonly flash = signal(0);
  private previous: number | null = null;

  constructor() {
    effect(() => {
      const value = this.amount();
      if (this.previous !== null && value !== this.previous) {
        this.flash.update((n) => n + 1);
      }
      this.previous = value;
    });
  }
}
