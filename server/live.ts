// f13shion live relay: a review room. The client's phone sees the garment on the designer's screen, asks for changes
// and votes between variants; the designer decides. This is NOT the app's API server: it holds no key, calls no
// service, reads no file of the project and keeps one .glb and a few short lists in memory.
//
//   127.0.0.1:8799  the only thing the tunnel shows the world: GET /live/version, GET /live/garment.glb,
//                   POST /live/suggest (a change request; it only waits in a list), POST /live/vote and
//                   GET /live/option/<vote>/<n> (the picture of an option)
//   127.0.0.1:8798  this laptop only, never tunnelled: POST /live/garment (the app sends the garment), GET /live/version,
//                   GET /live/suggestions, POST /live/suggestions/done (skipped), POST /live/changes (approved and
//                   applied), POST /live/poll, /live/poll/add (a vote given in person) and /live/poll/end
//
// Two ports on purpose: whatever arrives through the tunnel also comes from 127.0.0.1, so the way to be sure a
// stranger cannot upload is to have no upload on the port the tunnel points at.
//
//   npm run live                  relay + Cloudflare quick tunnel; its address is published in docs/ar/live.json
//   LIVE_PUBLISH=0 npm run live   relay + tunnel, nothing committed
//   LIVE_TUNNEL=0 npm run live    this laptop only: no tunnel, nothing committed
// Stop with Ctrl+C (or type q and Enter): live.json goes back to { url: null }.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PUBLIC_PORT = Number(process.env.LIVE_PORT ?? 8799);
const UPLOAD_PORT = Number(process.env.LIVE_UPLOAD_PORT ?? 8798);
const MAX_BYTES = 15 * 1024 * 1024;
const PAGES_ORIGIN = "https://shabarish001.github.io";
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

let garment: { version: string; bytes: Buffer; gzipped: Buffer; updatedAt: string; design: string | null } | null = null;
const zip = promisify(gzip);

function answer(res: ServerResponse, status: number, body?: string | Buffer, headers: Record<string, string> = {}) {
  res.writeHead(status, { "X-Content-Type-Options": "nosniff", "Content-Type": "text/plain; charset=utf-8", ...headers });
  res.end(body);
}
const json = (res: ServerResponse, value: unknown) =>
  answer(res, 200, JSON.stringify(value), { "Content-Type": "application/json", "Cache-Control": "no-store" });
const versionInfo = () => ({
  version: garment?.version ?? null, bytes: garment?.bytes.length ?? 0, updatedAt: garment?.updatedAt ?? null,
  design: garment?.design ?? null,      // the latest drawing from a client that is on the garment
  suggest: true,                        // the page shows its request box
  poll,                                 // the vote on screen (or the last one), with its counts
  votes: allVotes,                      // all votes since this relay started
  approved,                             // all changes approved since this relay started
  changes: changes.slice(-8).reverse(), // the latest of them, newest first
  viewers: viewers(),                   // phones that asked in the last 10 seconds
});
const pathOf = (req: IncomingMessage) => (req.url ?? "").split("?")[0];
const mayRead = (origin: string) => origin === PAGES_ORIGIN || LOCAL_ORIGIN.test(origin);

/** A small request body, or null when it is larger than the limit (the rest is read and dropped). */
function readBody(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    if (Number(req.headers["content-length"] ?? 0) > limit) { req.resume(); return resolve(null); }
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) { chunks.length = 0; resolve(null); } else chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

// ---------- change requests and votes: kept in memory; no key, no call to anyone ----------

const GAP_MS = Number(process.env.LIVE_SUGGEST_SECONDS ?? 5) * 1000;     // one request per phone in this time
// A whole room shares one address on the venue wifi, so the pause is per phone; this caps what one address can send.
const PER_MINUTE = Number(process.env.LIVE_SUGGEST_PER_MINUTE ?? 60);
const recently = new Map<string, number[]>();   // address -> when it sent, the last minute
/** The random name a phone gives itself. */
const PHONE = /^[A-Za-z0-9-]{8,64}$/;
const QUEUE_MAX = 50;
const TEXT_MAX = 60;
const VOTERS_MAX = 5000;
const PER_ADDRESS = Number(process.env.LIVE_VOTES_PER_ADDRESS ?? 300);   // a whole room can share one address
const waiting: { id: string; text: string; at: string }[] = [];
const lastFrom = new Map<string, number>();
let asked = 0;

