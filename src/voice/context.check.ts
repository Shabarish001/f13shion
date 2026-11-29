// Edit memory check: multi-turn follow-ups resolve against the last edit, on the real router (Gemini) or its cache.
//   npm run check:context                 # live where the router model is needed (keys proxied), answers cached
//   CACHE_ONLY=1 npm run check:context    # offline, from cache/edit/ only
// Each scenario runs turn 1 the way the app does (a box drawn on the sketch -> src/region/intent.ts, or text -> the
// router), records it as the browser memory does (src/voice/context.ts turnFromCalls), then sends the follow-up with
// state.recent through routeCached (server/routes/command.ts) and asserts the target and the tool.
import { routeCached } from "../../server/routes/command.ts";
import { describeCall, motifRequest, type Call, type CommandState } from "./tools.ts";
import { turnFromCalls, isFollowUp, viewOfAzimuth, type Turn } from "./context.ts";
import { keepScreen, screenFor } from "../agent/stay.ts";
import { skinChoice, skinHint, skinOf, skinRequest } from "../spec/skins.ts";
import { cheetahSvg, leopardSvg } from "../spec/skinTile.ts";
import { regionCommand } from "../region/intent.ts";

const HOODIE_PARTS = ["body", "cuff", "hem", "hood", "pocket", "sleeve"];
const HOODIE_PIECES = ["back", "cuff_left", "cuff_right", "front", "hood_left", "hood_right", "sleeve_left", "sleeve_right"];
const SHIRT_PARTS = ["body", "collar", "cuff", "pocket", "sleeve", "yoke"];
const SHIRT_PIECES = ["back", "collar", "collar_stand", "cuff_left", "cuff_right", "front_left", "front_right", "pocket", "sleeve_left",
  "sleeve_placket_left", "sleeve_placket_right", "sleeve_right", "yoke"];

function state(garment: string, brief: string, parts: string[], pieceIds: string[], recent?: Turn[]): CommandState {
  return {
    garment, brief, size: "M",
    measurements: { chest: 104, neck: 40, backLength: 78, shoulder: 46, sleeve: 64, wrist: 17.5 },
    parts: parts as CommandState["parts"], pieceIds,
    spec: { collar: "none", pocket: "none", cuff: "none", sleeve: "long", fit: "regular", fabric: "cotton", colors: {}, prints: [], features: {} },
    canUndo: true, screen: "sketch", selection: { part: null, piece: null }, versions: { current: 1, count: 1 },
    ...(recent?.length ? { recent } : {}),
  };
}
const HOODIE = (recent?: Turn[]) => state("hoodie", "Lime green hoodie with kangaroo pocket and drawstring hood", HOODIE_PARTS, HOODIE_PIECES, recent);
const SHIRT = (recent?: Turn[]) => state("shirt", "Light blue oxford shirt, button-down collar, chest pocket", SHIRT_PARTS, SHIRT_PIECES, recent);

/** A box drawn on the sketch: what src/region/ops.ts regionCalls makes of the sentence. */
function boxTurn(text: string, box: { where: string; pieceId: string; x: number; y: number; widthCm: number; part: string }): Call[] {
  const intent = regionCommand(text, box.where);
  if (intent.kind === "graphic") return [{ name: "place_graphic", args: { prompt: intent.prompt || "the logo", pieceId: box.pieceId, x: box.x, y: box.y, widthCm: box.widthCm } }];
  if (intent.kind === "recolor") return [{ name: "recolor", args: { part: box.part as "body", color: intent.hex, colorName: intent.name } }];
  throw new Error(`box sentence went to the model: ${intent.text}`);
}

type Check = (calls: Call[]) => string | null;   // null = ok, else why not
interface Scenario { name: string; first: { text: string; box?: Parameters<typeof boxTurn>[1]; check?: Check }; then: { text: string; check: Check }[]; st: (r?: Turn[]) => CommandState }

