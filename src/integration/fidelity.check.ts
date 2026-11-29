// Edit fidelity: an edit changes exactly what was asked, fully, and nothing else, in the drawing, the spec and the
// pattern. Runs the app's own edit path without a browser: the co-pilot router (routeCached) -> change_design's
// revise (reviseCached) -> F13 (drawFromBody) -> the drawing check and its one retry (src/sketch/fidelity.ts) ->
// the spec patch (applyPatch) -> the pattern (generateEdited's engine). recolor goes straight to the spec, as in
// the app. For each step it asserts:
//   spec    the spec paths that changed are exactly the expected ones (nothing re-inferred, nothing assumed flipped)
//   pattern the pieces whose outline or notches changed are exactly the expected ones (3D re-wraps only those)
//   drawing the redraw shows the ask (hem proportion for a length, a slit, pockets), after at most one retry
//   words   every phrase of the previous F13 request that the edit didn't name is still there, verbatim
//
//   npx tsx --env-file=.env src/integration/fidelity.check.ts            # uses cache/ first, live on a miss
//   CACHE_ONLY=1 npx tsx src/integration/fidelity.check.ts               # offline (what check:demo runs)
//   OUT=docs/proof/fidelity npx tsx --env-file=.env src/integration/fidelity.check.ts   # + contact sheets
// Exit 1 on any failure.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { drawFromBody } from "../../server/routes/draw.ts";
import { reviseCached, routeCached } from "../../server/routes/command.ts";
import { specWithCache } from "../../server/routes/spec.ts";
import type { PartName, Piece, Spec } from "../contract.ts";
import { indexParts } from "../sketch/indexParts.ts";
import { checkEdit } from "../sketch/fidelity.ts";
import { newDrawing } from "../voice/redraw.ts";
import { applyPatch, specDiff } from "./../voice/surgical.ts";
import { specFacts } from "../voice/merge.ts";
import { generatePattern } from "../pattern/engine/index.ts";
import { chartOf, WOMEN_GRADING } from "../pattern/engine/garments.ts";
import grading from "../../mocks/grading.json" with { type: "json" };

interface Step { say: string; spec: RegExp; pieces: RegExp | null; draw?: boolean }
interface Case { id: string; brief: string; steps: Step[] }

// spec: the paths that must change (and nothing else). pieces: the pieces that must change (null: none).
const SKIRT = /^skirt_(front|back)/;
const CASES: Case[] = [
  // Luc's school skirt: the same skirt all the way (vector edits keep its pleats), only the asked thing changes
  { id: "school-skirt", brief: "Grey school skirt", steps: [
    { say: "make it a mini", spec: /^features\.length$/, pieces: SKIRT },
    { say: "make it ankle length", spec: /^features\.length$/, pieces: SKIRT },
    { say: "add a slit on the left side", spec: /^features\.slit$/, pieces: /^skirt_(front|back_left)$/ },
    { say: "make it knee length", spec: /^features\.length$/, pieces: SKIRT },
    { say: "change the pleats to box pleats", spec: /^features\.pleats$/, pieces: null },
    { say: "make it navy tartan", spec: /^(prints\.|colors\.)/, pieces: null, draw: false },
    { say: "add two patch pockets", spec: /^(pocket|features\.pocket_style|colors\.pocket)$/, pieces: /^pocket_(left|right)$/ },
  ] },
  { id: "pleated-skirt", brief: "Navy pleated school skirt", steps: [
    { say: "make it ankle length", spec: /^features\.length$/, pieces: SKIRT },
    { say: "add a slit on the left side", spec: /^features\.slit$/, pieces: /^skirt_(front|back_left)$/ },
    { say: "make it knee length", spec: /^features\.length$/, pieces: SKIRT },
    { say: "add two patch pockets", spec: /^(pocket|features\.pocket_style|colors\.pocket)$/, pieces: /^pocket_(left|right)$/ },
  ] },
  { id: "dress", brief: "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves", steps: [
    { say: "make it ankle length", spec: /^features\.length$/, pieces: /^skirt_/ },
    { say: "add a slit on the left side", spec: /^features\.slit$/, pieces: /^skirt_(front_left|front|back_left|back)$/ },
  ] },
  { id: "trousers", brief: "Camel wool wide-leg trousers", steps: [
    { say: "make them cropped", spec: /^features\.length$/, pieces: /^leg_/ },
  ] },
  { id: "oxford", brief: "Light blue oxford shirt, button-down collar, chest pocket", steps: [
    { say: "make the collar black", spec: /^colors\.collar$/, pieces: null, draw: false },
    { say: "make it short sleeved", spec: /^(sleeve|cuff)$/, pieces: /^(sleeve|cuff|sleeve_placket)/ },
  ] },
];

