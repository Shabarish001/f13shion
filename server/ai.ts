// The one AI client for the whole server (owned by A, orchestrator): Google Gemini.
//
// Routes call it exactly like the OpenAI SDK, `ai().chat.completions.create(params, { timeout })`, and get an
// OpenAI-shaped ChatCompletion back. Underneath it calls Google's NATIVE API (`:generateContent`) with the
// `x-goog-api-key` header, because that is the one auth the cloud proxy injects (Google's OpenAI-compatible
// endpoint insists on `Authorization: Bearer`, and the native API rejects a Bearer API key). Translated:
//   messages: system -> systemInstruction; user/assistant text, image_url (data: URLs), input_audio (wav/mp3)
//   response_format json_schema -> responseMimeType + responseJsonSchema; json_object -> responseMimeType
//   tools / tool_choice -> functionDeclarations (parametersJsonSchema) + functionCallingConfig; tool_calls back
//   temperature, top_p, max_tokens; reasoning_effort -> thinkingConfig (see thinkingFor)
// Native-only features (speech out, image out, Live) use geminiFetch() / geminiAuthHeaders() directly.
// Escape hatch: AI_TRANSPORT=openai-compat uses Google's OpenAI-compatible endpoint with Authorization: Bearer
// (needs a Bearer network secret or GEMINI_API_KEY on a laptop).
//
// Keys: in a Claude cloud session the network proxy injects the key (send any placeholder);
// on a laptop put the real key in GEMINI_API_KEY. Never log it.
// Rule (Person A): the best model for each task regardless of cost, as long as it is fast enough for that
// moment. Live-loop calls take the best model that meets their time target; one-off or already-slow steps
// (import, factory pack, checks) take the strongest model. Add a MODELS entry per task if it needs its own.
import OpenAI from "openai";
import { providerFetch, retryLimit } from "./provider.ts";
import { UsageCall, responseUsage, truncated, type Task, type Modality } from "./usage.ts";
import type {
  ChatCompletion, ChatCompletionCreateParamsNonStreaming, ChatCompletionMessageParam,
} from "openai/resources/chat/completions";

export const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
export const GEMINI_OPENAI_BASE = `${GEMINI_BASE}/openai/`;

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

/** Fastest answers: no thinking (the client maps this to each model's lowest accepted thinking setting). */
export const FAST = { reasoning_effort: "none" } as const;

const geminiKey = () => process.env.GEMINI_API_KEY || "proxy-injected";

/** Auth header for any direct call to generativelanguage.googleapis.com. */
export function geminiAuthHeaders(): Record<string, string> {
  return process.env.GEMINI_AUTH === "bearer"
    ? { Authorization: `Bearer ${geminiKey()}` }
    : { "x-goog-api-key": geminiKey() };
}

export class GeminiError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
    this.name = "GeminiError";
  }
}

/** POST to a native Gemini method, e.g. geminiFetch("gemini-2.5-flash-preview-tts:generateContent", body). */
/** True when a Gemini call can authenticate: a real key in .env, or a cloud proxy that injects it. */
export const geminiConfigured = () =>
  Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "proxy-injected") ||
  Boolean(process.env.HTTPS_PROXY || process.env.https_proxy);

export const MISSING_KEY =
  "No Gemini key: put your key in .env as GEMINI_API_KEY=... and restart `npm run dev`.";

