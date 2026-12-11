import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ROUND_STATUS_LABELS, TRANSACTION_LABELS } from '../../../core/domain/rounds';
import type { RoundStatus, TransactionType } from '../../../core/models/game.models';
import { AdminApiService } from '../../../core/services/admin-api.service';
import { GameStateService } from '../../../core/services/game-state.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { BsPipe } from '../../../shared/pipes/bs.pipe';

/** Consulta de pozos y del libro de movimientos, con verificación de integridad. */
@Component({
  selector: 'app-ledger',
  imports: [DatePipe, IconComponent, BsPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      @if (api.overview(); as overview) {
        <div class="card integrity" [class.bad]="!overview.ledger.consistent">
          <app-icon [name]="overview.ledger.consistent ? 'check' : 'alert'" [size]="26" />
          <div>
            <strong>{{ overview.ledger.consistent ? 'Libro cuadrado' : '¡Descuadre detectado!' }}</strong>
            <p class="muted small">
              Emitido {{ overview.ledger.issued | bs }} = saldos {{ overview.ledger.balances | bs }}
              + en pozos {{ overview.ledger.heldInPools | bs }}
              @if (!overview.ledger.consistent) { (esperado en pozos: {{ overview.ledger.expectedHeld | bs }}) }
            </p>
          </div>
        </div>
      }

      <section class="card">
        <h3 class="card-title"><app-icon name="coin" /> Pozos por ronda</h3>
        <table class="table">
          <thead><tr><th>#</th><th>Jinete</th><th>Estado</th><th class="right">Apuestas</th><th class="right">Pozo</th></tr></thead>
          <tbody>
            @for (r of rounds(); track r.id) {
              <tr>
                <td>{{ r.number }}</td>
                <td>{{ r.riderName }}</td>
                <td>{{ statusLabel(r.status) }}</td>
                <td class="right num">{{ r.betsCount }}</td>
                <td class="right num">{{ r.pool | bs }}</td>
              </tr>
            } @empty {
              <tr><td colspan="5" class="muted">Sin rondas.</td></tr>
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <div class="row-between">
          <h3 class="card-title"><app-icon name="list" /> Movimientos</h3>
          <button type="button" class="icon-btn" title="Actualizar" (click)="reload()"><app-icon name="refresh" /></button>
        </div>
        <select class="input filter" aria-label="Filtrar por participante" (change)="playerFilter.set(filter.value)" #filter>
          <option value="">Todos los participantes</option>
          @for (p of api.overview()?.players ?? []; track p.id) { <option [value]="p.id">{{ p.name }}</option> }
        </select>
        <ul class="moves">
          @for (t of transactions(); track t.id) {
            <li>
              <div>
                <strong>{{ t.playerName }}</strong> · {{ typeLabel(t.type) }}
                <p class="faint small">#{{ t.sequenceNumber }} · {{ t.createdAt | date: 'HH:mm:ss' }} · {{ t.description }}</p>
              </div>
              <span class="num amount" [class.neg]="t.amount < 0">{{ t.amount | bs: 'signed' }}</span>
            </li>
          } @empty {
            <li class="muted">Sin movimientos.</li>
          }
        </ul>
        <p class="hint">Se muestran los 300 movimientos más recientes. El libro es de solo inserción: nada se edita ni se borra.</p>
      </section>
    </div>
  `,
  styles: `
    .small { font-size: 0.8rem; }
    .integrity { display: flex; gap: 12px; align-items: center; border-color: rgba(124, 196, 127, 0.45); }
    .integrity app-icon { color: var(--success); }
    .integrity.bad { border-color: var(--danger); }
    .integrity.bad app-icon { color: var(--danger); }
    .table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    .table th { text-align: left; color: var(--text-faint); font-size: 0.75rem; text-transform: uppercase; padding: 6px; }
    .table td { padding: 8px 6px; border-top: 1px solid var(--border-soft); }
    .right { text-align: right; }
    .filter { margin-bottom: 10px; }
    .moves { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
    .moves li { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border-soft); }
    .amount { font-weight: 800; color: var(--success); white-space: nowrap; }
    .amount.neg { color: var(--danger); }
  `,
})
export class LedgerComponent {
  protected readonly api = inject(AdminApiService);
  private readonly game = inject(GameStateService);
  protected readonly playerFilter = signal('');
  protected readonly rounds = computed(() => [...this.game.rounds()].reverse());
  protected readonly transactions = computed(() => {
    const all = this.api.overview()?.transactions ?? [];
    const playerId = this.playerFilter();
    return playerId ? all.filter((t) => t.playerId === playerId) : all;
  });

  protected statusLabel(status: RoundStatus): string {
    return ROUND_STATUS_LABELS[status];
  }

  protected typeLabel(type: TransactionType): string {
    return TRANSACTION_LABELS[type];
  }

  protected reload(): void {
    void this.api.refreshOverview().catch(() => undefined);
  }
}
