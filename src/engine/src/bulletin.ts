import { ledoitWolfDiagonal, type Mat, type Vec } from "./linalg";
import type { MarketPath } from "./market";

export interface Estimates {
  day: number;
  /** Annualised expected returns, one per instrument. */
  mu: Vec;
  /** Annualised covariance, Ledoit–Wolf shrunk. */
  cov: Mat;
  shrinkage: number;
}

/**
 * The market bulletin: one shared, read-only view of risk and return that
 * every account agent reads. Built only from closes up to today (no
 * look-ahead). Expected returns lean 75% on an equal-Sharpe prior
 * (μ = r_f + 0.3σ) so mean–variance does not chase noise.
 */
export class Bulletin {
  private cache: Estimates | null = null;

  constructor(
    private readonly market: MarketPath,
    private readonly riskFree: number,
    private readonly window = 126,
  ) {}

  at(day: number): Estimates {
    if (this.cache?.day === day) return this.cache;
    const end = this.market.historyDays + day;
    const X = this.market.logReturns.slice(Math.max(1, end - this.window + 1), end + 1);
    const { cov: daily, shrinkage } = ledoitWolfDiagonal(X);
    const cov = daily.map((r) => r.map((x) => x * 252));
    const mu = cov.map((row, i) => {
      let m = 0;
      for (const r of X) m += r[i]!;
      const sigma = Math.sqrt(row[i]!);
      const trailing = (m / X.length) * 252 + 0.5 * sigma * sigma;
      const prior = this.riskFree + 0.3 * sigma;
      return Math.max(-0.5, Math.min(1, 0.75 * prior + 0.25 * trailing));
    });
    this.cache = { day, mu, cov, shrinkage };
    return this.cache;
  }
}
