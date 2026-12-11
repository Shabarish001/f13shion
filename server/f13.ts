// The one F13 Espresso client for the whole project. Every F13 call goes through draw().
// - bounded provider queue and active requests; starts spaced 550 ms by default
// - 429/5xx/network retries: one total retry allowance (default 6), exponential jitter + Retry-After
// - a 429 pauses queued starts and slows future starts to ~1 per second for 30 s by default
// - 300 s timeout
// - cache/<sha1 of the full request body>.json, served on a repeat; CACHE_ONLY=1 serves only from it
// Owned by the Sketch subchat. Server-side only: F13 has no browser access and the key lives in .env.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import tls from "node:tls";
import { noteDraw } from "./liveCheck.ts";
import { envInt, providerGate, retryDelay, retryLimit, retryable } from "./provider.ts";
import { UsageCall, disposition, inferenceErrorTag } from "./usage.ts";

export const F13_URL = "https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1/chat/completions";
export const CACHE_DIR = path.resolve(import.meta.dirname, "../cache");

const TIMEOUT_MS = 300_000;

export interface DrawOptions {
  request: string;             // the drawing request, in words
  labels?: boolean;            // name the parts in the drawing
  language?: string;           // language of the part names, e.g. "es"
  photo?: boolean;             // also return a PNG that lines up with the SVG
}

export interface DrawResult {
  svg: string;
  png?: string;                // base64 PNG, only with photo: true
  cached: boolean;
  ms: number;                  // time F13 took (or the cache read took)
  key: string;                 // cache key
}

export class F13Error extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
    this.name = "F13Error";
  }
}

interface CacheEntry { body: unknown; svg: string; png?: string; ms: number; savedAt: string }

// ---------- request body and cache ----------

export function requestBody(o: DrawOptions) {
  const body: Record<string, unknown> = {
    model: "espresso",
    messages: [{ role: "user", content: o.request }],
  };
  if (o.labels) body.labels = true;
  if (o.language) body.language = o.language;
  if (o.photo) body.photo = true;
  return body;
}

const cacheKey = (bodyJson: string) => createHash("sha1").update(bodyJson).digest("hex");
const cachePath = (key: string) => path.join(CACHE_DIR, `${key}.json`);

/**
 * Saving an answer is a favour to the next request, never a condition of this one: on a read-only disk (some hosts
 * only let /tmp be written) it is logged and the answer goes out all the same.
 */
export async function trySave(what: string, write: () => Promise<unknown>): Promise<void> {
  try { await write(); }
  catch (e) { console.warn(`[cache] could not save ${what}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`); }
}

/**
 * The answers saved in cache/ are committed: they are the demo. Using the app never rewrites one, because a changed
 * tracked file can stop a `git pull`. A file that already holds an answer stays; delete it to save a newer one.
 */
export const alreadySaved = (file: string) =>
  readFile(file, "utf8").then((x) => JSON.parse(x)).then(() => true, () => false);

