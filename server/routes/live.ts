// Gemini Live for hands-free Talk (Voice assistant subchat). UNTESTED AGAINST GOOGLE FROM THE CLOUD SESSION: the
// session's proxy doesn't pass WebSocket upgrades. Run `npx tsx --env-file=.env src/assistant/live-check.ts` on a
// laptop with the real key. Everything else (framing, mapping, relay, fallback) is tested against a local mock.
//
//   GET  /api/live/status   -> { live: true, model, ms } | { live: false, error }. One real attempt (open Live, wait
//                              for setupComplete, 2.5 s budget), cached 5 min if it worked, 60 s if not.
//   WS   /api/live          browser <-> this server <-> Gemini Live. The key stays here (x-goog-api-key).
//        browser -> server: binary = 16 kHz s16le mono mic PCM; JSON {type:"start", state, lang, voice?},
//                           {type:"toolResponse", responses:[{id,name,response}]}, {type:"note", text}
//        server -> browser: binary = 24 kHz s16le PCM of Live's voice; JSON {type:"ready", model, ms},
//                           {type:"heard"|"said", text}, {type:"interrupted"}, {type:"turnComplete"},
//                           {type:"toolCall", calls:[{id,name,args}]}, {type:"toolCancel", ids}
//        Close codes: 4000 Live unreachable at start, 4001 Live dropped mid-call. The browser falls back to the
//        standard chain (/api/talk) on any close that isn't its own.
// Models: AI_MODEL_LIVE (gemini-3.8-live), then AI_MODEL_LIVE_FALLBACK (gemini-3.1-flash-live-preview), then whatever
// else the API's model list (GET /v1beta/models) offers for bidiGenerateContent (native-audio first). Checked 29 Nov 2026:
// both names ARE in the list; the 404 on upgrade seen in the cloud session comes from its network proxy, which does not
// pass WebSocket upgrades (/root/.ccr/README.md). /api/live/status says so instead of blaming the model. LIVE_URL
// overrides the endpoint (tests point it at a mock). Voice: SAY_VOICE, the same as /api/say.
// Tools: the co-pilot's full set (src/voice/tools.ts, minus say: Live speaks for itself). The browser runs them through
// the same visible runner as typed and spoken commands (src/agent/runner.ts) and answers with the real results.
import { FOLLOWUP_RULES, LOOK_RULES } from "../../src/voice/context.ts";
import type http from "node:http";
import type { Duplex } from "node:stream";
import { Router } from "express";
import { GEMINI_BASE, geminiAuthHeaders, geminiConfigured, MISSING_KEY } from "../ai.ts";
import { ArgSchemas, TOOL_DEFS, type Call } from "../../src/voice/tools.ts";
import { acceptWs, connectWs, WsHandshakeError, type WsConn } from "./live-ws.ts";
import { GEMINI_SAY_VOICE, geminiVoiceOf } from "./say.ts";
import { allowedOrigin } from "../origins.ts";

export const LIVE_MODELS = [
  process.env.AI_MODEL_LIVE ?? "gemini-3.8-live",
  process.env.AI_MODEL_LIVE_FALLBACK ?? "gemini-3.1-flash-live-preview",
].filter((m, i, a) => m && a.indexOf(m) === i);

