// Safe, bounded inference accounting. Never retain prompts, completions, audio, images, user IDs or cache keys.
import { randomUUID } from "node:crypto";

export const TASKS = ["command", "revision", "spec", "describe", "front", "back", "import", "pack_text", "pack_notes", "cover", "transcribe", "speech", "render", "live", "draw", "health", "general"] as const;
export type Task = typeof TASKS[number];
export type Modality = "text" | "audio" | "image" | "live" | "vector";
const taskName = (s: string): Task => (TASKS as readonly string[]).includes(s) ? s as Task : "general";
const safeModel = (s: string) => /^[\w./:@-]{1,160}$/.test(s) ? s : "unknown";
const integer = (x: unknown): number | null => typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;
const config = (name: string): any => {
  try { const parsed = JSON.parse(process.env[name] || "{}"); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; }
  catch { return {}; }
};
const limit = (x: unknown, fallback: number) => integer(x) ?? fallback;

export class InferenceControlError extends Error {
  constructor(public code: string, message: string, public status = 422) { super(message); this.name = "InferenceControlError"; }
}
export function inferenceErrorTag(error: unknown): string {
  const allowed = ["Error", "GeminiError", "F13Error", "InferenceControlError", "ProviderOverloadError", "AbortError", "TimeoutError", "SayError", "TranscribeError", "SyntaxError", "ZodError"];
  const e = error as { name?: string; status?: number } | null;
  return `${allowed.includes(e?.name ?? "") ? e!.name : "Error"}${typeof e?.status === "number" && e.status >= 400 && e.status <= 599 ? ` (${e.status})` : ""}`;
}
export const truncated = () => new InferenceControlError("OUTPUT_TRUNCATED", "The model reached its output token budget. No incomplete result was applied. Increase this task's output budget or simplify the request.", 502);

export interface TokenUsage {
  inputTokens: number | null; outputTokens: number | null; totalTokens: number | null;
  reasoningTokens: number | null; cachedInputTokens: number | null;
}
const missing = (): TokenUsage => ({ inputTokens: null, outputTokens: null, totalTokens: null, reasoningTokens: null, cachedInputTokens: null });
export function readUsage(raw: any): TokenUsage {
  if (!raw || typeof raw !== "object") return missing();
  const reasoning = integer(raw.thoughtsTokenCount ?? raw.completion_tokens_details?.reasoning_tokens);
  const output = integer(raw.candidatesTokenCount ?? raw.completion_tokens ?? raw.output_tokens);
  const visible = raw.completion_tokens !== undefined && reasoning !== null && output !== null ? output >= reasoning ? output - reasoning : null : output;
  const input = integer(raw.promptTokenCount ?? raw.prompt_tokens ?? raw.input_tokens);
  const total = integer(raw.totalTokenCount ?? raw.total_tokens);
  return {
    inputTokens: input,
    outputTokens: visible,
    totalTokens: total !== null && input !== null && visible !== null && total < input + visible + (reasoning ?? 0) ? null : total,
    reasoningTokens: reasoning,
    cachedInputTokens: integer(raw.cachedContentTokenCount ?? raw.prompt_tokens_details?.cached_tokens ?? raw.input_tokens_details?.cached_tokens),
  };
}

