// Hands-free conversation ("Talk" mode). The mic stays open; a small voice-activity detector (energy + minimum
// duration, no dependencies) cuts it into utterances. Each utterance: /api/transcribe -> submitText (the same path
// as the command bar) -> the narrator speaks the result.
//   - Barge-in: speaking while the app talks stops the playback at once.
//   - "stop listening" / "hör auf" / "deja de escuchar" ends Talk mode.
//   - While the app is still busy with the last request, it says so instead of dropping the words silently.
// The browser's echo cancellation keeps the app's own voice out of the mic; on top of that, the detector needs a
// louder and longer sound to start an utterance while the app is speaking, and a transcript that repeats what the
// app just said is ignored.
import { create } from "zustand";
import { isBusy, newDesign, submitText } from "../brief/submit";
import { store } from "../store";
import { STOP_PLAN, summarize, useEditLog } from "../voice/router";
import { cancel, isAgentBusy, runPlan } from "../agent/runner";
import type { Call } from "../voice/tools";
import { useChat } from "./chat";
import { liveAvailable, openLive, type LiveSession } from "./live";
import { pick, STOP_TALK as STOP, type Phrase } from "./confirm";
import { detectLang, type Lang } from "./lang";
import { currentLang, installNarrator, noteUserText, recordSay, speak } from "./narrator";
import { pickLine, QUEUED } from "../agent/words";
import { say, startVoice, stop as stopSpeaking, unlockAudio, useSpeaker, type Voice } from "./speaker";

export type TalkPhase = "off" | "starting" | "listening" | "hearing" | "thinking" | "speaking";

interface TalkState {
  phase: TalkPhase;
  error: string | null;
  /** Input level 0..1 (for the button's ring). */
  level: number;
  /** Timings of the last turn, ms: speech end -> transcript, -> command applied, -> first word spoken. */
  last: { transcribeMs?: number; appliedMs?: number; replyMs?: number; text?: string } | null;
  /** "live": Gemini Live; "standard": VAD + /api/talk. Shown as a badge on the Talk button. */
  mode: "live" | "standard" | null;
  /** Why Live isn't used (when it was tried), for the badge's tooltip. */
  liveNote: string | null;
}
export const useTalk = create<TalkState>()(() => ({ phase: "off", error: null, level: 0, last: null, mode: null, liveNote: null }));
const setPhase = (phase: TalkPhase) => { if (useTalk.getState().phase !== phase) useTalk.setState({ phase }); };

// ---- tuning (measured with Chrome's fake mic and a laptop mic) ----
const FRAME_MS = 20;
const START_MS = 120;          // this much voiced sound (within START_WINDOW_MS) starts an utterance
const START_WINDOW_MS = 300;
const BARGE_MS = 220;          // ... while the app is talking: longer and louder (must fit in the window)
const END_SILENCE_MS = 600;    // this much quiet ends it (750 felt safe; 600 cuts ~150 ms off every turn)
const MIN_VOICED_MS = 250;     // shorter = a cough or a click: dropped
const MAX_UTTERANCE_MS = 15_000;
const PRE_ROLL_MS = 350;       // audio kept from before the start, so the first syllable isn't clipped
const MIN_THRESHOLD = 0.012;   // RMS
const TARGET_RATE = 16_000;

const BYE: Phrase = ["Okay, I've stopped listening.", "Okay, ich höre jetzt nicht mehr zu.", "Vale, dejo de escuchar.", "Tudo bem, parei de ouvir."];
const HELLO: Phrase = ["I'm listening.", "Ich höre zu.", "Te escucho.", "Estou ouvindo."];

const WORKLET = `
class Vad extends AudioWorkletProcessor {
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) this.port.postMessage(ch.slice(0)); return true; }
}
registerProcessor("talk-capture", Vad);`;

interface Mic { stream: MediaStream; ctx: AudioContext; node: AudioWorkletNode; source: MediaStreamAudioSourceNode }
let mic: Mic | null = null;
let live: LiveSession | null = null;
let liveBargeMs = 0;
let session = 0;

// Detector state
let rate = 48_000;
let frameLen = 960;
let pending = new Float32Array(0);
let preRoll: Float32Array[] = [];
let utter: Float32Array[] | null = null;
let utterMs = 0, voicedMs = 0, silentMs = 0;
let recent: boolean[] = [];    // voiced flags of the last START_WINDOW_MS frames
let floor = 0.004;             // running noise floor
let quietSince = 0;            // when the app stopped speaking (echo tail guard)

