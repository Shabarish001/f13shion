// Edit loop and co-pilot planner (owned by the Edit loop subchat).
//   POST /api/command { text, state }  -> { calls: [{ name, args }], reply?, model, ms, dropped? }
//        state.recent: the last edits (src/voice/context.ts). A follow-up ("add flames", "bigger", "on the hem too")
//        is planned from them, or the model gets them with FOLLOWUP_RULES; a standalone sentence routes as before.
//        Gemini tool calling: one sentence -> a plan of edit and UI tool calls (src/voice/tools.ts), run visibly by
//        src/agent/runner.ts. state carries the screen and the selection. say can't claim actions (honestSay).
//   POST /api/command/revise { brief, request?, change, garment?, spec? }
//        -> { brief, request, retryRequest, patch, changed, keepColors, want, model, ms }
//        For change_design, surgically: the model names only the phrases to replace or add and the spec fields to set
//        (src/voice/surgical.ts applies them, every other word stays); lengths get F13's concrete wording. F13 has no
//        memory, so every redraw still sends the whole request.
// Models (measured, see src/voice/check.ts): COMMAND_MODEL for the live router, REVISE_MODEL for the rewrite that
// runs while the user is already waiting 10-30 s on F13. Both switchable by env var.
import { Router } from "express";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { ai, FAST } from "../ai.ts";
import { compactSpec, disposition, InferenceControlError, inferenceErrorTag } from "../usage.ts";
import { trySave, alreadySaved } from "../f13.ts";
import { CANNOT, claimsAction, fixHomophones, honestSay, motifPrintPlan, planFixups, TOOL_DEFS, validateCalls, type Call, type CommandState } from "../../src/voice/tools.ts";
import { detectLang } from "../../src/assistant/lang.ts";
import type { Garment } from "../../src/contract.ts";
import { guardParts } from "../../src/voice/partGuard.ts";
import { placementPlan } from "../../src/region/plan.ts";
import { applyEdits, keepUnnamed, lengthWords, setLength, toPatch, type SpecPatch } from "../../src/voice/surgical.ts";
import type { EditWant } from "../../src/sketch/fidelity.ts";
import { briefToRequest } from "../../src/sketch/request.ts";
import { keepScreen } from "../../src/agent/stay.ts";
import { skinFix } from "../../src/spec/skins.ts";
import { printTweakPlan, aimAtLook, aimsAtLook, coarseLook, FOLLOWUP_RULES, followUpPlan, isFollowUp, keepLocal, LOOK_RULES, recentKey, recentLines, type Look, type Turn } from "../../src/voice/context.ts";

// "model@effort". Measured 28 Nov 2026 on src/voice/check.ts (60 commands x2, en/de/es, 7 garments):
//   gemini-3.5-flash-lite@low  99%  p50 648 ms  p90 846 ms   <- pick (best that stays well under 1.5 s)
//   gemini-3.1-flash-lite      98%  p50 932 ms  p90 1143 ms  <- runner-up
//   gemini-3.5-flash          100%  p50 1294 ms p90 2308 ms  (too slow for the live loop; 3.8-flash p50 2.1 s)
export const COMMAND_MODEL = process.env.AI_MODEL_COMMAND ?? "gemini-3.5-flash-lite@low";
export const REVISE_MODEL = process.env.AI_MODEL_REVISE ?? "gemini-3.8-flash";

