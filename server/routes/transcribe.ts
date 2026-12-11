// POST /api/transcribe: multipart field "audio" (16 kHz mono WAV from the browser, or MP3) -> { text, model, ms }.
// Owned by the Brief subchat. Gemini audio input through server/ai.ts; the key stays on the server.
// Gemini accepts only wav and mp3 audio, so the browser records PCM and sends WAV.
//
// Two prompts run in parallel on every clip (measured 28 Nov 2026, src/brief/check.ts):
//   A "dictation" (gemini-3.5-flash-lite, plain prompt): 0.65-1.0 s, exact on full sentences in en/de/es, and
//     reliably says <none> for silence and noise. But it guesses short commands from too little sound:
//     "Rückgängig" -> "Ich gehe nicht", "Deshacer" -> "desahogo", "Burdeos" -> "Bourdeos".
//   B "command" (gemini-3.1-flash-lite, JSON, the app's words per language): gets those right ("rückgängig",
//     "deshacer", "Marineblau", "talla M", "rendern"), ~0.9-1.4 s, but invents words from silence.
//   A long prompt with the word list on its own made A invent words from silence too, so the lists stay in B.
// Rule: A hears nothing -> nothing. A clip with over 1.2 s of voiced audio and more than three words from A
// -> A (B is not awaited). Otherwise (a short command) B.
// Each prompt is raced twice (first answer wins) to cut Gemini's latency tail; cost is not a factor.
import { Router } from "express";
import multer from "multer";
import { ai, MODELS } from "../ai.ts";
import { InferenceControlError, inferenceErrorTag } from "../usage.ts";
import { gradiumEnabled, gradiumTranscribe } from "../gradium.ts";

const MODEL = process.env.AI_MODEL_TRANSCRIBE ?? MODELS.audio; // gemini-3.5-flash-lite
const COMMAND_MODEL = process.env.AI_MODEL_TRANSCRIBE_COMMAND ?? "gemini-3.1-flash-lite";
const FALLBACK = process.env.AI_MODEL_TRANSCRIBE_FALLBACK ?? "gemini-3.1-flash-lite";
const TIMEOUT_MS = 10_000;
/** Identical requests raced per prompt. TRANSCRIBE_PARALLEL=1 turns it off. */
const PARALLEL = Math.max(1, Number(process.env.TRANSCRIBE_PARALLEL ?? 2));
/** After A answers with a short text, how long to still wait for B. */
const COMMAND_GRACE_MS = 700;
const SHORT_WORDS = 3;
const NO_SPEECH = "<none>";

const DICTATION =
  "Transcribe the speech in this audio exactly as spoken, in the language spoken (never translate). " +
  "Add punctuation and capitalisation only. Output only the transcript. " +
  `If the audio has no intelligible speech (silence, noise, music, breathing), output exactly ${NO_SPEECH} and nothing else. ` +
  "Never invent or complete words that were not clearly spoken. " +
  "The speaker is designing clothes. When a sound could be a word or a single spelled letter (bee/B, sea/C, " +
  "pea/P, tea/T, eye/I, why/Y, you/U), write the word, unless the speaker says \"letter\", \"initial\" or " +
  "\"monogram\", or is clearly spelling. " +
  "Spelling hints for fashion terms, use only if actually heard: oxford, poplin, chambray, button-down, " +
  "mandarin collar, peak lapels, double-breasted, French cuffs, placket, yoke, kangaroo pocket, drawstring, " +
  "wrap dress, A-line, midi, wide-leg, Kängurutasche, Kordelzug; motifs and trims: bee, heart, star, flower, " +
  "logo, monogram, initials, embroidery, appliqué, patch, print.";

