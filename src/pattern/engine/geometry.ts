// 2D helpers for the pattern engine. Units are cm, y points down. Ported from patterns/shirt_pattern.py
// and patterns/export_mocks.py, so the TypeScript engine gives the same numbers as the Python reference.

export type Pt = [number, number];
export type Poly = Pt[];

export function quad(p0: Pt, c: Pt, p1: Pt, n = 14): Poly {
  const out: Poly = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]);
  }
  return out;
}

export function cubic(p0: Pt, c1: Pt, c2: Pt, p1: Pt, n = 18): Poly {
  const out: Poly = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    const f = (a: number, b: number, c: number, d: number) => u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d;
    out.push([f(p0[0], c1[0], c2[0], p1[0]), f(p0[1], c1[1], c2[1], p1[1])]);
  }
  return out;
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function length(pts: Poly): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
  return s;
}

export function signedArea(poly: Poly): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export const area = (poly: Poly) => Math.abs(signedArea(poly));

export function bbox(poly: Poly, pad = 0): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}

/** Drop repeated points, including a last point equal to the first. */
export function dedupe(poly: Poly): Poly {
  const out: Poly = [];
  for (const p of poly) if (!out.length || dist(out[out.length - 1], p) > 1e-6) out.push(p);
  if (out.length > 1 && dist(out[0], out[out.length - 1]) < 1e-6) out.pop();
  return out;
}

/** Open a piece cut on the fold: reflect the half over the line x = fx. */
export function unfold(poly: Poly, fx: number): Poly {
  const n = poly.length;
  let k = -1;
  for (let i = 0; i < n; i++) {
    if (Math.abs(poly[i][0] - fx) < 1e-6 && Math.abs(poly[(i + 1) % n][0] - fx) < 1e-6) { k = i; break; }
  }
  if (k < 0) throw new Error(`unfold: no fold edge at x = ${fx}`);
  const chain = [...poly.slice(k + 1), ...poly.slice(0, k + 1)];   // fold end to fold end, without the fold edge
  const mirrored = chain.slice().reverse().map(([x, y]): Pt => [2 * fx - x, y]);
  return [...chain, ...mirrored.slice(1, -1)];
}

export const mirror = (poly: Poly, ax: number): Poly => poly.slice().reverse().map(([x, y]): Pt => [2 * ax - x, y]);

/** Dedupe and orient so the shoelace area is positive (the contract's point order). */
export function norm(poly: Poly): Poly {
  const p = dedupe(poly);
  return signedArea(p) > 0 ? p : p.reverse();
}

export function nearest(poly: Poly, pt: Pt): number {
  let best = 0, bd = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const d = dist(poly[i], pt);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** Outline indices from i to j, stepping d (+1 or -1), wrapping. */
export function walk(n: number, i: number, j: number, d: 1 | -1): number[] {
  const out = [i];
  while (out[out.length - 1] !== j) out.push((out[out.length - 1] + d + n) % n);
  return out;
}

export function polyLength(poly: Poly, idx: number[]): number {
  let s = 0;
  for (let k = 1; k < idx.length; k++) s += dist(poly[idx[k - 1]], poly[idx[k]]);
  return s;
}

// Round on the exact decimal value, like Python's round(), so outputs match the reference mocks digit for digit.
// Exact ties (8.125 is exact in binary, 11.075 is not) go to the even digit, as in Python.
function round(v: number, digits: number): number {
  const exact = Math.abs(v).toFixed(40);                 // the binary value's own decimal digits
  const cut = exact.indexOf(".") + 1 + digits;
  if (/^50*$/.test(exact.slice(cut))) {
    const kept = exact.slice(0, cut);
    const last = Number(kept[kept.length - 1]);
    const down = Number(kept);
    const r = last % 2 === 0 ? down : down + 10 ** -digits;
    return Number((Math.sign(v) * r).toFixed(digits)) + 0;
  }
  return Number(v.toFixed(digits)) + 0;
}
export const r2 = (v: number) => round(v, 2);
export const r1 = (v: number) => round(v, 1);
