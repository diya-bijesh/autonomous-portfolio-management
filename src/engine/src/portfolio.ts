import type { Cents } from "./money";
import { ASSET_CLASSES, type Bucket, type Instrument } from "./types";

/** A client account: integer cents of cash and integer share counts. */
export interface Account {
  cash: Cents;
  positions: Map<string, number>;
}

export type Prices = ReadonlyMap<string, Cents>;

export function cloneAccount(a: Account): Account {
  return { cash: a.cash, positions: new Map(a.positions) };
}

export function marketValue(a: Account, prices: Prices): Cents {
  let v = 0;
  for (const [sym, q] of a.positions) v += q * (prices.get(sym) ?? 0);
  return v;
}

export function nav(a: Account, prices: Prices): Cents {
  return a.cash + marketValue(a, prices);
}

export function symbolWeights(a: Account, prices: Prices): Map<string, number> {
  const total = nav(a, prices);
  const out = new Map<string, number>();
  if (total <= 0) return out;
  for (const [sym, q] of a.positions) if (q !== 0) out.set(sym, (q * (prices.get(sym) ?? 0)) / total);
  return out;
}

export function bucketWeights(a: Account, prices: Prices, universe: Instrument[]): Record<Bucket, number> {
  const total = nav(a, prices);
  const out: Record<Bucket, number> = { EQUITY: 0, FIXED_INCOME: 0, REAL_ASSETS: 0, ALTERNATIVES: 0, CASH: 0 };
  if (total <= 0) return out;
  const cls = new Map(universe.map((u) => [u.symbol, u.assetClass]));
  for (const [sym, q] of a.positions) {
    const c = cls.get(sym);
    if (c) out[c] += (q * (prices.get(sym) ?? 0)) / total;
  }
  out.CASH = a.cash / total;
  return out;
}

export function pricesAt(universe: Instrument[], closes: number[]): Map<string, Cents> {
  return new Map(universe.map((u, i) => [u.symbol, closes[i]!]));
}

export { ASSET_CLASSES };
