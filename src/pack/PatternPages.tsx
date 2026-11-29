// The pack's pattern pages, from B's exact pieces: what a cutting room needs to cut with no questions.
//   CuttingSheet   cutting table (number, piece, cut count per garment, grain, seam allowance, size, notches),
//                  the marker on the fabric with length and usage, and the fabric per size
//   PatternSheets  print note with a 10 cm test square, legend, page map, then every piece at true scale on
//                  printable tiles (A4 and Letter), each tile named (A1, B1…) with its neighbours at the edges
// Their words are translated in their own request (usePatternWords), so the pack's saved translations still hit.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Piece, Size } from "../contract";
import { generateEdited } from "../pattern/actions";
import {
  copies, legendSvg, mapSvg, markerOf, markerSvg, marksOf, pieceArt, testSquareSvg, tilePlan, tileName, tileSvg, TILE,
} from "./patternSheets";
import { pieceSvg, svgUrl } from "./pieceSvg";
import "./patternPages.css";
import { SIZES, type PackInput } from "./snapshot";
import { interfacedIds, isRib } from "./build";
import { postJson, useTask, type Task, type TextOut } from "./tasks";

export const PATTERN_WORDS = {
  "pw:waist": "Waist", "pw:hip": "Hip", "pw:hipDepth": "Hip depth", "pw:rise": "Rise", "pw:inseam": "Inseam",
  "pw:cutting": "Cutting", "pw:cuttingTable": "Cutting table", "pw:no": "No.", "pw:perGarment": "Cut per garment",
  "pw:sizeWH": "Width × height", "pw:notches": "Notches", "pw:total": "Total pieces per garment",
  "pw:marker": "Marker (cutting layout)", "pw:fabricWidth": "Fabric width", "pw:markerLength": "Marker length",
  "pw:usage": "Fabric usage", "pw:selvedge": "Selvedge", "pw:length": "Length", "pw:width": "Width",
  "pw:markerNote": "One garment, single ply, fabric face up. The numbers are the cutting table's. Every grain line runs parallel to the selvedge.",
  "pw:perSize": "Fabric per size (one garment, same marker rules)", "pw:size": "Size",
  "pw:trueScale": "Pattern pieces at true scale",
  "pw:printNote": "Print at 100 % (actual size): never \"fit to page\". The square must measure 10 × 10 cm.",
  "pw:assembly": "Trim each page along its dotted frame and butt the pages together, matching the page names at the edges. Each piece is drawn once: cut it as many times as its label says.",
  "pw:map": "Page map", "pw:legend": "Legend",
  "pw:cutLine": "Cut line (seam allowance included)", "pw:sewLine": "Sewing line",
  "pw:notch": "Notch: snip 0.5 cm into the seam allowance", "pw:grainLine": "Grain line: parallel to the selvedge",
  "pw:button": "Button", "pw:buttonhole": "Buttonhole", "pw:placement": "Placement of a piece sewn on top",
  "pw:cut": "Cut", "pw:saIncl": "Seam allowance included", "pw:grain": "grain", "pw:page": "Page",
  "pw:mirror": "pair: left + right", "pw:fabricCol": "Cut from", "pw:main": "Main fabric", "pw:fusible": "fusible",
  "pw:flyZipNote": "Fly zip, from the pattern's crotch seam", "pw:invisibleZipNote": "Invisible zip, the open part of the pattern's centre-back seam", "pw:notedButtonsNote": "Waistband button, 1 spare",
  "pw:interfacingNoted": "Waistband, one layer, +20% waste, 90 cm wide",
  "pw:interfacingTailored": "Fronts, facings and collar, one layer each, +20% waste, 90 cm wide",
  "pw:sketchFallback": "The designer's sketch (the labelled drawing could not be made)",
  "pw:finishing": "Finishing", "pw:hemBody": "Hem the body: double-fold hem, topstitch close to the fold",
  "pw:hemLegs": "Hem the legs: double-fold hem, topstitch or blind-stitch", "pw:hemSkirt": "Hem the skirt: narrow double-fold hem",
  "pw:hemSleeves": "Hem the sleeves: double-fold hem, topstitch close to the fold",
  "pw:labels": "Labels: main label at centre back neck (waistband for trousers and skirts), size and care label in the left side seam",
  "pw:press": "Trim all threads, press, measure against the size chart within tolerance, fold and bag",
  "pw:rib": "Rib knit (1×1)", "pw:ribNote": "Cuffs and bands, cut across the rib, +15% waste, 100 cm tubular width",
  "pw:drawcordNote": "Hood drawcord: twice the hood height + 30 cm, tipped ends", "pw:eyelets": "Metal eyelets",
  "pw:eyeletsNote": "Hood front, one each side of centre, 1.5 cm in from the edge, interfacing patch behind each", "pw:tol": "Tolerance", "pw:plotter": "Full-size file for a plotter (SVG)", "pw:check": "Check the printer scale",
} as const;
type PW = keyof typeof PATTERN_WORDS;
const KEYS = Object.keys(PATTERN_WORDS) as PW[];

