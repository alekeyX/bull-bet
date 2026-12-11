import { Injectable, computed, inject, signal } from '@angular/core';
import type { MyBet, MyState, PlaceBetRequest, PlaceBetResult, PlayerAccess } from '../models/game.models';
import { AppError, toAppError } from '../utils/app-error';
import { BrowserStorageService } from './browser-storage.service';
import { SupabaseService } from './supabase.service';

const TOKEN_KEY = 'bull-bets.player-token';

/** Sesión del participante en este dispositivo: token personal, saldo y apuestas. */
@Injectable({ providedIn: 'root' })
export class PlayerSessionService {
  private readonly supabase = inject(SupabaseService);
  private readonly storage = inject(BrowserStorageService);

  private readonly tokenState = signal<string | null>(this.storage.get(TOKEN_KEY));
  private readonly meState = signal<MyState | null>(null);
  private readonly lastError = signal<AppError | null>(null);

  readonly hasToken = computed(() => this.tokenState() !== null);
  /** Token personal guardado en este dispositivo (para «Mi acceso»). */
  readonly token = this.tokenState.asReadonly();
  readonly me = this.meState.asReadonly();
  readonly error = this.lastError.asReadonly();
  readonly playerId = computed(() => this.meState()?.player.id ?? null);
  readonly name = computed(() => this.meState()?.player.name ?? null);
  readonly balance = computed(() => this.meState()?.balance ?? 0);
  readonly bets = computed(() => this.meState()?.bets ?? []);
  readonly betsByRound = computed(() => {
    const map = new Map<string, MyBet[]>();
    for (const bet of this.bets()) {
      const list = map.get(bet.roundId) ?? [];
      list.push(bet);
      map.set(bet.roundId, list);
    }
    return map;
  });

  /** Valida un token (enlace/QR) contra el servidor y lo guarda en el dispositivo. */
  async join(token: string): Promise<MyState> {
    const state = await this.supabase.rpc<MyState>('get_my_state', { p_player_token: token });
    this.storage.set(TOKEN_KEY, token);
    this.tokenState.set(token);
    this.meState.set(state);
    this.lastError.set(null);
    return state;
  }

  /**
   * Registro propio: crea el participante en el servidor y guarda en este
   * dispositivo el token personal que devuelve. Desde ese momento puede apostar.
   */
  async register(name: string): Promise<PlayerAccess['player']> {
    const access = await this.supabase.rpc<PlayerAccess>('register_player', { p_name: name });
    // El token se guarda antes de pedir el saldo: si esa segunda llamada falla,
    // el acceso no se pierde y se recupera en la siguiente sincronización.
    this.storage.set(TOKEN_KEY, access.token);
    this.tokenState.set(access.token);
    this.lastError.set(null);
    await this.refresh();
    return access.player;
  }

  async refresh(): Promise<void> {
    const token = this.tokenState();
    if (!token) {
      return;
    }
    try {
      this.meState.set(await this.supabase.rpc<MyState>('get_my_state', { p_player_token: token }));
      this.lastError.set(null);
    } catch (error) {
      const appError = toAppError(error);
      this.lastError.set(appError);
      if (appError.code === 'PLAYER_UNAUTHORIZED') {
        this.forget();
      }
    }
  }

  async placeBet(request: PlaceBetRequest): Promise<PlaceBetResult> {
    const token = this.tokenState();
    if (!token) {
      throw toAppError({ message: 'PLAYER_UNAUTHORIZED' });
    }
    try {
      const result = await this.supabase.rpc<PlaceBetResult>('place_bet', {
        p_player_token: token,
        p_round_id: request.roundId,
        p_option_id: request.optionId,
        p_amount: request.amount,
        p_idempotency_key: request.idempotencyKey,
      });
      this.meState.update((current) => {
        if (!current) {
          return current;
        }
        const alreadyKnown = current.bets.some((b) => b.id === result.bet.id);
        return {
          ...current,
          balance: result.balance,
          totalBet: alreadyKnown ? current.totalBet : current.totalBet + result.bet.amount,
          bets: alreadyKnown ? current.bets : [result.bet, ...current.bets],
        };
      });
      return result;
    } catch (error) {
      const appError = toAppError(error);
      if (appError.code === 'PLAYER_UNAUTHORIZED') {
        this.forget();
      }
      throw appError;
    }
  }

  /** Olvida el acceso en este dispositivo (no afecta al servidor). */
  forget(): void {
    this.storage.remove(TOKEN_KEY);
    this.tokenState.set(null);
    this.meState.set(null);
  }
}
