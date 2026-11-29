// Comments on the 3D garment (studio "Comment" mode). Click the cloth: a raycast gives the piece and the point on it
// in piece cm; type what should change there. The comment runs as a co-pilot plan (runner.runPlan), one undo step:
//   "make this longer / shorter / tighter / looser"  -> set_measurement on that piece's dimension (sleeve, back length,
//                                                      chest, neck, wrist, shoulder), drawn here, no network
//   "put the logo here" / "make this navy"           -> place_graphic at that point / recolor that part
//                                                      (the region tool's sentence parser, src/region/ops.regionCalls)
//   anything else                                    -> comment(part, text): a numbered pin on the sketch at the same
//                                                      spot and a new version (src/versions/store.comment)
// The pin is a numbered billboard that rides on the cloth (it follows the nearest vertex of the piece, so it moves
// with the drape, the pose and the orbit) and dims when the garment turns it away.
import * as THREE from "three";
import { create } from "zustand";
import type { CoreMeasurement, PartName, Piece } from "../contract";
import { store } from "../store";
import { current3D, onPick } from "../three/Shirt3D";
import type { ShirtView } from "../three/scene";
import { partForPiece } from "../sketch/partLink";
import { regionCalls } from "../region/ops";
import { defaultWidth, whereOf } from "../region/place";
import type { Target } from "../region/state";
import type { Call } from "../voice/tools";
import { isAgentBusy, runPlan } from "./runner";

export type C3Kind = "measure" | "graphic" | "recolor" | "comment" | "design";
export interface Comment3D {
  n: number;
  pieceId: string;
  pieceName: string;
  /** The point on the piece, in piece cm (the pattern's own coordinates). */
  x: number;
  y: number;
  where: string;
  text: string;
  kind?: C3Kind;
  status: "working" | "done" | "failed";
  note?: string;
  resolved?: boolean;
  /** The design it was made on (pins of another design don't show). */
  brief: string;
}
export interface Draft { pieceId: string; pieceName: string; x: number; y: number; where: string; cx: number; cy: number }

interface C3State { mode: boolean; draft: Draft | null; items: Comment3D[] }
export const useC3 = create<C3State>()(() => ({ mode: false, draft: null, items: [] }));
const c3 = () => useC3.getState();
const patch = (n: number, p: Partial<Comment3D>) => useC3.setState((s) => ({ items: s.items.map((c) => (c.n === n ? { ...c, ...p } : c)) }));

// ---------- picking ----------
const ray = new THREE.Raycaster();
// The cloth moves its vertices every frame without refreshing the geometry's bounds, and three.js skips a mesh whose
// (stale) bounding sphere the ray misses: refresh the bounds before every pick.
const meshes = (view: ShirtView) => view.garment.children.filter((c) => {
  const m = c as THREE.Mesh;
  if (!m.isMesh || !c.visible) return false;
  m.geometry.computeBoundingSphere(); m.geometry.computeBoundingBox();
  return true;
});

/** The piece and the point on it (piece cm) under a client point, or null. */
export function pickPoint(view: ShirtView, clientX: number, clientY: number): { pieceId: string; x: number; y: number } | null {
  const r = view.renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), view.camera);
  const hit = ray.intersectObjects(meshes(view), false)[0];
  const id = hit?.object.userData.pieceId as string | undefined;
  const o = id ? view.objects.get(id) : undefined;
  if (!hit || !o || !hit.uv) return null;
  const [x0, y0, x1, y1] = o.piece.bbox;   // the mesh's uv is the piece box (scene.ts)
  return { pieceId: id!, x: x0 + hit.uv.x * (x1 - x0), y: y0 + (1 - hit.uv.y) * (y1 - y0) };
}

/** Comment mode on or off. On: a click on the garment opens the comment box there instead of selecting. */
export function setCommentMode(on = !c3().mode) {
  useC3.setState({ mode: on, draft: on ? c3().draft : null });
  if (on) current3D()?.holdStill();   // a still target: no slow turn while aiming
  onPick.fn = on ? (view, x, y) => {
    const p = pickPoint(view, x, y);
    if (!p) return false;
    const piece = store().pieces.find((q) => q.id === p.pieceId);
    if (!piece) return false;
    view.holdStill();   // no slow turn while typing
    useC3.setState({ draft: { ...p, pieceName: piece.name, where: whereOf(piece, p.y), cx: x, cy: y } });
    return true;
  } : null;
}

// ---------- the pin rides on the cloth ----------
const near = new Map<number, { flat: unknown; i: number }>();
const v = new THREE.Vector3(), dir = new THREE.Vector3();

