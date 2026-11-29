// Versions by comment (owns src/versions/). A list of the drawings this design went through (V1, V2, V3…), the
// numbered comments pinned on the drawing, and which version is on screen or compared. Not part of the contract.
//
// F13 does not edit a drawing: a comment becomes a change_design call that re-sends the whole revised request, and
// F13 redraws the whole garment. With "Only this part" (the default) just the commented part of that new drawing goes
// into the previous version, and a plain size change ("points a little longer") is drawn here, without F13
// (transplant.ts). "Whole redesign" keeps F13's new drawing as it comes.
//
// Versions are recorded by watching the shared store, so every redraw counts, wherever it came from:
//   - a new design (brief typed, chip, import)  -> the list starts over at V1
//   - a comment from the pin layer               -> Vn+1, linked to its pin
//   - a chat / voice design change               -> Vn+1, "From the chat"
//   - undo or "Use this version"                 -> no new version; the matching one becomes current
import { create } from "zustand";
import type { PartName, Sketch, Spec } from "../contract";
import { store, useStore } from "../store";
import { briefUi } from "../brief/ui";
import { PART_LABEL } from "../sketch/SketchPanel";
import { useChat } from "../assistant/chat";
import { useEditLog } from "../voice/router";
import { onlyPart, partCm, resize, resizeOf } from "./transplant";

export interface Version {
  n: number;
  brief: string;
  sketch: Sketch;
  spec: Spec;
  /** The comment that made this version (null for V1 or a chat edit). */
  comment: { pin: number; part: PartName; text: string } | null;
  label: string;
  /** The one part that differs from the version before (unset: the whole garment was drawn again). */
  only?: PartName;
  at: number;
}

export interface Pin {
  n: number;
  part: PartName;
  text: string;
  /** Where on the part it was dropped, as a fraction of the part's box (survives redraws and zoom). */
  fx: number;
  fy: number;
  /** The version it was placed on, and the version it made. */
  on: number;
  made: number | null;
  status: "drawing" | "done" | "failed";
  error?: string;
  at: number;
}

export type Mode = "select" | "comment";

interface VersionsState {
  versions: Version[];
  /** The version the live store shows (null after an undo past the first version, say). */
  current: number | null;
  /** An old version shown read-only instead of the live sketch (null = the live sketch). */
  viewing: number | null;
  /** Two versions side by side. */
  compare: [number, number] | null;
  pins: Pin[];
  mode: Mode;
  /** A comment changes only its part (default), or F13's whole new drawing is kept. */
  onlyThisPart: boolean;
  /** The pin whose comment card is open. */
  open: number | null;
}

export const useVersions = create<VersionsState>()(() => ({
  versions: [], current: null, viewing: null, compare: null, pins: [], mode: "select", onlyThisPart: true, open: null,
}));
const vs = () => useVersions.getState();
const setVs = (p: Partial<VersionsState> | ((s: VersionsState) => Partial<VersionsState>)) => useVersions.setState(p);

export const partLabel = (p: PartName) => PART_LABEL[p] ?? p;
/** The change sent to the edit loop for a comment: "On the collar: points a little longer". */
export function commentToChange(part: PartName, text: string): string {
  const t = text.trim().replace(/\s+/g, " ");
  return `On the ${partLabel(part).toLowerCase()}: ${t.charAt(0).toLowerCase()}${t.slice(1)}`;
}

// ---------- actions ----------

export function setMode(mode: Mode) {
  setVs({ mode, open: mode === "comment" ? vs().open : null });
}

export function openPin(n: number | null) { setVs({ open: n }); }
export function setOnlyThisPart(onlyThisPart: boolean) { setVs({ onlyThisPart }); }

/** The design the pending comment was made on, when only its part may change. */
let before: { brief: string; sketch: Sketch; spec: Spec } | null = null;

/** Drop a numbered pin on a part and turn its comment into a new version. */
export async function comment(part: PartName, text: string, fx: number, fy: number): Promise<void> {
  const t = text.trim();
  const s = store();
  if (!t || !s.brief || s.busy.sketch || s.busy.spec) return;
  if (vs().current == null) ensureV1();
  const n = (vs().pins.at(-1)?.n ?? 0) + 1;
  const pin: Pin = { n, part, text: t, fx, fy, on: vs().current ?? 1, made: null, status: "drawing", at: Date.now() };
  pending = n;
  setVs((st) => ({ pins: [...st.pins, pin], open: n, viewing: null, compare: null }));
  const said = chatText(part, t);
  useChat.getState().add({ who: "you", text: said });
  const t0 = performance.now();
  const change = commentToChange(part, t);
  before = vs().onlyThisPart && s.sketch ? { brief: s.brief, sketch: s.sketch, spec: s.spec } : null;
  if (before && resized(pin)) {
    pending = null;
    logComment(said, change, t0);
    return;
  }
  // one undo step, with whatever is put back after the redraw
  s.beginStep(true);
  try {
    await s.change_design(change);
  } finally {
    store().endStep();
  }
  const made = vs().pins.find((p) => p.n === n);
  logComment(said, change, t0, made?.status === "failed" ? made.error : pending === n ? store().error ?? "F13 didn't draw a new version." : undefined);
  // The redraw lands through the store subscription below; if nothing new was drawn, the comment failed.
  if (pending === n) {
    pending = null;
    updatePin(n, { status: "failed", error: store().error ?? "F13 didn't draw a new version. Try again." });
  }
}

