import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { PlayerSessionService } from '../../core/services/player-session.service';
import { ToastService } from '../../core/services/toast.service';
import { toAppError } from '../../core/utils/app-error';
import { IconComponent } from '../../shared/components/icon/icon.component';

/** Destino del QR personal: /entrar#<token>. Valida el token y lo guarda en el dispositivo. */
@Component({
  selector: 'app-join-page',
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <div class="card card-gold stack center">
        @if (error(); as message) {
          <app-icon name="alert" [size]="44" class="warn-icon" />
          <h1>No pudimos darte acceso</h1>
          <p class="muted">{{ message }}</p>
          <a routerLink="/" class="btn btn-block">Ver el evento como espectador</a>
        } @else {
          <app-icon name="hat" [size]="52" class="spin-hat" />
          <h1 class="gold-text">Ensillando…</h1>
          <p class="muted">Validando tu acceso personal.</p>
        }
      </div>
    </section>
  `,
  styles: `
    .warn-icon { color: var(--warning); margin: 0 auto; }
    .spin-hat { color: var(--gold); margin: 0 auto; animation: wiggle 1s ease infinite; }
  `,
})
export class JoinPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly player = inject(PlayerSessionService);
  private readonly toasts = inject(ToastService);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    const token = (this.route.snapshot.fragment ?? '').trim();
    if (!/^[0-9a-f]{32,128}$/i.test(token)) {
      this.error.set('El enlace está incompleto. Vuelve a escanear tu código QR personal.');
      return;
    }
    try {
      const state = await this.player.join(token);
      this.toasts.show('success', `¡Hola, ${state.player.name}!`, 'Ya puedes apostar desde este celular.');
      await this.router.navigate(['/'], { replaceUrl: true });
    } catch (error) {
      this.error.set(toAppError(error).message);
    }
  }
}
