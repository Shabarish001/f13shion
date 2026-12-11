// The one Tavily client (real-time web search, api.tavily.com). The factory pack uses it to find real fabric
// suppliers with prices and real garment factories, each with its source link (server/routes/research.ts).
// - key: TAVILY_API_KEY in .env, server-side only
// - cache/research-<sha1 of the request body>.json, served on a repeat; CACHE_ONLY=1 serves only from it
// - 20 s timeout; no retries (the user can press the button again)
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CACHE_DIR, trySave } from "./f13.ts";
import { providerFetch } from "./provider.ts";

export const TAVILY_URL = "https://api.tavily.com/search";
const TIMEOUT_MS = 20_000;

export interface SearchOptions {
  query: string;
  maxResults?: number;
  /** "advanced" reads deeper into each page (more snippets with prices), at 2 credits instead of 1. */
  depth?: "basic" | "advanced";
  /** Tavily's short written answer over the results. */
  answer?: boolean;
  excludeDomains?: string[];
}

export interface SearchHit { title: string; url: string; content: string; score: number }
export interface SearchResult { answer: string | null; results: SearchHit[]; cached: boolean; ms: number }

export class TavilyError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "TavilyError";
  }
}

export const tavilyConfigured = () => Boolean(process.env.TAVILY_API_KEY);

interface CacheEntry { body: unknown; answer: string | null; results: SearchHit[]; ms: number; savedAt: string }

export async function search(o: SearchOptions): Promise<SearchResult> {
  const t0 = Date.now();
  const body = {
    query: o.query,
    search_depth: o.depth ?? "basic",
    max_results: o.maxResults ?? 6,
    include_answer: o.answer ? "basic" : false,
    ...(o.excludeDomains?.length ? { exclude_domains: o.excludeDomains } : {}),
  };
  const json = JSON.stringify(body);
  const key = createHash("sha1").update(json).digest("hex");
  const file = path.join(CACHE_DIR, `research-${key}.json`);

  try {
    const hit = JSON.parse(await readFile(file, "utf8")) as CacheEntry;
    return { answer: hit.answer, results: hit.results, cached: true, ms: Date.now() - t0 };
  } catch { /* miss */ }

  if (process.env.CACHE_ONLY === "1") throw new TavilyError("This search is not saved for demo mode (CACHE_ONLY=1).", 404);
  if (!tavilyConfigured()) throw new TavilyError("No Tavily key: put TAVILY_API_KEY=... in .env.", 503);

  let res: Response;
  try {
    res = await providerFetch("tavily", TAVILY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.TAVILY_API_KEY}` },
      body: json,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }, { maxRetries: 0 });
  } catch (e) {
    const timedOut = (e as Error).name === "TimeoutError";
    throw new TavilyError(timedOut ? "Tavily took longer than 20 s." : `Can't reach Tavily: ${(e as Error).message}`, 504);
  }
  const j = await res.json().catch(() => ({})) as { answer?: unknown; results?: unknown; detail?: { error?: string } | string };
  if (!res.ok) {
    const detail = typeof j.detail === "string" ? j.detail : j.detail?.error;
    throw new TavilyError(`Tavily ${res.status}${detail ? `: ${detail}` : ""}`, res.status === 401 || res.status === 403 ? 502 : res.status);
  }

  const results: SearchHit[] = (Array.isArray(j.results) ? j.results : [])
    .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object")
    .map((r) => ({
      title: String(r.title ?? "").slice(0, 200),
      url: String(r.url ?? ""),
      content: String(r.content ?? "").slice(0, 600),
      score: Number(r.score ?? 0),
    }))
    .filter((r) => /^https?:\/\//.test(r.url));
  const answer = typeof j.answer === "string" && j.answer.trim() ? j.answer.trim() : null;
  const ms = Date.now() - t0;

  const entry: CacheEntry = { body, answer, results, ms, savedAt: new Date().toISOString() };
  await trySave(file, async () => { await mkdir(CACHE_DIR, { recursive: true }); await writeFile(file, JSON.stringify(entry, null, 2)); });
  return { answer, results, cached: false, ms };
}
