// Sketch stage check. Run with the server up (npm run dev):  npx tsx src/sketch/check.ts [--live]
//  1. indexParts on the mock sketches matches mocks/sketch_parts.json.
//  2. Every demo and extra brief, front and back: POST /api/draw, time it, and check the drawing's parts
//     (every non-button group indexed, the parts each garment must have). From cache unless --live is given,
//     in which case uncached briefs are drawn by F13 (slow, ~15 s each, queued).
//  3. Unit checks: garment detection (en/es/de), German compounds, view swap.
import { readFileSync } from "node:fs";
import type { Garment, PartName } from "../contract.ts";
import { ALIASES, components, indexParts, nameButtons, partOf } from "./indexParts.ts";
import { detectGarment, negatedParts, positivePhrasing, withClosure, withView } from "./request.ts";
import { dropRuledOut, markRuledOut, ruledOut, suppressedIds } from "./suppress.ts";
import { matchColours } from "./colours.ts";
import { withGraphics } from "./graphics.ts";
import { garmentPhrase } from "../../server/routes/draw.ts";

const API = process.env.API ?? `http://localhost:${process.env.PORT ?? 8787}`;
let failures = 0;
const ok = (cond: boolean, line: string) => { if (!cond) failures++; console.log(`${cond ? "ok  " : "FAIL"} ${line}`); };

// 1. Mocks ------------------------------------------------------------------------------------------------------
const expected = JSON.parse(readFileSync("mocks/sketch_parts.json", "utf8")) as Record<string, Record<string, string[]>>;
for (const [file, byName] of Object.entries(expected)) {
  const want: Record<string, string[]> = {};
  for (const [name, ids] of Object.entries(byName)) {
    const p = ALIASES[name];
    if (p) (want[p] ??= []).push(...ids);
  }
  const got = indexParts(readFileSync(`mocks/${file}`, "utf8"), "shirt") as Record<string, string[]>;
  const same = Object.keys({ ...want, ...got }).every((p) => [...(want[p] ?? [])].sort().join() === [...(got[p] ?? [])].sort().join());
  ok(same, `mock ${file}: ${Object.keys(got).join(", ")}`);
  for (const need of ["collar", "sleeve", "cuff", "body", "placket"]) ok(Boolean(got[need]?.length), `mock ${file} has ${need}`);
}