// who is looking: the page names itself when it asks for the version; no name, not counted
const seen = new Map<string, number>();
const SEEN_MS = 10_000;
function viewers(): number {
  const old = Date.now() - SEEN_MS;
  for (const [id, at] of seen) if (at < old) seen.delete(id);
  return seen.size;
}
/** Pictures of the options of the vote on screen. */
let pictures: ({ type: string; bytes: Buffer } | null)[] = [];

const changes: { text: string; at: string }[] = [];                      // approved and applied by the designer
let approved = 0;

let poll: { id: string; options: string[]; images: (string | null)[]; votes: number[]; open: boolean; winner: number | null } | null = null;
const voted = new Map<string, number>();         // phone -> its option, this vote
const votesFrom = new Map<string, number>();     // address -> votes, this vote
let polls = 0, allVotes = 0;

// A first net only: nothing reaches the garment without the presenter's approval. English, German, Spanish.
const BANNED_WORDS = new Set(("ass arse cock dick fag rape raped sex cum tit tits nazi nazis hitler kkk swastika retard twat " +
  "ficken fick gefickt neger nutte hure huren kacke pimmel titten mongo " +
  "culo polla coño verga zorra pene teta tetas violacion subnormal").split(" "));
const BANNED_STEMS = ("fuck motherfuck shit bullshit bitch cunt nigg fagg whore slut porn dildo penis vagina blowjob handjob rapist asshole bastard wank jizz pussy " +
  "arsch scheiss wichs fotze hurensohn schlampe schwuchtel hakenkreuz ficker " +
  "mierda puta puto pendej cabron chinga maricon joder follar mamada gilipoll hijueput").split(" ");
const LOOKALIKE: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s" };

function offensive(text: string): boolean {
  const plain = text.toLowerCase().replace(/ñ/g, "\u0001").normalize("NFD").replace(/\p{M}/gu, "").replace(/\u0001/g, "ñ")
    .replace(/ß/g, "ss").replace(/[013457@$]/g, (c) => LOOKALIKE[c]);
  const words = plain.split(/[^a-zñ]+/).filter(Boolean);
  // letters spelled apart ("f u c k") are read together, and stretched ones ("fuuuck") shortened
  const spelled = plain.match(/(?<![a-zñ])(?:[a-zñ][^a-zñ]+){2,}[a-zñ](?![a-zñ])/g)?.map((m) => m.replace(/[^a-zñ]/g, "")) ?? [];
  const rude = (w: string, inside: boolean) => [w, w.replace(/(.)\1{2,}/g, "$1"), w.replace(/(.)\1{2,}/g, "$1$1")]
    .some((v) => BANNED_WORDS.has(v) || BANNED_STEMS.some((stem) => (inside ? v.includes(stem) : v.startsWith(stem))));
  // among letters spelled apart a one-letter word may come first ("a f u c k"): a stem counts anywhere in them
  return words.some((w) => rude(w, false)) || spelled.some((w) => rude(w, true));
}

/** One line of plain text: no control or invisible characters, single spaces. */
const tidy = (text: string) => text.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim();

/** Cloudflare names the visitor; it overwrites whatever a visitor claims. */
const senderOf = (req: IncomingMessage) => String(req.headers["cf-connecting-ip"] ?? req.socket.remoteAddress ?? "?");

const reply = (res: ServerResponse, status: number, value: Record<string, unknown>, headers: Record<string, string> = {}) =>
  answer(res, status, JSON.stringify(value), { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });

/** A small JSON object from a visitor, or null when the answer has been given already. */
async function visitorJson(req: IncomingMessage, res: ServerResponse): Promise<Record<string, unknown> | null> {
  const origin = req.headers.origin;
  if (origin && !mayRead(origin)) { answer(res, 403, "Not from this page"); return null; }
  if (req.method === "OPTIONS") {
    answer(res, 204, undefined, { "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" });
    return null;
  }
  if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) { reply(res, 415, { error: "json" }); return null; }
  const body = await readBody(req, 1024);
  if (!body) { reply(res, 413, { error: "too long" }); return null; }
  try {
    const j: unknown = JSON.parse(body.toString("utf8"));
    if (j && typeof j === "object") return j as Record<string, unknown>;
  } catch { /* answered below */ }
  reply(res, 400, { error: "json" });
  return null;
}

