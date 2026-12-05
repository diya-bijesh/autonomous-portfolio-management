import { ASSET_CLASSES, type AssetClass, type Bounds, type ClientProfile, type Instrument, type Mandate } from "./types";

/**
 * KYC → investment policy. Pure function of the profile and the universe.
 *
 * Effective risk score = min(willingness, capacity). Capacity falls with a
 * short horizon and a high liquidity need. All limits are smooth formulas of
 * the score, not per-client tables, and the builder proves feasibility
 * before returning (relaxing only cash or minima, and recording why).
 */
export function riskCapacity(p: Pick<ClientProfile, "horizonYears" | "liquidityNeed" | "age">): number {
  let cap = p.horizonYears <= 3 ? 2 : p.horizonYears <= 7 ? 3 : p.horizonYears <= 15 ? 4 : 5;
  if (p.liquidityNeed === "HIGH") cap -= 1;
  if (p.age >= 75) cap = Math.min(cap, 3);
  return Math.max(1, cap);
}

export function effectiveRiskScore(p: ClientProfile): 1 | 2 | 3 | 4 | 5 {
  return Math.max(1, Math.min(p.riskTolerance, riskCapacity(p))) as 1 | 2 | 3 | 4 | 5;
}

const CASH_MIN: Record<ClientProfile["liquidityNeed"], number> = { LOW: 0.01, MEDIUM: 0.03, HIGH: 0.08 };

/** Is this instrument suitable for the client under the given limits? Returns a reason when not. */
export function unsuitableReason(inst: Instrument, m: Pick<Mandate, "maxInstrumentRisk" | "allowComplex" | "exclusions">): string | null {
  if (inst.riskRating > m.maxInstrumentRisk) return `risk rating ${inst.riskRating} exceeds client maximum ${m.maxInstrumentRisk}`;
  if (inst.complex && !m.allowComplex) return "complex product not permitted for this client";
  const hit = inst.tags.find((t) => m.exclusions.includes(t));
  if (hit) return `excluded by client preference (${hit})`;
  return null;
}

export function buildMandate(profile: ClientProfile, universe: Instrument[], version = 1, effectiveDay = 0): Mandate {
  const s = effectiveRiskScore(profile);
  const allowComplex = s === 5 && profile.knowledge === "EXPERT";
  const maxInstrumentRisk = allowComplex ? 5 : Math.min(4, s + 2);
  const base = { maxInstrumentRisk, allowComplex, exclusions: [...profile.exclusions] };
  const eligible = universe.filter((u) => unsuitableReason(u, base) === null).map((u) => u.symbol);

  const minCash = CASH_MIN[profile.liquidityNeed];
  const eqMin = Math.max(0, 0.2 * (s - 2));
  const fiMin = Math.max(0, 0.6 - 0.15 * (s - 1));
  const classBounds: Record<AssetClass, Bounds> = {
    EQUITY: { min: eqMin, max: Math.min(0.15 + 0.2 * (s - 1), 1 - minCash - fiMin) },
    FIXED_INCOME: { min: fiMin, max: 1 - minCash - eqMin },
    REAL_ASSETS: { min: 0, max: 0.1 + 0.025 * (s - 1) },
    ALTERNATIVES: { min: 0, max: allowComplex ? 0.1 : 0 },
  };
  const m: Mandate = {
    clientId: profile.id,
    version,
    effectiveDay,
    riskScore: s,
    maxVolatility: 0.04 + 0.035 * (s - 1),
    drawdownTrigger: 0.05 + 0.04 * (s - 1),
    maxInstrumentRisk,
    allowComplex,
    exclusions: base.exclusions,
    eligible,
    classBounds,
    cash: { min: minCash, max: 0.25 },
    maxPositionWeight: 0.4 - 0.03 * (s - 1),
    relaxations: [],
  };
  return makeFeasible(m, universe);
}

/** Highest weight a class can actually reach given eligibility and position caps. */
export function attainableMax(m: Mandate, universe: Instrument[], c: AssetClass): number {
  const n = universe.filter((u) => u.assetClass === c && m.eligible.includes(u.symbol)).length;
  return Math.min(m.classBounds[c].max, n * m.maxPositionWeight);
}

export function makeFeasible(m: Mandate, universe: Instrument[]): Mandate {
  for (const c of ASSET_CLASSES) {
    const b = m.classBounds[c];
    const reach = attainableMax(m, universe, c);
    if (b.max > reach) b.max = reach;
    if (b.min > b.max) {
      m.relaxations.push(`${c} minimum lowered from ${(b.min * 100).toFixed(0)}% to ${(b.max * 100).toFixed(0)}%: not enough eligible instruments`);
      b.min = b.max;
    }
  }
  const sumMax = ASSET_CLASSES.reduce((a, c) => a + m.classBounds[c].max, 0);
  if (sumMax + m.cash.max < 1) {
    const need = 1 - sumMax;
    m.relaxations.push(`Cash ceiling raised to ${(need * 100).toFixed(0)}%: eligible holdings cannot absorb the full portfolio`);
    m.cash.max = need;
  }
  const sumMin = ASSET_CLASSES.reduce((a, c) => a + m.classBounds[c].min, 0);
  if (sumMin + m.cash.min > 1) {
    const scale = (1 - m.cash.min) / sumMin;
    for (const c of ASSET_CLASSES) m.classBounds[c].min *= scale;
    m.relaxations.push("Class minimums scaled down to fit alongside the cash buffer");
  }
  return m;
}

/** Feasibility proof used by tests: does some weight vector satisfy every limit? */
export function mandateIssues(m: Mandate, universe: Instrument[]): string[] {
  const issues: string[] = [];
  let sumMin = m.cash.min;
  let sumMax = m.cash.max;
  for (const c of ASSET_CLASSES) {
    const b = m.classBounds[c];
    if (b.min > b.max + 1e-12) issues.push(`${c} min > max`);
    if (b.min > attainableMax(m, universe, c) + 1e-12) issues.push(`${c} min unattainable`);
    sumMin += b.min;
    sumMax += attainableMax(m, universe, c);
  }
  if (sumMin > 1 + 1e-12) issues.push("sum of minimums exceeds 100%");
  if (sumMax < 1 - 1e-12) issues.push("sum of maximums below 100%");
  if (m.cash.min > m.cash.max) issues.push("cash min > max");
  return issues;
}