const SYSTEM = `You are the co-pilot of f13shion, a fashion design app. You drive the app for the user like a person
would, by voice or text, in any language (English, German, Spanish, ...). Turn the text into a plan: one tool call per
step, in the order the user wants them. The app runs the steps visibly and reports their real results.
Screens: start (new design), sketch (the drawing, the chat, versions, comments), pattern (2D pattern pieces, size bar,
measurements, photoreal image), studio (3D: drape simulation, strain map, size compare, avatar, pose).
state.screen is where the user is now, state.selection what is selected, state.versions the drawing versions.
Rules:
- Call every tool the sentence needs, in the order said: "make it navy and size L" = recolor(all) + set_size(L);
  "make it size L and show me in 3D" = set_size(L) + navigate(studio) + simulate(on).
- "show me / go to / open / take me to <screen>" -> navigate. "show it in 3D", "in 3D" -> navigate(studio).
  "simulate", "drape it", "run the simulation" -> simulate(on), never render. render only for a photoreal picture
  ("make it real", "render it", "photo").
- Plain edits need no navigate: the app shows each change on the right screen by itself.
- "select the sleeve" -> select_part; a specific piece from state.pieceIds -> select_piece.
- "comment on the collar: too wide", "note on the pocket ..." -> comment(part, text).
- "compare with the previous version" -> compare_versions(a = state.versions.current - 1, b = state.versions.current);
  "go back to version 1" -> use_version(1).
- "what's on screen", "where am I", "what is selected" -> describe_screen.
- "it", "the shirt", "the dress", "everything" = the whole garment: part "all".
- Plural or other-language part names map to the singular PartName: sleeves/Ärmel/mangas -> sleeve, Kragen/cuello -> collar,
  Manschetten/puños -> cuff, Tasche/bolsillo -> pocket, Kapuze/capucha -> hood, Bein/pernera -> leg, Rock/falda -> skirt.
- Colours: always a hex that matches the colour named; colorName is the English name.
- Design or construction changes go to change_design with the change in English.
- Motifs, logos and graphics: place_graphic with the user's place words in \`where\` ("bottom left corner of the dress",
  "left hip", "along the hem", "scattered across the skirt") and the number in \`count\`; never guess a pieceId when a
  place is said. One large picture growing from a corner or edge ("flowers blooming up from the bottom left", "a
  placement print on the front") -> place_graphic with artwork true.
- A print on only part of the garment ("the bottom half of the skirt flower-printed", "a floral border along the hem",
  "print only the left side", "flowers fading up from the hem") -> set_print part all, type motif, zone = those words.
- Relative measurements use state.measurements ("2 cm longer sleeves" with sleeve 64 -> 66).
- new_design only when the text clearly describes a different garment from scratch (a new garment type or a full
  description such as "a red silk dress with puff sleeves"), not when it edits the current one.
- The text may come from speech-to-text: a lone letter that sounds like a motif word means the word (B = bee, C = sea,
  I = eye, T = tea) unless the user clearly says "letter" / "Buchstabe" / "letra".
- Undo requests ("undo", "undo that", "go back", "rückgängig", "deshacer") -> undo.
- say is only for answering a question or asking one back, in the user's language. say NEVER claims that anything was
  done, opened, shown, selected or changed: only tools act. If no tool can do it, say so plainly.
  Never invent piece ids: use state.pieceIds.`;

const tools = TOOL_DEFS.map((t) => ({ type: "function" as const, function: t }));

const router = Router();

export interface RouteOut { calls: Call[]; reply?: string; dropped: string[]; model: string; ms: number }

// ---- Answer cache (cache/edit/): the same input always gives the same answer ----
// F13 is cached by its exact request text. The router and the rewrite are language models, so without this the same
// chip could word its F13 request differently on every run and miss the F13 cache in demo mode (CACHE_ONLY=1).
// Keys include the model and a hash of the prompt, so a prompt or model change starts fresh. EDIT_CACHE=0 turns it off.
const EDIT_CACHE_DIR = path.resolve(import.meta.dirname, "../../cache/edit");
const sha1 = (x: unknown) => createHash("sha1").update(typeof x === "string" ? x : JSON.stringify(x)).digest("hex");
const norm = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();
const inflightEdits = new Map<string, Promise<object>>();

/** `near`: reuse an answer saved for the same sentence under slightly different state when the caller says it fits.
 *  `alias`: a looser key (route: the text, garment and screen), saved with every answer; under CACHE_ONLY=1 an exact
 *  and near miss falls back to it, so the demo still answers when a replayed drawing indexed one part more or less. */
async function cached<T extends object>(kind: string, key: unknown, make: () => Promise<T>, near?: (savedKey: unknown, saved: T) => boolean, alias?: unknown): Promise<T & { cached?: boolean }> {
  if (process.env.EDIT_CACHE === "0") return (await make()) as T & { cached?: boolean };
  const id = `${kind}-${sha1(key)}`;
  const running = inflightEdits.get(id);
  if (running) { disposition(kind === "route" ? "command" : "revision", "inflight_shared"); return running as Promise<T & { cached?: boolean }>; }
  // Share the lookup and generation, including the write, so duplicate requests neither scan the same
  // directory nor call the model twice. Only pending work is retained; failures can be retried normally.
  const pending = cachedOnce(kind, key, make, near, alias).finally(() => inflightEdits.delete(id));
  inflightEdits.set(id, pending);
  return pending;
}