const has = (calls: Call[], name: string, pred: (a: Record<string, unknown>) => boolean = () => true) => calls.some((c) => c.name === name && pred(c.args as Record<string, unknown>));
const noWholePrint: Check = (c) => has(c, "set_print", (a) => a.part === "all") ? "became a print on the whole garment" : null;
const all = (...checks: Check[]): Check => (c) => checks.map((k) => k(c)).find((x) => x) ?? null;
const want = (name: string, pred: (a: Record<string, unknown>) => boolean, what: string): Check => (c) => has(c, name, pred) ? null : `want ${what}`;

const CHEST = { where: "chest", pieceId: "front", x: 0, y: 14, widthCm: 11, part: "body" };
const LEFT_CHEST = { where: "left chest", pieceId: "front_left", x: 9, y: 16, widthCm: 8, part: "body" };
const LOWER_FRONT = { where: "front", pieceId: "front", x: 0, y: 45, widthCm: 30, part: "body" };

const SCENARIOS: Scenario[] = [
  {
    name: "skull with flames -> add flames", st: HOODIE,
    first: { text: "add a skull with flames here", box: CHEST,
      check: (c) => { const p = String((c[0].args as { prompt: string }).prompt); return /skull/.test(motifRequest(p)) && /flame/.test(motifRequest(p)) ? null : `F13 request dropped an element: ${motifRequest(p)}`; } },
    then: [{ text: "add flames", check: all(noWholePrint, want("place_graphic", (a) => a.pieceId === "front" && /skull/.test(String(a.prompt)) && /flame/.test(String(a.prompt)), "place_graphic skull + flames on front")) }],
  },
  {
    // the bug as Luc hit it: the skull came back without its flames, then "add flames"
    name: "skull (flames dropped) -> add flames", st: HOODIE,
    first: { text: "add a skull with flames here", box: CHEST },
    then: [{ text: "add flames", check: all(noWholePrint, want("remove_graphic", (a) => a.target === "skull", "remove the flameless skull"), want("place_graphic", (a) => a.pieceId === "front" && String(a.prompt) === "skull with flames", "place_graphic \"skull with flames\" on front")) }],
  },
  {
    name: "red logo on chest -> make it bigger", st: SHIRT,
    first: { text: "put a red logo here", box: LEFT_CHEST, check: (c) => /red logo badge/.test(motifRequest(String((c[0].args as { prompt: string }).prompt))) ? null : "the red was dropped" },
    then: [{ text: "make it bigger", check: want("resize_graphic", (a) => String(a.target).includes("logo") && Number(a.factor) > 1, "resize_graphic logo > 1") }],
  },
  {
    name: "stripes on sleeves -> now on the hem too", st: HOODIE,
    first: { text: "stripes on the sleeves", check: want("set_print", (a) => a.part === "sleeve" && a.type === "stripes", "set_print sleeve stripes") },
    then: [{ text: "now on the hem too", check: all(want("set_print", (a) => a.part === "hem" && a.type === "stripes", "set_print hem stripes"), (c) => has(c, "undo") ? "undid the sleeves" : null) }],
  },
  {
    name: "flower print bottom half -> also the back", st: HOODIE,
    first: { text: "add a flower print here", box: LOWER_FRONT },
    then: [{ text: "also the back", check: all(noWholePrint, want("place_graphic", (a) => a.pieceId === "back" && /flower/.test(String(a.prompt)), "place_graphic flower on back"), (c) => has(c, "remove_graphic") ? "removed the front one" : null) }],
  },
  {
    name: "stripes on sleeves -> no, only on the cuffs", st: HOODIE,
    first: { text: "stripes on the sleeves" },
    then: [{ text: "no, only on the cuffs", check: all(want("undo", () => true, "undo first"), want("set_print", (a) => a.part === "cuff" && a.type === "stripes", "set_print cuff stripes")) }],
  },
  {
    // the model path: no local plan, the recent turns go into the router prompt
    name: "red sleeves -> undo that and make them navy", st: SHIRT,
    first: { text: "make the sleeves red", check: want("recolor", (a) => a.part === "sleeve", "recolor sleeve") },
    then: [{ text: "undo that and make them navy", check: all(want("undo", () => true, "undo"), want("recolor", (a) => a.part === "sleeve" && String(a.colorName).toLowerCase().includes("navy"), "recolor sleeve navy")) }],
  },
];

