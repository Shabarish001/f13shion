// The co-pilot's hands: every UI tool mapped to the real function a person's click would call. No DOM clicks here
// (the runner shows the cursor and the spotlight; this file does the work), so a step never depends on a button
// being on screen. Also: what is on screen right now (describeScreen), and a snapshot of the UI so "Undo all" can
// put the screen back as it was.
import type { PartName, Size } from "../contract";
import { store } from "../store";
import { piecesForPart } from "../sketch/partLink";
import { setSketchUi, useSketchUi } from "../sketch/state";
import { setPhysics, usePhysics } from "../three/physics";
import { useView3D } from "../three/viewOptions";
import { useBody, type BodyChoice } from "../three/body";
import type { PoseName } from "../three/scene";
import { useRenderState } from "../render/renderNow";
import { saveSnapshot, snapshotOf } from "../pack/snapshot";
import { compare, comment, restoreVersion, useVersions } from "../versions/store";
import type { Screen } from "../voice/tools";

// ---- screens (Glass registers its router here, so this file needn't import the UI) ----
const PATHS: Record<Screen, string> = { start: "/", sketch: "/sketch", pattern: "/pattern", studio: "/studio" };
let goImpl: ((s: Screen) => void) | null = null;
export function registerGo(fn: (s: Screen) => void) { goImpl = fn; }
export function screen(): Screen {
  const p = location.pathname.replace(/\/$/, "") || "/";
  return (Object.entries(PATHS).find(([, v]) => v === p)?.[0] as Screen | undefined) ?? "start";
}
export function navigate(s: Screen) {
  if (goImpl) goImpl(s);
  else { history.pushState(null, "", PATHS[s]); dispatchEvent(new PopStateEvent("popstate")); }
}

// ---- small waits ----
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((r) => {
  if (signal?.aborted) { r(); return; }
  const onAbort = () => { clearTimeout(t); r(); };
  const t = setTimeout(() => { signal?.removeEventListener("abort", onAbort); r(); }, ms);
  signal?.addEventListener("abort", onAbort, { once: true });
});
export async function settleFrames(n = 2) { for (let i = 0; i < n; i++) await frame(); }

/** Wait until `ok()` (polled every 100 ms) or the time runs out. true if it happened. */
export async function until(ok: () => boolean, ms: number, signal?: AbortSignal): Promise<boolean> {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    if (ok()) return true;
    if (signal?.aborted) return false;
    await sleep(100, signal);
  }
  return ok();
}

// ---- selection ----
export function selectPart(part: PartName): string | null {
  const s = store();
  const ids = piecesForPart(part, s.pieces);
  if (!ids.length && !s.sketch?.parts?.[part]) return `There is no ${part} on this design.`;
  s.selectPart(part, ids, ids[0] ?? null);
  return null;
}
export function selectPiece(id: string): string | null {
  const s = store();
  if (!s.pieces.some((p) => p.id === id)) return `There is no piece "${id}" in this pattern.`;
  s.selectPiece(id);
  return null;
}

// ---- 3D ----
/** Run the drape (re-drop the cloth so it is visible), or stop it. Resolves when it settled, failed, or after `ms`. */
export async function simulate(on: boolean, signal?: AbortSignal, ms = 15_000): Promise<{ status: string; ms: number }> {
  const t0 = performance.now();
  if (!on) { setPhysics(false); return { status: "off", ms: 0 }; }
  const ph = usePhysics.getState();
  // Already dropping (the 3D just opened with physics on): watch it settle. Otherwise drop the cloth again.
  if (!(ph.on && ph.status === "running")) {
    if (ph.on) { setPhysics(false); await settleFrames(2); }
    setPhysics(true);
  }
  await until(() => usePhysics.getState().status === "running", 1500, signal);
  await until(() => ["settled", "failed"].includes(usePhysics.getState().status), ms, signal);
  return { status: usePhysics.getState().status, ms: Math.round(performance.now() - t0) };
}
export const setShading = (mode: "fabric" | "strain") => useView3D.setState({ fitMap: mode === "strain" });
export const setCompareSize = (size: Size | "none") => useView3D.setState({ compare: size === "none" ? null : size });
export const setAvatar = (body: BodyChoice) => useBody.setState({ choice: body });
export const setPose = (pose: PoseName) => useView3D.setState({ pose, runway: false });