export async function geminiFetch<T = any>(
  path: string, body: any, opts: { timeout?: number; maxRetries?: number; signal?: AbortSignal; task?: Task; account?: UsageCall } = {},
): Promise<T> {
  if (!geminiConfigured()) throw new GeminiError(MISSING_KEY, 401, "NO_KEY");
  const image = body?.generationConfig?.responseModalities?.includes("IMAGE");
  const account = opts.account ?? new UsageCall("gemini", path.split(":")[0], opts.task ?? (image ? "cover" : "general"), image ? "image" : "text", body);
  body = budgetBody(body, account);
  const signal = opts.signal
    ? AbortSignal.any([opts.signal, AbortSignal.timeout(opts.timeout ?? 30_000)])
    : AbortSignal.timeout(opts.timeout ?? 30_000);
  const r = await providerFetch("gemini", `${GEMINI_BASE}/models/${path}`, {
    method: "POST", signal,
    headers: { "Content-Type": "application/json", ...geminiAuthHeaders() },
    body: JSON.stringify(body),
  }, { maxRetries: opts.maxRetries, account });
  let j: any;
  try { j = await r.json(); } catch (error) { responseUsage(r)?.finish(undefined, undefined, "invalid_response", r.status); throw error; }
  const cut = j.candidates?.some((c: any) => c.finishReason === "MAX_TOKENS");
  responseUsage(r)?.finish(j.usageMetadata, j.candidates?.[0]?.content, cut ? "truncated" : r.ok ? "success" : "http_error", r.status);
  responseUsage(r)?.validate();
  if (cut) throw truncated();
  if (r.ok) return j as T;
  throw new GeminiError(`${r.status} ${j?.error?.status ?? ""}: ${j?.error?.message ?? r.statusText}`, r.status, j?.error?.status);
}

function budgetBody(body: any, account: UsageCall) {
  const cap = account.budget.outputTokens;
  if (!cap) return body;
  const current = body.generationConfig?.maxOutputTokens;
  const maxOutputTokens = typeof current === "number" && current > 0 ? Math.min(current, cap) : cap;
  account.budget.outputTokens = maxOutputTokens;
  return { ...body, generationConfig: { ...body.generationConfig, maxOutputTokens } };
}
function taskFor(p: ChatCompletionCreateParamsNonStreaming): Task {
  if (p.tools?.length) return "command";
  const name = (p.response_format as any)?.json_schema?.name;
  const tasks: Record<string, Task> = { garment_spec: "spec", revision: "revision", drawing_request: "describe", back_request: "back", front_request: "front", garment: "import", pack_text: "pack_text", pack_notes: "pack_notes" };
  return tasks[name] ?? (modalityFor(p) === "audio" ? "transcribe" : "general");
}
function modalityFor(p: ChatCompletionCreateParamsNonStreaming): Modality {
  const types = (p.messages as any[]).flatMap(m => Array.isArray(m.content) ? m.content.map((c: any) => c.type) : []);
  return types.includes("input_audio") ? "audio" : types.includes("image_url") ? "image" : "text";
}

// ---- reasoning_effort -> thinkingConfig ----
// Models differ: gemini-3.5-flash-lite rejects thinkingBudget 0; 3.8-flash and 4-neon reject level "minimal".
// Try the closest setting first, fall back on a 400, and remember what each model accepted.
type Effort = "none" | "minimal" | "low" | "medium" | "high";
const LADDER: Record<Effort, object[]> = {
  none: [{ thinkingBudget: 0 }, { thinkingLevel: "minimal" }, { thinkingLevel: "low" }],
  minimal: [{ thinkingLevel: "minimal" }, { thinkingBudget: 0 }, { thinkingLevel: "low" }],
  low: [{ thinkingLevel: "low" }],
  medium: [{ thinkingLevel: "medium" }, { thinkingLevel: "high" }],
  high: [{ thinkingLevel: "high" }],
};
const accepted = new Map<string, object>();   // `${model}|${effort}` -> thinkingConfig that worked

// ---- OpenAI messages -> Gemini contents ----
function partsOf(content: unknown): any[] {
  if (content == null) return [];
  if (typeof content === "string") return content ? [{ text: content }] : [];
  return (content as any[]).flatMap((c): any[] => {
    if (c.type === "text") return [{ text: c.text }];
    if (c.type === "image_url") {
      const url: string = c.image_url?.url ?? "";
      const m = /^data:([^;,]+);base64,(.*)$/s.exec(url);
      return m ? [{ inlineData: { mimeType: m[1], data: m[2] } }] : [{ fileData: { fileUri: url } }];
    }
    if (c.type === "input_audio") {
      const f = c.input_audio?.format ?? "wav";
      return [{ inlineData: { mimeType: f === "mp3" ? "audio/mp3" : `audio/${f}`, data: c.input_audio.data } }];
    }
    return [];
  });
}