let pass = 0, total = 0;
const fail: string[] = [];
for (const s of SCENARIOS) {
  const recent: Turn[] = [];
  const c1 = s.first.box ? boxTurn(s.first.text, s.first.box) : (await routeCached(s.first.text, s.st())).calls;
  total++;
  const why1 = s.first.check?.(c1) ?? null;
  if (why1) fail.push(`${s.name} · turn 1 "${s.first.text}": ${why1} · got ${c1.map(describeCall).join(" + ")}`); else pass++;
  const t1 = turnFromCalls(s.first.text, c1, { where: s.first.box?.where });
  if (t1 && s.name.includes("flames dropped")) { t1.graphic = { ...t1.graphic!, label: "skull", prompt: "skull" }; t1.missing = ["flames"]; }
  if (t1) recent.push(t1);
  for (const step of s.then) {
    total++;
    if (!isFollowUp(step.text)) fail.push(`${s.name}: "${step.text}" not seen as a follow-up`);
    const out = await routeCached(step.text, s.st(recent));
    const why = step.check(out.calls);
    const line = `${s.name} · "${step.text}" -> ${out.calls.map(describeCall).join(" + ") || out.reply} [${out.model}${(out as { cached?: boolean }).cached ? ", cached" : ""}]`;
    if (why) fail.push(`${line}: ${why}`); else { pass++; console.log(`   ✓ ${line}`); }
    const t = turnFromCalls(step.text, out.calls);
    if (t) recent.push(t);
  }
}
// ---- where the user looks (state.look, src/agent/look.ts): "here", "this" and edits that name no place aim there ----
const LOOKS: { name: string; text: string; st: CommandState; check: Check }[] = [
  { name: "3D back view", text: "put a big logo", st: { ...HOODIE(), screen: "studio", look: { screen: "studio", view: "back", facing: ["body", "hood"] } },
    check: want("place_graphic", (a) => a.pieceId === "back" && /logo/.test(String(a.prompt)), "place_graphic logo on back") },
  { name: "sketch, hovering the left sleeve", text: "make this red", st: { ...HOODIE(), look: { screen: "sketch", view: "front", pointing: { part: "sleeve", side: "left", how: "hover" } } },
    check: all(want("recolor", (a) => a.part === "sleeve", "recolor sleeve"), (c) => has(c, "recolor", (a) => a.part === "all") ? "recoloured everything" : null) },
  { name: "3D, clicked the right sleeve", text: "add a star here", st: { ...SHIRT(), screen: "studio", look: { screen: "studio", view: "front-right", pointing: { part: "sleeve", side: "right", pieceId: "sleeve_right", how: "click" } } },
    check: want("place_graphic", (a) => a.pieceId === "sleeve_right" && /star/.test(String(a.prompt)), "place_graphic star on sleeve_right") },
  { name: "pattern, back piece selected", text: "put the logo on this piece", st: { ...SHIRT(), screen: "pattern", look: { screen: "pattern", piece: "back" } },
    check: want("place_graphic", (a) => a.pieceId === "back", "place_graphic on back") },
  { name: "explicit place beats the look", text: "put a bee on the chest", st: { ...HOODIE(), screen: "studio", look: { screen: "studio", view: "back" } },
    // the text's place goes as pieceId "front" or as the place words (src/region/plan.ts resolves them in the browser)
    check: want("place_graphic", (a) => a.pieceId === "front" || (!a.pieceId && /chest/.test(String(a.where))), "place_graphic on the chest (the text says chest), not the back") },
];
for (const l of LOOKS) {
  total++;
  const out = await routeCached(l.text, l.st);
  const line = `look · ${l.name} · "${l.text}" -> ${out.calls.map(describeCall).join(" + ") || out.reply} [${out.model}${(out as { cached?: boolean }).cached ? ", cached" : ""}]`;
  const why = l.check(out.calls);
  if (why) fail.push(`${line}: ${why}`); else { pass++; console.log(`   ✓ ${line}`); }
}
for (const [deg, v] of [[0, "front"], [180, "back"], [-170, "back"], [90, "left"], [-90, "right"], [40, "front-left"], [-140, "back-right"], [380, "front"]] as const) {
  total++;
  if (viewOfAzimuth(deg) === v) pass++; else fail.push(`viewOfAzimuth(${deg}) = ${viewOfAzimuth(deg)}, want ${v}`);
}

