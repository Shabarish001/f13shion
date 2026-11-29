// Edit memory check: multi-turn follow-ups resolve against the last edit, on the real router (Gemini) or its cache.
//   npm run check:context                 # live where the router model is needed (keys proxied), answers cached
//   CACHE_ONLY=1 npm run check:context    # offline, from cache/edit/ only
// Each scenario runs turn 1 the way the app does (a box drawn on the sketch -> src/region/intent.ts, or text -> the
// router), records it as the browser memory does (src/voice/context.ts turnFromCalls), then sends the follow-up with
// state.recent through routeCached (server/routes/command.ts) and asserts the target and the tool.
import { routeCached } from "../../server/routes/command.ts";
import { describeCall, motifRequest, type Call, type CommandState } from "./tools.ts";
import { turnFromCalls, isFollowUp, type Turn } from "./context.ts";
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
