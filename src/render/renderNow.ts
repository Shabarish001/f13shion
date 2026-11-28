// "Make it real": capture the 3D view as a PNG, send { image, prompt } to POST /api/render, return the photo.
// The 3D view registers its capture function; renderNow() never throws (the server falls back to F13 or the
// mock photo, and if the server itself is down, the bundled mock is used). Progress and the answering source
// live in useRenderState, our own small store (the contract's Busy stays untouched).
import { create } from "zustand";
import type { Spec } from "../contract";
import { store } from "../store";
import { canDrape } from "../three/sync";
import mockRenderUrl from "../../mocks/render.png";

export type RenderSource = "astra" | "gemini" | "f13" | "mock";

export const useRenderState = create<{ busy: boolean; source: RenderSource | null; ms: number | null; startedAt: number | null }>(() => ({
  busy: false, source: null, ms: null, startedAt: null,
}));

let capture: (() => string) | null = null;

/** The 3D view calls this on mount; the returned function unregisters it. */
export function registerCapture(fn: () => string): () => void {
  capture = fn;
  return () => { if (capture === fn) capture = null; };
}

const PART_LABEL: Record<string, string> = { body: "body", sleeve: "sleeves", cuff: "cuffs", collar: "collar", pocket: "pocket", placket: "placket", yoke: "yoke" };

/** Prompt from the spec: garment, fabric, colours, prints, details, then the photo instruction. */
export function renderPrompt(spec: Spec): string {
  const colours = Object.entries(spec.colors ?? {})
    .filter(([, c]) => c)
    .map(([part, c]) => `${PART_LABEL[part] ?? part} ${c}`)
    .join(", ");
  const prints = Object.entries(spec.prints ?? {})
    .filter(([, p]) => p)
    .map(([part, p]) => `${PART_LABEL[part] ?? part} in ${p!.type} (${p!.colors.join(" and ")}, ${p!.widthCm} cm)`)
    .join(", ");
  const details = [
    spec.collar !== "none" && `${spec.collar} collar`,
    spec.sleeve !== "none" && `${spec.sleeve} sleeves`,
    spec.cuff !== "none" && spec.sleeve === "long" && `${spec.cuff} cuffs`,
    spec.pocket !== "none" && `${spec.pocket} pocket`,
    `${spec.fit} fit`,
  ].filter(Boolean).join(", ");
  return [
    `Studio product photo: a ${spec.fabric || "cotton"} ${spec.garment || "shirt"}, ${details}.`,
    colours && `Colours: ${colours}.`,
    prints && `Prints: ${prints}.`,
    "Same garment, same colours and proportions as the 3D image, on a mannequin, soft studio light, plain light background, photorealistic fabric.",
  ].filter(Boolean).join(" ");
}

/** The photo as a data URL; null for a garment the 3D does not drape yet (the factory pack then uses the sketch). */
export async function renderNow(): Promise<string | null> {
  const s0 = store();
  if (!canDrape(s0.spec, s0.pieces)) { useRenderState.setState({ busy: false, source: null }); return null; }
  const t0 = performance.now();
  useRenderState.setState({ busy: true, source: null, ms: null, startedAt: Date.now() });
  try {
    let image = "";
    try { image = capture?.() ?? ""; } catch (e) { console.warn("[render] capture failed", e); }
    const prompt = renderPrompt(store().spec);
    const design = (st: ReturnType<typeof store>) => [st.spec, st.pieces, st.version];
    const before = design(store());
    try {
      const r = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image, prompt }),
        signal: AbortSignal.timeout(32_000),
      });
      const j = await r.json();
      if (!r.ok || typeof j.png !== "string") throw new Error(j.error ?? `HTTP ${r.status}`);
      console.info(`[render] ${j.source}${j.cached ? " (cache)" : ""} in ${j.ms} ms`, j.tried ?? "");
      // the design changed while we waited: this photo shows the old one, so drop it
      if (design(store()).some((v, i) => v !== before[i])) {
        console.info("[render] the design changed during the render: photo discarded");
        useRenderState.setState({ source: null });
        return null;
      }
      useRenderState.setState({ source: j.source });
      return j.png;
    } catch (e) {
      console.warn("[render] /api/render failed, showing the bundled mock", e);
      useRenderState.setState({ source: "mock" });
      return await toDataUrl(mockRenderUrl);
    }
  } finally {
    useRenderState.setState({ busy: false, ms: Math.round(performance.now() - t0), startedAt: null });
  }
}

async function toDataUrl(url: string): Promise<string> {
  try {
    const blob = await (await fetch(url)).blob();
    return await new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = rej;
      fr.readAsDataURL(blob);
    });
  } catch { return url; }
}
