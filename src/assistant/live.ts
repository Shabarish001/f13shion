// Browser side of Gemini Live (see server/routes/live.ts). Talk mode uses it when /api/live/status says Live is
// reachable; on any failure (no "ready" within 3 s, a close mid-call) Talk falls back to the standard chain.
//   mic PCM -> WS (16 kHz s16le, ~100 ms blocks); Live's voice <- WS (24 kHz PCM) -> livePlayer
//   tool calls -> the same runCalls/dispatch as typed and spoken commands (one undo step per call batch);
//   instant commands answer at once with the outcome, slow ones (redraw, graphic, pack, render, new design) answer
//   "started" and the app sends Live an "[app] ..." note when they finish, which Live says out loud.
import { newDesign } from "../brief/submit";
import { describeSpec } from "../spec/describe";
import { store } from "../store";
import { runCalls, summarize } from "../voice/router";
import type { Call } from "../voice/tools";
import { useChat } from "./chat";
import { confirmation, errorPhrase, INSTANT, STOP_TALK, type Act } from "./confirm";
import { currentLang, noteUserText, recordSay, setLiveSink } from "./narrator";
import { livePlayer } from "./speaker";

export interface LiveHandlers {
  /** Live failed or closed by itself: switch to the standard chain. */
  onFail(reason: string): void;
  /** The user said a stop phrase. */
  onStop(text: string): void;
  /** Phase hints for the Talk button. */
  onPhase(p: "hearing" | "thinking" | "listening"): void;
  onTurn(t: { text: string; replyMs?: number; toolMs?: number }): void;
}

export interface LiveSession {
  model: string;
  /** Mic samples at `rate` Hz. */
  sendAudio(samples: Float32Array, rate: number): void;
  close(): void;
}

let statusCache: { at: number; live: boolean; error?: string } | null = null;

/** Is Live reachable? Asks the server once (it tries Live for real), remembers the answer for this page. */
export async function liveAvailable(): Promise<boolean> {
  if (statusCache && Date.now() - statusCache.at < 60_000) return statusCache.live;
  try {
    const r = await fetch("/api/live/status", { signal: AbortSignal.timeout(3500) });
    const j = (await r.json()) as { live?: boolean; error?: string };
    statusCache = { at: Date.now(), live: r.ok && !!j.live, error: j.error };
  } catch {
    statusCache = { at: Date.now(), live: false, error: "no status" };
  }
  return statusCache.live;
}
export const forgetLive = (error: string) => { statusCache = { at: Date.now(), live: false, error }; };

const SLOW = new Set(["change_design", "place_graphic", "factory_pack", "render"]);