/** A plain size change of the part, drawn here and at once. false: it is a design change, for F13. */
function resized(pin: Pin): boolean {
  const s = store();
  const sketch = s.sketch!;
  const cm = /\d ?cm/i.test(pin.text) ? partCm(sketch, pin.part, s.measurements.backLength) : null;
  const change = resizeOf(pin.part, pin.text, cm);
  const drawn = change && resize(sketch, pin.part, change, s.spec.garment);
  if (!drawn) return false;
  const note = commentToChange(pin.part, pin.text);
  const nextBrief = s.brief ? `${s.brief}; ${note}` : note;
  const nextReq = drawn.request ? `${drawn.request}, ${note}` : drawn.request;
  const nextSketch = nextReq !== drawn.request ? { ...drawn, request: nextReq } : drawn;
  s.beginStep(true);
  const v = addVersion({ brief: nextBrief, sketch: nextSketch, spec: s.spec, only: pin.part, comment: { pin: pin.n, part: pin.part, text: pin.text }, label: `Comment ${pin.n}` });
  s.setBrief(nextBrief);
  s.setSketch(nextSketch);
  store().endStep();
  updatePin(pin.n, { status: "done", made: v });
  setVs({ compare: [pin.on, v], viewing: null });
  return true;
}

export function retryPin(n: number) {
  const p = vs().pins.find((x) => x.n === n);
  if (!p) return;
  setVs((st) => ({ pins: st.pins.filter((x) => x.n !== n) }));
  void comment(p.part, p.text, p.fx, p.fy);
}

export function removePin(n: number) {
  setVs((st) => ({ pins: st.pins.filter((x) => x.n !== n), open: st.open === n ? null : st.open }));
}

export function view(n: number | null) {
  setVs({ viewing: n == null || n === vs().current ? null : n, compare: null });
}

export function compare(a: number, b: number) { setVs({ compare: [a, b], viewing: null }); }
export function closeCompare() { setVs({ compare: null }); }

/** Make a version the live design again (one undo step, so "undo" goes back). */
export function restoreVersion(n: number) {
  const v = vs().versions.find((x) => x.n === n);
  const s = store();
  if (!v || s.busy.sketch || s.busy.spec) return;
  s.beginStep(true);
  s.setBrief(v.brief);
  s.setSketch(v.sketch);
  s.setSpec(v.spec);
  s.endStep();
  setVs({ current: n, viewing: null, compare: null });
}

// ---------- the chat: "Collar: Points a little longer", then what the app did ----------

const chatText = (part: PartName, text: string) => `${partLabel(part)}: ${text}`;

/** Log the finished comment in the edit log, as the router does for a typed or spoken change_design: the narrator
 *  then adds the "did" line and says the change_design confirmation (instead of a generic "Here it is" for the
 *  redraw). The "you" line was added when the comment was sent; it is moved to now so the narrator, which skips a
 *  "you" line it saw in the last few seconds, doesn't log it twice after a long live redraw. */
function logComment(said: string, change: string, t0: number, error?: string) {
  useChat.setState((c) => {
    let i = c.lines.length - 1;
    while (i >= 0 && !(c.lines[i].who === "you" && c.lines[i].text === said)) i--;
    return i < 0 ? {} : { lines: c.lines.map((l, j) => (j === i ? { ...l, at: Date.now() } : l)) };
  });
  const ms = Math.round(performance.now() - t0);
  useEditLog.setState((st) => ({
    entries: [{ text: said, calls: error ? [] : [`change_design · ${change}`], error, doneMs: ms, notWired: [] }, ...st.entries].slice(0, 50),
  }));
}

// ---------- recording versions from the shared store ----------

let pending: number | null = null;      // pin whose comment is being drawn
let step: { kind: "new" | "comment" | "edit"; sketch: Sketch | null } | null = null;

function updatePin(n: number, patch: Partial<Pin>) {
  setVs((st) => ({ pins: st.pins.map((p) => (p.n === n ? { ...p, ...patch } : p)) }));
}