export interface UsageEvent extends TokenUsage {
  id: string; callId: string; task: Task; provider: string; model: string; modality: Modality;
  kind: "attempt" | "disposition" | "observation"; outcome: string; retry: number; status: number | null;
  cache: "miss" | "hit" | "shared" | "local"; source: "provider_reported" | "estimated" | "unavailable" | "not_applicable";
  provenance: "runtime" | "simulated"; estimatedInputTokens: number | null; estimatedOutputTokens: number | null;
  estimateMethod: string | null; cost: number | null; currency: string | null; pricingVersion: string | null; costReason: string;
}
const events: UsageEvent[] = [];
function append(event: UsageEvent) {
  events.push(event);
  const max = Math.min(10_000, Math.max(1, limit(Number(process.env.AI_USAGE_MAX_EVENTS ?? 1000), 1000)));
  if (events.length > max) events.splice(0, events.length - max);
}
export function usageSnapshot(): UsageEvent[] { return events.map(e => ({ ...e })); }
export function clearUsage() { events.length = 0; }
export function usageSummary() {
  const attempts = events.filter(e => e.kind === "attempt");
  const unknown = attempts.filter(e => e.totalTokens === null).length;
  const known = attempts.reduce((sum, e) => sum + (e.totalTokens ?? 0), 0);
  const unknownCost = attempts.filter(e => e.cost === null).length;
  const currencies = new Set(attempts.map(e => e.currency).filter(Boolean));
  return {
    scope: "bounded_event_window", invocations: attempts.length, retries: attempts.filter(e => e.retry > 0).length,
    cacheHits: events.filter(e => e.cache === "hit").length, shared: events.filter(e => e.cache === "shared").length, local: events.filter(e => e.cache === "local").length,
    reportedKnownTotalTokens: known, unknownTotalInvocations: unknown, totalTokens: unknown ? null : known,
    unknownCostInvocations: unknownCost, estimatedCost: unknownCost || currencies.size > 1 ? null : attempts.reduce((sum, e) => sum + (e.cost ?? 0), 0),
    currency: currencies.size === 1 ? [...currencies][0] : null,
  };
}
function emit(e: UsageEvent) { if (process.env.AI_USAGE_LOG === "1") { try { console.info(JSON.stringify({ operation: "upsert", inference: e })); } catch { /* telemetry must not break an inference */ } } }

function price(event: UsageEvent) {
  event.cost = null; event.costReason = "pricing_unavailable";
  const p = config("AI_MODEL_PRICING_JSON");
  if (typeof p.version !== "string" || !/^[\w.-]{1,80}$/.test(p.version) || typeof p.currency !== "string" || !/^[A-Z_]{3,16}$/.test(p.currency)) return;
  event.pricingVersion = p.version; event.currency = p.currency;
  const rate = p.models?.[event.model]?.[event.modality];
  if (!rate) return;
  if (event.source !== "provider_reported" || event.kind !== "attempt") { event.costReason = "usage_not_billable_or_reported"; return; }
  const { inputTokens: input, outputTokens: output, totalTokens: total } = event;
  if (input === null || output === null || total === null) { event.costReason = "incomplete_usage"; return; }
  const cached = event.cachedInputTokens ?? (rate.inputIncludesCached === true ? 0 : null);
  const reasoning = event.reasoningTokens ?? (rate.outputIncludesReasoning === true ? 0 : null);
  if (cached === null || reasoning === null || cached > input || total !== input + output + reasoning) { event.costReason = "unattributed_usage"; return; }
  const validRate = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0;
  if (!validRate(rate.inputPerMillion) || !validRate(rate.outputPerMillion) || (cached > 0 && !validRate(rate.cachedInputPerMillion)) || (reasoning > 0 && !validRate(rate.reasoningPerMillion))) return;
  event.cost = ((input - cached) * rate.inputPerMillion + output * rate.outputPerMillion + cached * (rate.cachedInputPerMillion ?? 0) + reasoning * (rate.reasoningPerMillion ?? 0)) / 1_000_000;
  if (!Number.isFinite(event.cost)) { event.cost = null; event.costReason = "invalid_cost_configuration"; return; }
  event.costReason = "estimated_from_configured_rates";
}

