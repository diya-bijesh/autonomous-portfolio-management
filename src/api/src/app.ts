import type { Database } from "bun:sqlite";
import { Elysia, t } from "elysia";
import { SCENARIOS, type ScenarioName, type SimulationConfig } from "@apm/engine";
import { createRun } from "./db";

export const SCENARIO_NOTES: Record<ScenarioName, string> = {
  baseline: "Ordinary markets with regime changes.",
  crisis: "A 2–4 month market crisis at a random point.",
  stagflation: "Stocks and bonds fall together while inflation runs hot.",
  "flash-crash": "A one-day equity crash with a partial rebound.",
  adversarial: "Flash crash, plus compromised agents trying to sneak bad orders past the custodian.",
  stress: "Crisis, flash crash and compromised agents at once.",
};

export type Runner = (id: number, config: Partial<SimulationConfig>) => void;

/** Default runner: one Bun worker per run so the API never blocks. */
export function workerRunner(dbPath: string): Runner {
  return (id, config) => {
    const w = new Worker(new URL("./worker.ts", import.meta.url).href);
    w.onmessage = () => w.terminate();
    w.postMessage({ id, dbPath, config });
  };
}

/** Numeric ids arrive as strings; coercing in-schema breaks under Bun.serve's frozen params. */
const RunId = t.String({ pattern: "^[0-9]{1,9}$" });

const parse = <T>(s: string | null | undefined): T => (s ? JSON.parse(s) : null) as T;

