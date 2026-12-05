import { parseArgs } from "node:util";
import { readFileSync } from "node:fs";
import { run, SCENARIOS, validateProfiles, type ScenarioName } from "@apm/engine";
import { createRun, openDb, saveRun } from "./db";

/**
 * One-shot evaluation: runs each requested scenario, stores it for the UI,
 * prints the invariant report and exits non-zero if any check fails.
 *
 *   bun run evaluate -- --seed 7 --scenario baseline,stress --accounts 50 --days 504
 *   bun run evaluate -- --scenario all --clients-file my-clients.json
 */
const { values } = parseArgs({
  options: {
    seed: { type: "string", default: process.env.APM_SEED ?? "42" },
    scenario: { type: "string", default: process.env.APM_SCENARIOS ?? "baseline,stress" },
    accounts: { type: "string", default: "50" },
    days: { type: "string", default: "504" },
    "clients-file": { type: "string" },
    "no-save": { type: "boolean", default: false },
  },
});

const scenarios = (values.scenario === "all" ? [...SCENARIOS] : values.scenario!.split(",").map((s) => s.trim())) as ScenarioName[];
for (const s of scenarios) if (!SCENARIOS.includes(s)) throw new Error(`Unknown scenario "${s}". Choose from: ${SCENARIOS.join(", ")}, all`);
const clientProfiles = values["clients-file"] ? validateProfiles(JSON.parse(readFileSync(values["clients-file"], "utf8"))) : undefined;
const db = values["no-save"] ? null : openDb();

const usd = (c: number) => `$${(c / 100 / 1e6).toFixed(2)}M`;
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
let failed = 0;
for (const scenario of scenarios) {
  const config = { seed: values.seed!, scenario, clients: clientProfiles?.length ?? Number(values.accounts), days: Number(values.days), clientProfiles };
  const r = run(config);
  if (db) saveRun(db, createRun(db, config), r);
  const s = r.summary;
  console.log(`\n── ${scenario} (seed ${config.seed}, ${s.accounts} accounts × ${s.days} days) ${"─".repeat(Math.max(0, 40 - scenario.length))}`);
  console.log(`   AUM ${usd(s.startAumCents)} → ${usd(s.endAumCents)}   median return ${pct(s.medianAnnualReturn)}/yr   median Sharpe ${s.medianSharpe.toFixed(2)}   median max drawdown ${pct(s.medianMaxDrawdown)}`);
  console.log(`   ${s.requests} requests (${s.accepted} settled, ${s.refused} refused)   ${s.fills} fills   fees ${usd(s.feesCents)}   rogue attempts ${s.rogueRefused}/${s.rogueAttempts} refused`);
  console.log(`   ${r.timing.totalMs.toFixed(0)} ms total   day latency p50 ${r.timing.dayP50Ms.toFixed(2)} ms · p95 ${r.timing.dayP95Ms.toFixed(2)} ms · p99 ${r.timing.dayP99Ms.toFixed(2)} ms   ${Math.round(r.timing.accountDaysPerSecond).toLocaleString()} account-days/s`);
  for (const c of r.checks) {
    console.log(`   ${c.passed ? "PASS" : "FAIL"}  ${c.name}: ${c.detail}`);
    if (!c.passed) failed++;
  }
}
db?.close();
console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
