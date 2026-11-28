// Flat triangle mesh of one pattern piece, in cm (piece coordinates, y down).
// Boundary: the outline resampled every ~2 cm, keeping every original outline point (seams index them).
// Interior: a ~2 cm grid, so the cloth can bend anywhere (earcut on the boundary alone would give a 4-point
// cuff 2 huge triangles). Triangulated with cdt2d, the boundary as constraint, exterior triangles removed.
import cdt2d from "cdt2d";

export interface FlatMesh {
  /** x, y per vertex, cm. */
  flat: Float64Array;
  /** Triangles, counter-clockwise in the flat (positive shoelace with y down, like the outline). */
  tris: Uint32Array;
  /** Vertex index of each original outline point. */
  outlineIdx: Int32Array;
  /** Boundary vertices in outline order and their outline parameter (i + t on edge i→i+1). */
  boundary: Int32Array;
  boundaryParam: Float64Array;
  nBoundary: number;
}

export function buildFlatMesh(outline: [number, number][], step = 2): FlatMesh {
  const n = outline.length;
  const pts: [number, number][] = [];
  const params: number[] = [];
  const outlineIdx = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const [ax, ay] = outline[i];
    const [bx, by] = outline[(i + 1) % n];
    const last = pts[pts.length - 1];
    if (last && Math.hypot(last[0] - ax, last[1] - ay) < 1e-6) outlineIdx[i] = pts.length - 1;
    else { outlineIdx[i] = pts.length; pts.push([ax, ay]); params.push(i); }
    const L = Math.hypot(bx - ax, by - ay);
    const k = Math.max(1, Math.round(L / step));
    for (let j = 1; j < k; j++) {
      const t = j / k;
      pts.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
      params.push(i + t);
    }
  }
  // the closing point may duplicate the first
  if (pts.length > 1) {
    const f = pts[0], l = pts[pts.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6) {
      pts.pop(); params.pop();
      for (let i = 0; i < n; i++) if (outlineIdx[i] === pts.length) outlineIdx[i] = 0;
    }
  }
  const nB = pts.length;
  const edges: [number, number][] = [];
  for (let i = 0; i < nB; i++) edges.push([i, (i + 1) % nB]);

  // Interior grid. Whole grid cells become 2 triangles directly; cdt2d only fills the band between the
  // outline and those cells (the cells' outer edges are constraints, so the cells come out as holes).
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of outline) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const minD = step * 0.45;
  const gi0 = Math.ceil(x0 / step), gj0 = Math.ceil(y0 / step);
  const nx = Math.floor(x1 / step) - gi0 + 1, ny = Math.floor(y1 / step) - gj0 + 1;
  const grid = new Int32Array(Math.max(0, nx * ny)).fill(-1);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = (gi0 + i) * step, y = (gj0 + j) * step;
      if (!inside(outline, x, y) || distToPoly(outline, x, y) < minD) continue;
      grid[j * nx + i] = pts.length;
      pts.push([x, y]);
    }
  const quadTris: [number, number, number][] = [];
  const edgeCount = new Map<string, [number, number, number]>();
  const addEdge = (a: number, b: number) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    const e = edgeCount.get(k);
    if (e) e[2]++; else edgeCount.set(k, [a, b, 1]);
  };
  for (let j = 0; j + 1 < ny; j++)
    for (let i = 0; i + 1 < nx; i++) {
      const a = grid[j * nx + i], b = grid[j * nx + i + 1], c = grid[(j + 1) * nx + i + 1], d = grid[(j + 1) * nx + i];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      // keep the cell only if its centre is well inside (concave outlines)
      const cx = (gi0 + i + 0.5) * step, cy = (gj0 + j + 0.5) * step;
      if (distToPoly(outline, cx, cy) < step) continue;
      if ((i + j) % 2) { quadTris.push([a, b, c], [a, c, d]); } else { quadTris.push([a, b, d], [b, c, d]); }
      addEdge(a, b); addEdge(b, c); addEdge(c, d); addEdge(d, a);
    }
  const holeEdges: [number, number][] = [];
  for (const [a, b, n] of edgeCount.values()) if (n === 1) holeEdges.push([a, b]);
  // cdt2d input: boundary points, grid points not strictly inside the quad union
  const inQuadInterior = new Uint8Array(pts.length);
  {
    const touch = new Uint16Array(pts.length);
    for (const t of quadTris) for (const v of t) touch[v]++;
    const onHole = new Uint8Array(pts.length);
    for (const [a, b] of holeEdges) { onHole[a] = 1; onHole[b] = 1; }
    for (let v = nB; v < pts.length; v++) if (touch[v] > 0 && !onHole[v]) inQuadInterior[v] = 1;
  }
  const sub: [number, number][] = [];
  const subToAll: number[] = [];
  const allToSub = new Int32Array(pts.length).fill(-1);
  for (let v = 0; v < pts.length; v++) {
    if (inQuadInterior[v]) continue;
    allToSub[v] = sub.length; subToAll.push(v); sub.push(pts[v]);
  }
  const subEdges: [number, number][] = edges.map(([a, b]) => [allToSub[a], allToSub[b]]);
  for (const [a, b] of holeEdges) subEdges.push([allToSub[a], allToSub[b]]);
  const raw: [number, number, number][] = cdt2d(sub, subEdges, { exterior: false })
    .map(([a, b, c]) => [subToAll[a], subToAll[b], subToAll[c]] as [number, number, number])
    .concat(quadTris);
  const tris = new Uint32Array(raw.length * 3);
  let m = 0;
  for (const [a, b, c] of raw) {
    const area = (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[c][0] - pts[a][0]) * (pts[b][1] - pts[a][1]);
    if (Math.abs(area) < 1e-9) continue;
    if (area > 0) { tris[m++] = a; tris[m++] = b; tris[m++] = c; }
    else { tris[m++] = a; tris[m++] = c; tris[m++] = b; }
  }
  const flat = new Float64Array(pts.length * 2);
  pts.forEach(([x, y], i) => { flat[2 * i] = x; flat[2 * i + 1] = y; });
  const boundary = new Int32Array(nB);
  for (let i = 0; i < nB; i++) boundary[i] = i;
  return { flat, tris: tris.slice(0, m), outlineIdx, boundary, boundaryParam: Float64Array.from(params), nBoundary: nB };
}

export function inside(poly: [number, number][], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export function distToPoly(poly: [number, number][], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const dx = bx - ax, dy = by - ay;
    const L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
    best = Math.min(best, Math.hypot(ax + dx * t - x, ay + dy * t - y));
  }
  return best;
}

/** Point on the outline at parameter p (i + t). */
export function outlineAt(outline: [number, number][], p: number): [number, number] {
  const n = outline.length;
  const i = Math.floor(p), t = p - i;
  const a = outline[((i % n) + n) % n], b = outline[(((i + 1) % n) + n) % n];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
