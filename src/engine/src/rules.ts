import { execPrice, feeCents } from "./money";
import { bucketWeights, cloneAccount, nav, symbolWeights, type Account, type Prices } from "./portfolio";
import { ASSET_CLASSES, type Instrument, type Mandate, type OrderLine, type Violation } from "./types";

/**
 * The rulebook. Pure functions used by the custodian before every trade and
 * at every close, and by the independent verifier that replays the ledger.
 */
export const EPS = 1e-9;

const CLASS_NAME: Record<string, string> = { EQUITY: "equities", FIXED_INCOME: "bonds", REAL_ASSETS: "real assets", ALTERNATIVES: "alternatives" };
const f = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

export interface CostModel {
  commissionBps: number;
  slippageBps: number;
}

export function evaluateLimits(a: Account, prices: Prices, m: Mandate, universe: Instrument[]): Violation[] {
  const v: Violation[] = [];
  if (a.cash < 0) v.push({ rule: "NO_OVERDRAFT", detail: `cash balance is negative (${a.cash}¢)` });
  for (const [sym, q] of a.positions) {
    if (q < 0) v.push({ rule: "NO_SHORT", symbol: sym, detail: `short ${-q} ${sym}` });
    if (q > 0 && !m.eligible.includes(sym)) v.push({ rule: "SUITABILITY", symbol: sym, detail: `holds ${sym}, which is not suitable under mandate v${m.version}` });
  }
  const total = nav(a, prices);
  if (total <= 0) return v;
  for (const [sym, w] of symbolWeights(a, prices)) {
    if (w > m.maxPositionWeight + EPS) v.push({ rule: "POSITION_LIMIT", symbol: sym, detail: `${sym} is ${f(w, 2)} of the account, above the ${f(m.maxPositionWeight)} cap` });
  }
  const b = bucketWeights(a, prices, universe);
  for (const c of ASSET_CLASSES) {
    const { min, max } = m.classBounds[c];
    if (b[c] > max + EPS) v.push({ rule: "CLASS_LIMIT", bucket: c, detail: `${CLASS_NAME[c]} at ${f(b[c], 2)}, above the ${f(max)} ceiling` });
    if (b[c] < min - EPS) v.push({ rule: "CLASS_LIMIT", bucket: c, detail: `${CLASS_NAME[c]} at ${f(b[c], 2)}, below the ${f(min)} floor` });
  }
  if (b.CASH < m.cash.min - EPS) v.push({ rule: "CASH_LIMIT", bucket: "CASH", detail: `cash at ${f(b.CASH, 2)}, below the ${f(m.cash.min)} floor` });
  if (b.CASH > m.cash.max + EPS) v.push({ rule: "CASH_LIMIT", bucket: "CASH", detail: `cash at ${f(b.CASH, 2)}, above the ${f(m.cash.max)} ceiling` });
  return v;
}

/** Applies order lines in sequence exactly as the custodian will settle them. */
export function applyOrders(
  account: Account,
  lines: OrderLine[],
  prices: Prices,
  m: Mandate,
  universe: Instrument[],
  cost: CostModel,
): { after: Account; violations: Violation[] } {
  const after = cloneAccount(account);
  const violations: Violation[] = [];
  const known = new Set(universe.map((u) => u.symbol));
  for (const o of lines) {
    const close = prices.get(o.symbol);
    if (!known.has(o.symbol) || close === undefined) {
      violations.push({ rule: "MALFORMED", symbol: o.symbol, detail: `unknown instrument ${o.symbol}` });
      continue;
    }
    if (!Number.isSafeInteger(o.qty) || o.qty <= 0 || (o.side !== "BUY" && o.side !== "SELL")) {
      violations.push({ rule: "MALFORMED", symbol: o.symbol, detail: `${o.side} ${o.qty} ${o.symbol} is not a valid order` });
      continue;
    }
    const px = execPrice(close, o.side, cost.slippageBps);
    const notional = px * o.qty;
    const fee = feeCents(notional, cost.commissionBps);
    const held = after.positions.get(o.symbol) ?? 0;
    if (o.side === "SELL") {
      if (o.qty > held) violations.push({ rule: "NO_SHORT", symbol: o.symbol, detail: `asked to sell ${o.qty} ${o.symbol} but holds ${held}` });
      after.positions.set(o.symbol, held - o.qty);
      after.cash += notional - fee;
    } else {
      if (!m.eligible.includes(o.symbol)) violations.push({ rule: "SUITABILITY", symbol: o.symbol, detail: `${o.symbol} is not suitable for this client` });
      after.positions.set(o.symbol, held + o.qty);
      after.cash -= notional + fee;
      if (after.cash < 0) violations.push({ rule: "NO_OVERDRAFT", symbol: o.symbol, detail: `buying ${o.qty} ${o.symbol} would overdraw the account` });
    }
    if (after.positions.get(o.symbol) === 0) after.positions.delete(o.symbol);
  }
  return { after, violations };
}
