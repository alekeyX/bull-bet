import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { GameStateService } from '../../core/services/game-state.service';
import { PlayerSessionService } from '../../core/services/player-session.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { RegisterFormComponent } from '../register/register-form.component';
import { PoolAmountComponent } from '../../shared/components/pool-amount.component';
import { BsPipe } from '../../shared/pipes/bs.pipe';
import { OddsPipe } from '../../shared/pipes/odds.pipe';
import { OptionRangePipe } from '../../shared/pipes/option-range.pipe';
import { BetSlipStore } from './bet-slip.store';

@Component({
  selector: 'app-betting-page',
  imports: [ReactiveFormsModule, RouterLink, DatePipe, IconComponent, RegisterFormComponent, PoolAmountComponent, BsPipe, OddsPipe, OptionRangePipe],
  providers: [BetSlipStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './betting.page.html',
  styleUrl: './betting.page.scss',
})
export class BettingPage {
  protected readonly store = inject(BetSlipStore);
  protected readonly game = inject(GameStateService);
  protected readonly player = inject(PlayerSessionService);
}
