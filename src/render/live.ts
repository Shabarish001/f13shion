// Live realism: the photoreal image follows the design. With Live on (the default, remembered), every change to
// the design (spec, pattern pieces, version, measurements) schedules a new render 2.5 s after the last change;
// in the 3D studio it also waits for the cloth to settle, so the photo is made from the hung garment, not a
// falling one. One render at a time: a change during a render runs one more right after it.
//
// The last good photo stays on screen while the next one is made (store.renderImage is cleared on every change
// by three/sync.ts, so the factory pack never gets a photo of an older design; the photo shown here is ours).
// `fresh` says whether the photo on screen shows the design as it is now.
import { create } from "zustand";
import { store, useStore } from "../store";
import { canDrape } from "../three/sync";
import { usePhysics } from "../three/physics";
import { current3D } from "../three/Shirt3D";
import { useRenderState, type RenderSource } from "./renderNow";

const KEY = "f13shion.liveReal";
const DEBOUNCE_MS = 2500;
const SETTLE_MAX_MS = 9000;

export interface LiveReal {
  /** Re-render on every change. */
  auto: boolean;
  /** The last good photo (kept while the next one is made) and the 3D capture it was made from. */
  photo: string | null;
  shot: string | null;
  source: RenderSource | null;
  /** The photo shows the design as it is now. */
  fresh: boolean;
  /** A change is waiting for the debounce or for the cloth to settle; when it fires (ms epoch). */
  dueAt: number | null;
  /** When the photo on screen was made, and how many were made this session. */
  at: number | null;
  count: number;
  /** The last automatic render for this design failed: not retried until the design changes. */
  failedSig: string | null;
}

const saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
export const useLiveReal = create<LiveReal>(() => ({
  auto: saved !== "0", photo: null, shot: null, source: null, fresh: false, dueAt: null, at: null, count: 0, failedSig: null,
}));

export function setLiveAuto(on: boolean) {
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* private mode */ }
  useLiveReal.setState({ auto: on });
  if (on && !useLiveReal.getState().fresh) schedule(400);
  if (!on) cancel();
}

/** Identity of the design a photo shows (object identity: the store replaces these on every edit). */
type Sig = readonly unknown[];
const sigOf = (s: ReturnType<typeof store>): Sig => [s.spec, s.pieces, s.version, s.measurements];
const same = (a: Sig | null, b: Sig) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);
let photoSig: Sig | null = null;
let sigCounter = 0;
const sigIds = new WeakMap<object, number>();
const sigKey = (sig: Sig) => sig.map((v) => (v && typeof v === "object" ? (sigIds.get(v) ?? (sigIds.set(v, ++sigCounter), sigCounter)) : String(v))).join(":");

/** Can a photo be made of the design as it is now? */
export function canRender(): boolean {
  const s = store();
  return !!s.brief && canDrape(s.spec, s.pieces, s.measurements);
}

/** Render now (the Render buttons): the same path as the automatic one. */
export async function renderReal(): Promise<void> {
  cancel();
  await run(true);
}

let timer: ReturnType<typeof setTimeout> | null = null;
let again = false;

function cancel() {
  if (timer) clearTimeout(timer);
  timer = null;
  useLiveReal.setState({ dueAt: null });
}

function schedule(ms = DEBOUNCE_MS) {
  if (!useLiveReal.getState().auto || !canRender()) { cancel(); return; }
  if (timer) clearTimeout(timer);
  useLiveReal.setState({ dueAt: Date.now() + ms });
  timer = setTimeout(() => { timer = null; void whenSettled().then(() => run(false)); }, ms);
}

/** In the studio, wait until the cloth hangs still (at most SETTLE_MAX_MS). Off-screen renders settle on their own. */
function whenSettled(): Promise<void> {
  if (!current3D() || usePhysics.getState().status !== "running") return Promise.resolve();
  return new Promise((done) => {
    const t = setTimeout(finish, SETTLE_MAX_MS);
    const off = usePhysics.subscribe((p) => { if (p.status !== "running") finish(); });
    function finish() { clearTimeout(t); off(); done(); }
  });
}

async function run(manual: boolean) {
  if (!canRender()) { useLiveReal.setState({ dueAt: null }); return; }
  if (useRenderState.getState().busy) { again = true; return; }
  const sig = sigOf(store());
  if (!manual && useLiveReal.getState().failedSig === sigKey(sig)) return;
  useLiveReal.setState({ dueAt: null });
  try { await store().render(); }
  catch (e) { console.warn("[live] render failed", e); }
  const img = store().renderImage;
  if (!img) useLiveReal.setState({ failedSig: sigKey(sig) });
  if (again) { again = false; if (!useLiveReal.getState().fresh) schedule(600); }
}

// A photo landed for the design on screen: show it, remember what it shows.
useStore.subscribe((s, prev) => {
  if (s.renderImage && s.renderImage !== prev.renderImage) {
    photoSig = sigOf(s);
    const r = useRenderState.getState();
    useLiveReal.setState((l) => ({ photo: s.renderImage, shot: r.shot, source: r.source, fresh: true, at: Date.now(), count: l.count + 1, failedSig: null }));
    return;
  }
  const sig = sigOf(s);
  if (same(sigOf(prev), sig)) return;
  // the design changed: the photo on screen is now an earlier version of it
  if (useLiveReal.getState().fresh && !same(photoSig, sig)) useLiveReal.setState({ fresh: false });
  if (!same(photoSig, sig)) {
    if (useRenderState.getState().busy) again = true;
    schedule();
  }
});

// a design that becomes renderable (the pattern just got built) with no photo yet: start right away
useStore.subscribe((s, prev) => {
  if (s.pieces !== prev.pieces && !useLiveReal.getState().photo && canRender()) schedule(800);
});
