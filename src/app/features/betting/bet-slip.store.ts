import { Injectable, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { quickAmounts, validateBetDraft } from '../../core/domain/betting';
import { estimatePayout } from '../../core/domain/odds';
import { findOption, specialMarkets, timeMarket } from '../../core/domain/rounds';
import type { PlaceBetResult } from '../../core/models/game.models';
import { GameStateService } from '../../core/services/game-state.service';
import { PlayerSessionService } from '../../core/services/player-session.service';
import { toAppError } from '../../core/utils/app-error';
import { bsToCents } from '../../core/utils/money';
import { uuidV4 } from '../../core/utils/uuid';

export interface BetConfirmation extends PlaceBetResult {
  readonly roundNumber: number;
  readonly riderName: string;
}

/**
 * Estado del boleto de apuesta (ámbito de la pantalla Apostar).
 * La clave de idempotencia se conserva entre reintentos del MISMO boleto y se
 * renueva al confirmarse o al cambiar la predicción o el importe.
 */
@Injectable()
export class BetSlipStore {
  private readonly game = inject(GameStateService);
  private readonly player = inject(PlayerSessionService);
  private idempotencyKey = uuidV4();

  readonly round = this.game.openRound;
  readonly timeMarket = computed(() => {
    const round = this.round();
    return round ? timeMarket(round) : null;
  });
  readonly specialMarkets = computed(() => {
    const round = this.round();
    return round ? specialMarkets(round) : [];
  });

  /** Se reinicia automáticamente cuando se abre otra ronda. */
  readonly selectedOptionId = linkedSignal<string | undefined, string | null>({
    source: () => this.round()?.id,
    computation: () => null,
  });
  /** Opción elegida junto con su tipo de apuesta (cada tipo tiene su propio pozo). */
  readonly selection = computed(() => {
    const round = this.round();
    return round ? findOption(round, this.selectedOptionId()) : null;
  });
  readonly selectedOption = computed(() => this.selection()?.option ?? null);
  /** Texto corto de la predicción: «Entre 10 y 20 s» o «¿Pierde el sombrero? · Sí». */
  readonly selectionLabel = computed(() => {
    const selection = this.selection();
    if (!selection) {
      return null;
    }
    return selection.market.kind === 'SPECIAL'
      ? `${selection.market.question} · ${selection.option.label}`
      : selection.option.label;
  });

  readonly amountControl = new FormControl<number | null>(null);
  private readonly amountBs = toSignal(this.amountControl.valueChanges, { initialValue: this.amountControl.value });
  readonly amount = computed(() => {
    const value = this.amountBs();
    return value === null || !Number.isFinite(value) ? null : bsToCents(value);
  });

  readonly minimumBet = computed(() => this.game.event()?.minimumBet ?? 500);
  readonly balance = this.player.balance;
  readonly isRider = computed(() => {
    const round = this.round();
    return round !== null && round.riderPlayerId !== null && round.riderPlayerId === this.player.playerId();
  });
  readonly quickAmounts = computed(() => quickAmounts(this.minimumBet(), this.balance()));
  readonly validationError = computed(() =>
    validateBetDraft({
      round: this.round(),
      optionId: this.selectedOptionId(),
      amount: this.amount(),
      balance: this.balance(),
      minimumBet: this.minimumBet(),
      playerId: this.player.playerId(),
    }),
  );
  /**
   * Cuánto cobraría esta apuesta si acierta, con el pozo de AHORA. Cambia
   * mientras siguen entrando apuestas: el reparto definitivo se calcula al cerrar.
   */
  readonly estimatedPayout = computed(() => {
    const selection = this.selection();
    const amount = this.amount();
    if (!selection || amount === null || this.validationError() !== null) {
      return null;
    }
    return estimatePayout(selection.market, selection.option, amount);
  });
  readonly myBetsInRound = computed(() => {
    const round = this.round();
    return round ? (this.player.betsByRound().get(round.id) ?? []) : [];
  });

  readonly submitting = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly confirmation = signal<BetConfirmation | null>(null);

  constructor() {
    // Importe inicial: la apuesta mínima del evento.
    effect(() => {
      const minimum = this.minimumBet();
      untracked(() => {
        if (this.amountControl.value === null) {
          this.amountControl.setValue(minimum / 100);
        }
      });
    });
  }

  selectOption(optionId: string): void {
    if (this.selectedOptionId() !== optionId) {
      this.selectedOptionId.set(optionId);
      this.renewKey();
    }
  }

  setAmount(cents: number): void {
    this.amountControl.setValue(cents / 100);
    this.renewKey();
  }

  onAmountEdited(): void {
    this.renewKey();
  }

  async submit(): Promise<void> {
    const round = this.round();
    const optionId = this.selectedOptionId();
    const amount = this.amount();
    if (this.submitting() || this.validationError() || !round || !optionId || amount === null) {
      return;
    }
    this.submitting.set(true);
    this.submitError.set(null);
    try {
      const result = await this.player.placeBet({ roundId: round.id, optionId, amount, idempotencyKey: this.idempotencyKey });
      // El servidor devuelve los totales actualizados: las cuotas se ven al instante
      // sin esperar al mensaje en tiempo real.
      this.game.applyBetSignal(result.signal);
      this.confirmation.set({ ...result, roundNumber: round.number, riderName: round.riderName });
      this.renewKey();
    } catch (error) {
      // Se conserva la clave: si la apuesta llegó al servidor, reintentar no la duplica.
      this.submitError.set(toAppError(error).message);
    } finally {
      this.submitting.set(false);
    }
  }

  anotherBet(): void {
    this.confirmation.set(null);
    this.submitError.set(null);
  }

  private renewKey(): void {
    this.idempotencyKey = uuidV4();
    this.submitError.set(null);
  }
}
