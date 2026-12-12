/**
 * Ray optics for the glass-prism (angle of minimum deviation) lab.
 * Pure geometry in SVG units (y grows downward). No React.
 */
import type { Pt } from '../../labkit';

export const RAD = Math.PI / 180;
export const A_DEG = 60;          // refracting angle of the equilateral prism
export const N_GLASS = 1.517;     // crown glass for sodium D light (589 nm)

/** Cauchy-like crown-glass indices used for the white-light (dispersion) view. */
export const SPECTRUM = [
  { name: 'Violet', color: '#7C3AED', n: 1.530 },
  { name: 'Blue', color: '#2563EB', n: 1.524 },
  { name: 'Green', color: '#16A34A', n: 1.519 },
  { name: 'Yellow', color: '#EAB308', n: 1.517 },
  { name: 'Orange', color: '#EA580C', n: 1.515 },
  { name: 'Red', color: '#DC2626', n: 1.513 },
] as const;

export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y;
export const cross = (a: Pt, b: Pt): number => a.x * b.y - a.y * b.x;
export const norm = (a: Pt): Pt => mul(a, 1 / Math.hypot(a.x, a.y));
export const rot = (a: Pt, deg: number): Pt => ({
  x: a.x * Math.cos(deg * RAD) - a.y * Math.sin(deg * RAD),
  y: a.x * Math.sin(deg * RAD) + a.y * Math.cos(deg * RAD),
});
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const angleBetween = (a: Pt, b: Pt): number => Math.acos(clamp(dot(norm(a), norm(b)), -1, 1)) / RAD;

/** Vector Snell's law. n is the surface normal facing against d; eta = n₁/n₂. Null on total internal reflection. */
export function refract(d: Pt, n: Pt, eta: number): Pt | null {
  const cosi = -dot(d, n);
  const k = 1 - eta * eta * (1 - cosi * cosi);
  if (k < 0) return null;
  return norm(add(mul(d, eta), mul(n, eta * cosi - Math.sqrt(k))));
}

/** Parameter s of ray p + s·d hitting segment a→b (null if it misses). */
export function hitSegment(p: Pt, d: Pt, a: Pt, b: Pt): number | null {
  const e = sub(b, a), den = cross(d, e);
  if (Math.abs(den) < 1e-9) return null;
  const s = cross(sub(a, p), e) / den, w = cross(sub(a, p), d) / den;
  return s > 0 && w >= 0 && w <= 1 ? s : null;
}

/** Intersection of two infinite lines p + s·d and q + t·e. */
export function lineMeet(p: Pt, d: Pt, q: Pt, e: Pt): Pt | null {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-9) return null;
  return add(p, mul(d, cross(sub(q, p), e) / den));
}

/** Signed perpendicular distance of x from the line through p with unit direction d. */
export const perpDist = (x: Pt, p: Pt, d: Pt): number => cross(d, sub(x, p));

/* ── Drawing-board geometry ───────────────────────────────────────────────── */

export const W = 860, H = 560;
export const BOARD = { x: 30, y: 16, w: 800, h: 418 };
export const SIDE = 230;
export const CEN: Pt = { x: 410, y: 252 };
const HGT = (SIDE * Math.sqrt(3)) / 2;
export const PA: Pt = { x: CEN.x, y: CEN.y - (2 * HGT) / 3 };
export const PB: Pt = { x: CEN.x - SIDE / 2, y: CEN.y + HGT / 3 };
export const PC: Pt = { x: CEN.x + SIDE / 2, y: CEN.y + HGT / 3 };
/** Point of incidence on face AB (where the normal is drawn). */
export const P_IN = add(PA, mul(sub(PB, PA), 0.55));
const N1 = norm({ x: -(PB.y - PA.y), y: PB.x - PA.x });
/** Outward normal of face AB and of face AC. */
export const N1o = dot(N1, sub(P_IN, CEN)) > 0 ? N1 : mul(N1, -1);
export const N2o: Pt = { x: -N1o.x, y: N1o.y };
export const INC_LEN = 175;

/** Direction of travel of the incident ray for angle of incidence i (deg). */
export const incidentDir = (i: number): Pt => rot(mul(N1o, -1), -i);

export interface Trace { inside: Pt; E: Pt; out: Pt | null; e: number; delta: number }

/** Trace a ray hitting face AB at P_IN with incidence i for refractive index n. */
export function trace(i: number, n: number): Trace | null {
  const d = incidentDir(i);
  const t = refract(d, N1o, 1 / n);
  if (!t) return null;
  const s = hitSegment(P_IN, t, PA, PC);
  if (s === null) return null;
  const E = add(P_IN, mul(t, s));
  const out = refract(t, mul(N2o, -1), n);
  if (!out) return { inside: t, E, out: null, e: 0, delta: 0 };
  return { inside: t, E, out, e: angleBetween(out, N2o), delta: angleBetween(d, out) };
}

/** Signed angle (deg) of v from normal n, positive towards the prism base. */
export const angleFrom = (n: Pt, v: Pt, flip: boolean): number => {
  const a = Math.atan2(cross(n, v), dot(n, v)) / RAD;
  return flip ? -a : a;
};

/** True when p is on the open side of face AC (outside the glass, beyond the face). */
export const beyondAC = (p: Pt): boolean => dot(sub(p, add(PA, mul(sub(PC, PA), 0.5))), N2o) > 8;
/** True when p is outside the glass on the incident side of face AB. */
export const beforeAB = (p: Pt): boolean => dot(sub(p, P_IN), N1o) > 8;

/* ── i–δ curve fit ────────────────────────────────────────────────────────── */

export interface Reading { i: number; e: number; d: number }

/** Least-squares parabola δ = a + b·i + c·i². */
export function quadFit(pts: Reading[]): { a: number; b: number; c: number } | null {
  if (pts.length < 3) return null;
  const S = (p: number) => pts.reduce((s, r) => s + r.i ** p, 0);
  const T = (p: number) => pts.reduce((s, r) => s + r.d * r.i ** p, 0);
  const M = [[pts.length, S(1), S(2)], [S(1), S(2), S(3)], [S(2), S(3), S(4)]];
  const v = [T(0), T(1), T(2)];
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
    - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M);
  if (Math.abs(D) < 1e-9) return null;
  const col = (k: number) => M.map((row, r) => row.map((x, j) => (j === k ? v[r] : x)));
  return { a: det(col(0)) / D, b: det(col(1)) / D, c: det(col(2)) / D };
}

/** Refractive index from the angle of minimum deviation. */
export const prismIndex = (Dm: number): number => Math.sin(((A_DEG + Dm) / 2) * RAD) / Math.sin((A_DEG / 2) * RAD);
export const trueDm = (n: number): number => (2 * Math.asin(n * Math.sin((A_DEG / 2) * RAD))) / RAD - A_DEG;