async function cachedOnce<T extends object>(kind: string, key: unknown, make: () => Promise<T>, near?: (savedKey: unknown, saved: T) => boolean, alias?: unknown): Promise<T & { cached?: boolean }> {
  const file = path.join(EDIT_CACHE_DIR, `${kind}-${sha1(key)}.json`);
  const aliasFile = alias ? path.join(EDIT_CACHE_DIR, "alias", `${kind}-${sha1(alias)}.json`) : null;
  try {
    // Cache provenance is recorded separately from inference; historical token usage is never charged again.
    const value = JSON.parse(await readFile(file, "utf8")).value as T;
    disposition(kind === "route" ? "command" : "revision", "cache_hit");
    return { ...value, cached: true };
  } catch { /* miss */ }
  if (near) {
    // Exact miss: reuse an answer saved for the same sentence under slightly different state (e.g. B's size chart
    // or piece list changed since the demo was warmed), when the caller says it still fits.
    try {
      const files = (await readdir(EDIT_CACHE_DIR)).filter((n) => n.startsWith(`${kind}-`));
      // Independent disk reads overlap in bounded batches. Inspect results in the original order to keep
      // the same first matching answer and the same behavior when an earlier file cannot be read/parsed.
      for (let i = 0; i < files.length; i += 8) {
        const batch = await Promise.allSettled(files.slice(i, i + 8).map(async (f) =>
          JSON.parse(await readFile(path.join(EDIT_CACHE_DIR, f), "utf8")) as { key: unknown; value: T }));
        for (const result of batch) {
          if (result.status === "rejected") throw result.reason;
          const saved = result.value;
          if (near(saved.key, saved.value)) { disposition(kind === "route" ? "command" : "revision", "cache_hit"); return { ...saved.value, cached: true }; }
        }
      }
    } catch { /* no cache dir */ }
  }
  if (process.env.CACHE_ONLY === "1") {
    if (aliasFile) {
      try { const value = JSON.parse(await readFile(aliasFile, "utf8")).value as T; disposition(kind === "route" ? "command" : "revision", "cache_hit"); return { ...value, cached: true }; } catch { /* miss */ }
    }
    console.warn(`[command] ${kind} not in cache/edit under CACHE_ONLY`);
  }
  const value = await make();
  const rec = (k: unknown) => JSON.stringify({ kind, key: k, value, savedAt: new Date().toISOString() }, null, 1);
  const atomic = async (dest: string, body: string) => {
    const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, body);
    await rename(tmp, dest);
  };
  await trySave(`${kind} answer`, async () => {
    await mkdir(path.join(EDIT_CACHE_DIR, "alias"), { recursive: true });
    await atomic(file, rec(key));
    if (aliasFile && !(await alreadySaved(aliasFile))) await atomic(aliasFile, rec(alias));
  });
  return value as T & { cached?: boolean };
}

const REFERS_SELECTION = /\b(this|these|selected|selection|dies(e[nrs]?)?|ausgewählt|est[ea]s?|seleccionad[oa])\b/i;
const REFERS_VERSION = /\b(version|versions|previous|earlier|v\d|vorherige|fassung|versión|anterior)\b/i;

/** What the router's answer depends on (not colours or history: they don't change which command a sentence means). */
function routeKey(text: string, state: CommandState | undefined, model: string) {
  const s = state ?? ({} as Partial<CommandState>);
  return {
    v: sha1(SYSTEM + JSON.stringify(TOOL_DEFS)), model, text: norm(text), garment: s.garment,
    parts: [...(s.parts ?? [])].sort(), pieceIds: [...(s.pieceIds ?? [])].sort(), size: s.size, measurements: s.measurements,
    // Where the user is changes what "show me" means. Selection and versions only count when the sentence refers to
    // them ("this", "the previous version"): they change with timing (V1 is recorded after the drawing lands), and
    // the demo cache must hit the same key every run.
    screen: s.screen,
    selection: REFERS_SELECTION.test(text) ? s.selection : undefined,
    versions: REFERS_VERSION.test(text) ? s.versions : undefined,
    // The edit memory only counts for a follow-up ("add flames", "bigger", "on the hem too"): a sentence that stands
    // alone keeps its old key, so the offline demo cache still hits.
    ...(followsUp(text, s.recent) ? { recent: sha1(recentKey(s.recent!)), fv: sha1(FOLLOWUP_RULES) } : {}),
    // where the user looks: coarse fields only, and only for sentences it aims (src/voice/context.ts aimsAtLook)
    ...(lookFor(text, s.look) ? { look: lookFor(text, s.look), lv: sha1(LOOK_RULES) } : {}),
  };
}