// ---- an edit sent from the studio or the pattern never changes the route (src/agent/stay.ts) ----
const edits: Call[] = [
  { name: "change_design", args: { change: "make the collar wider" } }, { name: "comment", args: { part: "collar", text: "too wide" } },
  { name: "recolor", args: { part: "sleeve", color: "#ff0000", colorName: "red" } }, { name: "set_print", args: { part: "all", type: "motif", motif: "flower" } },
  { name: "place_graphic", args: { prompt: "logo", pieceId: "back" } }, { name: "resize_graphic", args: { factor: 1.25 } },
  { name: "use_version", args: { n: 1 } }, { name: "undo", args: { steps: 1 } }, { name: "set_size", args: { size: "L" } },
] as Call[];
for (const from of ["studio", "pattern"] as const) for (const c of edits) {
  total++;
  const to = screenFor(c, from);
  if (to === null) pass++; else fail.push(`${c.name} from /${from} navigates to /${to}`);
}
for (const [c, from, want] of [
  [{ name: "set_size", args: { size: "L" } }, "sketch", "pattern"], [{ name: "compare_versions", args: { a: 1, b: 2 } }, "studio", "sketch"],
  [{ name: "simulate", args: { on: true } }, "pattern", "studio"], [{ name: "change_design", args: { change: "x" } }, "start", "sketch"],
] as [Call, "sketch" | "studio" | "pattern" | "start", string][]) {
  total++;
  if (screenFor(c, from) === want) pass++; else fail.push(`${c.name} from /${from}: ${screenFor(c, from)}, want /${want}`);
}
{
  total++;
  const kept = keepScreen("make the collar wider", [{ name: "navigate", args: { screen: "sketch" } }, { name: "change_design", args: { change: "wider collar" } }] as Call[], "studio");
  if (kept.some((c) => c.name === "navigate")) fail.push("keepScreen kept a navigate the user didn't ask for on /studio"); else pass++;
  total++;
  if (keepScreen("show me the sketch", [{ name: "navigate", args: { screen: "sketch" } }] as Call[], "studio").length === 1) pass++; else fail.push("keepScreen dropped an asked-for navigate");
}

// ---- animal skins: the coat's markings, never the animal (F13 draws the animal whenever the request names it) ----
for (const [motif, ground] of [["zebra", "off-white"], ["zebra skin", "off-white"], ["zebra pattern", "off-white"], ["leopard print", "warm golden tan"], ["pink zebra", "pink"], ["tiger", "bright orange"]] as const) {
  total++;
  const skin = skinOf(motif);
  const req = skin ? skinRequest(skin) : "";
  if (skin && !/zebra|leopard|tiger|animal/i.test(req) && skin.ground === ground) pass++;
  else fail.push(`skin "${motif}" -> ${req || "not a skin"} (ground ${skin?.ground}, want ${ground})`);
}
for (const m of ["flower", "skull with flames", "stars"]) { total++; if (!skinOf(m)) pass++; else fail.push(`"${m}" read as an animal skin`); }

