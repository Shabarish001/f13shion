// Client side of POST /api/transcribe.

export async function transcribe(wav: Blob): Promise<string> {
  const form = new FormData();
  form.append("audio", wav, "speech.wav");
  let res: Response;
  try {
    res = await fetch("/api/transcribe", { method: "POST", body: form });
  } catch {
    throw new Error("Couldn't reach the server to transcribe. Check your connection, or type your design instead.");
  }
  const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Transcription failed (HTTP ${res.status}). Try again, or type your design.`);
  return body.text ?? "";
}