/** Where a comment is on screen now (client px), and whether the cloth hides it. null: its piece isn't shown. */
export function screenOf(view: ShirtView, c: Pick<Comment3D, "n" | "pieceId" | "x" | "y">, occlusion: boolean): { x: number; y: number; behind: boolean } | null {
  const o = view.objects.get(c.pieceId);
  if (!o || !o.mesh.visible) return null;
  let k = near.get(c.n);
  if (!k || k.flat !== o.flat) {   // nearest vertex of the piece's mesh to the point (redone when the piece is rebuilt)
    const f = o.flat.flat;
    let best = 0, bd = Infinity;
    for (let i = 0; i < f.length / 2; i++) { const d = (f[2 * i] - c.x) ** 2 + (f[2 * i + 1] - c.y) ** 2; if (d < bd) { bd = d; best = i; } }
    k = { flat: o.flat, i: best };
    near.set(c.n, k);
  }
  const pos = o.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  v.fromBufferAttribute(pos, k.i).applyMatrix4(o.mesh.matrixWorld);
  let behind = false;
  if (occlusion) {
    const cam = view.camera.position;
    const dist = v.distanceTo(cam);
    ray.set(cam, dir.copy(v).sub(cam).normalize());
    const hit = ray.intersectObjects(meshes(view), false)[0];
    behind = !!hit && hit.distance < dist - 1.5;
  }
  const p = v.clone().project(view.camera);
  if (p.z > 1) return null;
  const r = view.renderer.domElement.getBoundingClientRect();
  return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, behind };
}

// ---------- what a comment means ----------
const LONG = /\b(longer|lengthen|extend(ed)?|lower)\b/i, SHORT = /\b(shorter|shorten|crop(ped)?|raise|higher)\b/i;
const WIDE = /\b(looser|wider|bigger|roomier|more room|loosen|baggier|relaxed)\b/i, NARROW = /\b(tighter|narrower|slimmer|smaller|tighten|more fitted|slim(mer)?|closer)\b/i;
const STEP: Record<CoreMeasurement, number> = { sleeve: 2, backLength: 3, chest: 4, neck: 1, wrist: 1, shoulder: 1 };

/** The body measurement a length or width change on this piece means (null: not a measurement; F13 redraws it). */
function dimension(pattern: string, length: boolean): CoreMeasurement | null {
  if (/sleeve/.test(pattern)) return length ? "sleeve" : null;
  if (/cuff/.test(pattern)) return length ? "sleeve" : "wrist";
  if (/collar|neckband|stand/.test(pattern)) return length ? null : "neck";
  if (/yoke/.test(pattern)) return length ? "backLength" : "shoulder";
  if (/^(front|back|bodice_front|bodice_back|placket|side)/.test(pattern)) return length ? "backLength" : "chest";
  return null;
}

/** "make this longer" on a sleeve -> set_measurement sleeve +2 cm. "by 3 cm", "a little", "a lot" scale it. */
export function measureCall(text: string, piece: Pick<Piece, "pattern">, m: Record<string, number>): Call | null {
  const up = LONG.test(text) || WIDE.test(text), down = SHORT.test(text) || NARROW.test(text);
  if (up === down) return null;
  const name = dimension(piece.pattern, LONG.test(text) || SHORT.test(text));
  if (!name || typeof m[name] !== "number") return null;
  const cm = text.match(/(\d+(?:[.,]\d+)?)\s*(cm|centimet)/i);
  let d = cm ? parseFloat(cm[1].replace(",", ".")) : STEP[name];
  if (!cm && /\b(a (little|bit|touch)|slightly|tad)\b/i.test(text)) d /= 2;
  if (!cm && /\b(a lot|much|way|very)\b/i.test(text)) d *= 2;
  const to = Math.round((m[name] + (up ? d : -d)) * 10) / 10;
  return to > 0 ? { name: "set_measurement", args: { name, cm: to } } : null;
}

/** The plan for a comment at a point on a piece. */
export function planFor(text: string, piece: Piece, x: number, y: number): { calls: Call[]; kind: C3Kind } {
  const s = store();
  const m = measureCall(text, piece, s.measurements as unknown as Record<string, number>);
  if (m) return { calls: [m], kind: "measure" };
  const part = partForPiece(piece, Object.keys(s.sketch?.parts ?? {}) as PartName[]);
  const where = whereOf(piece, y);
  const w = defaultWidth(piece.pattern);
  const target: Target = { view: /back|yoke/.test(piece.pattern) ? "back" : "front", rect: { x0: 0, y0: 0, x1: 0, y1: 0 }, part: part ?? "body", pieceId: piece.id, x, y, widthCm: w, heightCm: w, where };
  // The region parser reads "the <noun>" as a motif (right for a drawn box); here only a named graphic or "put/add" is one.
  const graphicy = /\b(logo|graphic|motif|emblem|badge|patch|monogram|print|icon|picture|image|text|word|letters?|initials|embroider\w*|bee|star|heart|flower|put|add|place|stick|move it)\b/i.test(text);
  const r = regionCalls(text, target);
  if ("calls" in r && (r.calls[0]?.name === "recolor" || graphicy)) {
    const c = r.calls[0];
    if (c?.name === "recolor" && !part) return { calls: [{ name: "change_design", args: { change: `${text} (the ${where})` } }], kind: "design" };
    return { calls: r.calls, kind: c?.name === "recolor" ? "recolor" : "graphic" };
  }
  const located = "text" in r ? r.text : `${text} (the ${where})`;
  if (!part) return { calls: [{ name: "change_design", args: { change: located } }], kind: "design" };
  // where on the part's box in the drawing: a left / right piece is one half of a two-sided part (front view: the
  // wearer's left is on the viewer's right)
  const [x0, y0, x1, y1] = piece.bbox;
  let fx = (x - x0) / (x1 - x0 || 1);
  const fy = Math.min(0.92, Math.max(0.08, (y - y0) / (y1 - y0 || 1)));
  if ((s.sketch?.parts?.[part]?.length ?? 0) > 1 && piece.side !== "center") fx = piece.side === "left" ? 0.5 + fx / 2 : fx / 2;
  return { calls: [{ name: "comment", args: { part, text, fx: Math.min(0.92, Math.max(0.08, fx)), fy } }], kind: "comment" };
}

