// POST /api/say { text, language?, voice? } -> audio/wav (24 kHz, 16-bit mono PCM). Owned by the Voice assistant subchat.
// Gemini TTS through the shared key header (geminiAuthHeaders). The browser plays the response as it streams.
//
// Speed (measured 28 Nov 2026, src/assistant/check.ts):
//   :generateContent        gemini-3.8-flash-lite-tts 1.5-2.4 s, 3.8-flash-tts 2.7 s, 2.5-flash-preview-tts 3.4-3.9 s
//   :streamGenerateContent  first audio ~0.6 s for both 3.8 models, then faster than real time
// So a miss streams (first audio ~0.6 s), and every answer is cached (cache/say/<sha1>.json via cachedJson): a repeat
// starts in a few ms, works offline and under CACHE_ONLY=1. A streamed response has the WAV size fields set to
// 0xFFFFFFFF (unknown length); a cached one has real sizes.
// Models: SAY_MODEL (default gemini-3.8-flash-tts), SAY_VOICE (default Kore). Both switchable by env var.
import { Router, type Response } from "express";
import { GEMINI_BASE, geminiAuthHeaders, geminiConfigured, MISSING_KEY } from "../ai.ts";
import { providerFetch, retryLimit } from "../provider.ts";
import { UsageCall, responseUsage, truncated, InferenceControlError, inferenceErrorTag } from "../usage.ts";
import { cachedJson } from "../f13.ts";
import { registerTalk } from "./talk.ts";
import { GRADIUM_VOICE, gradiumEnabled, gradiumSynthesize } from "../gradium.ts";

const GEMINI_SAY_MODEL = process.env.AI_MODEL_SAY ?? "gemini-3.8-flash-tts";
export const GEMINI_SAY_VOICE = process.env.SAY_VOICE ?? "Kore";
export const SAY_MODEL = gradiumEnabled() ? "gradium-tts" : GEMINI_SAY_MODEL;
export const SAY_VOICE = gradiumEnabled() ? GRADIUM_VOICE : GEMINI_SAY_VOICE;
const RATE = 24_000;
const MAX_CHARS = 600;
const FIRST_AUDIO_MS = 4_000;   // no audio by then: abort and try once more
const TOTAL_MS = 30_000;