async function suggest(req: IncomingMessage, res: ServerResponse) {
  const j = await visitorJson(req, res);
  if (!j) return;
  const text = typeof j.text === "string" ? tidy(j.text) : "";
  if (!text || [...text].length > TEXT_MAX) return reply(res, 400, { error: `send text (1-${TEXT_MAX} characters)` });
  if (offensive(text)) return reply(res, 422, { error: "words" });
  // per phone; a page that gives no name is known by its address
  const address = senderOf(req), sender = typeof j.voter === "string" && PHONE.test(j.voter) ? `phone ${j.voter}` : address;
  const now = Date.now(), wait = (lastFrom.get(sender) ?? 0) + GAP_MS - now;
  if (wait > 0) return reply(res, 429, { error: "wait", seconds: Math.ceil(wait / 1000) }, { "Retry-After": String(Math.ceil(wait / 1000)) });
  const lately = (recently.get(address) ?? []).filter((t) => now - t < 60_000);
  if (waiting.length >= QUEUE_MAX || lately.length >= PER_MINUTE) return reply(res, 429, { error: "full" }, { "Retry-After": "60" });
  if (lastFrom.size > 5000) lastFrom.clear();
  if (recently.size > 5000) recently.clear();
  lastFrom.set(sender, now);
  recently.set(address, [...lately, now]);
  waiting.push({ id: `r${now.toString(36)}-${++asked}`, text, at: new Date(now).toISOString() });
  console.log(`[live] a client asks: "${text}" (${waiting.length} waiting)`);
  reply(res, 201, { ok: true, seconds: GAP_MS / 1000 });
}

/** One vote per phone: the page sends a random name it keeps; a limit per address stops a script. */
async function vote(req: IncomingMessage, res: ServerResponse) {
  const j = await visitorJson(req, res);
  if (!j) return;
  const { poll: id, option, voter } = j;
  if (typeof voter !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(voter)) return reply(res, 400, { error: "voter" });
  if (!poll || !poll.open || id !== poll.id) return reply(res, 410, { error: "closed" });
  if (typeof option !== "number" || !Number.isInteger(option) || option < 0 || option >= poll.options.length) return reply(res, 400, { error: "option" });
  const had = voted.get(voter);
  if (had !== undefined) return reply(res, 409, { error: "voted", option: had });
  const sender = senderOf(req), from = votesFrom.get(sender) ?? 0;
  if (from >= PER_ADDRESS || voted.size >= VOTERS_MAX) return reply(res, 429, { error: "full" });
  voted.set(voter, option);
  votesFrom.set(sender, from + 1);
  poll.votes[option]++;
  allVotes++;
  console.log(`[live] vote for "${poll.options[option]}" (${poll.votes.join(" : ")})`);
  reply(res, 201, { ok: true, option, poll });
}

// ---------- the public side: read, ask, vote ----------

function publicSide(req: IncomingMessage, res: ServerResponse) {
  const path = pathOf(req), method = req.method ?? "";
  const taking = path === "/live/suggest" ? suggest : path === "/live/vote" ? vote : null;
  const asking = taking && (method === "POST" || method === "OPTIONS") ? taking : null;
  const option = /^\/live\/option\/([a-z0-9-]+)\/([0-5])$/.exec(path);
  const reading = (path === "/live/version" || path === "/live/garment.glb" || !!option) && ["GET", "HEAD", "OPTIONS"].includes(method);
  if (!asking && !reading) return answer(res, 404, "Not found");
  const origin = req.headers.origin;
  res.setHeader("Vary", "Origin, Accept-Encoding");
  if (origin && mayRead(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Expose-Headers", "ETag");
  }
  if (asking) return void asking(req, res).catch((e) => { console.error("[live] request failed", e); if (!res.writableEnded) answer(res, 500, "Failed"); });
  if (method === "OPTIONS") return answer(res, 204, undefined, { "Access-Control-Allow-Methods": "GET, HEAD", "Access-Control-Allow-Headers": "If-None-Match" });
  if (path === "/live/version") {
    const name = new URL(req.url ?? "", "http://x").searchParams.get("c");
    if (name && /^[A-Za-z0-9-]{8,64}$/.test(name) && (seen.size < VOTERS_MAX || seen.has(name))) seen.set(name, Date.now());
    return json(res, versionInfo());
  }
  if (option) {
    const picture = poll?.id === option[1] ? pictures[Number(option[2])] : null;
    if (!picture) return answer(res, 404, "No picture", { "Cache-Control": "no-store" });
    // a drawing is only ever a picture: opened on its own, nothing in it may run
    return answer(res, 200, method === "HEAD" ? undefined : picture.bytes, {
      "Content-Type": picture.type, "Cache-Control": "max-age=3600",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    });
  }
  if (!garment) return answer(res, 404, "No garment yet", { "Cache-Control": "no-store" });
  const small = /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
  const etag = `"${garment.version}${small ? "-gz" : ""}"`;
  const headers: Record<string, string> = { ETag: etag, "Cache-Control": "no-cache", "Content-Type": "model/gltf-binary" };
  if (req.headers["if-none-match"] === etag) return answer(res, 304, undefined, headers);
  const body = small ? garment.gzipped : garment.bytes;
  if (small) headers["Content-Encoding"] = "gzip";
  headers["Content-Length"] = String(body.length);
  answer(res, 200, method === "HEAD" ? undefined : body, headers);
}

// ---------- this laptop's side: the app sends the garment, the designer decides ----------

const line = (value: unknown) => (typeof value === "string" ? [...tidy(value)].slice(0, TEXT_MAX).join("") : "");
const drop = (id: unknown) => {
  const at = waiting.findIndex((r) => r.id === id);
  if (at >= 0) waiting.splice(at, 1);
};

/** A data URL of a small picture, or null. */
function pictureOf(url: unknown): { type: string; bytes: Buffer } | null {
  const m = typeof url === "string" ? /^data:(image\/(?:svg\+xml|png|jpeg|webp))(?:;charset=[\w-]+)?(;base64)?,(.*)$/s.exec(url) : null;
  if (!m || m[3].length > 400_000) return null;
  try {
    return { type: m[1], bytes: m[2] ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3]), "utf8") };
  } catch { return null; }
}

