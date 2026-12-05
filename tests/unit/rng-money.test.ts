import { describe, expect, test } from "bun:test";
import { dailyInterest, execPrice, feeCents, Rng } from "../../src/engine/src/index";

describe("seeded RNG", () => {
  test("same seed gives the same stream; different seed differs", () => {
    const a = new Rng("s"), b = new Rng("s"), c = new Rng("t");
    const xs = Array.from({ length: 50 }, () => a.next());
    expect(Array.from({ length: 50 }, () => b.next())).toEqual(xs);
    expect(Array.from({ length: 50 }, () => c.next())).not.toEqual(xs);
  });

  test("forks are independent of how much the parent was used", () => {
    const a = new Rng("p"), b = new Rng("p");
    for (let i = 0; i < 1000; i++) b.next();
    expect(a.fork("x").next()).toBe(b.fork("x").next());
  });

  test("normal and Student-t have roughly unit variance; t has fatter tails", () => {
    const r = new Rng("moments");
    const n = 40_000;
    const z = Array.from({ length: n }, () => r.normal());
    const t = Array.from({ length: n }, () => r.studentT(5));
    const v = (xs: number[]) => xs.reduce((a, x) => a + x * x, 0) / xs.length;
    const kurt = (xs: number[]) => xs.reduce((a, x) => a + x ** 4, 0) / xs.length / v(xs) ** 2;
    expect(v(z)).toBeCloseTo(1, 1);
    expect(v(t)).toBeGreaterThan(0.85);
    expect(v(t)).toBeLessThan(1.15);
    expect(kurt(t)).toBeGreaterThan(kurt(z) + 1);
  });
});

describe("integer-cent money", () => {
  test("fees round up, never negative, always integer", () => {
    const r = new Rng("fees");
    for (let i = 0; i < 5000; i++) {
      const notional = r.int(0, 10_000_000_00);
      const fee = feeCents(notional, 5);
      expect(Number.isSafeInteger(fee)).toBe(true);
      expect(fee).toBeGreaterThanOrEqual((notional * 5) / 10_000);
      expect(fee - (notional * 5) / 10_000).toBeLessThan(1);
    }
    expect(feeCents(0, 5)).toBe(0);
    expect(feeCents(1, 5)).toBe(1);
  });

  test("slippage always works against the client and stays in cents", () => {
    for (const close of [1, 2, 99, 10_000, 123_457]) {
      expect(execPrice(close, "BUY", 5)).toBeGreaterThanOrEqual(close);
      expect(execPrice(close, "SELL", 5)).toBeLessThanOrEqual(close);
      expect(execPrice(close, "SELL", 5)).toBeGreaterThanOrEqual(1);
    }
  });

  test("interest rounds down and is zero on a non-positive balance", () => {
    expect(dailyInterest(100_000_00, 0.03)).toBe(Math.floor((100_000_00 * 0.03) / 252));
    expect(dailyInterest(-5, 0.03)).toBe(0);
    expect(dailyInterest(1, 0.03)).toBe(0);
  });
});
