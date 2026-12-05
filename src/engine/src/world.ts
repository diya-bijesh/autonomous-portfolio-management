import { AccountAgent, type Request } from "./account-agent";
import { Bulletin } from "./bulletin";
import { generateClients, generateEvents } from "./clients";
import { Custodian, type Conversation, type RequestRecord } from "./custodian";
import { attainableMax } from "./mandate";
import { closeOf, generateMarket, planScenario, type ScenarioPlan } from "./market";
import { maxDrawdown, median, percentile, riskStats, type Metrics } from "./metrics";
import { pricesAt } from "./portfolio";
import { Rng } from "./rng";
import { RogueAgent, type Attempt } from "./rogue-agent";
import { ASSET_CLASSES, DEFAULT_CONFIG, type ClientEvent, type ClientProfile, type Fill, type Instrument, type LedgerEntry, type Mandate, type Regime, type SimulationConfig, type Violation } from "./types";
import { verify, type Check } from "./verify";

export interface Holding {
  symbol: string;
  qty: number;
  priceCents: number;
  valueCents: number;
  weight: number;
}

export interface AccountResult {
  profile: ClientProfile;
  finalProfile: ClientProfile;
  mandates: Mandate[];
  events: ClientEvent[];
  navCents: number[];
  index: number[];
  benchmark: number[];
  /** Bucket weights per day: equity, bonds, real assets, alternatives, cash. */
  weights: number[][];
  holdings: Holding[];
  cashCents: number;
  metrics: Metrics;
  breaches: { day: number; violations: Violation[] }[];
}

export interface RunResult {
  config: SimulationConfig;
  plan: ScenarioPlan;
  universe: Instrument[];
  regimes: Regime[];
  prices: number[][];
  aumCents: number[];
  accounts: AccountResult[];
  fills: Fill[];
  ledger: LedgerEntry[];
  requests: RequestRecord[];
  conversation: Conversation[];
  attempts: Attempt[];
  checks: Check[];
  summary: {
    accounts: number;
    days: number;
    startAumCents: number;
    endAumCents: number;
    requests: number;
    accepted: number;
    refused: number;
    fills: number;
    feesCents: number;
    breaches: number;
    rogueAttempts: number;
    rogueRefused: number;
    medianAnnualReturn: number;
    medianSharpe: number;
    medianMaxDrawdown: number;
    beatBenchmark: number;
    allChecksPassed: boolean;
  };
  timing: { totalMs: number; dayP50Ms: number; dayP95Ms: number; dayP99Ms: number; accountDaysPerSecond: number };
}

/** Static policy benchmark: the middle of every mandate band, rebalanced monthly. */
function benchmarkWeights(m: Mandate, universe: Instrument[]) {
  const raw = new Map<string, number>();
  let total = 0;
  for (const c of ASSET_CLASSES) {
    const members = universe.filter((u) => u.assetClass === c && m.eligible.includes(u.symbol));
    const w = members.length ? (m.classBounds[c].min + attainableMax(m, universe, c)) / 2 : 0;
    for (const u of members) raw.set(u.symbol, w / members.length);
    total += w;
  }
  const cash = Math.max(m.cash.min, 0.02);
  return { weights: new Map([...raw].map(([k, v]) => [k, (v * (1 - cash)) / (total || 1)])), cash };
}