/** What the app may tell the relay; each returns why it cannot be done, or nothing. */
const decisions: Record<string, (j: Record<string, unknown>) => string | void> = {
  "/live/suggestions/done": ({ id }) => drop(id),                       // skipped
  "/live/changes": ({ id, text }) => {                                  // approved, and on the garment
    const change = line(text);
    if (!change) return "Send { text }";
    drop(id);
    changes.push({ text: change, at: new Date().toISOString() });
    if (changes.length > 50) changes.shift();
    approved++;
    console.log(`[live] approved: "${change}"`);
  },
  "/live/poll": ({ options, votes }) => {
    const given = (Array.isArray(options) ? options : []).map((o) => (typeof o === "string" ? { text: o } : Object(o) as { text?: unknown; image?: unknown }))
      .map((o) => ({ text: line(o.text), picture: pictureOf((o as { image?: unknown }).image) })).filter((o) => o.text);
    const list = given.map((o) => o.text);
    if (list.length < 2 || list.length > 6) return "Send { options } with 2 to 6 texts";
    const had = list.map((_, i) => { const n = Array.isArray(votes) ? Number(votes[i]) : 0; return Number.isInteger(n) && n > 0 && n < 100_000 ? n : 0; });
    const id = `v${Date.now().toString(36)}-${++polls}`;
    pictures = given.map((o) => o.picture);
    poll = { id, options: list, images: pictures.map((p, i) => (p ? `/live/option/${id}/${i}` : null)), votes: had, open: true, winner: null };
    allVotes += had.reduce((a, b) => a + b, 0);
    voted.clear();
    votesFrom.clear();
    console.log(`[live] vote: ${list.map((o) => `"${o}"`).join(" or ")}`);
  },
  "/live/poll/add": ({ id, option }) => {                              // a show of hands, counted by the designer
    if (!poll || !poll.open || id !== poll.id) return "That vote is closed";
    if (typeof option !== "number" || poll.votes[option] === undefined) return "Send { option }";
    poll.votes[option]++;
    allVotes++;
  },
  "/live/poll/end": ({ id, winner }) => {
    if (!poll || id !== poll.id) return "That vote is gone";
    poll.open = false;
    if (typeof winner === "number" && poll.options[winner] !== undefined) poll.winner = winner;
  },
};

