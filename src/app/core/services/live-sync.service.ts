import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, filter, fromEvent, interval, merge } from 'rxjs';
import type { StateSignal } from '../models/game.models';
import { formatBs } from '../utils/money';
import { AdminApiService } from './admin-api.service';
import { GameStateService } from './game-state.service';
import { PlayerSessionService } from './player-session.service';
import { RealtimeService } from './realtime.service';
import { SupabaseService } from './supabase.service';
import { ToastService } from './toast.service';

const FALLBACK_POLL_MS = 15_000;

/**
 * Orquesta la sincronización en vivo:
 *  - Señal "bet"   → actualiza el pozo localmente (sin consultar) y, con
 *                    debounce, solo el ranking.
 *  - Señal "state" → (acciones del organizador, poco frecuentes) recarga la
 *                    instantánea pública y el estado del participante.
 *  - Reconexión, volver a la pestaña o recuperar la red → resincroniza.
 *  - Si Realtime no está disponible → sondeo de respaldo cada 15 s.
 * Se inicia una sola vez para toda la aplicación.
 */
@Injectable({ providedIn: 'root' })
export class LiveSyncService {
  private readonly supabase = inject(SupabaseService);
  private readonly realtime = inject(RealtimeService);
  private readonly game = inject(GameStateService);
  private readonly player = inject(PlayerSessionService);
  private readonly admin = inject(AdminApiService);
  private readonly toasts = inject(ToastService);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private readonly fullRefresh$ = new Subject<void>();
  private readonly leaderboardRefresh$ = new Subject<void>();
  private readonly playerRefresh$ = new Subject<void>();
  private readonly adminRefresh$ = new Subject<void>();
  private started = false;

  start(): void {
    if (this.started || !this.supabase.configured) {
      return;
    }
    this.started = true;
    void this.refreshAll();
    this.realtime.connect();

    this.realtime.bets$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((signal) => {
      this.game.applyBetSignal(signal);
      this.leaderboardRefresh$.next();
      if (signal.playerId === this.player.playerId()) {
        this.playerRefresh$.next(); // misma persona apostando desde otro dispositivo
      }
      if (this.admin.watching()) {
        this.adminRefresh$.next();
      }
    });

    this.realtime.state$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((signal) => {
      void this.refreshAll().then(() => this.notify(signal));
    });

    const view = this.document.defaultView;
    const becameVisible = fromEvent(this.document, 'visibilitychange').pipe(
      filter(() => this.document.visibilityState === 'visible'),
    );
    const backOnline = view ? fromEvent(view, 'online') : new Subject<Event>();
    const fallbackPoll = interval(FALLBACK_POLL_MS).pipe(
      filter(() => this.realtime.status() !== 'live' && this.document.visibilityState === 'visible'),
    );
    merge(this.realtime.reconnected$, becameVisible, backOnline, fallbackPoll)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.fullRefresh$.next());

    this.fullRefresh$.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef)).subscribe(() => void this.refreshAll());
    this.leaderboardRefresh$.pipe(debounceTime(600), takeUntilDestroyed(this.destroyRef)).subscribe(() => void this.game.refreshLeaderboard());
    this.playerRefresh$.pipe(debounceTime(400), takeUntilDestroyed(this.destroyRef)).subscribe(() => void this.player.refresh());
    this.adminRefresh$
      .pipe(debounceTime(1000), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => void this.admin.refreshOverview().catch(() => undefined));
  }

  private async refreshAll(): Promise<void> {
    await Promise.all([
      this.game.refresh(),
      this.player.refresh(),
      this.admin.watching() ? this.admin.refreshOverview().catch(() => undefined) : Promise.resolve(),
    ]);
  }

  private notify(signal: StateSignal): void {
    const label = signal.roundNumber ? `Ronda #${signal.roundNumber}` : 'Ronda';
    switch (signal.reason) {
      case 'round_opened':
        this.toasts.show('info', '¡Apuestas abiertas!', `${label} · ${signal.riderName ?? ''} se sube al toro`);
        break;
      case 'round_closed':
        this.toasts.show('info', 'Apuestas cerradas', `${label} · ¡a montar!`);
        break;
      case 'round_cancelled':
        this.toasts.show('info', `${label} cancelada`, 'Las apuestas fueron reembolsadas.');
        break;
      case 'round_settled':
        this.toasts.show('success', `Resultado de la ${label.toLowerCase()}`, signal.riderName);
        this.notifyPrize(signal.roundId);
        break;
      case 'event_finished':
        this.toasts.show('info', 'Evento finalizado', '¡Gracias por participar!');
        break;
      default:
        break;
    }
  }

  private notifyPrize(roundId: string | undefined): void {
    const won = this.player.bets().filter((bet) => bet.roundId === roundId && (bet.prize ?? 0) > 0);
    const total = won.reduce((sum, bet) => sum + (bet.prize ?? 0), 0);
    if (total > 0) {
      const hits = won.length === 1 ? '1 apuesta acertada' : `${won.length} apuestas acertadas`;
      this.toasts.show('prize', `¡Cobraste ${formatBs(total)}!`, `${hits} en la ronda #${won[0].roundNumber}`);
    }
  }
}
