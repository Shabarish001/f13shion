// The pack's pattern pages, from B's exact pieces: what a cutting room needs to cut with no questions.
//   CuttingSheet   cutting table (number, piece, cut count per garment, grain, seam allowance, size, notches),
//                  the marker on the fabric with length and usage, and the fabric per size
//   PatternSheets  print note with a 10 cm test square, legend, page map, then every piece at true scale on
//                  printable tiles (A4 and Letter), each tile named (A1, B1…) with its neighbours at the edges
// Their words are translated in their own request (usePatternWords), so the pack's saved translations still hit.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Piece, Size } from "../contract";
import { generateEdited } from "../pattern/actions";
import { pieceLook, zoneRect } from "../pattern/look";
import { zoneWords } from "../region/spot";
import { edgeSa, maxSa } from "../pattern/allowance";
import { hasNap } from "../pattern/engine/layout";
import {
  copies, legendSvg, mapSvg, markerOf, markerSvg, marksOf, pieceArt, testSquareSvg, tilePlan, tileName, tileSvg, TILE,
} from "./patternSheets";
import { pieceSvg, svgUrl } from "./pieceSvg";
import "./patternPages.css";
import { gradeSteps, measure, pomTable } from "./pom";
import { SIZES, type PackInput } from "./snapshot";
import { interfacedIds, isKnit, isLining, isRib } from "./build";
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
  "pw:pomTitle": "Garment measurements (finished garment, laid flat)", "pw:pom": "Point of measure",
  "pw:how": "How to measure", "pw:grade": "Grade steps", "pw:pomNote": "Measured on the pattern's sewing lines at each size. QC measures the sewn garment against these, within the tolerance.",
  "pw:pom:chest": "½ chest", "pw:how:chest": "Flat, 2.5 cm below the armhole, side seam to side seam",
  "pw:pom:length": "Body length", "pw:how:length": "From the high point of the shoulder at the neck to the hem, front",
  "pw:pom:hem": "½ hem width", "pw:how:hem": "Flat, along the hem at the side seams",
  "pw:pom:sleeve": "Sleeve length", "pw:how:sleeve": "From the top of the sleeve cap to the end of the cuff",
  "pw:pom:bicep": "½ bicep", "pw:how:bicep": "Flat, at the underarm, square to the sleeve fold",
  "pw:pom:sleeveOpening": "½ sleeve opening", "pw:how:sleeveOpening": "Flat, at the cuff or sleeve hem, cuff closed",
  "pw:pom:collar": "Collar length", "pw:how:collar": "Along the neck edge, end to end",
  "pw:pom:waist": "½ waist", "pw:how:waist": "Flat, along the waist seam or waistband, closed",
  "pw:pom:hip": "½ hip", "pw:how:hip": "Flat, 20 cm below the waist",
  "pw:pom:thigh": "½ thigh", "pw:how:thigh": "Flat, one leg, 2.5 cm below the crotch",
  "pw:pom:legOpening": "½ leg opening", "pw:how:legOpening": "Flat, at the hem",
  "pw:pom:inseam": "Inseam", "pw:how:inseam": "Crotch point to hem along the inside leg seam",
  "pw:pom:outseam": "Outseam", "pw:how:outseam": "Waist to hem along the side seam",
  "pw:pom:frontRise": "Front rise", "pw:how:frontRise": "Crotch point to the waist seam at centre front, waistband excluded",
  "pw:pom:backRise": "Back rise", "pw:how:backRise": "Crotch point to the waist seam at centre back, waistband excluded",
  "pw:pom:skirtLength": "Skirt length", "pw:how:skirtLength": "Waist seam to hem at centre front",
  "pw:pom:sweep": "½ sweep", "pw:how:sweep": "Flat, along the hem",
  "pw:hemSa": "hem",
  "pw:sp:title": "Construction spec (standard values, to confirm with the factory)",
  "pw:sp:stitches": "Stitches and seams",
  "pw:sp:operation": "Operation",
  "pw:sp:spec": "Specification",
  "pw:sp:join": "Joining seams",
  "pw:sp:joinWoven": "301 lockstitch, 12 stitches per inch (4.7/cm); allowances finished with 504 3-thread overlock",
  "pw:sp:joinShirt": "Side, underarm and armhole: flat-felled seam (LSc), 301 two-needle, 12 SPI",
  "pw:sp:joinCoat": "301 lockstitch, 10 SPI, plain seam pressed open; raw edges overlocked or bound",
  "pw:sp:joinKnit": "514 4-thread overlock, 12 SPI, differential feed set so the seam does not wave",
  "pw:sp:top": "Topstitching",
  "pw:sp:topSpec": "301 lockstitch, edgestitch 1.5 mm from the edge, 12 SPI; second row 6 mm where shown",
  "pw:sp:hem": "Hems",
  "pw:sp:hemWoven": "301 lockstitch, double-fold hem, 12 SPI",
  "pw:sp:hemKnit": "406 two-needle coverstitch, 6 mm gauge",
  "pw:sp:hemCoat": "Blind-stitch (103) hem, invisible on the face",
  "pw:sp:holes": "Buttonholes",
  "pw:sp:holesSpec": "Lockstitch straight buttonhole, 3 mm longer than the button",
  "pw:sp:holesCoat": "Keyhole buttonhole with gimp, 3 mm longer than the button",
  "pw:sp:buttons": "Button sewing",
  "pw:sp:buttonsSpec": "101 chainstitch button sewing, 8 stitches per hole pair, thread shank on coats",
  "pw:sp:bartack": "Bartacks",
  "pw:sp:bartackSpec": "Bartack 28 stitches, 1 cm, at pocket corners, fly end and stress points",
  "pw:sp:zip": "Zip setting",
  "pw:sp:zipSpec": "Zipper foot, 301 lockstitch, 6 mm from the teeth; invisible zip with the invisible-zip foot",
  "pw:sp:thread": "Thread",
  "pw:sp:threadWoven": "100% spun polyester, Tex 27 (ticket 120), colour matched to the main fabric; topstitching Tex 40",
  "pw:sp:threadKnit": "Needles: spun polyester Tex 27; loopers: textured polyester Tex 18, colour matched",
  "pw:sp:trims": "Trims and labels",
  "pw:sp:trim": "Trim",
  "pw:sp:sizeSpec": "Size and type",
  "pw:sp:placement": "Placement",
  "pw:sp:btnShirt": "18L (11.5 mm), 4-hole, 2 mm thick; collar points 14L (9 mm)",
  "pw:sp:btnCoat": "32L (20 mm) front, 24L (15 mm) inside and sleeve, 4-hole or shank",
  "pw:sp:btnLower": "24L (15 mm), 4-hole",
  "pw:sp:btnPlace": "As marked on the pattern pieces (button and buttonhole marks)",
  "pw:sp:zipFly": "No. 3 metal or nylon coil, closed end",
  "pw:sp:zipInvisible": "No. 3 invisible coil, closed end",
  "pw:sp:zipFront": "No. 5 coil or moulded, open end",
  "pw:sp:zipPlace": "On the seam the sewing order names",
  "pw:sp:mainLabel": "Woven label, 5 × 2 cm, folded ends",
  "pw:sp:mainPlace": "Centre back, 2 cm below the neck seam (on the waistband for trousers and skirts)",
  "pw:sp:sizeLabel": "Woven, 1.5 × 1.5 cm",
  "pw:sp:sizePlace": "Folded under the main label's right edge",
  "pw:sp:careLabel": "Printed satin, 3 × 7 cm, care symbols and composition in the market's language",
  "pw:sp:carePlace": "Left side seam, 10 cm above the hem (inside)",
  "pw:sp:eyeletSpec": "8 mm metal eyelets, 2-part",
  "pw:sp:eyeletPlace": "Hood front, 1.5 cm in from the face edge, either side of centre",
  "pw:sp:cordSpec": "Flat cotton drawcord, 1 cm wide, tipped ends",
  "pw:sp:cordPlace": "Through the hood channel",
  "pw:sp:packing": "Packing",
  "pw:sp:packingSpec": "Trim threads, press, fold to 30 × 40 cm with tissue (collar stand insert for shirts), single polybag with a suffocation warning, 10 per carton, size-sorted",
  "pw:sp:fabric": "Fabric card",
  "pw:sp:composition": "Composition",
  "pw:sp:weight": "Weight",
  "pw:sp:widthCut": "Cuttable width",
  "pw:sp:shrinkage": "Shrinkage",
  "pw:sp:shrinkWoven": "≤ 3 % warp and weft after 3 home washes (ISO 6330 / ISO 5077)",
  "pw:sp:shrinkKnit": "≤ 5 % length, ≤ 5 % width after 3 home washes (ISO 6330 / ISO 5077)",
  "pw:sp:colour": "Colour standard",
  "pw:sp:colourSpec": "Lab dip against the colours below, ΔE ≤ 1.0 under D65; approve before bulk",
  "pw:sp:fastness": "Colour fastness",
  "pw:sp:fastnessSpec": "Washing grade 4 (ISO 105-C06), rubbing dry 4 / wet 3 (ISO 105-X12)",
  "pw:fab:oxford:c": "100% cotton, oxford weave",
  "pw:fab:oxford:w": "135 g/m²",
  "pw:fab:linen:c": "100% linen, plain weave",
  "pw:fab:linen:w": "160 g/m²",
  "pw:fab:poplin:c": "100% cotton, poplin",
  "pw:fab:poplin:w": "115 g/m²",
  "pw:fab:denim:c": "100% cotton, 3/1 twill",
  "pw:fab:denim:w": "340 g/m² (12 oz)",
  "pw:fab:silk:c": "100% silk, crêpe de chine",
  "pw:fab:silk:w": "85 g/m² (19 momme)",
  "pw:fab:wool:c": "100% wool, melton / twill",
  "pw:fab:wool:w": "380 g/m²", "pw:fab:woolLight:w": "280 g/m²",
  "pw:fab:jersey:c": "100% cotton, single jersey",
  "pw:fab:jersey:w": "180 g/m²",
  "pw:fab:fleece:c": "80% cotton 20% polyester, brushed back fleece",
  "pw:fab:fleece:w": "300 g/m²",
  "pw:fab:cotton:c": "100% cotton",
  "pw:fab:cotton:w": "150 g/m²",
  "pw:fab:twill:c": "100% cotton, 2/1 twill",
  "pw:fab:twill:w": "240 g/m²", "pw:fusingTitle": "Fusible interfacing: cut list", "pw:fusingCount": "Fusible layers per garment",
  "pw:fusingNote": "Cut from the same paper pieces on the same grain. Block-fuse before the final cut (press per the interfacing's data sheet), then cut the fused pieces on the cut line.", "pw:pocketBags": "Pocket bags", "pw:closure": "Closure (zip / button / hook)",
  "pw:notInPattern": "In the design but not in the pattern yet: to confirm before cutting",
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