// 3. Units ------------------------------------------------------------------------------------------------------
const garments: [string, Garment][] = [
  ["Grauer Hoodie mit Kängurutasche", "hoodie"], ["Rotes Sommerkleid mit Spaghettiträgern", "dress"],
  ["Falda plisada azul marino", "skirt"], ["Vestido camisero de lino", "dress"], ["Wide-leg trousers", "trousers"],
  ["Jeansjacke, kurz", "jacket"], ["Camiseta blanca", "t-shirt"], ["Kapuzenpullover in Grau", "hoodie"],
  ["Shirt dress in silk", "dress"], ["Black wool coat", "coat"], ["Weite Hose aus Leinen", "trousers"],
];
for (const [text, g] of garments) ok(detectGarment(text) === g, `detectGarment("${text}") = ${detectGarment(text)}`);
const names: [string, PartName][] = [
  ["kängurutasche", "pocket"], ["hosenbein", "leg"], ["ärmelbündchen", "cuff"], ["pant leg", "leg"],
  ["hoodie exterior", "hood"], ["left sleeve", "sleeve"], ["bolsillo del pecho", "pocket"], ["kapuze", "hood"],
  ["waist tie", "belt"], ["peak lapel", "lapel"], ["spaghetti strap", "strap"], ["pretina", "waistband"],
];
for (const [n, p] of names) ok(partOf(n) === p, `partOf("${n}") = ${partOf(n)}`);
ok(withView("a red dress, front view, laid flat", "back") === "a red dress, back view, laid flat", "withView front -> back");
// Names seen in the sketch loop (docs/sketch-loop.md): garment + "body" is the body, not the hood; a coat's skirt is
// its body; ankle drawstrings are not a hood; prints and panels are the body.
const loopNames: [string, Garment, PartName][] = [
  ["hoodie body", "hoodie", "body"], ["hoodie hood", "hoodie", "hood"], ["coat skirt", "coat", "body"], ["front ruffle", "blouse", "body"],
  ["bib panel", "jumpsuit", "bodice"], ["star print", "t-shirt", "body"], ["crotch", "jumpsuit", "leg"], ["blouse panel", "blouse", "body"],
  ["side panel", "skirt", "skirt"], ["front pleat", "trousers", "leg"], ["sleeve vent", "shirt", "sleeve"], ["upper bodice", "blouse", "body"],
];
for (const [n, g, want] of loopNames) {
  const svg = `<svg viewBox="0 0 100 100"><g id="component-1"><g><!--${n}--><path d="M10 10L90 10L90 90Z" fill="#123456"/></g></g></svg>`;
  const got = Object.entries(indexParts(svg, g)).find(([, ids]) => ids.includes("component-1"))?.[0];
  ok(got === want, `indexParts "${n}" on a ${g} = ${got}`);
}
{
  const svg = `<svg viewBox="0 0 100 100"><g id="component-1"><g><!--trouser leg--><path d="M10 0L90 0L90 100L10 100Z" fill="#998866"/></g></g><g id="component-2"><g><!--drawstring--><path d="M20 95L25 99Z" fill="#998866"/></g></g></svg>`;
  const parts = indexParts(svg, "trousers");
  ok(!parts.hood && Boolean(parts.cuff?.includes("component-2")), `ankle drawstring on trousers -> ${Object.keys(parts).join(",")}`);
}
ok(negatedParts("Olive zip-up hoodie with two side pockets, no kangaroo pocket").length === 0, "no kangaroo pocket + side pockets: pockets stay");
ok(!/kangaroo|plain chest/.test(positivePhrasing("Olive hoodie with two side pockets, no kangaroo pocket")), `positivePhrasing drops "no kangaroo pocket": "${positivePhrasing("Olive hoodie with two side pockets, no kangaroo pocket")}"`);
ok(garmentPhrase("a red dress with straps, front view, laid flat") === "a red dress with straps", "garmentPhrase strips view words");
// Front and back in the same colours: the back's parts are repainted onto the front's main colours.
{
  const mk = (body: string, sleeve: string) => `<svg viewBox="0 0 100 100"><g id="component-1"><g><!--body--><path d="M30 10L70 10L70 90L30 90Z" fill="${body}"/></g></g><g id="component-2"><g><!--sleeve--><path d="M0 10L30 10L30 60L0 60Z" fill="${sleeve}"/></g></g><g id="component-3"><g><!--star print--><path d="M45 40L55 40L50 50Z" fill="#ffffff"/></g></g></svg>`;
  const front = mk("#1a3d8f", "#1a3d8f"), back = mk("#6f8fd8", "#1b3e90");
  const r = matchColours({ svg: back, parts: indexParts(back, "t-shirt") }, { svg: front, parts: indexParts(front, "t-shirt") });
  ok(r.changed.join() === "body" && r.svg.includes('fill="#1a3d8f"') && r.svg.includes('fill="#1b3e90"') && r.svg.includes('fill="#ffffff"'),
    `matchColours repaints the drifted body only, keeps the print: ${r.changed.join(",")}`);
}
// A gold bee on a blue body is not the body's colour, and a 200-apart "drift" is a misreading: no repaint.
{
  const mk = (body: string) => `<svg viewBox="0 0 100 100"><g id="component-1"><g><!--shirt body--><path d="M30 10L70 10L70 90L30 90Z" fill="${body}"/></g></g><g id="component-2"><g><!--bee embroidery--><path d="M0 0L100 0L100 100L0 100Z" fill="#8f7b1d"/></g></g></svg>`;
  const front = mk("#a1c1eb"), back = mk("#b3cbf1");
  const r = matchColours({ svg: back, parts: indexParts(back, "shirt") }, { svg: front, parts: indexParts(front, "shirt") });
  ok(r.changed.length === 0, `matchColours ignores a motif on the part: ${r.changed.join(",") || "nothing repainted"}`);
}

