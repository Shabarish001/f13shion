// Mark a zone of the garment and ask for a change (studio). A mark is a set of brush dabs in piece cm (the pattern's
// own coordinates), so it is the same zone on the 3D cloth (paint3d.ts) and on the 2D pattern (PatternMark.tsx), and
// it survives a rebuild of the pattern. With a mark made, a small box asks what should change there:
//   apply      -> the change runs on the pattern (the source of truth) as one co-pilot plan and one undo step; the 3D
//                 settles again with the new pattern and the zone flashes for a moment
//   recommend  -> the mark is kept as a numbered pin with its note; someone approves it later (then it applies) or
//                 dismisses it. Kept in this browser (localStorage), per design.
// Common edits are planned here, without a model (offline, en/es/de): longer / shorter / wider / tighter, "remove the
// pocket", a colour. Anything else goes through the 3D comment planner (src/agent/comments3dState.planFor).
import { create } from "zustand";
import type { PartName, Piece } from "../contract";
import { store, useStore } from "../store";
import { measureCall, planFor, type C3Kind } from "../agent/comments3dState";
import { whereOf } from "../region/place";
import { partForPiece } from "../sketch/partLink";
import type { Call } from "../voice/tools";

/** One brush dab: a point on a piece (cm) and its radius (cm). */
export interface Dab { pieceId: string; x: number; y: number; r: number }

export interface Mark {
  dabs: Dab[];
  /** Where the box opens (client px): where the drag ended. */
  cx: number;
  cy: number;
  /** "3d" or "pattern": where it was drawn. */
  from: "3d" | "pattern";
  /** The selection box on screen (client px), when the mark was drawn as a box. */
  rect?: { x0: number; y0: number; x1: number; y1: number };
}

export interface Recommendation {
  n: number;
  dabs: Dab[];
  text: string;
  where: string;
  pieceId: string;
  x: number;
  y: number;
  status: "open" | "applying" | "approved" | "dismissed" | "failed";
  note?: string;
  at: number;
  brief: string;
}

interface MarkUi {
  /** MARK mode: a plain (left-button) drag on the garment paints instead of pulling the cloth. */
  mode: boolean;
  /** The drag in progress or the finished mark waiting for its change. */
  mark: Mark | null;
  painting: boolean;
  /** The box for the mark is open. */
  asking: boolean;
  /** The applied zone flashes until this time (ms, performance.now()). */
  flashUntil: number;
  flashDabs: Dab[];
  /** Status line of the last applied change. */
  last: { text: string; status: "working" | "done" | "failed"; note?: string } | null;
  recs: Recommendation[];
  /** The recommendation whose card is open / whose zone is shown. */
  open: number | null;
  brush: number;
}

const KEY = "f13shion.marks.v1";
const loadRecs = (): Recommendation[] => {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? "[]") as Recommendation[]).map((r) => (r.status === "applying" ? { ...r, status: "open" } : r)); } catch { return []; }
};

export const useMark = create<MarkUi>()(() => ({
  mode: false, mark: null, painting: false, asking: false, flashUntil: 0, flashDabs: [], last: null,
  recs: typeof localStorage === "undefined" ? [] : loadRecs(), open: null, brush: 4,
}));
export const markUi = () => useMark.getState();
useMark.subscribe((s, p) => { if (s.recs !== p.recs) try { localStorage.setItem(KEY, JSON.stringify(s.recs)); } catch { /* blocked */ } });

export const FLASH_MS = 3000;

// ---------- painting ----------
/** Start a new mark (the old one goes). */
export function beginMark(from: Mark["from"]) {
  useMark.setState({ mark: { dabs: [], cx: 0, cy: 0, from }, painting: true, asking: false, open: null });
}

/** Add a dab where the brush is; dabs closer than a third of the radius to the last one on that piece are skipped. */
export function addDab(pieceId: string, x: number, y: number) {
  const s = markUi();
  if (!s.mark) return;
  const r = s.brush;
  const dabs = s.mark.dabs;
  for (let i = dabs.length - 1; i >= Math.max(0, dabs.length - 8); i--) {
    const d = dabs[i];
    if (d.pieceId === pieceId && Math.hypot(d.x - x, d.y - y) < r / 3) return;
  }
  useMark.setState({ mark: { ...s.mark, dabs: [...dabs, { pieceId, x, y, r }] } });
}