/** The pattern pages' words in the factory's language (English while they load, or if the translation fails). */
export function usePatternWords(lang: string, en: boolean): { pw: Map<string, string>; task: Task<TextOut> | null; retry: () => void } {
  // In chunks of 10: one long list sometimes comes back with a different count, and the server then keeps English.
  const [task, retry] = useTask<TextOut>(en ? null : async () => {
    const chunks: string[][] = [];
    for (let i = 0; i < KEYS.length; i += 10) chunks.push(KEYS.slice(i, i + 10).map((k) => PATTERN_WORDS[k]));
    const ask = (strings: string[]) => postJson<TextOut>("/api/pack/text", { language: lang, strings, steps: [] });
    // a chunk that still comes back short is asked again string by string
    const outs = await Promise.all(chunks.map(async (strings) => {
      const o = await ask(strings);
      if (o.complete) return o;
      const one = await Promise.all(strings.map((x) => ask([x]).catch(() => null)));
      return { ...o, strings: one.map((r, i) => (r?.complete ? r.strings[0] : strings[i])), complete: one.every((r) => r?.complete) };
    }));
    return {
      strings: outs.flatMap((o) => o.strings), steps: [], complete: outs.every((o) => o.complete), model: outs[0]?.model ?? "",
      cached: outs.every((o) => o.cached), ms: Math.max(...outs.map((o) => o.ms ?? 0)),
    };
  }, [lang]);
  const pw = useMemo(() => new Map(KEYS.map((k, i) => [k as string, (!en && task?.data?.strings[i]) || PATTERN_WORDS[k]])), [task, en]);
  return { pw, task, retry };
}

type T = (k: string) => string;

/** Measurement tolerance a QC check allows on the finished garment, cm (girths 1, lengths 1, small parts 0.5). */
export const toleranceOf = (key: string) => (["neck", "shoulder", "wrist", "rise", "hipDepth"].includes(key) ? 0.5 : 1);

/** A4 or Letter: the tiles fit both; this only sets the PDF's page size (the browser's own setting is A4). */
export function PaperPicker() {
  const [paper, setPaper] = useState(() => { try { return localStorage.getItem("f13shion.paper") ?? "A4"; } catch { return "A4"; } });
  useEffect(() => {
    try { localStorage.setItem("f13shion.paper", paper); } catch { /* private mode */ }
    let el = document.getElementById("pack-paper") as HTMLStyleElement | null;
    if (!el) { el = document.createElement("style"); el.id = "pack-paper"; document.head.appendChild(el); }
    el.textContent = paper === "Letter" ? "@page { size: letter; margin: 12mm 12mm 16mm; } @media print { .pack .cover { height: 232mm !important; } }" : "";
  }, [paper]);
  return (
    <label className="pack-paper">
      <span>Paper</span>
      <select value={paper} onChange={(e) => setPaper(e.target.value)}><option>A4</option><option>Letter</option></select>
    </label>
  );
}
const r1 = (n: number) => Math.round(n * 10) / 10;

// ---------- cutting table and marker ----------