export function estimateTextTokens(value: unknown): number { return Math.ceil(Buffer.byteLength(JSON.stringify(value) ?? "", "utf8") / 4); }
function multimodal(value: any): boolean {
  if (!value || typeof value !== "object") return false;
  if (value.inlineData || value.fileData || value.type === "input_audio" || value.type === "image_url") return true;
  return Object.values(value).some(v => Array.isArray(v) ? v.some(multimodal) : multimodal(v));
}
export function budgets(task: Task, modality: Modality) {
  if (process.env.AI_TASK_TOKEN_BUDGETS_JSON) {
    try { const parsed = JSON.parse(process.env.AI_TASK_TOKEN_BUDGETS_JSON); if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(); }
    catch { throw new InferenceControlError("TOKEN_BUDGET_CONFIG", "Task token budget configuration is invalid."); }
  }
  const c = config("AI_TASK_TOKEN_BUDGETS_JSON");
  for (const entry of [c.default, c[task]]) if (entry !== undefined && (!entry || typeof entry !== "object" || Array.isArray(entry))) throw new InferenceControlError("TOKEN_BUDGET_CONFIG", "Each task token budget must be an object with inputTokens/outputTokens.");
  const defaults = modality === "text" ? { inputTokens: 32768, outputTokens: 8192 } : { inputTokens: 0, outputTokens: 0 };
  const b = { ...defaults, ...c.default, ...c[task] };
  if (integer(b.inputTokens) === null || integer(b.outputTokens) === null) throw new InferenceControlError("TOKEN_BUDGET_CONFIG", "Task token budgets must be nonnegative integers (zero disables a limit).");
  return { inputTokens: limit(b.inputTokens, defaults.inputTokens), outputTokens: limit(b.outputTokens, defaults.outputTokens) };
}

export class UsageCall {
  readonly id = randomUUID();
  readonly task: Task;
  readonly model: string;
  readonly estimatedInput: number | null;
  readonly budget: { inputTokens: number; outputTokens: number };
  private attempt = 0;
  private latest?: UsageAttempt;
  constructor(readonly provider: string, model: string, task: string, readonly modality: Modality, input?: unknown, enforce = true) {
    this.task = taskName(task); this.model = safeModel(model);
    this.estimatedInput = modality === "text" && input !== undefined && !multimodal(input) ? estimateTextTokens(input) : null;
    this.budget = enforce ? budgets(this.task, modality) : { inputTokens: 0, outputTokens: 0 };
    if (enforce && provider === "gradium" && this.budget.outputTokens) throw new InferenceControlError("TOKEN_BUDGET_UNSUPPORTED", "Gradium does not support output-token budgets. Remove this task's outputTokens limit (set it to 0) before using Gradium; no provider request was sent.");
    if (enforce && (modality === "live" || modality === "vector" || this.task === "render") && (this.budget.inputTokens || this.budget.outputTokens)) throw new InferenceControlError("TOKEN_BUDGET_UNSUPPORTED", "This provider path does not support verified per-request token caps. Its usage is observable, but token budgeting is unsupported.");
    if (enforce && this.budget.inputTokens && this.estimatedInput === null) throw new InferenceControlError("INPUT_BUDGET_UNAVAILABLE", "This input modality cannot be token-estimated locally. Disable its input estimate budget or use a supported accounting path.");
    if (enforce && this.budget.inputTokens && this.estimatedInput! > this.budget.inputTokens) {
      disposition(this.task, "budget_exhausted", this.model, provider);
      throw new InferenceControlError("INPUT_TOKEN_BUDGET", "This request exceeds the task's estimated input token budget. Essential context was preserved; simplify the request or increase the task budget.");
    }
  }
  reservation() { return this.estimatedInput === null || !this.budget.outputTokens ? 0 : this.estimatedInput + this.budget.outputTokens; }
  begin() {
    const event: UsageEvent = {
      ...missing(), id: randomUUID(), callId: this.id, task: this.task, provider: this.provider, model: this.model, modality: this.modality,
      kind: "attempt", outcome: "pending", retry: this.attempt++, status: null, cache: "miss",
      source: this.estimatedInput === null ? "unavailable" : "estimated",
      provenance: process.env.INFERENCE_USAGE_PROVENANCE === "simulated" ? "simulated" : "runtime",
      estimatedInputTokens: this.estimatedInput, estimatedOutputTokens: null, estimateMethod: this.estimatedInput === null ? null : "utf8-bytes-div4-v1",
      cost: null, currency: null, pricingVersion: null, costReason: "usage_unavailable",
    };
    append(event);
    return (this.latest = new UsageAttempt(this, event));
  }
  finishLatest(raw: unknown, output: unknown, outcome = "success") { this.latest?.finish(raw, output, outcome); this.latest?.validate(); }
  failLatest(status: number | null) { this.latest?.finish(undefined, undefined, "invalid_or_failed_response", status); }
}

