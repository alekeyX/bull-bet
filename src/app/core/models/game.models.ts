/**
 * Modelos del dominio de Bull Bets.
 * Todos los importes están en CENTAVOS de boliviano (Bs 1 = 100).
 * Los DTO coinciden con el JSON que devuelven las RPC de Supabase.
 *
 * Cada ronda tiene varios MERCADOS (tipos de apuesta), cada uno con su pozo:
 *   TIME     «¿Cuánto aguantará?» con categorías de tiempo.
 *   SPECIAL  preguntas de Sí/No («¿Pierde el sombrero?»).
 * El pozo de cada mercado se reparte entre las apuestas acertadas en
 * proporción a lo apostado (apuesta mutua).
 */

export type Cents = number;

export type EventStatus = 'ACTIVE' | 'FINISHED';
export type RoundStatus = 'PENDING' | 'OPEN' | 'CLOSED' | 'FINISHED' | 'CANCELLED';
export type MarketKind = 'TIME' | 'SPECIAL';
export type OptionKind = 'TIME_RANGE' | 'YES' | 'NO';
export type BetStatus = 'PLACED' | 'CORRECT' | 'WRONG' | 'REFUNDED';
export type Resolution = 'PAID' | 'NO_BETS' | 'PENDING_DECISION' | 'REFUNDED' | 'AWARDED';
export type TransactionType = 'INITIAL_CREDIT' | 'ADJUSTMENT' | 'BET' | 'PRIZE' | 'REFUND' | 'POOL_AWARD';
export type PoolDecision = 'REFUND' | 'AWARD';

export interface EventInfo {
  readonly id: string;
  readonly name: string;
  readonly status: EventStatus;
  readonly mode: 'DEMO';
  readonly currency: 'BOB';
  readonly minimumBet: Cents;
  readonly initialBalance: Cents;
  /** Si está abierto, cada persona puede registrarse sola con su nombre. */
  readonly registrationOpen: boolean;
  readonly createdAt: string;
}

export interface BettingOption {
  readonly id: string;
  readonly roundId: string;
  readonly marketId: string;
  readonly kind: OptionKind;
  readonly label: string;
  /** Límite inferior incluido. */
  readonly minimumSeconds: number | null;
  /** Límite superior excluido; null = sin límite. */
  readonly maximumSeconds: number | null;
  readonly position: number;
  readonly isWinner: boolean | null;
  /** Total apostado a esta opción: base de la cuota en vivo. */
  readonly staked: Cents;
  readonly betsCount: number;
}

/** Ganador de un mercado: una entrada por persona (suma de sus apuestas acertadas). */
export interface MarketWinner {
  readonly playerId: string;
  readonly playerName: string;
  readonly staked: Cents;
  readonly prize: Cents;
}

export interface MarketResult {
  readonly totalPool: Cents;
  /** Total apostado a la opción ganadora. */
  readonly winningStake: Cents;
  readonly betsCount: number;
  readonly winnersCount: number;
  readonly resolution: Resolution;
  readonly resolutionNote: string | null;
  readonly awardedPlayerId: string | null;
  readonly awardedPlayerName: string | null;
  readonly settledAt: string;
  readonly resolvedAt: string | null;
  /** Ordenados por premio, de mayor a menor. */
  readonly winners: readonly MarketWinner[];
}

export interface Market {
  readonly id: string;
  readonly roundId: string;
  readonly kind: MarketKind;
  readonly question: string;
  readonly position: number;
  readonly pool: Cents;
  readonly betsCount: number;
  readonly options: readonly BettingOption[];
  readonly result: MarketResult | null;
}

export interface Round {
  readonly id: string;
  readonly number: number;
  readonly riderPlayerId: string | null;
  readonly riderName: string;
  readonly status: RoundStatus;
  readonly durationSeconds: number | null;
  readonly cancelReason: string | null;
  readonly createdAt: string;
  readonly bettingOpenedAt: string | null;
  readonly bettingClosedAt: string | null;
  readonly finishedAt: string | null;
  readonly cancelledAt: string | null;
  /** Suma de los pozos de todos sus tipos de apuesta. */
  readonly pool: Cents;
  readonly betsCount: number;
  readonly markets: readonly Market[];
}

export interface LeaderboardEntry {
  readonly position: number;
  readonly playerId: string;
  readonly name: string;
  readonly balance: Cents;
  readonly totalBet: Cents;
  readonly correctBets: number;
  readonly totalPrizes: Cents;
}

export interface PublicState {
  readonly event: EventInfo | null;
  readonly rounds: readonly Round[];
  readonly leaderboard: readonly LeaderboardEntry[];
  readonly serverTime: string;
}