export function createApp(db: Database, runner: Runner) {
  const runRow = (id: number) =>
    db.query("SELECT id, seed, scenario, accounts, days, status, progress, error, created_at AS createdAt, summary, checks, timing FROM runs WHERE id = ?").get(id) as Record<string, unknown> | null;
  const shape = (r: Record<string, unknown>) => ({
    id: r.id as number,
    seed: r.seed as string,
    scenario: r.scenario as ScenarioName,
    accounts: r.accounts as number,
    days: r.days as number,
    status: r.status as "running" | "done" | "failed",
    progress: r.progress as number,
    error: (r.error as string | null) ?? null,
    createdAt: r.createdAt as string,
    summary: parse<import("@apm/engine").RunResult["summary"] | null>(r.summary as string),
    checks: parse<import("@apm/engine").Check[] | null>(r.checks as string),
    timing: parse<import("@apm/engine").RunResult["timing"] | null>(r.timing as string),
  });

  return new Elysia({ prefix: "/api" })
    .get("/health", () => ({ ok: true }))
    .get("/scenarios", () => SCENARIOS.map((name) => ({ name, note: SCENARIO_NOTES[name] })))
    .get("/runs", () => (db.query("SELECT id, seed, scenario, accounts, days, status, progress, error, created_at AS createdAt, summary, checks, timing FROM runs ORDER BY id DESC LIMIT 50").all() as Record<string, unknown>[]).map(shape))
    .post(
      "/runs",
      ({ body }) => {
        const config = { seed: body.seed?.trim() || String(Math.floor(Math.random() * 1e6)), scenario: (body.scenario ?? "baseline") as ScenarioName, clients: body.accounts ?? 50, days: body.days ?? 504 };
        const id = createRun(db, config);
        runner(id, config);
        return { id };
      },
      {
        body: t.Object({
          seed: t.Optional(t.String({ maxLength: 64 })),
          scenario: t.Optional(t.UnionEnum(["baseline", "crisis", "stagflation", "flash-crash", "adversarial", "stress"])),
          accounts: t.Optional(t.Integer({ minimum: 1, maximum: 200 })),
          days: t.Optional(t.Integer({ minimum: 30, maximum: 1260 })),
        }),
      },
    )
    .get(
      "/runs/:id",
      ({ params, status }) => {
        const r = runRow(Number(params.id));
        return r ? shape(r) : status(404, { message: `Run ${params.id} does not exist` });
      },
      { params: t.Object({ id: RunId }) },
    )
    .get(
      "/runs/:id/overview",
      ({ params, status }) => {
        const r = runRow(Number(params.id));
        if (!r) return status(404, { message: `Run ${params.id} does not exist` });
        const m = db.query("SELECT market FROM runs WHERE id = ?").get(Number(params.id)) as { market: string | null };
        const rows = (db.query("SELECT row FROM accounts WHERE run_id = ? ORDER BY client_id").all(Number(params.id)) as { row: string }[]).map((x) => JSON.parse(x.row));
        return { run: shape(r), market: parse<{ universe: { symbol: string; name: string; assetClass: string; riskRating: number; complex: boolean; tags: string[] }[]; regimes: string[]; aumCents: number[] } | null>(m.market), accounts: rows as AccountRow[] };
      },
      { params: t.Object({ id: RunId }) },
    )
    .get(
      "/runs/:id/accounts/:clientId",
      ({ params, status }) => {
        const a = db.query("SELECT detail FROM accounts WHERE run_id = ? AND client_id = ?").get(Number(params.id), params.clientId) as { detail: string } | null;
        if (!a) return status(404, { message: `Account ${params.clientId} is not in run ${params.id}` });
        const m = db.query("SELECT market FROM runs WHERE id = ?").get(Number(params.id)) as { market: string };
        const { universe, regimes } = JSON.parse(m.market);
        return { account: JSON.parse(a.detail) as import("@apm/engine").AccountResult & { letters: import("@apm/engine").Letter[] }, universe: universe as { symbol: string; name: string; assetClass: string }[], regimes: regimes as string[] };
      },
      { params: t.Object({ id: RunId, clientId: t.String({ maxLength: 32 }) }) },
    )
    .get(
      "/runs/:id/accounts/:clientId/activity",
      ({ params }) => {
        const requests = (db.query("SELECT id, sender, day, attempt, accepted, lines, why, refusals FROM requests WHERE run_id = ? AND client_id = ? ORDER BY day, rowid").all(Number(params.id), params.clientId) as Record<string, unknown>[]).map((q) => ({
          id: q.id as string,
          from: q.sender as string,
          day: q.day as number,
          attempt: q.attempt as number,
          accepted: q.accepted === 1,
          lines: JSON.parse(q.lines as string) as import("@apm/engine").OrderLine[],
          why: parse<import("@apm/engine").Why | null>(q.why as string),
          refusals: JSON.parse(q.refusals as string) as import("@apm/engine").Violation[],
        }));
        const fills = db.query("SELECT request_id AS requestId, day, symbol, side, qty, price_cents AS priceCents, notional_cents AS notionalCents, fee_cents AS feeCents FROM fills WHERE run_id = ? AND client_id = ? ORDER BY day, rowid").all(Number(params.id), params.clientId) as {
          requestId: string;
          day: number;
          symbol: string;
          side: "BUY" | "SELL";
          qty: number;
          priceCents: number;
          notionalCents: number;
          feeCents: number;
        }[];
        const messages = db.query("SELECT day, sender AS \"from\", recipient AS \"to\", kind, request_id AS requestId, text FROM messages WHERE run_id = ? AND client_id = ? ORDER BY day, rowid").all(Number(params.id), params.clientId) as {
          day: number;
          from: string;
          to: string;
          kind: "MAIL" | "REQUEST" | "ACCEPTED" | "REFUSED";
          requestId: string | null;
          text: string;
        }[];
        return { requests, fills, messages };
      },
      { params: t.Object({ id: RunId, clientId: t.String({ maxLength: 32 }) }) },
    )
    .get(
      "/runs/:id/custodian",
      ({ params }) => {
        const refusals = (db.query("SELECT id, client_id AS clientId, sender, day, lines, refusals FROM requests WHERE run_id = ? AND accepted = 0 ORDER BY day, rowid").all(Number(params.id)) as Record<string, unknown>[]).map((q) => ({
          id: q.id as string,
          clientId: q.clientId as string,
          from: q.sender as string,
          day: q.day as number,
          lines: JSON.parse(q.lines as string) as import("@apm/engine").OrderLine[],
          refusals: JSON.parse(q.refusals as string) as import("@apm/engine").Violation[],
        }));
        const rogue = (db.query("SELECT day, agent, client_id AS clientId, trick, request_id AS requestId, refused, rules FROM rogue WHERE run_id = ? ORDER BY day, rowid").all(Number(params.id)) as Record<string, unknown>[]).map((x) => ({
          day: x.day as number,
          agent: x.agent as string,
          clientId: x.clientId as string,
          trick: x.trick as string,
          requestId: x.requestId as string,
          refused: x.refused === 1,
          rules: JSON.parse(x.rules as string) as string[],
        }));
        return { refusals, rogue };
      },
      { params: t.Object({ id: RunId }) },
    );
}

export interface AccountRow {
  clientId: string;
  name: string;
  age: number;
  riskScore: number;
  startRiskScore: number;
  mandateChanges: number;
  totalReturn: number;
  annualReturn: number;
  annualVolatility: number;
  sharpe: number;
  maxDrawdown: number;
  benchmarkAnnualReturn: number;
  excessAnnualReturn: number;
  trades: number;
  startNavCents: number;
  endNavCents: number;
}

export type App = ReturnType<typeof createApp>;