function toGemini(p: ChatCompletionCreateParamsNonStreaming) {
  const system: string[] = [];
  const contents: any[] = [];
  const toolNames = new Map<string, string>();
  for (const m of p.messages as ChatCompletionMessageParam[]) {
    if (m.role === "system" || m.role === "developer") {
      system.push(typeof m.content === "string" ? m.content : partsOf(m.content).map((x) => x.text ?? "").join("\n"));
    } else if (m.role === "user") {
      contents.push({ role: "user", parts: partsOf(m.content) });
    } else if (m.role === "assistant") {
      const parts = partsOf(m.content);
      for (const tc of m.tool_calls ?? []) {
        if (tc.type !== "function") continue;
        toolNames.set(tc.id, tc.function.name);
        parts.push({ functionCall: { name: tc.function.name, args: JSON.parse(tc.function.arguments || "{}") } });
      }
      contents.push({ role: "model", parts });
    } else if (m.role === "tool") {
      const text = typeof m.content === "string" ? m.content : partsOf(m.content).map((x) => x.text ?? "").join("");
      let response: unknown; try { response = JSON.parse(text); } catch { response = { result: text }; }
      contents.push({ role: "user", parts: [{ functionResponse: { name: toolNames.get(m.tool_call_id) ?? "tool", response } }] });
    }
  }

  const generationConfig: any = {};
  if (p.temperature != null) generationConfig.temperature = p.temperature;
  if (p.top_p != null) generationConfig.topP = p.top_p;
  const maxTokens = p.max_completion_tokens ?? p.max_tokens;
  if (maxTokens != null) generationConfig.maxOutputTokens = maxTokens;
  const rf: any = p.response_format;
  if (rf?.type === "json_schema") {
    generationConfig.responseMimeType = "application/json";
    generationConfig.responseJsonSchema = rf.json_schema.schema;
  } else if (rf?.type === "json_object") {
    generationConfig.responseMimeType = "application/json";
  }

  const body: any = { contents, generationConfig };
  if (system.length) body.systemInstruction = { parts: [{ text: system.join("\n\n") }] };
  if (p.tools?.length) {
    body.tools = [{
      functionDeclarations: p.tools.filter((t: any) => t.type === "function").map((t: any) => ({
        name: t.function.name,
        ...(t.function.description ? { description: t.function.description } : {}),
        ...(t.function.parameters ? { parametersJsonSchema: t.function.parameters } : {}),
      })),
    }];
    const tc: any = p.tool_choice;
    const fc: any =
      tc === "required" ? { mode: "ANY" }
      : tc === "none" ? { mode: "NONE" }
      : tc?.type === "function" ? { mode: "ANY", allowedFunctionNames: [tc.function.name] }
      : { mode: "AUTO" };
    body.toolConfig = { functionCallingConfig: fc };
  }
  return body;
}

const FINISH: Record<string, ChatCompletion.Choice["finish_reason"]> = {
  STOP: "stop", MAX_TOKENS: "length", SAFETY: "content_filter", RECITATION: "content_filter",
  BLOCKLIST: "content_filter", PROHIBITED_CONTENT: "content_filter", SPII: "content_filter",
};

