import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AdminSessionService } from './core/services/admin-session.service';
import { GameStateService } from './core/services/game-state.service';
import { PlayerSessionService } from './core/services/player-session.service';
import { RealtimeService } from './core/services/realtime.service';
import { SupabaseService } from './core/services/supabase.service';
import { IconComponent } from './shared/components/icon/icon.component';
import { ToastHostComponent } from './shared/components/toast-host.component';
import { BsPipe } from './shared/pipes/bs.pipe';
import { SetupRequiredComponent } from './features/event/setup-required.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, ToastHostComponent, BsPipe, SetupRequiredComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  private readonly router = inject(Router);
  protected readonly configured = inject(SupabaseService).configured;
  protected readonly game = inject(GameStateService);
  protected readonly player = inject(PlayerSessionService);
  protected readonly admin = inject(AdminSessionService);
  protected readonly realtime = inject(RealtimeService);

  /** ?tv=1 oculta la navegación y agranda la tipografía para proyectar en una pantalla. */
  protected readonly tvMode = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.parseUrl(this.router.url).queryParamMap.has('tv')),
    ),
    { initialValue: false },
  );

  protected readonly bettingOpen = computed(() => this.game.openRound() !== null);
  protected readonly connectionLabel = computed(() =>
    this.realtime.status() === 'live' ? 'En vivo' : 'Reconectando… (se actualiza cada 15 s)',
  );
}