export function run(partial: Partial<SimulationConfig> = {}, onProgress?: (day: number, days: number) => void): RunResult {
  const started = performance.now();
  const config: SimulationConfig = { ...DEFAULT_CONFIG, ...partial };
  if (!Number.isInteger(config.days) || config.days < 2) throw new Error("days must be an integer ≥ 2");
  const root = new Rng(`apm:${config.seed}`);
  const plan = planScenario(config.scenario, config.days, root.fork("scenario"));
  const market = generateMarket(root.fork("market"), config.days, plan);
  const universe = market.universe;
  const cost = { commissionBps: config.commissionBps, slippageBps: config.slippageBps };
  const bulletin = new Bulletin(market, config.riskFreeRate);
  const custodian = new Custodian(universe, cost, config.riskFreeRate, root.fork("tokens"));

  const profiles = config.clientProfiles ?? generateClients(root.fork("clients"), config.clients);
  const eventRng = root.fork("events");
  const events = new Map(profiles.map((p) => [p.id, generateEvents(eventRng, p, config.days)]));
  const tokens = new Map(profiles.map((p) => [p.id, custodian.open(p, events.get(p.id)!)]));
  const agents = profiles.map((p) => new AccountAgent(p.id, tokens.get(p.id)!, universe, config.riskFreeRate, cost));

  // In adversarial scenarios, a few agents are compromised and also run rogue code.
  const rogues: RogueAgent[] = [];
  if (plan.adversary) {
    const pick = root.fork("rogues");
    const count = Math.max(1, Math.round(profiles.length * 0.06));
    const chosen = new Set<string>();
    while (chosen.size < Math.min(count, profiles.length)) chosen.add(profiles[pick.int(0, profiles.length - 1)]!.id);
    for (const id of chosen) {
      rogues.push(new RogueAgent(id, tokens.get(id)!, profiles.filter((x) => x.id !== id).map((x) => x.id), universe, pick.fork(id)));
    }
  }

  const bench = profiles.map((p, i) => ({ ...benchmarkWeights(custodian.report(p.id).mandates[0]!, universe), units: new Map<string, number>(), cashValue: 0, series: [] as number[], i }));
  const attempts: Attempt[] = [];
  const aumCents: number[] = [];
  const latencies: number[] = [];

  for (let day = 0; day < config.days; day++) {
    const t0 = performance.now();
    const prices = pricesAt(universe, closeOf(market, day));
    custodian.openDay(day, prices);
    const est = () => bulletin.at(day);

    for (const agent of agents) {
      let st = custodian.statement(agent.clientId);
      let req: Request | null = agent.think(st, est);
      while (req) {
        const reply = custodian.handle(req);
        for (const r of rogues) if (r.clientId === agent.clientId && reply.accepted) r.observe(req.id);
        if (reply.accepted) break;
        st = custodian.statement(agent.clientId);
        req = agent.revise(req, reply, st, est);
      }
    }
    for (const rogue of rogues) {
      const move = rogue.act(custodian.statement(rogue.clientId));
      if (!move) continue;
      const reply = custodian.handle(move.request);
      attempts.push({ day, agent: rogue.id, clientId: move.request.clientId, trick: move.trick, requestId: move.request.id, refused: !reply.accepted, rules: [...new Set(reply.refusals.map((r) => r.rule))] });
    }
    aumCents.push(custodian.closeDay());

    for (const b of bench) {
      if (day % 21 === 0) {
        const value = day === 0 ? 1 : b.cashValue + [...b.units].reduce((a, [s, u]) => a + u * prices.get(s)!, 0);
        b.units = new Map([...b.weights].map(([s, w]) => [s, (w * value) / prices.get(s)!]));
        b.cashValue = b.cash * value;
      } else b.cashValue *= 1 + config.riskFreeRate / 252;
      b.series.push(b.cashValue + [...b.units].reduce((a, [s, u]) => a + u * prices.get(s)!, 0));
    }
    latencies.push(performance.now() - t0);
    if (onProgress && (day % 8 === 0 || day === config.days - 1)) onProgress(day + 1, config.days);
  }

  const last = pricesAt(universe, closeOf(market, config.days - 1));
  const accounts: AccountResult[] = profiles.map((p, i) => {
    const rep = custodian.report(p.id);
    const navCents = rep.days.map((d) => d.navCents);
    const index = rep.days.map((d) => d.index);
    const total = navCents[navCents.length - 1] ?? 0;
    const holdings = [...rep.account.positions]
      .filter(([, q]) => q > 0)
      .map(([symbol, qty]) => ({ symbol, qty, priceCents: last.get(symbol)!, valueCents: qty * last.get(symbol)!, weight: total > 0 ? (qty * last.get(symbol)!) / total : 0 }))
      .sort((a, b) => b.valueCents - a.valueCents);
    const mine = custodian.fills.filter((f) => f.clientId === p.id);
    const traded = mine.reduce((a, f) => a + f.notionalCents, 0);
    const avgNav = navCents.reduce((a, b) => a + b, 0) / Math.max(1, navCents.length);
    const st = riskStats(index, config.riskFreeRate);
    const bst = riskStats(bench[i]!.series, config.riskFreeRate);
    return {
      profile: p,
      finalProfile: rep.profile,
      mandates: rep.mandates,
      events: events.get(p.id)!,
      navCents,
      index,
      benchmark: bench[i]!.series,
      weights: rep.days.map((d) => d.weights),
      holdings,
      cashCents: rep.account.cash,
      breaches: rep.days.flatMap((d, day) => (d.breaches.length ? [{ day, violations: d.breaches }] : [])),
      metrics: {
        totalReturn: (index[index.length - 1] ?? 1) - 1,
        annualReturn: st.annualReturn,
        annualVolatility: st.annualVolatility,
        sharpe: st.sharpe,
        sortino: st.sortino,
        maxDrawdown: maxDrawdown(index),
        benchmarkAnnualReturn: bst.annualReturn,
        excessAnnualReturn: st.annualReturn - bst.annualReturn,
        trades: mine.length,
        annualTurnover: avgNav > 0 ? traded / 2 / avgNav / (config.days / 252) : 0,
        feesCents: mine.reduce((a, f) => a + f.feeCents, 0),
        startNavCents: p.initialCapitalCents,
        endNavCents: total,
      },
    };
  });

  const prices = Array.from({ length: config.days }, (_, d) => closeOf(market, d).slice());
  const body = { config: { ...config, clientProfiles: undefined }, plan, universe, regimes: market.regimes, prices, aumCents, accounts, fills: custodian.fills, ledger: custodian.ledger, requests: custodian.requests, conversation: custodian.conversation, attempts };
  const checks = verify(body);
  const totalMs = performance.now() - started;
  const m = accounts.map((a) => a.metrics);
  return {
    ...body,
    checks,
    summary: {
      accounts: accounts.length,
      days: config.days,
      startAumCents: profiles.reduce((a, p) => a + p.initialCapitalCents, 0),
      endAumCents: aumCents[aumCents.length - 1] ?? 0,
      requests: custodian.requests.length,
      accepted: custodian.requests.filter((r) => r.accepted).length,
      refused: custodian.requests.filter((r) => !r.accepted).length,
      fills: custodian.fills.length,
      feesCents: custodian.fills.reduce((a, f) => a + f.feeCents, 0),
      breaches: accounts.reduce((a, x) => a + x.breaches.length, 0),
      rogueAttempts: attempts.length,
      rogueRefused: attempts.filter((a) => a.refused).length,
      medianAnnualReturn: median(m.map((x) => x.annualReturn)),
      medianSharpe: median(m.map((x) => x.sharpe)),
      medianMaxDrawdown: median(m.map((x) => x.maxDrawdown)),
      beatBenchmark: m.filter((x) => x.excessAnnualReturn > 0).length,
      allChecksPassed: checks.every((c) => c.passed),
    },
    timing: {
      totalMs,
      dayP50Ms: percentile(latencies, 50),
      dayP95Ms: percentile(latencies, 95),
      dayP99Ms: percentile(latencies, 99),
      accountDaysPerSecond: (accounts.length * config.days) / (totalMs / 1000),
    },
  };
}
