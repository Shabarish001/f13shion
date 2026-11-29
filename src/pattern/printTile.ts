// F13 print on one part ("navy floral print on the collar"): F13 draws a small seamless repeat tile as a vector,
// and it becomes that part's print (contract v2.4, Print type "f13"). pieceLook gives it only to the part's own
// pieces (collar = collar + collar stand); the 2D tiles it as vector, the 3D through pieceTexture, the sketch through
// its print fill, and the factory pack lists those pieces as a contrast fabric.
import type { PartName, Print } from "../contract";
import { store } from "../store";

/** Tile width on the fabric, cm: a small all-over repeat, about 1 cm per motif on F13's busy tiles. */
export const TILE_CM = 10;

/** The exact F13 request for a motif. Fixed wording, so the demo's tile is one cached answer. */
export function tileRequest(motif: string): string {
  const m = motif.trim().replace(/\s+/g, " ").replace(/\s+(print|pattern)$/i, "").toLowerCase();
  return `a seamless repeating pattern tile of a small ${m} print, flat vector`;
}

/** Ask F13 for the tile (through /api/draw, cached in cache/) and put it on `part`. Throws a readable error. */
export async function putF13Print(part: PartName, motif: string): Promise<void> {
  const request = tileRequest(motif);
  let res: Response;
  try {
    res = await fetch("/api/draw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request }) });
  } catch {
    throw new Error("Can't reach the server to draw the print.");
  }
  const j = (await res.json().catch(() => ({}))) as { svg?: string; error?: string };
  if (!res.ok || !j.svg) throw new Error(j.error ?? `F13 couldn't draw the ${motif} print (${res.status}).`);
  const { spec, setSpec } = store();
  const base = spec.colors[part] ?? spec.colors.body ?? "#ffffff";
  const print: Print = { type: "f13", colors: [base], widthCm: TILE_CM, svg: j.svg, motif: motif.trim() };
  setSpec({ ...spec, prints: { ...spec.prints, [part]: print } });
}
