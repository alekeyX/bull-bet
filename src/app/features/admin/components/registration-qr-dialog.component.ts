import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { copyText, shareLink } from '../../../core/utils/share';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { QrCodeComponent } from '../../../shared/components/qr-code.component';

/** QR general de registro: se puede mostrar en la TV o compartir por el grupo. No es personal. */
@Component({
  selector: 'app-registration-qr-dialog',
  imports: [IconComponent, QrCodeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closed.emit()' },
  template: `
    <div class="dialog-backdrop" (click)="closed.emit()">
      <div class="dialog card card-gold stack center" role="dialog" aria-modal="true" aria-label="QR para registrarse"
           (click)="$event.stopPropagation()">
        <p class="eyebrow">Registro</p>
        <h2 class="gold-text">Escanea y apuesta</h2>
        <p class="muted">Cada persona escanea este código, escribe su nombre y recibe sus créditos DEMO.</p>
        <app-qr-code [data]="link()" label="QR para registrarse" [size]="280" />
        <code class="link">{{ link() }}</code>
        <div class="grid-2">
          <button type="button" class="btn" (click)="copy()">
            <app-icon name="copy" [size]="18" /> {{ copied() ? '¡Copiado!' : 'Copiar' }}
          </button>
          <button type="button" class="btn" (click)="share()"><app-icon name="share" [size]="18" /> Compartir</button>
        </div>
        <p class="hint">Este enlace no da acceso a ninguna cuenta: solo permite registrarse mientras el registro esté abierto.</p>
        <button type="button" class="btn btn-gold btn-block" (click)="closed.emit()">Listo</button>
      </div>
    </div>
  `,
  styles: `
    .link { display: block; max-width: 100%; padding: 8px 10px; border-radius: 10px; background: rgba(0, 0, 0, 0.35); font-size: 0.8rem; word-break: break-all; color: var(--text-muted); }
  `,
})
export class RegistrationQrDialogComponent {
  readonly link = input.required<string>();
  readonly closed = output<void>();
  protected readonly copied = signal(false);

  protected async copy(): Promise<void> {
    this.copied.set(await copyText(this.link()));
  }

  protected async share(): Promise<void> {
    const result = await shareLink('Bull Bets', 'Regístrate en Bull Bets para apostar:', this.link());
    if (result === 'unsupported') {
      await this.copy();
    }
  }
}
