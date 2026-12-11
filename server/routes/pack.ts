// Factory pack API (owned by the Factory pack subchat). Every F13 call goes through server/f13.ts draw().
//   POST /api/pack/sketch { request, view: "front"|"back", language }   -> { svg, cached, ms }   labelled drawing
//   POST /api/pack/text   { language, strings[], steps[] }             -> { strings[], steps[], model, cached, ms }
//   POST /api/pack/notes  { language, spec, hasPattern, ... }          -> { construction[], care[], quality[], ... }
//   POST /api/pack/chart  { request }                                  -> { svg, cached, ms }   size chart / flowchart
// F13 ignores `language` for charts and flowcharts, so their words arrive already translated (from /text).
// Gemini answers are cached in cache/pack/<sha1>.json (same idea as F13's cache), so a demo pack renders
// from disk; CACHE_ONLY=1 serves only from that cache.
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { Router, type Response } from "express";
import { draw, F13Error, CACHE_DIR, trySave, alreadySaved } from "../f13.ts";
import { ai, geminiFetch } from "../ai.ts";
import { compactSpec, disposition, InferenceControlError, inferenceErrorTag } from "../usage.ts";
import { backRequest } from "./draw.ts";

const router = Router();

/** The pack runs once and the user is already waiting on F13 drawings (10-30 s), so it takes the strongest model
 *  that keeps a live pack reasonable. Measured 28 Nov 2026 (notes in tr/en, strings+steps in zh):
 *    gemini-4-argon          9-16 s  best factory terms (zh: 袖克夫, 埋夹, 洗水唛), accurate construction   <- chosen
 *    gemini-3.1-pro-preview 17-39 s  good, terser; mixed up ISO 4915 (stitches) and 4916 (seams)          <- fallback
 *    gemini-3.8-flash       15-29 s  good;  gemini-pro-latest 19 s;  gemini-4-carbon timed out at 60 s
 *  Override with AI_MODEL_PACK (notes) and AI_MODEL_PACK_TEXT (labels, sewing steps). On an error the
 *  fallback model answers instead. */
export const PACK_MODEL = process.env.AI_MODEL_PACK ?? "gemini-4-argon";
export const PACK_TEXT_MODEL = process.env.AI_MODEL_PACK_TEXT ?? "gemini-4-argon";
export const PACK_FALLBACK = process.env.AI_MODEL_PACK_FALLBACK ?? "gemini-3.1-pro-preview";

/** PACK_TRACE=<file>: append every F13 cache key the pack uses (to find unused cache entries). */
const trace = (key: string) => process.env.PACK_TRACE ? appendFile(process.env.PACK_TRACE, `${key}\n`).catch(() => {}) : undefined;

const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const languageOf = (v: unknown) => (typeof v === "string" && LANG.test(v) ? v : null);

// ---------- Gemini with a disk cache ----------

const AI_CACHE = path.join(CACHE_DIR, "pack");

const inflight = new Map<string, Promise<{ value: unknown; cached: boolean; ms: number }>>();

/** The same input twice at once (React StrictMode, two tabs) makes one AI call, so the page and the cache
 *  always hold the same answer, and requests built from it (flowchart, chart) hit the cache next time. */
/** `alias`: a looser key (e.g. language + brief). Under CACHE_ONLY=1 an exact miss falls back to the last answer
 *  saved under the same alias, so a demo still opens when an upstream live step (the spec) words a value differently. */
function cachedJson<T>(input: unknown, run: () => Promise<T>, alias?: unknown): Promise<{ value: T; cached: boolean; ms: number }> {
  const key = createHash("sha1").update(JSON.stringify(input)).digest("hex");
  const running = inflight.get(key);
  if (running) { disposition(packTask(input), "inflight_shared"); return running as Promise<{ value: T; cached: boolean; ms: number }>; }
  const p = cachedJsonOnce(key, input, run, alias).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
const packTask = (input: any) => input?.prompt ? "cover" : input?.design ? "pack_notes" : "pack_text";

/** An alias file points at a cache file by its sha1 name. Stored as `cacheFile` (older files used `key`, which
 *  secret scanners read as an API key). */
const aliasTarget = (j: { cacheFile?: string; key?: string }): string => {
  const k = j.cacheFile ?? j.key;
  if (typeof k !== "string" || !/^[0-9a-f]{40}$/.test(k)) throw new Error("bad alias file");
  return k;
};

const aliasFile = (alias: unknown) =>
  path.join(AI_CACHE, "alias", `${createHash("sha1").update(JSON.stringify(alias)).digest("hex")}.json`);

/** Points the CACHE_ONLY fallback at an answer made just now, unless the alias already leads to a saved one. */
async function saveAlias(file: string, answers: string, alias: unknown, key: string) {
  const old = await readFile(file, "utf8").then((x) => aliasTarget(JSON.parse(x))).catch(() => null);
  if (old && (await alreadySaved(path.join(answers, `${old}.json`)))) return;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ alias, cacheFile: key }, null, 1));
}

