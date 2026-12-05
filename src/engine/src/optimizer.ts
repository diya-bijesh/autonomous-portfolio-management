import { dot, matVec, maxEigen, quadForm, zeros, type Mat, type Vec } from "./linalg";

/**
 * Constrained mean–variance optimiser.
 *
 *   maximise   μᵀw − (λ/2)·wᵀΣw − (κ/2)·‖w − w₀‖²
 *   subject to Σw = 1, lo ≤ w ≤ hi, L_g ≤ Σ_{i∈g} w_i ≤ U_g, √(wᵀΣw) ≤ σ_cap
 *
 * The inner problem (fixed λ) is solved with FISTA (accelerated projected
 * gradient). Projection onto {box ∩ budget ∩ group bands} uses Dykstra's
 * alternating projections inside the loop and an exact KKT projection
 * (nested bisection on the budget and group multipliers) on the final
 * iterate, so the returned weights satisfy every linear constraint to 1e-12.
 * The volatility cap is enforced by bisecting λ upward in log-space.
 * Groups must partition the indices.
 */
export interface Group {
  idx: number[];
  lo: number;
  hi: number;
}

export interface Problem {
  mu: Vec;
  cov: Mat;
  lo: Vec;
  hi: Vec;
  groups: Group[];
  w0: Vec;
  volCap: number;
  /** Starting risk aversion; increased only if the vol cap binds. */
  lambda: number;
  kappa: number;
}

export interface Solution {
  w: Vec;
  vol: number;
  expectedReturn: number;
  lambda: number;
  volCapBinding: boolean;
  /** False when even the minimum-variance feasible portfolio exceeds the cap. */
  volCapAttainable: boolean;
  iterations: number;
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);

function effectiveGroups(lo: Vec, hi: Vec, groups: Group[]): Group[] {
  return groups.map((g) => {
    let slo = 0;
    let shi = 0;
    for (const i of g.idx) {
      slo += lo[i]!;
      shi += hi[i]!;
    }
    const L = Math.max(g.lo, slo);
    const U = Math.min(g.hi, shi);
    return { idx: g.idx, lo: Math.min(L, U), hi: U };
  });
}

function groupSum(v: Vec, lo: Vec, hi: Vec, idx: number[], t: number): number {
  let s = 0;
  for (const i of idx) s += clamp(v[i]! - t, lo[i]!, hi[i]!);
  return s;
}

function bisect(f: (t: number) => number, target: number, a: number, b: number, iters: number): number {
  // f is non-increasing on [a, b].
  for (let k = 0; k < iters; k++) {
    const m = 0.5 * (a + b);
    if (f(m) > target) a = m;
    else b = m;
  }
  return 0.5 * (a + b);
}

/** Exact Euclidean projection onto box ∩ {Σw = 1} ∩ group bands (groups partition indices). */
export function projectExact(v: Vec, lo: Vec, hi: Vec, groups: Group[], iters = 64): Vec {
  const G = effectiveGroups(lo, hi, groups);
  let tMin = Infinity;
  let tMax = -Infinity;
  for (let i = 0; i < v.length; i++) {
    tMin = Math.min(tMin, v[i]! - hi[i]!);
    tMax = Math.max(tMax, v[i]! - lo[i]!);
  }
  tMin -= 1;
  tMax += 1;
  const groupShift = (g: Group, theta: number): number => {
    const s = groupSum(v, lo, hi, g.idx, theta);
    if (s > g.hi + 1e-15) return bisect((t) => groupSum(v, lo, hi, g.idx, t), g.hi, theta, tMax, iters);
    if (s < g.lo - 1e-15) return bisect((t) => groupSum(v, lo, hi, g.idx, t), g.lo, tMin, theta, iters);
    return theta;
  };
  const total = (theta: number) => {
    let s = 0;
    for (const g of G) s += groupSum(v, lo, hi, g.idx, groupShift(g, theta));
    return s;
  };
  const theta = bisect(total, 1, tMin, tMax, iters);
  const w = zeros(v.length);
  for (const g of G) {
    const t = groupShift(g, theta);
    for (const i of g.idx) w[i] = clamp(v[i]! - t, lo[i]!, hi[i]!);
  }
  return w;
}

