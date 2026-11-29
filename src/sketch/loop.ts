// The sketch quality loop (docs/sketch-loop.md): draw a test set live, front + back + photo, exactly as the app
// does, and render one contact sheet per brief so a person can critique it like a technical designer.
//   node --env-file=.env --import tsx src/sketch/loop.ts [--out DIR] [--only id,id] [--round N]
// Per brief: front with photo: true (as generateSketch), back without (as drawBackView), parts by indexParts.
// Writes DIR/<id>.png (sheet), DIR/<id>.json (requests, parts, unindexed names, timings) and DIR/summary.json.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { drawFromBody } from "../../server/routes/draw.ts";
import { revise } from "../../server/routes/command.ts";
import { draw } from "../../server/f13.ts";
import { motifRequest } from "../voice/tools.ts";
import { matchColours } from "./colours.ts";
import { components, indexParts, nameButtons, partOf } from "./indexParts.ts";
import { dropRuledOut, markRuledOut, ruledOut, suppressedIds } from "./suppress.ts";
import type { Garment } from "../contract.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

export interface Case { id: string; brief: string; garment: Garment; lang: "en" | "es" | "de"; must: string[]; edit?: { base: string; change: string } }

/** The 7 start-page designs (src/app/DesignPanel.tsx) and harder briefs across all 11 garments and 3 languages. */
export const CASES: Case[] = [
  { id: "d1-oxford", brief: "Light blue oxford shirt, button-down collar, chest pocket", garment: "shirt", lang: "en", must: ["body", "collar", "sleeve", "cuff", "pocket", "placket"] },
  { id: "d2-wrap", brief: "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves", garment: "dress", lang: "en", must: ["bodice", "skirt", "sleeve"] },
  { id: "d3-wideleg", brief: "High-waisted wide-leg trousers in camel wool", garment: "trousers", lang: "en", must: ["leg", "waistband"] },
  { id: "d4-coat", brief: "Black double-breasted wool coat with peak lapels", garment: "coat", lang: "en", must: ["body", "sleeve", "lapel"] },
  { id: "d5-hoodie", brief: "Grauer Hoodie mit Kängurutasche und Kordelzug", garment: "hoodie", lang: "de", must: ["body", "sleeve", "hood", "pocket"] },
  { id: "d6-falda", brief: "Falda plisada azul marino hasta la rodilla", garment: "skirt", lang: "es", must: ["skirt", "waistband"] },
  { id: "d7-wedding", brief: "somethin for a summer weding, flowy, pastel pink, no sleeves", garment: "dress", lang: "en", must: ["bodice", "skirt"] },
  { id: "h01-hidden", brief: "Navy cotton shirt with a hidden placket, spread collar, barrel cuffs and a box pleat at the back", garment: "shirt", lang: "en", must: ["body", "collar", "sleeve", "cuff", "placket"] },
  { id: "h02-bow", brief: "Ivory silk blouse with a pussy-bow neck tie, ruffled front and long balloon sleeves", garment: "blouse", lang: "en", must: ["body", "sleeve", "belt"] },
  { id: "h03-peterpan", brief: "Blusa de popelina blanca con cuello Peter Pan y mangas cortas abullonadas", garment: "blouse", lang: "es", must: ["body", "collar", "sleeve"] },
  { id: "h04-star", brief: "Black cotton t-shirt with a large white star print on the chest", garment: "t-shirt", lang: "en", must: ["body", "sleeve"] },
  { id: "h05-ringer", brief: "Two-tone ringer t-shirt: white body, navy neck rib and navy sleeve bands", garment: "t-shirt", lang: "en", must: ["body", "sleeve"] },
  { id: "h06-etui", brief: "Schwarzes Etuikleid ohne Ärmel, knielang, mit Gehschlitz hinten", garment: "dress", lang: "de", must: ["bodice", "skirt"] },
  { id: "h07-tiered", brief: "Red linen midi dress with thin straps, a square neckline and a tiered ruffled skirt", garment: "dress", lang: "en", must: ["bodice", "skirt", "strap"] },
  { id: "h08-cargo", brief: "Khaki cargo trousers with flap cargo pockets on the thighs, belt loops and drawstring ankles", garment: "trousers", lang: "en", must: ["leg", "waistband", "pocket"] },
  { id: "h09-chino", brief: "Pantalón chino beige con pinzas delanteras y bajos vueltos", garment: "trousers", lang: "es", must: ["leg", "waistband"] },
  { id: "h10-shorts", brief: "Light-wash denim shorts with a frayed hem, five pockets and a button fly", garment: "shorts", lang: "en", must: ["leg", "waistband", "pocket"] },
  { id: "h11-aline", brief: "A-line denim skirt with a front button placket and two patch pockets, above the knee", garment: "skirt", lang: "en", must: ["skirt", "waistband", "pocket"] },
  { id: "h12-blazer", brief: "Single-breasted navy blazer with notch lapels, two flap pockets and a chest welt pocket", garment: "jacket", lang: "en", must: ["body", "sleeve", "lapel", "pocket"] },
  { id: "h13-trench", brief: "Beiger Trenchcoat, zweireihig, mit Gürtel und Schulterklappen", garment: "coat", lang: "de", must: ["body", "sleeve", "belt", "collar"] },
  { id: "h14-zip", brief: "Olive zip-up hoodie with two side pockets, ribbed cuffs and hem, no kangaroo pocket", garment: "hoodie", lang: "en", must: ["body", "sleeve", "hood", "placket"] },
  { id: "h15-bib", brief: "Sleeveless denim jumpsuit with a bib front, adjustable straps and wide legs", garment: "jumpsuit", lang: "en", must: ["leg", "strap"] },
  { id: "h16-mono", brief: "Mono negro de manga larga con cinturón y escote en V", garment: "jumpsuit", lang: "es", must: ["sleeve", "leg", "belt"] },
  { id: "h17-bomber", brief: "Grüne Bomberjacke mit Reißverschluss, Rippbündchen und Ärmeltasche", garment: "jacket", lang: "de", must: ["body", "sleeve", "cuff", "placket"] },
];