// ---------- run ----------
let nextN = 1;
const free = async () => {
  const { isBusy } = await import("../brief/submit");
  while (isBusy() || isAgentBusy()) await new Promise((r) => setTimeout(r, 150));
};

/** Send the draft's comment: a pin at once, then the plan (queued behind a running plan, never dropped). */
export async function submitDraft(text: string): Promise<void> {
  const d = c3().draft;
  const t = text.trim();
  if (!d || !t) return;
  const n = nextN++;
  useC3.setState((s) => ({ draft: null, items: [...s.items, { n, pieceId: d.pieceId, pieceName: d.pieceName, x: d.x, y: d.y, where: d.where, text: t, status: "working", brief: store().brief }] }));
  await free();
  const piece = store().pieces.find((p) => p.id === d.pieceId);
  if (!piece) { patch(n, { status: "failed", note: "That piece isn't on the garment any more." }); return; }
  const { calls, kind } = planFor(t, piece, d.x, d.y);
  patch(n, { kind });
  try {
    const results = await runPlan(`“${t}” · ${d.where} (3D)`, calls, { source: "text", stayOn: "studio" });
    const bad = results.find((r) => !r.ok);
    patch(n, bad || !results.length ? { status: "failed", note: bad?.error ?? "Stopped." } : { status: "done", note: results.map((r) => r.note).filter(Boolean).join(" · ") || "done" });
  } catch (e) {
    patch(n, { status: "failed", note: e instanceof Error ? e.message : String(e) });
  }
}

export function resolveComment(n: number, resolved = true) { patch(n, { resolved }); }
export function deleteComment(n: number) { near.delete(n); useC3.setState((s) => ({ items: s.items.filter((c) => c.n !== n) })); }
export function closeDraft() { useC3.setState({ draft: null }); }

// test hook (Playwright): a client point on a piece whose pattern matches, where a click hits that piece
if (typeof window !== "undefined") {
  (window as unknown as { __c3?: unknown }).__c3 = {
    state: () => c3(),
    pointOn: async (re: string) => {
      const view = current3D();
      if (!view) return null;
      view.holdStill();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const rx = new RegExp(re);
      for (const [id, o] of view.objects) {
        if (!rx.test(o.piece.pattern) || !o.mesh.visible) continue;
        // Try the piece's own mesh vertices (any framing, pose or arm angle), nearest the camera first.
        const pos = o.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
        const r = view.renderer.domElement.getBoundingClientRect();
        const step = Math.max(1, Math.floor(pos.count / 80));
        const cands: { x: number; y: number; d: number }[] = [];
        for (let i = 0; i < pos.count; i += step) {
          v.fromBufferAttribute(pos, i).applyMatrix4(o.mesh.matrixWorld);
          const d = v.distanceTo(view.camera.position), p = v.clone().project(view.camera);
          if (p.z > 1 || Math.abs(p.x) > 0.98 || Math.abs(p.y) > 0.98) continue;
          cands.push({ x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, d });
        }
        cands.sort((a, b) => a.d - b.d);
        // Well inside the piece: the point and its neighbours 8 px around all hit it, so a cloth that still moves a
        // little (or a sleeve close to the body) can't turn the click into another piece. An edge point is the fallback.
        const hits = (x: number, y: number) => pickPoint(view, x, y)?.pieceId === id;
        const inner = cands.slice(0, 80).find((c) => hits(c.x, c.y) && [[8, 0], [-8, 0], [0, 8], [0, -8]].every(([dx, dy]) => hits(c.x + dx, c.y + dy)));
        if (inner) return { x: inner.x, y: inner.y, pieceId: id };
        for (const c of cands.slice(0, 40)) {
          if (hits(c.x, c.y)) return { x: c.x, y: c.y, pieceId: id };
        }
      }
      return null;
    },
  };
}
