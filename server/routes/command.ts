// Edit loop and co-pilot planner (owned by the Edit loop subchat).
//   POST /api/command { text, state }  -> { calls: [{ name, args }], reply?, model, ms, dropped? }
//        Gemini tool calling: one sentence -> a plan of edit and UI tool calls (src/voice/tools.ts), run visibly by
//        src/agent/runner.ts. state carries the screen and the selection. say can't claim actions (honestSay).
//   POST /api/command/revise { brief, request?, change, garment? } -> { brief, request, keepColors, model, ms }
//        For change_design: rewrites the full brief and the full F13 drawing request with the change folded in
//        (F13 has no memory, so every redraw sends the whole request).
// Models (measured, see src/voice/check.ts): COMMAND_MODEL for the live router, REVISE_MODEL for the rewrite that
// runs while the user is already waiting 10-30 s on F13. Both switchable by env var.
import { Router } from "express";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ai, FAST } from "../ai.ts";
import { CANNOT, claimsAction, fixHomophones, honestSay, planFixups, TOOL_DEFS, validateCalls, type Call, type CommandState } from "../../src/voice/tools.ts";
import { detectLang } from "../../src/assistant/lang.ts";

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

/** `near`: reuse an answer saved for the same sentence under slightly different state when the caller says it fits.
 *  `alias`: a looser key (route: the text, garment and screen), saved with every answer; under CACHE_ONLY=1 an exact
 *  and near miss falls back to it, so the demo still answers when a replayed drawing indexed one part more or less. */
async function cached<T extends object>(kind: string, key: unknown, make: () => Promise<T>, near?: (savedKey: unknown, saved: T) => boolean, alias?: unknown): Promise<T & { cached?: boolean }> {
  if (process.env.EDIT_CACHE === "0") return (await make()) as T & { cached?: boolean };
  const file = path.join(EDIT_CACHE_DIR, `${kind}-${sha1(key)}.json`);
  const aliasFile = alias ? path.join(EDIT_CACHE_DIR, "alias", `${kind}-${sha1(alias)}.json`) : null;
  try {
    return { ...(JSON.parse(await readFile(file, "utf8")).value as T), cached: true };
  } catch { /* miss */ }
  if (near) {
    // Exact miss: reuse an answer saved for the same sentence under slightly different state (e.g. B's size chart
    // or piece list changed since the demo was warmed), when the caller says it still fits.
    try {
      for (const f of (await readdir(EDIT_CACHE_DIR)).filter((n) => n.startsWith(`${kind}-`))) {
        const saved = JSON.parse(await readFile(path.join(EDIT_CACHE_DIR, f), "utf8")) as { key: unknown; value: T };
        if (near(saved.key, saved.value)) return { ...saved.value, cached: true };
      }
    } catch { /* no cache dir */ }
  }
  if (process.env.CACHE_ONLY === "1") {
    if (aliasFile) {
      try { return { ...(JSON.parse(await readFile(aliasFile, "utf8")).value as T), cached: true }; } catch { /* miss */ }
    }
    console.warn(`[command] ${kind} not in cache/edit under CACHE_ONLY: ${JSON.stringify(key).slice(0, 600)}`);
  }
  const value = await make();
  await mkdir(path.join(EDIT_CACHE_DIR, "alias"), { recursive: true });
  const rec = (k: unknown) => JSON.stringify({ kind, key: k, value, savedAt: new Date().toISOString() }, null, 1);
  await writeFile(file, rec(key));
  if (aliasFile) await writeFile(aliasFile, rec(alias));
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
  };
}

/** A saved route answer still fits when only measurements / piece list moved, and every piece it names still exists. */
function routeNear(now: ReturnType<typeof routeKey>, saved: unknown, value: RouteOut): boolean {
  const k = saved as Partial<ReturnType<typeof routeKey>>;
  if (k.v !== now.v || k.model !== now.model || k.text !== now.text || k.garment !== now.garment || k.size !== now.size) return false;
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
  // "model@effort" picks a reasoning effort (check script); the default is FAST ("none").
  const [name, effort] = model.split("@");
  const r = await ai().chat.completions.create({
    model: name,
    reasoning_effort: (effort as typeof FAST.reasoning_effort | undefined) ?? FAST.reasoning_effort,
    temperature: 0,
    tool_choice: "required",
    tools,
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: `state: ${JSON.stringify(state ?? {})}\n\ntext: ${text.trim()}` },
    ],
  });
  const msg = r.choices[0]?.message;
  const raw = (msg?.tool_calls ?? []).flatMap((tc) => {
    if (tc.type !== "function") return [];
    let args: unknown = {};
    try { args = JSON.parse(tc.function.arguments || "{}"); } catch { /* dropped by validation */ }
    return [{ name: tc.function.name, args }];
  });
  const { calls: validated, dropped } = validateCalls(raw);
  const calls = planFixups(text, honestSay(fixHomophones(text, validated), detectLang(text, "en")));
  const out: RouteOut = { calls, dropped, model, ms: Date.now() - started };
  if (!calls.length) {
    const said = msg?.content?.trim();
    out.reply = said && !claimsAction(said) ? said : said ? CANNOT[detectLang(text, "en") as keyof typeof CANNOT] ?? CANNOT.en
      : "Sorry, I didn't get that. Try \"show me the pattern\", \"sleeves red\" or \"size L\".";
  }
  return out;
}