/** Edits on top of a test-set design: the change goes through the edit loop's revise step (as change_design does),
 *  then front + back are drawn from the revised request. `must` lists parts the edited drawing must still have. */
export const EDITS: Case[] = [
  { id: "e1-bee", brief: "", garment: "shirt", lang: "en", must: ["body", "collar", "sleeve", "pocket"], edit: { base: "d1-oxford", change: "add a small embroidered bee on the chest pocket" } },
  { id: "e2-bolt", brief: "", garment: "t-shirt", lang: "en", must: ["body", "sleeve"], edit: { base: "h04-star", change: "replace the star with a big red lightning bolt" } },
  { id: "e3-backprint", brief: "", garment: "hoodie", lang: "en", must: ["body", "sleeve", "hood", "pocket"], edit: { base: "d5-hoodie", change: "add a large white smiley face print on the back" } },
  { id: "e4-maxi", brief: "", garment: "dress", lang: "en", must: ["bodice", "skirt", "sleeve"], edit: { base: "d2-wrap", change: "make it maxi length" } },
  { id: "e5-stripes", brief: "", garment: "trousers", lang: "en", must: ["leg", "waistband"], edit: { base: "d3-wideleg", change: "add thin navy pinstripes" } },
  { id: "e6-kurz", brief: "", garment: "shirt", lang: "de", must: ["body", "collar", "sleeve"], edit: { base: "d1-oxford", change: "kurze Ärmel und Kragen in Dunkelblau" } },
  { id: "e7-flores", brief: "", garment: "dress", lang: "es", must: ["bodice", "skirt", "strap"], edit: { base: "h07-tiered", change: "añade un estampado de pequeñas flores blancas" } },
  { id: "e8-logo", brief: "", garment: "jacket", lang: "en", must: ["body", "sleeve", "lapel"], edit: { base: "h12-blazer", change: "add a gold embroidered crest on the chest welt pocket" } },
];

/** Graphics drawn alone for place_graphic (src/voice/tools.ts motifRequest). */
export const MOTIFS = ["put a bee on the chest", "a red rose", "a small lightning bolt", "a skull on the sleeve", "a palm tree", "the word PARIS"];

const IGNORED = /\b(button|buttons|buttonhole|botón|knopf|label|etiqueta|rivet|ruled out|seam|stitching|topstitching)\b/i;

function arg(name: string) { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; }

