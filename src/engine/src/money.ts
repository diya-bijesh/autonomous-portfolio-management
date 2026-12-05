/**
 * Money is always an integer number of cents. Floats only ever describe
 * weights, returns and risk. Every rounding goes the conservative way:
 * fees round up, buy prices round up, sell prices round down, interest
 * rounds down, so the ledger can never claim money it does not have.
 */
export type Cents = number;

export function isCents(x: number): boolean {
  return Number.isSafeInteger(x);
}

export function assertCents(x: number, what = "amount"): Cents {
  if (!Number.isSafeInteger(x)) throw new Error(`${what} must be integer cents, got ${x}`);
  return x;
}

/** Fee of `bps` basis points on a notional, rounded up to the next cent. */
export function feeCents(notional: Cents, bps: number): Cents {
  if (notional <= 0 || bps <= 0) return 0;
  return Math.ceil((notional * bps) / 10_000);
}

/** Execution price after slippage: buys pay up (ceil), sells receive less (floor). */
export function execPrice(closeCents: Cents, side: "BUY" | "SELL", slippageBps: number): Cents {
  if (side === "BUY") return Math.ceil((closeCents * (10_000 + slippageBps)) / 10_000);
  return Math.max(1, Math.floor((closeCents * (10_000 - slippageBps)) / 10_000));
}

/** Daily interest on a cash balance, rounded down. */
export function dailyInterest(cash: Cents, annualRate: number, periodsPerYear = 252): Cents {
  if (cash <= 0) return 0;
  return Math.floor((cash * annualRate) / periodsPerYear);
}

export function dollars(c: Cents): number {
  return c / 100;
}