// ---- sketch & versions ----
export function sketchView(view: "front" | "back"): string | null {
  if (view === "back" && !store().sketch) return "There is no sketch yet.";
  setSketchUi(view === "back" ? { view, backError: null } : { view });
  return null;
}
export async function addComment(part: PartName, text: string, fx = 0.5, fy = 0.4): Promise<string | null> {
  const s = store();
  if (!s.sketch) return "There is no sketch to comment on yet.";
  if (!s.sketch.parts?.[part]) return `The drawing has no ${part} to pin the comment on.`;
  const before = useVersions.getState().pins.length;
  await comment(part, text, fx, fy);
  const pin = useVersions.getState().pins.at(-1);
  if (useVersions.getState().pins.length === before || !pin) return "The comment wasn't added (the app is busy?).";
  return pin.status === "failed" ? pin.error ?? "The new version wasn't drawn." : null;
}
export function compareVersions(a: number, b: number): string | null {
  const have = new Set(useVersions.getState().versions.map((v) => v.n));
  const missing = [a, b].filter((n) => !have.has(n));
  if (missing.length) return have.size < 2 ? "There is only one version so far." : `There is no version ${missing.join(" or ")}.`;
  compare(a, b);
  return null;
}
export function useVersion(n: number): string | null {
  if (!useVersions.getState().versions.some((v) => v.n === n)) return `There is no version ${n}.`;
  restoreVersion(n);
  return null;
}

// ---- factory pack: open it, then wait for the tab to say it is ready ----
export async function openPackAndWait(language: string, onProgress: (sec: number) => void, signal?: AbortSignal): Promise<{ ok: boolean; ms: number; error?: string; tab: Window | null }> {
  const lang = (language || "en").trim().toLowerCase();
  const s = store();
  if (!s.brief) return { ok: false, ms: 0, error: "Start a design first.", tab: null };
  saveSnapshot(snapshotOf(s));
  const url = `/pack?lang=${encodeURIComponent(lang)}`;
  const tab = window.open(url, "_blank");
  if (!tab) return { ok: false, ms: 0, error: "The browser blocked the new tab. Allow pop-ups for this site.", tab: null };
  const t0 = performance.now();
  let error: string | undefined;
  const ready = await until(() => {
    onProgress(Math.round((performance.now() - t0) / 1000));
    try {
      if (tab.closed) { error = "The pack tab was closed."; return true; }
      const d = tab.document;
      if (d.documentElement.dataset.packReady) return true;
      const e = d.querySelector(".task-error");
      if (e) {
        // "Labelled front sketch (F13)\nF13 failed on the front sketch: …\nRetry" -> the middle line
        const lines = (e as HTMLElement).innerText.split("\n").map((l) => l.trim()).filter((l) => l && l !== "Retry");
        error = `The pack is open in the new tab, but one part failed: ${(lines[1] ?? lines[0] ?? "unknown").slice(0, 160)} (Retry is on the pack).`;
        return true;
      }
    } catch { /* not loaded yet */ }
    return false;
  }, 300_000, signal);
  return { ok: ready && !error, ms: Math.round(performance.now() - t0), error: error ?? (ready ? undefined : "The pack is still being made."), tab };
}

// ---- what a person would see ----
const SCREEN_NAME: Record<Screen, string> = { start: "the start page", sketch: "the sketch", pattern: "the pattern", studio: "the 3D studio" };

export interface ScreenFacts {
  screen: Screen;
  design: string | null;
  size: Size;
  selection: { part: PartName | null; piece: string | null; pieceName: string | null };
  sketchView: "front" | "back";
  physics: { on: boolean; status: string };
  shading: "fabric" | "strain";
  compareSize: Size | null;
  avatar: BodyChoice;
  versions: { current: number | null; count: number; comparing: [number, number] | null };
  busy: string[];
  error: string | null;
  pieces: number;
  render: boolean;
}

