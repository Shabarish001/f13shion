// Edit-loop check: router accuracy and speed on real Gemini calls, per model.
//   npx tsx --env-file=.env src/voice/check.ts                      # COMMAND_MODEL (server default)
//   npx tsx --env-file=.env src/voice/check.ts gemini-3.5-flash ... # compare models
//   REVISE=1 REVISE_MODELS=a,b npx tsx --env-file=.env src/voice/check.ts             # also time the change_design rewrite per model
// Needs NODE_USE_ENV_PROXY=1 in a cloud session (the proxy injects the Gemini key).
import { COMMAND_MODEL, REVISE_MODEL, revise, routeCommand } from "../../server/routes/command.ts";
import { TOOL_META, type Call, type CommandState } from "./tools.ts";
import type { Spec } from "../contract.ts";
import { applyPatch } from "./surgical";
import { guardParts } from "./partGuard";
import { mergeSpec, specFacts } from "./merge.ts";
import { motifPrintPlan, motifRequest } from "./tools.ts";

const SHIRT_PIECES = ["yoke", "back", "front_left", "front_right", "sleeve_left", "sleeve_right", "cuff_left", "cuff_right",
  "collar_stand", "collar", "pocket", "sleeve_placket_left", "sleeve_placket_right"];

function state(garment: string, parts: string[], brief: string, extra: Partial<CommandState["spec"]> = {}): CommandState {
  return {
    garment, brief, size: "M",
    measurements: { chest: 104, neck: 40, backLength: 78, shoulder: 46, sleeve: 64, wrist: 17.5 },
    parts: parts as CommandState["parts"],
    pieceIds: garment === "shirt" ? SHIRT_PIECES : ["front", "back", "sleeve_left", "sleeve_right"],
    spec: { collar: "none", pocket: "none", cuff: "none", sleeve: "long", fit: "regular", fabric: "cotton", colors: {}, prints: [], features: {}, ...extra },
    canUndo: true,
    screen: "sketch", selection: { part: null, piece: null }, versions: { current: 2, count: 2 },
  };
}

const S = {
  shirt: state("shirt", ["body", "collar", "sleeve", "cuff", "placket", "pocket"], "Light blue oxford shirt, button-down collar, chest pocket",
    { collar: "button-down", pocket: "chest", cuff: "barrel-2", fabric: "oxford", colors: { body: "#9dbdeb", sleeve: "#9dbdeb" } }),
  dress: state("dress", ["bodice", "skirt", "sleeve", "belt"], "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves",
    { sleeve: "three-quarter", fabric: "silk", features: { neckline: "v-neck", length: "midi" } }),
  trousers: state("trousers", ["waistband", "leg", "pocket", "belt"], "High-waisted wide-leg trousers in camel wool",
    { sleeve: "none", fabric: "wool", features: { rise: "high", leg: "wide" } }),
  jacket: state("jacket", ["body", "lapel", "sleeve", "pocket", "collar"], "Black double-breasted wool coat with peak lapels",
    { fabric: "wool", features: { closure: "double-breasted", lapel: "peak" } }),
  skirt: state("skirt", ["skirt", "waistband", "hem"], "Navy A-line midi skirt", { sleeve: "none", features: { silhouette: "a-line", length: "midi" } }),
  tshirt: state("t-shirt", ["body", "sleeve", "hem"], "White cotton crew-neck t-shirt", { sleeve: "short", features: { neckline: "crew" } }),
  hoodie: state("hoodie", ["body", "hood", "sleeve", "pocket", "cuff"], "Grauer Hoodie mit Kängurutasche und Kordelzug",
    { cuff: "barrel-1", features: { closure: "pullover" } }),
};

type Expect = { name: Call["name"]; args?: Record<string, unknown> };
interface Case { text: string; s: CommandState; want: Expect[]; lang: "en" | "de" | "es" }
const c = (lang: Case["lang"], s: CommandState, text: string, ...want: Expect[]): Case => ({ text, s, want, lang });
const rc = (part: string): Expect => ({ name: "recolor", args: { part } });
const cd: Expect = { name: "change_design" };