/** Approximate projection by Dykstra's algorithm (cheap; used inside the FISTA loop). */
function projectDykstra(v: Vec, lo: Vec, hi: Vec, G: Group[], cycles: number): Vec {
  const n = v.length;
  const sets = 2 + 2 * G.length;
  const inc: Vec[] = Array.from({ length: sets }, () => zeros(n));
  let x = v.slice();
  const y = zeros(n);
  for (let c = 0; c < cycles; c++) {
    for (let k = 0; k < sets; k++) {
      const p = inc[k]!;
      for (let i = 0; i < n; i++) y[i] = x[i]! + p[i]!;
      const nx = y.slice();
      if (k === 0) {
        for (let i = 0; i < n; i++) nx[i] = clamp(y[i]!, lo[i]!, hi[i]!);
      } else if (k === 1) {
        let s = 0;
        for (let i = 0; i < n; i++) s += y[i]!;
        const d = (s - 1) / n;
        for (let i = 0; i < n; i++) nx[i] = y[i]! - d;
      } else {
        const g = G[(k - 2) >> 1]!;
        const upper = ((k - 2) & 1) === 0;
        let s = 0;
        for (const i of g.idx) s += y[i]!;
        const viol = upper ? s - g.hi : g.lo - s;
        if (viol > 0) {
          const d = (upper ? viol : -viol) / g.idx.length;
          for (const i of g.idx) nx[i] = y[i]! - d;
        }
      }
      for (let i = 0; i < n; i++) p[i] = y[i]! - nx[i]!;
      x = nx;
    }
  }
  return x;
}

function solveFixedLambda(p: Problem, lambda: number, start: Vec, lmax: number, G: Group[]): { w: Vec; iters: number } {
  const n = p.mu.length;
  const lip = lambda * lmax + p.kappa + 1e-12;
  const step = 1 / lip;
  let w = start.slice();
  let y = start.slice();
  let t = 1;
  const grad = zeros(n);
  const z = zeros(n);
  let k = 0;
  for (; k < 120; k++) {
    matVec(p.cov, y, grad);
    for (let i = 0; i < n; i++) z[i] = y[i]! - step * (-p.mu[i]! + lambda * grad[i]! + p.kappa * (y[i]! - p.w0[i]!));
    const wn = projectDykstra(z, p.lo, p.hi, G, 8);
    const tn = 0.5 * (1 + Math.sqrt(1 + 4 * t * t));
    let delta = 0;
    for (let i = 0; i < n; i++) {
      const d = wn[i]! - w[i]!;
      delta = Math.max(delta, Math.abs(d));
      y[i] = wn[i]! + ((t - 1) / tn) * d;
    }
    w = wn;
    t = tn;
    if (delta < 1e-7) break;
  }
  return { w: projectExact(w, p.lo, p.hi, p.groups), iters: k + 1 };
}

const volOf = (cov: Mat, w: Vec) => Math.sqrt(Math.max(0, quadForm(cov, w)));

export function optimize(p: Problem): Solution {
  const G = effectiveGroups(p.lo, p.hi, p.groups);
  const lmax = maxEigen(p.cov);
  let start = projectExact(p.w0, p.lo, p.hi, p.groups);
  let iterations = 0;

  const run = (lambda: number) => {
    const r = solveFixedLambda(p, lambda, start, lmax, G);
    iterations += r.iters;
    start = r.w;
    return r.w;
  };

  let lambda = p.lambda;
  let w = run(lambda);
  let vol = volOf(p.cov, w);
  let binding = false;
  let attainable = true;

  if (vol > p.volCap) {
    binding = true;
    // Bracket: grow λ geometrically until the cap is met (or give up at λ = 1e6).
    let loL = lambda;
    let hiL = lambda;
    let best: Vec | null = null;
    while (hiL < 1e6) {
      hiL *= 8;
      const cand = run(hiL);
      if (volOf(p.cov, cand) <= p.volCap) {
        best = cand;
        break;
      }
      loL = hiL;
    }
    if (!best) {
      attainable = false;
      best = run(1e6);
    } else {
      // Bisect in log-space, always keeping a feasible (vol ≤ cap) incumbent.
      for (let k = 0; k < 8; k++) {
        const mid = Math.sqrt(loL * hiL);
        const cand = run(mid);
        if (volOf(p.cov, cand) <= p.volCap) {
          hiL = mid;
          best = cand;
        } else loL = mid;
      }
    }
    lambda = hiL;
    w = best;
    vol = volOf(p.cov, w);
  }
  return { w, vol, expectedReturn: dot(p.mu, w), lambda, volCapBinding: binding, volCapAttainable: attainable, iterations };
}
