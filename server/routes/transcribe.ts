// POST /api/transcribe: multipart field "audio" (webm/opus from MediaRecorder) -> { text }.
// Owned by the Brief subchat. The OpenAI key stays on the server.
import { Router } from "express";
import multer from "multer";
import OpenAI, { toFile } from "openai";

// gpt-transcribe was fastest in our timing (~0.5-1 s for 5 s of speech); mini is the fallback.
const MODELS = (process.env.TRANSCRIBE_MODELS ?? "gpt-transcribe,gpt-4o-mini-transcribe").split(",");
const PROMPT =
  "A shirt design brief. Vocabulary: oxford, poplin, linen, chambray, twill, button-down collar, " +
  "spread collar, mandarin collar, cutaway collar, French cuffs, barrel cuffs, placket, yoke, chest pocket, pleat.";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
let client: OpenAI | null = null;
const openai = () => (client ??= new OpenAI());

function extFor(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac")) return "mp4";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  return "webm";
}

const router = Router();

router.post("/transcribe", upload.single("audio"), async (req, res) => {
  const file = req.file;
  if (!file || file.size === 0) {
    res.status(400).json({ error: "No audio received. Hold the mic button while you speak." });
    return;
  }
  if (!process.env.OPENAI_API_KEY) {
    res.status(500).json({ error: "Transcription is not configured (OPENAI_API_KEY missing on the server)." });
    return;
  }
  const mime = (file.mimetype || "audio/webm").split(";")[0];
  const started = Date.now();
  let lastError: unknown;
  for (const model of MODELS) {
    try {
      const result = await openai().audio.transcriptions.create({
        model,
        file: await toFile(file.buffer, `speech.${extFor(mime)}`, { type: mime }),
        prompt: PROMPT,
      });
      const text = result.text.trim();
      console.log(`[transcribe] ${model} ${file.size}B in ${Date.now() - started} ms: ${JSON.stringify(text)}`);
      res.json({ text, model, ms: Date.now() - started });
      return;
    } catch (e) {
      lastError = e;
      console.warn(`[transcribe] ${model} failed:`, e instanceof Error ? e.message : e);
    }
  }
  const status = lastError instanceof OpenAI.APIError && lastError.status ? lastError.status : 502;
  res.status(status >= 500 ? 502 : status).json({
    error: `Transcription failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
  });
});

export default router;