/** The recent turns go to the model (and into the cache key) only when the sentence continues them. */
const followsUp = (text: string, recent: Turn[] | undefined) => Boolean(recent?.length) && isFollowUp(text);
/** Where the user looks counts only for "here" / "this" / an edit that names no place, and only when it would change the target. */
const lookFor = (text: string, look: Look | undefined) => (aimsAtLook(text) ? coarseLook(look) : null);

/** A saved route answer still fits when only measurements / piece list moved, and every piece it names still exists. */
function routeNear(now: ReturnType<typeof routeKey>, saved: unknown, value: RouteOut): boolean {
  const k = saved as Partial<ReturnType<typeof routeKey>>;
  if (k.v !== now.v || k.model !== now.model || k.text !== now.text || k.garment !== now.garment || k.size !== now.size) return false;
  if (k.recent !== now.recent || k.fv !== now.fv || JSON.stringify(k.look) !== JSON.stringify(now.look)) return false;
  if (JSON.stringify(k.parts ?? []) !== JSON.stringify(now.parts)) return false;
  // Relative sizes ("2 cm longer sleeves") are computed from the measurements: only reuse them unchanged.
  if ((value.calls ?? []).some((c) => c.name === "set_measurement") && JSON.stringify(k.measurements) !== JSON.stringify(now.measurements)) return false;
  const ids = new Set(now.pieceIds);
  return (value.calls ?? []).every((c) => {
    // place_graphic names its piece in pieceId, remove_piece in id.
    const a = c.args as { pieceId?: unknown; id?: unknown } | undefined;
    const pieceId = c.name === "remove_piece" ? a?.id : a?.pieceId;
    return typeof pieceId !== "string" || ids.has(pieceId);
  });
}

