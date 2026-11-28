// Client side of POST /api/transcribe.

export async function transcribe(audio: Blob): Promise<string> {
  const ext = audio.type.includes("mp4") ? "mp4" : audio.type.includes("ogg") ? "ogg" : "webm";
  const form = new FormData();
  form.append("audio", audio, `speech.${ext}`);
  let res: Response;
  try {
    res = await fetch("/api/transcribe", { method: "POST", body: form });
  } catch {
    throw new Error("Couldn't reach the server to transcribe. Check it's running, or type your shirt instead.");
  }
  const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Transcription failed (HTTP ${res.status}). Type your shirt instead.`);
  return body.text ?? "";
}
