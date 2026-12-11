import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { copyText, shareLink } from '../../../core/utils/share';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { QrCodeComponent } from '../../../shared/components/qr-code.component';

/** QR y enlace personal de un participante. El token solo se ve aquí, una vez. */
@Component({
  selector: 'app-player-access-dialog',
  imports: [IconComponent, QrCodeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closed.emit()' },
  template: `
    <div class="dialog-backdrop" (click)="closed.emit()">
      <div class="dialog card card-gold stack center" role="dialog" aria-modal="true" [attr.aria-label]="'Acceso de ' + name()"
           (click)="$event.stopPropagation()">
        <p class="eyebrow">Acceso personal</p>
        <h2 class="gold-text">{{ name() }}</h2>
        <p class="muted">Que escanee este código con la cámara de su celular.</p>
        <app-qr-code [data]="link()" [label]="'QR de acceso de ' + name()" [size]="280" />
        <code class="link">{{ link() }}</code>
        <div class="grid-2">
          <button type="button" class="btn" (click)="copy()">
            <app-icon name="copy" [size]="18" /> {{ copied() ? '¡Copiado!' : 'Copiar' }}
          </button>
          <button type="button" class="btn" (click)="share()"><app-icon name="share" [size]="18" /> Compartir</button>
        </div>
        <p class="hint">Este enlace es personal: quien lo tenga puede apostar como {{ name() }}. Si se pierde, genera uno nuevo y el anterior dejará de funcionar.</p>
        <button type="button" class="btn btn-gold btn-block" (click)="closed.emit()">Listo</button>
      </div>
    </div>
  `,
  styles: `
    .link { display: block; max-width: 100%; padding: 8px 10px; border-radius: 10px; background: rgba(0, 0, 0, 0.35); font-size: 0.72rem; word-break: break-all; color: var(--text-muted); }
  `,
})
export class PlayerAccessDialogComponent {
  readonly name = input.required<string>();
  readonly link = input.required<string>();
  readonly closed = output<void>();
  protected readonly copied = signal(false);

  protected async copy(): Promise<void> {
    this.copied.set(await copyText(this.link()));
  }

  protected async share(): Promise<void> {
    const result = await shareLink('Bull Bets', `Tu acceso personal a Bull Bets, ${this.name()}:`, this.link());
    if (result === 'unsupported') {
      await this.copy();
    }
  }
}