/** Labels to the factory's language through /api/pack/text, 10 at a time: one long list sometimes comes back with a
 *  different count and the server then keeps the English source. A chunk still short is asked string by string. */
export async function translateChunked(lang: string, all: string[]): Promise<TextOut & { ms?: number; cached?: boolean }> {
  const ask = (strings: string[]) => postJson<TextOut>("/api/pack/text", { language: lang, strings, steps: [] });
  const chunks: string[][] = [];
  for (let i = 0; i < all.length; i += 10) chunks.push(all.slice(i, i + 10));
  const outs = await Promise.all(chunks.map(async (strings) => {
    const o = await ask(strings);
    if (o.complete) return o;
    const one = await Promise.all(strings.map((x) => ask([x]).catch(() => null)));
    return { ...o, strings: one.map((r, i) => (r?.complete ? r.strings[0] : strings[i])), complete: one.every((r) => r?.complete) };
  }));
  return {
    strings: outs.flatMap((o) => o.strings), steps: [], complete: outs.every((o) => o.complete), model: outs[0]?.model ?? "",
    cached: outs.every((o) => o.cached), ms: Math.max(0, ...outs.map((o) => o.ms ?? 0)),
  };
}

/** The pattern pages' words in the factory's language (English while they load, or if the translation fails). */
export function usePatternWords(lang: string, en: boolean): { pw: Map<string, string>; task: Task<TextOut> | null; retry: () => void } {
  const [task, retry] = useTask<TextOut>(en ? null : () => translateChunked(lang, KEYS.map((k) => PATTERN_WORDS[k])), [lang]);
  const pw = useMemo(() => new Map(KEYS.map((k, i) => [k as string, (!en && task?.data?.strings[i]) || PATTERN_WORDS[k]])), [task, en]);
  return { pw, task, retry };
}

