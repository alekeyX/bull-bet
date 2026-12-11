import { TestBed } from '@angular/core/testing';
import type { BetSignal, PublicState, Round } from '../models/game.models';
import { makeRound, makeSpecialMarket, makeState, makeTimeMarket } from '../testing/fixtures';
import { GameStateService } from './game-state.service';
import { SupabaseService } from './supabase.service';

class FakeSupabase {
  calls = 0;
  snapshot: PublicState = makeState([]);
  private release: (() => void) | null = null;

  rpc<T>(fn: string): Promise<T> {
    if (fn === 'get_public_state') {
      this.calls++;
      return new Promise<T>((resolve) => {
        this.release = () => resolve(this.snapshot as T);
      });
    }
    return Promise.resolve([] as T);
  }

  finishPending(): void {
    this.release?.();
    this.release = null;
  }
}

describe('GameStateService', () => {
  let service: GameStateService;
  let supabase: FakeSupabase;

  beforeEach(() => {
    supabase = new FakeSupabase();
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    service = TestBed.inject(GameStateService);
  });

  async function load(state: PublicState): Promise<void> {
    supabase.snapshot = state;
    const done = service.refresh();
    supabase.finishPending();
    await done;
  }

  it('agrupa recargas concurrentes: una en curso y como máximo una encolada', async () => {
    supabase.snapshot = makeState([]);
    const first = service.refresh();
    void service.refresh();
    void service.refresh();
    expect(supabase.calls).toBe(1);
    supabase.finishPending();
    await first;
    expect(supabase.calls).toBe(2);
    supabase.finishPending();
  });

  const signalFor = (round: Round, marketId: string, overrides: Partial<BetSignal> = {}): BetSignal => ({
    roundId: round.id,
    marketId,
    totalPool: 1500,
    betsCount: 3,
    marketPool: 1500,
    marketBetsCount: 3,
    options: [],
    playerId: 'p',
    ...overrides,
  });

  it('una señal de apuesta actualiza el pozo de la ronda, el del tipo de apuesta y las cuotas', async () => {
    const open = makeRound(2, 'OPEN', {
      pool: 1000, betsCount: 2,
      markets: [makeTimeMarket('r2'), makeSpecialMarket('r2', 'hat', '¿Pierde el sombrero?', 0, 0)],
    });
    const finished = makeRound(1, 'FINISHED', { pool: 5000, betsCount: 5 });
    await load(makeState([finished, open]));

    const untouched = service.rounds()[0];
    const timeBefore = service.openRound()?.markets[0];
    const hat = open.markets[1];

    service.applyBetSignal(signalFor(open, hat.id, {
      totalPool: 1500, betsCount: 3, marketPool: 500, marketBetsCount: 1,
      options: [{ id: hat.options[0].id, staked: 500, betsCount: 1 }, { id: hat.options[1].id, staked: 0, betsCount: 0 }],
    }));

    const round = service.openRound();
    expect([round?.pool, round?.betsCount]).toEqual([1500, 3]);
    expect([round?.markets[1].pool, round?.markets[1].betsCount]).toEqual([500, 1]);
    expect(round?.markets[1].options.map((o) => o.staked)).toEqual([500, 0]);
    // Lo que no cambió conserva su identidad: Angular no lo vuelve a pintar.
    expect(round?.markets[0]).toBe(timeBefore);
    expect(service.rounds()[0]).toBe(untouched);
    expect(service.rounds()[0].pool).toBe(5000);
  });

  it('ignora señales atrasadas o de rondas que ya no están abiertas', async () => {
    const open = makeRound(2, 'OPEN', { pool: 3000, betsCount: 4 });
    const closed = makeRound(1, 'CLOSED', { pool: 900, betsCount: 1 });
    await load(makeState([closed, open]));

    service.applyBetSignal(signalFor(open, 'r2-time', { totalPool: 2000, betsCount: 3 }));
    service.applyBetSignal(signalFor(closed, 'r1-time', { totalPool: 5000, betsCount: 9 }));

    expect(service.openRound()?.pool).toBe(3000);
    expect(service.rounds().find((r) => r.id === closed.id)?.pool).toBe(900);
  });

  it('expone la ronda actual y las rondas con pozos pendientes de decisión', async () => {
    const pendingDecision = makeRound(1, 'FINISHED', {
      markets: [makeTimeMarket('r1', {
        result: {
          totalPool: 1800, winningStake: 0, betsCount: 2, winnersCount: 0, resolution: 'PENDING_DECISION',
          resolutionNote: null, awardedPlayerId: null, awardedPlayerName: null,
          settledAt: '2026-12-11T22:10:00Z', resolvedAt: null, winners: [],
        },
      })],
    });
    await load(makeState([pendingDecision, makeRound(2, 'PENDING')]));
    expect(service.currentRound()?.number).toBe(2);
    expect(service.pendingDecisionRounds().map((r) => r.number)).toEqual([1]);
  });
});
