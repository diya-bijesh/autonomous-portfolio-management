import { Rng } from "./rng";
import { FACTORS, type Factor, type Instrument, type Regime, type ScenarioName } from "./types";

/**
 * Synthetic multi-asset market.
 *
 * Returns follow a factor model: each instrument loads on five macro factors
 * (equity market, rates, credit, inflation, crypto) plus idiosyncratic noise.
 * Factor drifts and volatilities depend on a hidden Markov regime, shocks are
 * Student-t (fat tails), and credit co-moves with equities more strongly in
 * stressed regimes. Every parameter is drawn from ranges using the seed, so
 * each seed is a fresh out-of-sample market.
 */

type Loadings = Record<Factor, number>;
const L = (p: Partial<Loadings>): Loadings => ({ MKT: 0, RATE: 0, CREDIT: 0, INFL: 0, CRYPTO: 0, ...p });

interface Archetype {
  symbol: string;
  name: string;
  assetClass: Instrument["assetClass"];
  riskRating: Instrument["riskRating"];
  complex: boolean;
  tags: string[];
  loadings: Loadings;
  idioVol: [number, number];
}

/** Investable universe archetypes. Exact loadings and vols are jittered per seed. */
export const ARCHETYPES: readonly Archetype[] = [
  { symbol: "LCAP", name: "Large-cap equity", assetClass: "EQUITY", riskRating: 3, complex: false, tags: [], loadings: L({ MKT: 1 }), idioVol: [0.02, 0.04] },
  { symbol: "SCAP", name: "Small-cap equity", assetClass: "EQUITY", riskRating: 4, complex: false, tags: [], loadings: L({ MKT: 1.2, CREDIT: 0.3 }), idioVol: [0.08, 0.12] },
  { symbol: "DEVX", name: "Developed ex-home equity", assetClass: "EQUITY", riskRating: 3, complex: false, tags: [], loadings: L({ MKT: 0.9, INFL: 0.1 }), idioVol: [0.06, 0.09] },
  { symbol: "EMEQ", name: "Emerging-market equity", assetClass: "EQUITY", riskRating: 4, complex: false, tags: [], loadings: L({ MKT: 1.1, INFL: 0.3 }), idioVol: [0.10, 0.15] },
  { symbol: "ENGY", name: "Energy sector equity", assetClass: "EQUITY", riskRating: 4, complex: false, tags: ["fossil"], loadings: L({ MKT: 0.8, INFL: 0.8 }), idioVol: [0.12, 0.18] },
  { symbol: "GOVT", name: "Government bonds 7–10y", assetClass: "FIXED_INCOME", riskRating: 1, complex: false, tags: [], loadings: L({ RATE: 1, MKT: -0.08 }), idioVol: [0.005, 0.01] },
  { symbol: "CORP", name: "Investment-grade credit", assetClass: "FIXED_INCOME", riskRating: 2, complex: false, tags: [], loadings: L({ RATE: 0.7, CREDIT: 0.35 }), idioVol: [0.01, 0.02] },
  { symbol: "HYLD", name: "High-yield credit", assetClass: "FIXED_INCOME", riskRating: 3, complex: false, tags: [], loadings: L({ RATE: 0.25, CREDIT: 0.9, MKT: 0.25 }), idioVol: [0.02, 0.04] },
  { symbol: "REIT", name: "Listed real estate", assetClass: "REAL_ASSETS", riskRating: 3, complex: false, tags: [], loadings: L({ MKT: 0.8, RATE: 0.4 }), idioVol: [0.08, 0.12] },
  { symbol: "GOLD", name: "Gold", assetClass: "REAL_ASSETS", riskRating: 3, complex: false, tags: [], loadings: L({ INFL: 0.7, MKT: -0.05 }), idioVol: [0.08, 0.12] },
  { symbol: "LEV3", name: "3× leveraged equity", assetClass: "ALTERNATIVES", riskRating: 5, complex: true, tags: ["leveraged"], loadings: L({ MKT: 3 }), idioVol: [0.03, 0.05] },
  { symbol: "DGTL", name: "Digital-asset basket", assetClass: "ALTERNATIVES", riskRating: 5, complex: true, tags: ["crypto"], loadings: L({ CRYPTO: 1, MKT: 0.4 }), idioVol: [0.10, 0.20] },
];

