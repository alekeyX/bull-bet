import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AdminApiService } from '../../core/services/admin-api.service';
import { AdminSessionService } from '../../core/services/admin-session.service';
import { GameStateService } from '../../core/services/game-state.service';
import { IconComponent, type IconName } from '../../shared/components/icon/icon.component';
import { EventSettingsComponent } from './components/event-settings.component';
import { LedgerComponent } from './components/ledger.component';
import { PlayersAdminComponent } from './components/players-admin.component';
import { RoundControlComponent } from './components/round-control.component';

type AdminTab = 'round' | 'players' | 'event' | 'ledger';

const TABS: readonly { readonly id: AdminTab; readonly label: string; readonly icon: IconName }[] = [
  { id: 'round', label: 'Ronda', icon: 'bull' },
  { id: 'players', label: 'Participantes', icon: 'users' },
  { id: 'event', label: 'Evento', icon: 'settings' },
  { id: 'ledger', label: 'Movimientos', icon: 'list' },
];

import { CountPipe } from '../../shared/pipes/count.pipe';

@Component({
  selector: 'app-admin-page',
  imports: [RouterLink, IconComponent, RoundControlComponent, PlayersAdminComponent, EventSettingsComponent, LedgerComponent, CountPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-title">
        <h1 class="gold-text">Panel del organizador</h1>
        <div class="row">
          <a routerLink="/" class="btn btn-sm btn-ghost">Inicio</a>
          <button type="button" class="btn btn-sm btn-ghost" (click)="logout()"><app-icon name="logout" [size]="16" /> Salir</button>
        </div>
      </header>

      @if (game.pendingDecisionRounds().length > 0 && tab() !== 'round') {
        <button type="button" class="card warn" (click)="tab.set('round')">
          <app-icon name="alert" /> {{ game.pendingDecisionRounds().length | count: 'pozo' }} sin ganadores {{ game.pendingDecisionRounds().length === 1 ? 'espera' : 'esperan' }} tu decisión.
        </button>
      }

      <nav class="tabs" role="tablist" aria-label="Secciones del panel">
        @for (t of tabs; track t.id) {
          <button type="button" role="tab" class="tab" [class.active]="tab() === t.id"
                  [attr.aria-selected]="tab() === t.id" (click)="tab.set(t.id)">
            <app-icon [name]="t.icon" [size]="18" /> <span>{{ t.label }}</span>
          </button>
        }
      </nav>

      @switch (tab()) {
        @case ('round') { <app-round-control /> }
        @case ('players') { <app-players-admin /> }
        @case ('event') { <app-event-settings /> }
        @case ('ledger') { <app-ledger /> }
      }
    </section>
  `,
  styles: `
    .tabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; padding: 4px; border-radius: 14px; background: rgba(0, 0, 0, 0.3); border: 1px solid var(--border-soft); }
    .tab { display: flex; flex-direction: column; align-items: center; gap: 2px; min-height: 52px; padding: 6px 2px; border: 0; border-radius: 10px; background: transparent; color: var(--text-faint); font-size: 0.72rem; font-weight: 700; cursor: pointer; }
    .tab.active { background: var(--surface-3); color: var(--gold-light); }
    .warn { display: flex; align-items: center; gap: 10px; color: var(--warning); text-align: left; cursor: pointer; font-weight: 600; }
    @media (min-width: 700px) { .tab { flex-direction: row; justify-content: center; gap: 8px; font-size: 0.92rem; } }
  `,
})
export class AdminPage implements OnInit, OnDestroy {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly router = inject(Router);
  protected readonly game = inject(GameStateService);
  protected readonly tabs = TABS;
  protected readonly tab = signal<AdminTab>('round');

  ngOnInit(): void {
    this.api.watching.set(true);
    void this.api.refreshOverview().catch(() => undefined);
  }

  ngOnDestroy(): void {
    this.api.watching.set(false);
  }

  protected async logout(): Promise<void> {
    await this.session.logout();
    await this.router.navigateByUrl('/');
  }
}