function uploadSide(req: IncomingMessage, res: ServerResponse) {
  const from = req.socket.remoteAddress ?? "", host = req.headers.host ?? "", origin = req.headers.origin;
  const local = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(from)
    && (host === `127.0.0.1:${UPLOAD_PORT}` || host === `localhost:${UPLOAD_PORT}`)     // no DNS rebinding
    && (!origin || LOCAL_ORIGIN.test(origin))                                             // no other web page
    && !Object.keys(req.headers).some((h) => h.startsWith("cf-"));                        // never through a tunnel
  if (!local) return answer(res, 403, "Only the app on this laptop");
  if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
  const path = pathOf(req);
  if (req.method === "OPTIONS") return answer(res, 204, undefined, { "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type, X-Design" });
  if (req.method === "GET" && path === "/live/version") return json(res, versionInfo());
  if (req.method === "GET" && path === "/live/suggestions") return json(res, { waiting });
  const decision = req.method === "POST" ? decisions[path] : undefined;
  if (decision) {
    if (req.headers["content-type"] !== "application/json") return answer(res, 415, "Send JSON");
    return void readBody(req, path === "/live/poll" ? 3_000_000 : 2048).then((body) => {
      let j: Record<string, unknown>;
      try { j = Object(JSON.parse(String(body))) as Record<string, unknown>; } catch { return answer(res, 400, "Send JSON"); }
      const problem = decision(j);
      if (problem) return answer(res, 400, problem);
      json(res, { waiting, ...versionInfo() });
    });
  }
  if (req.method !== "POST" || path !== "/live/garment") return answer(res, 404, "Not found");
  // a type a web page cannot send without asking first (CORS preflight)
  if (req.headers["content-type"] !== "model/gltf-binary") return answer(res, 415, "Send a .glb as model/gltf-binary");
  const tooBig = () => { answer(res, 413, "Larger than 15 MB"); req.resume(); };       // the rest is read and dropped
  if (Number(req.headers["content-length"] ?? 0) > MAX_BYTES) return tooBig();
  const chunks: Buffer[] = [];
  let size = 0;
  req.on("data", (chunk: Buffer) => {
    if (res.writableEnded) return;
    size += chunk.length;
    if (size > MAX_BYTES) { chunks.length = 0; return tooBig(); }
    chunks.push(chunk);
  });
  req.on("end", () => void (async () => {
    if (res.writableEnded) return;
    const bytes = Buffer.concat(chunks);
    if (bytes.length < 20 || bytes.toString("latin1", 0, 4) !== "glTF" || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length)
      return answer(res, 400, "Not a .glb");
    const version = createHash("sha1").update(bytes).digest("hex").slice(0, 16);
    let design: string | null = null;
    try { design = tidy(decodeURIComponent(String(req.headers["x-design"] ?? ""))).slice(0, TEXT_MAX) || null; } catch { /* not encoded text */ }
    garment = { version, bytes, gzipped: await zip(bytes), updatedAt: new Date().toISOString(), design };
    console.log(`[live] garment ${version}: ${(bytes.length / 1e6).toFixed(1)} MB (${(garment.gzipped.length / 1e6).toFixed(1)} MB to each phone)`);
    json(res, versionInfo());
  })().catch((e) => { console.error("[live] upload failed", e); if (!res.writableEnded) answer(res, 500, "Upload failed"); }));
}

// ---------- the tunnel, and telling the page where it is ----------

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FILE = "docs/ar/live.json";

function git(args: string[], opts: { input?: string; env?: Record<string, string> } = {}): string {
  return execFileSync("git", args, {
    cwd: ROOT, input: opts.input, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...opts.env }, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 30_000,
  }).trim();
}

/**
 * Puts live.json on main. The commit is built on top of the freshly fetched main and holds that one file, so
 * nothing else in this folder (changed files, unpushed commits) can travel with it, and no code is pulled into
 * the running app in the middle of the show.
 */