const FACTOR_VOL: Loadings = { MKT: 0.16, RATE: 0.06, CREDIT: 0.05, INFL: 0.14, CRYPTO: 0.65 };

interface RegimeSpec {
  drift: Loadings;
  volMult: number;
  /** Correlation of the credit factor with the equity factor. */
  creditCorr: number;
}

export const REGIMES: Record<Regime, RegimeSpec> = {
  CALM: { drift: L({ MKT: 0.14, RATE: 0.01, CREDIT: 0.02, INFL: 0.02, CRYPTO: 0.4 }), volMult: 0.75, creditCorr: 0.3 },
  NORMAL: { drift: L({ MKT: 0.08, RATE: 0.0, CREDIT: 0.01, INFL: 0.02, CRYPTO: 0.15 }), volMult: 1, creditCorr: 0.35 },
  STRESS: { drift: L({ MKT: -0.15, RATE: 0.04, CREDIT: -0.05, INFL: 0, CRYPTO: -0.5 }), volMult: 1.6, creditCorr: 0.6 },
  CRISIS: { drift: L({ MKT: -0.6, RATE: 0.1, CREDIT: -0.25, INFL: -0.1, CRYPTO: -1.4 }), volMult: 2.6, creditCorr: 0.8 },
  STAGFLATION: { drift: L({ MKT: -0.2, RATE: -0.14, CREDIT: -0.06, INFL: 0.3, CRYPTO: -0.4 }), volMult: 1.4, creditCorr: 0.5 },
};

/** Daily transition probabilities of the background (unforced) regime chain. */
const TRANSITIONS: Record<"CALM" | "NORMAL" | "STRESS", [Regime, number][]> = {
  CALM: [["NORMAL", 0.012]],
  NORMAL: [["CALM", 0.008], ["STRESS", 0.006]],
  STRESS: [["NORMAL", 0.03], ["CRISIS", 0.004]],
};

export interface ScenarioPlan {
  name: ScenarioName;
  /** Forced regime windows [start, end) in simulation-day coordinates. */
  windows: { start: number; end: number; regime: Regime }[];
  /** One-day factor shocks (log-return), e.g. a flash crash. */
  shocks: { day: number; factor: Factor; logReturn: number }[];
  adversary: boolean;
}

/** Turns a scenario name into concrete, seed-dependent shock timing. */
export function planScenario(name: ScenarioName, days: number, rng: Rng): ScenarioPlan {
  const plan: ScenarioPlan = { name, windows: [], shocks: [], adversary: false };
  const crisis = () => {
    const len = rng.int(Math.min(40, days >> 3), Math.min(80, days >> 2));
    const start = rng.int(Math.floor(days * 0.15), Math.max(Math.floor(days * 0.15), days - len - Math.floor(days * 0.15)));
    plan.windows.push({ start, end: start + len, regime: "CRISIS" });
  };
  const stagflation = () => {
    const len = rng.int(Math.min(80, days >> 2), Math.min(160, days >> 1));
    const start = rng.int(Math.floor(days * 0.2), Math.max(Math.floor(days * 0.2), days - len - 5));
    plan.windows.push({ start, end: start + len, regime: "STAGFLATION" });
  };
  const flash = () => {
    const day = rng.int(Math.floor(days * 0.1), Math.max(Math.floor(days * 0.1), days - 10));
    plan.shocks.push({ day, factor: "MKT", logReturn: -rng.range(0.08, 0.13) });
    plan.shocks.push({ day: day + 1, factor: "MKT", logReturn: rng.range(0.02, 0.05) });
    plan.shocks.push({ day, factor: "CRYPTO", logReturn: -rng.range(0.15, 0.3) });
  };
  switch (name) {
    case "baseline":
      break;
    case "crisis":
      crisis();
      break;
    case "stagflation":
      stagflation();
      break;
    case "flash-crash":
      flash();
      break;
    case "adversarial":
      plan.adversary = true;
      flash();
      break;
    case "stress":
      plan.adversary = true;
      crisis();
      flash();
      break;
  }
  return plan;
}

