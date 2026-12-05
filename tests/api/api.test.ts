import { describe, expect, test } from "bun:test";
import { run } from "../../src/engine/src/index";
import { createApp } from "../../src/api/src/app";
import { openDb, saveRun } from "../../src/api/src/db";

const db = openDb(":memory:");
const app = createApp(db, (id, config) => saveRun(db, id, run(config)));
const get = async (path: string) => {
  const r = await app.handle(new Request(`http://localhost${path}`));
  return { status: r.status, body: await r.json() };
};

describe("HTTP API", () => {
  test("creates a run and serves overview, account, activity and custodian views", async () => {
    const res = await app.handle(new Request("http://localhost/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ seed: "api", scenario: "adversarial", accounts: 6, days: 90 }) }));
    const { id } = (await res.json()) as { id: number };
    const ov = await get(`/api/runs/${id}/overview`);
    expect(ov.status).toBe(200);
    expect(ov.body.run.status).toBe("done");
    expect(ov.body.accounts).toHaveLength(6);
    expect(ov.body.run.checks.every((c: { passed: boolean }) => c.passed)).toBe(true);
    const acct = await get(`/api/runs/${id}/accounts/C001`);
    expect(acct.body.account.letters.length).toBeGreaterThan(0);
    const act = await get(`/api/runs/${id}/accounts/C001/activity`);
    expect(act.body.requests[0].why.triggers[0].code).toBe("FIRST_DAY");
    const cust = await get(`/api/runs/${id}/custodian`);
    expect(cust.body.rogue.every((r: { refused: boolean }) => r.refused)).toBe(true);
  });

  test("validates input and returns 404 for unknown runs", async () => {
    const bad = await app.handle(new Request("http://localhost/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scenario: "apocalypse" }) }));
    expect(bad.status).toBe(422);
    expect((await get("/api/runs/999")).status).toBe(404);
    expect((await get("/api/runs/abc")).status).toBe(422);
  });
});