export function CuttingSheet({ input, t, baseSize }: { input: PackInput; t: T; baseSize: Size }) {
  const { pieces } = input;
  const rows = useMemo(() => pieces.map((p, i) => ({ p, no: i + 1, n: copies(p, pieces), url: svgUrl(pieceSvg(p)) })), [pieces]);
  const number = useMemo(() => new Map(rows.map((r) => [r.p.id, r.no])), [rows]);
  const width = input.layout?.fabricWidthCm ?? 150;
  // rib pieces of a knit are cut from rib knit: they stay out of the main-fabric marker
  const main = useMemo(() => pieces.filter((p) => !isRib(input, p)), [pieces, input]);
  const mk = useMemo(() => markerOf(main, width, input.moves ?? {}), [main, width, input.moves]);
  const svg = useMemo(() => markerSvg(mk, main, number, { selvedge: t("pw:selvedge"), length: t("pw:length"), width: t("pw:width") }), [mk, main, number, t]);
  const perSize = useMemo(() => fabricPerSize(input, width), [input, width]);
  const total = rows.reduce((a, r) => a + r.n, 0);
  const interfaced = useMemo(() => interfacedIds(input), [input]);
  return (<>
    <section className="sheet sheet-cutting">
      <h2>{t("pw:cuttingTable")} <small>({t("pw:size")} {baseSize})</small></h2>
      <table className="grid cut-table">
        <thead><tr>
          <th className="num">{t("pw:no")}</th><th /><th>{t("piece")}</th><th className="num">{t("pw:perGarment")}</th>
          <th>{t("grain")}</th><th className="num">{t("seamAllowance")}</th><th className="num">{t("pw:sizeWH")}</th>
          <th>{t("pw:fabricCol")}</th><th className="num">{t("pw:notches")}</th><th className="no-print">SVG</th>
        </tr></thead>
        <tbody>
          {rows.map(({ p, no, n, url }) => (
            <tr key={p.id}>
              <td className="num"><b>{no}</b></td>
              <td className="thumb"><img src={url} alt="" /></td>
              <td>{t(`piece:${p.id}`)}</td>
              <td className="num"><b>× {n}</b></td>
              <td>{t(p.grain)}</td>
              <td className="num">{p.seamAllowanceCm} cm</td>
              <td className="num">{r1(p.bbox[2] - p.bbox[0])} × {r1(p.bbox[3] - p.bbox[1])} cm</td>
              <td>{isRib(input, p) ? t("pw:rib") : t("pw:main")}{interfaced.has(p.id) ? ` + ${t("pw:fusible")}` : ""}</td>
              <td className="num">{p.notches.length}</td>
              <td className="no-print"><a href={url} download={`${p.id}-${baseSize}.svg`}>{p.id}.svg</a></td>
            </tr>
          ))}
          <tr className="total"><th colSpan={3}>{t("pw:total")}</th><td className="num"><b>{total}</b></td><td colSpan={6} /></tr>
        </tbody>
      </table>

    </section>
    <section className="sheet sheet-marker">
      <h2>{t("pw:marker")}</h2>
      <dl className="marker-facts">
        <div><dt>{t("pw:fabricWidth")}</dt><dd>{mk.fabricWidthCm} cm</dd></div>
        <div><dt>{t("pw:markerLength")}</dt><dd>{(mk.lengthCm / 100).toFixed(2)} m</dd></div>
        <div><dt>{t("pw:usage")}</dt><dd>{Math.round(mk.usage * 100)} %</dd></div>
        <div><dt>{t("pw:size")}</dt><dd>{baseSize}</dd></div>
      </dl>
      <figure className="marker" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="marker-note">{t("pw:markerNote")}</p>
      {perSize && (
        <table className="grid per-size">
          <thead><tr><th>{t("pw:perSize")}</th>{SIZES.map((s) => <th key={s} className={`num ${s === baseSize ? "base" : ""}`}>{s}</th>)}</tr></thead>
          <tbody>
            <tr><th scope="row">{t("pw:markerLength")} (m)</th>{SIZES.map((s) => <td key={s} className={`num ${s === baseSize ? "base" : ""}`}>{perSize[s] ? (perSize[s]!.lengthCm / 100).toFixed(2) : "—"}</td>)}</tr>
            <tr><th scope="row">{t("pw:usage")}</th>{SIZES.map((s) => <td key={s} className={`num ${s === baseSize ? "base" : ""}`}>{perSize[s] ? `${Math.round(perSize[s]!.usage * 100)} %` : "—"}</td>)}</tr>
          </tbody>
        </table>
      )}
    </section>
  </>);
}

/** Marker length and usage for every size, from B's pattern at that size. Only when B's pattern at the base size has
 *  exactly the snapshot's pieces (no extra pieces the /pack tab can't know), so the numbers are this design's. */
