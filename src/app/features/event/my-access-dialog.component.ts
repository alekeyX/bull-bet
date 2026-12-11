import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { APP_CONFIG } from '../../core/config/app-config';
import { PlayerSessionService } from '../../core/services/player-session.service';
import { buildAccessLink } from '../../core/utils/access-link';
import { copyText, shareLink } from '../../core/utils/share';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { QrCodeComponent } from '../../shared/components/qr-code.component';

/**
 * «Mi acceso»: el QR y el enlace personal de quien usa este celular, para
 * guardarlo y volver a entrar en otro dispositivo sin pedírselo al organizador.
 * Se arma con el token que ya está guardado aquí: no pide nada al servidor.
 */
@Component({
  selector: 'app-my-access-dialog',
  imports: [IconComponent, QrCodeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closed.emit()' },
  template: `
    <div class="dialog-backdrop" (click)="closed.emit()">
      <div class="dialog card card-gold stack center" role="dialog" aria-modal="true" aria-label="Mi acceso personal"
           (click)="$event.stopPropagation()">
        <p class="eyebrow">Mi acceso personal</p>
        <h2 class="gold-text">{{ player.name() ?? 'Tu acceso' }}</h2>
        @if (link(); as url) {
          <p class="muted">Guárdalo para volver a entrar si cambias de celular o se borran los datos del navegador.</p>
          <app-qr-code [data]="url" label="Mi QR de acceso personal" [size]="240" />
          <p class="faint small">Para pasarte a otro celular, escanea este código con él.</p>
          <div class="grid-2">
            <button type="button" class="btn" (click)="copy(url)">
              <app-icon name="copy" [size]="18" /> {{ copied() ? '¡Copiado!' : 'Copiar' }}
            </button>
            <button type="button" class="btn" (click)="share(url)"><app-icon name="share" [size]="18" /> Compartir</button>
          </div>
          <p class="warn small">
            <app-icon name="lock" [size]="16" />
            Es tu llave: quien tenga este enlace puede apostar como tú. Envíatelo solo a ti (por ejemplo, a tu propio chat de WhatsApp) y no lo publiques en grupos.
          </p>
          <p class="hint">Si se filtra, pide al organizador un QR nuevo: el anterior deja de funcionar.</p>
        } @else {
          <p class="muted">Este celular no tiene un acceso guardado.</p>
        }
        <button type="button" class="btn btn-gold btn-block" (click)="closed.emit()">Listo</button>
      </div>
    </div>
  `,
  styles: `
    .small { font-size: 0.85rem; margin: 0; }
    .warn { display: flex; gap: 8px; align-items: flex-start; text-align: left; color: var(--warning); }
    .warn app-icon { flex: none; margin-top: 2px; }
  `,
})
export class MyAccessDialogComponent {
  protected readonly player = inject(PlayerSessionService);
  private readonly config = inject(APP_CONFIG);
  private readonly document = inject(DOCUMENT);
  readonly closed = output<void>();

  protected readonly copied = signal(false);
  protected readonly link = computed(() => {
    const token = this.player.token();
    return token ? buildAccessLink(this.config, token, this.document.baseURI) : null;
  });

  protected async copy(url: string): Promise<void> {
    this.copied.set(await copyText(url));
  }

  protected async share(url: string): Promise<void> {
    const result = await shareLink('Mi acceso a Bull Bets', 'Mi enlace personal de Bull Bets (no lo compartas):', url);
    if (result === 'unsupported') {
      await this.copy(url);
    }
  }
}