/** A dab with its own radius (a box selection: one per ray hit, sized to the ray spacing). */
export function addDabR(pieceId: string, x: number, y: number, r: number) {
  const s = markUi();
  if (!s.mark) return;
  s.mark.dabs.push({ pieceId, x, y, r });   // filled in one go before endMark publishes the mark
}

/** The drag ended at (cx, cy): light the marked pieces in both views and open the box (nothing marked: drop it). */
export function endMark(cx: number, cy: number) {
  const s = markUi();
  if (!s.mark || !s.mark.dabs.length) { useMark.setState({ mark: null, painting: false, asking: false }); return; }
  useMark.setState({ mark: { ...s.mark, dabs: [...s.mark.dabs], cx, cy }, painting: false, asking: true });
  lightPieces(s.mark.dabs);
}

export function clearMark() {
  useMark.setState({ mark: null, painting: false, asking: false });
}

/** Light every marked piece in the 3D and on the pattern (contract v2.3 selection), the main one first. */
function lightPieces(dabs: Dab[]) {
  const ids = byPiece(dabs).map((g) => g.pieceId);
  useStore.setState({ selectedPieceIds: ids, selectedPieceId: ids[0] ?? null, selectedPart: null });
}

/** The marked pieces, the most marked first, each with the centre of its dabs. */
export function byPiece(dabs: Dab[]): { pieceId: string; n: number; x: number; y: number }[] {
  const m = new Map<string, { pieceId: string; n: number; x: number; y: number }>();
  for (const d of dabs) {
    const g = m.get(d.pieceId) ?? { pieceId: d.pieceId, n: 0, x: 0, y: 0 };
    g.n++; g.x += d.x; g.y += d.y;
    m.set(d.pieceId, g);
  }
  return [...m.values()].map((g) => ({ ...g, x: g.x / g.n, y: g.y / g.n })).sort((a, b) => b.n - a.n);
}

/** What the mark covers, in words: "left sleeve, cuff (left)". */
export function describe(dabs: Dab[], pieces: Piece[] = store().pieces): { where: string; pieces: Piece[]; parts: PartName[] } {
  const groups = byPiece(dabs);
  const ps = groups.map((g) => pieces.find((p) => p.id === g.pieceId)).filter((p): p is Piece => !!p);
  const parts = [...new Set(ps.map((p) => partForPiece(p)).filter((p): p is PartName => !!p))];
  const first = ps[0], g0 = groups[0];
  const where = first ? [whereOf(first, g0.y), ...ps.slice(1, 3).map((p) => p.name.toLowerCase())].join(", ") : "garment";
  return { where, pieces: ps, parts };
}

// ---------- what the change means (local, offline) ----------
// Spanish and German length / width words read as the English ones measureCall knows.
const SYN: [RegExp, string][] = [
  [/\b(m[aá]s\s+larg[oa]s?|alarg\w*|prolong\w*|l[äa]nger|verl[äa]nger\w*)\b/gi, "longer"],
  [/\b(m[aá]s\s+cort[oa]s?|acort\w*|k[üu]rzer|k[üu]rz\w*)\b/gi, "shorter"],
  [/\b(m[aá]s\s+anch[oa]s?|ensanch\w*|m[aá]s\s+holgad[oa]s?|m[aá]s\s+suelt[oa]s?|weiter|breiter|lockerer)\b/gi, "wider"],
  [/\b(m[aá]s\s+estrech[oa]s?|m[aá]s\s+ajustad[oa]s?|entall\w*|estrech\w*|enger|schmaler)\b/gi, "tighter"],
  [/\b(un poco|ein bisschen|etwas)\b/gi, "a little"],
  [/\b(mucho|viel)\b/gi, "a lot"],
];
export function normalize(text: string): string {
  let t = text;
  for (const [re, en] of SYN) t = t.replace(re, en);
  return t;
}

const REMOVE = /\b(remove|delete|take (off|away)|get rid of|drop|without|quita\w*|quitar|elimina\w*|sin|saca\w*|borra\w*|entfern\w*|ohne|weg)\b/i;
const ADD = /\b(add|put|place|a[ñn]ade\w*|agrega\w*|pon(er|le)?|hinzuf[üu]g\w*|f[üu]g\w* hinzu)\b/i;
const POCKET = /\b(pockets?|bolsillos?|taschen?|brusttasche)\b/i;

