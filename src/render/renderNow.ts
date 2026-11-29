// "Make it real": capture the 3D view as a PNG, send { image, prompt } to POST /api/render, return the photo.
// The 3D view registers its capture function; renderNow() never throws (the server falls back to F13 or the
// mock photo, and if the server itself is down, the bundled mock is used). Progress and the answering source
// live in useRenderState, our own small store (the contract's Busy stays untouched).
import { create } from "zustand";
import type { Spec } from "../contract";
import { store } from "../store";
import { canDrape } from "../three/sync";
import { colorName } from "../spec/colors";
import mockRenderUrl from "../../mocks/render.png";

export type RenderSource = "astra" | "gemini" | "f13" | "mock";

export const useRenderState = create<{ busy: boolean; source: RenderSource | null; ms: number | null; startedAt: number | null; failed: boolean; shot: string | null }>(() => ({
  busy: false, source: null, ms: null, startedAt: null, failed: false, shot: null,   // shot: the 3D capture the last photo was made from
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
  // a part with an F13 print shows the print's own ground (a skin brings its own), not the colour it had before
  const colours = Object.entries(spec.colors ?? {})
    .filter(([part, c]) => c && spec.prints?.[part as keyof typeof spec.prints]?.type !== "f13")
    .map(([part, c]) => `${PART_LABEL[part] ?? part} ${c}`)
    .join(", ");
  const prints = Object.entries(spec.prints ?? {})
    .filter(([, p]) => p)
    .map(([part, p]) => p!.type === "f13" ? `${PART_LABEL[part] ?? part} in an all-over ${p!.motif ?? "patterned"} print${p!.colors[0] ? ` on a ${colorName(p!.colors[0])} ground` : ""}, replacing any earlier colour` : `${PART_LABEL[part] ?? part} in ${p!.type} (${p!.colors.join(" and ")}, ${p!.widthCm} cm)`)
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
let generation = 0;

/**
 * The photo as a data URL; null for a garment the 3D does not drape yet (the factory pack then uses the sketch).
 * A result that is no longer wanted (a newer render started, or the design changed meanwhile) returns the photo
 * the store already has, so the store's render line keeps it instead of overwriting it.
 */
export async function renderNow(): Promise<string | null> {
  const s0 = store();
  if (!canDrape(s0.spec, s0.pieces, s0.measurements)) { useRenderState.setState({ busy: false, source: null }); return null; }
  const gen = ++generation;
  const t0 = performance.now();
  useRenderState.setState({ busy: true, source: null, ms: null, startedAt: Date.now(), failed: false });
  // the placeholder photo (another garment) only ever shows on the dev pages: in the app a failure says so
  const dev = typeof location !== "undefined" && location.pathname.startsWith("/dev");
  try {
    let image = "";
    try { image = capture ? capture() : await offscreenCapture(); } catch (e) { console.warn("[render] capture failed", e); }
    const shot = image || null;
    const prompt = renderPrompt(store().spec);
    const design = (st: ReturnType<typeof store>) => [st.spec, st.pieces, st.version];
    const before = design(store());
    const stale = () => gen !== generation || design(store()).some((v, i) => v !== before[i]);
    const keep = () => {
      console.info("[render] the design changed or a newer render started: this photo is discarded");
      return gen === generation ? null : store().renderImage;
    };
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
      if (stale()) return keep();
      if (j.source === "mock" && !dev) { useRenderState.setState({ source: null, failed: true }); return null; }
      useRenderState.setState({ source: j.source, shot });
      return j.png;
    } catch (e) {
      console.warn("[render] /api/render failed", e);
      if (!dev) { if (stale()) return keep(); useRenderState.setState({ source: null, failed: true }); return null; }
      const mock = await toDataUrl(mockRenderUrl);
      if (stale()) return keep();
      useRenderState.setState({ source: "mock" });
      return mock;
    }
  } finally {
    if (gen === generation) useRenderState.setState({ busy: false, ms: Math.round(performance.now() - t0), startedAt: null });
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

/** Spins up a headless 768×1024 ShirtView when no 3D panel is mounted, settles physics, and captures the product shot. */
async function offscreenCapture(): Promise<string> {
  if (typeof document === "undefined") return "";
  const [{ ShirtView }, { draped }, { attachPhysics, runFrames }, { bodyFor, useBody }] = await Promise.all([
    import("../three/scene"),
    import("../three/sync"),
    import("../three/physics"),
    import("../three/body"),
  ]);
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-9999px;top:0;width:768px;height:1024px;pointer-events:none;opacity:0";
  document.body.appendChild(host);
  const s = store(), b = useBody.getState();
  const view = new ShirtView(host, s.grading.M);
  const detachPhysics = attachPhysics(view);
  try {
    view.autoTurn = false;
    view.setBody(bodyFor(b.choice, s.spec.garment, s.spec.brief ?? s.brief));
    view.setProportions(b.height, b.inseam);
    view.update({ ...draped(s), spec: s.spec, changed: [], measurements: s.measurements });
    view.finishMorph();
    runFrames(view, 180);
    return view.captureProduct();
  } finally {
    detachPhysics();
    view.dispose();
    host.remove();
  }
}
