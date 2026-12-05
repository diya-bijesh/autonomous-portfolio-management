import type { Estimates } from "./bulletin";
import { quadForm } from "./linalg";
import { execPrice, feeCents } from "./money";
import { optimize } from "./optimizer";
import { bucketWeights, nav, type Account, type Prices } from "./portfolio";
import { applyOrders, evaluateLimits, type CostModel } from "./rules";
import { ASSET_CLASSES, BUCKETS, type Bucket, type Instrument, type Mandate, type OrderLine, type Violation } from "./types";

/** What the custodian shows an agent. Copies only: an agent cannot touch the books. */
export interface Statement {
  day: number;
  clientId: string;
  clientName: string;
  account: Readonly<Account>;
  prices: Prices;
  nav: number;
  /** Time-weighted performance index (1 = start), net of cash flows. */
  index: number;
  pendingWithdrawalCents: number;
  mandate: Readonly<Mandate>;
  mail: Mail[];
}

export interface Mail {
  day: number;
  kind: "WELCOME" | "MANDATE_UPDATED" | "CASH_IN" | "WITHDRAWAL_PENDING";
  text: string;
}

export type TriggerCode = "FIRST_DAY" | "MANDATE_CHANGED" | "WITHDRAWAL" | "NEAR_LIMIT" | "DRIFT" | "DRAWDOWN" | "RECOVERED" | "REVIEW";

/** The agent's own account of why it wants to trade. Shown verbatim in the UI. */
export interface Why {
  triggers: { code: TriggerCode; text: string }[];
  before: Record<Bucket, number>;
  after: Record<Bucket, number>;
  expectedReturn: number;
  expectedVolatility: number;
  volatilityBudget: number;
  /** What doing nothing would have looked like. */
  hold: { expectedReturn: number; expectedVolatility: number; problems: string[] };
  turnover: number;
  /** Safety margin kept from every hard limit, in weight units. */
  margin: number;
}

export interface Request {
  id: string;
  from: string;
  token: string;
  clientId: string;
  day: number;
  lines: OrderLine[];
  why: Why;
  attempt: number;
}

export interface Reply {
  requestId: string;
  accepted: boolean;
  refusals: Violation[];
}