function fabricPerSize(input: PackInput, width: number): Partial<Record<Size, { lengthCm: number; usage: number }>> | null {
  try {
    const base = input.measurements.size;
    const ids = input.pieces.map((p) => p.id).sort().join();
    const out: Partial<Record<Size, { lengthCm: number; usage: number }>> = {};
    for (const s of SIZES) {
      const m = input.grading[s];
      if (!m) continue;
      if (s === base) { const mk = markerOf(input.pieces.filter((p) => !isRib(input, p)), width, input.moves ?? {}); out[s] = mk; continue; }
      const { pieces } = generateEdited(input.spec, m);
      if (!pieces.length) return null;
      const mk = markerOf(pieces.filter((p) => !isRib(input, p)), width);
      out[s] = { lengthCm: mk.lengthCm, usage: mk.usage };
    }
    const atBase = input.grading[base] ? generateEdited(input.spec, input.grading[base]!).pieces.map((p) => p.id).sort().join() : ids;
    return atBase === ids ? out : null;
  } catch { return null; }
}

// ---------- true-scale pieces ----------

export function PatternSheets({ input, t, baseSize, style }: { input: PackInput; t: T; baseSize: Size; style: string }) {
  const { pieces, seams, spec } = input;
  // A left/right pair of the same shape is printed once and cut as a pair (fabric folded face to face).
  const marks = useMemo(() => marksOf(pieces, seams, spec), [pieces, seams, spec]);
  const printed = useMemo(() => printedPieces(pieces, marks), [pieces, marks]);
  // the cutting table's numbers (a pair carries both)
  const numberOf = useCallback((p: Piece, pair: Piece | null) =>
    [p, pair].filter((x): x is Piece => Boolean(x)).map((x) => pieces.indexOf(x) + 1).join("/"), [pieces]);
  const plan = useMemo(() => tilePlan(printed.map((x) => x.p)), [printed]);
  const art = useMemo(() => {
    return new Map(printed.map(({ p, pair }) => [p.id, pieceArt(p, marks, {
      name: `${numberOf(p, pair)}. ${pair ? sideless(t(`piece:${p.id}`)) : t(`piece:${p.id}`)}`,
      cut: `${t("pw:cut")} × ${copies(p, pieces) + (pair ? copies(pair, pieces) : 0)}`,
      size: `${t("pw:size")} ${baseSize}`, sa: `${t("pw:saIncl")}: ${p.seamAllowanceCm} cm`, grain: t("pw:grain"),
      note: pair ? t("pw:mirror") : undefined,
    })]));
  }, [printed, pieces, marks, t, baseSize, numberOf]);
  const names = useMemo(() => new Map(printed.map(({ p, pair }) => [p.id, `${numberOf(p, pair)}. ${pair ? sideless(t(`piece:${p.id}`)) : t(`piece:${p.id}`)}`])), [printed, t, numberOf]);
  const map = useMemo(() => mapSvg(plan, printed.map((x) => x.p), names), [plan, printed, names]);
  const caption = `${style} · ${t("pw:size")} ${baseSize}`;
  const n = plan.tiles.length;
  return (
    <>
      <section className="sheet sheet-pattern-intro">
        <h2>{t("pw:trueScale")} <small>({t("pw:size")} {baseSize} · {n} {t("pw:page")})</small></h2>
        <p className="print-note"><b>{t("pw:printNote")}</b></p>
        <div className="pattern-intro">
          <figure className="test-square" aria-label={t("pw:check")} dangerouslySetInnerHTML={{ __html: testSquareSvg(t("pw:check")) }} />
          <div>
            <h3>{t("pw:legend")}</h3>
            <ul className="pattern-legend">
              {([["cut", "pw:cutLine"], ["sew", "pw:sewLine"], ["notch", "pw:notch"], ["grain", "pw:grainLine"],
                ["place", "pw:placement"], ["button", "pw:button"], ["hole", "pw:buttonhole"]] as const).map(([k, w]) => (
                <li key={k}><span dangerouslySetInnerHTML={{ __html: legendSvg(k) }} />{t(w)}</li>
              ))}
            </ul>
            <p className="pattern-assembly">{t("pw:assembly")}</p>
          </div>
        </div>
        <h3>{t("pw:map")}</h3>
        <figure className="tile-map" dangerouslySetInnerHTML={{ __html: map }} />
        <p className="no-print"><a href={svgUrl(wholeSvg(plan, art, caption))} download={`pattern-${spec.garment}-${baseSize}.svg`}>{t("pw:plotter")}</a></p>
      </section>
      {plan.tiles.map((tile, i) => (
        <section key={tileName(tile.c, tile.r)} className="sheet sheet-tile">
          <p className="tile-head"><b>{t("pw:page")} {tileName(tile.c, tile.r)}</b> ({i + 1}/{n}) · {caption} · {tile.ids.map((id) => names.get(id)).join(", ")}</p>
          <div className="tile" style={{ width: `${TILE.w}cm`, height: `${TILE.h}cm` }} dangerouslySetInnerHTML={{ __html: tileSvg(plan, tile, art, caption, printed.map((x) => x.p), (id) => `${names.get(id) ?? id} · ${baseSize}`) }} />
        </section>
      ))}
    </>
  );
}

