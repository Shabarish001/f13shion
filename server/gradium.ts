// Gradium voice provider (Big Berlin Hack, Gradium side challenge). Server-only: the key never reaches the browser.
//   STT  POST https://api.gradium.ai/api/speech/asr       raw WAV body, ?json_config={language,keywords} -> NDJSON
//   TTS  POST https://api.gradium.ai/api/post/speech/tts  JSON body -> raw pcm_24000 (s16le mono), streamed
// Turned on by GRADIUM_API_KEY in .env (VOICE_PROVIDER=gemini forces the old Gemini path back).
// Voice: GRADIUM_VOICE (any voice_id from Gradium Studio's Voice catalog).

import { providerFetch } from "./provider.ts";
import { UsageCall, responseUsage } from "./usage.ts";
const BASE = process.env.GRADIUM_BASE ?? "https://api.gradium.ai/api";
export const GRADIUM_VOICE = process.env.GRADIUM_VOICE ?? "YTpq7expH9539ERJ";
const STT_TIMEOUT_MS = 5_000;   // then the caller falls back to Gemini
const TTS_FIRST_AUDIO_MS = 5_000;
const TTS_TOTAL_MS = 30_000;

export const gradiumEnabled = () =>
  !!process.env.GRADIUM_API_KEY && (process.env.VOICE_PROVIDER ?? "gradium").toLowerCase() === "gradium";

const key = () => {
  const k = process.env.GRADIUM_API_KEY;
  if (!k) throw new Error("No Gradium key (GRADIUM_API_KEY in .env).");
  return k;
};

// The app's command vocabulary, boosted in the recogniser. Single tokens only (Gradium rule), case/accent variants kept.
const KEYWORDS = [
  "undo", "render", "sleeves", "collar", "cuffs", "pocket", "placket", "yoke", "bee", "heart", "star", "flower", "logo",
  "monogram", "navy", "burgundy", "olive", "beige", "camel", "cream", "emerald", "oxford", "poplin", "chambray",
  "mandarin", "drawstring", "XS", "XL", "XXL",
  "rückgängig", "Größe", "Fabrikpaket", "rendern", "Ärmel", "Kragen", "Manschette", "Tasche", "Biene", "Marineblau",
  "Bordeaux", "Olivgrün", "Smaragdgrün", "Hellblau",
  "deshacer", "talla", "renderizar", "mangas", "cuello", "puños", "bolsillo", "abeja", "burdeos", "celeste",
];

/** Transcribe a WAV clip. Resolves "" when nothing was said. */
export async function gradiumTranscribe(wav: Buffer, language = process.env.GRADIUM_LANGUAGE ?? "any"): Promise<string> {
  const config = { language, keywords: { words: KEYWORDS, boost: 3 } };
  const url = `${BASE}/speech/asr?json_config=${encodeURIComponent(JSON.stringify(config))}`;
  const account = new UsageCall("gradium", "gradium-asr", "transcribe", "audio");
  const r = await providerFetch("gradium", url, {
    method: "POST",
    headers: { "x-api-key": key(), "Content-Type": "audio/wav" },
    body: new Uint8Array(wav),
    signal: AbortSignal.timeout(STT_TIMEOUT_MS),
  }, { maxRetries: 0, account });
  const body = await r.text();
  const attempt = responseUsage(r);
  let usage: any;
  if (!r.ok) {
    try { const j = JSON.parse(body); usage = j?.usageMetadata ?? j?.usage; } catch { /* error body may not be JSON */ }
    attempt?.finish(usage, undefined, "http_error", r.status);
    throw new Error(`Gradium STT ${r.status}: ${body.slice(0, 200)}`);
  }
  const parts: string[] = [];
  let outcome = "invalid_response";
  try {
    let messages = 0;
    for (const line of body.split("\n")) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      const reported = msg?.usageMetadata ?? msg?.usage;
      if (reported && typeof reported === "object") usage = { ...usage, ...reported };
      if (!msg || typeof msg !== "object" || Array.isArray(msg) || typeof msg.type !== "string") throw new Error("Gradium STT returned an invalid NDJSON message.");
      messages++;
      if (msg.type === "error") { outcome = "provider_error"; throw new Error("Gradium STT returned a provider error."); }
      if (msg.type === "text") {
        if (typeof msg.text !== "string") throw new Error("Gradium STT returned invalid transcript text.");
        parts.push(msg.text.trim());
      }
    }
    if (!messages) throw new Error("Gradium STT returned no NDJSON messages.");
  } catch (error) {
    attempt?.finish(usage, undefined, outcome, r.status);
    throw error;
  }
  attempt?.finish(usage, undefined, "success", r.status);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Speak `text`. Streams raw 24 kHz s16le mono PCM to onChunk as it arrives (same format the app's player expects)
 * and resolves the whole PCM.
 */
export async function gradiumSynthesize(
  text: string,
  opts: { voice?: string; onChunk?: (pcm: Buffer) => void; onFirst?: (ms: number) => void } = {},
): Promise<Buffer> {
  const account = new UsageCall("gradium", "gradium-tts", "speech", "audio");
  const started = Date.now();
  const ctrl = new AbortController();
  const total = setTimeout(() => ctrl.abort(), TTS_TOTAL_MS);
  const first = setTimeout(() => ctrl.abort(), TTS_FIRST_AUDIO_MS);
  const parts: Buffer[] = [];
  let response: Response | undefined;
  let carry: Buffer | null = null; // keep 16-bit samples whole across network chunks
  try {
    const r = await providerFetch("gradium", `${BASE}/post/speech/tts`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "x-api-key": key(), "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        voice_id: opts.voice ?? GRADIUM_VOICE,
        output_format: "pcm_24000",
        only_audio: true,
      }),
    }, { maxRetries: 0, account });
    response = r;
    if (!r.ok || !r.body) throw new Error(`Gradium TTS ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`);
    for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
      let buf = Buffer.from(chunk);
      if (carry) { buf = Buffer.concat([carry, buf]); carry = null; }
      if (buf.length % 2) { carry = buf.subarray(buf.length - 1); buf = buf.subarray(0, buf.length - 1); }
      if (!buf.length) continue;
      if (!parts.length) { clearTimeout(first); opts.onFirst?.(Date.now() - started); }
      parts.push(buf);
      opts.onChunk?.(buf);
    }
    if (!parts.length || carry) throw new Error("Gradium sent incomplete audio.");
    responseUsage(r)?.finish(undefined);
    return Buffer.concat(parts);
  } catch (error) {
    if (response) {
      const attempt = responseUsage(response);
      const previous = attempt?.event.outcome;
      attempt?.finish(undefined, undefined, ctrl.signal.aborted ? "cancelled" : !response.ok ? "http_error"
        : previous === "body_error" || previous === "cancelled" ? previous : "incomplete_audio", response.status);
    }
    throw error;
  } finally {
    clearTimeout(total);
    clearTimeout(first);
  }
}