export interface MyBet {
  readonly id: string;
  readonly roundId: string;
  readonly roundNumber: number;
  readonly marketId: string;
  readonly marketKind: MarketKind;
  readonly marketQuestion: string;
  readonly optionId: string;
  readonly optionLabel: string;
  readonly amount: Cents;
  readonly status: BetStatus;
  readonly createdAt: string;
  readonly sequenceNumber: number;
  /** Lo cobrado por esta apuesta si acertó. */
  readonly prize: Cents | null;
}

export interface MyState {
  readonly player: { readonly id: string; readonly name: string };
  readonly balance: Cents;
  readonly totalBet: Cents;
  readonly bets: readonly MyBet[];
}

export interface PlaceBetRequest {
  readonly roundId: string;
  readonly optionId: string;
  readonly amount: Cents;
  readonly idempotencyKey: string;
}

export interface PlaceBetResult {
  readonly bet: MyBet;
  readonly balance: Cents;
  readonly roundPool: Cents;
  readonly roundBetsCount: number;
  /** Totales actualizados del mercado (los mismos que recibe todo el mundo por tiempo real). */
  readonly signal: BetSignal;
  /** true si la respuesta corresponde a un reintento de una apuesta ya registrada. */
  readonly duplicate: boolean;
}

// --- Administración ---------------------------------------------------------

export interface AdminLoginResult {
  readonly ok: boolean;
  readonly token?: string;
  readonly expiresAt?: string;
  readonly error?: string;
}

export interface AdminPlayer {
  readonly id: string;
  readonly name: string;
  readonly isActive: boolean;
  readonly balance: Cents;
  readonly createdAt: string;
}

export interface PlayerAccess {
  readonly player: { readonly id: string; readonly name: string; readonly isActive: boolean };
  readonly token: string;
}

export interface LedgerEntry {
  readonly id: string;
  readonly sequenceNumber: number;
  readonly playerId: string;
  readonly playerName: string;
  readonly roundNumber: number | null;
  readonly type: TransactionType;
  readonly amount: Cents;
  readonly description: string;
  readonly createdAt: string;
}

export interface LedgerCheck {
  readonly issued: Cents;
  readonly balances: Cents;
  readonly heldInPools: Cents;
  readonly expectedHeld: Cents;
  readonly consistent: boolean;
}

export interface AdminOverview {
  readonly players: readonly AdminPlayer[];
  readonly transactions: readonly LedgerEntry[];
  readonly ledger: LedgerCheck;
}

export interface SettlementMarketPlan {
  readonly marketId: string;
  readonly kind: MarketKind;
  readonly question: string;
  readonly winningOption: { readonly id: string; readonly label: string };
  readonly totalPool: Cents;
  readonly betsCount: number;
  readonly winningStake: Cents;
  readonly resolution: Resolution;
  readonly winners: readonly MarketWinner[];
}

export interface SettlementPreview {
  readonly roundId: string;
  readonly roundNumber: number;
  readonly riderName: string;
  readonly durationSeconds: number;
  readonly winningOptionIds: readonly string[];
  readonly totalPool: Cents;
  readonly betsCount: number;
  readonly markets: readonly SettlementMarketPlan[];
}

/** Lo ocurrido en cada apuesta especial: id del mercado → ¿se cumplió? */
export type SpecialOutcomes = Readonly<Record<string, boolean>>;

export interface CancelRoundResult {
  readonly round: Round;
  readonly refundedBets: number;
  readonly refundedAmount: Cents;
}

export interface EventSettings {
  readonly name: string;
  readonly minimumBet: Cents;
  readonly initialBalance: Cents;
}

// --- Tiempo real ------------------------------------------------------------

export interface OptionStake {
  readonly id: string;
  readonly staked: Cents;
  readonly betsCount: number;
}

export interface BetSignal {
  readonly roundId: string;
  readonly marketId: string;
  /** Pozo y apuestas de toda la ronda. */
  readonly totalPool: Cents;
  readonly betsCount: number;
  /** Pozo y apuestas del tipo de apuesta afectado. */
  readonly marketPool: Cents;
  readonly marketBetsCount: number;
  readonly options: readonly OptionStake[];
  readonly playerId: string;
}

export type StateReason =
  | 'event_updated'
  | 'event_finished'
  | 'players_changed'
  | 'round_created'
  | 'market_changed'
  | 'round_opened'
  | 'round_closed'
  | 'round_settled'
  | 'round_cancelled'
  | 'pool_resolved';

export interface StateSignal {
  readonly reason: StateReason;
  readonly roundId?: string;
  readonly roundNumber?: number;
  readonly riderName?: string;
  readonly resolution?: Resolution;
  readonly marketId?: string;
}
