// Records the 3D canvas to a WebM clip (MediaRecorder on canvas.captureStream), for the pitch: press record, the
// view turns (and the runway changes pose), the file downloads. Real time: on a slow GPU the clip has as few frames as the screen drew.
export function canRecord(canvas: HTMLCanvasElement): boolean {
  return typeof MediaRecorder !== "undefined" && typeof canvas.captureStream === "function";
}

function mime(): string {
  for (const m of ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]) if (MediaRecorder.isTypeSupported(m)) return m;
  return "";
}

/** Records `seconds` of the canvas; resolves with the clip. stop() ends it early. */
export function recordCanvas(canvas: HTMLCanvasElement, seconds: number, fps = 30): { done: Promise<Blob>; stop: () => void } {
  const stream = canvas.captureStream(fps);
  const type = mime();
  const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<Blob>((resolve, reject) => {
    rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); resolve(new Blob(chunks, { type: type || "video/webm" })); };
    rec.onerror = (e) => reject(e);
  });
  rec.start(250);
  const timer = window.setTimeout(() => rec.state !== "inactive" && rec.stop(), seconds * 1000);
  return { done, stop: () => { clearTimeout(timer); if (rec.state !== "inactive") rec.stop(); } };
}

export function downloadBlob(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 20_000);
}
