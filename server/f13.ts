// The one F13 Espresso client for the whole project. Every F13 call goes through draw().
// - queue: at most 2 request starts per second (F13's limit is 2 rps per key)
// - retries: 429 (waits Retry-After), 502, 504; at most 3 tries
// - 300 s timeout
// - cache/<sha1 of the full request body>.json, served on a repeat; CACHE_ONLY=1 serves only from it
// Owned by the Sketch subchat. Server-side only: F13 has no browser access and the key lives in .env.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import tls from "node:tls";

export const F13_URL = "https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1/chat/completions";
export const CACHE_DIR = path.resolve(import.meta.dirname, "../cache");

const MIN_GAP_MS = 500;        // 2 starts per second
const MAX_TRIES = 3;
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

async function readCache(key: string): Promise<CacheEntry | null> {
  try { return JSON.parse(await readFile(cachePath(key), "utf8")); } catch { return null; }
}

async function writeCache(key: string, entry: CacheEntry) {
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(cachePath(key), JSON.stringify(entry, null, 1));
}

// ---------- rate-limited queue ----------

let nextSlot = 0;
/** Resolves when this caller may start a request: starts are spaced MIN_GAP_MS apart. */
function slot(): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + MIN_GAP_MS;
  return new Promise((r) => setTimeout(r, at - now));
}
/** After a 429, hold every queued start until the server says we may go again. */
function holdUntil(t: number) { nextSlot = Math.max(nextSlot, t); }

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

export function draw(o: DrawOptions): Promise<DrawResult> {
  if (!o.request?.trim()) return Promise.reject(new F13Error("Empty drawing request", 400, "bad_request"));
  const bodyJson = JSON.stringify(requestBody(o));
  const key = cacheKey(bodyJson);
  // The same request twice at once makes one F13 call.
  const running = inflight.get(key);
  if (running) return running;
  const p = drawUncached(bodyJson, key).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function drawUncached(bodyJson: string, key: string): Promise<DrawResult> {
  const t0 = Date.now();
  const hit = await readCache(key);
  if (hit) return { svg: hit.svg, png: hit.png, cached: true, ms: Date.now() - t0, key };
  if (process.env.CACHE_ONLY === "1") {
    throw new F13Error("CACHE_ONLY=1 and this request is not in cache/", 503, "cache_miss");
  }

  const apiKey = process.env.ESPRESSO_API_KEY;
  if (!apiKey) throw new F13Error("ESPRESSO_API_KEY is not set in .env", 500, "no_key");

  let last: F13Error | null = null;
  for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
    await slot();
    const started = Date.now();
    let r: RawResponse;
    try {
      r = await post(F13_URL, bodyJson, { Authorization: `Bearer ${apiKey}` });
    } catch (e) {
      last = e instanceof F13Error ? e : new F13Error(`F13 unreachable: ${(e as Error).message}`, 502, "network");
      console.warn(`[f13] try ${attempt}: ${last.message}`);
      continue;
    }
    const ms = Date.now() - started;

    if (r.status === 200) {
      const j = JSON.parse(r.text);
      const svg: string | undefined = j.choices?.[0]?.message?.content;
      if (!svg || !svg.includes("<svg")) throw new F13Error("F13 answered without an SVG", 502, "no_svg");
      const png: string | undefined = j.generated_image?.image?.b64_json;
      await writeCache(key, { body: JSON.parse(bodyJson), svg, png, ms, savedAt: new Date().toISOString() });
      console.log(`[f13] ${key.slice(0, 8)} drawn in ${ms} ms (try ${attempt})`);
      return { svg, png, cached: false, ms, key };
    }

    last = errorOf(r);
    console.warn(`[f13] try ${attempt}: ${r.status} ${last.code ?? ""} ${last.message}`);
    if (r.status === 429) {
      const after = Number(r.headers["retry-after"]);
      holdUntil(Date.now() + (Number.isFinite(after) && after > 0 ? after * 1000 : 1000));
      continue;
    }
    if (r.status === 502 || r.status === 504) {
      await new Promise((res) => setTimeout(res, 1000 * attempt));
      continue;
    }
    throw last;                 // 4xx and anything else: no retry
  }
  throw last ?? new F13Error("F13 failed", 502);
}
