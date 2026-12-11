// Per-visitor limit on the paid AI calls, for a public deployment: a stranger with the link can't use up the F13,
// Gemini and Gradium credits. On with RATE_LIMIT=<calls per 10 minutes per visitor> (render.yaml sets it); off
// locally. Counts POSTs only (every AI call is a POST); health, status and the app's files are free.
import type { Request, Response, NextFunction } from "express";
import { envInt } from "./provider.ts";

const hits = new Map<string, number[]>();
let activePosts = 0;

/** Shared by HTTP POSTs and Live connection attempts. Bounded even under many different client addresses. */
export function visitorAllowance(who: string): { allowed: boolean; retryAfter: number } {
  const max = envInt("RATE_LIMIT", 0);
  if (!max) return { allowed: true, retryAfter: 0 };
  const window = envInt("RATE_LIMIT_WINDOW_MS", 10 * 60_000, 1, 86_400_000);
  const now = Date.now();
  // Only store timestamps still in this window; changing the window at runtime is not supported.
  for (const [key, values] of hits) if (now - values[values.length - 1] >= window) hits.delete(key);
  const recent = (hits.get(who) ?? []).filter(t => now - t < window);
  if (recent.length >= max) return { allowed: false, retryAfter: Math.max(1, Math.ceil((window - (now - recent[0])) / 1000)) };
  if (!hits.has(who) && hits.size >= envInt("RATE_LIMIT_MAX_CLIENTS", 5000, 1, 100_000)) return { allowed: false, retryAfter: Math.ceil(window / 1000) };
  recent.push(now); hits.set(who, recent);
  return { allowed: true, retryAfter: 0 };
}

export function rateLimit() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "POST") return next();
    const result = visitorAllowance(req.ip ?? "?");
    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfter));
      res.status(429).json({ error: `Too many requests from this device. Try again in ${Math.ceil(result.retryAfter / 60)} min.` });
      return;
    }
    // Admission happens before body parsing/cache preparation, so rejected work cannot accumulate there.
    // Do not create a second waiting queue in front of the bounded provider queues.
    if (activePosts >= envInt("API_MAX_CONCURRENT", 128, 1, 10_000)) {
      res.setHeader("Retry-After", "1");
      res.status(503).json({ error: "The server is busy. Try again shortly." });
      return;
    }
    activePosts++;
    let released = false;
    const release = () => { if (!released) { released = true; activePosts--; } };
    res.once("finish", release); res.once("close", release);
    next();
  };
}
