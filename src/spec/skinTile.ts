// Spotted skins drawn in code: leopard rosettes and cheetah spots as a seamless SVG tile. F13 can't draw them as a
// fabric (measured 29 Nov 2026: plain rings, polka dots or the whole animal), so these are made here: same seed, same
// tile; "thicker", "denser", "a different one" are exact parameters. Zebra, tiger and the rest stay with F13.
// Pure (no DOM): src/pattern/printTile.ts puts the tile on the garment like any F13 tile.

export interface SpotLook {
  /** Marking size (1 = default, 1.5 = "bigger/thicker"). */ scale?: number;
  /** Stroke weight of the rosette rims (1 = default). */ weight?: number;
  /** Spacing between markings (1 = default, <1 denser, >1 sparser). */ spacing?: number;
  /** Ground and marking colours. */ ground?: string; ink?: string; centre?: string;
  /** Variation: another arrangement. */ seed?: number;
}

const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const f = (n: number) => Math.round(n * 10) / 10;

/** A soft irregular blob (closed path) around (cx, cy). */
function blob(cx: number, cy: number, rx: number, ry: number, rot: number, r: () => number): string {
  const n = 7, pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, k = 0.75 + r() * 0.45;
    const x = Math.cos(a) * rx * k, y = Math.sin(a) * ry * k;
    pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
  }
  const mid = (p: [number, number], q: [number, number]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  let d = `M${f(mid(pts[n - 1], pts[0])[0])} ${f(mid(pts[n - 1], pts[0])[1])}`;
  for (let i = 0; i < n; i++) { const m = mid(pts[i], pts[(i + 1) % n]); d += `Q${f(pts[i][0])} ${f(pts[i][1])} ${f(m[0])} ${f(m[1])}`; }
  return d + "Z";
}

const TILE = 240;
/** Copies at the tile's edges so the repeat is seamless. */
function wrapped(x: number, y: number, rad: number, draw: (x: number, y: number) => string): string {
  let out = "";
  for (const dx of [-TILE, 0, TILE]) for (const dy of [-TILE, 0, TILE]) {
    const X = x + dx, Y = y + dy;
    if (X + rad < 0 || X - rad > TILE || Y + rad < 0 || Y - rad > TILE) continue;
    out += draw(X, Y);
  }
  return out;
}

/** Points on a jittered grid, so markings never clump or leave holes. */
function grid(step: number, r: () => number): [number, number][] {
  const n = Math.max(2, Math.round(TILE / step)), s = TILE / n, out: [number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out.push([(i + 0.5 + (j % 2) * 0.5) * s + (r() - 0.5) * s * 0.55, (j + 0.5) * s + (r() - 0.5) * s * 0.55]);
  return out.map(([x, y]) => [((x % TILE) + TILE) % TILE, y]);
}

export function leopardSvg(o: SpotLook = {}): string {
  const scale = o.scale ?? 1, weight = o.weight ?? 1, spacing = o.spacing ?? 1, r = rng(o.seed ?? 7);
  const ground = o.ground ?? "#d9a95b", ink = o.ink ?? "#1d1612", centre = o.centre ?? "#b97a34";
  const R = 15 * scale;
  let body = "", specks = "";
  for (const [x, y] of grid(52 * scale * spacing, r)) {
    const rad = R * (0.75 + r() * 0.5), parts = 4 + Math.floor(r() * 3), gap = Math.floor(r() * parts), tilt = r() * Math.PI * 2;
    const own = Math.floor(r() * 1e9);
    const ring = (X: number, Y: number) => {
      const r = rng(own);   // the same shape for every wrapped copy
      let s = `<path fill="${centre}" d="${blob(X, Y, rad * 0.78, rad * 0.62, tilt, r)}"/>`;
      for (let k = 0; k < parts; k++) {
        if (k === gap && r() < 0.8) continue;   // the open side of the C
        const a = tilt + (k / parts) * Math.PI * 2 + (r() - 0.5) * 0.35;
        s += `<path fill="${ink}" d="${blob(X + Math.cos(a) * rad, Y + Math.sin(a) * rad, rad * (0.42 + r() * 0.18), rad * 0.27 * weight * (0.85 + r() * 0.3), a + Math.PI / 2, r)}"/>`;
      }
      return s;
    };
    body += wrapped(x, y, rad * 1.4, ring);
  }
  for (const [x, y] of grid(30 * scale * spacing, r)) {
    if (r() < 0.45) continue;
    const s = (1.6 + r() * 2.4) * scale * Math.sqrt(weight);
    const own = Math.floor(r() * 1e9);
    specks += wrapped(x, y, s * 2, (X, Y) => { const q = rng(own); return `<path fill="${ink}" d="${blob(X, Y, s, s * 0.8, q() * 3, q)}"/>`; });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TILE} ${TILE}" width="${TILE}" height="${TILE}"><rect width="${TILE}" height="${TILE}" fill="${ground}"/>${body}${specks}</svg>`;
}

export function cheetahSvg(o: SpotLook = {}): string {
  const scale = o.scale ?? 1, weight = o.weight ?? 1, spacing = o.spacing ?? 1, r = rng(o.seed ?? 11);
  const ground = o.ground ?? "#d8ad62", ink = o.ink ?? "#1d1612";
  let spots = "";
  for (const [x, y] of grid(24 * scale * spacing, r)) {
    const s = (4 + r() * 3) * scale * Math.sqrt(weight);
    const own = Math.floor(r() * 1e9);
    spots += wrapped(x, y, s * 1.5, (X, Y) => { const q = rng(own); return `<path fill="${ink}" d="${blob(X, Y, s, s * (0.8 + q() * 0.2), q() * 3, q)}"/>`; });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TILE} ${TILE}" width="${TILE}" height="${TILE}"><rect width="${TILE}" height="${TILE}" fill="${ground}"/>${spots}</svg>`;
}

/** The coded tile for a skin, or null when F13 draws it (zebra, tiger...). */
export function codedSkin(name: string, o: SpotLook = {}): string | null {
  return name === "leopard" ? leopardSvg(o) : name === "cheetah" ? cheetahSvg(o) : null;
}