const OUT = process.env.OUT;
const only = process.argv.slice(2);
let failures = 0;
const log = (s: string) => console.log(s);

const piecesOf = (spec: Spec) => {
  const m = chartOf(spec.garment) === "women" ? WOMEN_GRADING.M : (grading as { sizes: Record<string, typeof WOMEN_GRADING.M> }).sizes.M;
  return generatePattern(spec, m).pieces;
};
const sig = (p: Piece) => JSON.stringify([p.outline, p.notches, p.edgeSaCm ?? null]);
function piecesChanged(a: Piece[], b: Piece[]): string[] {
  const old = new Map(a.map((p) => [p.id, sig(p)]));
  const out = b.filter((p) => old.get(p.id) !== sig(p)).map((p) => p.id);
  for (const id of old.keys()) if (!b.some((p) => p.id === id)) out.push(id);
  return out;
}
/** Phrases of `before` (comma clauses) whose words are no longer all in `after`, in order (an adjective inserted
 *  into a phrase keeps it: "a navy pleated skirt" -> "a navy pleated ankle-length maxi skirt"). */
const words = (t: string) => t.toLowerCase().match(/[a-z0-9-]+/g) ?? [];
const inOrder = (needle: string[], hay: string[]) => { let i = 0; for (const w of hay) if (w === needle[i]) i++; return i === needle.length; };
const lostWords = (before: string, after: string, named: string[]) =>
  before.split(/,\s*/).map((c) => c.trim()).filter((c) => c && !inOrder(words(c), words(after)) && !named.some((n) => n && c.toLowerCase().includes(n.toLowerCase())));

async function draw(request: string) {
  const r = await drawFromBody({ request });
  return { svg: r.svg, parts: indexParts(r.svg) };
}