async function cachedJsonOnce<T>(key: string, input: unknown, run: () => Promise<T>, alias?: unknown): Promise<{ value: T; cached: boolean; ms: number }> {
  const file = path.join(AI_CACHE, `${key}.json`);
  const t0 = Date.now();
  try {
    const hit = JSON.parse(await readFile(file, "utf8"));
    if (hit?.value?.complete !== false) { disposition(packTask(input), "cache_hit"); return { value: hit.value as T, cached: true, ms: Date.now() - t0 }; }
  } catch { /* miss */ }
  if (process.env.CACHE_ONLY === "1") {
    if (alias !== undefined) {
      try {
        const near = aliasTarget(JSON.parse(await readFile(aliasFile(alias), "utf8")));
        const hit = JSON.parse(await readFile(path.join(AI_CACHE, `${near}.json`), "utf8"));
        if (hit?.value?.complete !== false) {
          disposition(packTask(input), "cache_hit");
          console.warn("[pack] CACHE_ONLY: exact miss, serving the matching cached alias");
          return { value: hit.value as T, cached: true, ms: Date.now() - t0 };
        }
      } catch { /* no alias either */ }
    }
    throw new HttpError(503, "CACHE_ONLY=1 and this pack text is not in cache/pack/.");
  }
  const value = await run();
  const ms = Date.now() - t0;
  if ((value as { complete?: boolean } | null)?.complete !== false) {
    await trySave("pack answer", async () => {
      await mkdir(AI_CACHE, { recursive: true });
      await writeFile(file, JSON.stringify({ input, value, ms, savedAt: new Date().toISOString() }, null, 1));
    });
    if (alias !== undefined) await trySave("pack alias", () => saveAlias(aliasFile(alias), AI_CACHE, alias, key));
  }
  return { value, cached: false, ms };
}

// ---------- phrase dictionary per language (CACHE_ONLY fallback for /pack/text) ----------

