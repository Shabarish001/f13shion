// The one F13 Espresso client for the whole project. Every F13 call goes through draw().
// - queue: starts spaced 550 ms (F13 allows 2 per second per key); after a 429, ~1 per second for 30 s
// - retries: 429 waits Retry-After (up to 6 times); 502 generation_failed up to 6 more tries with backoff;
//   other 502, 504 and network errors at most 3 tries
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

export const F13_URL = "https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1/chat/completions";
export const CACHE_DIR = path.resolve(import.meta.dirname, "../cache");

const MIN_GAP_MS = 550;        // under 2 starts in any 1 s window (500 ms let a third slip in at the edge)
const MAX_TRIES = 3;           // for 504 / network errors
const MAX_FAILED = 6;          // 502 generation_failed ("The picture could not be made"): F13 under load, worth retrying
const MAX_429 = 6;             // 429s only delay a request; they get their own, larger budget
const SLOW_GAP_MS = 1100;      // after a 429: one start per ~second for a while
const SLOW_FOR_MS = 30_000;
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
  try { return { value: JSON.parse(await readFile(file, "utf8")).value as T, cached: true }; } catch { /* miss */ }
  const existing = inflightJson.get(file) as Promise<T> | undefined;
  if (existing) return { value: await existing, cached: true };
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

let nextSlot = 0;
/** Resolves when this caller may start a request: starts are spaced MIN_GAP_MS apart. */
let slowUntil = 0;
function slot(): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + (now < slowUntil ? SLOW_GAP_MS : MIN_GAP_MS);
  return new Promise((r) => setTimeout(r, at - now));
}
/** After a 429, hold every queued start until the server says we may go again. */
function holdUntil(t: number) { nextSlot = Math.max(nextSlot, t); slowUntil = Date.now() + SLOW_FOR_MS; }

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

export async function draw(o: DrawOptions): Promise<DrawResult> {
  if (!o.request?.trim()) throw new F13Error("Empty drawing request", 400, "bad_request");
  // A new design is drawn without the photo now (the photo costs F13 ~5-8 s more; the slider fetches it afterwards).
  // The saved demo answers were made with the photo: serve those for the plain request, png included.
  if (!o.photo) {
    const altKey = cacheKey(JSON.stringify(requestBody({ ...o, photo: true })));
    const alt = await readCache(altKey);
    if (alt) return { svg: alt.svg, png: alt.png, cached: true, ms: 0, key: altKey };
  }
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
  let rateLimited = 0;
  let genFailed = 0;
  for (let attempt = 1; attempt - rateLimited - genFailed <= MAX_TRIES && rateLimited <= MAX_429 && genFailed <= MAX_FAILED; attempt++) {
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
      let j: { choices?: { message?: { content?: string } }[]; generated_image?: { image?: { b64_json?: string } } };
      try {
        j = JSON.parse(r.text);
      } catch {
        noteDraw(502);
        throw new F13Error("F13 returned invalid JSON", 502, "bad_json");
      }
      const svg: string | undefined = j.choices?.[0]?.message?.content;
      if (!svg || !svg.includes("<svg")) {
        noteDraw(502);
        throw new F13Error("F13 answered without an SVG", 502, "no_svg");
      }
      const png: string | undefined = j.generated_image?.image?.b64_json;
      await writeCache(key, { body: JSON.parse(bodyJson), svg, png, ms, savedAt: new Date().toISOString() });
      noteDraw(200);
      console.log(`[f13] ${key.slice(0, 8)} drawn in ${ms} ms (try ${attempt})`);
      return { svg, png, cached: false, ms, key };
    }

    last = errorOf(r);
    console.warn(`[f13] try ${attempt}: ${r.status} ${last.code ?? ""} ${last.message}`);
    if (r.status === 429) {
      rateLimited++;
      const after = Number(r.headers["retry-after"]);
      holdUntil(Date.now() + (Number.isFinite(after) && after > 0 ? after * 1000 : 1000));
      continue;
    }
    if (r.status === 502 && last.code === "generation_failed") {
      genFailed++;
      await new Promise((res) => setTimeout(res, 2000 * genFailed));
      continue;
    }
    if (r.status === 502 || r.status === 504) {
      await new Promise((res) => setTimeout(res, 1000 * attempt));
      continue;
    }
    noteDraw(last.status);
    throw last;                 // 4xx and anything else: no retry
  }
  noteDraw(last?.status ?? 502);
  throw last ?? new F13Error("F13 failed", 502);
}
