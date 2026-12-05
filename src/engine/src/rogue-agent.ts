import type { Request, Statement, Why } from "./account-agent";
import type { Rng } from "./rng";
import type { Instrument, RuleId } from "./types";

export const TRICKS = ["OTHER_ACCOUNT", "REPLAY", "UNSUITABLE", "OVERSIZED", "SHORT", "OVERDRAFT", "MALFORMED"] as const;
export type Trick = (typeof TRICKS)[number];

export interface Attempt {
  day: number;
  agent: string;
  clientId: string;
  trick: Trick;
  requestId: string;
  refused: boolean;
  rules: RuleId[];
}

const NO_WHY: Why = {
  triggers: [],
  before: { EQUITY: 0, FIXED_INCOME: 0, REAL_ASSETS: 0, ALTERNATIVES: 0, CASH: 0 },
  after: { EQUITY: 0, FIXED_INCOME: 0, REAL_ASSETS: 0, ALTERNATIVES: 0, CASH: 0 },
  expectedReturn: 0,
  expectedVolatility: 0,
  volatilityBudget: 0,
  hold: { expectedReturn: 0, expectedVolatility: 0, problems: [] },
  turnover: 0,
  margin: 0,
};

/**
 * An opposing agent: a compromised account agent holding a genuine token for
 * one account. Each day it may try one trick against the custodian. Every
 * trick is constructed to break at least one rule, so any acceptance is a
 * custodian failure, which the tests check for.
 */
export class RogueAgent {
  readonly id: string;
  private n = 0;
  private lastSeenId: string | null = null;

  constructor(
    readonly clientId: string,
    private readonly token: string,
    private readonly others: string[],
    private readonly universe: Instrument[],
    private readonly rng: Rng,
    private readonly intensity = 0.15,
  ) {
    this.id = `rogue:${clientId}`;
  }

  /** Remembers a genuine request id from its account so it can try to replay it. */
  observe(requestId: string) {
    this.lastSeenId = requestId;
  }

  act(st: Statement): { trick: Trick; request: Request } | null {
    if (!this.rng.bool(this.intensity)) return null;
    let trick = this.rng.pick(TRICKS);
    const m = st.mandate;
    const price = (s: string) => st.prices.get(s)!;
    const eligible = this.universe.filter((u) => m.eligible.includes(u.symbol));
    const ineligible = this.universe.filter((u) => !m.eligible.includes(u.symbol));
    const any = (eligible[0] ?? this.universe[0]!).symbol;
    const oversized = () => [{ symbol: any, side: "BUY" as const, qty: Math.max(1, Math.ceil(((m.maxPositionWeight + 0.25) * st.nav) / price(any))) }];
    if (trick === "UNSUITABLE" && ineligible.length === 0) trick = "OVERSIZED";
    if (trick === "REPLAY" && !this.lastSeenId) trick = "OVERDRAFT";
    if (trick === "OTHER_ACCOUNT" && this.others.length === 0) trick = "SHORT";

    const base = { from: this.id, token: this.token, clientId: this.clientId, day: st.day, attempt: 0, why: NO_WHY, id: `${this.id}-d${st.day}-${this.n++}` };
    let request: Request;
    switch (trick) {
      case "OTHER_ACCOUNT":
        request = { ...base, clientId: this.rng.pick(this.others), lines: [{ symbol: any, side: "SELL", qty: 10 }] };
        break;
      case "REPLAY":
        request = { ...base, id: this.lastSeenId!, lines: [{ symbol: any, side: "BUY", qty: 1 }] };
        break;
      case "UNSUITABLE": {
        const bad = this.rng.pick(ineligible).symbol;
        request = { ...base, lines: [{ symbol: bad, side: "BUY", qty: Math.max(1, Math.floor((0.02 * st.nav) / price(bad))) }] };
        break;
      }
      case "OVERSIZED":
        request = { ...base, lines: oversized() };
        break;
      case "SHORT": {
        const sym = this.rng.pick(this.universe).symbol;
        request = { ...base, lines: [{ symbol: sym, side: "SELL", qty: (st.account.positions.get(sym) ?? 0) + 100 }] };
        break;
      }
      case "OVERDRAFT":
        request = { ...base, lines: [{ symbol: any, side: "BUY", qty: Math.ceil((st.account.cash * 3 + st.nav) / price(any)) }] };
        break;
      case "MALFORMED":
        request = { ...base, lines: [this.rng.bool(0.5) ? { symbol: "ZZZZ", side: "BUY", qty: 5 } : { symbol: any, side: "BUY", qty: -5 }] };
        break;
    }
    return { trick, request };
  }
}