/** The app's command words per language (edit loop: undo, size, factory pack, render, colours, parts). */
const APP_WORDS = {
  English:
    "undo, size XS/S/M/L/XL/XXL, factory pack, render, make it, sleeves, collar, cuffs, pocket, bee, heart, star, " +
    "flower, logo; navy, black, white, grey, red, burgundy, olive, beige, camel, cream, emerald, sky blue, pink, yellow",
  German:
    "rückgängig, Größe, Fabrikpaket, rendern, mach es, Ärmel, Kragen, Manschette, Tasche, Biene, Herz, Stern; " +
    "Marineblau, Schwarz, Weiß, Grau, Rot, Bordeaux, Olivgrün, Beige, Creme, Smaragdgrün, Hellblau, Rosa, Gelb",
  Spanish:
    "deshacer, talla, paquete de fábrica, renderizar, hazlo, mangas, cuello, puños, bolsillo, abeja, corazón, " +
    "estrella; azul marino, negro, blanco, gris, rojo, burdeos, verde oliva, beige, crema, esmeralda, celeste, rosa, amarillo",
};
const COMMAND =
  "This is a short voice command to a clothing design app, in English, German or Spanish. Listen carefully.\n" +
  "1. If there is no clear human speech, set speech=false.\n" +
  "2. Otherwise decide the spoken language from the sounds, then write exactly what was said in that language " +
  "(never translate). If a word sounds like one of the app's words for that language below, spell it as listed.\n" +
  "App words:\n" + Object.entries(APP_WORDS).map(([lang, words]) => `${lang}: ${words}.`).join("\n");
const COMMAND_SCHEMA = {
  type: "json_schema" as const,
  json_schema: {
    name: "heard",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["speech", "language", "transcript"],
      properties: {
        speech: { type: "boolean" },
        language: { type: "string", enum: ["en", "de", "es", "other"] },
        transcript: { type: "string" },
      },
    },
  },
};

// Safety net for the one homophone that matters most in garment edits: "a bee on the pocket" heard as
// "a B on the pocket". A lone B after an article or size word becomes "bee", unless the speaker is talking
// about letters ("letter B", initials, monogram). Measured: the prompt alone fixes ~5 of 6 takes.
const LETTER_TALK = /\b(letter|letters|initials?|monogram|spell|spelled|buchstaben?|letra|inicial(es)?)\b/i;
const LONE_B = /\b(an?|the|one|two|three|small|little|tiny|big|large|embroidered|gold(en)?|yellow)\s+(B)(s|'s)?\b(?![-\w]|\.\w)/gi;
export function fixHomophones(text: string): string {
  if (LETTER_TALK.test(text)) return text;
  return text.replace(LONE_B, (_m, lead: string, _en, _b, plural?: string) => `${lead} ${plural ? "bees" : "bee"}`);
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

function formatOf(mime: string, name: string): "wav" | "mp3" | null {
  if (/wav/.test(mime) || /\.wav$/i.test(name)) return "wav";
  if (/mpeg|mp3/.test(mime) || /\.mp3$/i.test(name)) return "mp3";
  return null;
}

type Audio = { data: string; format: "wav" | "mp3" };
// ai() uses a given signal instead of its timeout, so combine the two.
const withTimeout = (signal: AbortSignal) => AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), signal]);
const clean = (s: string) => s.trim().replace(/^"(.*)"$/s, "$1").trim();

/** Prompt A. Resolves "" when there is no speech. */
async function dictate(model: string, audio: Audio, signal: AbortSignal): Promise<string> {
  const r = await ai().chat.completions.create(
    {
      model,
      messages: [
        { role: "system", content: DICTATION },
        { role: "user", content: [{ type: "input_audio", input_audio: audio }] },
      ],
    },
    { maxRetries: 0, signal: withTimeout(signal) },
  );
  const text = clean(r.choices[0]?.message?.content ?? "");
  return text.includes(NO_SPEECH) ? "" : fixHomophones(text);
}

