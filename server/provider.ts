// Process-local provider admission. Keep one gate per upstream, including streaming response lifetimes.
// Queue timers re-check the shared cooldown at dispatch time; callers never reserve irrevocable future slots.
import { UsageCall, usageAttempt, disposition } from "./usage.ts";
export function envInt(name: string, fallback: number, min = 0, max = 1_000_000): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : fallback;
}

export class ProviderOverloadError extends Error {
  readonly status = 503;
  readonly retryAfter = 1;
  constructor(public code: string, provider: string) {
    super(`${provider} is busy (${code}). Try again shortly.`);
    this.name = "ProviderOverloadError";
  }
}

export function retryAfterMs(value: string | number | undefined | null, now = Date.now()): number {
  if (value == null || String(value).trim() === "") return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(String(value));
  return Number.isFinite(date) ? Math.max(0, date - now) : 0;
}

export function retryable(status: number) { return status === 429 || (status >= 500 && status <= 599); }
export function retryLimit(provider: string, requested?: number, fallback = 1): number {
  const cap = envInt(`${provider.toUpperCase()}_MAX_RETRIES`, fallback, 0, 10);
  return requested === undefined ? cap : Math.min(cap, Number.isFinite(requested) ? Math.max(0, Math.floor(requested)) : cap);
}
export function retryDelay(provider: string, attempt: number, after?: string | number | null): number {
  const prefix = provider.toUpperCase();
  const base = envInt(`${prefix}_RETRY_BASE_MS`, 400, 1, 60_000);
  const cap = Math.max(base, envInt(`${prefix}_RETRY_MAX_MS`, 10_000, 1, 300_000));
  const exponential = Math.min(cap, base * 2 ** Math.min(attempt, 20));
  // Equal jitter avoids synchronized retries without permitting an immediate retry on overload.
  return Math.max(retryAfterMs(after), exponential * (0.5 + Math.random() * 0.5));
}

type Release = (() => void) & { settleTokens: (actual: number) => void };
interface Pending {
  resolve: (release: Release) => void; reject: (error: unknown) => void;
  signal?: AbortSignal; abort: () => void; timer: ReturnType<typeof setTimeout>;
  tokens: number;
}

export class ProviderGate {
  private active = 0;
  private pending: Pending[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private nextStart = 0;
  private cooldownUntil = 0;
  private slowUntil = 0;
  private slowGap = 0;
  private tokenWindow: { at: number; tokens: number }[] = [];
  constructor(readonly name: string, readonly limits: { concurrent: number; queue: number; gapMs: number; queueMs: number }) {}

  snapshot() { return { active: this.active, queued: this.pending.length, cooldownUntil: this.cooldownUntil }; }

  cooldown(ms: number, slowGap = 0, slowFor = 0) {
    this.cooldownUntil = Math.max(this.cooldownUntil, Date.now() + ms);
    if (slowFor) { this.slowUntil = Math.max(this.slowUntil, Date.now() + slowFor); this.slowGap = slowGap; }
    this.pump();
  }

  acquire(signal?: AbortSignal, tokens = 0): Promise<Release> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    tokens = Number.isSafeInteger(tokens) && tokens > 0 ? tokens : 0;
    const cap = envInt(`${this.name.toUpperCase()}_TOKENS_PER_MINUTE`, 0, 0, 1_000_000_000);
    if (cap && tokens > cap) return Promise.reject(new ProviderOverloadError("token_reservation_too_large", this.name));
    if (!this.pending.length && this.active < this.limits.concurrent && Date.now() >= Math.max(this.nextStart, this.cooldownUntil) && !this.tokenWait(tokens)) {
      return Promise.resolve(this.start(tokens));
    }
    if (this.pending.length >= this.limits.queue) return Promise.reject(new ProviderOverloadError("queue_full", this.name));
    return new Promise((resolve, reject) => {
      const item: Pending = { resolve, reject, signal, abort: () => {}, timer: undefined!, tokens };
      const remove = (error: unknown) => {
        const i = this.pending.indexOf(item);
        if (i < 0) return;
        this.pending.splice(i, 1); this.clean(item); reject(error); this.pump();
      };
      item.abort = () => remove(signal?.reason ?? new Error("Request aborted"));
      item.timer = setTimeout(() => remove(new ProviderOverloadError("queue_timeout", this.name)), this.limits.queueMs);
      signal?.addEventListener("abort", item.abort, { once: true });
      this.pending.push(item); this.pump();
    });
  }

