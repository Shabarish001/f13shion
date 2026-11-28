// Live key check: does the F13 (Espresso) key, and the Gemini key, really work right now? Not just "is the env var set".
// One tiny real call each at server start, then every 5 minutes. /api/health reports the result, the Glass header
// shows it as a pill, so a dead key or a dead network shows up before the demo, not during it.
//   ok          the service answered and accepted the key
//   missing     no key configured
//   rejected    the service refused the key (401/403, or Gemini's "API key" 400)
//   unreachable no answer (offline, DNS, proxy down, timeout)
//   error       it answered with something else (5xx...)
//   checking    first check still running
import { F13_URL } from "./f13.ts";
import { geminiConfigured, geminiFetch, GeminiError, MODELS } from "./ai.ts";

export type KeyState = "ok" | "missing" | "rejected" | "unreachable" | "error" | "checking";
export interface LiveState { espresso: KeyState; gemini: KeyState; checkedAt: string | null; detail: Record<string, string> }

const state: LiveState = { espresso: "checking", gemini: "checking", checkedAt: null, detail: {} };
export const liveState = () => state;

const TIMEOUT_MS = 20_000;
const RECHECK_MS = 5 * 60_000;

async function checkEspresso(): Promise<[KeyState, string]> {
  const key = process.env.ESPRESSO_API_KEY;
  if (!key) return ["missing", "ESPRESSO_API_KEY is not set"];
  try {
    // A chart is F13's fastest kind of answer (~2 s). Not cached on purpose: this checks the key itself.
    const r = await fetch(F13_URL, {
      method: "POST", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: "espresso", messages: [{ role: "user", content: "a bar chart with one bar labelled ok" }] }),
    });
    if (r.status === 401 || r.status === 403) return ["rejected", `F13 answered ${r.status}`];
    // 422 (nothing drawable) and 429 (busy) still prove the key was accepted.
    if (r.ok || r.status === 422 || r.status === 429) return ["ok", `F13 answered ${r.status}`];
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
    }, { timeout: TIMEOUT_MS, maxRetries: 0 });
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
