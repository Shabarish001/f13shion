// Talk-back player. Plays 24 kHz s16le PCM as it arrives (Web Audio, so playback starts on the first chunk and can
// be cut off at once for barge-in). Sources:
//   say(text)            POST /api/say, the WAV stream
//   playStream(text, it) any async iterable of WAV/PCM bytes (the combined /api/talk turn)
//   livePlayer()         push mode, for Gemini Live audio
// One voice at a time: starting a new one stops the current one. Mute is remembered per browser.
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
let gen = 0;                                  // bumps on every new voice / stop(): stale sources stop scheduling
let sources: AudioBufferSourceNode[] = [];
let aborts: (() => void)[] = [];
let endTimer: ReturnType<typeof setTimeout> | undefined;
let waiting: (() => void)[] = [];            // end() calls waiting for playback to finish; stop() releases them

function audio(): AudioContext {
  ctx ??= new AudioContext({ sampleRate: RATE });
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Call from a click/keypress so later speech isn't blocked by the browser's autoplay rule. */
export function unlockAudio() {
  try { audio(); } catch { /* no Web Audio */ }
}

/** Stop speaking now (barge-in, mute, a new voice). */
export function stop() {
  gen++;
  for (const a of aborts.splice(0)) a();
  clearTimeout(endTimer);
  for (const w of waiting.splice(0)) w();
  for (const s of sources) { try { s.stop(); } catch { /* not started */ } }
  sources = [];
  if (useSpeaker.getState().speaking || useSpeaker.getState().current) useSpeaker.setState({ speaking: false, current: null });
}

export interface SayResult {
  outcome: "spoken" | "muted" | "interrupted" | "failed";
  /** ms from the call to the first sample playing. */
  startMs?: number;
  cached?: boolean;
  error?: string;
}

/** A voice in progress: push PCM (or a WAV stream: the 44-byte header is skipped), then end(). */
export interface Voice {
  push(bytes: Uint8Array): void;
  /** Resolves when the last sample has played (or the voice was stopped). */
  end(): Promise<SayResult>;
  readonly alive: boolean;
  startMs?: number;
}

/** Start a voice. `wav`: the first 44 bytes are a WAV header. Stops whatever is playing. */
export function startVoice(text: string, opts: { wav?: boolean; onAbort?: () => void; t0?: number } = {}): Voice {
  stop();
  const my = ++gen;
  if (opts.onAbort) aborts.push(opts.onAbort);
  const t0 = opts.t0 ?? performance.now();
  const ac = audio();
  useSpeaker.setState({ current: text || null });
  let at = 0;
  let header = !!opts.wav;
  let carry: Uint8Array = new Uint8Array(0);
  const v: Voice = {
    startMs: undefined,
    get alive() { return my === gen; },
    push(bytes) {
      if (my !== gen) return;
      let b: Uint8Array = carry.length ? concat(carry, bytes) : bytes;
      if (header) {
        if (b.length < 44) { carry = b; return; }
        b = b.subarray(44);
        header = false;
      }
      // Batch tiny chunks (~40 ms each from Gemini) into ≥ 80 ms blocks, except the very first.
      if (b.length < 3840 && v.startMs != null) { carry = b.slice(0); return; }
      const even = b.length - (b.length % 2);
      carry = b.slice(even);
      play(b.subarray(0, even));
    },
    async end() {
      if (my === gen && carry.length >= 2) { const c = carry; carry = new Uint8Array(0); play(c.subarray(0, c.length - (c.length % 2))); }
      if (my !== gen) return { outcome: "interrupted", startMs: v.startMs };
      const left = Math.max(0, at - ac.currentTime);
      await new Promise<void>((r) => { waiting.push(r); endTimer = setTimeout(() => { waiting = waiting.filter((w) => w !== r); r(); }, left * 1000 + 30); });
      if (my !== gen) return { outcome: "interrupted", startMs: v.startMs };
      aborts = [];
      useSpeaker.setState({ speaking: false, current: null });
      return v.startMs == null ? { outcome: "failed", error: "No audio came back." } : { outcome: "spoken", startMs: v.startMs };
    },
  };
  const play = (bytes: Uint8Array) => {
    const n = Math.floor(bytes.length / 2);
    if (!n || my !== gen) return;
    const buf = ac.createBuffer(1, n, RATE);
    const ch = buf.getChannelData(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
    for (let i = 0; i < n; i++) ch[i] = view.getInt16(i * 2, true) / 32768;
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(ac.destination);
    const now = ac.currentTime;
    if (at < now) at = now + (v.startMs == null ? 0.02 : 0.06);   // first block: go now; an underrun: small cushion
    src.start(at);
    at += buf.duration;
    sources.push(src);
    src.onended = () => { sources = sources.filter((s) => s !== src); };
    if (v.startMs == null) {
      v.startMs = Math.round(performance.now() - t0);
      useSpeaker.setState({ speaking: true });
    }
  };
  return v;
}

/** Play a byte stream (WAV) for `text`. Never rejects. */
export async function playStream(
  text: string, body: ReadableStream<Uint8Array> | AsyncIterable<Uint8Array>, t0 = performance.now(), cached?: boolean, onAbort?: () => void,
): Promise<SayResult> {
  if (useSpeaker.getState().muted) return { outcome: "muted" };
  let cancel = () => {};
  const v = startVoice(text, { wav: true, t0, onAbort: () => { cancel(); onAbort?.(); } });
  try {
    const it = "getReader" in body ? readerIterable(body, (c) => (cancel = c)) : body;
    for await (const chunk of it) { if (!v.alive) break; v.push(chunk); }
  } catch { /* network cut: play what arrived */ }
  const r = await v.end();
  return { ...r, cached };
}

async function* readerIterable(body: ReadableStream<Uint8Array>, setCancel: (c: () => void) => void) {
  const reader = body.getReader();
  setCancel(() => void reader.cancel().catch(() => {}));
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    yield value;
  }
}

/** Speak `text` via POST /api/say. Resolves when it has finished (or was stopped / failed). Never rejects. */
export async function say(text: string, language?: string): Promise<SayResult> {
  const t = text.trim();
  if (!t) return { outcome: "spoken" };
  if (useSpeaker.getState().muted) return { outcome: "muted" };
  stop();
  const my = gen;
  const t0 = performance.now();
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  aborts.push(abort);                         // a stop() while the request is out cancels it
  useSpeaker.setState({ current: t });
  let res: Response;
  try {
    res = await fetch("/api/say", {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: t, language }),
    });
  } catch {
    if (my !== gen) return { outcome: "interrupted" };
    useSpeaker.setState({ current: null });
    return { outcome: "failed", error: "Can't reach the server for speech." };
  }
  if (my !== gen) return { outcome: "interrupted" };
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    useSpeaker.setState({ current: null });
    return { outcome: "failed", error: body.error ?? `Speech failed (${res.status}).` };
  }
  aborts = aborts.filter((a) => a !== abort);   // from here the voice owns the cancel
  return playStream(t, res.body, t0, res.headers.get("X-Say-Cached") === "1", abort);
}

/** Push-mode player for Gemini Live: raw 24 kHz PCM chunks; interrupt() on barge-in. */
export function livePlayer() {
  let v: Voice | null = null;
  return {
    push(pcm: Uint8Array, text = "") {
      if (useSpeaker.getState().muted) return;
      if (v && !v.alive) return;           // stopped (barge-in): drop the rest of this turn until finish()
      v ??= startVoice(text);
      v.push(pcm);
    },
    /** The model's turn is complete: let the queued audio finish. */
    finish() { const cur = v; v = null; return cur ? cur.end() : Promise.resolve<SayResult>({ outcome: "spoken" }); },
    interrupt() { if (v?.alive) stop(); v = null; },
  };
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}