const dictFile = (lang: string) => path.join(AI_CACHE, "dict", `${lang}.json`);
async function readDict(lang: string): Promise<Record<string, string>> {
  try { return JSON.parse(await readFile(dictFile(lang), "utf8")); } catch { return {}; }
}
// One write at a time per language, to a temp file renamed over the old one: parallel /pack/text requests (the
// chunked label translations) used to interleave read-modify-write and leave the JSON truncated or doubled.
const learning = new Map<string, Promise<void>>();
function learn(lang: string, src: string[], out: string[]): Promise<void> {
  const next = (learning.get(lang) ?? Promise.resolve()).then(async () => {
    const d = await readDict(lang);
    let changed = false;
    src.forEach((s, i) => { if (s && out[i] && !(s in d)) { d[s] = out[i]; changed = true; } });
    if (!changed) return;
    await mkdir(path.dirname(dictFile(lang)), { recursive: true });
    const tmp = `${dictFile(lang)}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(Object.fromEntries(Object.entries(d).sort()), null, 1));
    await rename(tmp, dictFile(lang));
  }).catch((e) => console.warn(`[pack] dictionary ${lang}: ${(e as Error).message}`));
  learning.set(lang, next);
  return next;
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function askJson<T>(model: string, system: string, user: string, schema: Record<string, unknown>, name: string): Promise<T> {
  try {
    return await askJsonOnce<T>(model, system, user, schema, name);
  } catch (e) {
    if (model === PACK_FALLBACK || e instanceof HttpError || e instanceof InferenceControlError) throw e;
    console.warn(`[pack] ${model} failed (${inferenceErrorTag(e)}); asking ${PACK_FALLBACK}`);
    return askJsonOnce<T>(PACK_FALLBACK, system, user, schema, name);
  }
}

async function askJsonOnce<T>(model: string, system: string, user: string, schema: Record<string, unknown>, name: string): Promise<T> {
  const r = await ai().chat.completions.create({
    model,
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    response_format: { type: "json_schema", json_schema: { name, strict: true, schema } },
  }, { timeout: 90_000 });
  const text = r.choices[0]?.message?.content ?? "";
  try { return JSON.parse(text) as T; } catch { throw new HttpError(502, "The AI answered in a broken format. Try again."); }
}

function fail(res: Response, e: unknown, what: string) {
  if (e instanceof InferenceControlError) { res.status(e.status).json({ error: e.message }); return; }
  if (e instanceof HttpError) { res.status(e.status).json({ error: e.message }); return; }
  if (e instanceof F13Error) {
    const msg = e.status === 422 ? `F13 couldn't draw the ${what}.`
      : e.status === 429 ? "F13 is busy. Try again in a moment."
      : e.code === "cache_miss" ? `The ${what} is not cached yet (CACHE_ONLY=1).`
      : `F13 failed on the ${what}: ${e.message}`;
    res.status(e.status >= 400 && e.status < 600 ? e.status : 502).json({ error: msg });
    return;
  }
  const status = (e as { status?: number })?.status;
  console.error(`[pack] ${what}:`, inferenceErrorTag(e));
  res.status(status && status >= 400 && status < 600 ? status : 502)
    .json({ error: `The ${what} failed: ${(e as Error)?.message ?? "unknown error"}` });
}

// ---------- F13: labelled sketch, charts ----------

/** "…, front view, laid flat" -> "…, back view, laid flat"; otherwise append the view. */
export function viewRequest(request: string, view: "front" | "back") {
  const base = request.trim().replace(/[.\s]+$/, "");
  if (view === "front") return /front view/i.test(base) ? base : `${base}, front view`;
  if (/front view/i.test(base)) return base.replace(/front view/i, "back view");
  return `${base}, back view`;
}

router.post("/pack/sketch", async (req, res) => {
  const { request, view, language } = req.body ?? {};
  if (typeof request !== "string" || !request.trim() || (view !== "front" && view !== "back")) {
    res.status(400).json({ error: "Send { request, view: \"front\" | \"back\", language }." });
    return;
  }
  const lang = languageOf(language);
  try {
    // The back describes only what shows from behind (draw.ts backRequest), so no chest pocket drawn on the back.
    // If that rewrite isn't available (demo cache, Gemini down), the old view swap keeps the saved backs.
    const old = viewRequest(request, view);
    const language = lang && lang !== "en" ? lang : undefined;
    let wanted = old;
    if (view === "back") {
      const b = await backRequest(viewRequest(request, "front"));
      if (b.model !== "fallback") wanted = b.request;
    }
    // a new back that F13 can't draw yet (down, or not in the demo cache): the back as drawn before
    const r = await draw({ request: wanted, labels: true, language }).catch((e) => {
      if (wanted === old) throw e;
      console.warn(`[pack] back from its own request failed (${inferenceErrorTag(e)}); using the view swap`);
      return draw({ request: old, labels: true, language });
    });
    trace(r.key);
    res.json({ svg: r.svg, cached: r.cached, ms: r.ms });
  } catch (e) { fail(res, e, `${view} sketch`); }
});

/** Chart alias: kind + language + brief -> the F13 cache key last drawn for it (CACHE_ONLY fallback, as for the notes). */
const chartAliasFile = (alias: unknown) =>
  path.join(AI_CACHE, "alias", `chart-${createHash("sha1").update(JSON.stringify(alias)).digest("hex")}.json`);

router.post("/pack/chart", async (req, res) => {
  const { request, alias } = req.body ?? {};
  const aliasOk = alias && typeof alias === "object" && JSON.stringify(alias).length < 2000;
  if (typeof request !== "string" || !request.trim() || request.length > 2000) {
    res.status(400).json({ error: "Send { request } (a chart or flowchart, up to 2000 characters)." });
    return;
  }
  try {
    const r = await draw({ request: request.trim() });
    trace(r.key);
    if (aliasOk && !r.cached) await trySave("chart alias", () => saveAlias(chartAliasFile(alias), CACHE_DIR, alias, r.key));
    res.json({ svg: r.svg, cached: r.cached, ms: r.ms });
  } catch (e) {
    // Demo mode: the live spec worded a step differently, so this exact chart was never drawn. Serve the chart
    // last drawn for the same design, language and kind.
    if (e instanceof F13Error && e.code === "cache_miss" && aliasOk) {
      try {
        const key = aliasTarget(JSON.parse(await readFile(chartAliasFile(alias), "utf8")));
        const hit = JSON.parse(await readFile(path.join(CACHE_DIR, `${key}.json`), "utf8"));
        console.warn("[pack] CACHE_ONLY: chart exact miss, serving the matching cached alias");
        trace(key);
        res.json({ svg: hit.svg, cached: true, ms: 0 });
        return;
      } catch { /* no alias either */ }
    }
    fail(res, e, "chart");
  }
});

// ---------- Gemini: translated strings and sewing steps ----------

const strArr = { type: "array", items: { type: "string" } };
export const CARE_CODES = ["wash-30", "wash-40", "wash-60", "hand-wash", "no-wash", "bleach", "no-bleach", "tumble-low",
  "tumble-normal", "no-tumble", "iron-low", "iron-medium", "iron-high", "no-iron", "dry-clean-p", "dry-clean-f", "no-dry-clean"];
/** "1. Sew…" / "2) Sew…" -> "Sew…": the page numbers the list itself. */
const unnumber = (a: unknown) => (Array.isArray(a) ? a : []).map((s) => String(s).replace(/^\s*(\d+[.)]|[-•*])\s+/, "").trim()).filter(Boolean);

