import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { GameStateService } from '../../core/services/game-state.service';
import { PlayerSessionService } from '../../core/services/player-session.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { RegisterFormComponent } from './register-form.component';

/** /registro: destino del QR general que el organizador puede mostrar en la TV. */
@Component({
  selector: 'app-register-page',
  imports: [RouterLink, IconComponent, RegisterFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page narrow">
      <header class="page-title">
        <h1 class="gold-text">Registro</h1>
      </header>
      <div class="card card-gold stack">
        @if (player.hasToken()) {
          <div class="stack-sm center">
            <app-icon name="check" [size]="40" class="ok-icon" />
            <h2>Ya estás registrado{{ player.name() ? ' como ' + player.name() : '' }}</h2>
            <p class="muted">Este celular ya tiene tu acceso personal.</p>
            <a routerLink="/apostar" class="btn btn-gold btn-block"><app-icon name="ticket" /> Ir a apostar</a>
          </div>
        } @else if (!game.loaded()) {
          <p class="muted center">Cargando…</p>
        } @else if (!game.event()) {
          <p class="muted center">El evento aún no fue creado.</p>
        } @else {
          <div>
            <p class="eyebrow">{{ game.event()?.name }}</p>
            <h2>Regístrate para apostar</h2>
          </div>
          <app-register-form (registered)="goBet()" />
        }
      </div>
    </section>
  `,
  styles: `
    .narrow { max-width: 520px; }
    .ok-icon { color: var(--success); margin: 0 auto; }
  `,
})
export class RegisterPage {
  protected readonly game = inject(GameStateService);
  protected readonly player = inject(PlayerSessionService);
  private readonly router = inject(Router);

  protected goBet(): void {
    void this.router.navigate(['/apostar'], { replaceUrl: true });
  }
}
