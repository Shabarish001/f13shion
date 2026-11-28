// Talk-back player: say(text) fetches POST /api/say and plays the WAV while it streams (Web Audio, no <audio>, so
// playback starts on the first chunk and can be cut off at once for barge-in).
// One voice at a time: a new say() stops the current one. Mute is remembered per browser.
import { create } from "zustand";

const RATE = 24_000;
const MUTE_KEY = "f13shion.assistant.muted";

function readMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; }
}

interface SpeakerState {
  muted: boolean;
  /** True from the first sample played until the last one ends (or stop()). */
  speaking: boolean;
  /** What is being said right now, for the UI. */
  current: string | null;
  setMuted(m: boolean): void;
}

export const useSpeaker = create<SpeakerState>()((set) => ({
  muted: readMuted(),
  speaking: false,
  current: null,
  setMuted: (muted) => {
    try { localStorage.setItem(MUTE_KEY, muted ? "1" : "0"); } catch { /* private mode */ }
    if (muted) stop();
    set({ muted });
  },
}));

let ctx: AudioContext | null = null;
let gen = 0;                                  // bumps on every say()/stop(): stale streams stop scheduling
let sources: AudioBufferSourceNode[] = [];
let fetchCtrl: AbortController | null = null;
let endTimer: ReturnType<typeof setTimeout> | undefined;

function audio(): AudioContext {
  ctx ??= new AudioContext({ sampleRate: RATE });
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Call from a click/keypress so later speech isn't blocked by the browser's autoplay rule. */
export function unlockAudio() {
  try { audio(); } catch { /* no Web Audio */ }
}

/** Stop speaking now (barge-in, mute, a new say). */
export function stop() {
  gen++;
  fetchCtrl?.abort();
  fetchCtrl = null;
  clearTimeout(endTimer);
  for (const s of sources) { try { s.stop(); } catch { /* not started */ } }
  sources = [];
  if (useSpeaker.getState().speaking || useSpeaker.getState().current) useSpeaker.setState({ speaking: false, current: null });
}

export interface SayResult {
  /** "spoken" | "muted" | "interrupted" | "failed" */
  outcome: "spoken" | "muted" | "interrupted" | "failed";
  /** ms from say() to the first sample playing. */
  startMs?: number;
  cached?: boolean;
  error?: string;
}

/** Speak `text`. Resolves when it has finished (or was stopped / failed). Never rejects. */
export async function say(text: string, language?: string): Promise<SayResult> {
  const t = text.trim();
  if (!t) return { outcome: "spoken" };
  if (useSpeaker.getState().muted) return { outcome: "muted" };
  stop();
  const my = ++gen;
  const t0 = performance.now();
  const ac = audio();
  const ctrl = new AbortController();
  fetchCtrl = ctrl;
  useSpeaker.setState({ current: t });

  let res: Response;
  try {
    res = await fetch("/api/say", {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: t, language }),
    });
  } catch (e) {
    if (my !== gen) return { outcome: "interrupted" };
    useSpeaker.setState({ current: null });
    return { outcome: "failed", error: "Can't reach the server for speech." };
  }
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (my === gen) useSpeaker.setState({ current: null });
    return { outcome: "failed", error: body.error ?? `Speech failed (${res.status}).` };
  }
  const cached = res.headers.get("X-Say-Cached") === "1";

  // Schedule PCM as it arrives. Each block is queued right after the previous one; a small lead absorbs jitter.
  let at = 0;
  let startMs: number | undefined;
  let header = true;
  let carry: Uint8Array = new Uint8Array(0);
  const reader = res.body.getReader();
  const play = (bytes: Uint8Array) => {
    const n = Math.floor(bytes.length / 2);
    if (!n) return;
    const buf = ac.createBuffer(1, n, RATE);
    const ch = buf.getChannelData(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
    for (let i = 0; i < n; i++) ch[i] = view.getInt16(i * 2, true) / 32768;
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(ac.destination);
    const now = ac.currentTime;
    if (at < now) at = now + (startMs == null ? 0.02 : 0.06);   // first block: go now; an underrun: small cushion
    src.start(at);
    at += buf.duration;
    sources.push(src);
    src.onended = () => { sources = sources.filter((s) => s !== src); };
    if (startMs == null) {
      startMs = Math.round(performance.now() - t0);
      useSpeaker.setState({ speaking: true });
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (my !== gen) { void reader.cancel().catch(() => {}); return { outcome: "interrupted", startMs, cached }; }
      if (done) break;
      let bytes: Uint8Array = carry.length ? concat(carry, value) : value;
      if (header) {
        if (bytes.length < 44) { carry = bytes; continue; }
        bytes = bytes.subarray(44);
        header = false;
      }
      const even = bytes.length - (bytes.length % 2);
      carry = bytes.slice(even);
      // Batch tiny chunks (~40 ms each from Gemini) into ≥ 80 ms blocks to keep the node count low.
      if (even >= 3840 || startMs == null) play(bytes.subarray(0, even));
      else { carry = bytes.slice(0); }
    }
    if (carry.length >= 2) play(carry.subarray(0, carry.length - (carry.length % 2)));
  } catch {
    if (my !== gen) return { outcome: "interrupted", startMs, cached };
  }
  if (my !== gen) return { outcome: "interrupted", startMs, cached };

  // Wait for the scheduled audio to finish.
  const left = Math.max(0, at - ac.currentTime);
  await new Promise<void>((r) => { endTimer = setTimeout(r, left * 1000 + 30); });
  if (my !== gen) return { outcome: "interrupted", startMs, cached };
  fetchCtrl = null;
  useSpeaker.setState({ speaking: false, current: null });
  if (startMs == null) return { outcome: "failed", error: "No audio came back.", cached };
  return { outcome: "spoken", startMs, cached };
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}
