import { describe, expect, test } from "bun:test";
import { applyOrders, effectiveRiskScore, evaluateLimits, generateClients, mandateIssues, Rng, unsuitableReason, buildMandate } from "../../src/engine/src/index";
import { mandate, prices, profile, universe } from "../helpers";

const cost = { commissionBps: 5, slippageBps: 5 };

describe("suitability and mandates", () => {
  test("every generated client gets a feasible mandate (1,000 random profiles)", () => {
    for (const p of generateClients(new Rng("kyc"), 1000)) expect(mandateIssues(buildMandate(p, universe), universe)).toEqual([]);
  });

  test("risk score is the lower of willingness and capacity", () => {
    expect(effectiveRiskScore(profile({ riskTolerance: 5, horizonYears: 2 }))).toBe(2);
    expect(effectiveRiskScore(profile({ riskTolerance: 2, horizonYears: 30 }))).toBe(2);
    expect(effectiveRiskScore(profile({ riskTolerance: 5, horizonYears: 30, liquidityNeed: "HIGH" }))).toBe(4);
  });

  test("higher risk score never tightens equity or volatility limits", () => {
    for (let s = 1; s < 5; s++) {
      const a = mandate({ riskTolerance: s as 1 }), b = mandate({ riskTolerance: (s + 1) as 2 });
      expect(b.classBounds.EQUITY.max).toBeGreaterThanOrEqual(a.classBounds.EQUITY.max);
      expect(b.maxVolatility).toBeGreaterThan(a.maxVolatility);
    }
  });

  test("complex products need an adventurous expert", () => {
    const lev = universe.find((u) => u.complex)!;
    expect(unsuitableReason(lev, mandate({ riskTolerance: 5, knowledge: "INFORMED" }))).not.toBeNull();
    expect(unsuitableReason(lev, mandate({ riskTolerance: 5, knowledge: "EXPERT" }))).toBeNull();
  });

  test("exclusions remove tagged instruments", () => {
    const m = mandate({ exclusions: ["fossil"] });
    expect(m.eligible).not.toContain("ENGY");
  });

  test("a client who excludes almost everything still gets a feasible, documented mandate", () => {
    const tagged = universe.map((u) => ({ ...u, tags: u.assetClass === "EQUITY" ? ["x"] : u.tags }));
    const m = buildMandate(profile({ riskTolerance: 5, exclusions: ["x"] }), tagged);
    expect(mandateIssues(m, tagged)).toEqual([]);
    expect(m.relaxations.length).toBeGreaterThan(0);
  });
});

describe("rulebook", () => {
  const m = mandate();
  test("an all-cash account breaches the cash ceiling and class minimums", () => {
    const v = evaluateLimits({ cash: 1_000_000, positions: new Map() }, prices, m, universe);
    expect(v.some((x) => x.rule === "CASH_LIMIT")).toBe(true);
  });

  test("short sale, overdraft, unsuitable buy and junk orders are each caught", () => {
    const acct = { cash: 100_000, positions: new Map([["GOVT", 5]]) };
    const lev = universe.find((u) => u.complex)!.symbol;
    const rules = (lines: Parameters<typeof applyOrders>[1]) => applyOrders(acct, lines, prices, m, universe, cost).violations.map((v) => v.rule);
    expect(rules([{ symbol: "GOVT", side: "SELL", qty: 6 }])).toContain("NO_SHORT");
    expect(rules([{ symbol: "LCAP", side: "BUY", qty: 1000 }])).toContain("NO_OVERDRAFT");
    expect(rules([{ symbol: lev, side: "BUY", qty: 1 }])).toContain("SUITABILITY");
    expect(rules([{ symbol: "NOPE", side: "BUY", qty: 1 }])).toContain("MALFORMED");
    expect(rules([{ symbol: "GOVT", side: "BUY", qty: 0.5 }])).toContain("MALFORMED");
  });

  test("applying orders never mutates the input account", () => {
    const acct = { cash: 100_000, positions: new Map([["GOVT", 5]]) };
    applyOrders(acct, [{ symbol: "GOVT", side: "SELL", qty: 5 }], prices, m, universe, cost);
    expect(acct.cash).toBe(100_000);
    expect(acct.positions.get("GOVT")).toBe(5);
  });
});