// Negations: F13 ignores "no X", so we detect them, phrase them positively, and hide what it draws anyway.
const negs: [string, string[]][] = [
  ["Short sleeve black shirt, men. no buttons", ["buttons"]], ["Hemd ohne Knöpfe und ohne Brusttasche", ["buttons", "pocket"]],
  ["Camisa sin botones, sin bolsillos", ["buttons", "pocket"]], ["Collarless linen shirt", ["collar"]],
  ["Sleeveless red dress", ["sleeve"]], ["A buttonless overshirt", ["buttons"]], ["Light blue oxford shirt, chest pocket", []],
  // typos from real briefs
  ["sleveless shirt, no colar, no pocket", ["pocket", "collar", "sleeve"]], ["no buton shirt", ["buttons"]],
  ["sleevless top without pockit", ["pocket", "sleeve"]], ["light blu oxfrd shrit, buton-down colar, chest pockit", []],
];
for (const [text, want] of negs) {
  const got = negatedParts(text);
  ok(JSON.stringify(got) === JSON.stringify(want), `negatedParts("${text}") = [${got.join(", ")}]`);
}
// F13 named the six buttons of this shirt "placket" (chain check "short-mandarin"): they become buttons.
{
  const svg = nameButtons(readFileSync("src/sketch/samples/placket-buttons.svg", "utf8"));
  const names = components(svg).map((c) => c.name);
  ok(names.filter((n) => n === "button").length === 6 && names.filter((n) => n === "placket").length === 1,
    `nameButtons: ${names.filter((n) => n === "button").length} buttons, ${names.filter((n) => n === "placket").length} placket`);
}
// "No buttons": F13 still drew a placket and 3 buttons (chain check "no-buttons"). They are marked in the drawing.
{
  const raw = JSON.parse(readFileSync("cache/01814ee9c082e596226854ac7889796b093bb728.json", "utf8")).svg as string;
  const svg = markRuledOut(nameButtons(raw), "Navy pullover shirt with no buttons, spread collar, long sleeves");
  const named = components(svg).filter((c) => c.name && /\bbutton/.test(c.name)).length;
  const parts = indexParts(svg, "shirt");
  ok(named === 0 && suppressedIds({ svg, parts }, ["buttons"]).length === 3 && !Object.values(parts).flat().some((id) => /data-brief-out/.test(id)),
    `markRuledOut: ${named} button groups left, ${suppressedIds({ svg, parts }, ["buttons"]).length} still covered by the panel`);
  ok(markRuledOut(raw, "Navy shirt with buttons") === raw, "markRuledOut leaves a buttoned brief alone");
}
// "a clean plain chest" made F13 leave the buttons off a shirt, so shirt requests name their closure.
ok(withClosure("a black shirt with a clean plain chest", "Black shirt, no pocket", "shirt").endsWith("with buttons down the front"), "withClosure adds a placket to a shirt");
ok(withClosure("a navy shirt with a plain pullover front", "Navy shirt, no buttons", "shirt") === "a navy shirt with a plain pullover front", "withClosure leaves a no-buttons shirt alone");
ok(withClosure("a red dress", "Red dress", "dress") === "a red dress", "withClosure leaves a dress alone");
ok(!/\bno buttons\b/i.test(positivePhrasing("black shirt, no buttons")), `positivePhrasing: "${positivePhrasing("black shirt, no buttons")}"`);
ok(ruledOut("plain shirt", undefined, { features: { closure: "pullover" } }).includes("buttons"), "spec closure pullover rules out buttons");

// Placed graphics show on the sketch: a chest graphic on front_left lands on the viewer's right on the front view,
// is absent from the back view; a back graphic only on the back.
{
  const svg = readFileSync("mocks/sketch.svg", "utf8");
  const parts = indexParts(svg, "shirt");
  const pieces = JSON.parse(readFileSync("mocks/pieces_M.json", "utf8")).pieces as import("../contract.ts").Piece[];
  const motif = `<svg viewBox="0 0 10 10"><g id="component-1"><circle cx="5" cy="5" r="4" fill="#e8b400"/></g></svg>`;
  for (const p of pieces) p.graphics = p.id === "front_left" ? [{ id: "g1", svg: motif, x: 15, y: 25, widthCm: 8, rotateDeg: 0 }] : [];
  const f = withGraphics({ svg, parts }, pieces, "front"), b = withGraphics({ svg, parts }, pieces, "back");
  const x = Number(f.match(/data-graphic="graphic-g1" x="([\d.-]+)"/)?.[1]);
  const xs = components(svg).flatMap((c) => (c.bbox ? [c.bbox[0], c.bbox[2]] : []));
  ok(x > (Math.min(...xs) + Math.max(...xs)) / 2 && b === svg && !/id="component-1"[\s\S]*id="component-1"/.test(f.slice(svg.length - 10)),
    `withGraphics: chest graphic at x=${x} on the front (viewer's right), none on the back`);
}

// 2. Drawings ---------------------------------------------------------------------------------------------------
const BRIEFS: [string, Garment, PartName[]][] = [
  ["Light blue oxford shirt, button-down collar, chest pocket", "shirt", ["body", "sleeve", "collar", "cuff"]],
  ["White linen shirt, mandarin collar, short sleeves", "shirt", ["body", "sleeve", "collar"]],
  ["Striped poplin shirt, spread collar, French cuffs", "shirt", ["body", "sleeve", "collar", "cuff"]],
  ["Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves", "dress", ["bodice", "skirt", "sleeve"]],
  ["High-waisted wide-leg trousers in camel wool", "trousers", ["leg", "waistband"]],
  ["Black double-breasted wool coat with peak lapels", "coat", ["body", "sleeve", "lapel"]],
  ["Grauer Hoodie mit Kängurutasche und Kordelzug", "hoodie", ["body", "sleeve", "hood", "pocket"]],
  ["Pleated navy midi skirt with a wide waistband", "skirt", ["skirt", "waistband"]],
  ["Oversized white cotton t-shirt with a crew neck and a small chest pocket", "t-shirt", ["body", "sleeve"]],
  ["Cropped denim jacket with flap chest pockets and metal buttons", "jacket", ["body", "sleeve", "pocket"]],
  ["Falda plisada azul marino hasta la rodilla", "skirt", ["skirt"]],
  ["Rotes Sommerkleid mit Spaghettiträgern und Rüschensaum", "dress", ["bodice", "skirt"]],
];
const live = process.argv.includes("--live");
const IGNORED = /\b(button|buttons|buttonhole|botón|knopf|label|etiqueta|rivet)\b/;