type T = (k: string) => string;

/** Fusible layers to cut for a piece: one of each self-lined pair (collar, stand, cuff: the outer one), all of the rest. */
export const fusingCount = (p: Piece, pieces: Piece[]) => {
  const n = copies(p, pieces);
  return /collar|stand|cuff|waistband/.test(p.id) && n >= 2 ? Math.ceil(n / 2) : n;
};

/** "1 cm", or "1 cm · hem 3 cm" where B gives some edges (hems) a deeper allowance. */
function saText(p: Piece, t: T): string {
  const deeper = [...new Set((p.edgeSaCm ?? []).filter((v) => v > p.seamAllowanceCm + 0.01))].sort((a, b) => b - a);
  return `${p.seamAllowanceCm} cm${deeper.length ? ` · ${t("pw:hemSa")} ${deeper.map((v) => `${Math.round(v * 10) / 10} cm`).join(" / ")}` : ""}`;
}

/** Measurement tolerance a QC check allows on the finished garment, cm (girths 1, lengths 1, small parts 0.5). */
export const toleranceOf = (key: string) => (["neck", "shoulder", "wrist", "rise", "hipDepth"].includes(key) ? 0.5 : 1);

/** A4 or Letter: the tiles fit both; this only sets the PDF's page size (the browser's own setting is A4). */
export function PaperPicker() {
  const [paper, setPaper] = useState(() => { try { return localStorage.getItem("f13shion.paper") ?? "A4"; } catch { return "A4"; } });
  useEffect(() => {
    try { localStorage.setItem("f13shion.paper", paper); } catch { /* private mode */ }
    let el = document.getElementById("pack-paper") as HTMLStyleElement | null;
    if (!el) { el = document.createElement("style"); el.id = "pack-paper"; document.head.appendChild(el); }
    el.textContent = paper === "Letter" ? "@page { size: letter; margin: 12mm 12mm 16mm; } @media print { .pack .cover { height: 232mm !important; } .pack .tile-map, .pack .tile-map svg { height: 72mm !important; } }" : "";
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
  // rib and lining/pocketing pieces are cut from separate fabric, so leave them out of the main-fabric marker
  const main = useMemo(() => pieces.filter((p) => !isRib(input, p) && !isLining(p)), [pieces, input]);
  const layoutOpts = useMemo(() => ({ allowFlip: !hasNap(input.spec.fabric, input.spec.prints) }), [input.spec.fabric, input.spec.prints]);
  const mk = useMemo(() => markerOf(main, width, input.moves ?? {}, layoutOpts), [main, width, input.moves, layoutOpts]);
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
              <td className="num">{saText(p, t)}</td>
              <td className="num">{r1(p.bbox[2] - p.bbox[0])} × {r1(p.bbox[3] - p.bbox[1])} cm</td>
              <td>{isRib(input, p) ? t("pw:rib") : isLining(p) ? t("v:lining") : t("pw:main")}{interfaced.has(p.id) ? ` + ${t("pw:fusible")}` : ""}</td>
              <td className="num">{p.notches.length}</td>
              <td className="no-print"><a href={url} download={`${p.id}-${baseSize}.svg`}>{p.id}.svg</a></td>
            </tr>
          ))}
          <tr className="total"><th colSpan={3}>{t("pw:total")}</th><td className="num"><b>{total}</b></td><td colSpan={6} /></tr>
        </tbody>
      </table>

      {rows.some(({ p }) => interfaced.has(p.id)) && <>
        <h3>{t("pw:fusingTitle")}</h3>
        <table className="grid cut-table fusing-table">
          <thead><tr><th className="num">{t("pw:no")}</th><th>{t("piece")}</th><th className="num">{t("pw:fusingCount")}</th><th>{t("grain")}</th></tr></thead>
          <tbody>
            {rows.filter(({ p }) => interfaced.has(p.id)).map(({ p, no }) => (
              <tr key={p.id}><td className="num">{no}</td><td>{t(`piece:${p.id}`)}</td><td className="num"><b>× {fusingCount(p, pieces)}</b></td><td>{t(p.grain)}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="marker-note">{t("pw:fusingNote")}</p>
      </>}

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
    const opts = { allowFlip: !hasNap(input.spec.fabric, input.spec.prints) };
    for (const s of SIZES) {
      const m = input.grading[s];
      if (!m) continue;
      if (s === base) { const mk = markerOf(input.pieces.filter((p) => !isRib(input, p) && !isLining(p)), width, input.moves ?? {}, opts); out[s] = mk; continue; }
      const { pieces } = generateEdited(input.spec, m, input.edits, input.extras);
      if (!pieces.length) return null;
      const mk = markerOf(pieces.filter((p) => !isRib(input, p) && !isLining(p)), width, {}, opts);
      out[s] = { lengthCm: mk.lengthCm, usage: mk.usage };
    }
    const atBase = input.grading[base] ? generateEdited(input.spec, input.grading[base]!, input.edits, input.extras).pieces.map((p) => p.id).sort().join() : ids;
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
  const fused = useMemo(() => interfacedIds(input), [input]);
  const art = useMemo(() => {
    return new Map(printed.map(({ p, pair }) => [p.id, pieceArt(p, marks, {
      name: `${numberOf(p, pair)}. ${pair ? sideless(t(`piece:${p.id}`)) : t(`piece:${p.id}`)}`,
      cut: `${t("pw:cut")} × ${copies(p, pieces) + (pair ? copies(pair, pieces) : 0)}` +
        (fused.has(p.id) ? ` · ${t("pw:fusible")} × ${fusingCount(p, pieces) + (pair ? fusingCount(pair, pieces) : 0)}` : ""),
      size: `${t("pw:size")} ${baseSize}`, sa: `${t("pw:saIncl")}: ${saText(p, t)}`, grain: t("pw:grain"),
      note: pair ? t("pw:mirror") : undefined,
      printZone: printZoneOf(p, input.spec),
    })]));
  }, [printed, pieces, marks, t, baseSize, numberOf, fused, input.spec]);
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

/** contract v2.5: the zone a part-only print takes on this piece, for the pattern sheet. */
function printZoneOf(p: Piece, spec: PackInput["spec"]): { rect: [number, number, number, number]; label: string } | undefined {
  const pr = pieceLook(p, spec).print;
  if (!pr?.zone) return undefined;
  const rect = zoneRect(p, pr.zone);
  return rect ? { rect, label: `${pr.motif ?? pr.type} print · ${zoneWords(pr.zone)}` } : undefined;
}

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
      q.outline.length === p.outline.length && sig(q) === sig(p) && q.seamAllowanceCm === p.seamAllowanceCm && maxSa(q) === maxSa(p) &&
      JSON.stringify(edgeSa(q)) === JSON.stringify(edgeSa(p)) && !p.graphics.length && !q.graphics.length && q.notches.length === p.notches.length &&
      size(q).every((v, i) => Math.abs(v - size(p)[i]) < Math.max(0.3, size(p)[i] * 0.005))) : undefined;
    if (twin) skip.add(twin.id);
    out.push({ p, pair: twin ?? null });
  }
  return out;
}