export async function startTalk(): Promise<void> {
  if (useTalk.getState().phase !== "off") return;
  installNarrator();
  unlockAudio();
  const my = ++session;
  useTalk.setState({ phase: "starting", error: null });
  try {
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined")
      throw new Error("This browser can't listen here (it needs HTTPS or localhost).");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    if (my !== session) { stream.getTracks().forEach((t) => t.stop()); return; }
    const ctx = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "talk-capture", { numberOfInputs: 1, numberOfOutputs: 0 });
    source.connect(node);
    rate = ctx.sampleRate;
    frameLen = Math.round((rate * FRAME_MS) / 1000);
    resetDetector();
    node.port.onmessage = (e: MessageEvent<Float32Array>) => { if (my === session) feed(e.data); };
    stream.getAudioTracks()[0]?.addEventListener("ended", () => { if (my === session) stopTalk("The microphone was disconnected."); });
    if (ctx.state !== "running") await ctx.resume();
    mic = { stream, ctx, node, source };
    await chooseMode(my);
    if (my !== session) return;
    setPhase("listening");
    const hello = pick(currentLang(), HELLO);           // said locally in both modes (not a note to Live)
    useChat.getState().add({ who: "said", text: hello });
    void say(hello, currentLang()).then((r) => recordSay(hello, r));
  } catch (e) {
    const name = e instanceof DOMException ? e.name : "";
    const msg = name === "NotAllowedError" || name === "SecurityError"
      ? "Microphone access is blocked. Allow the mic for this site to talk hands-free."
      : name === "NotFoundError" ? "No microphone found." : e instanceof Error ? e.message : String(e);
    useTalk.setState({ phase: "off", error: msg });
  }
}

/** Live when the server can reach it, else the standard chain. Never throws. */
async function chooseMode(my: number) {
  live = null;
  if (await liveAvailable().catch(() => false)) {
    try {
      const s = await openLive({
        onFail: (reason) => {
          if (my !== session) return;
          live = null;
          resetDetector();
          useTalk.setState({ mode: "standard", liveNote: `Live dropped (${reason}); using the standard voice.` });
          useChat.getState().add({ who: "did", text: "Live dropped: switched to the standard voice" });
          setPhase("listening");
        },
        onStop: (text) => { if (my === session) { stopTalk(); void speak(pick(detectLang(text, currentLang()), BYE)); } },
        onPhase: (p) => { if (my === session && useTalk.getState().phase !== "speaking") setPhase(p); },
        onTurn: (t) => { if (my === session) useTalk.setState({ last: { text: t.text, replyMs: t.replyMs, appliedMs: t.toolMs } }); },
      });
      if (my !== session) { s.close(); return; }
      live = s;
      useTalk.setState({ mode: "live", liveNote: `Gemini Live (${s.model})` });
      return;
    } catch (e) {
      useTalk.setState({ liveNote: `Live unavailable: ${e instanceof Error ? e.message : String(e)}` });
    }
  } else {
    useTalk.setState({ liveNote: "Live unavailable here; using the standard voice." });
  }
  useTalk.setState({ mode: "standard" });
}

export function stopTalk(error: string | null = null) {
  session++;
  live?.close();
  live = null;
  turnCtrl?.abort();
  turnCtrl = null;
  if (mic) {
    mic.node.port.onmessage = null;
    mic.source.disconnect();
    mic.stream.getTracks().forEach((t) => t.stop());
    void mic.ctx.close();
    mic = null;
  }
  resetDetector();
  useTalk.setState({ phase: "off", level: 0, error, mode: null });
}

export const toggleTalk = () => (useTalk.getState().phase === "off" ? startTalk() : stopTalk());

function resetDetector() {
  pending = new Float32Array(0);
  preRoll = [];
  utter = null;
  utterMs = voicedMs = silentMs = 0;
  recent = [];
}

// The speaker's phase shows in the button too.
useSpeaker.subscribe((s, prev) => {
  if (prev.speaking && !s.speaking) quietSince = performance.now();
  const p = useTalk.getState().phase;
  if (p === "off" || p === "starting" || p === "hearing") return;
  if (s.speaking) setPhase("speaking");
  else if (p === "speaking") setPhase("listening");
});

function feed(samples: Float32Array) {
  if (live) {
    // Live does its own turn detection, and sends "interrupted" if you talk while it is still generating. Its audio
    // arrives faster than real time, so it can still be playing after that: stop playback locally too.
    live.sendAudio(samples, rate);
    let sum = 0;
    for (const x of samples) sum += x * x;
    const rms = Math.sqrt(sum / Math.max(1, samples.length));
    if (++levelTick % 8 === 0) useTalk.setState({ level: Math.min(1, rms * 8) });
    const ms = (samples.length / rate) * 1000;
    liveBargeMs = useSpeaker.getState().speaking && rms > Math.max(MIN_THRESHOLD, floor * 3) * 2.2 ? liveBargeMs + ms : 0;
    if (liveBargeMs >= BARGE_MS) { liveBargeMs = 0; stopSpeaking(); }
    return;
  }
  const merged = new Float32Array(pending.length + samples.length);
  merged.set(pending); merged.set(samples, pending.length);
  let off = 0;
  for (; off + frameLen <= merged.length; off += frameLen) frame(merged.subarray(off, off + frameLen));
  pending = merged.slice(off);
}

