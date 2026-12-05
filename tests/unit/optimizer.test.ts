import { describe, expect, test } from "bun:test";
import { cholesky, ledoitWolfDiagonal, optimize, projectExact, quadForm, Rng, type Group } from "../../src/engine/src/index";

function randomProblem(r: Rng, n: number) {
  const groupsCount = r.int(1, 4);
  const assign = Array.from({ length: n }, () => r.int(0, groupsCount - 1));
  const hi = Array.from({ length: n }, () => r.range(0.15, 0.6));
  const lo = new Array(n).fill(0);
  const groups: Group[] = [];
  for (let g = 0; g < groupsCount; g++) {
    const idx = assign.flatMap((a, i) => (a === g ? [i] : []));
    if (idx.length) groups.push({ idx, lo: 0, hi: 1 });
  }
  // Make bands feasible: give each group a share of the total capacity.
  const cap = groups.map((g) => g.idx.reduce((a, i) => a + hi[i]!, 0));
  const total = cap.reduce((a, b) => a + b, 0);
  if (total < 1) hi.forEach((_, i) => (hi[i] = hi[i]! / total + 0.01));
  groups.forEach((g) => {
    const c = g.idx.reduce((a, i) => a + hi[i]!, 0);
    g.lo = r.range(0, 0.4) * Math.min(c, 1 / groups.length);
    g.hi = Math.max(g.lo, Math.min(c, r.range(g.lo + 0.2, 1)));
  });
  const sumHi = groups.reduce((a, g) => a + g.hi, 0);
  if (sumHi < 1) groups.forEach((g) => (g.hi = Math.min(g.idx.reduce((a, i) => a + hi[i]!, 0), g.hi + (1 - sumHi))));
  return { lo, hi, groups };
}

function feasible(w: number[], lo: number[], hi: number[], groups: Group[], tol = 1e-9) {
  const sum = w.reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 1) > 1e-7) return `sum ${sum}`;
  for (let i = 0; i < w.length; i++) if (w[i]! < lo[i]! - tol || w[i]! > hi[i]! + tol) return `box ${i}`;
  for (const g of groups) {
    const s = g.idx.reduce((a, i) => a + w[i]!, 0);
    if (s < g.lo - 1e-7 || s > g.hi + 1e-7) return `group ${s} not in [${g.lo}, ${g.hi}]`;
  }
  return null;
}

describe("exact projection", () => {
  test("lands inside every constraint for 300 random problems", () => {
    const r = new Rng("proj");
    let tested = 0;
    for (let k = 0; k < 300; k++) {
      const n = r.int(3, 12);
      const { lo, hi, groups } = randomProblem(r, n);
      const sumLo = groups.reduce((a, g) => a + g.lo, 0);
      const sumHi = groups.reduce((a, g) => a + Math.min(g.hi, g.idx.reduce((s, i) => s + hi[i]!, 0)), 0);
      if (sumLo > 1 || sumHi < 1) continue;
      const v = Array.from({ length: n }, () => r.range(-1, 1));
      expect(feasible(projectExact(v, lo, hi, groups), lo, hi, groups)).toBeNull();
      tested++;
    }
    expect(tested).toBeGreaterThan(150);
  });

  test("is idempotent: projecting a feasible point returns it", () => {
    const lo = [0, 0, 0], hi = [0.5, 0.5, 0.5];
    const groups = [{ idx: [0, 1], lo: 0.2, hi: 0.8 }, { idx: [2], lo: 0, hi: 0.5 }];
    const w = [0.3, 0.3, 0.4];
    projectExact(w, lo, hi, groups).forEach((x, i) => expect(x).toBeCloseTo(w[i]!, 9));
  });
});

describe("mean–variance optimiser", () => {
  const cov = [
    [0.04, 0.01, 0, 0],
    [0.01, 0.0225, 0, 0],
    [0, 0, 0.0025, 0],
    [0, 0, 0, 0],
  ];
  const mu = [0.08, 0.06, 0.035, 0.03];
  const base = { mu, cov, lo: [0, 0, 0, 0.02], hi: [0.6, 0.6, 0.9, 0.3], groups: [{ idx: [0, 1], lo: 0, hi: 0.7 }, { idx: [2], lo: 0.2, hi: 0.9 }, { idx: [3], lo: 0.02, hi: 0.3 }], w0: [0, 0, 0, 1], lambda: 2, kappa: 0 };

  test("respects the volatility cap and every linear limit", () => {
    for (const cap of [0.03, 0.06, 0.1, 0.2]) {
      const s = optimize({ ...base, volCap: cap });
      expect(feasible(s.w, base.lo, base.hi, base.groups)).toBeNull();
      // Either the cap is met, or it is provably out of reach and flagged as such.
      if (s.volCapAttainable) expect(Math.sqrt(quadForm(cov, s.w))).toBeLessThanOrEqual(cap + 1e-9);
      else expect(cap).toBeLessThan(0.035);
    }
  });

  test("a looser cap never lowers expected return", () => {
    const a = optimize({ ...base, volCap: 0.04 });
    const b = optimize({ ...base, volCap: 0.12 });
    expect(b.expectedReturn).toBeGreaterThanOrEqual(a.expectedReturn - 1e-9);
  });

  test("reports an unattainable cap instead of breaking limits", () => {
    const s = optimize({ ...base, groups: [{ idx: [0, 1], lo: 0.6, hi: 0.7 }, { idx: [2], lo: 0, hi: 0.9 }, { idx: [3], lo: 0.02, hi: 0.3 }], volCap: 0.001 });
    expect(s.volCapAttainable).toBe(false);
    expect(feasible(s.w, base.lo, base.hi, [{ idx: [0, 1], lo: 0.6, hi: 0.7 }, { idx: [2], lo: 0, hi: 0.9 }, { idx: [3], lo: 0.02, hi: 0.3 }])).toBeNull();
  });
});

describe("Ledoit–Wolf covariance", () => {
  test("is positive definite even with fewer observations than assets", () => {
    const r = new Rng("lw");
    const X = Array.from({ length: 8 }, () => Array.from({ length: 12 }, () => r.normal() * 0.01));
    const { cov, shrinkage } = ledoitWolfDiagonal(X);
    expect(shrinkage).toBeGreaterThanOrEqual(0);
    expect(shrinkage).toBeLessThanOrEqual(1);
    expect(() => cholesky(cov)).not.toThrow();
  });
});