async function runCase(c: Case, bases: Map<string, string>) {
  const t0 = Date.now();
  let changed = "";
  if (c.edit) {
    const baseCase = CASES.find((x) => x.id === c.edit!.base)!;
    const baseReq = bases.get(c.edit.base) ?? (await drawFromBody({ brief: baseCase.brief, photo: true })).request;
    const rev = await revise({ brief: baseCase.brief, request: baseReq, change: c.edit.change, garment: c.garment });
    c = { ...c, brief: `${baseCase.brief} + ${c.edit.change}` };
    changed = rev.request;
  }
  const front = (changed ? await drawFromBody({ request: changed, photo: true }) : await drawFromBody({ brief: c.brief, photo: true })) as Awaited<ReturnType<typeof drawFromBody>> & { png?: string };
  const back = await drawFromBody({ request: front.request, view: "back" });
  const g = (front.garment ?? c.garment) as Garment;
  const sheet = (svg0: string) => {
    const svg = markRuledOut(nameButtons(svg0), c.brief);
    const parts = dropRuledOut(indexParts(svg, g), c.brief, g);
    const all = components(svg);
    const indexed = new Set(Object.values(parts).flat());
    const hidden = suppressedIds({ svg, parts }, ruledOut(c.brief, front.request, null));
    // Names indexParts leaves out on purpose (buttons, seams, labels: partOf -> null) are not "unindexed".
    const unindexed = all.filter((x) => !indexed.has(x.id) && !IGNORED.test(x.name ?? "") && !(x.name && partOf(x.name) === null)).map((x) => x.name ?? `(${x.id})`);
    return { svg, parts, names: all.map((x) => x.name), unindexed, hidden };
  };
  const F = sheet(front.svg), B = sheet(back.svg);
  const missing = c.must.filter((p) => !(F.parts as Record<string, string[]>)[p]?.length);
  const colour = colourDiff(F.svg, F.parts, B.svg, B.parts);           // F13's own drift
  const matched = matchColours(B, F);                                    // what the app shows (generate.ts)
  B.svg = matched.svg;
  const after = colourDiff(F.svg, F.parts, B.svg, B.parts);
  // Same garment front and back: the drawn outline's height/width should match (a romper front with a full-length
  // back, a cropped back, two garments side by side all change it).
  const aspect = (svg: string) => { const bs = components(svg).map((c) => c.bbox).filter(Boolean) as [number, number, number, number][]; if (!bs.length) return 0; const w = Math.max(...bs.map((b) => b[2])) - Math.min(...bs.map((b) => b[0])); const h = Math.max(...bs.map((b) => b[3])) - Math.min(...bs.map((b) => b[1])); return h / (w || 1); };
  const shape = { front: +aspect(F.svg).toFixed(2), back: +aspect(B.svg).toFixed(2) };
  const shapeOff = Math.abs(shape.front - shape.back) / Math.max(shape.front, shape.back, 0.01) > 0.2;
  return {
    ...c, request: front.request, backRequest: back.request, garmentOut: front.garment, png: front.png,
    front: F, back: B, missing, shape, shapeOff, colour: { ...colour, repainted: matched.changed, after: after.bad }, ms: Date.now() - t0, cached: front.cached && back.cached,
  };
}

