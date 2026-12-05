/** Small dense linear algebra helpers (n ≤ ~50), allocation-light. */
export type Vec = number[];
export type Mat = number[][];

export function zeros(n: number): Vec {
  return new Array<number>(n).fill(0);
}

export function matrix(n: number, m = n): Mat {
  return Array.from({ length: n }, () => zeros(m));
}

export function dot(a: Vec, b: Vec): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

export function matVec(A: Mat, x: Vec, out: Vec = zeros(A.length)): Vec {
  for (let i = 0; i < A.length; i++) {
    const row = A[i]!;
    let s = 0;
    for (let j = 0; j < row.length; j++) s += row[j]! * x[j]!;
    out[i] = s;
  }
  return out;
}

export function quadForm(A: Mat, x: Vec): number {
  let s = 0;
  for (let i = 0; i < A.length; i++) {
    const row = A[i]!;
    let r = 0;
    for (let j = 0; j < row.length; j++) r += row[j]! * x[j]!;
    s += x[i]! * r;
  }
  return s;
}

/** Largest eigenvalue of a symmetric PSD matrix by power iteration. */
export function maxEigen(A: Mat, iters = 40): number {
  const n = A.length;
  if (n === 0) return 0;
  let v = new Array<number>(n).fill(1 / Math.sqrt(n));
  let lambda = 0;
  const w = zeros(n);
  for (let k = 0; k < iters; k++) {
    matVec(A, v, w);
    const norm = Math.sqrt(dot(w, w));
    if (norm < 1e-18) return 0;
    lambda = norm;
    v = w.map((x) => x / norm);
  }
  return lambda;
}

/** Cholesky factor L (A = L Lᵀ). Throws if A is not positive definite. */
export function cholesky(A: Mat): Mat {
  const n = A.length;
  const L = matrix(n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i]![j]!;
      for (let k = 0; k < j; k++) s -= L[i]![k]! * L[j]![k]!;
      if (i === j) {
        if (s <= 0) throw new Error("matrix is not positive definite");
        L[i]![i] = Math.sqrt(s);
      } else {
        L[i]![j] = s / L[j]![j]!;
      }
    }
  }
  return L;
}

/**
 * Ledoit–Wolf shrinkage of the sample covariance toward its diagonal.
 * X is T×n (rows = observations). Returns the shrunk covariance and the
 * shrinkage intensity δ ∈ [0,1].
 */
export function ledoitWolfDiagonal(X: Mat): { cov: Mat; shrinkage: number } {
  const T = X.length;
  const n = T > 0 ? X[0]!.length : 0;
  const mean = zeros(n);
  for (const row of X) for (let j = 0; j < n; j++) mean[j]! += row[j]! / T;
  const Y = X.map((row) => row.map((x, j) => x - mean[j]!));
  const S = matrix(n);
  for (const y of Y) {
    for (let i = 0; i < n; i++) {
      const yi = y[i]!;
      const Si = S[i]!;
      for (let j = i; j < n; j++) Si[j]! += (yi * y[j]!) / T;
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) S[i]![j] = S[j]![i]!;
  // π: sum of asymptotic variances of off-diagonal entries; γ: squared distance to target.
  let pi = 0;
  let gamma = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      let v = 0;
      const sij = S[i]![j]!;
      for (const y of Y) {
        const d = y[i]! * y[j]! - sij;
        v += d * d;
      }
      pi += v / T / T;
      gamma += sij * sij;
    }
  }
  const shrinkage = gamma <= 1e-30 ? 1 : Math.min(1, Math.max(0, pi / gamma));
  const cov = S.map((row, i) => row.map((s, j) => (i === j ? s : (1 - shrinkage) * s)));
  return { cov, shrinkage };
}
