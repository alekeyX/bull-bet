import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ROUND_STATUS_LABELS } from '../../core/domain/rounds';
import type { RoundStatus } from '../../core/models/game.models';

@Component({
  selector: 'app-round-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="badge" [class]="'badge badge-' + status().toLowerCase()">
    @if (status() === 'OPEN') { <span class="live-dot" aria-hidden="true"></span> }
    {{ label() }}
  </span>`,
})
export class RoundStatusBadgeComponent {
  readonly status = input.required<RoundStatus>();
  protected readonly label = computed(() => ROUND_STATUS_LABELS[this.status()]);
}
