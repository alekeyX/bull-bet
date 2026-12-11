import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type {
  AdminOverview,
  CancelRoundResult,
  EventInfo,
  EventSettings,
  PlayerAccess,
  PoolDecision,
  Round,
  SettlementPreview,
  SpecialOutcomes,
} from '../models/game.models';
import { appError, toAppError } from '../utils/app-error';
import { AdminSessionService } from './admin-session.service';
import { GameStateService } from './game-state.service';
import { SupabaseService } from './supabase.service';

/**
 * Operaciones del organizador. Cada llamada envía el token de sesión y el
 * servidor la valida; el frontend nunca decide nada por su cuenta.
 */
@Injectable({ providedIn: 'root' })
export class AdminApiService {
  private readonly supabase = inject(SupabaseService);
  private readonly session = inject(AdminSessionService);
  private readonly game = inject(GameStateService);
  private readonly router = inject(Router);

  private readonly overviewState = signal<AdminOverview | null>(null);
  /** true mientras el panel está abierto: activa la recarga en vivo de movimientos. */
  readonly watching = signal(false);
  readonly overview = this.overviewState.asReadonly();

  refreshOverview(): Promise<void> {
    return this.call<AdminOverview>('admin_get_overview', {}, false).then((overview) => {
      this.overviewState.set(overview);
    });
  }

  // --- Evento -----------------------------------------------------------------
  updateEvent(settings: EventSettings): Promise<EventInfo> {
    return this.call('admin_update_event', {
      p_name: settings.name,
      p_minimum_bet: settings.minimumBet,
      p_initial_balance: settings.initialBalance,
    });
  }

  /** Abre o cierra el registro propio de participantes. */
  setRegistrationOpen(open: boolean): Promise<EventInfo> {
    return this.call('admin_set_registration_open', { p_open: open });
  }

  finishEvent(): Promise<EventInfo> {
    return this.call('admin_finish_event');
  }

  // --- Participantes ----------------------------------------------------------
  createPlayer(name: string): Promise<PlayerAccess> {
    return this.call('admin_create_player', { p_name: name });
  }

  renamePlayer(playerId: string, name: string): Promise<void> {
    return this.call('admin_rename_player', { p_player_id: playerId, p_name: name });
  }

  regeneratePlayerAccess(playerId: string): Promise<PlayerAccess> {
    return this.call('admin_regenerate_player_token', { p_player_id: playerId });
  }

  setPlayerActive(playerId: string, active: boolean): Promise<void> {
    return this.call('admin_set_player_active', { p_player_id: playerId, p_active: active });
  }

  // --- Rondas -----------------------------------------------------------------
  createRound(rider: { playerId: string } | { name: string }): Promise<Round> {
    return this.call('admin_create_round', {
      p_rider_player_id: 'playerId' in rider ? rider.playerId : null,
      p_rider_name: 'name' in rider ? rider.name : null,
    });
  }

  setTimeOptions(roundId: string, cutPoints: readonly number[]): Promise<Round> {
    return this.call('admin_set_time_options', { p_round_id: roundId, p_cut_points: cutPoints });
  }

  /** Nueva apuesta especial de Sí/No, con su propio pozo. */
  addSpecialMarket(roundId: string, question: string): Promise<Round> {
    return this.call('admin_add_special_market', { p_round_id: roundId, p_question: question });
  }

  removeSpecialMarket(marketId: string): Promise<Round> {
    return this.call('admin_remove_special_market', { p_market_id: marketId });
  }

  openBetting(roundId: string): Promise<Round> {
    return this.call('admin_open_betting', { p_round_id: roundId });
  }

  closeBetting(roundId: string): Promise<Round> {
    return this.call('admin_close_betting', { p_round_id: roundId });
  }

  previewSettlement(roundId: string, durationSeconds: number, outcomes: SpecialOutcomes): Promise<SettlementPreview> {
    return this.call(
      'admin_preview_settlement',
      { p_round_id: roundId, p_duration_seconds: durationSeconds, p_special_outcomes: outcomes },
      false,
    );
  }

  settleRound(roundId: string, durationSeconds: number, outcomes: SpecialOutcomes): Promise<Round> {
    return this.call('admin_settle_round', {
      p_round_id: roundId,
      p_duration_seconds: durationSeconds,
      p_special_outcomes: outcomes,
    });
  }

  /** Decide qué hacer con el pozo de un tipo de apuesta que nadie acertó. */
  resolveUnclaimedPool(marketId: string, decision: PoolDecision, playerId: string | null, note: string): Promise<Round> {
    return this.call('admin_resolve_unclaimed_pool', {
      p_market_id: marketId,
      p_decision: decision,
      p_player_id: playerId,
      p_note: note,
    });
  }

  cancelRound(roundId: string, reason: string): Promise<CancelRoundResult> {
    return this.call('admin_cancel_round', { p_round_id: roundId, p_reason: reason });
  }

  /**
   * Ejecuta una RPC de administración. Tras una escritura recarga el estado
   * público (además de la señal en tiempo real) para que el panel responda
   * al instante aunque Realtime esté caído.
   */
  private async call<T>(fn: string, args: Record<string, unknown> = {}, mutates = true): Promise<T> {
    const token = this.session.token();
    if (!token) {
      await this.router.navigateByUrl('/admin/entrar');
      throw appError('ADMIN_UNAUTHORIZED');
    }
    try {
      const result = await this.supabase.rpc<T>(fn, { p_admin_token: token, ...args });
      if (mutates) {
        void this.game.refresh();
        if (this.watching()) {
          void this.refreshOverview().catch(() => undefined);
        }
      }
      return result;
    } catch (error) {
      const appErr = toAppError(error);
      if (appErr.code === 'ADMIN_UNAUTHORIZED') {
        this.session.clear();
        await this.router.navigateByUrl('/admin/entrar');
      }
      throw appErr;
    }
  }
}
