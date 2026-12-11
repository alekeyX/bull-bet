import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { cutPointsOf, parseCutPoints, pendingDecisionMarkets, specialMarkets, timeMarket } from '../../../core/domain/rounds';
import type { PoolDecision, Round, SettlementMarketPlan, SettlementPreview, SpecialOutcomes } from '../../../core/models/game.models';
import { AdminApiService } from '../../../core/services/admin-api.service';
import { GameStateService } from '../../../core/services/game-state.service';
import { ToastService } from '../../../core/services/toast.service';
import { appError } from '../../../core/utils/app-error';
import { formatBs } from '../../../core/utils/money';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { PoolAmountComponent } from '../../../shared/components/pool-amount.component';
import { RoundStatusBadgeComponent } from '../../../shared/components/round-status-badge.component';
import { BsPipe } from '../../../shared/pipes/bs.pipe';
import { OptionRangePipe } from '../../../shared/pipes/option-range.pipe';
import { SecondsPipe } from '../../../shared/pipes/seconds.pipe';
import { adminActionRunner } from './admin-action';

import { CountPipe } from '../../../shared/pipes/count.pipe';

const OTHER_RIDER = '__other__';

@Component({
  selector: 'app-round-control',
  imports: [ReactiveFormsModule, IconComponent, PoolAmountComponent, RoundStatusBadgeComponent, BsPipe, OptionRangePipe, SecondsPipe, CountPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './round-control.component.html',
  styleUrl: './round-control.component.scss',
})
export class RoundControlComponent {
  private readonly api = inject(AdminApiService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly toasts = inject(ToastService);
  protected readonly game = inject(GameStateService);
  protected readonly action = adminActionRunner();
  protected readonly otherRider = OTHER_RIDER;

  /** Rondas que requieren atención del organizador. */
  protected readonly manageable = computed(() =>
    this.game
      .rounds()
      .filter((r) => ['PENDING', 'OPEN', 'CLOSED'].includes(r.status) || pendingDecisionMarkets(r).length > 0),
  );
  private readonly pickedId = signal<string | null>(null);
  protected readonly round = computed<Round | null>(() => {
    const list = this.manageable();
    return (
      list.find((r) => r.id === this.pickedId()) ??
      list.find((r) => r.status === 'OPEN') ??
      list.find((r) => r.status === 'CLOSED') ??
      list.find((r) => pendingDecisionMarkets(r).length > 0) ??
      list.find((r) => r.status === 'PENDING') ??
      null
    );
  });
  protected readonly timeMarket = computed(() => {
    const r = this.round();
    return r ? timeMarket(r) : null;
  });
  protected readonly specials = computed(() => {
    const r = this.round();
    return r ? specialMarkets(r) : [];
  });
  /** Pozos sin ganadores: se deciden de uno en uno. */
  protected readonly pendingMarkets = computed(() => {
    const r = this.round();
    return r ? pendingDecisionMarkets(r) : [];
  });
  protected readonly pendingMarket = computed(() => this.pendingMarkets()[0] ?? null);
  /** Clave primitiva: los formularios se reinician solo si cambia la ronda, su estado o el pozo a decidir. */
  private readonly roundKey = computed(() => {
    const r = this.round();
    return r ? `${r.id}:${r.status}:${this.pendingMarket()?.id ?? ''}` : null;
  });
  protected readonly riders = computed(() =>
    [...this.game.leaderboard()].sort((a, b) => a.name.localeCompare(b.name, 'es')),
  );

  // --- Formularios -------------------------------------------------------------
  protected readonly createForm = this.fb.group({
    rider: ['', Validators.required],
    otherName: ['', Validators.maxLength(40)],
  });
  private readonly riderChoice = toSignal(this.createForm.controls.rider.valueChanges, { initialValue: '' });
  protected readonly isOtherRider = computed(() => this.riderChoice() === OTHER_RIDER);

  protected readonly cutPoints = this.fb.control('');
  protected readonly specialQuestion = this.fb.control('', [Validators.minLength(3), Validators.maxLength(80)]);
  protected readonly duration = new FormControl<number | null>(null, [Validators.required, Validators.min(0), Validators.max(9999.99)]);
  /** Lo ocurrido en cada apuesta especial (Sí / No). Es obligatorio indicarlo en todas. */
  protected readonly outcomes = signal<SpecialOutcomes>({});
  protected readonly missingOutcomes = computed(
    () => this.specials().filter((m) => this.outcomes()[m.id] === undefined).length,
  );
  protected readonly outcomesTouched = signal(false);
  protected readonly preview = signal<SettlementPreview | null>(null);
  protected readonly decisionForm = this.fb.group({
    decision: this.fb.control<PoolDecision>('REFUND'),
    playerId: [''],
    note: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(200)]],
  });
  private readonly decision = toSignal(this.decisionForm.controls.decision.valueChanges, { initialValue: 'REFUND' as PoolDecision });
  protected readonly isAward = computed(() => this.decision() === 'AWARD');

  constructor() {
    effect(() => {
      this.roundKey();
      untracked(() => {
        const r = this.round();
        this.cutPoints.setValue(r ? cutPointsOf(r).join(', ') : '');
        this.duration.reset(null);
        this.outcomes.set({});
        this.outcomesTouched.set(false);
        this.preview.set(null);
        this.decisionForm.reset({ decision: 'REFUND', playerId: '', note: '' });
      });
    });
  }

  protected pick(roundId: string): void {
    this.pickedId.set(roundId);
  }

  protected async createRound(): Promise<void> {
    const { rider, otherName } = this.createForm.getRawValue();
    const target = rider === OTHER_RIDER ? { name: otherName.trim() } : { playerId: rider };
    if (rider === OTHER_RIDER && !otherName.trim()) {
      return;
    }
    const round = await this.action.run(() => this.api.createRound(target), 'Ronda creada');
    if (round) {
      this.pickedId.set(round.id);
      this.createForm.reset({ rider: '', otherName: '' });
    }
  }

  protected async saveCutPoints(round: Round): Promise<void> {
    const points = parseCutPoints(this.cutPoints.value);
    if (!points) {
      this.toasts.show('error', 'Cortes no válidos', appError('INVALID_CUT_POINTS').message);
      return;
    }
    await this.action.run(() => this.api.setTimeOptions(round.id, points), 'Categorías actualizadas');
  }

  protected async addSpecial(round: Round): Promise<void> {
    const question = this.specialQuestion.value.trim();
    if (question.length < 3) {
      return;
    }
    const updated = await this.action.run(() => this.api.addSpecialMarket(round.id, question), 'Apuesta especial añadida');
    if (updated) {
      this.specialQuestion.reset('');
    }
  }

  protected removeSpecial(marketId: string): void {
    void this.action.run(() => this.api.removeSpecialMarket(marketId), 'Apuesta especial eliminada');
  }

  protected openBetting(round: Round): void {
    void this.action.run(() => this.api.openBetting(round.id), 'Apuestas abiertas', `Ronda #${round.number}`);
  }

  protected closeBetting(round: Round): void {
    if (confirm(`¿Cerrar las apuestas de la ronda #${round.number}? Nadie podrá apostar después.`)) {
      void this.action.run(() => this.api.closeBetting(round.id), 'Apuestas cerradas');
    }
  }

  protected setOutcome(marketId: string, happened: boolean): void {
    this.outcomes.set({ ...this.outcomes(), [marketId]: happened });
    this.preview.set(null);
  }

  protected async previewSettlement(round: Round): Promise<void> {
    const seconds = this.duration.value;
    this.outcomesTouched.set(true);
    if (seconds === null || this.duration.invalid) {
      this.duration.markAsTouched();
      return;
    }
    if (this.missingOutcomes() > 0) {
      return;
    }
    const preview = await this.action.run(() => this.api.previewSettlement(round.id, seconds, this.outcomes()));
    this.preview.set(preview);
  }

  protected async settle(round: Round, preview: SettlementPreview): Promise<void> {
    const summary = preview.markets.map(describePlan).join('\n\n');
    if (!confirm(`Liquidar la ronda #${round.number} con ${preview.durationSeconds} s.\n\n${summary}\n\nEsta acción es definitiva.`)) {
      return;
    }
    const settled = await this.action.run(
      () => this.api.settleRound(round.id, preview.durationSeconds, this.outcomes()),
      'Ronda liquidada',
      `Pozo: ${formatBs(preview.totalPool)}`,
    );
    if (settled) {
      this.preview.set(null);
      this.pickedId.set(null);
    }
  }

  protected async cancelRound(round: Round): Promise<void> {
    const reason = prompt(`Motivo para cancelar la ronda #${round.number} (se reembolsarán todas las apuestas):`, 'Falla técnica');
    if (reason === null) {
      return;
    }
    const result = await this.action.run(() => this.api.cancelRound(round.id, reason));
    if (result) {
      this.toasts.show(
        'success',
        `Ronda #${round.number} cancelada`,
        result.refundedBets > 0
          ? `${result.refundedBets} apuestas reembolsadas · ${formatBs(result.refundedAmount)}`
          : 'No había apuestas que reembolsar.',
      );
      this.pickedId.set(null);
    }
  }

  protected async resolvePool(): Promise<void> {
    const market = this.pendingMarket();
    const { decision, playerId, note } = this.decisionForm.getRawValue();
    if (!market?.result) {
      return;
    }
    if (this.decisionForm.invalid || (decision === 'AWARD' && !playerId)) {
      this.decisionForm.markAllAsTouched();
      return;
    }
    const text = decision === 'REFUND'
      ? `«${market.question}»: se devolverá cada apuesta a quien la hizo.`
      : `«${market.question}»: se entregará el pozo completo (${formatBs(market.result.totalPool)}) al participante elegido.`;
    if (confirm(`${text}\n\n¿Confirmas la decisión?`)) {
      await this.action.run(
        () => this.api.resolveUnclaimedPool(market.id, decision, decision === 'AWARD' ? playerId : null, note),
        'Decisión registrada',
      );
    }
  }
}

/** Resumen de texto de un tipo de apuesta para el cuadro de confirmación. */
function describePlan(plan: SettlementMarketPlan): string {
  const head = `${plan.question} → ${plan.winningOption.label} (pozo ${formatBs(plan.totalPool)})`;
  if (plan.resolution === 'NO_BETS') {
    return `${head}\n  Sin apuestas.`;
  }
  if (plan.winners.length === 0) {
    return `${head}\n  Nadie acertó: el pozo quedará pendiente de tu decisión.`;
  }
  return [head, ...plan.winners.map((w) => `  ${w.playerName}: ${formatBs(w.prize)}`)].join('\n');
}