export function wavHeader(dataBytes: number | null, rate = RATE): Buffer {
  const h = Buffer.alloc(44);
  const size = dataBytes ?? 0xffffffff - 36;
  h.write("RIFF", 0); h.writeUInt32LE(dataBytes == null ? 0xffffffff : 36 + size, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(dataBytes == null ? 0xffffffff : size, 40);
  return h;
}

/** Strip a WAV header if Gemini sent one (non-streaming 3.8 models answer audio/wav; streaming sends raw L16). */
function pcmOf(b: Buffer): Buffer {
  if (b.length > 44 && b.toString("ascii", 0, 4) === "RIFF") {
    let off = 12;
    while (off + 8 <= b.length) {
      const id = b.toString("ascii", off, off + 4), size = b.readUInt32LE(off + 4);
      if (id === "data") return b.subarray(off + 8);
      off += 8 + size + (size % 2);
    }
  }
  return b;
}

class SayError extends Error { constructor(m: string, public status = 502) { super(m); } }

/**
 * Stream speech for `text` from Gemini. Calls onChunk with raw 24 kHz s16le PCM as it arrives; resolves the whole PCM.
 * Shared by the route and the check script.
 */
export async function synthesize(
  text: string, opts: { model?: string; voice?: string; onChunk?: (pcm: Buffer) => void; onFirst?: (ms: number) => void } = {},
): Promise<Buffer> {
  if (gradiumEnabled()) {
    let sent = false;
    try {
      return await gradiumSynthesize(text, { voice: opts.voice, onFirst: opts.onFirst, onChunk: (pcm) => { sent = true; opts.onChunk?.(pcm); } });
    } catch (e) {
      if (e instanceof InferenceControlError) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      // Demo safety: Gradium failed before any audio went out -> say it with Gemini instead (same PCM format).
      if (!sent && geminiConfigured()) {
        console.warn(`[say] gradium failed, falling back to Gemini: ${inferenceErrorTag(e)}`);
        return synthesizeGemini(text, { ...opts, model: GEMINI_SAY_MODEL, voice: GEMINI_SAY_VOICE });
      }
      throw new SayError(/abort/i.test(msg) ? "Speech took too long." : msg, /abort/i.test(msg) ? 504 : /401|403/.test(msg) ? 503 : 502);
    }
  }
  return synthesizeGemini(text, opts);
}

async function synthesizeGemini(
  text: string, opts: { model?: string; voice?: string; onChunk?: (pcm: Buffer) => void; onFirst?: (ms: number) => void } = {},
): Promise<Buffer> {
  if (!geminiConfigured()) throw new SayError(MISSING_KEY, 503);
  const model = opts.model ?? GEMINI_SAY_MODEL;
  const account = new UsageCall("gemini", model, "speech", "audio");
  const body = JSON.stringify({
    contents: [{ parts: [{ text }] }],
    generationConfig: {
      ...(account.budget.outputTokens ? { maxOutputTokens: account.budget.outputTokens } : {}),
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: opts.voice ?? GEMINI_SAY_VOICE } } },
    },
  });
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retryLimit("gemini", undefined, 1); attempt++) {
    const started = Date.now();
    const ctrl = new AbortController();
    const total = setTimeout(() => ctrl.abort(), TOTAL_MS);
    let first = setTimeout(() => ctrl.abort(), FIRST_AUDIO_MS);
    let sent = 0;                        // chunks already passed to onChunk: a retry after audio started can't restart
    const parts: Buffer[] = [];
    let response: Awaited<ReturnType<typeof fetch>> | undefined;
    let usage: unknown;
    let cut = false;
    try {
      const r = await providerFetch("gemini", `${GEMINI_BASE}/models/${model}:streamGenerateContent?alt=sse`, {
        method: "POST", signal: ctrl.signal, body,
        headers: { "Content-Type": "application/json", ...geminiAuthHeaders() },
      }, { maxRetries: 0, account });
      response = r;
      if (!r.ok || !r.body) {
        const j: any = await r.json().catch(() => ({}));
        responseUsage(r)?.finish(j.usageMetadata, undefined, "http_error", r.status);
        const err = new SayError(`${r.status} ${j?.error?.message ?? r.statusText}`, r.status === 429 ? 503 : 502);
        if (r.status !== 429 && r.status < 500) throw Object.assign(err, { final: true });
        throw err;
      }
      const dec = new TextDecoder();
      let buf = "";
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        buf += dec.decode(chunk, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith("data:")) continue;
          let j: any;
          try { j = JSON.parse(line.slice(5)); } catch { continue; }
          if (j.usageMetadata) usage = j.usageMetadata;
          if (j.candidates?.some((c: any) => c.finishReason === "MAX_TOKENS")) cut = true;
          for (const p of j.candidates?.[0]?.content?.parts ?? []) {
            const data = p.inlineData?.data;
            if (!data) continue;
            const pcm = pcmOf(Buffer.from(data, "base64"));
            if (!parts.length) { clearTimeout(first); opts.onFirst?.(Date.now() - started); }
            parts.push(pcm);
            sent++;
            opts.onChunk?.(pcm);
          }
        }
      }
      responseUsage(r)?.finish(usage, undefined, cut ? "truncated" : "success", r.status);
      responseUsage(r)?.validate();
      if (cut) throw truncated();
      if (!parts.length) throw new SayError("Gemini sent no audio.");
      return Buffer.concat(parts);
    } catch (e) {
      if (response) responseUsage(response)?.finish(usage, undefined, cut ? "truncated" : "incomplete_audio", response.status);
      lastErr = e;
      if (e instanceof InferenceControlError || (e as { final?: boolean }).final || sent > 0) break;
    } finally {
      clearTimeout(total);
      clearTimeout(first);
      first = undefined as unknown as NodeJS.Timeout;
    }
  }
  if (lastErr instanceof SayError || lastErr instanceof InferenceControlError) throw lastErr;
  const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
  throw new SayError(/abort/i.test(msg) ? "Speech took too long." : msg, /abort/i.test(msg) ? 504 : 502);
}