// ---- skin or animal: "zebra print" = the markings, "little zebras" = the animal; switches through the edit memory ----
for (const [animal, plural] of [["zebra", "zebras"], ["leopard", "leopards"], ["cheetah", "cheetahs"], ["tiger", "tigers"], ["giraffe", "giraffes"], ["snake", "snakes"], ["crocodile", "crocodiles"], ["cow", "cows"], ["dalmatian", "dalmatians"]] as const) {
  for (const [text, mode] of [[`${animal} print`, "skin"], [`${animal} skin`, "skin"], [`${animal} pattern`, "skin"], [`like a ${animal}`, "skin"],
    [`little ${plural}`, "animal"], [`cartoon ${plural}`, "animal"], [`${plural} running`, "animal"], [`print of ${plural}`, "animal"], [`three ${plural}`, "animal"], [`I'd like little ${plural}`, "animal"], [animal, "unclear"]] as const) {
    total++;
    const got = skinChoice(text)?.mode;
    if (got === mode) pass++; else fail.push(`skinChoice("${text}") = ${got}, want ${mode}`);
  }
}
{
  total++;
  if (skinHint("zebra") === 'Zebra skin pattern — say "little zebras" for the animals.' && !skinHint("zebra skin") && !skinHint("little zebras")) pass++;
  else fail.push(`skinHint: ${skinHint("zebra")} / ${skinHint("zebra skin")} / ${skinHint("little zebras")}`);
  total++;
  if (!skinOf("little zebras") && skinOf("zebra skin") && skinOf("zebra")) pass++; else fail.push("skinOf must be null for the animals, a skin for the markings and the unclear default");
}
const DRESS = (recent?: Turn[]): CommandState => ({ ...state("dress", "Red printed crepe dress, bodycon, spaghetti straps, sleeveless, slim fit", ["bodice", "skirt", "strap"],
  ["bodice_front", "bodice_back", "skirt_front", "skirt_back"], recent), screen: "pattern" });
const printMotif = (calls: Call[]) => (calls.find((c) => c.name === "set_print") as Extract<Call, { name: "set_print" }> | undefined)?.args.motif;
for (const [text, motif] of [
  ["make it a zebra print dress", "zebra skin"], ["the zebra print I meant like zebra pattern, not actual zebras", "zebra skin"],
  ["I want something like zebra skin", "zebra skin"], ["little zebras all over the dress", "little zebras"], ["a print of cartoon zebras running", "little zebras"],
  ["make it leopard print", "leopard skin"], ["cute little tigers all over", "little tigers"],
] as const) {
  total++;
  const out = await routeCached(text, DRESS());
  const got = printMotif(out.calls);
  const line = `skin · "${text}" -> ${out.calls.map(describeCall).join(" + ") || out.reply} [${out.model}${(out as { cached?: boolean }).cached ? ", cached" : ""}]`;
  if (got === motif) { pass++; console.log(`   ✓ ${line}`); } else fail.push(`${line}: want set_print motif "${motif}"`);
}
{
  // "a zebra on the chest": the animal as a graphic, never a skin print
  total++;
  const out = await routeCached("put a zebra on the chest", { ...HOODIE(), screen: "sketch" });
  if (has(out.calls, "place_graphic", (a) => /zebra/.test(String(a.prompt))) && !has(out.calls, "set_print")) pass++;
  else fail.push(`"put a zebra on the chest" -> ${out.calls.map(describeCall).join(" + ")}: want place_graphic zebra`);
}
{
  // follow-ups switch the print on the garment, through the edit memory
  const recent: Turn[] = [];
  const steps: [string, string][] = [["make it a zebra print dress", "zebra skin"], ["no, I mean actual zebras", "little zebras"], ["no, just the stripes", "zebra skin"], ["the animals please", "little zebras"]];
  for (const [text, motif] of steps) {
    total++;
    const out = await routeCached(text, DRESS(recent));
    const got = printMotif(out.calls);
    const line = `skin switch · "${text}" -> ${out.calls.map(describeCall).join(" + ") || out.reply} [${out.model}]`;
    if (got === motif && !has(out.calls, "set_print", (a) => a.part !== "all")) { pass++; console.log(`   ✓ ${line}`); } else fail.push(`${line}: want set_print all "${motif}"`);
    const t = turnFromCalls(text, out.calls);
    if (t) recent.push(t);
  }
}