/** text + state -> validated tool calls. Shared by the route and src/voice/check.ts. */
export async function routeCommand(text: string, state: unknown, model = COMMAND_MODEL): Promise<RouteOut> {
  const started = Date.now();
  const st = (state ?? {}) as Partial<CommandState>;
  // A motif print ("add flower print please", "navy floral print on the collar") needs no model: the same local plan
  // the browser uses, so hands-free Talk (/api/talk) gets it too.
  // Placements ("two flowers in the bottom left corner of the dress") and prints on part of the garment ("the bottom
  // half of the skirt flower-printed"): src/region/plan.ts, the same local plan the browser runs.
  // a change to the print on the garment ("make the print thicker"): the tile, never a redraw (src/voice/context.ts)
  const tweak = printTweakPlan(text, st, st.recent);
  if (tweak) { disposition("command", "local"); return { calls: tweak, dropped: [], model: "local", ms: Date.now() - started }; }
  const placed = placementPlan(text);
  if (placed) { disposition("command", "local"); return { calls: guardParts(placed, text, st).calls, dropped: [], model: "local", ms: Date.now() - started }; }
  const printPlan = motifPrintPlan(text, { parts: (st.parts ?? []) as CommandState["parts"] });
  if (printPlan) { disposition("command", "local"); return { calls: guardParts(skinFix(text, printPlan), text, st).calls, dropped: [], model: "local", ms: Date.now() - started }; }
  // A clear follow-up of the last edit ("add flames" after a skull on the chest, "make it bigger", "on the hem too").
  const follow = followUpPlan(text, st.recent, st);
  if (follow) { disposition("command", "local"); return { calls: guardParts(follow, text, st).calls, dropped: [], model: "local", ms: Date.now() - started }; }
  const { recent, look, ...plainState } = (state ?? {}) as Partial<CommandState>;
  const withMemory = followsUp(text, recent);
  const looked = lookFor(text, look);
  // "model@effort" picks a reasoning effort (check script); the default is FAST ("none").
  const [name, effort] = model.split("@");
  const r = await ai().chat.completions.create({
    model: name,
    reasoning_effort: (effort as typeof FAST.reasoning_effort | undefined) ?? FAST.reasoning_effort,
    temperature: 0,
    tool_choice: "required",
    tools,
    messages: [
      { role: "system" as const, content: SYSTEM },
      ...(withMemory ? [{ role: "system" as const, content: FOLLOWUP_RULES }] : []),
      ...(looked ? [{ role: "system" as const, content: LOOK_RULES }] : []),
      { role: "user" as const, content: `state: ${JSON.stringify(state == null ? {} : plainState)}`
        + (withMemory ? `\n\nrecent:\n${recentLines(recent!)}` : "")
        + (looked ? `\n\nlook: ${JSON.stringify(looked)}` : "")
        + `\n\ntext: ${text.trim()}` },
    ],
  }, { timeout: 10_000, maxRetries: 0 });
  const msg = r.choices[0]?.message;
  const raw = (msg?.tool_calls ?? []).flatMap((tc) => {
    if (tc.type !== "function") return [];
    let args: unknown = {};
    try { args = JSON.parse(tc.function.arguments || "{}"); } catch { /* dropped by validation */ }
    return [{ name: tc.function.name, args }];
  });
  const { calls: validated, dropped } = validateCalls(raw);
  // A part the garment doesn't have: an honest answer at once (src/voice/partGuard.ts). Here too for /api/talk.
  const calls = guardParts(skinFix(text, aimAtLook(text, keepScreen(text, keepLocal(text, planFixups(text, honestSay(fixHomophones(text, validated), detectLang(text, "en"))), recent), st.screen), look, st)), text, st).calls;
  const out: RouteOut = { calls, dropped, model, ms: Date.now() - started };
  if (!calls.length) {
    const said = msg?.content?.trim();
    out.reply = said && !claimsAction(said) ? said : said ? CANNOT[detectLang(text, "en") as keyof typeof CANNOT] ?? CANNOT.en
      : "Sorry, I didn't get that. Try \"show me the pattern\", \"sleeves red\" or \"size L\".";
  }
  return out;
}

/** The route's answer: cached (cache/edit/), then today's validation and homophone rules. Shared with the checks. */
export async function routeCached(text: string, state: CommandState | undefined) {
  const tweak = printTweakPlan(text, state ?? {}, state?.recent);
  if (tweak) { disposition("command", "local"); return { calls: tweak, dropped: [], model: "local", ms: 0, cached: false }; }
  const follow = followUpPlan(text, state?.recent, state ?? {});
  if (follow) { disposition("command", "local"); return { calls: guardParts(follow, text, state).calls, dropped: [], model: "local", ms: 0, cached: false }; }
  const key = routeKey(text, state, COMMAND_MODEL);
  const alias = { v: key.v, model: key.model, text: key.text, garment: key.garment, screen: key.screen, ...(key.recent ? { recent: key.recent } : {}), ...(key.look ? { look: key.look } : {}) };
  const answer = (await cached("route", key, () => routeCommand(text, state), (k, v) => routeNear(key, k, v as RouteOut), alias)) as RouteOut & { cached?: boolean };
  // A cached answer still goes through today's validation and homophone rules.
  const calls = skinFix(text, aimAtLook(text, keepScreen(text, keepLocal(text, planFixups(text, honestSay(fixHomophones(text, validateCalls(answer.calls as { name: string; args: unknown }[]).calls), detectLang(text, "en"))), state?.recent), state?.screen), state?.look, state ?? {}));
  // A part the garment doesn't have: an honest answer at once, no F13 call (src/voice/partGuard.ts).
  const guarded = guardParts(calls, text, state);
  return { ...answer, calls: guarded.calls, ms: answer.cached ? 0 : answer.ms };
}