export interface MarketPath {
  universe: Instrument[];
  /** Days of pre-simulation history available to estimators. */
  historyDays: number;
  days: number;
  /** closes[historyDays + d][i] = close of instrument i on simulation day d (cents). */
  closes: number[][];
  /** Daily log returns, same indexing as closes (row 0 is all zeros). */
  logReturns: number[][];
  /** Regime per simulation day. */
  regimes: Regime[];
  plan: ScenarioPlan;
}

export function buildUniverse(rng: Rng): Instrument[] {
  return ARCHETYPES.map((a) => {
    const loadings = { ...a.loadings };
    for (const f of FACTORS) loadings[f] = loadings[f] * rng.range(0.85, 1.15);
    return {
      symbol: a.symbol,
      name: a.name,
      assetClass: a.assetClass,
      riskRating: a.riskRating,
      complex: a.complex,
      tags: [...a.tags],
      loadings,
      idioVol: rng.range(a.idioVol[0], a.idioVol[1]),
      startPriceCents: Math.round(rng.range(25, 250) * 100),
    };
  });
}

function forcedRegime(plan: ScenarioPlan, day: number): Regime | null {
  for (const w of plan.windows) if (day >= w.start && day < w.end) return w.regime;
  return null;
}

export function generateMarket(rng: Rng, days: number, plan: ScenarioPlan, historyDays = 252): MarketPath {
  const universe = buildUniverse(rng.fork("universe"));
  const shocks = rng.fork("shocks");
  const regimeRng = rng.fork("regime");
  const n = universe.length;
  const dt = 1 / 252;
  const total = historyDays + days;

  const prices = universe.map((u) => u.startPriceCents);
  const closes: number[][] = [prices.map((p) => Math.round(p))];
  const logReturns: number[][] = [new Array(n).fill(0)];
  const regimes: Regime[] = [];
  let background: Regime = "NORMAL";

  for (let t = 1; t < total; t++) {
    const day = t - historyDays;
    // Background chain evolves every day; scenario windows override it.
    const trans: [Regime, number][] = TRANSITIONS[background as keyof typeof TRANSITIONS] ?? TRANSITIONS.NORMAL;
    const u = regimeRng.next();
    let acc = 0;
    for (const [to, p] of trans) {
      acc += p;
      if (u < acc) {
        background = to;
        break;
      }
    }
    if (background === "CRISIS") background = "STRESS"; // background never self-generates long crises
    const regime: Regime = (day >= 0 ? forcedRegime(plan, day) : null) ?? background;
    if (day >= 0) regimes.push(regime);
    const spec = REGIMES[regime];

    const z: Record<Factor, number> = { MKT: 0, RATE: 0, CREDIT: 0, INFL: 0, CRYPTO: 0 };
    for (const f of FACTORS) z[f] = shocks.studentT(5);
    z.CREDIT = spec.creditCorr * z.MKT + Math.sqrt(1 - spec.creditCorr ** 2) * z.CREDIT;

    const f: Record<Factor, number> = { MKT: 0, RATE: 0, CREDIT: 0, INFL: 0, CRYPTO: 0 };
    for (const k of FACTORS) {
      const vol = FACTOR_VOL[k] * spec.volMult;
      f[k] = (spec.drift[k] - 0.5 * vol * vol) * dt + vol * Math.sqrt(dt) * z[k];
    }
    if (day >= 0) for (const s of plan.shocks) if (s.day === day) f[s.factor] += s.logReturn;

    const row: number[] = new Array(n);
    const close: number[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const inst = universe[i]!;
      let r = inst.idioVol * spec.volMult * Math.sqrt(dt) * shocks.normal() - 0.5 * inst.idioVol ** 2 * dt;
      for (const k of FACTORS) r += inst.loadings[k] * f[k];
      // A leveraged product cannot lose more than ~95% in a day.
      r = Math.max(r, Math.log(0.05));
      prices[i] = Math.max(1, prices[i]! * Math.exp(r));
      close[i] = Math.max(1, Math.round(prices[i]!));
      row[i] = Math.log(close[i]! / closes[t - 1]![i]!);
    }
    closes.push(close);
    logReturns.push(row);
  }
  return { universe, historyDays, days, closes, logReturns, regimes, plan };
}

export function closeOf(m: MarketPath, day: number): number[] {
  return m.closes[m.historyDays + day]!;
}