async function post(body: Record<string, unknown>) {
  const t = performance.now();
  const r = await fetch(`${API}/api/draw`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, j: await r.json(), ms: Math.round(performance.now() - t) };
}

async function main() {
  try { await fetch(`${API}/api/health`); } catch { console.log(`FAIL server not reachable at ${API}; start it with npm run dev`); process.exit(1); }
  const times: number[] = [];
  await Promise.all(BRIEFS.flatMap(([brief, garment, must]) => (["front", "back"] as const).map(async (view) => {
    const { status, j, ms } = await post({ brief, view });
    if (status !== 200) { ok(false, `${view} "${brief}": ${status} ${j.error}`); return; }
    if (j.cached) times.push(ms);
    else if (!live) console.log(`note ${view} "${brief}" was not cached; drawn live in ${ms} ms`);
    const parts = indexParts(j.svg, j.garment) as Record<string, string[]>;
    const groups = components(j.svg).filter((c) => !IGNORED.test(c.name ?? ""));
    const indexed = new Set(Object.values(parts).flat());
    const missing = must.filter((p) => !parts[p]?.length);
    // The back view need not show every front part (pockets, lapels): only demand the structural ones there.
    const need = view === "back" ? missing.filter((p) => !["pocket", "lapel", "placket", "cuff", "collar"].includes(p)) : missing;
    ok(j.garment === garment && need.length === 0,
      `${view.padEnd(5)} ${garment.padEnd(8)} ${String(ms).padStart(5)} ms${j.cached ? " (cache)" : "        "} ` +
      `${indexed.size}/${groups.length} groups indexed  ${Object.keys(parts).join(",")}` +
      `${j.garment !== garment ? `  garment=${j.garment}` : ""}${need.length ? `  MISSING ${need.join(",")}` : ""}`);
  })));
  // Sleeveless garments must never come back with "sleeve" parts (armhole trims are not sleeves): the parts list
  // feeds the spec, and a stray "sleeve" turned Luc's tank top into long sleeves in the pattern.
  for (const brief of ["no sleve sleeve black shirt, men. no buttons", "Sleeveless black linen midi dress", "Ärmelloses weißes Top", "Camiseta sin mangas negra"]) {
    const { status, j, ms } = await post({ brief });
    if (status !== 200) { ok(false, `sleeveless "${brief}": ${status} ${j.error}`); continue; }
    const parts = dropRuledOut(indexParts(j.svg, j.garment), brief, j.garment) as Record<string, string[]>;
    ok(!parts.sleeve?.length, `sleeveless ${String(ms).padStart(5)} ms "${brief}" -> ${Object.keys(parts).join(",")}`);
  }

  // The real case Luc hit: "no buttons" must yield a positive request and hide every button F13 still draws.
  {
    const brief = "Short sleeve black shirt, men. no buttons";
    const { status, j, ms } = await post({ brief });
    if (status !== 200) ok(false, `no-buttons brief: ${status} ${j.error}`);
    else {
      const parts = indexParts(j.svg, j.garment);
      const buttons = components(j.svg).filter((c) => /button(?! placket)|buttonhole|botón|knopf/i.test(c.name ?? "")).map((c) => c.id);
      const hidden = suppressedIds({ svg: j.svg, parts }, ruledOut(brief, j.request, null));
      ok(!/\b(no|without)\b/i.test(j.request), `no-buttons request is positive (${ms} ms): "${j.request}"`);
      ok(buttons.every((id) => hidden.includes(id)), `no-buttons: ${buttons.length} button groups drawn, ${hidden.length} hidden`);
    }
  }
  if (times.length) {
    times.sort((a, b) => a - b);
    console.log(`cache: ${times.length} answers, median ${times[Math.floor(times.length / 2)]} ms, max ${times.at(-1)} ms`);
  }
  console.log(failures ? `${failures} FAILED` : "sketch check: all passed");
  process.exit(failures ? 1 : 0);
}
main();