export interface Planned { calls: Call[]; kind: C3Kind | "remove" | "add" | "ease"; pieceId: string; x: number; y: number; where: string; ease?: number }

/** The plan for a change asked on a mark. Measurement, pocket and colour edits never need the network. */
export function planMark(text: string, dabs: Dab[], s = store()): Planned | null {
  const groups = byPiece(dabs);
  if (!groups.length) return null;
  const t = normalize(text.trim());
  const pieces = groups.map((g) => ({ g, p: s.pieces.find((q) => q.id === g.pieceId) })).filter((e): e is { g: typeof groups[0]; p: Piece } => !!e.p);
  if (!pieces.length) return null;
  const main = pieces[0];
  const base = { pieceId: main.p.id, x: main.g.x, y: main.g.y, where: whereOf(main.p, main.g.y) };

  // "remove the pocket" (or "remove this" on a pocket)
  if (REMOVE.test(t)) {
    const pocket = s.pieces.filter((p) => /pocket/.test(p.pattern) || /pocket/i.test(p.id));
    const marked = pieces.find((e) => /pocket|flap/.test(e.p.pattern));
    const target = marked?.p ?? (POCKET.test(t) ? pocket[0] : undefined);
    if (target) return { ...base, calls: [{ name: "remove_piece", args: { id: target.id } }], kind: "remove" };
  }
  if (ADD.test(t) && POCKET.test(t) && !s.pieces.some((p) => /pocket/.test(p.pattern))) {
    return { ...base, calls: [{ name: "add_piece", args: { type: "pocket" } }], kind: "add" };
  }
  // longer / shorter / wider / tighter: the first marked piece whose dimension it is (a sleeve before its cuff)
  for (const e of pieces) {
    const m = measureCall(t, e.p, s.measurements as unknown as Record<string, number>);
    // wider / tighter across the body is ease on the garment: the chest measurement is the BODY's, and the 3D's
    // person grows with it (src/mark/ease.ts)
    const ma = m?.args as { name?: string; cm?: number } | undefined;
    if (m && ma?.name === "chest") {
      const d = Number(ma.cm) - s.measurements.chest;
      return { pieceId: e.p.id, x: e.g.x, y: e.g.y, where: whereOf(e.p, e.g.y), calls: [], kind: "ease", ease: d };
    }
    if (m) return { pieceId: e.p.id, x: e.g.x, y: e.g.y, where: whereOf(e.p, e.g.y), calls: [m], kind: "measure" };
  }
  const r = planFor(t, main.p, main.g.x, main.g.y);
  return { ...base, ...r };
}

// ---------- apply / recommend ----------
const free = async () => {
  const [{ isBusy }, { isAgentBusy }] = await Promise.all([import("../brief/submit"), import("../agent/runner")]);
  while (isBusy() || isAgentBusy()) await new Promise((r) => setTimeout(r, 150));
};

/** Run a change on a zone: one plan, then the zone flashes on the new pattern and the settled 3D. */
async function run(text: string, dabs: Dab[]): Promise<{ ok: boolean; note?: string }> {
  await free();
  const plan = planMark(text, dabs);
  if (!plan) return { ok: false, note: "That zone isn't on the garment any more." };
  if (plan.kind === "ease") {
    const { addEase } = await import("./ease");
    const r = addEase(plan.ease ?? 0);
    useMark.setState({ flashDabs: dabs, flashUntil: performance.now() + FLASH_MS });
    lightPieces(dabs);
    return { ok: true, note: `chest ease ${r.from > 0 ? "+" : ""}${r.from} → ${r.to > 0 ? "+" : ""}${r.to} cm on the pattern` };
  }
  const { runPlan } = await import("../agent/runner");
  const local = plan.kind !== "comment" && plan.kind !== "design";
  const results = await runPlan(`“${text}” · ${plan.where}`, plan.calls, { source: "text", ...(local ? { stayOn: "studio" as const } : {}) });
  const bad = results.find((r) => !r.ok);
  if (bad || !results.length) return { ok: false, note: bad?.error ?? "Stopped." };
  // the zone flashes on the rebuilt pattern and on the cloth, and its pieces stay lit
  useMark.setState({ flashDabs: dabs, flashUntil: performance.now() + FLASH_MS });
  lightPieces(dabs);
  return { ok: true, note: results.map((r) => r.note).filter(Boolean).join(" · ") || "done" };
}

