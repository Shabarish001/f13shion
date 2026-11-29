// Per-visitor limit on the paid AI calls, for a public deployment: a stranger with the link can't use up the F13,
// Gemini and Gradium credits. On with RATE_LIMIT=<calls per 10 minutes per visitor> (render.yaml sets it); off
// locally. Counts POSTs only (every AI call is a POST); health, status and the app's files are free.
import type { Request, Response, NextFunction } from "express";

const WINDOW_MS = 10 * 60_000;
const hits = new Map<string, number[]>();

export function rateLimit() {
  const max = Number(process.env.RATE_LIMIT ?? 0);
  return (req: Request, res: Response, next: NextFunction) => {
    if (!max || req.method !== "POST") return next();
    const now = Date.now();
    const who = req.ip ?? "?";
    const recent = (hits.get(who) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= max) {
      const wait = Math.ceil((WINDOW_MS - (now - recent[0])) / 60_000);
      res.status(429).json({ error: `Too many requests from this device. Try again in ${wait} min.` });
      return;
    }
    recent.push(now);
    hits.set(who, recent);
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > WINDOW_MS) hits.delete(k);
    next();
  };
}
