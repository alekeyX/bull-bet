import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { GameStateService } from '../../core/services/game-state.service';
import { PlayerSessionService } from '../../core/services/player-session.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { RoundResultCardComponent } from '../../shared/components/round-result-card.component';
import { CountPipe } from '../../shared/pipes/count.pipe';

@Component({
  selector: 'app-results-page',
  imports: [IconComponent, RoundResultCardComponent, CountPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page" [class.tv-results]="tv()">
      <header class="page-title">
        <h1 class="gold-text">Resultados</h1>
        <span class="muted">{{ game.completedRounds().length | count: 'ronda' }}</span>
      </header>

      @if (game.currentRound(); as current) {
        @if (current.status === 'OPEN' || current.status === 'CLOSED') {
          <p class="card live-note">
            <span class="live-dot" aria-hidden="true"></span>
            Ronda #{{ current.number }} en curso · {{ current.riderName }}
          </p>
        }
      }

      <div class="results-grid">
        @for (round of game.completedRounds(); track round.id) {
          <app-round-result-card [round]="round" [myBets]="player.betsByRound().get(round.id) ?? []" />
        } @empty {
          <div class="card empty">
            <app-icon name="flag" [size]="44" />
            <h2>Aún no hay resultados</h2>
            <p>Aparecerán aquí en cuanto termine la primera ronda.</p>
          </div>
        }
      </div>
    </section>
  `,
  styles: `
    .results-grid { display: grid; gap: 14px; }
    .live-note { display: flex; align-items: center; gap: 10px; color: var(--text-muted); }
    @media (min-width: 900px) {
      .results-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }
    }
    @media (min-width: 1600px) {
      .results-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    /* TV: la última ronda ocupa todo el ancho y en grande; las anteriores, debajo. */
    .page.tv-results { --content-max: 1760px; }
    .tv-results h1 { font-size: clamp(2.2rem, 3.2vw, 4.2rem); }
    .tv-results .live-note, .tv-results .page-title .muted { font-size: clamp(1rem, 1.4vw, 1.8rem); }
    .tv-results .results-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .tv-results .results-grid > :first-child { grid-column: 1 / -1; font-size: clamp(1.2rem, 2vw, 2.6rem); }
  `,
})
export class ResultsPage {
  protected readonly game = inject(GameStateService);
  protected readonly player = inject(PlayerSessionService);
  protected readonly tv = toSignal(inject(ActivatedRoute).queryParamMap.pipe(map((params) => params.has('tv'))), {
    initialValue: false,
  });
}