/** Apply the change asked on the current mark. */
export async function applyMark(text: string): Promise<void> {
  const s = markUi();
  const t = text.trim();
  if (!s.mark || !t) return;
  const dabs = s.mark.dabs;
  useMark.setState({ asking: false, last: { text: t, status: "working" } });
  try {
    const r = await run(t, dabs);
    useMark.setState({ last: { text: t, status: r.ok ? "done" : "failed", note: r.note } });
  } catch (e) {
    useMark.setState({ last: { text: t, status: "failed", note: e instanceof Error ? e.message : String(e) } });
  }
  if (markUi().mark?.dabs === dabs) useMark.setState({ mark: null });
}

let nextN = 1 + Math.max(0, ...loadRecsSafe().map((r) => r.n));
function loadRecsSafe(): Recommendation[] { try { return typeof localStorage === "undefined" ? [] : loadRecs(); } catch { return []; } }

/** Keep the current mark as a recommendation (a pin with its note); nothing changes yet. */
export function recommendMark(text: string): Recommendation | null {
  const s = markUi();
  const t = text.trim();
  if (!s.mark || !t) return null;
  const g = byPiece(s.mark.dabs)[0];
  const piece = store().pieces.find((p) => p.id === g.pieceId);
  const rec: Recommendation = {
    n: nextN++, dabs: s.mark.dabs, text: t, where: piece ? describe(s.mark.dabs).where : "garment",
    pieceId: g.pieceId, x: g.x, y: g.y, status: "open", at: Date.now(), brief: store().brief,
  };
  useMark.setState({ recs: [...s.recs, rec], mark: null, asking: false });
  return rec;
}

const patchRec = (n: number, p: Partial<Recommendation>) => useMark.setState((s) => ({ recs: s.recs.map((r) => (r.n === n ? { ...r, ...p } : r)) }));

/** Approve a recommendation: its change applies as if asked now. */
export async function approveRec(n: number): Promise<void> {
  const r = markUi().recs.find((q) => q.n === n);
  if (!r || r.status === "applying") return;
  patchRec(n, { status: "applying", note: undefined });
  try {
    const res = await run(r.text, r.dabs);
    patchRec(n, { status: res.ok ? "approved" : "failed", note: res.note });
  } catch (e) {
    patchRec(n, { status: "failed", note: e instanceof Error ? e.message : String(e) });
  }
}
export function dismissRec(n: number) { patchRec(n, { status: "dismissed" }); if (markUi().open === n) useMark.setState({ open: null }); }
export function reopenRec(n: number) { patchRec(n, { status: "open", note: undefined }); }
export function deleteRec(n: number) { useMark.setState((s) => ({ recs: s.recs.filter((r) => r.n !== n), open: s.open === n ? null : s.open })); }
export function openRec(n: number | null) {
  useMark.setState({ open: n });
  const r = n == null ? null : markUi().recs.find((q) => q.n === n);
  if (r) lightPieces(r.dabs);
}

/** The dabs to draw on a piece now: the mark, the open recommendation's zone, the flash. */
export function zonesNow(s: MarkUi = markUi()): { dabs: Dab[]; kind: "mark" | "rec" | "flash" }[] {
  const out: { dabs: Dab[]; kind: "mark" | "rec" | "flash" }[] = [];
  if (s.mark?.dabs.length) out.push({ dabs: s.mark.dabs, kind: "mark" });
  const r = s.open != null ? s.recs.find((q) => q.n === s.open) : null;
  if (r) out.push({ dabs: r.dabs, kind: "rec" });
  if (s.flashDabs.length && performance.now() < s.flashUntil) out.push({ dabs: s.flashDabs, kind: "flash" });
  return out;
}

export function setMarkMode(on = !markUi().mode) {
  useMark.setState({ mode: on });
}

// test hook (Playwright)
if (typeof window !== "undefined") {
  (window as unknown as { __mark?: unknown }).__mark = { state: () => markUi(), plan: (t: string) => planMark(t, markUi().mark?.dabs ?? []) };
}
