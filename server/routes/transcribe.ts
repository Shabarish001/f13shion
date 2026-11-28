// POST /api/transcribe: multipart field "audio" (16 kHz mono WAV from the browser, or MP3) -> { text, model, ms }.
// Owned by the Brief subchat. Gemini audio input through server/ai.ts; the key stays on the server.
//
// Model (measured 28 Nov 2026, 5-7 s clips in en/de/es, 3 runs each, see src/brief/check.ts):
//   gemini-3.5-flash-lite  0.66-1.0 s, exact in all three languages, says <none> for noise and silence  <- chosen
//   gemini-3.1-flash-lite  0.8-1.4 s, writes "3/4" for "three-quarter", invented a sentence from digital silence
//   gemini-3.8-flash       1.9-6.3 s, same quality: too slow for the 1.5 s target
// Gemini's OpenAI endpoint accepts only wav and mp3 audio, so the browser records PCM and sends WAV.
import { Router } from "express";
import multer from "multer";
import { ai, MODELS } from "../ai.ts";

const MODEL = process.env.AI_MODEL_TRANSCRIBE ?? MODELS.audio; // gemini-3.5-flash-lite
const FALLBACK = process.env.AI_MODEL_TRANSCRIBE_FALLBACK ?? "gemini-3.1-flash-lite";
const TIMEOUT_MS = 10_000;
const NO_SPEECH = "<none>";

const INSTRUCTIONS =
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

async function transcribeWith(model: string, data: string, format: "wav" | "mp3"): Promise<string> {
  const r = await ai().chat.completions.create(
    {
      model,
      messages: [
        { role: "system", content: INSTRUCTIONS },
        { role: "user", content: [{ type: "input_audio", input_audio: { data, format } }] },
      ],
    },
    { timeout: TIMEOUT_MS, maxRetries: 0 },
  );
  const text = (r.choices[0]?.message?.content ?? "").trim().replace(/^"(.*)"$/s, "$1");
  return text === NO_SPEECH || text.includes(NO_SPEECH) ? "" : fixHomophones(text);
}

const router = Router();

router.post("/transcribe", upload.single("audio"), async (req, res) => {
  const file = req.file;
  if (!file || file.size < 1000) {
    res.status(400).json({ error: "No audio received. Hold the mic button while you speak." });
    return;
  }
  const format = formatOf(file.mimetype, file.originalname);
  if (!format) {
    res.status(415).json({ error: `Audio format ${file.mimetype} isn't supported. Send WAV or MP3.` });
    return;
  }
  const data = file.buffer.toString("base64");
  const started = Date.now();
  let lastError: unknown;
  for (const model of MODEL === FALLBACK ? [MODEL] : [MODEL, FALLBACK]) {
    try {
      const text = await transcribeWith(model, data, format);
      const ms = Date.now() - started;
      console.log(`[transcribe] ${model} ${file.size} B in ${ms} ms: ${JSON.stringify(text)}`);
      res.json({ text, model, ms });
      return;
    } catch (e) {
      lastError = e;
      console.warn(`[transcribe] ${model} failed after ${Date.now() - started} ms:`, e instanceof Error ? e.message : e);
    }
  }
  const msg = lastError instanceof Error ? lastError.message : String(lastError);
  const timedOut = /timed? ?out/i.test(msg);
  res.status(timedOut ? 504 : 502).json({
    error: timedOut
      ? "Transcription took too long. Try again, or type your design."
      : "Transcription failed. Try again, or type your design.",
    detail: msg.slice(0, 300),
  });
});

export default router;
