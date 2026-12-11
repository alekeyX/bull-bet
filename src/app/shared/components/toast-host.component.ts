import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from '../../core/services/toast.service';
import { IconComponent, type IconName } from './icon/icon.component';

const ICONS: Readonly<Record<string, IconName>> = { info: 'bull', success: 'check', error: 'alert', prize: 'trophy' };

@Component({
  selector: 'app-toast-host',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toasts" aria-live="polite" aria-atomic="false">
      @for (toast of toastService.toasts(); track toast.id) {
        <button type="button" class="toast" [class]="'toast toast-' + toast.kind" (click)="toastService.dismiss(toast.id)">
          <app-icon [name]="icons[toast.kind]" [size]="22" />
          <span class="toast-text">
            <strong>{{ toast.title }}</strong>
            @if (toast.message) { <span>{{ toast.message }}</span> }
          </span>
        </button>
      }
    </div>
  `,
})
export class ToastHostComponent {
  protected readonly toastService = inject(ToastService);
  protected readonly icons = ICONS;
}
