// Drape report for checks (headless 3D check, chain check) and the status line: is every draping piece on the
// mannequin, does every sewn seam actually close, and is the cloth sane (no NaN, no overstretch)?
// Measured on the simulated positions (before the seam weld, which would hide a gap), else on the wrapped ones.
// Exposed as window.__drapeReport() by Shirt3D.
import type { Seam } from "../contract";
import type { Cloth } from "./cloth";
import type { PieceObject, ShirtView } from "./scene";
import { isSide, sidePoint, walkSide } from "./seams";

export interface SeamGap { id: string; pieces: [string, string]; maxCm: number; meanCm: number; lengthDiffCm: number }
export interface DrapeReport {
  status: string;
  info: string;
  /** Drape pieces in the pattern that have no mesh on the mannequin. */
  missing: string[];
  shown: string[];
  seams: SeamGap[];
  /** Seams whose largest gap is over the limit: the pieces are not attached there. */
  loose: string[];
  maxStrain: number;
  /** The piece with the most stretched edge. */
  strainPiece: string;
  nan: boolean;
  source: "cloth" | "wrap";
}

export const LOOSE_CM = 2.5;

/** 3D point on piece o at flat (x, y) on its boundary: interpolated between the two nearest boundary vertices. */
export function boundaryPoint(o: PieceObject, pos: Float32Array, x: number, y: number): [number, number, number] | null {
  const f = o.flat.flat, nb = o.flat.nBoundary, B = o.flat.boundary;
  let best = Infinity, p = 0, q = 0, t = 0;
  for (let i = 0; i < nb; i++) {
    const a = B[i], b = B[(i + 1) % nb];
    const ax = f[2 * a], ay = f[2 * a + 1], dx = f[2 * b] - ax, dy = f[2 * b + 1] - ay;
    const L2 = dx * dx + dy * dy;
    const u = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
    const d = Math.hypot(ax + dx * u - x, ay + dy * u - y);
    if (d < best) { best = d; p = a; q = b; t = u; }
  }
  if (best > 1) return null;
  return [0, 1, 2].map((k) => pos[3 * p + k] + (pos[3 * q + k] - pos[3 * p + k]) * t) as [number, number, number];
}

/** 3D gap (cm) across one seam, measured before the seam weld. */
export function measureSeamGap(view: ShirtView, cloth: Cloth | null, seam: Seam): SeamGap | null {
  if (seam.type !== "seam" || !seam.b || !isSide(seam.a)) return null;
  const A = view.objects.get(seam.a.piece), B = view.objects.get(seam.b.piece);
  if (!A || !B) return null;
  const useCloth = !!cloth && cloth.status !== "failed";
  // simulated pieces: the cloth's own positions; pieces that only follow (the rigid collar): as displayed
  const shownPos = (o: PieceObject) => (o.mesh.geometry.getAttribute("position") as unknown as { array: Float32Array }).array;
  const posOf = (o: PieceObject) => (useCloth ? cloth!.positionsOf(o.piece.id) ?? shownPos(o) : o.rest);
  const wa = walkSide(A.piece.outline, seam.a), wb = walkSide(B.piece.outline, seam.b);
  const PA = posOf(A), PB = posOf(B);
  let max = 0, sum = 0, n = 0;
  for (let i = 0; i <= 10; i++) {
    const f = i / 10;
    const [xa, ya] = sidePoint(A.piece.outline, wa, f), [xb, yb] = sidePoint(B.piece.outline, wb, f);
    const pa = boundaryPoint(A, PA, xa, ya), pb = boundaryPoint(B, PB, xb, yb);
    if (!pa || !pb) continue;
    const d = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
    max = Math.max(max, d); sum += d; n++;
  }
  return { id: seam.id, pieces: [seam.a.piece, seam.b.piece], maxCm: round(max), meanCm: round(n ? sum / n : 0), lengthDiffCm: round(wa.total - wb.total) };
}

export function drapeReport(view: ShirtView, cloth: Cloth | null, status: string, info: string, pieces: { id: string; drape: boolean }[], seams: Seam[]): DrapeReport {
  const useCloth = !!cloth && cloth.status !== "failed";
  // simulated pieces: the cloth's own positions; pieces that only follow (the rigid collar): as displayed
  const shownPos = (o: PieceObject) => (o.mesh.geometry.getAttribute("position") as unknown as { array: Float32Array }).array;
  const posOf = (o: PieceObject) => (useCloth ? cloth!.positionsOf(o.piece.id) ?? shownPos(o) : o.rest);
  const hidden = new Set(view.hidden ?? []);
  const shown = [...view.objects.keys()].filter((id) => !hidden.has(id));
  const missing = pieces.filter((p) => p.drape && (!view.objects.has(p.id) || hidden.has(p.id))).map((p) => p.id);
  let nan = false;
  for (const o of view.objects.values()) if (posOf(o).some((v) => !Number.isFinite(v))) nan = true;
  const out: SeamGap[] = [];
  for (const s of seams) {
    const g = measureSeamGap(view, cloth, s);
    if (g) out.push(g);
  }
  return {
    status, info, missing, shown, seams: out,
    loose: out.filter((g) => g.maxCm > LOOSE_CM).map((g) => g.id),
    maxStrain: useCloth ? round(cloth!.maxStrain()) : 1,
    strainPiece: useCloth ? cloth!.worstEdge().piece : "",
    nan, source: useCloth ? "cloth" : "wrap",
  };
}

const round = (v: number) => Math.round(v * 100) / 100;