export function screenFacts(): ScreenFacts {
  const s = store();
  const v = useVersions.getState();
  const piece = s.pieces.find((p) => p.id === s.selectedPieceId);
  const busy = [s.busy.sketch && "drawing", s.busy.spec && "reading the design", useRenderState.getState().busy && "rendering", useSketchUi.getState().backBusy && "drawing the back"].filter(Boolean) as string[];
  return {
    screen: screen(), design: s.brief || null, size: s.measurements.size,
    selection: { part: s.selectedPart ?? null, piece: s.selectedPieceId, pieceName: piece?.name ?? null },
    sketchView: useSketchUi.getState().view as "front" | "back",
    physics: { on: usePhysics.getState().on, status: usePhysics.getState().status },
    shading: useView3D.getState().fitMap ? "strain" : "fabric", compareSize: useView3D.getState().compare, avatar: useBody.getState().choice,
    versions: { current: v.current, count: v.versions.length, comparing: v.compare }, busy, error: s.error,
    pieces: s.pieces.length, render: !!s.renderImage,
  };
}

/** One or two plain sentences about the screen (English; the runner speaks it). */
export function describeScreen(f = screenFacts()): string {
  const bits: string[] = [`You're on ${SCREEN_NAME[f.screen]}`];
  if (f.design) bits[0] += `, with the ${f.design.split(/[,.]/)[0].toLowerCase()} in size ${f.size}`;
  if (f.screen === "sketch") bits.push(`showing the ${f.sketchView}${f.versions.count ? `, version ${f.versions.current ?? "?"} of ${f.versions.count}` : ""}${f.versions.comparing ? `, comparing V${f.versions.comparing[0]} and V${f.versions.comparing[1]}` : ""}`);
  if (f.screen === "pattern") bits.push(`${f.pieces} pattern pieces${f.render ? " and a photoreal image" : ""}`);
  if (f.screen === "studio") bits.push(`simulation ${f.physics.on ? f.physics.status === "off" ? "on" : f.physics.status : "off"}, ${f.shading} shading${f.compareSize ? `, size ${f.compareSize} on top` : ""}`);
  const sel = f.selection.part ? `the ${f.selection.part}` : f.selection.pieceName ? `the ${f.selection.pieceName.toLowerCase()}` : null;
  const tail = [sel ? `${sel} is selected` : "nothing is selected", f.busy.length ? `still ${f.busy.join(" and ")}` : null, f.error ? `last error: ${f.error.split(/(?<=\.)\s/)[0]}` : null].filter(Boolean);
  return `${bits.join(": ")}. ${tail.join("; ").replace(/^./, (c) => c.toUpperCase())}.`;
}

// ---- undo all: the UI part of a plan ----
export interface UiSnap {
  screen: Screen; physicsOn: boolean; fitMap: boolean; compare: Size | null; body: BodyChoice; pose: PoseName;
  view: "front" | "back"; selPart: PartName | null; selPieces: string[]; selPiece: string | null; versionsCompare: [number, number] | null;
}
export function uiSnap(): UiSnap {
  const s = store();
  const v3 = useView3D.getState();
  return {
    screen: screen(), physicsOn: usePhysics.getState().on, fitMap: v3.fitMap, compare: v3.compare, body: useBody.getState().choice, pose: v3.pose,
    view: useSketchUi.getState().view as "front" | "back", selPart: s.selectedPart ?? null, selPieces: s.selectedPieceIds ?? [], selPiece: s.selectedPieceId,
    versionsCompare: useVersions.getState().compare,
  };
}
export function restoreUi(u: UiSnap) {
  if (usePhysics.getState().on !== u.physicsOn) setPhysics(u.physicsOn);
  useView3D.setState({ fitMap: u.fitMap, compare: u.compare, pose: u.pose });
  useBody.setState({ choice: u.body });
  setSketchUi({ view: u.view });
  const s = store();
  if (u.selPart) s.selectPart(u.selPart, u.selPieces, u.selPiece);
  else s.selectPiece(u.selPiece);
  useVersions.setState({ compare: u.versionsCompare });
  if (screen() !== u.screen) navigate(u.screen);
}
