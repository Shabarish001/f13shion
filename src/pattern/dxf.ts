// DXF in the AAMA layout (ASTM D6673 / AAMA DXF), the plain exchange format Gerber, Lectra, Optitex and CLO import.
// One BLOCK per piece (per size), inserted side by side; units mm; y up (our y down is flipped).
// Layers, as AAMA numbers them:
//   1  boundary: the cut line (sewing line + seam allowance), closed; the piece's text (name, size, quantity) on it
//   14 sew line: the sewing line, closed
//   4  notches: one short line per notch, from the cut line inward
//   7  grain line: a line along the grain
//   8  internal lines: placement outlines (pockets, patches), dart centre lines
//   13 drill holes: a point 1 cm inside each dart's point
// Pure: pieces and seams in, text out.
import type { Piece, Seam } from "../contract";
import { cutLine, grainArrow, notchSlit } from "./allowance";
import type { Mark } from "./marks";
import { isSide } from "./engine/seamCheck";
import { copiesOf } from "./engine/layout";
import type { Pt } from "./engine/geometry";

export interface DxfOptions { size: string; style?: string; quantity?: (p: Piece) => number; marks?: Map<string, Mark[]> }

const mm = (cm: number) => (Math.round(cm * 100) / 10).toFixed(1);   // cm -> mm, 0.1 mm
const safe = (t: string) => t.replace(/[\r\n]+/g, " ").slice(0, 250);

/** The whole pattern at one size (or several patterns, one per size) as one AAMA DXF file. */
export function dxfAama(sets: { size: string; pieces: Piece[]; seams: Seam[]; marks?: Map<string, Mark[]> }[], o: Omit<DxfOptions, "size" | "marks"> = {}): string {
  const out: string[] = [];
  const g = (code: number, v: string | number) => out.push(String(code), String(v));
  const poly = (layer: string, pts: Pt[], closed: boolean, flipY: number, ox: number) => {
    g(0, "POLYLINE"); g(8, layer); g(66, 1); g(70, closed ? 1 : 0);
    for (const [x, y] of pts) { g(0, "VERTEX"); g(8, layer); g(10, mm(x - ox)); g(20, mm(flipY - y)); }
    g(0, "SEQEND"); g(8, layer);
  };
  const line = (layer: string, a: Pt, b: Pt, flipY: number, ox: number) => {
    g(0, "LINE"); g(8, layer); g(10, mm(a[0] - ox)); g(20, mm(flipY - a[1])); g(11, mm(b[0] - ox)); g(21, mm(flipY - b[1]));
  };
  const text = (layer: string, at: Pt, h: number, t: string, flipY: number, ox: number) => {
    g(0, "TEXT"); g(8, layer); g(10, mm(at[0] - ox)); g(20, mm(flipY - at[1])); g(40, mm(h)); g(1, safe(t));
  };

  g(0, "SECTION"); g(2, "HEADER");
  g(9, "$ACADVER"); g(1, "AC1009");
  g(9, "$INSUNITS"); g(70, 4);   // millimetres
  g(9, "$MEASUREMENT"); g(70, 1);
  g(0, "ENDSEC");

  // Tables: the line type, the AAMA layers and the text style the entities use, declared up front (R12 layout), so a
  // strict importer (CLO, Gerber, AutoCAD) finds every layer it reads instead of inventing defaults.
  const LAYERS: [string, number][] = [["0", 7], ["1", 7], ["4", 1], ["7", 3], ["8", 5], ["13", 6], ["14", 4]];
  g(0, "SECTION"); g(2, "TABLES");
  g(0, "TABLE"); g(2, "LTYPE"); g(70, 1);
  g(0, "LTYPE"); g(2, "CONTINUOUS"); g(70, 0); g(3, "Solid line"); g(72, 65); g(73, 0); g(40, "0.0");
  g(0, "ENDTAB");
  g(0, "TABLE"); g(2, "LAYER"); g(70, LAYERS.length);
  for (const [name, color] of LAYERS) { g(0, "LAYER"); g(2, name); g(70, 0); g(62, color); g(6, "CONTINUOUS"); }
  g(0, "ENDTAB");
  g(0, "TABLE"); g(2, "STYLE"); g(70, 1);
  g(0, "STYLE"); g(2, "STANDARD"); g(70, 0); g(40, "0.0"); g(41, "1.0"); g(50, "0.0"); g(71, 0); g(42, "2.5"); g(3, "txt"); g(4, "");
  g(0, "ENDTAB");
  g(0, "ENDSEC");

  g(0, "SECTION"); g(2, "BLOCKS");
  const inserts: { name: string; x: number; y: number }[] = [];
  let cursorX = 0, rowY = 0;
  for (const set of sets) {
    let rowH = 0;
    for (const p of set.pieces) {
      const name = `${p.id}_${set.size}`.replace(/[^A-Za-z0-9_-]/g, "_");
      const cut = cutLine(p);
      const xs = cut.map((q) => q[0]), ys = cut.map((q) => q[1]);
      const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
      const flipY = y1, ox = x0;   // block origin at the cut line's lower-left corner (DXF y up)
      g(0, "BLOCK"); g(8, "1"); g(2, name); g(70, 0); g(10, "0.0"); g(20, "0.0"); g(30, "0.0"); g(3, name);
      poly("1", cut, true, flipY, ox);
      poly("14", p.outline as Pt[], true, flipY, ox);
      for (const n of p.notches) { const [a, b] = notchSlit(p, n as Pt); line("4", a, b, flipY, ox); }
      const [shaft] = grainArrow(p);
      line("7", shaft[0], shaft[1], flipY, ox);
      for (const m of set.marks?.get(p.id) ?? []) {
        if (m.kind !== "place") continue;
        const pts = m.d.replace(/^M/, "").replace(/Z$/, "").split("L").map((s) => s.split(",").map(Number) as Pt);
        poly("8", pts, true, flipY, ox);
      }
      // darts: centre line on 8, drill hole 1 cm inside the point on 13
      for (const s of set.seams) {
        if (!/dart/.test(s.id) || !isSide(s.a) || !isSide(s.b) || s.a.piece !== p.id || s.b.piece !== p.id) continue;
        const apex = p.outline[s.a.end] as Pt, l1 = p.outline[s.a.start] as Pt, l2 = p.outline[s.b.start] as Pt;
        const mid: Pt = [(l1[0] + l2[0]) / 2, (l1[1] + l2[1]) / 2];
        line("8", mid, apex, flipY, ox);
        const L = Math.hypot(apex[0] - mid[0], apex[1] - mid[1]) || 1;
        const drill: Pt = [apex[0] + ((mid[0] - apex[0]) / L) * 1, apex[1] + ((mid[1] - apex[1]) / L) * 1];
        g(0, "POINT"); g(8, "13"); g(10, mm(drill[0] - ox)); g(20, mm(flipY - drill[1]));
      }
      const cx = (p.bbox[0] + p.bbox[2]) / 2, cy = (p.bbox[1] + p.bbox[3]) / 2;
      const h = Math.max(0.6, Math.min(1.2, (p.bbox[2] - p.bbox[0]) / 14));
      const lines = [`Piece Name: ${p.name}`, `Size: ${set.size}`, `Quantity: ${o.quantity?.(p) ?? copiesOf(p, set.pieces)}`,
        ...(o.style ? [`Style Name: ${o.style}`] : []), `Grain: ${p.grain}`, `Seam allowance: ${p.seamAllowanceCm} cm`];
      lines.forEach((t, k) => text("1", [cx - (p.bbox[2] - p.bbox[0]) * 0.3, cy + (k - lines.length / 2) * h * 1.6], h, t, flipY, ox));
      g(0, "ENDBLK"); g(8, "1");
      inserts.push({ name, x: cursorX, y: -rowY });
      cursorX += x1 - x0 + 5;
      rowH = Math.max(rowH, y1 - y0);
    }
    cursorX = 0; rowY += rowH + 10;   // each size on its own row
  }
  g(0, "ENDSEC");

  g(0, "SECTION"); g(2, "ENTITIES");
  for (const ins of inserts) { g(0, "INSERT"); g(8, "1"); g(2, ins.name); g(10, mm(ins.x)); g(20, mm(ins.y)); g(30, "0.0"); }
  g(0, "ENDSEC");
  g(0, "EOF");
  return out.join("\r\n") + "\r\n";
}