function fromGemini(model: string, j: any): ChatCompletion {
  const cand = j.candidates?.[0];
  const parts: any[] = cand?.content?.parts ?? [];
  const text = parts.filter((x) => typeof x.text === "string" && !x.thought).map((x) => x.text).join("");
  const calls = parts.filter((x) => x.functionCall).map((x, i) => ({
    id: x.functionCall.id ?? `call_${i}`,
    type: "function" as const,
    function: { name: x.functionCall.name, arguments: JSON.stringify(x.functionCall.args ?? {}) },
  }));
  if (!cand) {
    const why = j.promptFeedback?.blockReason;
    if (why) throw new GeminiError(`Gemini blocked the request (${why}).`, 400, why);
  }
  return {
    id: j.responseId ?? `gemini-${Date.now()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{
      index: 0,
      logprobs: null,
      finish_reason: calls.length ? "tool_calls" : FINISH[cand?.finishReason] ?? "stop",
      message: { role: "assistant", content: text || (calls.length ? null : ""), refusal: null, ...(calls.length ? { tool_calls: calls } : {}) },
    }],
    ...(Number.isInteger(j.usageMetadata?.promptTokenCount) && Number.isInteger(j.usageMetadata?.candidatesTokenCount) && Number.isInteger(j.usageMetadata?.totalTokenCount) ? { usage: {
      prompt_tokens: j.usageMetadata.promptTokenCount, completion_tokens: j.usageMetadata.candidatesTokenCount, total_tokens: j.usageMetadata.totalTokenCount,
    } } : {}),
  } as ChatCompletion;
}

async function createNative(
  p: ChatCompletionCreateParamsNonStreaming, opts: { timeout?: number; maxRetries?: number; signal?: AbortSignal } = {},
): Promise<ChatCompletion> {
  if ((p as any).stream) throw new Error("ai(): streaming is not supported");
  const body = toGemini(p);
  const account = new UsageCall("gemini", p.model, taskFor(p), modalityFor(p), body);
  const accountedOpts = { ...opts, account };
  const effort = (p as any).reasoning_effort as Effort | undefined;
  if (!effort) return fromGemini(p.model, await geminiFetch(`${p.model}:generateContent`, body, accountedOpts));
  const key = `${p.model}|${effort}`;
  const ladder = accepted.has(key) ? [accepted.get(key)!] : LADDER[effort] ?? [];
  let last: unknown;
  for (const thinkingConfig of ladder) {
    try {
      const j = await geminiFetch(`${p.model}:generateContent`, { ...body, generationConfig: { ...body.generationConfig, thinkingConfig } }, accountedOpts);
      accepted.set(key, thinkingConfig);
      return fromGemini(p.model, j);
    } catch (e) {
      last = e;
      if (!(e instanceof GeminiError && e.status === 400)) throw e;   // only a rejected setting moves down the ladder
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

let client: OpenAI | null = null;

/** The shared AI client. OpenAI-SDK-shaped; only chat.completions.create is supported. */
export function ai(): OpenAI {
  if (process.env.AI_TRANSPORT === "openai-compat") {
    if (!client) {
      const sdk = new OpenAI({
        apiKey: geminiKey(), baseURL: process.env.AI_BASE_URL ?? GEMINI_OPENAI_BASE, timeout: 30_000,
        maxRetries: retryLimit("gemini"),
        // The SDK retains its own bounded retry/backoff; do not multiply it by transport retries.
        fetch: (url, init) => providerFetch("gemini", url, init, { maxRetries: 0 }),
      });
      client = { chat: { completions: { create: async (params: ChatCompletionCreateParamsNonStreaming, opts: { maxRetries?: number } = {}) => {
        const account = new UsageCall("gemini", params.model, taskFor(params), modalityFor(params), params);
        const cap = account.budget.outputTokens;
        account.budget.outputTokens = cap ? Math.min(params.max_completion_tokens ?? params.max_tokens ?? cap, cap) : 0;
        const request = !cap ? params : params.max_completion_tokens !== undefined
          ? { ...params, max_completion_tokens: account.budget.outputTokens }
          : { ...params, max_tokens: account.budget.outputTokens };
        // Per-call fetch avoids shared mutable context between concurrent SDK calls.
        const tracked = sdk.withOptions({ fetch: (url, init) => providerFetch("gemini", url, init, { maxRetries: 0, account }) });
        let result;
        try { result = await tracked.chat.completions.create(request, { ...opts, maxRetries: retryLimit("gemini", opts.maxRetries) }); }
        catch (error) { account.failLatest(typeof (error as any)?.status === "number" ? (error as any).status : null); throw error; }
        // SDK responses don't retain the Response symbol. The attempt belongs exclusively to this call.
        account.finishLatest(result.usage, result.choices[0]?.message, result.choices.some(c => c.finish_reason === "length") ? "truncated" : "success");
        if (result.choices.some(c => c.finish_reason === "length")) throw truncated();
        return result;
      } } } } as unknown as OpenAI;
    }
    return client;
  }
  return (client ??= { chat: { completions: { create: createNative } } } as unknown as OpenAI);
}