/** Cache key input: the text exactly as spoken, the model and the voice (language is detected from the text). */
export const sayKey = (text: string, model = SAY_MODEL, voice = SAY_VOICE) => JSON.stringify({ text, model, voice });

/**
 * Speak `text`: from cache/say when there, else stream from Gemini and cache it. Shared by /api/say and /api/talk.
 * onFirst fires once before the first onChunk (streamed) and not at all for a cache hit; the whole PCM comes back.
 */
export async function speech(
  text: string, voice: string, sink: { onFirst?: (ms: number) => void; onChunk?: (pcm: Buffer) => void } = {},
): Promise<{ pcm: Buffer; cached: boolean; model: string }> {
  const { value, cached } = await cachedJson<{ pcm: string; model: string }>("say", sayKey(text, SAY_MODEL, voice), async () => {
    if (process.env.CACHE_ONLY === "1") throw new SayError("Not in the speech cache (CACHE_ONLY=1).", 404);
    const pcm = await synthesize(text, { voice, onFirst: sink.onFirst, onChunk: sink.onChunk });
    return { pcm: pcm.toString("base64"), model: SAY_MODEL };
  });
  return { pcm: Buffer.from(value.pcm, "base64"), cached, model: cached ? "cache" : value.model };
}

/** Normalise and check a phrase to speak; null if it can't be spoken. */
export function cleanText(text: unknown): string | null {
  const t = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  return t && t.length <= MAX_CHARS ? t : null;
}
export const voiceOf = (voice: unknown) => (typeof voice === "string" && /^[A-Za-z0-9]{2,32}$/.test(voice) ? voice : SAY_VOICE);
/** Gemini Live speaks with Gemini's own voices (Kore, Puck...), also when /api/say uses Gradium. */
export const geminiVoiceOf = (voice: unknown) => (typeof voice === "string" && /^[A-Za-z]{2,20}$/.test(voice) ? voice : GEMINI_SAY_VOICE);
export { SayError };

const router = Router();
registerTalk(router);   // POST /api/talk: transcribe + command + early speech in one round trip

router.post("/say", async (req, res: Response) => {
  const { text, voice } = (req.body ?? {}) as { text?: unknown; language?: unknown; voice?: unknown };
  const raw = typeof text === "string" ? text.trim() : "";
  if (!raw) { res.status(400).json({ error: "Send { text }." }); return; }
  const t = cleanText(raw);
  if (!t) { res.status(413).json({ error: `Text too long to speak (max ${MAX_CHARS} characters).` }); return; }
  const v = voiceOf(voice);
  const started = Date.now();
  let streaming = false;
  try {
    const out = await speech(t, v, {
      onFirst: (ms) => {
        streaming = true;
        res.status(200).set({ "Content-Type": "audio/wav", "Cache-Control": "no-store", "X-Say-Cached": "0", "X-Say-First-Ms": String(ms) });
        res.flushHeaders();
        res.write(wavHeader(null));
      },
      onChunk: (pcm) => { res.write(pcm); },
    });
    if (out.cached) {
      res.status(200).set({ "Content-Type": "audio/wav", "Cache-Control": "no-store", "X-Say-Cached": "1" });
      res.end(Buffer.concat([wavHeader(out.pcm.length), out.pcm]));
    } else {
      res.end();
    }
    console.log(`[say] ${out.model} ${Date.now() - started} ms`);
  } catch (e) {
    const status = e instanceof SayError ? e.status : 502;
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[say] failed after ${Date.now() - started} ms ${inferenceErrorTag(e)}`);
    if (streaming) { if (e instanceof InferenceControlError) res.destroy(); else res.end(); return; }
    if (e instanceof InferenceControlError) { res.status(e.status).json({ error: e.message, code: e.code }); return; }
    res.status(status).json({
      error: status === 404 ? "That phrase isn't in the speech cache." : status === 503 && /key/i.test(msg) ? msg : "Speech isn't available right now.",
      detail: msg.slice(0, 300),
    });
  }
});

export default router;
