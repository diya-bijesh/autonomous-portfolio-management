import type { Cents } from "./money";

export const ASSET_CLASSES = ["EQUITY", "FIXED_INCOME", "REAL_ASSETS", "ALTERNATIVES"] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];
/** Exposure buckets used by limits and the UI: the four asset classes plus cash. */
export type Bucket = AssetClass | "CASH";
export const BUCKETS: readonly Bucket[] = [...ASSET_CLASSES, "CASH"];

export const FACTORS = ["MKT", "RATE", "CREDIT", "INFL", "CRYPTO"] as const;
export type Factor = (typeof FACTORS)[number];

export interface Instrument {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  /** 1 (lowest) … 5 (highest) product risk rating. */
  riskRating: 1 | 2 | 3 | 4 | 5;
  /** Complex product (leverage, derivatives, crypto): needs EXPERT knowledge. */
  complex: boolean;
  /** Tags used by client ESG exclusions, e.g. "fossil", "crypto". */
  tags: string[];
  loadings: Record<Factor, number>;
  idioVol: number;
  startPriceCents: Cents;
}

export type Regime = "CALM" | "NORMAL" | "STRESS" | "CRISIS" | "STAGFLATION";

export type ScenarioName = "baseline" | "crisis" | "stagflation" | "flash-crash" | "adversarial" | "stress";
export const SCENARIOS: readonly ScenarioName[] = ["baseline", "crisis", "stagflation", "flash-crash", "adversarial", "stress"];

export type Objective = "PRESERVATION" | "INCOME" | "BALANCED" | "GROWTH" | "AGGRESSIVE";
export type Knowledge = "BASIC" | "INFORMED" | "EXPERT";
export type LiquidityNeed = "LOW" | "MEDIUM" | "HIGH";

export interface ClientProfile {
  id: string;
  name: string;
  age: number;
  /** Stated willingness to take risk, 1 … 5. */
  riskTolerance: 1 | 2 | 3 | 4 | 5;
  objective: Objective;
  horizonYears: number;
  knowledge: Knowledge;
  liquidityNeed: LiquidityNeed;
  /** Instrument tags this client refuses to hold. */
  exclusions: string[];
  initialCapitalCents: Cents;
  /** Scheduled monthly cash flow: + contribution, − withdrawal. */
  monthlyFlowCents: Cents;
}

export type ClientEvent =
  | { day: number; type: "RISK_CHANGE"; riskTolerance: 1 | 2 | 3 | 4 | 5; reason: string }
  | { day: number; type: "ADD_EXCLUSION"; tag: string }
  | { day: number; type: "LUMP_WITHDRAWAL"; fraction: number }
  | { day: number; type: "LUMP_CONTRIBUTION"; amountCents: Cents };

export interface Bounds {
  min: number;
  max: number;
}

/** Investment policy derived from a client profile. Version bumps on every change. */
export interface Mandate {
  clientId: string;
  version: number;
  effectiveDay: number;
  riskScore: 1 | 2 | 3 | 4 | 5;
  maxVolatility: number;
  drawdownTrigger: number;
  maxInstrumentRisk: number;
  allowComplex: boolean;
  exclusions: string[];
  eligible: string[];
  classBounds: Record<AssetClass, Bounds>;
  cash: Bounds;
  maxPositionWeight: number;
  /** Notes on any limit the builder had to relax to keep the mandate feasible. */
  relaxations: string[];
}

export type Side = "BUY" | "SELL";

export interface OrderLine {
  symbol: string;
  side: Side;
  qty: number;
}

export interface Fill {
  requestId: string;
  clientId: string;
  day: number;
  symbol: string;
  side: Side;
  qty: number;
  priceCents: Cents;
  notionalCents: Cents;
  feeCents: Cents;
}

export type RuleId =
  | "IDENTITY"
  | "DUPLICATE_REQUEST"
  | "MALFORMED"
  | "NO_SHORT"
  | "NO_OVERDRAFT"
  | "SUITABILITY"
  | "POSITION_LIMIT"
  | "CLASS_LIMIT"
  | "CASH_LIMIT";

export interface Violation {
  rule: RuleId;
  detail: string;
  symbol?: string;
  bucket?: Bucket;
}

export type LedgerKind = "DEPOSIT" | "WITHDRAWAL" | "INTEREST" | "BUY" | "SELL" | "FEE";

export interface LedgerEntry {
  day: number;
  clientId: string;
  kind: LedgerKind;
  /** Signed change in cash. */
  cashCents: Cents;
  symbol?: string;
  /** Signed change in shares. */
  qty?: number;
}

export interface SimulationConfig {
  seed: string;
  scenario: ScenarioName;
  clients: number;
  days: number;
  /** Annual risk-free rate earned on cash. */
  riskFreeRate: number;
  commissionBps: number;
  slippageBps: number;
  /** Optional client profiles supplied from outside; overrides generation. */
  clientProfiles?: ClientProfile[];
}

export const DEFAULT_CONFIG: SimulationConfig = {
  seed: "42",
  scenario: "baseline",
  clients: 50,
  days: 504,
  riskFreeRate: 0.03,
  commissionBps: 5,
  slippageBps: 5,
};