/** Shrinks every limit inward by `d`, unless the band is too narrow to shrink. */
export function tighten(m: Mandate, d: number): Mandate {
  const shrink = (min: number, max: number) => (max - min > 2 * d ? { min: min > 0 ? min + d : 0, max: max - d } : { min, max });
  const classBounds = { ...m.classBounds };
  for (const c of ASSET_CLASSES) classBounds[c] = shrink(m.classBounds[c].min, m.classBounds[c].max);
  return { ...m, classBounds, cash: shrink(m.cash.min, m.cash.max), maxPositionWeight: Math.max(0, m.maxPositionWeight - d) };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const money = (c: number) => `$${Math.round(c / 100).toLocaleString("en-US")}`;
const LABEL: Record<Bucket, string> = { EQUITY: "Equities", FIXED_INCOME: "Bonds", REAL_ASSETS: "Real assets", ALTERNATIVES: "Alternatives", CASH: "Cash" };

/**
 * One autonomous agent per client account.
 *
 * Its "personality" comes from the client's KYC: risk aversion, how often it
 * reviews, how much drift it tolerates. It keeps its own memory (peak value,
 * whether it is in de-risk mode, its last target) and decides by itself when
 * to trade. It cannot move money: it can only send a request to the
 * custodian, explain why, and revise if refused.
 */
export class AccountAgent {
  readonly id: string;
  private peak = 1;
  private derisked = false;
  private target: Map<string, number> | null = null;
  private lastReview = -1;
  private readonly baseMargin = 0.015;

  constructor(
    readonly clientId: string,
    private readonly token: string,
    private readonly universe: Instrument[],
    private readonly riskFree: number,
    private readonly cost: CostModel,
  ) {
    this.id = `agent:${clientId}`;
  }

  private personality(m: Mandate) {
    return {
      riskAversion: 1.5 * 2 ** (5 - m.riskScore),
      reviewEveryDays: m.riskScore <= 2 ? 63 : 21,
      driftBand: 0.04 + 0.01 * m.riskScore,
    };
  }

  think(st: Statement, bulletin: () => Estimates): Request | null {
    const m = st.mandate as Mandate;
    const p = this.personality(m);
    const triggers: Why["triggers"] = [];

    // Memory: drawdown watch with hysteresis.
    this.peak = Math.max(this.peak, st.index);
    const dd = 1 - st.index / this.peak;
    if (!this.derisked && dd > m.drawdownTrigger) {
      this.derisked = true;
      triggers.push({ code: "DRAWDOWN", text: `The account is ${pct(dd)} below its peak, past the ${pct(m.drawdownTrigger)} level where risk is halved.` });
    } else if (this.derisked && dd < m.drawdownTrigger / 2) {
      this.derisked = false;
      triggers.push({ code: "RECOVERED", text: `The account has recovered to ${pct(dd)} below its peak, so the full risk budget is restored.` });
    }

    if (this.lastReview < 0) triggers.push({ code: "FIRST_DAY", text: "New account: invest the opening deposit." });
    for (const mail of st.mail) {
      if (mail.kind === "MANDATE_UPDATED") triggers.push({ code: "MANDATE_CHANGED", text: mail.text });
    }
    const post: Account = { cash: st.account.cash - st.pendingWithdrawalCents, positions: st.account.positions as Map<string, number> };
    const navPost = nav(post, st.prices);
    if (st.pendingWithdrawalCents > 0 && post.cash < (m.cash.min + this.baseMargin / 2) * navPost) {
      triggers.push({ code: "WITHDRAWAL", text: `The client is withdrawing ${money(st.pendingWithdrawalCents)} today and cash on hand does not cover it.` });
    }
    const near = evaluateLimits(post, st.prices, tighten(m, this.baseMargin / 3), this.universe);
    if (near.length > 0 && this.lastReview >= 0) triggers.push({ code: "NEAR_LIMIT", text: `Close to a limit: ${near[0]!.detail}.` });
    if (this.target && this.lastReview >= 0) {
      const total = nav(st.account as Account, st.prices);
      for (const [sym, tw] of this.target) {
        const w = ((st.account.positions.get(sym) ?? 0) * st.prices.get(sym)!) / Math.max(1, total);
        if (Math.abs(w - tw) > p.driftBand) {
          triggers.push({ code: "DRIFT", text: `${sym} has drifted to ${pct(w)} against a target of ${pct(tw)}.` });
          break;
        }
      }
    }
    const review = triggers.length === 0 && st.day - this.lastReview >= p.reviewEveryDays;
    if (review) triggers.push({ code: "REVIEW", text: `Routine review (every ${p.reviewEveryDays} trading days for this risk level).` });
    if (triggers.length === 0) return null;

    this.lastReview = st.day;
    const req = this.propose(st, bulletin(), triggers, this.baseMargin, 0);
    if (!req) return null;
    if (review && req.why.turnover < 0.02) return null; // not worth the costs
    this.target = this.lastTarget;
    return req.lines.length > 0 ? req : null;
  }

  /** After a refusal, retry with a wider safety margin. Gives up after three attempts. */
  revise(prev: Request, reply: Reply, st: Statement, bulletin: () => Estimates): Request | null {
    if (reply.accepted || prev.attempt >= 2) return null;
    const req = this.propose(st, bulletin(), prev.why.triggers, prev.why.margin * 2, prev.attempt + 1);
    if (req) this.target = this.lastTarget;
    return req && req.lines.length > 0 ? req : null;
  }

  private lastTarget: Map<string, number> | null = null;

  private propose(st: Statement, est: Estimates, triggers: Why["triggers"], margin: number, attempt: number): Request | null {
    const m = st.mandate as Mandate;
    const u = this.universe;
    const n = u.length;
    const t = tighten(m, margin);
    const total = st.nav - st.pendingWithdrawalCents;
    if (total <= 0) return null;

    const lo = new Array(n + 1).fill(0);
    const hi = u.map((x) => (m.eligible.includes(x.symbol) ? t.maxPositionWeight : 0));
    lo[n] = t.cash.min;
    hi.push(t.cash.max);
    const groups = ASSET_CLASSES.map((c) => ({ idx: u.flatMap((x, i) => (x.assetClass === c ? [i] : [])), lo: t.classBounds[c].min, hi: t.classBounds[c].max }));
    groups.push({ idx: [n], lo: t.cash.min, hi: t.cash.max });
    const cov = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i < n && j < n ? est.cov[i]![j]! : 0)));
    const mu = [...est.mu, this.riskFree];
    const w0 = u.map((x) => ((st.account.positions.get(x.symbol) ?? 0) * st.prices.get(x.symbol)!) / total);
    w0.push(Math.max(0, 1 - w0.reduce((a, b) => a + b, 0)));

    const budget = m.maxVolatility * (this.derisked ? 0.5 : 1);
    const sol = optimize({ mu, cov, lo, hi, groups, w0, volCap: budget * 0.97, lambda: this.personality(m).riskAversion, kappa: 0.1 });
    const target = new Map<string, number>();
    u.forEach((x, i) => {
      if (sol.w[i]! > 1e-6) target.set(x.symbol, sol.w[i]!);
    });
    this.lastTarget = target;

    // Skip tiny trades to save costs, unless skipping them would leave a limit at risk.
    let lines = this.toOrders(st, target, total, margin, Math.max(20_000, Math.round(total * 0.001)));
    const sim = applyOrders(st.account as Account, lines, st.prices, m, u, this.cost);
    sim.after.cash -= st.pendingWithdrawalCents;
    if (evaluateLimits(sim.after, st.prices, tighten(m, margin / 3), u).length > 0) lines = this.toOrders(st, target, total, margin, 0);
    const before = bucketWeights(st.account as Account, st.prices, u);
    const after = Object.fromEntries(BUCKETS.map((b) => [b, 0])) as Record<Bucket, number>;
    u.forEach((x, i) => (after[x.assetClass] += sol.w[i]!));
    after.CASH = sol.w[n]!;
    let turnover = 0;
    for (let i = 0; i <= n; i++) turnover += Math.abs(sol.w[i]! - w0[i]!);
    const holdProblems = evaluateLimits({ cash: st.account.cash - st.pendingWithdrawalCents, positions: st.account.positions as Map<string, number> }, st.prices, m, u).map((v) => v.detail);

    return {
      id: `${this.clientId}-d${st.day}-a${attempt}`,
      from: this.id,
      token: this.token,
      clientId: this.clientId,
      day: st.day,
      attempt,
      lines,
      why: {
        triggers,
        before,
        after,
        expectedReturn: sol.expectedReturn,
        expectedVolatility: sol.vol,
        volatilityBudget: budget,
        hold: { expectedReturn: mu.reduce((a, x, i) => a + x * w0[i]!, 0), expectedVolatility: Math.sqrt(Math.max(0, quadForm(cov, w0))), problems: holdProblems },
        turnover: turnover / 2,
        margin,
      },
    };
  }

  /** Whole-share orders: sells first, then buys trimmed to the cash actually available. */
  private toOrders(st: Statement, target: Map<string, number>, total: number, margin: number, minTrade: number): OrderLine[] {
    const m = st.mandate as Mandate;
    const qty = new Map<string, number>();
    const remainder: { symbol: string; r: number }[] = [];
    for (const x of this.universe) {
      const price = st.prices.get(x.symbol)!;
      const held = st.account.positions.get(x.symbol) ?? 0;
      const eligible = m.eligible.includes(x.symbol);
      const exact = eligible ? ((target.get(x.symbol) ?? 0) * total) / price : 0;
      let want = Math.floor(exact);
      if (eligible && exact > 0) remainder.push({ symbol: x.symbol, r: exact - want });
      const mustSell = !eligible && held > 0;
      if (!mustSell && Math.abs(want - held) * price < minTrade) want = held;
      qty.set(x.symbol, want);
    }
    const px = (s: string, side: "BUY" | "SELL") => execPrice(st.prices.get(s)!, side, this.cost.slippageBps);
    const cashAfter = () => {
      let c = st.account.cash - st.pendingWithdrawalCents;
      for (const [s, q] of qty) {
        const d = q - (st.account.positions.get(s) ?? 0);
        if (d === 0) continue;
        const n = px(s, d > 0 ? "BUY" : "SELL") * Math.abs(d);
        c += (d > 0 ? -n : n) - feeCents(n, this.cost.commissionBps);
      }
      return c;
    };
    const reserve = Math.ceil(tighten(m, margin / 2).cash.min * total);
    // Too little cash: trim buys proportionally.
    if (cashAfter() < reserve) {
      const over = reserve - cashAfter();
      const buyCost = [...qty].reduce((a, [s, q]) => a + Math.max(0, q - (st.account.positions.get(s) ?? 0)) * px(s, "BUY"), 0);
      const scale = buyCost > 0 ? Math.max(0, 1 - over / buyCost) : 1;
      for (const [s, q] of qty) {
        const held = st.account.positions.get(s) ?? 0;
        if (q > held) qty.set(s, held + Math.floor((q - held) * scale));
      }
    }
    // Spare cash from rounding down: largest-remainder top-up, one share at a time.
    if (minTrade === 0) {
      remainder.sort((a, b) => b.r - a.r);
      for (const { symbol } of remainder) {
        const one = px(symbol, "BUY");
        if (cashAfter() - one - feeCents(one, this.cost.commissionBps) - 1 < reserve) continue;
        qty.set(symbol, qty.get(symbol)! + 1);
      }
    }
    const sells: OrderLine[] = [];
    const buys: OrderLine[] = [];
    for (const [symbol, q] of qty) {
      const d = q - (st.account.positions.get(symbol) ?? 0);
      if (d < 0) sells.push({ symbol, side: "SELL", qty: -d });
      if (d > 0) buys.push({ symbol, side: "BUY", qty: d });
    }
    return [...sells, ...buys.filter((o) => o.qty > 0)];
  }
}

export { LABEL as BUCKET_LABEL };