let levelTick = 0;
function frame(f: Float32Array) {
  let sum = 0;
  for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
  const rms = Math.sqrt(sum / f.length);
  if (++levelTick % 3 === 0) useTalk.setState({ level: Math.min(1, rms * 8) });
  const dbg = (window as unknown as { __vad?: number[][] }).__vad;
  if (dbg) dbg.push([Math.round(performance.now()), Math.round(rms * 1e4), useSpeaker.getState().speaking ? 1 : 0, utter ? 1 : 0]);

  const appTalking = useSpeaker.getState().speaking || performance.now() - quietSince < 300;
  const threshold = Math.max(MIN_THRESHOLD, floor * 3) * (appTalking ? 2.2 : 1);
  const voiced = rms > threshold;
  const copy = f.slice(0);

  if (!utter) {
    // Not in an utterance: track the noise floor (slowly up, faster down) and look for a start.
    if (!voiced) floor = rms < floor ? floor * 0.9 + rms * 0.1 : floor * 0.995 + rms * 0.005;
    preRoll.push(copy);
    const keep = Math.ceil(PRE_ROLL_MS / FRAME_MS);
    if (preRoll.length > keep) preRoll.shift();
    recent.push(voiced);
    if (recent.length > START_WINDOW_MS / FRAME_MS) recent.shift();
    const voicedRecent = recent.filter(Boolean).length * FRAME_MS;
    if (voicedRecent >= (appTalking ? BARGE_MS : START_MS)) {
      if (useSpeaker.getState().speaking) stopSpeaking();             // barge-in
      utter = [...preRoll];
      utterMs = preRoll.length * FRAME_MS;
      voicedMs = voicedRecent;
      silentMs = 0;
      preRoll = [];
      recent = [];
      setPhase("hearing");
    }
    return;
  }
  utter.push(copy);
  utterMs += FRAME_MS;
  if (rms > threshold * 0.6) { voicedMs += voiced ? FRAME_MS : 0; silentMs = 0; } else silentMs += FRAME_MS;
  if (silentMs >= END_SILENCE_MS || utterMs >= MAX_UTTERANCE_MS) {
    const audio = utter;
    const enoughSpeech = voicedMs >= MIN_VOICED_MS;
    utter = null;
    utterMs = voicedMs = silentMs = 0;
    if (enoughSpeech) void handleUtterance(audio);
    else setPhase(useSpeaker.getState().speaking ? "speaking" : "listening");
  }
}

let turn = 0;
let turnCtrl: AbortController | null = null;

interface TalkEvent { t: string; text?: string; say?: string; ms?: number; calls?: Call[]; reply?: string; model?: string; routeMs?: number; pcm?: string; cached?: boolean; error?: string }