  private clean(item: Pending) { clearTimeout(item.timer); item.signal?.removeEventListener("abort", item.abort); }
  private tokenWait(tokens: number): number {
    const cap = envInt(`${this.name.toUpperCase()}_TOKENS_PER_MINUTE`, 0, 0, 1_000_000_000);
    const now = Date.now(); this.tokenWindow = this.tokenWindow.filter(x => x.tokens > 0 && now - x.at < 60_000);
    if (!cap || !tokens) return 0;
    if (this.tokenWindow.length >= 4096) return Math.max(1, this.tokenWindow[0].at + 60_000 - now);
    let total = this.tokenWindow.reduce((sum, x) => sum + x.tokens, 0);
    if (total + tokens <= cap) return 0;
    for (const x of this.tokenWindow) { total -= x.tokens; if (total + tokens <= cap) return Math.max(1, x.at + 60_000 - now); }
    return 60_000;
  }
  private start(tokens: number): Release {
    this.active++;
    this.nextStart = Date.now() + Math.max(this.limits.gapMs, Date.now() < this.slowUntil ? this.slowGap : 0);
    let done = false;
    const reservation = { at: Date.now(), tokens };
    if (tokens && envInt(`${this.name.toUpperCase()}_TOKENS_PER_MINUTE`, 0, 0, 1_000_000_000)) this.tokenWindow.push(reservation);
    const release = (() => { if (!done) { done = true; this.active--; this.pump(); } }) as Release;
    release.settleTokens = (actual: number) => { if (Number.isSafeInteger(actual) && actual >= 0) { reservation.tokens = actual; this.pump(); } };
    return release;
  }
  private pump() {
    clearTimeout(this.timer); this.timer = undefined;
    while (this.pending.length && this.active < this.limits.concurrent) {
      const wait = Math.max(this.nextStart - Date.now(), this.cooldownUntil - Date.now(), this.tokenWait(this.pending[0].tokens));
      if (wait > 0) {
        // Long provider Retry-After dates are respected, without overflowing Node's 32-bit timer delay.
        this.timer = setTimeout(() => this.pump(), Math.min(wait, 2_147_483_647)); return;
      }
      const item = this.pending.shift()!; this.clean(item);
      if (item.signal?.aborted) { item.reject(item.signal.reason); continue; }
      item.resolve(this.start(item.tokens));
    }
  }
  async run<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const release = await this.acquire(signal);
    try { signal?.throwIfAborted(); return await work(); } finally { release(); }
  }
}

const gates = new Map<string, ProviderGate>();
export function providerGate(name: string): ProviderGate {
  let gate = gates.get(name);
  if (!gate) {
    const prefix = name.toUpperCase();
    const f13 = name === "f13";
    gate = new ProviderGate(name, {
      concurrent: envInt(`${prefix}_MAX_CONCURRENT`, f13 ? 4 : 8, 1, 256),
      queue: envInt(`${prefix}_MAX_QUEUE`, f13 ? 32 : 64, 0, 10_000),
      gapMs: envInt(`${prefix}_MIN_GAP_MS`, f13 ? 550 : 0, 0, 60_000),
      queueMs: envInt(`${prefix}_QUEUE_TIMEOUT_MS`, 30_000, 1, 300_000),
    });
    gates.set(name, gate);
  }
  return gate;
}

/** Hold a permit until the entire body finishes or is cancelled. Never retry after a response was returned. */
export async function providerFetch(
  provider: string, url: string | URL | Request, init: RequestInit = {}, opts: { maxRetries?: number; account?: UsageCall } = {},
): Promise<Response> {
  const gate = providerGate(provider);
  const retries = retryLimit(provider, opts.maxRetries);
  for (let attempt = 0; ; attempt++) {
    const signal = init.signal ?? (url instanceof Request ? url.signal : undefined);
    signal?.throwIfAborted();
    let release: Release;
    try {
      if (opts.account && envInt(`${provider.toUpperCase()}_TOKENS_PER_MINUTE`, 0, 0, 1_000_000_000) && !opts.account.reservation()) throw new ProviderOverloadError("token_reservation_unavailable", provider);
      release = await gate.acquire(signal, opts.account?.reservation() ?? 0);
    }
    catch (error) { if (opts.account) disposition(opts.account.task, "admission_rejected", opts.account.model, provider); throw error; }
    let account: ReturnType<UsageCall["begin"]> | undefined;
    let held = true;
    const done = () => { if (held) { held = false; release(); } };
    try {
      signal?.throwIfAborted();
      account = opts.account?.begin(); account?.lease(release.settleTokens);
      const response = await fetch(url, init);
      if (!response.ok) account?.finish(undefined, undefined, "http_error", response.status);
      if (retryable(response.status)) {
        gate.cooldown(retryDelay(provider, attempt, response.headers.get("retry-after")));
        if (attempt < retries) { await response.body?.cancel(); done(); continue; }
      }
      if (!response.body) { if (account) (response as any)[usageAttempt] = account; done(); return response; }
      const reader = response.body.getReader();
      let cancelled = false;
      let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
      const abort = () => { if (cancelled) return; cancelled = true; account?.finish(undefined, undefined, "cancelled", null); streamController?.error(signal?.reason); void reader.cancel(signal?.reason).catch(() => {}); done(); };
      const finish = () => { signal?.removeEventListener("abort", abort); done(); };
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) { abort(); signal.throwIfAborted(); }
      const body = new ReadableStream<Uint8Array>({
        start(controller) { streamController = controller; },
        async pull(controller) {
          try {
            signal?.throwIfAborted();
            const chunk = await reader.read();
            if (cancelled) return;
            if (chunk.done) { finish(); controller.close(); } else controller.enqueue(chunk.value);
          } catch (error) { if (cancelled) return; account?.finish(undefined, undefined, signal?.aborted ? "cancelled" : "body_error", response.status); finish(); controller.error(error); }
        },
        async cancel(reason) { if (!cancelled) { cancelled = true; account?.finish(undefined, undefined, "cancelled", null); } try { await reader.cancel(reason); } finally { finish(); } },
      });
      const result = new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
      if (account) (result as any)[usageAttempt] = account;
      return result;
    } catch (error) {
      if (!account && opts.account) release.settleTokens(0);
      account?.finish(undefined, undefined, signal?.aborted ? "cancelled" : "transport_error", null);
      if (!signal?.aborted && !(error instanceof ProviderOverloadError)) gate.cooldown(retryDelay(provider, attempt));
      done();
      if (signal?.aborted || error instanceof ProviderOverloadError || attempt >= retries) throw error;
    }
  }
}