router.post("/pack/text", async (req, res) => {
  const { language, strings, steps } = req.body ?? {};
  const lang = languageOf(language);
  const ok = (a: unknown): a is string[] => Array.isArray(a) && a.length <= 400 && a.every((s) => typeof s === "string" && s.length < 600);
  if (!lang || !ok(strings) || !ok(steps)) {
    res.status(400).json({ error: "Send { language, strings: string[], steps: string[] }." });
    return;
  }
  // v2: steps are translated, never rewritten (v1 let Gemini "rewrite" them and it added a fly zip the pattern lacks).
  // Labels-only requests keep v1, so their saved translations still hit.
  const input = { v: steps.length ? 2 : 1, model: PACK_TEXT_MODEL, lang, strings, steps };
  try {
    const out = await cachedJson(input, async () => {
      const system =
        "You localise a garment factory tech pack for the sewing floor. Use the standard garment-industry terms " +
        "a factory in that language uses (e.g. pt: pala, pé de gola, carcela; tr: roba, yaka ayağı, pat; zh: 过肩, 领座, 门襟). " +
        "Keep numbers, units, sizes (XS-XL), hex colours and codes exactly. Keep each string short, like the source.";
      const user =
        `Target language: ${lang}.\n` +
        `1) Translate every item of "strings" (UI labels and design values), same order, same count.\n` +
        `2) Translate every item of "steps" (sewing-order steps from the pattern's seam data) faithfully into the target ` +
        `language, same order, same count. Translate only: never add, drop or change an operation, a part, a trim (zip, ` +
        `button, interfacing), a stitch or a measurement that the English step does not state.\n\n` +
        JSON.stringify({ strings, steps });
      const schema = {
        type: "object", additionalProperties: false, required: ["strings", "steps"],
        properties: { strings: strArr, steps: strArr },
      };
      const fits = (x: { strings?: string[]; steps?: string[] }) => x.strings?.length === strings.length && x.steps?.length === steps.length;
      let j = await askJson<{ strings: string[]; steps: string[] }>(PACK_TEXT_MODEL, system, user, schema, "pack_text");
      if (!fits(j)) {
        console.warn(`[pack] ${lang}: translation came back with ${j.strings?.length}/${strings.length} strings, ${j.steps?.length}/${steps.length} steps; asking again`);
        const again = await askJson<{ strings: string[]; steps: string[] }>(PACK_TEXT_MODEL, system,
          `${user}\n\nReturn exactly ${strings.length} strings and ${steps.length} steps.`, schema, "pack_text");
        if (fits(again) || !fits(j)) j = again;
      }
      let complete = fits(j);
      if (!complete) {
        const chunkList = async (items: string[], kind: "strings" | "steps"): Promise<{ out: string[]; ok: boolean }> => {
          if (!items.length) return { out: [], ok: true };
          const out: string[] = [];
          let ok = true;
          for (let i = 0; i < items.length; i += 15) {
            const slice = items.slice(i, i + 15);
            const payload = kind === "strings" ? { strings: slice, steps: [] } : { strings: [], steps: slice };
            const q =
              `Target language: ${lang}.\n` +
              `Translate every item of "${kind}" into the target language, same order, same count (${slice.length}). ` +
              `Never add, drop or change operations, parts, trims, stitches or measurements.\n\n` +
              JSON.stringify(payload);
            const r = await askJson<{ strings: string[]; steps: string[] }>(PACK_TEXT_MODEL, system, q, schema, "pack_text").catch(() => null);
            if (r && r[kind]?.length === slice.length) out.push(...r[kind]);
            else { out.push(...slice); ok = false; }
          }
          return { out, ok };
        };
        // Each list has its own prompt and preserves its own ordering/fallbacks. Repair the independent
        // lists together; chunks within a list remain sequential rather than starting an unbounded burst.
        const [sRes, stRes] = await Promise.all([
          j.strings?.length === strings.length ? { out: j.strings, ok: true } : chunkList(strings, "strings"),
          j.steps?.length === steps.length ? { out: j.steps, ok: true } : chunkList(steps, "steps"),
        ]);
        j = { strings: sRes.out, steps: stRes.out };
        complete = sRes.ok && stRes.ok;
      }
      // Same count or the English source: a shifted translation would put labels on the wrong values.
      return {
        strings: j.strings?.length === strings.length ? j.strings : strings,
        steps: j.steps?.length === steps.length ? j.steps : steps,
        complete,
      };
    });
    if (out.value.complete && !out.cached) await learn(lang, [...strings, ...steps], [...out.value.strings, ...out.value.steps]);
    res.json({ ...out.value, model: PACK_TEXT_MODEL, cached: out.cached, ms: out.ms });
  } catch (e) {
    // Demo mode and this exact page was never translated: translate phrase by phrase from earlier packs.
    if (e instanceof HttpError && e.status === 503 && process.env.CACHE_ONLY === "1") {
      const d = await readDict(lang);
      const map = (a: string[]) => a.map((x) => d[x] ?? x);
      const complete = [...strings, ...steps].every((x) => !x || x in d);
      res.json({ strings: map(strings), steps: map(steps), complete, model: "cache-dictionary", cached: true, ms: 0 });
      return;
    }
    fail(res, e, "translation");
  }
});