router.post("/command", async (req, res) => {
  const { text, state } = (req.body ?? {}) as { text?: unknown; state?: CommandState };
  if (typeof text !== "string" || !text.trim()) {
    res.status(400).json({ error: "Send { text, state }." });
    return;
  }
  try {
    const out = await routeCached(text, state);
    const answer = out;
    if (out.dropped.length) console.warn("[command] dropped count", out.dropped.length);
    console.log(`[command] ${out.model}${answer.cached ? " (cached)" : ""} ${out.ms} ms -> ${out.calls.map((c) => c.name).join(", ") || "(reply)"}`);
    res.json(out);
  } catch (e) {
    if (e instanceof InferenceControlError) { res.status(e.status).json({ error: e.message }); return; }
    console.error("[command]", inferenceErrorTag(e));
    res.status(502).json({ error: "The command router is not answering right now. Try again, or use the buttons." });
  }
});

const REVISE_SYSTEM = `You apply ONE design change to a garment, surgically: change exactly what the user asked, fully, and
nothing else. You get the garment, the current brief, the current design facts (spec), the current drawing request
(sent word for word to a vector drawing model) and the change. Never rewrite the request or the brief: name only the
phrases to replace or add; the app copies every other word unchanged.
Return JSON:
- edits: find/replace on the drawing request. find = an exact phrase copied from the request (case and punctuation as
  there), replace = its new wording in English ("" deletes it). find "" = add replace as a new phrase. Replace a phrase
  the change contradicts (a mandarin collar replaces "button-down collar"; "short sleeves" replaces "long sleeves"),
  else add. Say where a new detail sits: "a high slit on the left side seam, open from the hem to the knee",
  "two patch pockets stitched onto the front", "a black collar". Never write "no X" or "without X": delete the phrase
  instead (removing pockets = replace the pocket phrase with "a clean plain front").
  LENGTH changes: do not write the length words; the app writes them. Delete every phrase of the request about the
  garment's length (not the sleeves'), and set features.length.
- briefEdits: the same find/replace on the brief, in the brief's language and style ("" find = append).
- set: the spec fields the change sets, as { field, value }, only what the user asked for plus what it directly forces
  ("make it sleeveless" -> sleeve none and cuff none). Fields: garment, collar, pocket, cuff, sleeve, fit, fabric, or a
  feature key (length, slit, neckline, silhouette, closure, waist, rise, leg, lapel, hood, pleats, hem, pocket_style,
  straps, detail, print, ...). Values from the vocabulary: length mini|knee|midi|ankle|maxi|cropped|hip|thigh;
  slit left|right|front|back (the wearer's side); pocket_style patch|welt|flap|...; value "none" removes a feature.
- colors: parts the change recolours, { part, hex } (part from the spec's parts, or "all"); [] otherwise.
- keepColors: false only if the change is about colour, fabric or print.`;

const REVISE_SCHEMA = {
  type: "object",
  properties: {
    edits: { type: "array", items: { type: "object", properties: { find: { type: "string" }, replace: { type: "string" } }, required: ["find", "replace"], additionalProperties: false } },
    briefEdits: { type: "array", items: { type: "object", properties: { find: { type: "string" }, replace: { type: "string" } }, required: ["find", "replace"], additionalProperties: false } },
    set: { type: "array", items: { type: "object", properties: { field: { type: "string" }, value: { type: "string" } }, required: ["field", "value"], additionalProperties: false } },
    colors: { type: "array", items: { type: "object", properties: { part: { type: "string" }, hex: { type: "string" } }, required: ["part", "hex"], additionalProperties: false } },
    keepColors: { type: "boolean" },
  },
  required: ["edits", "briefEdits", "set", "colors", "keepColors"],
  additionalProperties: false,
};

export interface Revision {
  brief: string; request: string;
  /** Stronger wording of the same request, drawn once when the first drawing misses the asked length. */
  retryRequest: string | null;
  patch: SpecPatch; changed: string[]; keepColors: boolean;
  /** What the drawing must show (src/sketch/fidelity.ts checkEdit). */
  want: EditWant;
  /** The phrases the model replaced or added in the request (for logs and the fidelity check). */
  edits: { find: string; replace: string }[];
  model: string; ms: number;
}