export function openLive(h: LiveHandlers): Promise<LiveSession> {
  return new Promise((resolve, reject) => {
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`;
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    const player = livePlayer();
    let ready = false, closedByUs = false;
    let heard = "", said = "";
    let lastHeardAt = 0, firstAudioAt = 0, toolMs: number | undefined;
    const send = (o: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o)); };
    const timer = setTimeout(() => { if (!ready) { closedByUs = true; ws.close(); reject(new Error("Live didn't get ready within 3 s")); } }, 3000);

    // Mic: 16 kHz s16le, sent in ~100 ms blocks.
    let block = new Int16Array(new ArrayBuffer(3200)), fill = 0;
    const session: LiveSession = {
      model: "",
      sendAudio(samples, rate) {
        if (!ready) return;
        const ratio = rate / 16000;
        for (let i = 0; i < Math.floor(samples.length / ratio); i++) {
          const a = Math.floor(i * ratio), b = Math.min(samples.length, Math.floor((i + 1) * ratio));
          let sum = 0;
          for (let j = a; j < b; j++) sum += samples[j];
          const v = Math.max(-1, Math.min(1, b > a ? sum / (b - a) : samples[a] ?? 0));
          block[fill++] = v < 0 ? v * 0x8000 : v * 0x7fff;
          if (fill === block.length) { if (ws.readyState === WebSocket.OPEN) ws.send(block.buffer); block = new Int16Array(new ArrayBuffer(3200)); fill = 0; }
        }
      },
      close() {
        closedByUs = true;
        setLiveSink(null);
        player.interrupt();
        if (ws.readyState <= WebSocket.OPEN) ws.close(1000);
      },
    };

    ws.onopen = () => send({ type: "start", state: summarize(), lang: currentLang() });
    ws.onclose = (e) => {
      clearTimeout(timer);
      setLiveSink(null);
      if (closedByUs) return;
      const reason = e.reason || `Live closed (${e.code})`;
      forgetLive(reason);
      if (!ready) reject(new Error(reason));
      else h.onFail(reason);
    };
    ws.onmessage = async (e) => {
      if (e.data instanceof ArrayBuffer) {
        if (!firstAudioAt) firstAudioAt = performance.now();
        player.push(new Uint8Array(e.data), said);
        return;
      }
      let m: any;
      try { m = JSON.parse(e.data); } catch { return; }
      switch (m.type) {
        case "ready":
          ready = true;
          clearTimeout(timer);
          session.model = m.model;
          // App news (a design finished, a redraw failed) goes to Live, which says it in the conversation.
          setLiveSink((text) => send({ type: "note", text }));
          resolve(session);
          break;
        case "heard":
          heard += m.text;
          lastHeardAt = performance.now();
          firstAudioAt = 0;
          h.onPhase("hearing");
          if (STOP_TALK.test(heard.trim())) { const t = heard.trim(); heard = ""; h.onStop(t); }
          break;
        case "said": said += m.text; break;
        case "interrupted": player.interrupt(); break;   // the user spoke over Live: stop at once
        case "turnComplete": {
          const text = heard.trim();
          if (text) { if (!useChat.getState().hasRecentYou(text)) useChat.getState().add({ who: "you", text }); noteUserText(text); }
          if (said.trim()) useChat.getState().add({ who: "said", text: said.trim() });
          h.onTurn({ text, replyMs: firstAudioAt && lastHeardAt ? Math.round(firstAudioAt - lastHeardAt) : undefined, toolMs });
          const spoken = said.trim();
          heard = ""; said = ""; toolMs = undefined;
          void player.finish().then((r) => { if (spoken) recordSay(spoken, r); });
          h.onPhase("listening");
          break;
        }
        case "toolCall": {
          h.onPhase("thinking");
          const t0 = performance.now();
          const responses = await runTools(m.calls as (Call & { id: string })[], heard.trim(), send);
          toolMs = Math.round(performance.now() - t0);
          send({ type: "toolResponse", responses });
          break;
        }
      }
    };
  });
}

/** Run Live's tool calls through the app's own dispatch. Returns one response per call. */
export async function runTools(
  calls: (Call & { id: string })[], said: string, send: (o: unknown) => void,
): Promise<{ id: string; name: string; response: Record<string, unknown> }[]> {
  const title = said ? `“${said}”` : calls.map((c) => c.name).join(" + ");
  const responses: { id: string; name: string; response: Record<string, unknown> }[] = [];
  const design = () => (store().brief ? describeSpec(store().spec) : "no design yet");

  const nd = calls.find((c) => c.name === "new_design");
  if (nd) {
    void newDesign((nd.args as { brief: string }).brief);   // the narrator tells Live when it's drawn
    for (const c of calls) responses.push({ id: c.id, name: c.name, response: c === nd ? { status: "started", note: "Drawing the new design takes 10-30 s; the app will tell you when it's ready." } : { error: "Skipped: a new design replaces the current one." } });
    return responses;
  }
  const instant = calls.filter((c) => INSTANT.has(c.name) || !SLOW.has(c.name));
  const slow = calls.filter((c) => SLOW.has(c.name));
  if (instant.length) {
    const entry = await runCalls(title, instant.map(strip));
    const notWired = new Set(entry.notWired.map((n) => n.split(" ")[0]));
    for (const c of instant) {
      responses.push({
        id: c.id, name: c.name,
        response: entry.error ? { error: entry.error, design: design() }
          : notWired.has(c.name) ? { notWired: `${c.name} isn't available yet (its owner hasn't landed it).`, design: design() }
          : { ok: true, design: design(), canUndo: store().history.length > 0 },
      });
    }
  }
  if (slow.length) {
    for (const c of slow) responses.push({ id: c.id, name: c.name, response: { status: "started", note: "This redraws with the drawing model and takes 10-30 s; the app will tell you when it's done." } });
    void runCalls(title, slow.map(strip)).then((entry) => {
      const lang = currentLang();
      const text = entry.error ? errorPhrase(entry.error, lang) : confirmation({ acts: slow.map(strip) as Act[], notWired: entry.notWired }, lang);
      send({ type: "note", text: `Done. ${text} The design is now: ${design()}.` });
    });
  }
  return responses;
}

const strip = (c: Call & { id: string }): Call => ({ name: c.name, args: c.args } as Call);