export class UsageAttempt {
  private settle?: (actual: number) => void;
  constructor(readonly call: UsageCall, readonly event: UsageEvent) {}
  lease(settle: (actual: number) => void) { this.settle = settle; }
  finish(raw?: unknown, output?: unknown, outcome = "success", status: number | null = 200) {
    const u = raw === undefined && this.event.source === "provider_reported" ? {
      inputTokens: this.event.inputTokens, outputTokens: this.event.outputTokens, totalTokens: this.event.totalTokens,
      reasoningTokens: this.event.reasoningTokens, cachedInputTokens: this.event.cachedInputTokens,
    } : readUsage(raw);
    Object.assign(this.event, u, { outcome, status });
    const reported = Object.values(u).some(v => v !== null);
    this.event.source = reported ? "provider_reported" : this.call.estimatedInput === null ? "unavailable" : "estimated";
    if (output !== undefined && this.call.modality === "text") this.event.estimatedOutputTokens = estimateTextTokens(output);
    if (u.totalTokens !== null) this.settle?.(u.totalTokens);
    price(this.event); emit(this.event);
  }
  validate() {
    if (this.call.budget.inputTokens && this.event.inputTokens !== null && this.event.inputTokens > this.call.budget.inputTokens) {
      this.event.outcome = "budget_exhausted";
      emit(this.event);
      throw new InferenceControlError("INPUT_TOKEN_BUDGET", "Provider-reported input exceeded the task budget; the result was not applied.");
    }
    const outputUsed = this.event.outputTokens === null ? null : this.event.outputTokens + (this.event.reasoningTokens ?? 0);
    if (this.call.budget.outputTokens && outputUsed !== null && outputUsed > this.call.budget.outputTokens) {
      this.event.outcome = "budget_exhausted"; emit(this.event); throw truncated();
    }
  }
}
export const usageAttempt = Symbol("inference-attempt");
export function responseUsage(response: Response): UsageAttempt | undefined { return (response as any)[usageAttempt]; }

export function disposition(task: string, kind: "cache_hit" | "inflight_shared" | "local" | "budget_exhausted" | "admission_rejected", model = "unknown", provider = "gemini") {
  const event: UsageEvent = {
    ...missing(), id: randomUUID(), callId: randomUUID(), task: taskName(task), model: safeModel(model), provider, modality: "text",
    kind: "disposition", outcome: kind, retry: 0, status: null, cache: kind === "cache_hit" ? "hit" : kind === "inflight_shared" ? "shared" : kind === "local" ? "local" : "miss",
    source: "not_applicable", provenance: process.env.INFERENCE_USAGE_PROVENANCE === "simulated" ? "simulated" : "runtime",
    estimatedInputTokens: null, estimatedOutputTokens: null, estimateMethod: null, cost: kind === "budget_exhausted" ? null : 0,
    currency: null, pricingVersion: null, costReason: "no_provider_invocation",
  };
  append(event); emit(event);
}

/** Live usage semantics can be cumulative or turn-based. Observe safely without summing or pricing them. */
export function liveUsage(model: string, raw: unknown) {
  const call = new UsageCall("gemini_live", model, "live", "live", undefined, false); const attempt = call.begin();
  attempt.event.kind = "observation"; attempt.finish(raw, undefined, "usage_observation"); attempt.event.cost = null; attempt.event.costReason = "live_aggregation_unsupported";
}

/** Preserve every descriptive print property; raw SVG geometry is unnecessary for textual construction/revision. */
export function compactSpec(spec: any): any {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return spec;
  const prints = spec.prints && typeof spec.prints === "object" ? Object.fromEntries(Object.entries(spec.prints).map(([part, p]: [string, any]) => {
    if (!p || typeof p !== "object") return [part, p];
    const { svg: _geometry, ...description } = p; return [part, description];
  })) : spec.prints;
  return { ...spec, ...(prints ? { prints } : {}) };
}