let tmpSeq = 0;
async function atomicWriteFile(file: string, data: string) {
  const tmp = `${file}.${process.pid}.${++tmpSeq}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

async function readCache(key: string): Promise<CacheEntry | null> {
  try { return JSON.parse(await readFile(cachePath(key), "utf8")); } catch { return null; }
}

async function writeCache(key: string, entry: CacheEntry) {
  await trySave(`drawing ${key.slice(0, 8)}`, async () => {
    await mkdir(CACHE_DIR, { recursive: true });
    await atomicWriteFile(cachePath(key), JSON.stringify(entry, null, 1));
  });
}

/**
 * A small JSON cache next to the F13 answers, for other slow steps that should replay offline
 * (brief -> request rewrite, image -> description). Key: sha1 of `input`. File: cache/<dir>/<sha1>.json.
 */
/** Read a cachedJson entry without computing it (null on a miss). */
export async function peekJson<T>(dir: string, input: string): Promise<T | null> {
  const file = path.join(CACHE_DIR, dir, `${createHash("sha1").update(input).digest("hex")}.json`);
  try { return JSON.parse(await readFile(file, "utf8")).value as T; } catch { return null; }
}

const inflightJson = new Map<string, Promise<unknown>>();

export async function cachedJson<T>(dir: string, input: string, compute: () => Promise<T>): Promise<{ value: T; cached: boolean }> {
  const file = path.join(CACHE_DIR, dir, `${createHash("sha1").update(input).digest("hex")}.json`);
  try { const value = JSON.parse(await readFile(file, "utf8")).value as T; disposition(dir === "say" ? "speech" : dir, "cache_hit"); return { value, cached: true }; } catch { /* miss */ }
  const existing = inflightJson.get(file) as Promise<T> | undefined;
  if (existing) { disposition(dir === "say" ? "speech" : dir, "inflight_shared"); return { value: await existing, cached: true }; }
  const p = (async () => {
    const value = await compute();
    await trySave(`${dir} answer`, async () => {
      await mkdir(path.dirname(file), { recursive: true });
      await atomicWriteFile(file, JSON.stringify({ input: input.length > 400 ? `${input.slice(0, 400)}…` : input, value, savedAt: new Date().toISOString() }, null, 1));
    });
    return value;
  })().finally(() => inflightJson.delete(file));
  inflightJson.set(file, p);
  return { value: await p, cached: false };
}

// ---------- rate-limited queue ----------

const gate = providerGate("f13");

// ---------- HTTP (with HTTPS_PROXY tunnelling, since Node's fetch ignores it by default) ----------

interface RawResponse { status: number; headers: http.IncomingHttpHeaders; text: string }

function proxyAgent(): https.Agent | undefined {
  const p = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  if (!p) return undefined;
  const proxy = new URL(p);
  const agent = new https.Agent({ keepAlive: false });
  // Open a CONNECT tunnel through the proxy, then speak TLS to F13 over it.
  (agent as unknown as { createConnection: unknown }).createConnection = (
    opts: tls.ConnectionOptions & { host: string; port: number },
    cb: (err: Error | null, s?: tls.TLSSocket) => void,
  ) => {
    const auth = proxy.username
      ? { "Proxy-Authorization": `Basic ${Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString("base64")}` }
      : {};
    const req = http.request({
      host: proxy.hostname, port: Number(proxy.port || 80), method: "CONNECT",
      path: `${opts.host}:${opts.port}`, headers: { Host: `${opts.host}:${opts.port}`, ...auth },
    });
    req.once("connect", (res, socket) => {
      if (res.statusCode !== 200) { socket.destroy(); cb(new Error(`proxy CONNECT ${res.statusCode}`)); return; }
      cb(null, tls.connect({ ...opts, socket, servername: opts.host }));
    });
    req.once("error", (e) => cb(e));
    req.end();
  };
  return agent;
}
const agent = proxyAgent();

function post(url: string, body: string, headers: Record<string, string>): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: "POST", agent, timeout: TIMEOUT_MS,
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body).toString(), ...headers },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
      res.on("aborted", () => reject(new F13Error("F13 response ended prematurely", 502, "body_error")));
    });
    req.on("timeout", () => req.destroy(new F13Error("F13 took longer than 300 s", 504, "timeout")));
    req.on("error", reject);
    req.end(body);
  });
}

function errorOf(r: RawResponse): F13Error {
  let message = `F13 answered ${r.status}`;
  let code: string | undefined;
  try {
    const j = JSON.parse(r.text);
    message = j.error?.message ?? message;
    code = j.error?.code ?? j.error?.type;
  } catch { /* not JSON */ }
  return new F13Error(message, r.status, code);
}

// ---------- the client ----------

const inflight = new Map<string, Promise<DrawResult>>();

export async function draw(o: DrawOptions): Promise<DrawResult> {
  if (!o.request?.trim()) throw new F13Error("Empty drawing request", 400, "bad_request");
  // A new design is drawn without the photo now (the photo costs F13 ~5-8 s more; the slider fetches it afterwards).
  // The saved demo answers were made with the photo: serve those for the plain request, png included.
  if (!o.photo) {
    const altKey = cacheKey(JSON.stringify(requestBody({ ...o, photo: true })));
    const alt = await readCache(altKey);
    if (alt) { disposition("draw", "cache_hit", "espresso", "f13"); return { svg: alt.svg, png: alt.png, cached: true, ms: 0, key: altKey }; }
  }
  const bodyJson = JSON.stringify(requestBody(o));
  const key = cacheKey(bodyJson);
  // The same request twice at once makes one F13 call.
  const running = inflight.get(key);
  if (running) { disposition("draw", "inflight_shared", "espresso", "f13"); return running; }
  const p = drawUncached(bodyJson, key).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function drawUncached(bodyJson: string, key: string): Promise<DrawResult> {
  const t0 = Date.now();
  const hit = await readCache(key);
  if (hit) { disposition("draw", "cache_hit", "espresso", "f13"); return { svg: hit.svg, png: hit.png, cached: true, ms: Date.now() - t0, key }; }
  if (process.env.CACHE_ONLY === "1") {
    throw new F13Error("CACHE_ONLY=1 and this request is not in cache/", 503, "cache_miss");
  }

  const apiKey = process.env.ESPRESSO_API_KEY;
  if (!apiKey) throw new F13Error("ESPRESSO_API_KEY is not set in .env", 500, "no_key");

  let last: F13Error | null = null;
  const account = new UsageCall("f13", "espresso", "draw", "vector");
  const retries = retryLimit("f13", undefined, 6);
  for (let attempt = 0; attempt <= retries; attempt++) {
    const release = await gate.acquire();
    const usage = account.begin();
    const started = Date.now();
    let r: RawResponse;
    try {
      r = await post(F13_URL, bodyJson, { Authorization: `Bearer ${apiKey}` });
    } catch (e) {
      last = e instanceof F13Error ? e : new F13Error(`F13 unreachable: ${(e as Error).message}`, 502, "network");
      const cancelled = (e as Error)?.name === "AbortError" || (e as NodeJS.ErrnoException)?.code === "ABORT_ERR";
      usage.finish(undefined, undefined, cancelled ? "cancelled" : last.code === "body_error" ? "body_error" : "transport_error", null);
      console.warn(`[f13] try ${attempt}: ${inferenceErrorTag(last)}`);
      gate.cooldown(retryDelay("f13", attempt));
      release();
      if (cancelled) throw last;
      continue;
    }
    const ms = Date.now() - started;
    if (r.status !== 200) {
      let reported: unknown;
      try { const j = JSON.parse(r.text); reported = j?.usageMetadata ?? j?.usage; } catch { /* non-JSON provider error */ }
      usage.finish(reported, undefined, "http_error", r.status);
    }
    if (retryable(r.status)) gate.cooldown(retryDelay("f13", attempt, String(r.headers["retry-after"] ?? "")),
      r.status === 429 ? envInt("F13_SLOW_GAP_MS", 1100, 0, 60_000) : 0,
      r.status === 429 ? envInt("F13_SLOW_FOR_MS", 30_000, 0, 300_000) : 0);
    release();

    if (r.status === 200) {
      let j: { choices?: { message?: { content?: string } }[]; generated_image?: { image?: { b64_json?: string } } };
      try {
        j = JSON.parse(r.text);
      } catch {
        usage.finish(undefined, undefined, "invalid_response", 200);
        noteDraw(502);
        throw new F13Error("F13 returned invalid JSON", 502, "bad_json");
      }
      const svg: string | undefined = j?.choices?.[0]?.message?.content;
      const reported = (j as any)?.usageMetadata ?? (j as any)?.usage;
      if (typeof svg !== "string" || !svg.includes("<svg")) {
        usage.finish(reported, undefined, "invalid_response", 200);
        noteDraw(502);
        throw new F13Error("F13 answered without an SVG", 502, "no_svg");
      }
      usage.finish(reported);
      const png: string | undefined = j.generated_image?.image?.b64_json;
      await writeCache(key, { body: JSON.parse(bodyJson), svg, png, ms, savedAt: new Date().toISOString() });
      noteDraw(200);
      console.log(`[f13] drawn in ${ms} ms (try ${attempt})`);
      return { svg, png, cached: false, ms, key };
    }

    last = errorOf(r);
    console.warn(`[f13] try ${attempt}: ${r.status}`);
    if (retryable(r.status)) continue;
    noteDraw(last.status);
    throw last;                 // 4xx and anything else: no retry
  }
  noteDraw(last?.status ?? 502);
  throw last ?? new F13Error("F13 failed", 502);
}
