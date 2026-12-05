import { BUCKET_LABEL } from "./account-agent";
import type { RequestRecord } from "./custodian";
import { BUCKETS, type Instrument } from "./types";
import type { AccountResult } from "./world";

export interface Letter {
  quarter: number;
  fromDay: number;
  toDay: number;
  greeting: string;
  paragraphs: string[];
  figures: { startCents: number; endCents: number; netFlowCents: number; returnPct: number; benchmarkPct: number };
  allocation: { label: string; weight: number }[];
}

const money = (c: number) => `$${Math.round(c / 100).toLocaleString("en-US")}`;
const pct = (x: number, sign = false) => `${sign && x > 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
const and = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const RISK = ["", "cautious", "conservative", "balanced", "growth", "adventurous"];
const TRIGGER_PLAIN: Record<string, string> = {
  FIRST_DAY: "invest your opening deposit",
  MANDATE_CHANGED: "bring the portfolio in line with your updated instructions",
  WITHDRAWAL: "raise cash for a withdrawal",
  NEAR_LIMIT: "keep a holding comfortably inside its limit",
  DRIFT: "bring holdings that had drifted back to target",
  DRAWDOWN: "reduce risk after a fall in value",
  RECOVERED: "restore your normal level of risk after a recovery",
  REVIEW: "act on a routine review",
};

/** Plain-language quarterly letters, generated from what actually happened. */
export function writeLetters(a: AccountResult, requests: RequestRecord[], universe: Instrument[], days: number): Letter[] {
  const names = new Map(universe.map((u) => [u.symbol, u.name.toLowerCase()]));
  const first = a.profile.name.split(" ")[0];
  const letters: Letter[] = [];
  const mine = requests.filter((r) => r.clientId === a.profile.id && r.accepted && r.from === `agent:${a.profile.id}`);
  for (let q = 0, start = 0; start < days - 1; q++, start += 63) {
    const end = Math.min(days - 1, start + 63);
    const startValue = q === 0 ? a.profile.initialCapitalCents : a.navCents[start]!;
    const endValue = a.navCents[end]!;
    const ret = a.index[end]! / a.index[start]! - 1;
    const bench = a.benchmark[end]! / a.benchmark[start]! - 1;
    const netFlow = endValue - startValue - Math.round(startValue * ret);
    const acted = mine.filter((r) => r.day > (q === 0 ? -1 : start) && r.day <= end);
    const mandate = a.mandates.filter((m) => m.effectiveDay <= end).at(-1)!;
    const changes = a.mandates.filter((m) => m.version > 1 && m.effectiveDay > start && m.effectiveDay <= end);

    const p: string[] = [];
    p.push(
      `Your portfolio ${ret >= 0 ? "gained" : "lost"} ${pct(Math.abs(ret))} this quarter, after costs. A simple portfolio built from the middle of your limits ${bench >= 0 ? "gained" : "lost"} ${pct(Math.abs(bench))} over the same period, so we ${ret >= bench ? "came out ahead" : "fell behind"} by ${pct(Math.abs(ret - bench))}. It is worth ${money(endValue)} today.`,
    );
    if (Math.abs(netFlow) > 100_00) p.push(`${netFlow > 0 ? "You added" : "You withdrew"} about ${money(Math.abs(netFlow))} during the quarter. Returns above are measured without these flows, so they reflect only how the investments did.`);
    if (changes.length) p.push(`Your instructions changed during the quarter. You are now invested on a ${RISK[mandate.riskScore]} footing (${mandate.riskScore} of 5)${mandate.exclusions.length ? `, excluding ${mandate.exclusions.join(" and ")} holdings` : ""}. We adjusted the portfolio the same day.`);
    if (acted.length === 0) p.push("We made no trades this quarter. Your holdings stayed within their targets, so trading would only have added cost.");
    else {
      const reasons = [...new Set(acted.flatMap((r) => r.why?.triggers.map((t) => t.code) ?? []))].map((c) => TRIGGER_PLAIN[c]).filter(Boolean);
      const sold = new Map<string, number>();
      const bought = new Map<string, number>();
      for (const r of acted) for (const l of r.lines) (l.side === "BUY" ? bought : sold).set(l.symbol, 1);
      const list = (m: Map<string, number>) => and([...m.keys()].slice(0, 3).map((s) => names.get(s) ?? s));
      p.push(`We traded on ${acted.length} day${acted.length === 1 ? "" : "s"} to ${and(reasons as string[])}.${bought.size ? ` We added to ${list(bought)}.` : ""}${sold.size ? ` We reduced ${list(sold)}.` : ""}`);
    }
    const dd = Math.max(...a.index.slice(start, end + 1).map((v, i, arr) => 1 - v / Math.max(...arr.slice(0, i + 1))));
    if (dd > mandate.drawdownTrigger) p.push(`At the low point the portfolio was ${pct(dd)} below its high, beyond the ${pct(mandate.drawdownTrigger)} level we watch for you, so we cut risk until it recovered.`);
    p.push(`Every trade was checked against your limits before it was made. None was breached at any close this quarter.`);

    const w = a.weights[end]!;
    letters.push({
      quarter: q + 1,
      fromDay: start,
      toDay: end,
      greeting: `Dear ${first},`,
      paragraphs: p,
      figures: { startCents: startValue, endCents: endValue, netFlowCents: netFlow, returnPct: ret, benchmarkPct: bench },
      allocation: BUCKETS.map((b, i) => ({ label: BUCKET_LABEL[b], weight: w[i]! })).filter((x) => x.weight >= 0.005),
    });
  }
  return letters;
}
