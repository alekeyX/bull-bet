import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { GameStateService } from '../../core/services/game-state.service';
import { PlayerSessionService } from '../../core/services/player-session.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { LeaderboardTableComponent } from '../../shared/components/leaderboard-table.component';
import { PoolAmountComponent } from '../../shared/components/pool-amount.component';

@Component({
  selector: 'app-leaderboard-page',
  imports: [RouterLink, IconComponent, LeaderboardTableComponent, PoolAmountComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page board-page" [class.tv-board]="tv()">
      <header class="page-title">
        <h1 class="gold-text"><app-icon name="podium" [size]="34" /> Ranking</h1>
        <div class="row">
          <span class="badge" [class.badge-open]="realtime.status() === 'live'">
            @if (realtime.status() === 'live') { <span class="live-dot"></span> En vivo } @else { Actualizando… }
          </span>
          @if (tv()) {
            <a routerLink="/ranking" class="btn btn-sm btn-ghost">Salir del modo TV</a>
          } @else {
            <a routerLink="/ranking" [queryParams]="{ tv: 1 }" class="btn btn-sm btn-ghost" title="Sin menús y con letra grande">
              <app-icon name="tv" [size]="18" /> Modo TV
            </a>
          }
          <button type="button" class="btn btn-sm btn-ghost" (click)="toggleFullscreen()" title="Pantalla completa">
            Pantalla completa
          </button>
        </div>
      </header>

      @if (game.event(); as event) {
        <p class="muted event-name">{{ event.name }}</p>
      }

      @if (game.openRound(); as round) {
        <div class="card card-gold now">
          <span>Ronda #{{ round.number }} · <strong>{{ round.riderName }}</strong> · apuestas abiertas</span>
          <app-pool-amount [amount]="round.pool" />
        </div>
      }

      <div class="columns" [class.two]="columns().length > 1">
        @for (column of columns(); track $index) {
          <div class="card">
            <app-leaderboard-table [entries]="column" [highlightPlayerId]="player.playerId()" />
          </div>
        }
      </div>
      <p class="faint center legend">Orden: saldo, apuestas acertadas y premios. Créditos DEMO sin valor monetario.</p>
    </section>
  `,
  styles: `
    h1 { display: flex; align-items: center; gap: 10px; }
    h1 app-icon { color: var(--gold); }
    .event-name { margin-top: -10px; }
    .now { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .legend { font-size: 0.8rem; }
    .columns { display: grid; gap: 18px; align-items: start; }
    @media (min-width: 1200px) {
      .board-page { --board-font: 1.2rem; }
      .columns.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    /* TV: letra proporcional a la pantalla y, con más de 10 personas, dos columnas
       para que los 20 participantes quepan sin desplazarse. */
    .board-page.tv-board { --content-max: 1760px; --board-font: clamp(1.1rem, 1.55vw, 2.4rem); }
    .tv-board h1 { font-size: clamp(2.2rem, 3.2vw, 4.2rem); }
    .tv-board .event-name { font-size: clamp(1.1rem, 1.6vw, 2rem); }
    .tv-board .now { font-size: clamp(1rem, 1.4vw, 1.8rem); }
  `,
})
export class LeaderboardPage {
  protected readonly game = inject(GameStateService);
  protected readonly player = inject(PlayerSessionService);
  protected readonly realtime = inject(RealtimeService);
  private readonly document = inject(DOCUMENT);
  protected readonly tv = toSignal(inject(ActivatedRoute).queryParamMap.pipe(map((params) => params.has('tv'))), {
    initialValue: false,
  });

  /** En TV con más de 10 participantes, el ranking se reparte en dos columnas. */
  protected readonly columns = computed(() => {
    const entries = this.game.leaderboard();
    if (!this.tv() || entries.length <= 10) return [entries];
    const half = Math.ceil(entries.length / 2);
    return [entries.slice(0, half), entries.slice(half)];
  });

  protected toggleFullscreen(): void {
    if (this.document.fullscreenElement) {
      void this.document.exitFullscreen();
    } else {
      void this.document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
  }
}
