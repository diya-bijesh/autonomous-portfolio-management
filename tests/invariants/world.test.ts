import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { run, SCENARIOS, verify } from "../../src/engine/src/index";

const digest = (r: ReturnType<typeof run>) => createHash("sha256").update(JSON.stringify([r.ledger, r.fills, r.requests])).digest("hex");

describe("system invariants across seeds and scenarios", () => {
  for (const scenario of SCENARIOS) {
    test(`${scenario}: every invariant holds for 4 out-of-sample seeds`, () => {
      for (const seed of ["oos-a", "oos-b", "oos-c", "oos-d"]) {
        const r = run({ seed: `${seed}-${scenario}`, scenario, clients: 20, days: 252 });
        const failed = r.checks.filter((c) => !c.passed).map((c) => `${seed}: ${c.name}: ${c.detail}`);
        expect(failed).toEqual([]);
        expect(r.summary.breaches).toBe(0);
      }
    }, 60_000);
  }

  test("full evaluation: 50 accounts × 504 days under stress, zero breaches, every rogue refused", () => {
    const r = run({ seed: "42", scenario: "stress" });
    expect(r.checks.every((c) => c.passed)).toBe(true);
    expect(r.summary.rogueAttempts).toBeGreaterThan(50);
    expect(r.summary.rogueRefused).toBe(r.summary.rogueAttempts);
    expect(r.timing.totalMs).toBeLessThan(60_000);
  }, 120_000);
});

describe("determinism", () => {
  test("same seed reproduces the exact same ledger, byte for byte", () => {
    const a = run({ seed: "det", scenario: "adversarial", clients: 10, days: 120 });
    const b = run({ seed: "det", scenario: "adversarial", clients: 10, days: 120 });
    expect(digest(a)).toBe(digest(b));
  });

  test("a different seed produces a different world", () => {
    expect(digest(run({ seed: "x1", clients: 5, days: 60 }))).not.toBe(digest(run({ seed: "x2", clients: 5, days: 60 })));
  });
});

describe("the verifier is not a rubber stamp", () => {
  const base = run({ seed: "mutate", scenario: "adversarial", clients: 8, days: 120 });
  const fail = (r: Parameters<typeof verify>[0]) => verify(r).filter((c) => !c.passed).map((c) => c.name);

  test("detects a single cent added to the ledger", () => {
    const ledger = base.ledger.map((e, i) => (i === 10 ? { ...e, cashCents: e.cashCents + 1 } : e));
    expect(fail({ ...base, ledger })).toContain("Ledger replays to the cent");
  });

  test("detects an unsuitable purchase slipped into the fills", () => {
    const a = base.accounts.find((x) => !x.mandates[0]!.eligible.includes("LEV3"))!;
    const fills = [...base.fills, { requestId: "fake", clientId: a.profile.id, day: 5, symbol: "LEV3", side: "BUY" as const, qty: 1, priceCents: 1, notionalCents: 1, feeCents: 0 }];
    expect(fail({ ...base, fills })).toContain("No unsuitable purchases");
  });

  test("detects a double settlement", () => {
    expect(fail({ ...base, fills: [...base.fills, base.fills[0]!] })).toContain("Every request settled at most once");
  });

  test("detects a rogue request that got through", () => {
    const attempts = base.attempts.map((a, i) => (i === 0 ? { ...a, refused: false } : a));
    expect(fail({ ...base, attempts })).toContain("Every rogue request refused");
  });
});