/** A small reader for checks: blocks with the entities on each layer. */
export function readDxf(text: string): { blocks: Map<string, { layer: string; type: string; points: Pt[]; text?: string; closed?: boolean }[]>; inserts: string[]; units: number } {
  const t = text.split(/\r?\n/);
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < t.length; i += 2) pairs.push([Number(t[i]), t[i + 1]]);
  const blocks = new Map<string, { layer: string; type: string; points: Pt[]; text?: string; closed?: boolean }[]>();
  const inserts: string[] = [];
  let units = 0, cur: { layer: string; type: string; points: Pt[]; text?: string; closed?: boolean }[] | null = null;
  let ent: { layer: string; type: string; points: Pt[]; text?: string; closed?: boolean } | null = null, x = 0, section = "", inPoly = false;
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 9 && v === "$INSUNITS") units = Number(pairs[i + 1][1]);
    if (c === 2 && pairs[i - 1]?.[1] === "SECTION") section = v;
    if (c !== 0) {
      if (!ent) continue;
      if (c === 8 && !inPoly) ent.layer = v;
      if (c === 70 && ent.type === "POLYLINE") ent.closed = v === "1";
      if (c === 1) ent.text = v;
      if (c === 10 || c === 11) x = Number(v);
      if ((c === 20 || c === 21) && (ent.type !== "POLYLINE" || inPoly)) ent.points.push([x, Number(v)]);
      if (c === 2 && ent.type === "BLOCK") { cur = []; blocks.set(v, cur); }
      if (c === 2 && ent.type === "INSERT") inserts.push(v);
      continue;
    }
    if (v === "VERTEX" && ent?.type === "POLYLINE") { inPoly = true; continue; }
    if (v === "SEQEND") { inPoly = false; continue; }
    ent = { layer: "", type: v, points: [] };
    if (section === "BLOCKS" && cur && !["BLOCK", "ENDBLK", "ENDSEC", "SECTION", "EOF"].includes(v)) cur.push(ent);
  }
  return { blocks, inserts, units };
}
