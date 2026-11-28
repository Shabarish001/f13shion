// Push-to-talk recording with MediaRecorder. One recorder for the whole app (mic button and space bar share it).
// The mic stream is kept open for a minute after use so the next press doesn't clip the first word.

const MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
const KEEP_STREAM_MS = 60_000;
export const MIN_RECORDING_MS = 400;

export class MicError extends Error {}

let stream: MediaStream | null = null;
let releaseTimer: ReturnType<typeof setTimeout> | undefined;
let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let startedAt = 0;
let pressId = 0; // bumps on every press/release so a slow getUserMedia can't start a released press

function micErrorMessage(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Microphone access is blocked. Allow the mic for this site in your browser, or type your shirt instead.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "No microphone found. Plug one in, or type your shirt instead.";
  if (name === "NotSupportedError")
    return "This browser won't give the page a microphone. Allow mic access, or type your shirt instead.";
  if (name === "NotReadableError" || name === "AbortError")
    return "The microphone is busy in another app. Close it there, or type your shirt instead.";
  return `Couldn't start the microphone (${e instanceof Error ? e.message : String(e)}). You can still type your shirt.`;
}

async function getStream(): Promise<MediaStream> {
  clearTimeout(releaseTimer);
  if (stream && stream.getAudioTracks().some((t) => t.readyState === "live")) return stream;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined")
    throw new MicError("This browser can't record audio here (it needs HTTPS or localhost). Type your shirt instead.");
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
    return stream;
  } catch (e) {
    throw new MicError(micErrorMessage(e));
  }
}

function scheduleRelease() {
  clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }, KEEP_STREAM_MS);
}

export function isRecording() {
  return recorder?.state === "recording";
}

/** Start recording. Resolves true once recording, false if the press was released first. Throws MicError. */
export async function startRecording(): Promise<boolean> {
  if (isRecording()) return true;
  const id = ++pressId;
  const s = await getStream();
  if (id !== pressId) { scheduleRelease(); return false; } // released while waiting for permission
  const mimeType = MIME_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  recorder = new MediaRecorder(s, mimeType ? { mimeType } : undefined);
  chunks = [];
  recorder.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
  recorder.start();
  startedAt = performance.now();
  return true;
}

/** Stop recording. Resolves the audio, or null if nothing (or too little) was recorded. */
export function stopRecording(): Promise<{ blob: Blob; ms: number } | null> {
  pressId++;
  const r = recorder;
  recorder = null;
  scheduleRelease();
  if (!r || r.state === "inactive") return Promise.resolve(null);
  const ms = performance.now() - startedAt;
  return new Promise((resolve) => {
    r.onstop = () => {
      const blob = new Blob(chunks, { type: r.mimeType || "audio/webm" });
      chunks = [];
      resolve(ms < MIN_RECORDING_MS || blob.size === 0 ? null : { blob, ms });
    };
    r.stop();
  });
}