function addVersion(v: Omit<Version, "n" | "at">): number {
  const n = (vs().versions.at(-1)?.n ?? 0) + 1;
  setVs((st) => ({ versions: [...st.versions, { ...v, n, at: Date.now() }], current: n }));
  return n;
}

/** The live design becomes V1 if nothing is recorded yet (a design that existed before this module watched). */
export function ensureV1() {
  const s = store();
  if (vs().versions.length || !s.sketch || !s.brief) return; // the placeholder sketch is not a version
  addVersion({ brief: s.brief, sketch: s.sketch, spec: s.spec, comment: null, label: "First drawing" });
}

function settle() {
  const s = store();
  const st = step;
  step = null;
  if (!st) return;
  const drew = s.sketch && s.sketch !== st.sketch;
  if (st.kind === "comment") {
    const n = pending;
    pending = null;
    if (n == null) return;
    if (!drew) { updatePin(n, { status: "failed", error: s.error ?? "F13 didn't draw a new version. Try again." }); return; }
    const pin = vs().pins.find((p) => p.n === n)!;
    const prev = vs().current;
    let sketch = s.sketch!;
    if (before) {
      const merged = onlyPart(before.sketch, sketch, pin.part, s.spec.garment);
      if (!merged) {
        // F13's answer lacks the part: nothing changes
        const error = `F13's new drawing has no ${partLabel(pin.part).toLowerCase()}, so nothing changed.`;
        useStore.setState({ brief: before.brief, sketch: before.sketch, spec: before.spec });
        updatePin(n, { status: "failed", error });
        return;
      }
      sketch = merged;
    }
    const v = addVersion({ brief: s.brief, sketch, spec: s.spec, only: before ? pin.part : undefined, comment: { pin: n, part: pin.part, text: pin.text }, label: `Comment ${n}` });
    if (sketch !== s.sketch) s.setSketch(sketch);
    updatePin(n, { status: "done", made: v });
    // Show the new version next to the one the comment was made on.
    setVs({ compare: [pin.on ?? prev ?? v - 1, v], viewing: null });
    return;
  }
  if (!drew) return;
  if (st.kind === "new" || !vs().versions.length) {
    setVs({ versions: [], pins: [], current: null, viewing: null, compare: null, open: null });
    addVersion({ brief: s.brief, sketch: s.sketch!, spec: s.spec, comment: null, label: "First drawing" });
  } else {
    addVersion({ brief: s.brief, sketch: s.sketch!, spec: s.spec, comment: null, label: "From the chat" });
  }
}

useStore.subscribe((s, prev) => {
  const busy = s.busy.sketch || s.busy.spec;
  const wasBusy = prev.busy.sketch || prev.busy.spec;
  if (busy && !wasBusy) {
    if (step) return; // sketch done -> spec starts: the same step
    const cur = vs().versions.find((v) => v.n === vs().current);
    const importing = briefUi().task === "importing";
    // runDesign sets the new brief just before it starts drawing; a design change keeps it until the redraw.
    const kind = pending != null ? "comment" : importing || !cur || s.brief !== cur.brief ? "new" : "edit";
    step = { kind, sketch: prev.sketch };
    return;
  }
  if (!busy && wasBusy && step) {
    // The pipeline turns busy.sketch off and busy.spec on in the same tick: settle only if still idle after it.
    queueMicrotask(() => { const now = store(); if (!now.busy.sketch && !now.busy.spec) settle(); });
    return;
  }
  if (busy || step) return;
  // Idle changes: undo / "Use this version" bring back an older drawing; recolours update the current version.
  if (!vs().versions.length && s.sketch && s.brief) {
    ensureV1();
    return;
  }
  if (s.sketch !== prev.sketch) {
    const match = vs().versions.find((v) => v.sketch === s.sketch);
    setVs({ current: match?.n ?? null, viewing: null });
    if (match && s.spec !== match.spec) patchCurrent(s.brief, s.spec);
  } else if (s.spec !== prev.spec && s.brief === prev.brief) {
    // (A brief change while idle is runDesign about to start a new design: not a change to this version.)
    patchCurrent(s.brief, s.spec);
  }
});

function patchCurrent(brief: string, spec: Spec) {
  const n = vs().current;
  if (n == null) return;
  setVs((st) => ({ versions: st.versions.map((v) => (v.n === n ? { ...v, brief, spec } : v)) }));
}

// A design that is already on screen when this module loads (hot reload) becomes V1.
ensureV1();

/** For tests and the console. */
if (typeof window !== "undefined") (window as unknown as { __versions?: unknown }).__versions = { useVersions, comment, restoreVersion, compare, view };
