import { Injectable, computed, inject, signal } from '@angular/core';
import type { BetSignal, LeaderboardEntry, Market, PublicState, Round } from '../models/game.models';
import { completedRounds, pendingDecisionMarkets, pickCurrentRound } from '../domain/rounds';
import type { AppError } from '../utils/app-error';
import { toAppError } from '../utils/app-error';
import { SupabaseService } from './supabase.service';

/**
 * Estado PÚBLICO del evento (evento, rondas, pozos, resultados y ranking).
 * Se carga con una instantánea y se mantiene al día con señales en tiempo real.
 */
@Injectable({ providedIn: 'root' })
export class GameStateService {
  private readonly supabase = inject(SupabaseService);

  private readonly state = signal<PublicState | null>(null);
  private readonly lastError = signal<AppError | null>(null);
  private refreshing: Promise<void> | null = null;
  private refreshAgain = false;

  readonly loaded = computed(() => this.state() !== null);
  readonly error = this.lastError.asReadonly();
  readonly event = computed(() => this.state()?.event ?? null);
  readonly rounds = computed(() => this.state()?.rounds ?? []);
  readonly leaderboard = computed(() => this.state()?.leaderboard ?? []);

  readonly openRound = computed(() => this.rounds().find((r) => r.status === 'OPEN') ?? null);
  readonly currentRound = computed(() => pickCurrentRound(this.rounds()));
  readonly completedRounds = computed(() => completedRounds(this.rounds()));
  /** Rondas con algún pozo sin ganadores esperando la decisión del organizador. */
  readonly pendingDecisionRounds = computed(() => this.rounds().filter((r) => pendingDecisionMarkets(r).length > 0));
  readonly roundsById = computed(() => new Map(this.rounds().map((r) => [r.id, r])));

  /**
   * Recarga la instantánea completa. Las llamadas concurrentes se agrupan:
   * nunca hay más de una petición en curso y otra encolada.
   */
  refresh(): Promise<void> {
    if (this.refreshing) {
      this.refreshAgain = true;
      return this.refreshing;
    }
    this.refreshing = this.load().finally(() => {
      this.refreshing = null;
      if (this.refreshAgain) {
        this.refreshAgain = false;
        void this.refresh();
      }
    });
    return this.refreshing;
  }

  /** Solo el ranking (tras una apuesta cambian saldos, no el resto). */
  async refreshLeaderboard(): Promise<void> {
    try {
      const leaderboard = await this.supabase.rpc<LeaderboardEntry[]>('get_leaderboard');
      this.state.update((current) => (current ? { ...current, leaderboard } : current));
    } catch (error) {
      this.lastError.set(toAppError(error));
    }
  }

  /**
   * Aplica una señal de apuesta: actualiza el pozo de la ronda, el de ese tipo
   * de apuesta y lo apostado a cada opción (las cuotas en vivo). El resto del
   * estado conserva su identidad para no repintar de más.
   */
  applyBetSignal(signal: BetSignal): void {
    this.state.update((current) => {
      if (!current) {
        return current;
      }
      let changed = false;
      const rounds = current.rounds.map((round): Round => {
        // Ignora señales atrasadas (llegan fuera de orden tras una recarga).
        if (round.id !== signal.roundId || round.status !== 'OPEN' || signal.betsCount < round.betsCount) {
          return round;
        }
        changed = true;
        const stakes = new Map(signal.options.map((o) => [o.id, o]));
        const markets = round.markets.map((market): Market =>
          market.id !== signal.marketId
            ? market
            : {
                ...market,
                pool: signal.marketPool,
                betsCount: signal.marketBetsCount,
                options: market.options.map((option) => {
                  const stake = stakes.get(option.id);
                  return stake ? { ...option, staked: stake.staked, betsCount: stake.betsCount } : option;
                }),
              },
        );
        return { ...round, pool: signal.totalPool, betsCount: signal.betsCount, markets };
      });
      return changed ? { ...current, rounds } : current;
    });
  }

  private async load(): Promise<void> {
    try {
      const snapshot = await this.supabase.rpc<PublicState>('get_public_state');
      this.state.set(snapshot);
      this.lastError.set(null);
    } catch (error) {
      this.lastError.set(toAppError(error));
    }
  }
}