function publish(url: string | null) {
  const text = JSON.stringify({ url, startedAt: url ? new Date().toISOString() : null }) + "\n";
  for (let attempt = 1; ; attempt++) {
    const dir = mkdtempSync(join(tmpdir(), "f13live-"));
    try {
      git(["fetch", "-q", "origin", "main"]);
      const parent = git(["rev-parse", "FETCH_HEAD"]);
      const env = { GIT_INDEX_FILE: join(dir, "index") };
      git(["read-tree", parent], { env });
      git(["update-index", "--add", "--cacheinfo", `100644,${git(["hash-object", "-w", "--stdin"], { input: text })},${FILE}`], { env });
      const tree = git(["write-tree"], { env });
      if (tree !== git(["rev-parse", `${parent}^{tree}`])) {
        const commit = git(["commit-tree", tree, "-p", parent, "-m", url ? "Live QR: tunnel open" : "Live QR: tunnel closed"]);
        git(["push", "-q", "origin", `${commit}:refs/heads/main`]);
        // keep this folder in step when that moves nothing but live.json
        if (git(["rev-parse", "HEAD"]) === parent) { try { git(["merge", "-q", "--ff-only", commit]); } catch { /* local edits: left as they are */ } }
      }
      return;
    } catch (e) {
      if (attempt >= 3) throw e;
      console.warn(`[live] publishing failed, trying again: ${(e as { stderr?: string }).stderr?.trim() || e}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

function cloudflaredPath(): string {
  const found = [
    process.env.CLOUDFLARED,
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "cloudflared", "cloudflared.exe"),     // the portable release
    "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe",
    "C:\\Program Files\\cloudflared\\cloudflared.exe",
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Microsoft", "WinGet", "Links", "cloudflared.exe"),
  ].find((p) => p && existsSync(p));
  return found || "cloudflared";
}

let tunnel: ChildProcess | null = null;
let published = false;
let closing = false;

function close(code = 0) {
  if (closing) return;
  closing = true;
  tunnel?.kill();
  if (published) {
    console.log("[live] closing: telling the page (a few seconds, do not close this window)…");
    try { publish(null); console.log("[live] live.json published: off"); }
    catch (e) { console.error("[live] could not publish the closing; the page falls back to the gallery by itself", e); code = 1; }
  }
  process.exit(code);
}

async function openTunnel() {
  // a Cloudflare config file can send a tunnel to other services on this laptop: refuse to run with one
  const config = ["config.yml", "config.yaml"].map((f) => join(homedir(), ".cloudflared", f)).find(existsSync);
  if (config) { console.error(`[live] found ${config}: move it away first, the tunnel must point only at this relay`); return close(1); }
  const child = spawn(cloudflaredPath(), ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${PUBLIC_PORT}`], { stdio: ["ignore", "pipe", "pipe"] });
  tunnel = child;
  child.on("error", (e) => { console.error(`[live] cloudflared did not start (${e.message}). Install it with: winget install --id Cloudflare.cloudflared -e`); close(1); });
  child.on("exit", (c) => { if (!closing) { console.error(`[live] the tunnel closed (code ${c})`); close(1); } });
  const url = await new Promise<string>((resolve) => {
    let seen = "";
    const slow = setTimeout(() => console.warn("[live] still waiting for the tunnel's address. Last words of cloudflared:\n" + seen.slice(-800)), 20_000);
    const read = (chunk: Buffer) => {
      seen = (seen + chunk.toString()).slice(-4000);
      const m = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(seen);
      if (!m) return;
      clearTimeout(slow);
      resolve(m[0]);
    };
    child.stdout!.on("data", read);
    child.stderr!.on("data", read);
  });
  console.log(`[live] tunnel: ${url}`);
  let reachable = false;
  for (let i = 0; i < 20 && !reachable && !closing; i++) {
    await new Promise((r) => setTimeout(r, 3000));     // a new name needs a moment before anyone can look it up
    reachable = await fetch(`${url}/live/version`, { signal: AbortSignal.timeout(4000) }).then((r) => r.ok, () => false);
  }
  console.log(reachable ? "[live] the tunnel answers" : "[live] this laptop cannot reach the tunnel yet (phones may still do)");
  if (process.env.LIVE_PUBLISH === "0") return console.log("[live] LIVE_PUBLISH=0: live.json is not published");
  try {
    published = true;
    publish(url);
    console.log("[live] live.json published; GitHub Pages shows it in 1-2 minutes. Now switch on «Live to phones».");
  } catch (e) {
    published = false;
    console.error("[live] could not publish live.json", (e as { stderr?: string }).stderr ?? e);
  }
}

function listen(handler: typeof publicSide, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const server = createServer(handler);
    server.once("error", (e: NodeJS.ErrnoException) => reject(e.code === "EADDRINUSE" ? new Error(`port ${port} is in use: is another npm run live still open?`) : e));
    server.listen(port, "127.0.0.1", resolve);
  });
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const) process.on(signal, () => close());
process.stdin.on("data", (d) => { if (d.toString().trim().toLowerCase() === "q") close(); });
process.stdin.on("error", () => {});

try {
  await listen(publicSide, PUBLIC_PORT);
  await listen(uploadSide, UPLOAD_PORT);
  console.log(`[live] the app sends to http://127.0.0.1:${UPLOAD_PORT} · phones read from port ${PUBLIC_PORT}`);
  if (process.env.LIVE_TUNNEL === "0") console.log("[live] LIVE_TUNNEL=0: this laptop only");
  else await openTunnel();
} catch (e) {
  console.error(`[live] ${(e as Error).message}`);
  close(1);
}
