// Push-to-talk recording. One recorder for the whole app (mic button and space bar share it).
// Records raw PCM with an AudioWorklet and encodes 16 kHz mono WAV, because Gemini takes only WAV or MP3
// (not the webm/opus MediaRecorder makes). Works the same in Chrome, Firefox and Safari.
// The mic stays open for a minute after use so the next press doesn't clip the first word.

const KEEP_OPEN_MS = 60_000;
const TARGET_RATE = 16_000;
const MAX_SECONDS = 60;
export const MIN_RECORDING_MS = 400;
/** Loudest 30 ms window below this RMS = nobody spoke (mic muted, silent room). */
const SPEECH_RMS = 0.006;

export class MicError extends Error {}

const WORKLET = `
class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.port.onmessage = (e) => { this.on = e.data; }; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (this.on && ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("pcm-capture", Capture);`;

interface Mic { stream: MediaStream; ctx: AudioContext; node: AudioWorkletNode; analyser: AnalyserNode }
let mic: Mic | null = null;
let opening: Promise<Mic> | null = null;
let releaseTimer: ReturnType<typeof setTimeout> | undefined;
let frames: Float32Array[] = [];
let frameCount = 0;
let recording = false;
let startedAt = 0;
let pressId = 0; // bumps on every press/release so a slow permission prompt can't start a released press
let draining: Promise<Recording | null> | null = null;

function micErrorMessage(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Microphone access is blocked. Allow the mic for this site in your browser, or type your design instead.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "No microphone found. Plug one in, or type your design instead.";
  if (name === "NotSupportedError")
    return "This browser won't give the page a microphone. Allow mic access, or type your design instead.";
  if (name === "NotReadableError" || name === "AbortError")
    return "The microphone is busy in another app. Close it there, or type your design instead.";
  return `Couldn't start the microphone (${e instanceof Error ? e.message : String(e)}). You can still type your design.`;
}

async function open(): Promise<Mic> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined")
    throw new MicError("This browser can't record audio here (it needs HTTPS or localhost). Type your design instead.");
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
  } catch (e) {
    throw new MicError(micErrorMessage(e));
  }
  const ctx = new AudioContext();
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
    throw e;
  } finally {
    URL.revokeObjectURL(url);
  }
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "pcm-capture", { numberOfInputs: 1, numberOfOutputs: 0 });
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  source.connect(node);
  source.connect(analyser);
  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    if (!recording || frameCount > ctx.sampleRate * MAX_SECONDS) return;
    frames.push(e.data);
    frameCount += e.data.length;
  };
  // A track can end on its own (mic unplugged, permission revoked): forget it so the next press reopens.
  stream.getAudioTracks()[0]?.addEventListener("ended", () => { if (mic?.stream === stream) close(); });
  return { stream, ctx, node, analyser };
}

async function getMic(): Promise<Mic> {
  clearTimeout(releaseTimer);
  if (mic && mic.stream.getAudioTracks().some((t) => t.readyState === "live")) return mic;
  opening ??= open().finally(() => { opening = null; });
  mic = await opening;
  return mic;
}

function close() {
  if (!mic) return;
  mic.stream.getTracks().forEach((t) => t.stop());
  void mic.ctx.close();
  mic = null;
}

function scheduleClose() {
  clearTimeout(releaseTimer);
  releaseTimer = setTimeout(close, KEEP_OPEN_MS);
}

export function isRecording() {
  return recording;
}

/** Input level 0..1 while recording, for the mic button's ring. */
export function level(): number {
  if (!mic || !recording) return 0;
  const buf = new Float32Array(mic.analyser.fftSize);
  mic.analyser.getFloatTimeDomainData(buf);
  let sum = 0;
  for (const v of buf) sum += v * v;
  return Math.min(1, Math.sqrt(sum / buf.length) * 6);
}

/** Start recording. Resolves true once recording, false if the press was released first. Throws MicError. */
export async function startRecording(): Promise<boolean> {
  if (draining) await draining;
  if (recording) return true;
  const id = ++pressId;
  const m = await getMic();
  if (id !== pressId) { scheduleClose(); return false; } // released while the permission prompt was up
  if (m.ctx.state !== "running") await m.ctx.resume();
  frames = [];
  frameCount = 0;
  recording = true;
  m.node.port.postMessage(true);
  startedAt = performance.now();
  return true;
}

export interface Recording { wav: Blob; ms: number; speech: boolean }

/** Stop recording. Resolves the audio as WAV, or null if nothing (or too little) was recorded. */
export function stopRecording(): Promise<Recording | null> {
  const run = (async (): Promise<Recording | null> => {
    pressId++;
    scheduleClose();
    if (!recording || !mic) { recording = false; return null; }
    const m = mic;
    const ms = performance.now() - startedAt;
    // Let the last audio block (~3-10 ms) arrive before closing the gate.
    await new Promise((r) => setTimeout(r, 60));
    recording = false;
    m.node.port.postMessage(false);
    const pcm = concat(frames, frameCount);
    frames = [];
    frameCount = 0;
    if (ms < MIN_RECORDING_MS || pcm.length === 0) return null;
    const mono = resample(pcm, m.ctx.sampleRate, TARGET_RATE);
    return { wav: encodeWav(mono, TARGET_RATE), ms, speech: peakRms(mono, TARGET_RATE) >= SPEECH_RMS };
  })().finally(() => { if (draining === run) draining = null; });
  draining = run;
  return run;
}

/** Throw the current recording away (Escape while holding). */
export function cancelRecording() {
  pressId++;
  recording = false;
  mic?.node.port.postMessage(false);
  frames = [];
  frameCount = 0;
  scheduleClose();
}

function concat(parts: Float32Array[], length: number): Float32Array {
  const out = new Float32Array(length);
  let o = 0;
  for (const p of parts) { out.set(p.subarray(0, Math.min(p.length, length - o)), o); o += p.length; if (o >= length) break; }
  return out;
}

/** Box-filter downsampling: average the source samples that fall in each output sample. */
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

function peakRms(pcm: Float32Array, rate: number): number {
  const win = Math.round(rate * 0.03);
  let peak = 0;
  for (let i = 0; i + win <= pcm.length; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j++) sum += pcm[j] * pcm[j];
    peak = Math.max(peak, Math.sqrt(sum / win));
  }
  return peak;
}

function encodeWav(pcm: Float32Array, rate: number): Blob {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}