for (const c of CASES.filter((x) => !only.length || only.some((o) => x.id.includes(o)))) {
  log(`\n== ${c.id}: "${c.brief}"`);
  const d0 = await drawFromBody({ brief: c.brief });
  let svg = d0.svg, parts = indexParts(svg), request = d0.request, brief = c.brief;
  const s0 = await specWithCache(brief, parts);
  if (s0.warning) { log(`FAIL spec: ${s0.warning}`); failures++; continue; }
  let spec = s0.spec as Spec;
  let pieces = piecesOf(spec);
  const svgs: [string, string][] = [["V1 " + c.brief, svg]];
  log(`   V1 request: ${request}\n   spec: ${JSON.stringify(specFacts(spec))}`);
  for (const st of c.steps) {
    const state = { screen: "sketch", garment: spec.garment, brief, size: "M", measurements: {}, parts: Object.keys(parts), pieceIds: pieces.map((p) => p.id), spec: { ...specFacts(spec), colors: spec.colors, prints: [] } };
    const route = await routeCached(st.say, state as never);
    const call = route.calls.find((x) => x.name === "change_design") ?? route.calls.find((x) => x.name === "set_print") ?? route.calls.find((x) => x.name === "recolor");
    let sameProblems: string[] = [];
    let next = spec, retried = false, check = null as ReturnType<typeof checkEdit> | null, named: string[] = [];
    const prevRequest = request;
    let how = "";
    if (call?.name === "recolor" || call?.name === "set_print") {
      const a = call.args as { part: PartName | "all"; color?: string; type?: string };
      if (call.name === "recolor") next = applyPatch(spec, { fields: {}, features: {}, colors: { [a.part]: a.color! } }, brief, Object.keys(parts) as PartName[]);
      else next = { ...spec, prints: { ...spec.prints, ...Object.fromEntries((a.part === "all" ? Object.keys(spec.colors) : [a.part]).map((p) => [p, { type: a.type === "check" ? "check" : a.type === "dots" ? "dots" : "stripes", colors: ["#1f2a44", "#2e5d3a", "#8a1c1c"], widthCm: 2 }])) } } as Spec;
      // a navy tartan names its colour too: route plans with recolor + set_print run both
      for (const c of route.calls.filter((x) => x !== call && x.name === "recolor")) {
        const r = c.args as { part: PartName | "all"; color: string };
        next = applyPatch(next, { fields: {}, features: {}, colors: { [r.part]: r.color } }, brief, Object.keys(parts) as PartName[]);
      }
      how = "local";
    } else if (call?.name === "change_design") {
      const change = (call.args as { change: string }).change;
      const rev = await reviseCached({ brief, request, change, garment: spec.garment, spec: specFacts(spec) });
      const prevSketch = { svg, parts };
      const d = await newDrawing(prevSketch, spec, rev, async (r) => (await drawFromBody({ request: r })).svg, rev.keepColors);
      check = d.check; how = d.how + (d.did ? ` (${d.did.join(", ")})` : "");
      if (d.same.length) sameProblems = d.same;
      retried = d.how === "f13-retry";
      named = rev.edits.map((e) => e.find);
      svg = d.svg; parts = d.parts; request = d.request; brief = rev.brief;
      next = applyPatch(spec, rev.patch, brief, Object.keys(parts) as PartName[]);
      log(`   change_design "${change}" -> set ${JSON.stringify(rev.patch)} · ${how}\n     request: ${request}`);
    } else {
      log(`FAIL "${st.say}": the router answered ${route.calls.map((x) => x.name).join(", ") || route.reply}`); failures++; continue;
    }
    const diff = specDiff(spec, next).filter((p) => !p.startsWith("colors.") || !/^colors\.(pocket|hem)$/.test(p) || st.spec.test(p));
    const p2 = piecesOf(next);
    const changedPieces = piecesChanged(pieces, p2);
    const problems = [
      ...diff.filter((p) => !st.spec.test(p)).map((p) => `spec ${p} changed (not asked)`),
      ...(diff.some((p) => st.spec.test(p)) ? [] : [`spec: nothing matching ${st.spec} changed`]),
      ...changedPieces.filter((id) => !st.pieces || !st.pieces.test(id)).map((id) => `piece ${id} changed (not asked)`),
      ...(st.pieces && !changedPieces.some((id) => st.pieces!.test(id)) ? [`pattern: no piece matching ${st.pieces} changed`] : []),
      ...(check && !check.ok ? check.problems.map((p) => `drawing: ${p}`) : []),
      ...sameProblems.map((p) => `not the same garment: ${p}`),
      ...(call.name === "change_design" ? lostWords(prevRequest, request, named).filter((w) => !/length|maxi|midi|mini|knee|ankle|hem|longer|wider|tall|narrow|its width/i.test(w)).map((w) => `request lost "${w}"`) : []),
    ];
    if (problems.length) failures++;
    log(`${problems.length ? "FAIL" : "PASS"} "${st.say}" · spec ${diff.join(", ") || "-"} · pieces ${changedPieces.join(", ") || "-"}${check?.ratio != null ? ` · hem ratio ${check.ratio}` : ""}${how ? ` · ${how}` : ""}${retried ? " · retried" : ""}${problems.length ? `\n     ${problems.join("\n     ")}` : ""}`);
    spec = next; pieces = p2;
    if (call.name === "change_design") svgs.push([`V${svgs.length + 1} ${st.say}`, svg]);
  }
  if (OUT) {
    mkdirSync(OUT, { recursive: true });
    svgs.forEach(([, s], i) => writeFileSync(path.join(OUT, `${c.id}-v${i + 1}.svg`), s));
    writeFileSync(path.join(OUT, `${c.id}.html`), `<!doctype html><meta charset="utf-8"><body style="margin:0;font:13px sans-serif;background:#fff">${svgs.map(([t, s]) =>
      `<div style="display:inline-block;width:300px;margin:6px;vertical-align:top"><div style="height:240px;border:1px solid #ddd">${s.replace(/width="\d+" height="\d+"/, 'width="100%" height="100%"')}</div>${t}</div>`).join("")}</body>`);
  }
}
log(`\n${failures ? `${failures} FAILED` : "all PASS"}`);
process.exit(failures ? 1 : 0);