export const CASES: Case[] = [
  c("en", S.shirt, "make it navy and size L", rc("all"), { name: "set_size", args: { size: "L" } }),
  c("en", S.shirt, "sleeves red", rc("sleeve")),
  c("en", S.shirt, "make the collar mandarin", cd),
  c("en", S.shirt, "put a bee on the chest", { name: "place_graphic", args: { pieceId: "front_left" } }),
  c("en", S.shirt, "sleeves 2 cm longer", { name: "set_measurement", args: { name: "sleeve", cm: 66 } }),
  c("en", S.shirt, "undo that", { name: "undo" }),
  c("en", S.shirt, "add stripes to the body", { name: "set_print", args: { part: "body", type: "stripes" } }),
  c("en", S.shirt, "make it real", { name: "render" }),
  c("en", S.shirt, "make the factory pack for a factory in Portugal", { name: "open_pack", args: { language: "pt" } }),
  c("en", S.shirt, "remove the pocket piece", { name: "remove_piece", args: { id: "pocket" } }),
  c("en", S.shirt, "add a pocket", { name: "change_design" }),   // drawn too (planFixups), not only cut
  c("en", S.shirt, "neck 41", { name: "set_measurement", args: { name: "neck", cm: 41 } }),
  c("en", S.shirt, "a black wool coat with peak lapels", { name: "new_design" }),
  c("en", S.shirt, "short sleeves and size S", cd, { name: "set_size", args: { size: "S" } }),
  c("en", S.shirt, "collar white, cuffs white", rc("collar"), rc("cuff")),
  c("en", S.shirt, "polka dots on the sleeves", { name: "set_print", args: { part: "sleeve", type: "dots" } }),
  c("en", S.shirt, "what's the weather in Berlin?", { name: "say" }),
  c("de", S.shirt, "Mach es marineblau und Größe L", rc("all"), { name: "set_size", args: { size: "L" } }),
  c("de", S.shirt, "Ärmel rot", rc("sleeve")),
  c("de", S.shirt, "Kragen dunkelblau, Brustumfang 108 cm", rc("collar"), { name: "set_measurement", args: { name: "chest", cm: 108 } }),
  c("de", S.shirt, "Mach einen Stehkragen", cd),
  c("de", S.shirt, "Setz eine Biene auf die Brust", { name: "place_graphic", args: { pieceId: "front_left" } }),
  c("de", S.shirt, "Mach das rückgängig", { name: "undo" }),
  c("de", S.shirt, "Größe XL", { name: "set_size", args: { size: "XL" } }),
  c("de", S.shirt, "Kurze Ärmel bitte", cd),
  c("de", S.shirt, "Ein rotes Seidenkleid mit Puffärmeln", { name: "new_design" }),
  c("de", S.shirt, "Zeig es in 3D", { name: "navigate", args: { screen: "studio" } }, { name: "simulate" }),
  c("de", S.shirt, "Fabrikpaket auf Türkisch", { name: "open_pack", args: { language: "tr" } }),
  c("de", S.shirt, "Ärmel zwei Zentimeter kürzer", { name: "set_measurement", args: { name: "sleeve", cm: 62 } }),
  c("es", S.shirt, "Hazlo azul marino y talla L", rc("all"), { name: "set_size", args: { size: "L" } }),
  c("es", S.shirt, "mangas rojas", rc("sleeve")),
  c("es", S.shirt, "cuello mao", cd),
  c("es", S.shirt, "deshacer", { name: "undo" }),
  c("es", S.shirt, "rayas en el cuerpo", { name: "set_print", args: { part: "body", type: "stripes" } }),
  c("es", S.shirt, "pon un corazón en la espalda", { name: "place_graphic", args: { pieceId: "back" } }),
  c("en", S.dress, "make the skirt emerald green", rc("skirt")),
  c("en", S.dress, "make it maxi length", cd),
  c("en", S.trousers, "legs black, waistband brown", rc("leg"), rc("waistband")),
  c("en", S.trousers, "make them slim fit instead", cd),
  c("en", S.jacket, "notch lapels instead of peak", cd),
  c("en", S.jacket, "lapels navy", rc("lapel")),
  c("de", S.hoodie, "Kapuze grau", rc("hood")),
  c("en", S.hoodie, "make the hood red and add a zip", rc("hood"), cd),
  c("en", S.skirt, "make it pleated", cd),
  c("es", S.skirt, "falda a cuadros", { name: "set_print", args: { part: "skirt", type: "check" } }),
  c("en", S.tshirt, "make it white with a v-neck", rc("all"), cd),
  c("de", S.dress, "Mach das Kleid rot", rc("all")),
  // harder: 3-4 calls in one sentence, colour accuracy, units, steps, chit-chat
  c("en", S.shirt, "red sleeves, white body, size S, and put a star on the back",
    { name: "recolor", args: { part: "sleeve", color: "#c8102e" } }, { name: "recolor", args: { part: "body", color: "#ffffff" } },
    { name: "set_size", args: { size: "S" } }, { name: "place_graphic", args: { pieceId: "back" } }),
  c("en", S.shirt, "sleeves a bit longer, like an inch", { name: "set_measurement", args: { name: "sleeve", cm: 66.54 } }),
  c("en", S.shirt, "nah, go back two steps", { name: "undo", args: { steps: 2 } }),
  c("en", S.shirt, "can you make the cuffs French?", cd),
  c("de", S.shirt, "Hmm, ich glaube der Kragen sollte eher bordeaux sein", { name: "recolor", args: { part: "collar", color: "#6d0f24" } }),
  c("de", S.shirt, "Ärmel 3 Zentimeter länger und Halsweite 42", { name: "set_measurement", args: { name: "sleeve", cm: 67 } },
    { name: "set_measurement", args: { name: "neck", cm: 42 } }),
  c("de", S.trousers, "Hosenbeine in Khaki und Bund schwarz", { name: "recolor", args: { part: "leg", color: "#c3b091" } },
    { name: "recolor", args: { part: "waistband", color: "#111111" } }),
  c("en", S.dress, "make it strapless", cd),
  c("en", S.shirt, "is this shirt good for summer?", { name: "say" }),
  c("es", S.shirt, "el cuello verde esmeralda y la talla XS", { name: "recolor", args: { part: "collar", color: "#046307" } },
    { name: "set_size", args: { size: "XS" } }),
  c("es", S.jacket, "solapas de muesca en vez de pico, y el cuerpo gris marengo", cd, { name: "recolor", args: { part: "body", color: "#4a4a4f" } }),
  c("en", S.shirt, "make it navy", { name: "recolor", args: { part: "all", color: "#1f2a44" } }),
  c("en", S.hoodie, "hood and pockets in mustard yellow", { name: "recolor", args: { part: "hood", color: "#e1ad01" } },
    { name: "recolor", args: { part: "pocket", color: "#e1ad01" } }),
  // the co-pilot: navigation, plans, UI tools, honest answers (reviewer's list, docs/critique/agent-pack.md 2.3)
  c("en", S.shirt, "show me the pattern", { name: "navigate", args: { screen: "pattern" } }),
  c("en", S.shirt, "make it size L and show me in 3D", { name: "set_size", args: { size: "L" } }, { name: "navigate", args: { screen: "studio" } }, { name: "simulate" }),
  c("en", S.shirt, "go to 3D and simulate", { name: "navigate", args: { screen: "studio" } }, { name: "simulate" }),
  c("en", S.shirt, "run the simulation", { name: "simulate" }),
  c("en", S.shirt, "select the sleeve", { name: "select_part", args: { part: "sleeve" } }),
  c("en", S.shirt, "add a comment on the collar: too wide", { name: "comment", args: { part: "collar", text: "~wide" } }),
  c("en", S.shirt, "compare with the previous version", { name: "compare_versions", args: { a: 1, b: 2 } }),
  c("en", S.shirt, "explain what's on screen", { name: "describe_screen" }),
  c("en", S.shirt, "open the factory pack in Turkish", { name: "open_pack", args: { language: "tr" } }),
  c("en", S.shirt, "show me the strain map", { name: "shading", args: { mode: "strain" } }),
  c("en", S.shirt, "show me the back", { name: "sketch_view", args: { view: "back" } }),
  c("de", S.shirt, "Zeig mir das Schnittmuster", { name: "navigate", args: { screen: "pattern" } }),
  c("es", S.shirt, "muéstrame el patrón y selecciona el cuello", { name: "navigate", args: { screen: "pattern" } }, { name: "select_part", args: { part: "collar" } }),
  // speech-to-text homophones: "a B" is a bee unless the user says "letter"
  c("en", S.shirt, "Put a B on the chest.", { name: "place_graphic", args: { pieceId: "front_left", prompt: "~bee" } }),
  c("de", S.shirt, "Setz ein B auf die Brust", { name: "place_graphic", args: { pieceId: "front_left", prompt: "~bee" } }),
  c("en", S.shirt, "put the letter B on the back", { name: "place_graphic", args: { pieceId: "back", prompt: "~B" } }),
  // lettering keeps the user's exact text and capitals
  c("en", S.shirt, "put the word PARIS on the back", { name: "place_graphic", args: { pieceId: "back", prompt: "~PARIS" } }),
  c("de", S.shirt, "Schreib BERLIN auf die Brust", { name: "place_graphic", args: { pieceId: "front_left", prompt: "~BERLIN" } }),
];

