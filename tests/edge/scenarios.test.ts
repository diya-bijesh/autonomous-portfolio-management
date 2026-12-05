import { describe, expect, test } from "bun:test";
import { run } from "../../src/engine/src/index";
import { profile } from "../helpers";

const allPassed = (r: ReturnType<typeof run>) => r.checks.filter((c) => !c.passed).map((c) => `${c.name}: ${c.detail}`);

describe("edge cases", () => {
  test("a tiny $2,000 account with whole shares stays compliant", () => {
    const r = run({ seed: "tiny", days: 150, clientProfiles: [profile({ id: "T", initialCapitalCents: 2_000_00, monthlyFlowCents: 50_00 })] });
    expect(allPassed(r)).toEqual([]);
  });

  test("a large monthly withdrawal is funded by selling, never by overdraft", () => {
    const r = run({ seed: "drain", days: 260, clientProfiles: [profile({ id: "T", monthlyFlowCents: -60_000_00 })] });
    expect(allPassed(r)).toEqual([]);
    expect(r.ledger.filter((e) => e.kind === "WITHDRAWAL").length).toBeGreaterThan(5);
  });

  test("a mandate downgrade liquidates newly unsuitable holdings the same day", () => {
    const r = run({ seed: "downgrade", days: 260, clients: 40 });
    expect(allPassed(r)).toEqual([]);
    const changed = r.accounts.filter((a) => a.mandates.length > 1);
    expect(changed.length).toBeGreaterThan(0);
    for (const a of changed) {
      for (const m of a.mandates.slice(1)) {
        const day = m.effectiveDay;
        const held = new Map<string, number>();
        for (const e of r.ledger) if (e.clientId === a.profile.id && e.day <= day && e.symbol && e.qty) held.set(e.symbol, (held.get(e.symbol) ?? 0) + e.qty);
        for (const [sym, q] of held) if (q > 0) expect(m.eligible).toContain(sym);
      }
    }
  }, 60_000);

  test("the shortest possible run (2 days) works", () => {
    expect(allPassed(run({ seed: "short", days: 2, clients: 5 }))).toEqual([]);
  });

  test("rejects nonsense configuration", () => {
    expect(() => run({ days: 1 })).toThrow();
  });
});