// ---- a change to the print on the garment: the tile (set_print with a look), never a redraw ----
{
  const leo = ["body", "collar", "sleeve", "cuff", "pocket", "yoke"];
  const LEOSHIRT = (recent?: Turn[]): CommandState => ({ ...SHIRT(recent), screen: "pattern", printMotifs: Object.fromEntries(leo.map((p) => [p, "leopard skin"])) });
  const cases: [string, (a: Record<string, unknown>) => boolean, string][] = [
    ["Make the print thicker.", (a) => (a.look as { weight?: number })?.weight! > 1, "weight > 1"],
    ["make the leopard bigger", (a) => (a.look as { scale?: number })?.scale! > 1, "scale > 1"],
    ["smaller spots please", (a) => (a.look as { scale?: number })?.scale! < 1, "scale < 1"],
    ["make the pattern darker", (a) => (a.look as { tone?: string })?.tone === "darker", "tone darker"],
    ["the print thicker and more spaced out", (a) => (a.look as { weight?: number; spacing?: number })?.weight! > 1 && (a.look as { spacing?: number })?.spacing! > 1, "weight and spacing > 1"],
  ];
  for (const [text, pred, what] of cases) {
    total++;
    const out = await routeCached(text, LEOSHIRT());
    const line = `print · "${text}" -> ${out.calls.map(describeCall).join(" + ") || out.reply} [${out.model}]`;
    if (has(out.calls, "set_print", (a) => a.part === "all" && a.motif === "leopard skin" && pred(a)) && !has(out.calls, "change_design")) { pass++; console.log(`   ✓ ${line}`); }
    else fail.push(`${line}: want set_print all leopard skin, ${what}, no change_design`);
  }
  // a bare "denser" right after the print went on
  total++;
  const t = turnFromCalls("make this shirt leopard print", [{ name: "set_print", args: { part: "all", type: "motif", motif: "leopard skin" } }] as Call[])!;
  const bare = await routeCached("denser", LEOSHIRT([t]));
  if (has(bare.calls, "set_print", (a) => (a.look as { spacing?: number })?.spacing! < 1)) pass++; else fail.push(`"denser" after a print -> ${bare.calls.map(describeCall).join(" + ")}`);
  // not the print: a graphic or a part
  for (const text of ["make the logo bigger", "make the sleeves longer"]) {
    total++;
    const out = await routeCached(text, LEOSHIRT());
    if (!has(out.calls, "set_print")) pass++; else fail.push(`"${text}" became a print change: ${out.calls.map(describeCall).join(" + ")}`);
  }
  // the coded tiles change visibly, the same look gives the same tile, and the title names the skin
  total++;
  const a1 = leopardSvg({ seed: 7 }), a2 = leopardSvg({ seed: 7 }), a3 = leopardSvg({ seed: 7, weight: 1.4 }), a4 = leopardSvg({ seed: 20 });
  if (a1 === a2 && a1 !== a3 && a1 !== a4 && cheetahSvg() !== cheetahSvg({ spacing: 0.75 })) pass++; else fail.push("coded leopard/cheetah tiles: same look must repeat, a new look or seed must differ");
}

// standalone sentences keep their old cache key (the offline demo): never follow-ups
for (const t of ["make the sleeves red and size L", "make the collar black", "put a bee on the chest", "add stripes in navy", "show me the pattern",
  "make it size L and show me in 3D", "make it maxi length", "make the collar navy", "add flower print please", "make it ankle length",
  "add a slit on the left side", "make it knee length", "add two patch pockets", "open the factory pack in Turkish"]) {
  total++;
  if (isFollowUp(t)) fail.push(`standalone "${t}" read as a follow-up (would change its demo cache key)`); else pass++;
}
for (const f of fail) console.log(`   ✗ ${f}`);
console.log(`== context: ${pass}/${total}`);
process.exit(pass === total ? 0 : 1);