/** Colours count as right when they are close to the expected one (RGB distance), since names are fuzzy. */
function near(a: unknown, b: string): boolean {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  if (typeof a !== "string" || !/^#[0-9a-f]{6}$/i.test(a)) return false;
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 110;
}

function matches(got0: Call[], want: Expect[]): boolean {
  // A navigate to the screen the next tool shows on anyway is harmless (the runner would go there itself).
  const got = want.some((w) => w.name === "navigate") ? got0
    : got0.filter((g, i) => g.name !== "navigate" || !(got0.slice(i + 1).some((n) => TOOL_META[n.name].shows?.includes(g.args.screen))));
  if (got.length !== want.length) return false;
  const left = [...got];
  for (const w of want) {
    const i = left.findIndex((g) => g.name === w.name &&
      Object.entries(w.args ?? {}).every(([k, v]) => {
        const a = (g.args as Record<string, unknown>)[k];
        if (typeof v === "number") return Math.abs(Number(a) - v) < 0.6;
        if (k === "color") return near(a, String(v));
        if (typeof v === "string" && v.startsWith("~")) return String(a).includes(v.slice(1)); // substring match
        return String(a).toLowerCase() === String(v).toLowerCase();
      }));
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}

const REPEAT = Number(process.env.REPEAT ?? 1);
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];
const fmt = (c: Call) => `${c.name}(${Object.values(c.args).join(",")})`;

async function runModel(model: string) {
  const ms: number[] = [];
  let pass = 0;
  const fails: string[] = [];
  const byLang: Record<string, [number, number]> = {};
  for (const k of Array.from({ length: REPEAT }, () => CASES).flat()) {
    let got: Call[] = [];
    try {
      const r = await routeCommand(k.text, k.s, model);
      got = r.calls;
      ms.push(r.ms);
    } catch (e) {
      fails.push(`ERROR ${k.text}: ${(e as Error).message}`);
      continue;
    }
    const ok = matches(got, k.want);
    byLang[k.lang] ??= [0, 0];
    byLang[k.lang][1]++;
    if (ok) { pass++; byLang[k.lang][0]++; } else fails.push(`${k.s.garment}: "${k.text}" -> ${got.map(fmt).join(" + ") || "(none)"}`);
  }
  return { model, pass, total: CASES.length * REPEAT, p50: pct(ms, 0.5), p90: pct(ms, 0.9), max: Math.max(...ms), byLang, fails };
}

// ---- change_design drift: the change must not alter what the user didn't ask for ----
const base: Spec = {
  brief: "", garment: "shirt", collar: "mandarin", pocket: "none", cuff: "none", sleeve: "short", fit: "regular",
  fabric: "linen", colors: { body: "#ffffff", sleeve: "#c8102e" }, prints: {}, features: {},
};
interface Drift {
  name: string; prev: Spec; brief: string; request: string; change: string;
  mustChange: string[]; mustKeep: string[]; requestHas: RegExp[];
  drifted: Partial<Spec>;                // what a drifting redraw + "parts win" spec could come back with
  expect: (s: Spec) => boolean;          // after mergeSpec
}
const DRIFTS: Drift[] = [
  {
    name: "pocketless linen shirt -> spread collar keeps pocket none, short sleeves, red sleeves",
    prev: base, brief: "White linen shirt, mandarin collar, short sleeves",
    request: "a white linen shirt with mandarin collar and short sleeves, front view, laid flat", change: "spread collar",
    mustChange: ["collar"], mustKeep: ["pocket", "sleeve"], requestHas: [/spread collar/i, /short sleeves/i, /^a white linen shirt/i],
    drifted: { collar: "spread", pocket: "chest", sleeve: "long", cuff: "barrel-2", colors: { body: "#ffffff", pocket: "#ffffff" } },
    expect: (s) => s.collar === "spread" && s.pocket === "none" && s.sleeve === "short" && s.cuff === "none" && s.colors.sleeve === "#c8102e" && !s.colors.pocket,
  },
  {
    name: "midi wrap dress -> maxi keeps the V-neck and sleeves",
    prev: { ...base, garment: "dress", collar: "none", sleeve: "three-quarter", fabric: "silk", colors: { bodice: "#046307" }, features: { neckline: "v-neck", length: "midi", closure: "wrap" } },
    brief: "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves",
    request: "an emerald silk wrap dress with v-neck, midi length and three-quarter sleeves, front view, laid flat", change: "maxi length",
    mustChange: ["length"], mustKeep: ["sleeve", "neckline", "collar"], requestHas: [/maxi/i, /three.quarter/i, /v.neck/i],
    drifted: { sleeve: "long", features: { neckline: "round", length: "maxi" } },
    expect: (s) => s.features.length === "maxi" && s.features.neckline === "v-neck" && s.features.closure === "wrap" && s.sleeve === "three-quarter",
  },
  {
    name: "oxford shirt -> short sleeves, no pocket changes exactly those",
    prev: { ...base, collar: "button-down", pocket: "chest", cuff: "barrel-2", sleeve: "long", fabric: "oxford" },
    brief: "Light blue oxford shirt, button-down collar, chest pocket",
    request: "a light blue oxford shirt with button-down collar and chest pocket, front view, laid flat", change: "short sleeves, no pocket",
    mustChange: ["sleeve", "pocket"], mustKeep: ["collar"], requestHas: [/short.sleeve/i, /button.down/i],
    drifted: { collar: "spread", pocket: "none", sleeve: "short", cuff: "none" },
    expect: (s) => s.collar === "button-down" && s.pocket === "none" && s.sleeve === "short",
  },
];

async function runDrifts() {
  let pass = 0;
  for (const d of DRIFTS) {
    const r = await revise({ brief: d.brief, request: d.request, change: d.change, garment: d.prev.garment, spec: specFacts(d.prev) });
    // The spec is patched on the asked fields only (the drifted redraw can't leak in any more).
    const merged = applyPatch(d.prev, r.patch, r.brief, ["body", "collar", "sleeve"]);
    const problems = [
      ...d.mustChange.filter((f) => !r.changed.includes(f)).map((f) => `changed misses ${f}`),
      ...d.mustKeep.filter((f) => r.changed.includes(f)).map((f) => `changed wrongly has ${f}`),
      ...d.requestHas.filter((re) => !re.test(r.request)).map((re) => `request lacks ${re}`),
      ...(d.expect(merged) ? [] : ["merged spec drifted"]),
    ];
    if (!problems.length) pass++;
    console.log(`  ${problems.length ? "✗" : "✓"} ${d.name} (${r.ms} ms)\n      request: ${r.request}\n      changed: ${r.changed.join(", ")}${problems.length ? `\n      ${problems.join("; ")}` : ""}`);
  }
  console.log(`== change_design drift (${REVISE_MODEL}): ${pass}/${DRIFTS.length}`);
}

// ---- motif requests (pure, no network): canonical for pictures, exact text and casing for lettering ----
const MOTIFS: [string, string][] = [
  ['the word "PARIS"', '"PARIS"'], ["put the word PARIS on the back", '"PARIS"'], ["the text Hello World on the chest", '"Hello World"'],
  ["Schriftzug BERLIN", '"BERLIN"'], ["las letras AMOR en la espalda", '"AMOR"'], ["the word Paris", '"Paris"'],
  ["a small embroidered Bee on the chest", "a small embroidered bee,"], ["eine kleine Biene", "a small embroidered bee,"],
  ["a cute little dragon", "a small embroidered dragon,"],
];
function runMotifs() {
  let pass = 0;
  for (const [prompt, want] of MOTIFS) {
    const got = motifRequest(prompt);
    const ok = got.includes(want);
    if (ok) pass++; else console.log(`   ✗ motif ${JSON.stringify(prompt)} -> ${got} (want ${want})`);
  }
  console.log(`== motif requests: ${pass}/${MOTIFS.length}`);
  return pass === MOTIFS.length;
}

// ---- parts the garment doesn't have (pure, no network): an honest answer at once, no F13 call ----
const GUARD: [string, string, string[], Call[], RegExp | null][] = [
  ["t-shirt", "red stars print on the cuffs", ["body", "sleeve"], [{ name: "set_print", args: { part: "cuff", type: "motif", motif: "red stars" } } as Call], /^This T-shirt has no cuffs\. Put them on the sleeve hems instead\?$/],
  ["t-shirt", "red stars print on the cuffs", ["body", "sleeve"], [{ name: "comment", args: { part: "cuff", text: "red stars print" } } as Call], /no cuffs/],
  ["dress", "make the collar navy", ["bodice", "skirt", "sleeve"], [{ name: "recolor", args: { part: "collar", color: "#1f2a44", colorName: "navy" } } as Call], /^This dress has no collar\./],
  ["skirt", "make the sleeves red", ["skirt", "waistband"], [], /^This skirt has no sleeves\.$/],
  ["trousers", "put a star on the hood", ["leg", "waistband"], [{ name: "change_design", args: { change: "a star on the hood" } } as Call], /^These trousers have no hood\.$/],
  ["t-shirt", "make the sleeves red", ["body", "sleeve"], [{ name: "recolor", args: { part: "sleeve", color: "#c8102e", colorName: "red" } } as Call], null],
  ["t-shirt", "add cuffs", ["body", "sleeve"], [{ name: "change_design", args: { change: "add cuffs" } } as Call], null],
  ["shirt", "add a hood", ["body", "collar", "sleeve"], [{ name: "change_design", args: { change: "add a hood" } } as Call], null],
];
function runPartGuard() {
  let pass = 0;
  for (const [g, text, parts, calls, want] of GUARD) {
    const out = guardParts(calls, text, { garment: g, parts });
    const said = out.calls.length === 1 && out.calls[0].name === "say" ? (out.calls[0].args as { message: string }).message : null;
    const ok = want ? !!said && want.test(said) : out.calls === calls || JSON.stringify(out.calls) === JSON.stringify(calls);
    if (ok) pass++; else console.log(`   ✗ part guard ${g}: ${JSON.stringify(text)} -> ${JSON.stringify(out.calls)}`);
  }
  console.log(`== part guard: ${pass}/${GUARD.length}`);
  return pass === GUARD.length;
}

// ---- motif prints (pure): Luc's sentences from the 3D studio, 29 Nov ----
const PRINTS: [string, string | null, string | null][] = [
  ["add flower print please", "all", "flower"], ["add a flowe print to it please", "all", "flower"],
  ["make the full dress with a flower print", "all", "flower"], ["flower print on the whole dress", "all", "flower"],
  ["give it a paisley print", "all", "paisley"], ["a leopard print all over", "all", "leopard"],
  ["navy floral print on the skirt", "skirt", "navy floral"], ["add stripes", null, null], ["add a print", null, null], ["make it black", null, null],
];
function runPrints() {
  let pass = 0;
  for (const [text, part, motif] of PRINTS) {
    const got = motifPrintPlan(text, { parts: ["bodice", "skirt", "sleeve"] });
    const a = got?.[0]?.args as { part?: string; type?: string; motif?: string } | undefined;
    const ok = part ? a?.type === "motif" && a.part === part && a.motif === motif : !got;
    if (ok) pass++; else console.log(`   ✗ print ${JSON.stringify(text)} -> ${JSON.stringify(got)}`);
  }
  console.log(`== motif prints: ${pass}/${PRINTS.length}`);
}

async function main() {
  runMotifs();
  runPartGuard();
  runPrints();
  if (process.env.MOTIFS_ONLY) return;
  if (process.env.DRIFT_ONLY) return runDrifts();
  const models = process.argv.slice(2).length ? process.argv.slice(2) : [COMMAND_MODEL];
  for (const m of models) {
    const r = await runModel(m);
    const langs = Object.entries(r.byLang).map(([l, [p, t]]) => `${l} ${p}/${t}`).join(", ");
    console.log(`\n== ${m}: ${r.pass}/${r.total} (${Math.round((100 * r.pass) / r.total)}%) · p50 ${r.p50} ms · p90 ${r.p90} ms · max ${r.max} ms · ${langs}`);
    for (const f of r.fails) console.log("   ✗", f);
  }
  await runDrifts();
  if (process.env.REVISE) {
    const change = { brief: S.shirt.brief, request: "a men's light blue oxford shirt with button-down collar and chest pocket, front view, laid flat", change: "mandarin collar, short sleeves" };
    for (const m of (process.env.REVISE_MODELS ?? REVISE_MODEL).split(",")) {
      const t: number[] = [];
      let last = "";
      for (let i = 0; i < 3; i++) { const r = await revise(change, m); t.push(r.ms); last = r.request; }
      console.log(`\nrevise ${m}: ${t.join(" / ")} ms -> ${last}`);
    }
  }
}

void main();