// ---------- Gemini: construction, care and quality notes ----------

router.post("/pack/notes", async (req, res) => {
  const { language, spec, hasPattern, seamAllowanceCm, seamNotes, fabricWidthCm, closure } = req.body ?? {};
  // The pattern's front closure, sent only when it isn't buttons (zip, pullover): no buttonholes then.
  const closureKind = closure === "zip" || closure === "pullover" ? closure : null;
  const lang = languageOf(language);
  if (!lang || typeof spec !== "object" || !spec || typeof spec.garment !== "string") {
    res.status(400).json({ error: "Send { language, spec, hasPattern }." });
    return;
  }
  const design = {
    brief: String(spec.brief ?? "").slice(0, 600), garment: spec.garment, fit: spec.fit, fabric: spec.fabric,
    collar: spec.collar, cuff: spec.cuff, sleeve: spec.sleeve, pocket: spec.pocket,
    colors: spec.colors, prints: compactSpec(spec).prints, features: spec.features,
  };
  const pattern = hasPattern ? {
    seamAllowanceCm: Array.isArray(seamAllowanceCm) ? seamAllowanceCm.slice(0, 8) : undefined,
    seamNotes: Array.isArray(seamNotes) ? seamNotes.slice(0, 20).map((s: unknown) => String(s).slice(0, 300)) : undefined,
    fabricWidthCm: typeof fabricWidthCm === "number" ? fabricWidthCm : undefined,
    ...(closureKind ? { frontClosure: closureKind } : {}),
  } : null;
  const input = { v: 2, model: PACK_MODEL, lang, design, pattern };
  try {
    const out = await cachedJson(input, async () => {
      const system =
        "You are a senior garment technologist writing the construction, care and quality sections of a factory " +
        "tech pack. Write for sewing operators and QC staff, in the factory's language, with the standard industry " +
        "terms of that language. Be concrete: seam types (ISO 4915 class where useful), stitches per 3 cm, seam " +
        `allowances, interfacing, pressing${closureKind ? "" : ", buttonholes"}. Never contradict the given design or pattern data; ` +
        "where the pattern gives a seam allowance or a note, use it. No marketing words.";
      const user =
        `Factory language: ${lang}. Write everything in that language.\n` +
        `Design spec: ${JSON.stringify(design)}\n` +
        (pattern ? `Pattern data: ${JSON.stringify(pattern)}\n` : "There is no pattern for this garment yet: give general construction guidance for it.\n") +
        (closureKind === "pullover" ? "The front is one piece cut on the fold: a pullover with no front opening, no placket, no buttons and no buttonholes.\n" : "") +
        (closureKind === "zip" ? "The front closes with a zip (two front pieces, a zip closure seam): no front buttons and no buttonholes on the front.\n" : "") +
        `Return: construction (6-9 instructions in sewing order, without numbers), care (4-6 care-label lines for ` +
        `this fabric), quality (4-6 checks for final inspection), careSymbols (one ISO 3758 symbol per group, in ` +
        `order: washing, bleaching, tumble drying, ironing, professional cleaning), and fibre (the care-label fibre line).`;
      const j = await askJson<{ construction: string[]; care: string[]; quality: string[]; careSymbols: string[]; fibre: string }>(
        PACK_MODEL, system, user, {
          type: "object", additionalProperties: false,
          required: ["construction", "care", "quality", "careSymbols", "fibre"],
          properties: {
            construction: strArr, care: strArr, quality: strArr,
            careSymbols: { type: "array", items: { type: "string", enum: CARE_CODES } }, fibre: { type: "string" },
          },
        }, "pack_notes");
      return {
        construction: unnumber(j.construction), care: unnumber(j.care), quality: unnumber(j.quality),
        careSymbols: [...new Set((j.careSymbols ?? []).filter((c) => CARE_CODES.includes(c)))], fibre: String(j.fibre ?? ""),
      };
    }, { kind: "notes", lang, brief: design.brief, garment: design.garment, hasPattern: Boolean(pattern) });
    res.json({ ...out.value, model: PACK_MODEL, cached: out.cached, ms: out.ms });
  } catch (e) { fail(res, e, "construction notes"); }
});