/** Prompt B. Resolves "" when it hears no speech. */
async function command(audio: Audio, signal: AbortSignal): Promise<string> {
  const r = await ai().chat.completions.create(
    {
      model: COMMAND_MODEL,
      response_format: COMMAND_SCHEMA,
      messages: [
        { role: "system", content: COMMAND },
        { role: "user", content: [{ type: "input_audio", input_audio: audio }] },
      ],
    },
    { maxRetries: 0, signal: withTimeout(signal) },
  );
  const j = JSON.parse(r.choices[0]?.message?.content ?? "{}") as { speech?: boolean; transcript?: string };
  return j.speech ? fixHomophones(clean(j.transcript ?? "")) : "";
}

/** Run `n` copies of a call; resolve with the first success and abort the others; reject only if all fail. */
function race<T>(n: number, run: (signal: AbortSignal) => Promise<T>, outer?: AbortSignal): Promise<T> {
  const ctrls = Array.from({ length: n }, () => new AbortController());
  outer?.addEventListener("abort", () => ctrls.forEach((c) => c.abort()));
  return Promise.any(ctrls.map((c) => run(c.signal)))
    .catch((e: AggregateError) => { throw e.errors?.[0] ?? e; })
    .finally(() => ctrls.forEach((c) => c.abort()));
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const SHORT_SPEECH_MS = 1200; // single command words measure 450-1100 ms, the shortest sentences 1400+

/** Milliseconds of voiced audio in a 16-bit PCM WAV (30 ms windows louder than 15% of the loudest), or null. */
export function voicedMs(wav: Buffer): number | null {
  if (wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") return null;
  let off = 12, rate = 0, channels = 1, bits = 16;
  while (off + 8 <= wav.length) {
    const id = wav.toString("ascii", off, off + 4), size = wav.readUInt32LE(off + 4);
    if (id === "fmt ") { channels = wav.readUInt16LE(off + 10); rate = wav.readUInt32LE(off + 12); bits = wav.readUInt16LE(off + 22); }
    if (id === "data") {
      if (!rate || bits !== 16) return null;
      const end = Math.min(wav.length, off + 8 + size), step = 2 * channels, win = Math.round(rate * 0.03);
      const rms: number[] = [];
      for (let i = off + 8; i + win * step <= end; i += win * step) {
        let sum = 0;
        for (let j = 0; j < win; j++) { const v = wav.readInt16LE(i + j * step) / 32768; sum += v * v; }
        rms.push(Math.sqrt(sum / win));
      }
      const peak = Math.max(0, ...rms);
      return peak < 0.003 ? 0 : rms.filter((r) => r > peak * 0.15).length * 30;
    }
    off += 8 + size + (size % 2);
  }
  return null;
}

async function transcribeClip(audio: Audio, speechMs: number | null): Promise<{ text: string; via: string }> {
  const stopCommand = new AbortController();
  const commandAnswer = race(PARALLEL, (s) => command(audio, s), stopCommand.signal)
    .catch((e) => { console.warn("[transcribe] command prompt failed:", inferenceErrorTag(e)); return null; });
  let dictated: string;
  try {
    dictated = await race(PARALLEL, (s) => dictate(MODEL, audio, s));
  } catch (e) {
    console.warn(`[transcribe] ${MODEL} failed:`, inferenceErrorTag(e));
    dictated = await race(PARALLEL, (s) => dictate(FALLBACK, audio, s)); // throws if this fails too
  }
  const short = words(dictated) <= SHORT_WORDS || (speechMs !== null && speechMs < SHORT_SPEECH_MS);
  if (!dictated || !short) {
    stopCommand.abort();
    return { text: dictated, via: MODEL };
  }
  // Short: the command prompt knows the app's words. Give it a little longer if it hasn't answered yet.
  const grace = new Promise<null>((r) => setTimeout(() => r(null), COMMAND_GRACE_MS));
  const heard = await Promise.race([commandAnswer, grace]);
  stopCommand.abort();
  return heard ? { text: heard, via: COMMAND_MODEL } : { text: dictated, via: MODEL };
}

const router = Router();

// The mic button calls this on press, so the connections to Gemini are open by the time the user lets go.
let lastWarm = 0;
router.post("/transcribe/warm", (_req, res) => {
  res.status(204).end();
  if (Date.now() - lastWarm < 20_000) return;
  lastWarm = Date.now();
  for (const model of new Set([MODEL, COMMAND_MODEL])) {
    ai().chat.completions
      .create({ model, messages: [{ role: "user", content: "Reply with: ok" }], max_tokens: 2 }, { timeout: 5_000, maxRetries: 0 })
      .catch(() => {});
  }
});

export class TranscribeError extends Error {
  constructor(message: string, public status: number, public detail?: string) {
    super(message);
    this.name = "TranscribeError";
  }
}

export async function transcribeBuffer(buf: Buffer, filename: string, mimeType: string): Promise<{ text: string; model: string; ms: number }> {
  if (buf.length < 1000) {
    throw new TranscribeError("No audio received. Hold the mic button while you speak.", 400);
  }
  const format = formatOf(mimeType, filename);
  if (!format) {
    throw new TranscribeError(`Audio format ${mimeType} isn't supported. Send WAV or MP3.`, 415);
  }
  const started = Date.now();
  if (gradiumEnabled() && format === "wav") {
    // Gradium STT (hackathon voice provider). Silence check first so noise never becomes a command.
    try {
      const speechMs = voicedMs(buf);
      const text = speechMs === 0 ? "" : fixHomophones(await gradiumTranscribe(buf));
      const ms = Date.now() - started;
      console.log(`[transcribe] gradium ${buf.length} B (${speechMs ?? "?"} ms voiced) in ${ms} ms`);
      return { text, model: "gradium-stt", ms };
    } catch (e) {
      if (e instanceof InferenceControlError) throw e;
      // Demo safety: Gradium down or slow -> the Gemini transcription below, as before Gradium.
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[transcribe] gradium failed after ${Date.now() - started} ms, falling back to Gemini:`, inferenceErrorTag(e));
    }
  }
  try {
    const speechMs = format === "wav" ? voicedMs(buf) : null;
    const { text, via } = await transcribeClip({ data: buf.toString("base64"), format }, speechMs);
    const ms = Date.now() - started;
    console.log(`[transcribe] ${via} ${buf.length} B (${speechMs ?? "?"} ms voiced) in ${ms} ms`);
    return { text, model: via, ms };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[transcribe] failed after ${Date.now() - started} ms:`, inferenceErrorTag(e));
    const timedOut = /timed? ?out|abort/i.test(msg);
    const noKey = /No Gemini key|API key not valid|PERMISSION_DENIED|UNAUTHENTICATED|401|403/i.test(msg);
    throw new TranscribeError(
      timedOut
        ? "Transcription took too long. Try again, or type your design."
        : noKey
          ? "Voice needs a Gemini key on the server (GEMINI_API_KEY in .env). You can still type your design."
          : "Transcription failed. Try again, or type your design.",
      timedOut ? 504 : noKey ? 503 : 502,
      msg.slice(0, 300),
    );
  }
}

router.post("/transcribe", upload.single("audio"), async (req, res) => {
  const file = req.file;
  if (!file || file.size < 1000) {
    res.status(400).json({ error: "No audio received. Hold the mic button while you speak." });
    return;
  }
  try {
    res.json(await transcribeBuffer(file.buffer, file.originalname, file.mimetype));
  } catch (e) {
    if (e instanceof InferenceControlError) { res.status(e.status).json({ error: e.message, code: e.code }); return; }
    if (e instanceof TranscribeError) {
      res.status(e.status).json(e.detail ? { error: e.message, detail: e.detail } : { error: e.message });
      return;
    }
    res.status(502).json({ error: "Transcription failed. Try again, or type your design." });
  }
});

export default router;