/** One turn through POST /api/talk: transcript, route and the start of the spoken answer in one round trip. */
async function handleUtterance(frames: Float32Array[]) {
  const my = session;
  const myTurn = ++turn;
  const endedAt = performance.now();
  setPhase("thinking");
  const wav = encodeWav(resample(concat(frames), rate, TARGET_RATE), TARGET_RATE);
  const s = store();
  const form = new FormData();
  form.append("audio", wav, "speech.wav");
  form.append("state", JSON.stringify(summarize()));
  form.append("hasDesign", s.brief ? "1" : "0");
  form.append("lang", currentLang());
  turnCtrl?.abort();
  const ctrl = new AbortController();
  turnCtrl = ctrl;
  const stale = () => my !== session || myTurn !== turn;
  const since = () => Math.round(performance.now() - endedAt);
  const back = () => { if (!stale() && useTalk.getState().phase === "thinking") setPhase(useSpeaker.getState().speaking ? "speaking" : "listening"); };

  let text = "";
  let voice: Voice | null = null;
  let said = "";
  try {
    const res = await fetch("/api/talk", { method: "POST", body: form, signal: ctrl.signal });
    if (!res.ok || !res.body) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(j.error ?? `The turn failed (${res.status}).`);
    }
    useChat.getState().setInterim("you", "…");   // a greyed line while the words are transcribed
    for await (const ev of ndjson(res.body)) {
      if (stale()) { ctrl.abort(); useChat.getState().setInterim("you", null); return; }
      if (ev.t === "error") throw new Error(ev.error);
      if (ev.t === "heard") {
        text = (ev.text ?? "").trim();
        useTalk.setState({ last: { transcribeMs: since(), text }, error: null });
        if (!text || isEcho(text)) { useChat.getState().setInterim("you", null); ctrl.abort(); back(); return; }
        const lang: Lang = detectLang(text, currentLang());
        useChat.getState().add({ who: "you", text });
        noteUserText(text);
        if (STOP.test(text)) { ctrl.abort(); stopTalk(); void speak(pick(lang, BYE)); return; }
        if (STOP_PLAN.test(text) && isAgentBusy()) { ctrl.abort(); cancel("voice"); back(); return; }
        if (isBusy() || isAgentBusy()) { ctrl.abort(); void submitText(text, "voice"); void speak(pickLine(lang, QUEUED)); back(); return; }
        if (!store().brief) {                         // no design yet: this is the brief
          ctrl.abort();
          await newDesign(text);
          useTalk.setState((st) => ({ last: { ...st.last, appliedMs: since() } }));
          back();
          return;
        }
      } else if (ev.t === "route") {
        const calls = ev.calls ?? [];
        if (calls.length === 1 && calls[0].name === "new_design") {
          ctrl.abort();
          useEditLog.setState((st) => ({ entries: [{ text: `“${text}”`, calls: ["new_design"], routeMs: ev.routeMs, notWired: [], model: ev.model }, ...st.entries].slice(0, 50) }));
          await newDesign(text);
          useTalk.setState((st) => ({ last: { ...st.last, appliedMs: since() } }));
          back();
          return;
        }
        if (calls.length || ev.reply) {
          // Run the plan while the server streams the plan sentence (the runner doesn't say it again).
          const plan = calls.length ? calls : [{ name: "say", args: { message: ev.reply! } } as Call];
          void runPlan(`“${text}”`, plan, { source: "voice", spoken: ev.say ?? null, t0: performance.now(), routeMs: ev.routeMs, model: ev.model }).then(() => {
            useTalk.setState((st) => ({ last: { ...st.last, appliedMs: since() } }));
          });
        } else {
          useTalk.setState((st) => ({ last: { ...st.last, appliedMs: since() } }));
        }
      } else if (ev.t === "say" && ev.text) {
        said = ev.text;
        useChat.getState().add({ who: "said", text: said });   // the reply shows as text even with the sound off
        if (useSpeaker.getState().muted) continue;
        voice = startVoice(said, { t0: endedAt });
        const unsub = useSpeaker.subscribe((st, pr) => {
          if (st.speaking && !pr.speaking) { useTalk.setState((x) => ({ last: { ...x.last, replyMs: since() } })); unsub(); }
        });
        setTimeout(unsub, 60_000);
      } else if (ev.t === "audio" && ev.pcm && voice) {
        voice.push(b64(ev.pcm));
      }
    }
  } catch (e) {
    if (ctrl.signal.aborted || stale()) return;
    useTalk.setState({ error: e instanceof Error ? e.message : String(e) });
    back();
    return;
  } finally {
    if (turnCtrl === ctrl) turnCtrl = null;
    // a "…" still standing (no words came, or the turn failed) goes; real words were made a final line on "heard"
    if (useChat.getState().interim.you === "…") useChat.getState().setInterim("you", null);
  }
  if (voice) {
    const r = await voice.end();
    recordSay(said, r);
  } else if (said) {
    recordSay(said, { outcome: "muted" });
  }
  back();
}

async function* ndjson(body: ReadableStream<Uint8Array>): AsyncGenerator<TalkEvent> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) { try { yield JSON.parse(line) as TalkEvent; } catch { /* partial or bad line */ } }
    }
  }
}

function b64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The mic picked up the app's own voice: the transcript matches what it is saying or just said. */
function isEcho(text: string): boolean {
  const n = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const t = n(text);
  if (!t) return false;
  const said = useChat.getState().lines.filter((l) => l.who === "said" && Date.now() - l.at < 15_000).map((l) => n(l.text));
  const cur = useSpeaker.getState().current;
  if (cur) said.push(n(cur));
  return said.some((s) => s === t || (t.length > 8 && s.includes(t)));
}

function concat(parts: Float32Array[]): Float32Array {
  const len = parts.reduce((a, p) => a + p.length, 0);
  const out = new Float32Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function resample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio), b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = a; j < b; j++) sum += input[j];
    out[i] = b > a ? sum / (b - a) : input[a] ?? 0;
  }
  return out;
}

function encodeWav(pcm: Float32Array, sr: number): Blob {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

/** Test hook: the detector's view, for the check script. */
export const _detector = () => ({ floor, rate });
export { detectLang };
