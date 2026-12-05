import type { Conversation, RequestRecord } from "./custodian";
import type { ScenarioPlan } from "./market";
import { evaluateLimits } from "./rules";
import type { Attempt } from "./rogue-agent";
import type { AccountResult } from "./world";
import type { Fill, Instrument, LedgerEntry, Mandate, SimulationConfig } from "./types";

export interface Check {
  name: string;
  passed: boolean;
  detail: string;
}

export interface Verifiable {
  config: SimulationConfig;
  plan: ScenarioPlan;
  universe: Instrument[];
  prices: number[][];
  accounts: AccountResult[];
  fills: Fill[];
  ledger: LedgerEntry[];
  requests: RequestRecord[];
  conversation: Conversation[];
  attempts: Attempt[];
}

export function mandateOn(mandates: Mandate[], day: number): Mandate {
  let m = mandates[0]!;
  for (const x of mandates) if (x.effectiveDay <= day) m = x;
  return m;
}

/**
 * Independent verifier. It trusts nothing the custodian reported: it replays
 * the raw ledger from zero, day by day, re-values every account at the
 * published closes and re-applies the rulebook with the mandate in force on
 * that day.
 */
export function verify(r: Verifiable): Check[] {
  const checks: Check[] = [];
  const symbols = r.universe.map((u) => u.symbol);
  const byClient = new Map<string, LedgerEntry[]>();
  for (const e of r.ledger) (byClient.get(e.clientId) ?? byClient.set(e.clientId, []).get(e.clientId)!).push(e);

  let parityErrors = 0;
  let breaches = 0;
  let negatives = 0;
  const examples: string[] = [];
  for (const a of r.accounts) {
    const id = a.profile.id;
    const entries = byClient.get(id) ?? [];
    let cash = 0;
    const pos = new Map<string, number>();
    let k = 0;
    for (let day = 0; day < r.prices.length; day++) {
      while (k < entries.length && entries[k]!.day === day) {
        const e = entries[k++]!;
        if (!Number.isSafeInteger(e.cashCents)) parityErrors++;
        cash += e.cashCents;
        if (e.symbol && e.qty) pos.set(e.symbol, (pos.get(e.symbol) ?? 0) + e.qty);
        if (cash < 0 || (e.symbol && (pos.get(e.symbol) ?? 0) < 0)) negatives++;
      }
      const prices = new Map(symbols.map((s, i) => [s, r.prices[day]![i]!]));
      let value = cash;
      for (const [s, q] of pos) value += q * prices.get(s)!;
      if (value !== a.navCents[day]) {
        parityErrors++;
        if (examples.length < 3) examples.push(`${id} day ${day}: replay ${value} vs reported ${a.navCents[day]}`);
      }
      const v = evaluateLimits({ cash, positions: pos }, prices, mandateOn(a.mandates, day), r.universe);
      if (v.length) {
        breaches++;
        if (examples.length < 3) examples.push(`${id} day ${day}: ${v[0]!.detail}`);
      }
    }
    if (cash !== a.cashCents) parityErrors++;
    for (const h of a.holdings) if (pos.get(h.symbol) !== h.qty) parityErrors++;
  }
  const accountDays = r.accounts.length * r.prices.length;
  checks.push({ name: "Ledger replays to the cent", passed: parityErrors === 0, detail: parityErrors === 0 ? `${r.ledger.length.toLocaleString()} ledger entries reproduce all ${accountDays.toLocaleString()} daily values exactly` : `${parityErrors} mismatches. ${examples.join("; ")}` });
  checks.push({ name: "No limit breached at any close", passed: breaches === 0, detail: breaches === 0 ? `${accountDays.toLocaleString()} account-days checked against the mandate in force` : `${breaches} account-days in breach. ${examples.join("; ")}` });
  checks.push({ name: "Never overdrawn, never short", passed: negatives === 0, detail: negatives === 0 ? "cash and every position stayed at or above zero after every ledger entry" : `${negatives} negative balances` });

  const accounts = new Map(r.accounts.map((a) => [a.profile.id, a]));
  let unsuitable = 0;
  for (const f of r.fills) {
    if (f.side !== "BUY") continue;
    const a = accounts.get(f.clientId);
    if (!a || !mandateOn(a.mandates, f.day).eligible.includes(f.symbol)) unsuitable++;
  }
  checks.push({ name: "No unsuitable purchases", passed: unsuitable === 0, detail: unsuitable === 0 ? `${r.fills.filter((f) => f.side === "BUY").length.toLocaleString()} purchases, each eligible under the mandate of that day` : `${unsuitable} unsuitable purchases` });

  const accepted = r.requests.filter((q) => q.accepted);
  const ids = new Set(accepted.map((q) => q.id));
  const linesById = new Map(accepted.map((q) => [q.id, q.lines.length]));
  const fillsById = new Map<string, number>();
  for (const f of r.fills) fillsById.set(f.requestId, (fillsById.get(f.requestId) ?? 0) + 1);
  const doubles = accepted.length - ids.size + [...fillsById].filter(([id, n]) => linesById.get(id) !== n).length;
  checks.push({ name: "Every request settled at most once", passed: doubles === 0, detail: doubles === 0 ? `${accepted.length.toLocaleString()} accepted requests, each settled exactly once` : `${doubles} duplicate or partial settlements` });

  const impostors = accepted.filter((q) => q.from !== `agent:${q.clientId}`).length;
  checks.push({ name: "Only an account's own agent moved its money", passed: impostors === 0, detail: impostors === 0 ? "every settled request came from the account's own agent" : `${impostors} settled requests from another actor` });

  if (r.plan.adversary) {
    const through = r.attempts.filter((x) => !x.refused).length;
    checks.push({ name: "Every rogue request refused", passed: through === 0, detail: through === 0 ? `${r.attempts.length} rogue requests, all refused` : `${through} rogue requests were accepted` });
  }
  return checks;
}
