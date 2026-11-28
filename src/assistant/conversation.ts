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
import { isBusy, submitText } from "../brief/submit";
import { transcribe } from "../brief/transcribe";
import { useChat } from "./chat";
import { pick } from "./confirm";
import { detectLang, type Lang } from "./lang";
import { currentLang, installNarrator, noteUserText, sayBusy, speak } from "./narrator";
import { stop as stopSpeaking, unlockAudio, useSpeaker } from "./speaker";

export type TalkPhase = "off" | "starting" | "listening" | "hearing" | "thinking" | "speaking";

interface TalkState {
  phase: TalkPhase;
  error: string | null;
  /** Input level 0..1 (for the button's ring). */
  level: number;
  /** Timings of the last turn, ms: speech end -> transcript, -> command applied, -> first word spoken. */
  last: { transcribeMs?: number; appliedMs?: number; replyMs?: number; text?: string } | null;
}
export const useTalk = create<TalkState>()(() => ({ phase: "off", error: null, level: 0, last: null }));
const setPhase = (phase: TalkPhase) => { if (useTalk.getState().phase !== phase) useTalk.setState({ phase }); };

// ---- tuning (measured with Chrome's fake mic and a laptop mic) ----
const FRAME_MS = 20;
const START_MS = 120;          // this much voiced sound (within START_WINDOW_MS) starts an utterance
const START_WINDOW_MS = 300;
const BARGE_MS = 220;          // ... while the app is talking: longer and louder (must fit in the window)
const END_SILENCE_MS = 750;    // this much quiet ends it
const MIN_VOICED_MS = 250;     // shorter = a cough or a click: dropped
const MAX_UTTERANCE_MS = 15_000;
const PRE_ROLL_MS = 350;       // audio kept from before the start, so the first syllable isn't clipped
const MIN_THRESHOLD = 0.012;   // RMS
const TARGET_RATE = 16_000;

const STOP = /^\s*(please\s+)?(stop listening|stop talking|that's all|that is all|goodbye|bye|hör auf( zuzuhören)?|hör jetzt auf|stopp|aufhören|tschüss|deja de escuchar|para( ya)?|basta|adiós|adios)[\s.!]*$/i;
const BYE: [string, string, string] = ["Okay, I've stopped listening.", "Okay, ich höre jetzt nicht mehr zu.", "Vale, dejo de escuchar."];
const HELLO: [string, string, string] = ["I'm listening.", "Ich höre zu.", "Te escucho."];

const WORKLET = `
class Vad extends AudioWorkletProcessor {
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) this.port.postMessage(ch.slice(0)); return true; }
}
registerProcessor("talk-capture", Vad);`;

interface Mic { stream: MediaStream; ctx: AudioContext; node: AudioWorkletNode; source: MediaStreamAudioSourceNode }
let mic: Mic | null = null;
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
    setPhase("listening");
    void speak(pick(currentLang(), HELLO));
  } catch (e) {
    const name = e instanceof DOMException ? e.name : "";
    const msg = name === "NotAllowedError" || name === "SecurityError"
      ? "Microphone access is blocked. Allow the mic for this site to talk hands-free."
      : name === "NotFoundError" ? "No microphone found." : e instanceof Error ? e.message : String(e);
    useTalk.setState({ phase: "off", error: msg });
  }
}

export function stopTalk(error: string | null = null) {
  session++;
  if (mic) {
    mic.node.port.onmessage = null;
    mic.source.disconnect();
    mic.stream.getTracks().forEach((t) => t.stop());
    void mic.ctx.close();
    mic = null;
  }
  resetDetector();
  useTalk.setState({ phase: "off", level: 0, error });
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
async function handleUtterance(frames: Float32Array[]) {
  const my = session;
  const myTurn = ++turn;
  const endedAt = performance.now();
  setPhase("thinking");
  const pcm = concat(frames);
  const wav = encodeWav(resample(pcm, rate, TARGET_RATE), TARGET_RATE);
  let text = "";
  try {
    text = (await transcribe(wav)).trim();
  } catch (e) {
    if (my !== session) return;
    useTalk.setState({ error: e instanceof Error ? e.message : String(e) });
    setPhase("listening");
    return;
  }
  if (my !== session || myTurn !== turn) return;
  const transcribeMs = Math.round(performance.now() - endedAt);
  useTalk.setState({ last: { transcribeMs, text }, error: null });
  if (!text || isEcho(text)) { setPhase(useSpeaker.getState().speaking ? "speaking" : "listening"); return; }

  const lang: Lang = detectLang(text, currentLang());
  if (STOP.test(text)) {
    useChat.getState().add({ who: "you", text });
    stopTalk();
    noteUserText(text);
    void speak(pick(lang, BYE));
    return;
  }
  useChat.getState().add({ who: "you", text });
  noteUserText(text);
  if (isBusy()) { void sayBusy(); setPhase("listening"); return; }

  // Time to the first spoken word of the answer.
  const unsub = useSpeaker.subscribe((s, prev) => {
    if (s.speaking && !prev.speaking) {
      useTalk.setState((st) => ({ last: { ...st.last, replyMs: Math.round(performance.now() - endedAt) } }));
      unsub();
    }
  });
  setTimeout(unsub, 120_000);
  await submitText(text);
  if (my !== session) return;
  useTalk.setState((st) => ({ last: { ...st.last, appliedMs: Math.round(performance.now() - endedAt) } }));
  if (useTalk.getState().phase === "thinking") setPhase(useSpeaker.getState().speaking ? "speaking" : "listening");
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