router.post("/command", async (req, res) => {
  const { text, state } = (req.body ?? {}) as { text?: unknown; state?: CommandState };
  if (typeof text !== "string" || !text.trim()) {
    res.status(400).json({ error: "Send { text, state }." });
    return;
  }
  try {
    const key = routeKey(text, state, COMMAND_MODEL);
    const alias = { v: key.v, model: key.model, text: key.text, garment: key.garment, screen: key.screen };
    const answer = (await cached("route", key, () => routeCommand(text, state), (k, v) => routeNear(key, k, v as RouteOut), alias)) as RouteOut & { cached?: boolean };
    // A cached answer still goes through today's validation and homophone rules.
    const out = { ...answer, calls: planFixups(text, honestSay(fixHomophones(text, validateCalls(answer.calls as { name: string; args: unknown }[]).calls), detectLang(text, "en"))), ms: answer.cached ? 0 : answer.ms };
    if (out.dropped.length) console.warn("[command] dropped", out.dropped);
    console.log(`[command] ${out.model}${answer.cached ? " (cached)" : ""} ${out.ms} ms ${JSON.stringify(text)} -> ${out.calls.map((c) => c.name).join(", ") || "(reply)"}`);
    res.json(out);
  } catch (e) {
    console.error("[command]", e);
    res.status(502).json({ error: "The command router is not answering right now. Try again, or use the buttons." });
  }
});

const REVISE_SYSTEM = `You revise a garment design after an edit. You get the garment, the current brief, the current
design facts (spec), the current drawing request sent to a vector drawing model (no memory: it must get the whole
description every time) and the change.
Return JSON:
- brief: the full new brief, same language and style as the current one, with the change folded in and anything it
  contradicts removed (a mandarin collar replaces a button-down collar; "no pocket" removes the pocket).
- request: the full new drawing request in English: the garment type (exactly the given garment, unless the change
  turns it into another one), colour, fabric and details, ending in "front view, laid flat". Keep every detail the
  change does not touch. State absences and choices from the spec explicitly so the drawing model does not invent
  them: pocket "none" -> "no pockets", sleeve "short" -> "short sleeves", sleeve "none" -> "sleeveless", cuff "none"
  on a long sleeve -> "plain sleeve hems", collar "none" -> name the neckline. Fix mistakes in the current request: a
  dress is never a "dress shirt", trousers are never a shirt, and say "men's" or "women's" only if the brief does.
- changed: the spec fields the change touches, from: garment, collar, pocket, cuff, sleeve, fit, fabric, or a
  feature key (neckline, length, silhouette, closure, waist, rise, leg, lapel, hood, ...). Only what the user asked
  for, plus what it directly forces (a mandarin collar -> ["collar"]; "make it sleeveless" -> ["sleeve", "cuff"]).
- keepColors: false if the change is about colour, fabric or print, else true.`;

const REVISE_SCHEMA = {
  type: "object",
  properties: {
    brief: { type: "string" }, request: { type: "string" },
    changed: { type: "array", items: { type: "string" } }, keepColors: { type: "boolean" },
  },
  required: ["brief", "request", "changed", "keepColors"],
  additionalProperties: false,
};

export interface Revision { brief: string; request: string; changed: string[]; keepColors: boolean; model: string; ms: number }

/** Fold a change into the full brief and the full F13 request. Shared by the route and the check script. */
export async function revise(
  i: { brief?: string; request?: string; change: string; garment?: string; spec?: unknown }, model = REVISE_MODEL,
): Promise<Revision> {
  const started = Date.now();
  const r = await ai().chat.completions.create({
    model: model.split("@")[0],
    reasoning_effort: (model.split("@")[1] as typeof FAST.reasoning_effort | undefined) ?? FAST.reasoning_effort,
    temperature: 0,
    response_format: { type: "json_schema", json_schema: { name: "revision", strict: true, schema: REVISE_SCHEMA } },
    messages: [
      { role: "system", content: REVISE_SYSTEM },
      { role: "user", content: JSON.stringify({ garment: i.garment ?? "shirt", brief: i.brief ?? "", spec: i.spec ?? null, request: i.request || null, change: i.change.trim() }) },
    ],
  });
  const out = JSON.parse(r.choices[0]?.message?.content ?? "{}");
  if (typeof out.brief !== "string" || typeof out.request !== "string" || !out.request.trim()) throw new Error("bad revision");
  const changed = Array.isArray(out.changed) ? out.changed.filter((x: unknown): x is string => typeof x === "string").map((x: string) => x.toLowerCase()) : [];
  return { brief: out.brief.trim(), request: out.request.trim(), changed, keepColors: out.keepColors !== false, model, ms: Date.now() - started };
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
    // Keyed by what the drawing depends on: the current request and brief plus the change (spec facts are hints only).
    const key = { v: sha1(REVISE_SYSTEM + JSON.stringify(REVISE_SCHEMA)), model: REVISE_MODEL, garment: input.garment,
      brief: input.brief, request: input.request, change: norm(change) };
    const hit = await cached("revise", key, () => revise(input));
    const out = hit.cached ? { ...hit, ms: 0 } : hit;
    console.log(`[command/revise] ${out.model}${out.cached ? " (cached)" : ""} ${out.ms} ms ${JSON.stringify(change)} -> ${JSON.stringify(out.request)} changed=${out.changed.join(",")}`);
    res.json(out);
  } catch (e) {
    console.error("[command/revise]", e);
    res.status(502).json({ error: "Couldn't work out the new design. Try saying the change another way." });
  }
});

export default router;
