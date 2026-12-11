import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AdminSessionService } from '../../core/services/admin-session.service';
import { GameStateService } from '../../core/services/game-state.service';
import { PlayerSessionService } from '../../core/services/player-session.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { MyAccessDialogComponent } from '../event/my-access-dialog.component';
import { LeaderboardTableComponent } from '../../shared/components/leaderboard-table.component';
import { PoolAmountComponent } from '../../shared/components/pool-amount.component';
import { RoundResultCardComponent } from '../../shared/components/round-result-card.component';
import { RoundStatusBadgeComponent } from '../../shared/components/round-status-badge.component';
import { BsPipe } from '../../shared/pipes/bs.pipe';
import { CountPipe } from '../../shared/pipes/count.pipe';

@Component({
  selector: 'app-dashboard-page',
  imports: [
    RouterLink, IconComponent, LeaderboardTableComponent, PoolAmountComponent,
    RoundResultCardComponent, RoundStatusBadgeComponent, BsPipe, CountPipe, MyAccessDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.scss',
})
export class DashboardPage {
  protected readonly game = inject(GameStateService);
  protected readonly player = inject(PlayerSessionService);
  protected readonly admin = inject(AdminSessionService);

  protected readonly showMyAccess = signal(false);
  protected readonly latestResults = computed(() => this.game.completedRounds().slice(0, 3));
  protected readonly myBetsInCurrent = computed(() => {
    const round = this.game.currentRound();
    return round ? (this.player.betsByRound().get(round.id) ?? []) : [];
  });
  protected readonly isRiderNow = computed(() => {
    const round = this.game.currentRound();
    return round !== null && round.riderPlayerId !== null && round.riderPlayerId === this.player.playerId();
  });

  protected forgetDevice(): void {
    if (confirm('¿Salir en este celular? Tu participante y tu saldo se conservan. Para volver a entrar necesitarás el enlace de «Mi acceso» (guárdalo antes de salir) o un QR nuevo del organizador.')) {
      this.player.forget();
    }
  }
}
