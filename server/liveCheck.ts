// Live key check: does the F13 (Espresso) key, and the Gemini key, really work right now? Not just "is the env var set".
// F13: GET /models (the key check the API guide gives). Gemini: one tiny real call. Both at server start, then every 5 minutes. /api/health reports the result, the Glass header
// shows it as a pill, so a dead key or a dead network shows up before the demo, not during it.
//   ok          the service answered and accepted the key
//   missing     no key configured
//   rejected    the service refused the key (401/403, or Gemini's "API key" 400): expired or wrong
//   unreachable no answer (offline, DNS, proxy down, timeout)
//   error       it answered with something else (5xx...)
//   checking    first check still running
import { F13_URL } from "./f13.ts";
import { geminiConfigured, geminiFetch, GeminiError, MODELS } from "./ai.ts";
import { providerFetch } from "./provider.ts";

export type KeyState = "ok" | "missing" | "rejected" | "unreachable" | "error" | "checking";
/** Real drawings (POST /api/draw, /api/import): the key check proves the key, not that F13 draws today. */
export interface DrawState { failStreak: number; lastOkAt: string | null; lastFailAt: string | null; lastFailCode: number | null }
export interface LiveState { espresso: KeyState; gemini: KeyState; checkedAt: string | null; detail: Record<string, string>; draws: DrawState }

const state: LiveState = { espresso: "checking", gemini: "checking", checkedAt: null, detail: {},
  draws: { failStreak: 0, lastOkAt: null, lastFailAt: null, lastFailCode: null } };
export const liveState = () => state;

/** Record how a real drawing request ended (server/index.ts calls it when /api/draw or /api/import answers). */
export function noteDraw(status: number) {
  const d = state.draws, now = new Date().toISOString();
  if (status < 400) Object.assign(d, { failStreak: 0, lastOkAt: now });
  else if (status >= 500 || status === 429) Object.assign(d, { failStreak: d.failStreak + 1, lastFailAt: now, lastFailCode: status });
}

const TIMEOUT_MS = 20_000;
const RECHECK_MS = 5 * 60_000;

async function checkEspresso(): Promise<[KeyState, string]> {
  const key = process.env.ESPRESSO_API_KEY;
  if (!key) return ["missing", "ESPRESSO_API_KEY is not set"];
  try {
    // GET /models: the API's own key check. It uses no drawing capacity and answers in under a second.
    const r = await providerFetch("f13", F13_URL.replace(/chat\/completions$/, "models"), {
      signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Authorization: `Bearer ${key}` },
    }, { maxRetries: 0 });
    await r.body?.cancel();
    if (r.status === 401 || r.status === 403) return ["rejected", `F13 answered ${r.status}`];
    // 429 (busy) still proves the key was accepted.
    if (r.ok || r.status === 429) return ["ok", `F13 answered ${r.status}`];
    return ["error", `F13 answered ${r.status}`];
  } catch (e) {
    return ["unreachable", e instanceof Error ? `${e.name}: ${e.message}` : String(e)];
  }
}

async function checkGemini(): Promise<[KeyState, string]> {
  if (!geminiConfigured()) return ["missing", "no GEMINI_API_KEY and no key-injecting proxy"];
  try {
    await geminiFetch(`${MODELS.fast}:generateContent`, {
      contents: [{ role: "user", parts: [{ text: "Say ok." }] }],
      generationConfig: { maxOutputTokens: 4 },
    }, { timeout: TIMEOUT_MS, maxRetries: 0, task: "health" });
    return ["ok", "Gemini answered"];
  } catch (e) {
    if (e instanceof GeminiError) {
      if (e.status === 401 || e.status === 403 || /api key|authorization|credential/i.test(e.message)) return ["rejected", e.message];
      return ["error", e.message];
    }
    return ["unreachable", e instanceof Error ? `${e.name}: ${e.message}` : String(e)];
  }
}

export async function checkKeys(): Promise<LiveState> {
  const [[espresso, de], [gemini, dg]] = await Promise.all([checkEspresso(), checkGemini()]);
  Object.assign(state, { espresso, gemini, checkedAt: new Date().toISOString(), detail: { espresso: de, gemini: dg } });
  console.log(`[keys] F13 ${espresso} · Gemini ${gemini}${espresso !== "ok" ? ` (F13: ${de})` : ""}${gemini !== "ok" ? ` (Gemini: ${dg})` : ""}`);
  return state;
}

let started = false;
/** Check now and every 5 minutes. Never throws; never blocks the server start. */
export function startKeyChecks() {
  if (started || process.env.KEY_CHECK === "0") return;
  started = true;
  void checkKeys();
  setInterval(() => void checkKeys(), RECHECK_MS).unref();
}
