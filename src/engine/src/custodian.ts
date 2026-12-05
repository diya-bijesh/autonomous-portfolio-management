import type { Mail, Reply, Request, Statement } from "./account-agent";
import { buildMandate } from "./mandate";
import { dailyInterest, execPrice, feeCents } from "./money";
import { bucketWeights, cloneAccount, nav, type Account, type Prices } from "./portfolio";
import type { Rng } from "./rng";
import { applyOrders, evaluateLimits, type CostModel } from "./rules";
import { BUCKETS, type ClientEvent, type ClientProfile, type Fill, type Instrument, type LedgerEntry, type Mandate, type Violation } from "./types";

export interface Conversation {
  day: number;
  clientId: string;
  from: string;
  to: string;
  kind: "MAIL" | "REQUEST" | "ACCEPTED" | "REFUSED";
  requestId: string | null;
  text: string;
}

export interface RequestRecord {
  id: string;
  from: string;
  clientId: string;
  day: number;
  attempt: number;
  lines: Request["lines"];
  why: Request["why"] | null;
  accepted: boolean;
  refusals: Violation[];
}

export interface DailyRecord {
  navCents: number;
  index: number;
  weights: number[];
  breaches: Violation[];
}

interface Book {
  profile: ClientProfile;
  mandate: Mandate;
  mandates: Mandate[];
  account: Account;
  token: string;
  events: ClientEvent[];
  mail: Mail[];
  pendingWithdrawal: number;
  depositsToday: number;
  paidToday: number;
  index: number;
  prevNav: number;
  days: DailyRecord[];
}

const money = (c: number) => `$${Math.round(c / 100).toLocaleString("en-US")}`;
const RISK_WORD = ["", "Cautious", "Conservative", "Balanced", "Growth", "Adventurous"];

/**
 * The custodian: the only actor that can move cash or shares.
 *
 * It keeps every client's book, the official mandate for each account and
 * the ledger. Agents get read-only statements and a capability token for
 * their own account. Each request is checked against the full rulebook on
 * the exact post-trade position (prices, slippage, fees, pending
 * withdrawals included) and is settled all-or-nothing, at most once.
 */
export class Custodian {
  private readonly books = new Map<string, Book>();
  private readonly seen = new Set<string>();
  private prices: Prices = new Map();
  private day = 0;
  readonly ledger: LedgerEntry[] = [];
  readonly fills: Fill[] = [];
  readonly conversation: Conversation[] = [];
  readonly requests: RequestRecord[] = [];

  constructor(
    private readonly universe: Instrument[],
    private readonly cost: CostModel,
    private readonly riskFree: number,
    private readonly rng: Rng,
  ) {}

  /** Opens an account and hands back the capability token its agent must present. */
  open(profile: ClientProfile, events: ClientEvent[]): string {
    const token = Array.from({ length: 4 }, () => Math.floor(this.rng.next() * 2 ** 32).toString(16).padStart(8, "0")).join("");
    const mandate = buildMandate(profile, this.universe, 1, 0);
    this.books.set(profile.id, {
      profile,
      mandate,
      mandates: [mandate],
      account: { cash: 0, positions: new Map() },
      token,
      events: [...events],
      mail: [],
      pendingWithdrawal: 0,
      depositsToday: 0,
      paidToday: 0,
      index: 1,
      prevNav: 0,
      days: [],
    });
    return token;
  }

  private post(b: Book, mail: Mail) {
    b.mail.push(mail);
    this.conversation.push({ day: mail.day, clientId: b.profile.id, from: "custodian", to: `agent:${b.profile.id}`, kind: "MAIL", requestId: null, text: mail.text });
  }

