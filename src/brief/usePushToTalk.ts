// Hold-to-talk: press() starts recording, release() stops it, transcribes and hands the text to onText.
// Errors go to store.error; busy.transcribe is on while the audio is being transcribed.
import { useCallback, useEffect, useRef, useState } from "react";
import { store } from "../store";
import { MicError, startRecording, stopRecording } from "./recorder";
import { transcribe } from "./transcribe";

export type MicState = "idle" | "starting" | "recording";

export function usePushToTalk(onText: (text: string) => void) {
  const [mic, setMic] = useState<MicState>("idle");
  const held = useRef(false);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  const press = useCallback(async () => {
    if (held.current) return;
    held.current = true;
    store().setError(null);
    setMic("starting");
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
    if (!audio) return; // too short, or released before recording began
    const releasedAt = performance.now();
    store().setBusy("transcribe", true);
    try {
      const text = await transcribe(audio.blob);
      if (!text) {
        store().setError("Didn't catch that. Hold the mic and try again, or type your shirt.");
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

  // Space bar = push-to-talk when no text field (or other control) has focus.
  useEffect(() => {
    const typing = (el: Element | null) =>
      !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);
    const down = (e: KeyboardEvent) => {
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
  }, [press, release]);

  return { mic, press, release };
}