// ---------- front/back colour consistency ----------
const hex = (c: string) => { const m = c.trim().toLowerCase().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/); if (!m) return null; const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1]; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
/** The main fill of a part: the fill covering the largest bbox area across that part's groups. */
export function partColour(svg: string, ids: string[] = []): string | null {
  const area = new Map<string, number>();
  const comps = components(svg);
  for (const id of ids) {
    const start = svg.search(new RegExp(`<g\\b[^>]*\\bid="${id}"`));
    if (start < 0) continue;
    const next = svg.slice(start + 5).search(/<g\b[^>]*\bid="component-\d+"/);
    const frag = svg.slice(start, next < 0 ? undefined : start + 5 + next);
    const b = comps.find((x) => x.id === id)?.bbox;
    const a = b ? (b[2] - b[0]) * (b[3] - b[1]) : 1;
    // F13 puts the real fill on each <path>; the group's fill="#000000" is only a default.
    const fills = [...frag.matchAll(/<(?:path|circle|rect|ellipse|polygon)\b[^>]*?\bfill="(#[0-9a-fA-F]{3,6})"/g)].map((m) => m[1].toLowerCase());
    if (fills[0]) area.set(fills[0], (area.get(fills[0]) ?? 0) + a);
  }
  return [...area.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
}
const MAIN_PARTS = ["body", "bodice", "skirt", "leg", "sleeve", "hood", "collar", "waistband", "cuff", "strap"];
/** Parts whose main colour differs between front and back (RGB distance > 60). */
export function colourDiff(fs: string, fp: Record<string, string[]>, bs: string, bp: Record<string, string[]>) {
  const out: { part: string; front: string; back: string; d: number }[] = [];
  for (const p of MAIN_PARTS) {
    const f = partColour(fs, fp[p]), b = partColour(bs, bp[p]);
    const fr = f && hex(f), br = b && hex(b);
    if (!fr || !br) continue;
    const d = Math.round(Math.hypot(fr[0] - br[0], fr[1] - br[1], fr[2] - br[2]));
    out.push({ part: p, front: f!, back: b!, d });
  }
  return { parts: out, bad: out.filter((x) => x.d > 60) };
}

const PALETTE: Record<string, string> = {
  body: "#9ecae1", bodice: "#9ecae1", collar: "#fd8d3c", sleeve: "#a1d99b", cuff: "#31a354", pocket: "#e377c2",
  placket: "#ffbb78", skirt: "#c5b0d5", waistband: "#8c564b", leg: "#c7e9c0", hood: "#f7b6d2", lapel: "#ff7f0e",
  strap: "#bcbd22", belt: "#d62728", yoke: "#17becf", hem: "#7f7f7f", lining: "#dbdb8d",
};

const svgUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
const img = (svg: string) => `<div style="flex:1;border:1px solid #ddd"><img src="${svgUrl(svg)}" style="width:100%;height:100%;object-fit:contain"></div>`;
/** Red outlines only, to lay over the photo. */
const outline = (svg: string) => svg.replace(/<svg\b([^>]*)>/, `<svg$1><style>*{fill:none !important;stroke:#e00 !important;stroke-width:2px !important}</style>`);

function tinted(svg: string, parts: Record<string, string[]>) {
  const css = Object.entries(parts).flatMap(([p, ids]) => ids.map((id) => `#${id} *{fill:${PALETTE[p] ?? "#ccc"} !important}`)).join("");
  return svg.replace(/<svg\b([^>]*)>/, `<svg$1><style>${css}</style>`);
}

/** Each motif as place_graphic asks for it, side by side. */
async function motifSheet(out: string) {
  const rs = await Promise.all(MOTIFS.map(async (m) => {
    const request = motifRequest(m);
    try { return { m, request, svg: (await draw({ request })).svg }; } catch (e) { return { m, request, svg: "", err: String((e as Error).message) }; }
  }));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 260 * rs.length, height: 300 } });
  await page.setContent(`<body style="margin:0;display:flex;font:11px system-ui">${rs.map((r) => `<div style="width:260px;height:300px;border:1px solid #ddd"><div style="height:40px">${r.request}${"err" in r ? ` <b>${r.err}</b>` : ""}</div>${r.svg ? `<img src="${svgUrl(r.svg)}" style="width:100%;height:255px;object-fit:contain">` : ""}</div>`).join("")}</body>`, { waitUntil: "load" });
  await page.screenshot({ path: path.join(out, "motifs.png") });
  await browser.close();
  for (const r of rs) console.log(`motif ${r.svg ? "ok " : "ERR"} ${r.request} | ${[...new Set([...r.svg.matchAll(/<!--\s*([\s\S]*?)\s*-->/g)].map((x) => x[1]))].join(", ")}`);
}

