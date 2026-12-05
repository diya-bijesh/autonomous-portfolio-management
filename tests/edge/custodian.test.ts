import { describe, expect, test } from "bun:test";
import { AccountAgent, Custodian, Rng, type Request } from "../../src/engine/src/index";
import { prices, profile, universe } from "../helpers";

const cost = { commissionBps: 5, slippageBps: 5 };

function setup(over = {}) {
  const c = new Custodian(universe, cost, 0.03, new Rng("cust"));
  const token = c.open(profile(over), []);
  const other = c.open(profile({ id: "T2" }), []);
  c.openDay(0, prices);
  return { c, token, other };
}

const why = { triggers: [], before: {}, after: {}, expectedReturn: 0, expectedVolatility: 0, volatilityBudget: 0, hold: { expectedReturn: 0, expectedVolatility: 0, problems: [] }, turnover: 0, margin: 0 } as unknown as Request["why"];
const req = (over: Partial<Request>): Request => ({ id: "r1", from: "agent:T1", token: "", clientId: "T1", day: 0, lines: [{ symbol: "GOVT", side: "BUY", qty: 1 }], why, attempt: 0, ...over });

describe("custodian", () => {
  test("refuses a request without the account's token", () => {
    const { c, other } = setup();
    const r = c.handle(req({ token: other }));
    expect(r.accepted).toBe(false);
    expect(r.refusals.map((x) => x.rule)).toContain("IDENTITY");
  });

  test("a request id is honoured at most once, even after acceptance", () => {
    const { c, token } = setup();
    const agent = new AccountAgent("T1", token, universe, 0.03, cost);
    const { Bulletin, generateMarket, planScenario } = require("../../src/engine/src/index");
    const m = generateMarket(new Rng("m"), 10, planScenario("baseline", 10, new Rng("p")));
    const first = agent.think(c.statement("T1"), () => new Bulletin(m, 0.03).at(0))!;
    expect(c.handle(first).accepted).toBe(true);
    const again = c.handle(first);
    expect(again.accepted).toBe(false);
    expect(again.refusals.map((x) => x.rule)).toContain("DUPLICATE_REQUEST");
    expect(c.fills.filter((f) => f.requestId === first.id).length).toBe(first.lines.length);
  });

  test("a refused request leaves the books untouched", () => {
    const { c, token } = setup();
    const before = c.statement("T1");
    const r = c.handle(req({ token, lines: [{ symbol: "LCAP", side: "BUY", qty: 10_000_000 }] }));
    expect(r.accepted).toBe(false);
    const after = c.statement("T1");
    expect(after.account.cash).toBe(before.account.cash);
    expect(c.ledger.filter((e) => e.kind === "BUY")).toHaveLength(0);
  });

  test("stale or empty requests are refused", () => {
    const { c, token } = setup();
    expect(c.handle(req({ token, id: "a", day: 3 })).refusals.map((x) => x.rule)).toContain("MALFORMED");
    expect(c.handle(req({ token, id: "b", lines: [] })).refusals.map((x) => x.rule)).toContain("MALFORMED");
  });

  test("statements are read-only copies", () => {
    const { c } = setup();
    const st = c.statement("T1");
    expect(() => ((st as { nav: number }).nav = 0)).toThrow();
    (st.account.positions as Map<string, number>).set("GOVT", 1_000_000);
    expect(c.statement("T1").account.positions.get("GOVT")).toBeUndefined();
  });
});
