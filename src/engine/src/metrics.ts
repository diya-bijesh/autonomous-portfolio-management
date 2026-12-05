export interface Metrics {
  totalReturn: number;
  annualReturn: number;
  annualVolatility: number;
  sharpe: number;
  sortino: number;
  maxDrawdown: number;
  benchmarkAnnualReturn: number;
  excessAnnualReturn: number;
  trades: number;
  /** One-way traded notional divided by average NAV, per year. */
  annualTurnover: number;
  feesCents: number;
  startNavCents: number;
  endNavCents: number;
}

export function dailyReturns(index: number[]): number[] {
  const r: number[] = [];
  for (let i = 1; i < index.length; i++) r.push(index[i - 1]! > 0 ? index[i]! / index[i - 1]! - 1 : 0);
  return r;
}

export function annualise(totalReturn: number, days: number): number {
  if (days <= 0) return 0;
  return Math.pow(1 + totalReturn, 252 / days) - 1;
}

export function maxDrawdown(index: number[]): number {
  let peak = -Infinity;
  let mdd = 0;
  for (const v of index) {
    peak = Math.max(peak, v);
    if (peak > 0) mdd = Math.max(mdd, 1 - v / peak);
  }
  return mdd;
}

export function riskStats(index: number[], rf: number): { annualReturn: number; annualVolatility: number; sharpe: number; sortino: number } {
  const r = dailyReturns(index);
  const n = r.length;
  if (n < 2) return { annualReturn: 0, annualVolatility: 0, sharpe: 0, sortino: 0 };
  const mean = r.reduce((a, b) => a + b, 0) / n;
  const variance = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1);
  const rfDaily = rf / 252;
  const downside = Math.sqrt(r.reduce((a, b) => a + Math.min(0, b - rfDaily) ** 2, 0) / n);
  const vol = Math.sqrt(variance) * Math.sqrt(252);
  const annualReturn = annualise(index[index.length - 1]! / index[0]! - 1, n);
  return {
    annualReturn,
    annualVolatility: vol,
    sharpe: vol > 0 ? ((mean - rfDaily) * 252) / vol : 0,
    sortino: downside > 0 ? ((mean - rfDaily) * 252) / (downside * Math.sqrt(252)) : 0,
  };
}

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function percentile(xs: number[], p: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx]!;
}
