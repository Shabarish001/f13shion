// Hold-to-talk: press() starts recording, release() stops it, transcribes and hands the text to onText.
// Space bar (when no text field has focus) does the same; Escape while holding throws the take away.
// Errors go to store.error; busy.transcribe is on while the audio is being transcribed.
import { useCallback, useEffect, useRef, useState } from "react";
import { store } from "../store";
import { cancelRecording, level, MicError, startRecording, stopRecording } from "./recorder";
import { transcribe } from "./transcribe";

// Opens the server's connection to the speech model while the user is still talking (throttled).
let lastWarm = 0;
function warmUp() {
  if (Date.now() - lastWarm < 20_000) return;
  lastWarm = Date.now();
  void fetch("/api/transcribe/warm", { method: "POST" }).catch(() => {});
}

export type MicState = "idle" | "starting" | "recording";

export function usePushToTalk(onText: (text: string) => void, meter: React.RefObject<HTMLElement | null>) {
  const [mic, setMic] = useState<MicState>("idle");
  const held = useRef(false);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  // Live input level on the mic button (a CSS variable, so no re-render per frame).
  useEffect(() => {
    if (mic !== "recording") { meter.current?.style.setProperty("--level", "0"); return; }
    let raf = 0;
    const tick = () => { meter.current?.style.setProperty("--level", level().toFixed(3)); raf = requestAnimationFrame(tick); };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [mic, meter]);

  const press = useCallback(async () => {
    if (held.current || store().busy.transcribe) return;
    held.current = true;
    store().setError(null);
    setMic("starting");
    warmUp();
    try {
      const started = await startRecording();
      if (started && held.current) setMic("recording");
      else if (!held.current) setMic("idle");
    } catch (e) {
      held.current = false;
      setMic("idle");
      store().setError(e instanceof MicError ? e.message : `Microphone error: ${String(e)}`);
    }
  }, []);

  const release = useCallback(async () => {
    if (!held.current) return;
    held.current = false;
    setMic("idle");
    const audio = await stopRecording();
    if (!audio) return; // a tap, or released before recording began
    if (!audio.speech) {
      store().setError("Didn't hear anything. Check your mic isn't muted, then hold the button while you speak.");
      return;
    }
    const releasedAt = performance.now();
    store().setBusy("transcribe", true);
    try {
      const text = await transcribe(audio.wav);
      if (!text) {
        store().setError("Didn't catch that. Hold the mic and try again, or type your design.");
        return;
      }
      onTextRef.current(text);
      const ms = Math.round(performance.now() - releasedAt);
      console.info(`[brief] ${Math.round(audio.ms)} ms of speech transcribed ${ms} ms after release: ${text}`);
      (window as unknown as { __lastTranscribeMs?: number }).__lastTranscribeMs = ms;
    } catch (e) {
      store().setError(e instanceof Error ? e.message : String(e));
    } finally {
      store().setBusy("transcribe", false);
    }
  }, []);

  const cancel = useCallback(() => {
    if (!held.current) return;
    held.current = false;
    cancelRecording();
    setMic("idle");
  }, []);

  useEffect(() => {
    const typing = (el: Element | null) =>
      !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape" && held.current) { e.preventDefault(); cancel(); return; }
      if (e.code !== "Space" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(document.activeElement)) return;
      e.preventDefault();
      // A focused chip/send button would fire a click on space keyup; drop its focus first.
      const el = document.activeElement;
      if (el instanceof HTMLButtonElement && !el.classList.contains("brief-mic")) el.blur();
      press();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !held.current) return;
      e.preventDefault();
      release();
    };
    const blur = () => { if (held.current) release(); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [press, release, cancel]);

  return { mic, press, release };
}
