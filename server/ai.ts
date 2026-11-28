// The one AI client for the whole server (owned by A, orchestrator). Google Gemini through its
// OpenAI-compatible endpoint, so routes use the `openai` SDK unchanged: ai().chat.completions.create(...).
//
// Verified on 28 Nov 2026 through this endpoint:
//   works: chat, strict json_schema structured outputs, tool/function calling, image input (vision),
//          audio input (content part { type: "input_audio", input_audio: { data: base64, format: "wav"|"mp3"|... } })
//   NOT available here: image generation, text-to-speech, Live API. Those need Google's native API
//          (x-goog-api-key header), which is not configured yet. Ask the orchestrator before using them.
// Keys: in a Claude cloud session the network proxy injects the Gemini key (send any placeholder);
// on a laptop put the real key in GEMINI_API_KEY.
// Auth header: Google's API key header `x-goog-api-key`, and NO Authorization header (Google's native API reads a
// Bearer value as an OAuth token and rejects it). GEMINI_AUTH=bearer switches back to `Authorization: Bearer`. Model names: override with the env vars below.
// Rule (Person A): the best model for each task regardless of cost, as long as it is fast enough for that
// moment. Live-loop calls take the best model that meets their time target; one-off or already-slow steps
// (import, factory pack, checks) take the strongest model. Add a MODELS entry per task if it needs its own.
import OpenAI from "openai";

export const GEMINI_OPENAI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai/";

export const MODELS = {
  /** Fast structured output and tool calls (~0.8-1.1 s). Spec, command router. */
  fast: process.env.AI_MODEL_FAST ?? "gemini-3.1-flash-lite",
  /** Stronger reasoning when quality beats speed (~1.6 s). */
  smart: process.env.AI_MODEL_SMART ?? "gemini-3.8-flash",
  /** Audio in -> text (0.65-1.0 s for 5 s of speech, exact in en/de/es; measured by the Brief subchat). */
  audio: process.env.AI_MODEL_AUDIO ?? "gemini-3.5-flash-lite",
  /** Image in (sketch import, photo of a garment). */
  vision: process.env.AI_MODEL_VISION ?? "gemini-3.8-flash",
  /** Strongest model ("Neon"), 3.5-6 s: one-off or already-slow steps only (import, factory pack, checks). */
  best: process.env.AI_MODEL_BEST ?? "gemini-4-neon",
} as const;

let client: OpenAI | null = null;

const geminiKey = () => process.env.GEMINI_API_KEY || "proxy-injected";

/** Auth headers for any call to generativelanguage.googleapis.com (also for native REST calls). */
export function geminiAuthHeaders(): Record<string, string> {
  return process.env.GEMINI_AUTH === "bearer"
    ? { Authorization: `Bearer ${geminiKey()}` }
    : { "x-goog-api-key": geminiKey() };
}

export function ai(): OpenAI {
  const bearer = process.env.GEMINI_AUTH === "bearer";
  return (client ??= new OpenAI({
    apiKey: geminiKey(),
    baseURL: process.env.AI_BASE_URL ?? GEMINI_OPENAI_BASE,
    // null removes the SDK's own Authorization header, so only x-goog-api-key goes out.
    defaultHeaders: bearer ? {} : { "x-goog-api-key": geminiKey(), Authorization: null },
    timeout: 30_000,
    maxRetries: 1,
  }));
}

/** Gemini 3.x accepts reasoning_effort "none" for the fastest answers. */
export const FAST = { reasoning_effort: "none" } as const;