/** Live-capable models from the API's own list (cached), so a renamed model doesn't silently break Talk. */
let listed: { at: number; models: string[]; error?: string } | null = null;
export async function liveModelsFromApi(): Promise<{ models: string[]; error?: string }> {
  if (!geminiConfigured()) return { models: [], error: MISSING_KEY };
  const ttl = listed && !listed.error ? 30 * 60_000 : 30_000;
  if (listed && Date.now() - listed.at < ttl) return listed;
  try {
    const r = await fetch(`${GEMINI_BASE}/models?pageSize=200`, { headers: geminiAuthHeaders(), signal: AbortSignal.timeout(4000) });
    const j = (await r.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[]; error?: { message?: string } };
    const all = (j.models ?? []).filter((m) => m.supportedGenerationMethods?.includes("bidiGenerateContent")).map((m) => m.name.replace(/^models\//, ""));
    // conversation models only (not transcribe / translate / robotics / world models)
    const talk = all.filter((m) => /live|native-audio/.test(m) && !/transcribe|translate|robotics|thinking/.test(m));
    listed = { at: Date.now(), models: talk, error: r.ok ? undefined : j.error?.message ?? `HTTP ${r.status}` };
  } catch (e) {
    listed = { at: Date.now(), models: [], error: e instanceof Error ? e.message : String(e) };
  }
  return listed;
}
/** The models to try, in order: the configured ones (if the API lists them, or if the list is unavailable), then the rest. */
export async function liveModels(): Promise<string[]> {
  if (process.env.LIVE_URL) return LIVE_MODELS;   // mock
  const { models } = await liveModelsFromApi();
  if (!models.length) return LIVE_MODELS;
  const rank = (m: string) => (m.includes("native-audio-latest") ? 0 : m.includes("native-audio") ? 1 : 2);
  const rest = models.filter((m) => !LIVE_MODELS.includes(m)).sort((a, b) => rank(a) - rank(b));
  return [...LIVE_MODELS.filter((m) => models.includes(m)), ...rest].slice(0, 3);
}
const LIVE_URL = () => process.env.LIVE_URL ?? "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
const SETUP_MS = 5000;

// ---------------- pure mapping (unit-tested in src/assistant/live.check.ts) ----------------

/** The co-pilot's tools as Live function declarations. `say` is dropped: Live answers out loud by itself. */
export function liveTools() {
  return [{
    functionDeclarations: TOOL_DEFS.filter((t) => t.name !== "say" && t.name !== "reply").map((t) => ({
      name: t.name, description: t.description, parametersJsonSchema: t.parameters,
    })),
  }];
}

export function liveSystem(state: unknown, lang: string): string {
  return `You are the voice and the hands of f13shion, a fashion design app: a co-pilot that drives the app for the
user, visibly, like a person would. The user designs a garment by talking to you, in any language; answer in the
language they speak (last used: ${lang}). Keep every answer to one short sentence unless they ask for detail.
Screens: start, sketch (drawing, chat, versions, comments), pattern (2D pieces, size, measurements, photoreal image),
studio (3D: simulation, strain map, size compare, avatar, pose). To change or show anything, ALWAYS call the tools,
one per step, in order, several in one turn when they ask for several things ("make it size L and show me in 3D" =
set_size L + navigate studio + simulate on). "show me X" = navigate; "simulate" = simulate, not render. Before the
tools run, say the plan in a few words ("Size L, then the 3D."). Never claim anything you didn't do with a tool, and
only confirm what the tool results say happened.
After a tool result, confirm briefly what changed ("Sleeves red, size L."); if the result has an error or
notWired, say plainly what didn't work. new_design only when they describe a different garment from scratch.
Questions about the design ("what fabric is it?"): answer from the state below and the latest tool result. If the
request is unclear, ask one short question. Notes that start with "[app]" come from the app, not the user: say
them naturally and briefly.
Follow-ups refer to the last edit (yours in this call, or one in the design's "recent" list):
${FOLLOWUP_RULES}
${LOOK_RULES}
Current design: ${JSON.stringify(state ?? {})}`;
}

export function liveSetup(model: string, state: unknown, lang: string, voice = GEMINI_SAY_VOICE) {
  return {
    setup: {
      model: `models/${model}`,
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
      },
      systemInstruction: { parts: [{ text: liveSystem(state, lang) }] },
      tools: liveTools(),
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    },
  };
}

export type ToolCheck = { ok: true; call: Call & { id: string } } | { ok: false; id: string; name: string; error: string };

/** Validate one Live function call against the edit tools' zod schemas. */
export function checkToolCall(fc: { id?: string; name?: string; args?: unknown }): ToolCheck {
  const id = fc.id ?? "", name = fc.name ?? "";
  const schema = (ArgSchemas as Record<string, { safeParse(x: unknown): { success: boolean; data?: unknown; error?: { message: string } } }>)[name];
  if (!schema || name === "reply" || name === "say") return { ok: false, id, name, error: `Unknown tool ${name}.` };
  const parsed = schema.safeParse(fc.args ?? {});
  if (!parsed.success) return { ok: false, id, name, error: `Bad arguments for ${name}: ${parsed.error?.message.slice(0, 200)}` };
  return { ok: true, call: { id, name, args: parsed.data } as Call & { id: string } };
}

export type BrowserEvent =
  | { type: "audio"; pcm: Buffer }
  | { type: "heard" | "said"; text: string }
  | { type: "interrupted" } | { type: "turnComplete" } | { type: "goAway" }
  | { type: "toolCall"; calls: (Call & { id: string })[] }
  | { type: "toolCancel"; ids: string[] }
  | { type: "toolError"; responses: { id: string; name: string; response: { error: string } }[] };

/** One upstream Live message -> what the browser needs (and tool errors to answer upstream at once). */
export function fromLive(msg: any): BrowserEvent[] {
  const out: BrowserEvent[] = [];
  const sc = msg?.serverContent;
  if (sc) {
    for (const p of sc.modelTurn?.parts ?? []) {
      const d = p.inlineData;
      if (d?.data && /^audio\//.test(d.mimeType ?? "audio/pcm")) out.push({ type: "audio", pcm: Buffer.from(d.data, "base64") });
    }
    if (sc.inputTranscription?.text) out.push({ type: "heard", text: sc.inputTranscription.text });
    if (sc.outputTranscription?.text) out.push({ type: "said", text: sc.outputTranscription.text });
    if (sc.interrupted) out.push({ type: "interrupted" });
    if (sc.turnComplete) out.push({ type: "turnComplete" });
  }
  const fcs: any[] = msg?.toolCall?.functionCalls ?? [];
  if (fcs.length) {
    const checks = fcs.map(checkToolCall);
    const good = checks.filter((c): c is Extract<ToolCheck, { ok: true }> => c.ok).map((c) => c.call);
    const bad = checks.filter((c): c is Extract<ToolCheck, { ok: false }> => !c.ok);
    if (good.length) out.push({ type: "toolCall", calls: good });
    if (bad.length) out.push({ type: "toolError", responses: bad.map((b) => ({ id: b.id, name: b.name, response: { error: b.error } })) });
  }
  if (msg?.toolCallCancellation?.ids?.length) out.push({ type: "toolCancel", ids: msg.toolCallCancellation.ids });
  if (msg?.goAway) out.push({ type: "goAway" });
  return out;
}

/** Browser JSON -> upstream Live message (null = nothing to send). */
export function toLive(m: any): object | null {
  if (m?.type === "toolResponse" && Array.isArray(m.responses)) {
    return { toolResponse: { functionResponses: m.responses.map((r: any) => ({ id: String(r.id ?? ""), name: String(r.name ?? ""), response: r.response ?? {} })) } };
  }
  if (m?.type === "note" && typeof m.text === "string" && m.text.trim()) {
    return { clientContent: { turns: [{ role: "user", parts: [{ text: `[app] ${m.text.trim()}` }] }], turnComplete: true } };
  }
  return null;
}

export const audioIn = (pcm: Buffer) => ({ realtimeInput: { audio: { data: pcm.toString("base64"), mimeType: "audio/pcm;rate=16000" } } });

// ---------------- upstream ----------------

const parse = (data: Buffer) => { try { return JSON.parse(data.toString("utf8")); } catch { return null; } };

export interface Upstream { conn: WsConn; model: string; ms: number }

/** Open Live and wait for setupComplete, trying each model in turn. Rejects with every model's failure. */
export async function openLive(setupFor: (model: string) => object, budgetMs = SETUP_MS): Promise<Upstream> {
  if (!geminiConfigured() && !process.env.LIVE_URL) throw new Error(MISSING_KEY);
  const errors: string[] = [];
  const models = await liveModels();
  const deadline = Date.now() + budgetMs;
  let upgrade404 = 0;
  for (const model of models) {
    const left = deadline - Date.now();
    if (left < 300) { errors.push(`${model}: no time left`); break; }
    const stepBudget = Math.min(2000, left);
    const stepDeadline = Date.now() + stepBudget;
    const t0 = Date.now();
    try {
      const conn = await connectWs(LIVE_URL(), geminiAuthHeaders(), stepBudget);
      const ok = await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => { conn.close(1000, "setup timeout"); reject(new Error(`no setupComplete within ${stepBudget} ms`)); }, Math.max(200, stepDeadline - Date.now()));
        const onMsg = (data: Buffer) => {
          const j = parse(data);
          if (j?.setupComplete) { clearTimeout(timer); conn.off("message", onMsg); conn.off("close", onClose); resolve(); }
        };
        const onClose = (code: number, reason: string) => { clearTimeout(timer); reject(new Error(`closed ${code}${reason ? ` ${reason}` : ""}`)); };
        conn.on("message", onMsg);
        conn.on("close", onClose);
        conn.sendJson(setupFor(model));
      });
      void ok;
      return { conn, model, ms: Date.now() - t0 };
    } catch (e) {
      const msg = e instanceof WsHandshakeError ? `${e.message}${e.body ? ` (${e.body.replace(/\s+/g, " ").slice(0, 160)})` : ""}` : e instanceof Error ? e.message : String(e);
      errors.push(`${model}: ${msg}`);
      if (/upgrade answered 404/.test(msg)) upgrade404++;
    }
  }
  // Every model refused the WebSocket upgrade itself (before any model was named): the network, not the model.
  if (upgrade404 && upgrade404 === errors.length && process.env.HTTPS_PROXY) {
    const { models: known } = await liveModelsFromApi();
    throw new Error(`WebSocket upgrades don't pass this network's proxy (${errors.length} tries answered 404). ` +
      `The models exist (${known.slice(0, 4).join(", ") || models.join(", ")}): Live works on a direct connection; here Talk uses the standard voice.`);
  }
  throw new Error(errors.join("; "));
}

