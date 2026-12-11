import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { LeaderboardEntry } from '../../core/models/game.models';
import { BsPipe } from '../pipes/bs.pipe';
import { IconComponent } from './icon/icon.component';

@Component({
  selector: 'app-leaderboard-table',
  imports: [BsPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './leaderboard-table.component.scss',
  template: `
    @if (rows().length === 0) {
      <p class="muted center">Aún no hay participantes.</p>
    } @else {
      <table class="board" [class.compact]="compact()">
        <thead>
          <tr>
            <th scope="col" class="pos">#</th>
            <th scope="col">Nombre</th>
            <th scope="col" class="amount">Saldo</th>
            @if (!compact()) {
              <th scope="col" class="stat">Acertadas</th>
              <th scope="col" class="amount">Premios</th>
            }
          </tr>
        </thead>
        <tbody>
          @for (row of rows(); track row.playerId) {
            @let medal = hasMedal(row);
            <tr [class.me]="row.playerId === highlightPlayerId()" [class]="medal ? 'rank-' + row.position : ''">
              <td class="pos">
                @if (medal) {
                  <span class="medal" [attr.aria-label]="'Puesto ' + row.position">
                    <app-icon name="trophy" [size]="compact() ? 16 : 20" />
                  </span>
                } @else {
                  {{ row.position }}
                }
              </td>
              <td class="name">
                {{ row.name }}
                @if (row.playerId === highlightPlayerId()) { <span class="you">tú</span> }
              </td>
              <td class="amount num">{{ row.balance | bs }}</td>
              @if (!compact()) {
                <td class="stat num">{{ row.correctBets }}</td>
                <td class="amount num">{{ row.totalPrizes | bs }}</td>
              }
            </tr>
          }
        </tbody>
      </table>
    }
  `,
})
export class LeaderboardTableComponent {
  readonly entries = input.required<readonly LeaderboardEntry[]>();
  readonly highlightPlayerId = input<string | null>(null);
  readonly compact = input(false);
  readonly limit = input<number | null>(null);

  protected readonly rows = computed(() => {
    const limit = this.limit();
    return limit === null ? this.entries() : this.entries().slice(0, limit);
  });

  /**
   * Trofeo solo para el podio que ya ganó algún premio: al empezar la noche todos
   * empatan en el puesto 1 con el saldo inicial y nadie debería verse «campeón».
   */
  protected hasMedal(row: LeaderboardEntry): boolean {
    return row.position <= 3 && row.totalPrizes > 0;
  }
}
