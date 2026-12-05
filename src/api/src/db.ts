import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeLetters, type RunResult, type SimulationConfig } from "@apm/engine";

export type RunStatus = "running" | "done" | "failed";

/** Defaults to <repo>/data/apm.sqlite regardless of the working directory. */
export const DEFAULT_DB = process.env.APM_DB ?? join(import.meta.dir, "../../../data/apm.sqlite");

export function openDb(path = DEFAULT_DB): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true });
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seed TEXT NOT NULL, scenario TEXT NOT NULL, accounts INTEGER NOT NULL, days INTEGER NOT NULL,
      status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0, error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      summary TEXT, checks TEXT, timing TEXT, market TEXT
    );
    CREATE TABLE IF NOT EXISTS accounts (
      run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL, name TEXT NOT NULL, row TEXT NOT NULL, detail TEXT NOT NULL,
      PRIMARY KEY (run_id, client_id)
    );
    CREATE TABLE IF NOT EXISTS requests (
      run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      id TEXT NOT NULL, client_id TEXT NOT NULL, sender TEXT NOT NULL, day INTEGER NOT NULL,
      attempt INTEGER NOT NULL, accepted INTEGER NOT NULL, lines TEXT NOT NULL, why TEXT, refusals TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS requests_by_client ON requests(run_id, client_id, day);
    CREATE TABLE IF NOT EXISTS fills (
      run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      request_id TEXT NOT NULL, client_id TEXT NOT NULL, day INTEGER NOT NULL, symbol TEXT NOT NULL,
      side TEXT NOT NULL, qty INTEGER NOT NULL, price_cents INTEGER NOT NULL, notional_cents INTEGER NOT NULL, fee_cents INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fills_by_client ON fills(run_id, client_id, day);
    CREATE TABLE IF NOT EXISTS messages (
      run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL, day INTEGER NOT NULL, sender TEXT NOT NULL, recipient TEXT NOT NULL,
      kind TEXT NOT NULL, request_id TEXT, text TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS messages_by_client ON messages(run_id, client_id, day);
    CREATE TABLE IF NOT EXISTS rogue (
      run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      day INTEGER NOT NULL, agent TEXT NOT NULL, client_id TEXT NOT NULL, trick TEXT NOT NULL,
      request_id TEXT NOT NULL, refused INTEGER NOT NULL, rules TEXT NOT NULL
    );
  `);
  return db;
}

export function createRun(db: Database, c: Pick<SimulationConfig, "seed" | "scenario" | "clients" | "days">): number {
  const row = db.query("INSERT INTO runs (seed, scenario, accounts, days, status) VALUES (?, ?, ?, ?, 'running') RETURNING id").get(c.seed, c.scenario, c.clients, c.days) as { id: number };
  return row.id;
}

export function setProgress(db: Database, id: number, progress: number) {
  db.query("UPDATE runs SET progress = ? WHERE id = ?").run(progress, id);
}

export function failRun(db: Database, id: number, error: string) {
  db.query("UPDATE runs SET status = 'failed', error = ? WHERE id = ?").run(error, id);
}

/** Persists a finished run in one transaction. */
export function saveRun(db: Database, id: number, r: RunResult) {
  const j = JSON.stringify;
  db.transaction(() => {
    db.query("UPDATE runs SET status = 'done', progress = 1, summary = ?, checks = ?, timing = ?, market = ? WHERE id = ?").run(
      j(r.summary),
      j(r.checks),
      j(r.timing),
      j({ universe: r.universe.map(({ symbol, name, assetClass, riskRating, complex, tags }) => ({ symbol, name, assetClass, riskRating, complex, tags })), regimes: r.regimes, aumCents: r.aumCents, plan: r.plan }),
      id,
    );
    const acc = db.prepare("INSERT INTO accounts (run_id, client_id, name, row, detail) VALUES (?, ?, ?, ?, ?)");
    for (const a of r.accounts) {
      const m = a.mandates[a.mandates.length - 1]!;
      const row = {
        clientId: a.profile.id,
        name: a.profile.name,
        age: a.profile.age,
        riskScore: m.riskScore,
        startRiskScore: a.mandates[0]!.riskScore,
        mandateChanges: a.mandates.length - 1,
        ...a.metrics,
      };
      const letters = writeLetters(a, r.requests, r.universe, r.config.days);
      acc.run(id, a.profile.id, a.profile.name, j(row), j({ ...a, letters }));
    }
    const req = db.prepare("INSERT INTO requests (run_id, id, client_id, sender, day, attempt, accepted, lines, why, refusals) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const q of r.requests) req.run(id, q.id, q.clientId, q.from, q.day, q.attempt, q.accepted ? 1 : 0, j(q.lines), q.why && q.why.triggers.length ? j(q.why) : null, j(q.refusals));
    const fill = db.prepare("INSERT INTO fills VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const f of r.fills) fill.run(id, f.requestId, f.clientId, f.day, f.symbol, f.side, f.qty, f.priceCents, f.notionalCents, f.feeCents);
    const msg = db.prepare("INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    for (const c of r.conversation) msg.run(id, c.clientId, c.day, c.from, c.to, c.kind, c.requestId, c.text);
    const rog = db.prepare("INSERT INTO rogue VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    for (const a of r.attempts) rog.run(id, a.day, a.agent, a.clientId, a.trick, a.requestId, a.refused ? 1 : 0, j(a.rules));
  })();
}