// Probe cache: one real attempt, remembered.
let probe: { at: number; result: { live: boolean; model?: string; ms?: number; error?: string } } | null = null;
let probing: Promise<{ live: boolean; model?: string; ms?: number; error?: string }> | null = null;
export async function liveStatus(force = false) {
  const ttl = probe?.result.live ? 5 * 60_000 : 60_000;
  if (!force && probe && Date.now() - probe.at < ttl) return probe.result;
  probing ??= (async () => {
    try {
      const up = await openLive((m) => liveSetup(m, {}, "en"));
      up.conn.close(1000, "probe");
      return { live: true, model: up.model, ms: up.ms };
    } catch (e) {
      return { live: false, error: e instanceof Error ? e.message : String(e) };
    }
  })().then((result) => { probe = { at: Date.now(), result }; probing = null; console.log(`[live] probe: ${result.live ? `ok ${result.model} ${result.ms} ms` : `unavailable (${result.error})`}`); return result; });
  return probing;
}
/** Remember a mid-call failure so the next Talk start goes straight to the standard chain. */
const markDown = (error: string) => { probe = { at: Date.now(), result: { live: false, error } }; };

// ---------------- browser session ----------------

function session(browser: WsConn) {
  let up: WsConn | null = null;
  let started = false;
  let ending = false;
  const pending: Buffer[] = [];
  const end = (code: number, reason: string) => {
    if (ending) return;
    ending = true;
    if (up?.isOpen) up.close(1000, "browser done");
    if (browser.isOpen) browser.close(code, reason);
  };

  browser.on("message", async (data: Buffer, isText: boolean) => {
    if (!isText) {
      if (up?.isOpen) up.sendJson(audioIn(data));
      else if (pending.length < 50) pending.push(data);    // mic audio before Live is ready: keep ~5 s
      return;
    }
    const m = parse(data);
    if (m?.type === "start" && !started) {
      started = true;
      try {
        const lang = typeof m.lang === "string" && /^[a-z]{2,5}(?:-[A-Za-z0-9]{2,8})?$/.test(m.lang) ? m.lang : "en";
        const voice = geminiVoiceOf(m.voice);
        const u = await openLive((model) => liveSetup(model, m.state, lang, voice));
        if (ending || !browser.isOpen) { u.conn.close(1000, "browser gone"); return; }
        up = u.conn;
        console.log(`[live] session on ${u.model} (setup ${u.ms} ms)`);
        browser.sendJson({ type: "ready", model: u.model, ms: u.ms });
        for (const p of pending.splice(0)) up.sendJson(audioIn(p));
        up.on("message", (d: Buffer) => {
          const j = parse(d);
          if (!j) return;
          for (const ev of fromLive(j)) {
            if (ev.type === "audio") browser.send(ev.pcm);
            else if (ev.type === "toolError") up?.sendJson({ toolResponse: { functionResponses: ev.responses } });
            else browser.sendJson(ev);
          }
        });
        up.on("close", (code: number, reason: string) => {
          if (ending) return;
          const why = `Live closed ${code}${reason ? ` ${reason}` : ""}`;
          console.warn(`[live] ${why}`);
          if (code !== 1000) markDown(why);
          end(4001, why.slice(0, 100));
        });
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        markDown(why);
        console.warn(`[live] couldn't open Live: ${why}`);
        end(4000, "Live unreachable");
      }
      return;
    }
    const out = toLive(m);
    if (out && up?.isOpen) up.sendJson(out);
  });
  browser.on("close", () => end(1000, ""));
}

/** http "upgrade" handler: `server.on("upgrade", liveUpgrade)` in server/index.ts. Other paths are refused. */
export function liveUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer) {
  socket.on("error", () => {});
  if ((req.url ?? "").split("?")[0] !== "/api/live") { socket.destroy(); return; }
  const origin = req.headers.origin;
  if (origin && !allowedOrigin(origin, req.headers.host)) {
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    return;
  }
  const ws = acceptWs(req, socket, head);
  if (ws) session(ws);
}

const router = Router();
router.get("/live/status", async (req, res) => {
  res.json(await liveStatus(req.query.force === "1"));
});
export default router;