/** The name without its side: "Front (left)" -> "Front", in any language that puts the side in brackets. */
const sideless = (name: string) => name.replace(/\s*[(（][^)）]*[)）]\s*$/, "").trim() || name;

/** The pieces to print: each left piece whose right twin has the same size stands for both. */
function printedPieces(pieces: Piece[], marks: ReturnType<typeof marksOf>): { p: Piece; pair: Piece | null }[] {
  // marks of one side only (buttons on the right front, a pocket on the left) make the two sides different pieces
  const sig = (p: Piece) => (marks.get(p.id) ?? []).map((m: { kind: string }) => m.kind).sort().join();
  const out: { p: Piece; pair: Piece | null }[] = [];
  const skip = new Set<string>();
  const size = (p: Piece) => [p.bbox[2] - p.bbox[0], p.bbox[3] - p.bbox[1], p.areaCm2];
  for (const p of pieces) {
    if (skip.has(p.id)) continue;
    const twin = p.side === "left" ? pieces.find((q) => q.pattern === p.pattern && q.side === "right" && !skip.has(q.id) &&
      q.outline.length === p.outline.length && sig(q) === sig(p) && q.seamAllowanceCm === p.seamAllowanceCm && q.notches.length === p.notches.length &&
      size(q).every((v, i) => Math.abs(v - size(p)[i]) < Math.max(0.3, size(p)[i] * 0.005))) : undefined;
    if (twin) skip.add(twin.id);
    out.push({ p, pair: twin ?? null });
  }
  return out;
}

/** The whole pattern on one sheet at true scale, for a plotter. */
function wholeSvg(plan: ReturnType<typeof tilePlan>, art: Map<string, string>, caption: string) {
  const body = [...plan.at].map(([id, [dx, dy]]) => `<g transform="translate(${dx} ${dy})">${art.get(id) ?? ""}</g>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${plan.width}cm" height="${plan.height}cm" viewBox="0 0 ${plan.width} ${plan.height}" font-family="Helvetica, Arial, sans-serif">` +
    `<title>${caption.replace(/[&<>"]/g, "")}</title><rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;
}

export type { Piece };

/** Steps after the seams: hems the seams don't cover, labels, final press and check. From the pieces themselves. */
export function Finishing({ input, t, start = 1 }: { input: PackInput; t: T; start?: number }) {
  const ids = input.pieces.map((p) => p.id).join(" ");
  const knitBand = /band|rib|waistband/.test(ids);
  const steps: string[] = [];
  if (/leg_/.test(ids) || ["trousers", "shorts", "jumpsuit"].includes(input.spec.garment)) steps.push("pw:hemLegs");
  else if (/skirt/.test(ids) || input.spec.garment === "skirt") steps.push("pw:hemSkirt");
  if (/front|back|bodice/.test(ids) && !["trousers", "shorts", "skirt"].includes(input.spec.garment) && !(knitBand && input.spec.garment === "hoodie")) {
    if (!/skirt/.test(ids)) steps.push("pw:hemBody");
  }
  if (/sleeve/.test(ids) && !/cuff/.test(ids)) steps.push("pw:hemSleeves");
  steps.push("pw:labels", "pw:press");
  return (
    <>
      <h3>{t("pw:finishing")}</h3>
      <ol className="steps finishing" start={start}>{steps.map((k) => <li key={k}>{t(k)}</li>)}</ol>
    </>
  );
}