/** The whole pattern on one sheet at true scale, for a plotter. */
function wholeSvg(plan: ReturnType<typeof tilePlan>, art: Map<string, string>, caption: string) {
  const escXml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const body = [...plan.at].map(([id, [dx, dy]]) => `<g transform="translate(${dx} ${dy})">${art.get(id) ?? ""}</g>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${plan.width}cm" height="${plan.height}cm" viewBox="0 0 ${plan.width} ${plan.height}" font-family="Helvetica, Arial, sans-serif">` +
    `<title>${escXml(caption)}</title><rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;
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

// ---------- finished-garment measurements (POM) ----------

/** Points of measure per size, from B's pattern at each size (the snapshot's own pieces at the base size). */
export function PomSheet({ input, t, baseSize }: { input: PackInput; t: T; baseSize: Size }) {
  const rows = useMemo(() => {
    const bySize: Partial<Record<Size, Record<string, number>>> = {};
    for (const s of SIZES) {
      try {
        if (s === baseSize) { bySize[s] = measure(input.pieces, input.seams); continue; }
        const m = input.grading[s];
        if (!m) continue;
        const { pieces, seams } = generateEdited(input.spec, m, input.edits, input.extras);
        if (pieces.length) bySize[s] = measure(pieces, seams);
      } catch { /* that size stays empty */ }
    }
    return pomTable(bySize);
  }, [input, baseSize]);
  if (!rows.length) return null;
  return (
    <section className="sheet sheet-pom">
      <h2>{t("pw:pomTitle")} <small>(cm)</small></h2>
      <table className="grid pom-table">
        <thead><tr>
          <th>{t("pw:pom")}</th>{SIZES.map((s) => <th key={s} className={`num ${s === baseSize ? "base" : ""}`}>{s}</th>)}
          <th className="num">{t("pw:tol")}</th><th className="num">{t("pw:grade")}</th><th>{t("pw:how")}</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{t(`pw:pom:${r.key}`)}</th>
              {SIZES.map((s) => <td key={s} className={`num ${s === baseSize ? "base" : ""}`}>{r.values[s] ?? "—"}</td>)}
              <td className="num">± {r.tol}</td>
              <td className="num">{gradeSteps(r, SIZES)}</td>
              <td className="how">{t(`pw:how:${r.key}`)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="marker-note">{t("pw:pomNote")}</p>
    </section>
  );
}

// ---------- "the pack is ready" for the app tab ----------

/** The app tab (voice "Factory pack is ready", the agent's open_pack) waits for this, not for the tab to open.
 *  Sent three ways: BroadcastChannel "f13shion-pack", postMessage to the opener, and localStorage
 *  "f13shion.packReady" (a storage event in other tabs). Payload: { type: "pack-ready", lang, ms, savedAt }.
 *  savedAt is the snapshot's, so the app can tell its own pack from an older one. */
export function announceReady(info: { lang: string; ms: number; savedAt: string }) {
  const msg = { type: "pack-ready", ...info };
  try { const ch = new BroadcastChannel("f13shion-pack"); ch.postMessage(msg); ch.close(); } catch { /* old browser */ }
  try { window.opener?.postMessage(msg, window.location.origin); } catch { /* no opener */ }
  try { localStorage.setItem("f13shion.packReady", JSON.stringify({ ...msg, at: Date.now() })); } catch { /* private mode */ }
}

// ---------- construction spec: stitches, trims and labels, packing, fabric card ----------

const FABRICS = ["oxford", "linen", "poplin", "denim", "silk", "wool", "jersey", "fleece", "cotton", "twill"];

export function ConstructionSpec({ input, t, bomItems }: { input: PackInput; t: T; bomItems: string[] }) {
  const { spec, seams } = input;
  const g = spec.garment;
  const knit = isKnit(input);
  const tailored = ["jacket", "coat"].includes(g) && !knit;
  const has = (re: RegExp) => seams.some((x) => re.test(`${x.type} ${x.id} ${x.note ?? ""}`));
  const stitches: [string, string][] = [
    ["sp:join", knit ? "sp:joinKnit" : tailored ? "sp:joinCoat" : g === "shirt" || g === "blouse" ? "sp:joinShirt" : "sp:joinWoven"],
    ...(has(/topstitch/) || g === "shirt" || spec.fabric === "denim" ? [["sp:top", "sp:topSpec"]] as [string, string][] : []),
    ["sp:hem", knit ? "sp:hemKnit" : tailored ? "sp:hemCoat" : "sp:hemWoven"],
    ...(bomItems.includes("buttons") ? [["sp:holes", tailored ? "sp:holesCoat" : "sp:holesSpec"], ["sp:buttons", "sp:buttonsSpec"]] as [string, string][] : []),
    ...(bomItems.includes("zip") ? [["sp:zip", "sp:zipSpec"]] as [string, string][] : []),
    ...(has(/pocket|crotch|fly/) ? [["sp:bartack", "sp:bartackSpec"]] as [string, string][] : []),
    ["sp:thread", knit ? "sp:threadKnit" : "sp:threadWoven"],
  ];
  const lower = ["trousers", "shorts", "skirt"].includes(g);
  const zipKind = /invisible/i.test(seams.map((x) => x.note).join(" ")) ? "sp:zipInvisible" : lower ? "sp:zipFly" : "sp:zipFront";
  const trims: [string, string, string][] = [
    ...(bomItems.includes("buttons") ? [["buttons", tailored ? "sp:btnCoat" : lower ? "sp:btnLower" : "sp:btnShirt", "sp:btnPlace"]] as [string, string, string][] : []),
    ...(bomItems.includes("zip") ? [["zip", zipKind, "sp:zipPlace"]] as [string, string, string][] : []),
    ...(bomItems.includes("drawcord") ? [["drawcord", "sp:cordSpec", "sp:cordPlace"]] as [string, string, string][] : []),
    ...(bomItems.includes("pw:eyelets") ? [["pw:eyelets", "sp:eyeletSpec", "sp:eyeletPlace"]] as [string, string, string][] : []),
    ["mainLabel", "sp:mainLabel", "sp:mainPlace"], ["sizeLabel", "sp:sizeLabel", "sp:sizePlace"], ["careLabel", "sp:careLabel", "sp:carePlace"],
  ];
  const fab = FABRICS.find((k) => spec.fabric.toLowerCase().includes(k));
  const colours = Object.entries(spec.colors ?? {}).filter(([, hex]) => typeof hex === "string") as [string, string][];
  return (
    <section className="sheet sheet-spec">
      <h2>{t("pw:sp:title")}</h2>
      <h3>{t("pw:sp:stitches")}</h3>
      <table className="grid spec-tbl"><thead><tr><th>{t("pw:sp:operation")}</th><th>{t("pw:sp:spec")}</th></tr></thead>
        <tbody>{stitches.map(([a, b]) => <tr key={a}><th scope="row">{t(`pw:${a}`)}</th><td>{t(`pw:${b}`)}</td></tr>)}</tbody></table>
      <h3>{t("pw:sp:trims")}</h3>
      <table className="grid spec-tbl"><thead><tr><th>{t("pw:sp:trim")}</th><th>{t("pw:sp:sizeSpec")}</th><th>{t("pw:sp:placement")}</th></tr></thead>
        <tbody>{trims.map(([item, size, place]) => <tr key={item}><th scope="row">{t(item)}</th><td>{t(`pw:${size}`)}</td><td>{t(`pw:${place}`)}</td></tr>)}
          <tr><th scope="row">{t("pw:sp:packing")}</th><td colSpan={2}>{t("pw:sp:packingSpec")}</td></tr></tbody></table>
      <h3>{t("pw:sp:fabric")}</h3>
      <table className="grid spec-tbl"><tbody>
        <tr><th scope="row">{t("fabric")}</th><td>{t(`v:fabric:${spec.fabric.charAt(0).toUpperCase() + spec.fabric.slice(1)}`)}</td></tr>
        {fab && <tr><th scope="row">{t("pw:sp:composition")}</th><td>{t(`pw:fab:${fab}:c`)}</td></tr>}
        {fab && <tr><th scope="row">{t("pw:sp:weight")}</th><td>{t(`pw:fab:${fab === "wool" && !tailored ? "woolLight" : fab}:w`)}</td></tr>}
        <tr><th scope="row">{t("pw:sp:widthCut")}</th><td>{input.layout?.fabricWidthCm ?? 150} cm</td></tr>
        <tr><th scope="row">{t("pw:sp:shrinkage")}</th><td>{t(knit ? "pw:sp:shrinkKnit" : "pw:sp:shrinkWoven")}</td></tr>
        <tr><th scope="row">{t("pw:sp:colour")}</th><td>{t("pw:sp:colourSpec")}
          {colours.length > 0 && <ul className="swatches">{colours.map(([part, hex]) => <li key={part}><span className="swatch" style={{ background: hex }} />{t(`p:${part}`)} <code>{hex}</code></li>)}</ul>}</td></tr>
        <tr><th scope="row">{t("pw:sp:fastness")}</th><td>{t("pw:sp:fastnessSpec")}</td></tr>
      </tbody></table>
    </section>
  );
}