async function main() {
  const out = arg("--out") ?? path.resolve("tmp-sketch-loop");
  const only = arg("--only")?.split(",");
  await mkdir(out, { recursive: true });
  const all = [...CASES, ...(process.argv.includes("--no-edits") ? [] : EDITS)];
  const cases = all.filter((c) => !only || only.includes(c.id));
  // At most N cases in flight: F13 fails more ("picture could not be made") when flooded.
  const N = Number(arg("--parallel") ?? 6);
  const bases = new Map<string, string>();
  const results: Awaited<ReturnType<typeof runCase>>[] | { id: string; error: string }[] = [];
  const order = [...cases.filter((c) => !c.edit), ...cases.filter((c) => c.edit)];
  let next = 0;
  await Promise.all(Array.from({ length: N }, async () => {
    while (next < order.length) {
      const c = order[next++];
      const r = await runCase(c, bases).catch((e) => ({ ...c, error: String(e?.message ?? e) }));
      if (!("error" in r)) bases.set(c.id, r.request);
      (results as unknown[]).push(r);
    }
  }));
  (results as { id: string }[]).sort((a, b) => order.findIndex((c) => c.id === a.id) - order.findIndex((c) => c.id === b.id));
  if (!only && !process.argv.includes("--no-motifs")) await motifSheet(out);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 560 } });
  const summary = [];
  for (const r of results as (Awaited<ReturnType<typeof runCase>> | (Case & { error: string }))[]) {
    if ("error" in r) { console.log(`ERR  ${r.id}: ${r.error}`); summary.push({ id: r.id, error: r.error }); continue; }
    const legend = (s: typeof r.front) => Object.entries(s.parts).map(([p, ids]) => `<b style="background:${PALETTE[p] ?? "#ccc"}">${p}</b>×${ids.length}`).join(" ");
    const html = `<html><body style="margin:0;font:12px system-ui;background:#fff">
      <div style="padding:4px 8px;height:62px;overflow:hidden"><b>${r.id}</b> · ${r.brief}<br><i>${r.request}</i> ‖ <i style="color:#666">${r.backRequest}</i><br>
      F: ${legend(r.front)} ${r.missing.length ? `<b style="color:red">MISSING ${r.missing.join(",")}</b>` : ""} ${r.front.unindexed.length ? `<span style="color:#c00">unindexed: ${r.front.unindexed.join(" | ")}</span>` : ""} ${r.front.hidden.length ? `hidden ${r.front.hidden.length}` : ""}<br>
      B: ${legend(r.back)} ${r.colour.bad.length ? `<b style="color:#b60">drift ${r.colour.bad.map((x) => `${x.part} ${x.front}→${x.back}`).join(", ")} (repainted ${r.colour.repainted.join(",")})</b>` : ""} ${r.shapeOff ? `<b style="color:red">SHAPE front h/w ${r.shape.front} vs back ${r.shape.back}</b>` : ""} ${r.colour.after.length ? `<b style="color:red">COLOUR after ${r.colour.after.map((x) => x.part).join(",")}</b>` : ""} ${r.back.unindexed.length ? `<span style="color:#c00">unindexed: ${r.back.unindexed.join(" | ")}</span>` : ""}</div>
      <div style="display:flex;gap:4px;height:490px">
       ${img(r.front.svg)}${img(tinted(r.front.svg, r.front.parts))}
       <div style="flex:1;border:1px solid #ddd;position:relative">${r.png ? `<img src="data:image/png;base64,${r.png}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain">` : "no photo"}</div>
       <div style="flex:1;border:1px solid #ddd;position:relative">${r.png ? `<img src="data:image/png;base64,${r.png}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain">` : ""}<img src="${svgUrl(outline(r.front.svg))}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:.7"></div>
       ${img(r.back.svg)}${img(tinted(r.back.svg, r.back.parts))}
      </div></body></html>`;
    await page.setContent(html, { waitUntil: "load" });
    await page.screenshot({ path: path.join(out, `${r.id}.png`) });
    const { png: _png, front, back, ...rest } = r;
    const row = { ...rest, colour: r.colour, shape: r.shape, shapeOff: r.shapeOff, front: { parts: front.parts, names: front.names, unindexed: front.unindexed, hidden: front.hidden.length }, back: { parts: back.parts, names: back.names, unindexed: back.unindexed }, photo: Boolean(r.png) };
    await writeFile(path.join(out, `${r.id}.json`), JSON.stringify(row, null, 1));
    summary.push(row);
    console.log(`${r.missing.length || front.unindexed.length ? "WARN" : "ok  "} ${r.id.padEnd(13)} ${String(r.ms).padStart(6)} ms ${r.cached ? "cache" : "live "} F[${Object.keys(front.parts).join(",")}] B[${Object.keys(back.parts).join(",")}]${r.missing.length ? ` MISSING ${r.missing.join(",")}` : ""}${front.unindexed.length ? ` unindexed ${front.unindexed.join("|")}` : ""}${back.unindexed.length ? ` back-unindexed ${back.unindexed.join("|")}` : ""}${r.colour.bad.length ? ` drift ${r.colour.bad.map((x) => `${x.part}:${x.front}->${x.back}`).join(",")}` : ""}${r.colour.after.length ? ` COLOUR-AFTER ${r.colour.after.map((x) => x.part).join(",")}` : ""}${r.shapeOff ? ` SHAPE front ${r.shape.front} vs back ${r.shape.back}` : ""}`);
    console.log(`     B: ${r.backRequest}`);
    console.log(`     ${r.request}`);
  }
  await writeFile(path.join(out, "summary.json"), JSON.stringify(summary, null, 1));
  await browser.close();
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
