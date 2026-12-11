import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { formatMultiplier } from '../../core/domain/odds';
import { RESOLUTION_LABELS, winningOption } from '../../core/domain/rounds';
import type { Market, MarketResult, MarketWinner, MyBet, Round } from '../../core/models/game.models';
import { BsPipe } from '../pipes/bs.pipe';
import { CountPipe } from '../pipes/count.pipe';
import { SecondsPipe } from '../pipes/seconds.pipe';
import { IconComponent } from './icon/icon.component';

const BET_STATUS_LABELS: Readonly<Record<MyBet['status'], string>> = {
  PLACED: 'En juego',
  CORRECT: 'Acertaste',
  WRONG: 'No acertaste',
  REFUNDED: 'Reembolsada',
};

/** En la vista compacta solo se ve el podio de cada tipo de apuesta. */
const COMPACT_WINNERS = 3;

interface MarketView {
  readonly market: Market;
  readonly result: MarketResult;
  readonly answer: string | null;
  /** Cuánto pagó cada Bs apostado a la opción ganadora. */
  readonly multiplier: string | null;
  readonly winners: readonly MarketWinner[];
  readonly hiddenWinners: number;
  readonly resolutionLabel: string;
}

@Component({
  selector: 'app-round-result-card',
  imports: [BsPipe, SecondsPipe, IconComponent, CountPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './round-result-card.component.scss',
  template: `
    @let r = round();
    <article class="card result" [class.compact]="compact()" [class.cancelled]="r.status === 'CANCELLED'">
      <header class="result-head">
        <div>
          <p class="eyebrow">Ronda #{{ r.number }}</p>
          <h3 class="rider"><app-icon name="bull" [size]="compact() ? 18 : 22" /> {{ r.riderName }}</h3>
        </div>
        @if (r.status === 'FINISHED') {
          <div class="time">
            <app-icon name="timer" [size]="18" />
            <span class="num display">{{ r.durationSeconds | seconds }}</span>
          </div>
        } @else {
          <span class="badge badge-cancelled">Cancelada</span>
        }
      </header>

      @if (r.status === 'CANCELLED') {
        <p class="muted">{{ r.cancelReason }} · apuestas reembolsadas.</p>
      } @else {
        <div class="facts">
          <span>En juego <strong class="num gold-text">{{ r.pool | bs }}</strong></span>
          <span>{{ r.betsCount | count: 'apuesta' }}</span>
        </div>

        @for (view of markets(); track view.market.id) {
          <section class="market" [class.market-special]="view.market.kind === 'SPECIAL'">
            <header class="market-head">
              <p class="market-question">
                {{ view.market.question }}
                @if (view.answer) { <strong class="answer">{{ view.answer }}</strong> }
              </p>
              <p class="market-facts">
                <span>Pozo <strong class="num">{{ view.result.totalPool | bs }}</strong></span>
                @if (view.multiplier) { <span class="multiplier num">Pagó {{ view.multiplier }}</span> }
              </p>
            </header>

            @if (view.winners.length > 0) {
              <ol class="podium">
                @for (w of view.winners; track w.playerId; let i = $index) {
                  <li class="podium-item" [class]="i < 3 ? 'place-' + (i + 1) : ''" [style.animation-delay.ms]="i * 110">
                    <span class="place-icon">
                      @if (i < 3) { <app-icon name="trophy" [size]="18" /> } @else { <span class="num">{{ i + 1 }}</span> }
                    </span>
                    <span class="winner-name">{{ w.playerName }}</span>
                    <span class="staked faint num">apostó {{ w.staked | bs }}</span>
                    <span class="prize num">+{{ w.prize | bs }}</span>
                  </li>
                }
              </ol>
              @if (view.hiddenWinners > 0) {
                <p class="faint more">y {{ view.hiddenWinners | count: 'ganador' : 'ganadores' }} más</p>
              }
            } @else {
              <p class="resolution" [class.pending]="view.result.resolution === 'PENDING_DECISION'">
                <app-icon name="alert" [size]="16" /> {{ view.resolutionLabel }}
                @if (view.result.awardedPlayerName) { · {{ view.result.awardedPlayerName }} }
                @if (view.result.resolutionNote) { <span class="muted"> — {{ view.result.resolutionNote }}</span> }
              </p>
            }
          </section>
        }
      }

      @if (myBets().length > 0) {
        <div class="mine">
          <p class="eyebrow">Tus apuestas</p>
          <ul>
            @for (bet of myBets(); track bet.id) {
              <li [class]="'bet-' + bet.status.toLowerCase()">
                <span>
                  {{ bet.amount | bs }} ·
                  @if (bet.marketKind === 'SPECIAL') { {{ bet.marketQuestion }} {{ bet.optionLabel }} } @else { {{ bet.optionLabel }} }
                </span>
                <span class="bet-outcome">
                  {{ betStatusLabel(bet) }}
                  @if (bet.prize) { <strong class="num"> +{{ bet.prize | bs }}</strong> }
                </span>
              </li>
            }
          </ul>
        </div>
      }
    </article>
  `,
})
export class RoundResultCardComponent {
  readonly round = input.required<Round>();
  readonly myBets = input<readonly MyBet[]>([]);
  readonly compact = input(false);

  /** Un bloque (con su propio podio) por cada tipo de apuesta liquidado. */
  protected readonly markets = computed((): MarketView[] => {
    const limit = this.compact() ? COMPACT_WINNERS : Infinity;
    return this.round().markets.flatMap((market) => {
      const result = market.result;
      if (!result) {
        return [];
      }
      const winner = winningOption(market);
      return [{
        market,
        result,
        answer: winner?.label ?? null,
        multiplier: result.winningStake > 0 ? formatMultiplier(result.totalPool / result.winningStake) : null,
        winners: result.winners.slice(0, limit),
        hiddenWinners: Math.max(0, result.winners.length - limit),
        resolutionLabel: RESOLUTION_LABELS[result.resolution],
      }];
    });
  });

  protected betStatusLabel(bet: MyBet): string {
    return BET_STATUS_LABELS[bet.status];
  }
}