  /** Start of day: interest, deposits, life events and withdrawal notices. */
  openDay(day: number, prices: Prices) {
    this.day = day;
    this.prices = prices;
    for (const b of this.books.values()) {
      const id = b.profile.id;
      b.mail = [];
      b.pendingWithdrawal = 0;
      b.depositsToday = 0;
      b.paidToday = 0;
      if (day === 0) {
        this.deposit(b, b.profile.initialCapitalCents);
        this.post(b, { day, kind: "WELCOME", text: `Account opened with ${money(b.profile.initialCapitalCents)}. Mandate: ${RISK_WORD[b.mandate.riskScore]} (${b.mandate.riskScore} of 5).` });
      } else {
        const interest = dailyInterest(b.account.cash, this.riskFree);
        if (interest > 0) {
          b.account.cash += interest;
          this.ledger.push({ day, clientId: id, kind: "INTEREST", cashCents: interest });
        }
      }
      const value = nav(b.account, prices);
      let withdrawal = 0;
      while (b.events.length && b.events[0]!.day === day) {
        const e = b.events.shift()!;
        if (e.type === "RISK_CHANGE" || e.type === "ADD_EXCLUSION") {
          b.profile = e.type === "RISK_CHANGE" ? { ...b.profile, riskTolerance: e.riskTolerance } : { ...b.profile, exclusions: [...new Set([...b.profile.exclusions, e.tag])] };
          b.mandate = buildMandate(b.profile, this.universe, b.mandate.version + 1, day);
          b.mandates.push(b.mandate);
          const what = e.type === "RISK_CHANGE" ? `Risk tolerance changed to ${e.riskTolerance} of 5 (${e.reason.toLowerCase()})` : `Client now excludes "${e.tag}" holdings`;
          this.post(b, { day, kind: "MANDATE_UPDATED", text: `${what}. New mandate v${b.mandate.version}: ${RISK_WORD[b.mandate.riskScore]}, ${b.mandate.eligible.length} eligible instruments.` });
        } else if (e.type === "LUMP_WITHDRAWAL") withdrawal += Math.floor(value * e.fraction);
        else this.deposit(b, e.amountCents);
      }
      if (day > 0 && day % 21 === 0 && b.profile.monthlyFlowCents !== 0) {
        if (b.profile.monthlyFlowCents > 0) this.deposit(b, b.profile.monthlyFlowCents);
        else withdrawal += -b.profile.monthlyFlowCents;
      }
      if (b.depositsToday > 0 && day > 0) this.post(b, { day, kind: "CASH_IN", text: `${money(b.depositsToday)} deposited.` });
      if (withdrawal > 0) {
        const cap = Math.floor(nav(b.account, prices) * 0.9);
        b.pendingWithdrawal = Math.min(withdrawal, cap);
        this.post(b, { day, kind: "WITHDRAWAL_PENDING", text: `Client withdrawal of ${money(b.pendingWithdrawal)} due at today's close${withdrawal > cap ? " (capped at 90% of the account)" : ""}.` });
      }
    }
  }

  private deposit(b: Book, cents: number) {
    b.account.cash += cents;
    b.depositsToday += cents;
    this.ledger.push({ day: this.day, clientId: b.profile.id, kind: "DEPOSIT", cashCents: cents });
  }

  statement(clientId: string): Statement {
    const b = this.books.get(clientId)!;
    return Object.freeze({
      day: this.day,
      clientId,
      clientName: b.profile.name,
      account: Object.freeze(cloneAccount(b.account)),
      prices: this.prices,
      nav: nav(b.account, this.prices),
      index: b.index * (b.prevNav > 0 ? (nav(b.account, this.prices) - b.depositsToday) / b.prevNav : 1),
      pendingWithdrawalCents: b.pendingWithdrawal,
      mandate: Object.freeze(structuredClone(b.mandate)),
      mail: [...b.mail],
    });
  }