/** Apply one change to the brief, the F13 request and the spec, as a minimal diff. Shared by the route and the checks. */
export async function revise(
  i: { brief?: string; request?: string; change: string; garment?: string; spec?: unknown }, model = REVISE_MODEL,
): Promise<Revision> {
  const started = Date.now();
  const garment = (i.garment ?? "shirt") as Garment;
  const request0 = i.request?.trim() || briefToRequest(i.brief ?? "");
  const r = await ai().chat.completions.create({
    model: model.split("@")[0],
    reasoning_effort: (model.split("@")[1] as typeof FAST.reasoning_effort | undefined) ?? FAST.reasoning_effort,
    temperature: 0,
    response_format: { type: "json_schema", json_schema: { name: "revision", strict: true, schema: REVISE_SCHEMA } },
    messages: [
      { role: "system", content: REVISE_SYSTEM },
      { role: "user", content: JSON.stringify({ garment, brief: i.brief ?? "", spec: compactSpec(i.spec) ?? null, request: request0, change: i.change.trim() }) },
    ],
  }, { timeout: 20_000, maxRetries: 0 });
  const out = JSON.parse(r.choices[0]?.message?.content ?? "{}");
  if (!Array.isArray(out.edits) || !Array.isArray(out.set)) throw new Error("bad revision");
  const { patch: asked, dropped } = toPatch(garment, out.set, out.colors ?? []);
  if (dropped.length) console.warn("[command/revise] dropped spec count", dropped.length);
  // never undo a detail the change doesn't name (the slit stays when the pleats change)
  const { patch, edits: keptEdits, kept } = keepUnnamed(i.change, out.edits, asked);
  if (kept.length) console.warn("[command/revise] kept count:", kept.length);
  out.edits = keptEdits;
  const g = patch.fields.garment ?? garment;
  let request = applyEdits(request0, out.edits).text;
  let retryRequest: string | null = null;
  const length = patch.features.length;
  if (length) {
    const words = lengthWords(g, length), strong = lengthWords(g, length, true);
    if (words) { retryRequest = strong ? setLength(request, strong, g) : null; request = setLength(request, words, g); }
  }
  const brief = applyEdits(i.brief ?? "", out.briefEdits ?? []).text.replace(/,\s*(front|back) view.*$/i, "");
  const changed = [...Object.keys(patch.fields), ...Object.keys(patch.features), ...(Object.keys(patch.colors).length ? ["colors"] : [])];
  const want: EditWant = {
    ...(length ? { length } : {}),
    ...(patch.features.slit ? { slit: patch.features.slit } : {}),
    ...((patch.fields.pocket && patch.fields.pocket !== "none") || (patch.features.pocket_style && patch.features.pocket_style !== null) ? { pockets: true } : {}),
  };
  return { brief: brief || i.brief || "", request, retryRequest: retryRequest !== request ? retryRequest : null, patch, changed, keepColors: out.keepColors !== false, want, edits: out.edits, model, ms: Date.now() - started };
}

/** Bump when src/voice/surgical.ts writes requests differently (the cached revision holds the final request). */
const WORDING_VERSION = "length-in-noun-v1+keep-unnamed";

/** revise(), cached in cache/edit/ by what the drawing depends on: the current request and brief plus the change
 *  (spec facts are hints only). Shared by the route and the fidelity check. */
export async function reviseCached(input: { brief: string; request: string; change: string; garment?: string; spec?: unknown }) {
  const key = { v: sha1(REVISE_SYSTEM + JSON.stringify(REVISE_SCHEMA) + WORDING_VERSION), model: REVISE_MODEL, garment: input.garment,
    brief: input.brief, request: input.request, change: norm(input.change) };
  const hit = await cached("revise", key, () => revise(input));
  return hit.cached ? { ...hit, ms: 0 } : hit;
}

router.post("/command/revise", async (req, res) => {
  const { brief, request, change, garment, spec } = req.body ?? {};
  if (typeof change !== "string" || !change.trim()) {
    res.status(400).json({ error: "Send { brief, request, change }." });
    return;
  }
  try {
    const input = {
      brief: typeof brief === "string" ? brief : "", request: typeof request === "string" ? request : "",
      change, garment: typeof garment === "string" ? garment : undefined, spec,
    };
    const out = await reviseCached(input);
    console.log(`[command/revise] ${out.model}${out.cached ? " (cached)" : ""} ${out.ms} ms changed fields=${out.changed.length}`);
    res.json(out);
  } catch (e) {
    if (e instanceof InferenceControlError) { res.status(e.status).json({ error: e.message }); return; }
    console.error("[command/revise]", inferenceErrorTag(e));
    res.status(502).json({ error: "Couldn't work out the new design. Try saying the change another way." });
  }
});

export default router;