// ---------- Gemini image: cover when C's renderImage is missing ----------

/** Native image model (about 7 s). Override with AI_MODEL_PACK_COVER. */
export const PACK_COVER_MODEL = process.env.AI_MODEL_PACK_COVER ?? "gemini-3.1-flash-image";

router.post("/pack/cover", async (req, res) => {
  const { spec, request } = req.body ?? {};
  if (typeof spec !== "object" || !spec || typeof spec.garment !== "string") {
    res.status(400).json({ error: "Send { spec, request }." });
    return;
  }
  const colours = Object.entries(spec.colors ?? {}).map(([part, hex]) => `${part} ${hex}`).join(", ");
  const prints = Object.entries(spec.prints ?? {}).map(([part, p]) => `${part}: ${JSON.stringify(p)}`).join("; ");
  const features = Object.entries(spec.features ?? {}).map(([k, v]) => `${k} ${v}`).join(", ");
  const prompt =
    `Photo-real studio flat lay of one garment, seen from directly above, centred, on a plain light grey background, ` +
    `soft even daylight, crisp fabric texture, no people, no hanger, no text, no logos, no props. ` +
    `The garment: ${String(spec.brief ?? "").slice(0, 400)}. Type: ${spec.garment}. Fabric: ${spec.fabric}. ` +
    `Fit: ${spec.fit}. Collar: ${spec.collar}. Cuffs: ${spec.cuff}. Sleeves: ${spec.sleeve}. Pocket: ${spec.pocket}. ` +
    (features ? `Details: ${features}. ` : "") + (colours ? `Exact colours: ${colours}. ` : "") +
    (prints ? `Prints: ${prints}. ` : "") +
    (typeof request === "string" ? `It must match this technical drawing: ${request.slice(0, 400)}.` : "");
  const input = { v: 1, model: PACK_COVER_MODEL, prompt };
  try {
    const out = await cachedJson(input, async () => {
      const j = await geminiFetch(`${PACK_COVER_MODEL}:generateContent`, {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["IMAGE"] },
      }, { timeout: 90_000 });
      const part = (j?.candidates?.[0]?.content?.parts ?? []).find((p: { inlineData?: { data?: string } }) => p.inlineData?.data);
      if (!part) throw new HttpError(502, "The image model answered without an image.");
      return { image: `data:${part.inlineData.mimeType ?? "image/jpeg"};base64,${part.inlineData.data}` };
    }, { kind: "cover", brief: String(spec.brief ?? ""), garment: spec.garment });
    res.json({ ...out.value, model: PACK_COVER_MODEL, cached: out.cached, ms: out.ms });
  } catch (e) { fail(res, e, "cover image"); }
});

router.post("/pack", (_req, res) => {
  res.status(404).json({ error: "Use /api/pack/sketch, /api/pack/text, /api/pack/notes and /api/pack/chart." });
});

export default router;