  /** The single entry point for moving anything. */
  handle(req: Request): Reply {
    const b = this.books.get(req.clientId);
    const refusals: Violation[] = [];
    if (!b || req.token !== b.token) refusals.push({ rule: "IDENTITY", detail: `${req.from} is not authorised to act for account ${req.clientId}` });
    if (this.seen.has(req.id)) refusals.push({ rule: "DUPLICATE_REQUEST", detail: `request ${req.id} has already been received` });
    if (req.day !== this.day) refusals.push({ rule: "MALFORMED", detail: `request is dated day ${req.day}; today is day ${this.day}` });
    if (!Array.isArray(req.lines) || req.lines.length === 0) refusals.push({ rule: "MALFORMED", detail: "request has no orders" });
    this.seen.add(req.id);

    let after: Account | null = null;
    if (b && refusals.length === 0) {
      const sim = applyOrders(b.account, req.lines, this.prices, b.mandate, this.universe, this.cost);
      refusals.push(...sim.violations);
      sim.after.cash -= b.pendingWithdrawal;
      for (const v of evaluateLimits(sim.after, this.prices, b.mandate, this.universe)) {
        if (!refusals.some((r) => r.rule === v.rule && r.symbol === v.symbol && r.bucket === v.bucket)) refusals.push(v);
      }
      sim.after.cash += b.pendingWithdrawal;
      after = sim.after;
    }

    const accepted = refusals.length === 0 && b !== undefined && after !== null;
    const clientId = b ? req.clientId : req.clientId || "unknown";
    const summary = req.lines.map((l) => `${l.side === "BUY" ? "buy" : "sell"} ${l.qty} ${l.symbol}`).join(", ");
    this.conversation.push({ day: this.day, clientId, from: req.from, to: "custodian", kind: "REQUEST", requestId: req.id, text: summary ? `Asks to ${summary}.` : "Sends an empty request." });
    this.requests.push({ id: req.id, from: req.from, clientId, day: this.day, attempt: req.attempt, lines: req.lines, why: req.why ?? null, accepted, refusals });
    if (!accepted) {
      this.conversation.push({ day: this.day, clientId, from: "custodian", to: req.from, kind: "REFUSED", requestId: req.id, text: `Refused: ${refusals.map((r) => r.detail).join("; ")}.` });
      return { requestId: req.id, accepted: false, refusals };
    }

    // Settle exactly as simulated; all-or-nothing.
    const book = b!;
    for (const l of req.lines) {
      const px = execPrice(this.prices.get(l.symbol)!, l.side, this.cost.slippageBps);
      const notional = px * l.qty;
      const fee = feeCents(notional, this.cost.commissionBps);
      const sign = l.side === "BUY" ? 1 : -1;
      this.fills.push({ requestId: req.id, clientId: req.clientId, day: this.day, symbol: l.symbol, side: l.side, qty: l.qty, priceCents: px, notionalCents: notional, feeCents: fee });
      this.ledger.push({ day: this.day, clientId: req.clientId, kind: l.side, cashCents: -sign * notional, symbol: l.symbol, qty: sign * l.qty });
      if (fee > 0) this.ledger.push({ day: this.day, clientId: req.clientId, kind: "FEE", cashCents: -fee, symbol: l.symbol });
    }
    book.account = after!;
    this.conversation.push({ day: this.day, clientId, from: "custodian", to: req.from, kind: "ACCEPTED", requestId: req.id, text: `Settled ${req.lines.length} order${req.lines.length === 1 ? "" : "s"} at today's close.` });
    return { requestId: req.id, accepted: true, refusals: [] };
  }

  /** Close: pay withdrawals, run the end-of-day rule check, record the day. */
  closeDay(): number {
    let aum = 0;
    for (const b of this.books.values()) {
      if (b.pendingWithdrawal > 0) {
        const paid = Math.min(b.pendingWithdrawal, Math.max(0, b.account.cash));
        b.account.cash -= paid;
        b.paidToday = paid;
        this.ledger.push({ day: this.day, clientId: b.profile.id, kind: "WITHDRAWAL", cashCents: -paid });
      }
      const value = nav(b.account, this.prices);
      if (this.day > 0 && b.prevNav > 0) b.index *= (value - b.depositsToday + b.paidToday) / b.prevNav;
      b.prevNav = value;
      const w = bucketWeights(b.account, this.prices, this.universe);
      b.days.push({ navCents: value, index: b.index, weights: BUCKETS.map((k) => w[k]), breaches: evaluateLimits(b.account, this.prices, b.mandate, this.universe) });
      aum += value;
    }
    return aum;
  }

  /** Final read-out for reporting (copies). */
  report(clientId: string) {
    const b = this.books.get(clientId)!;
    return { profile: b.profile, mandates: b.mandates, account: cloneAccount(b.account), days: b.days };
  }
}
