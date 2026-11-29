// Physics on/off for the 3D view. When on, every rebuild (size, piece, 2D edit) re-drops the cloth from the
// wrapped shirt; when off, or after a failure, the view shows the task-1 (no-physics) shirt.
import { create } from "zustand";
import { Cloth, type ClothStatus } from "./cloth";
import { physicsOf } from "./fabric";
import type { ShirtView } from "./scene";
import { isSide, sidePoint, walkSide } from "./seams";
import { boundaryPoint } from "./report";

export const usePhysics = create<{ on: boolean; status: ClothStatus | "off"; info: string; eased: number }>(() => ({
  on: true, status: "off", info: "", eased: 0,
}));

export function setPhysics(on: boolean) { usePhysics.setState({ on }); }

let current: Cloth | null = null;
/** The cloth of the last drape (null before the first, or after a failure fell back to the wrapped shirt). */
export const currentCloth = () => current;

export function attachPhysics(view: ShirtView): () => void {
  let cloth: Cloth | null = null;
  let frames = 0, msSum = 0, t0 = 0;

  const start = () => {
    cloth = current = null;
    if (!usePhysics.getState().on) { view.showRest(); usePhysics.setState({ status: "off", info: "" }); return; }
    const objs = [...view.objects.values()];
    // the collar is interfaced: it keeps its folded shape (no sim) and stays sewn to the stand by the seam weld
    const sim = objs.filter((o) => o.piece.drape && o.mesh.visible && !RIGID.has(o.piece.pattern));
    if (!sim.length) { usePhysics.setState({ status: "off", info: "nothing to drape" }); return; }
    const attached = [];
    for (const s of view.seams) {
      if (s.type !== "topstitch" || isSide(s.a)) continue;
      const obj = view.objects.get(s.a.piece), host = view.objects.get(s.a.placeOn);
      if (!obj || !host || obj.piece.drape || !sim.includes(host)) continue;
      attached.push({ obj, host, at: s.a.at, bboxMin: [obj.piece.bbox[0], obj.piece.bbox[1]] as [number, number], lift: 0.2 });
    }
    try {
      cloth = current = new Cloth(view.avatar, sim, view.seams, attached, clothPins, physicsOf(view.spec?.fabric));
      frames = 0; msSum = 0; t0 = performance.now(); debt = 0;
      (window as unknown as { __cloth?: Cloth }).__cloth = cloth;
      usePhysics.setState({ status: "running", info: `${cloth.n} particles`, eased: 0 });
    } catch (e) {
      console.warn("[3d] physics could not start, showing the drape without physics", e);
      view.showRest();
      usePhysics.setState({ status: "failed", info: String(e) });
    }
  };

  view.onRebuilt = () => start();
  // the pieces are about to change (and blend to their new shape): the old cloth stops now
  // (integration fix: say so, so the panel shows "settling…" and checks don't read the old drape's "settled")
  view.onRebuildStart = () => {
    cloth = current = null;
    if (usePhysics.getState().on) usePhysics.setState({ status: "running", info: "blending to the new shape", eased: 0 });
  };
  // a new pose: the cloth collides with the moved body and settles again
  view.onAvatar = (av) => {
    if (!cloth || cloth.status === "failed") return false;
    cloth.setAvatar(av);
    if (usePhysics.getState().status !== "running") usePhysics.setState({ status: "running" });
    return true;
  };
  // On a slow or throttled frame, run up to 4 cloth frames (within ~30 ms); on a fast display, skip frames.
  let debt = 0;
  view.onFrame = (dt) => {
    if (!cloth || cloth.status !== "running") return;
    // simulated time follows wall time: whole 60 Hz cloth frames only, the fraction carries over
    debt = Math.min(debt + dt * 60, 4);
    if (debt < 1) return;
    const tStart = performance.now();
    let st: ClothStatus = cloth.status;
    while (debt >= 1) {
      st = cloth.step();
      frames++; msSum += cloth.stepMs; debt -= 1;
      if (st !== "running" || performance.now() - tStart > 30) break;
    }
    if (st === "failed") {
      console.warn(`[3d] cloth failed (${cloth.failure}): back to the drape without physics`);
      view.showRest();
      usePhysics.setState({ status: "failed", info: cloth.failure });
      cloth = current = null;
      return;
    }
    cloth.write((o, pos) => view.setPositions(o, pos));
    followHosts(view);
    view.finishFrame();
    if (st === "settled") {
      const wall = (performance.now() - t0) / 1000;
      const eased = cloth.eased.length ? ` · ${cloth.eased.length} seam${cloth.eased.length > 1 ? "s" : ""} eased: ${cloth.eased.map((e) => e.reason === "mismatch" ? `${e.id} (${e.diffCm} cm longer side gathered)` : `${e.id} (softened)`).join(", ")}` : "";
      const how = cloth.capped
        ? `time-capped at ${cloth.t.toFixed(1)} s of cloth time, still moving (max ${cloth.maxV.toFixed(0)} cm/s, ${(cloth.fastShare * 100).toFixed(1)}% of points over 10 cm/s)`
        : `settled in ${wall.toFixed(1)} s`;
      const info = `${how} (${frames} cloth frames, ${(msSum / frames).toFixed(1)} ms each)${eased}`;
      console.info(`[3d] cloth ${info}`);
      usePhysics.setState({ status: "settled", info, eased: cloth.eased.length });
    }
  };
  const off = usePhysics.subscribe((s, prev) => { if (s.on !== prev.on) start(); });
  start();
  return () => {
    off();
    view.onRebuilt = null; view.onFrame = null; view.onRebuildStart = null; view.onAvatar = null;
    // the view is gone: its cloth must not stay reachable (pointer handlers, demos, window.__cloth)
    const w = window as unknown as { __cloth?: Cloth };
    if (current && current === cloth) current = null;
    if (w.__cloth === cloth) delete w.__cloth;
    cloth = null;
  };
}

/** Runs up to n cloth frames now, without waiting for the screen (scripted /dev/3d demos on a slow headless GPU). */
export function runFrames(view: ShirtView, n: number) {
  const c = current;
  if (!c) return;
  for (let i = 0; i < n && c.status === "running"; i++) c.step();
  if (c.status === "failed") return;
  c.write((o, pos) => view.setPositions(o, pos));
  followHosts(view);
  view.finishFrame();
  if (c.status === "settled") usePhysics.setState({ status: "settled", info: c.capped ? `time-capped at ${c.t.toFixed(1)} s of cloth time, still moving (max ${c.maxV.toFixed(0)} cm/s)` : `settled (${c.t.toFixed(1)} s of cloth time)`, eased: c.eased.length });
}

/** Pieces that keep their shape and ride on a host (interfaced collar on its stand, a hood down on the back). */
const RIGID = new Map<string, string[]>([["collar", ["collar_stand", "neckband"]], ["hood", ["back", "bodice_back"]]]);

/** Each rigid piece moves with the mean displacement of its host. */
function followHosts(view: ShirtView) {
  const objs = [...view.objects.values()].filter((o) => o.mesh.visible);
  for (const o of objs) {
    const hosts = RIGID.get(o.piece.pattern);
    const host = hosts && objs.find((h) => hosts.includes(h.piece.pattern));
    if (!host) continue;
    const P = (host.mesh.geometry.getAttribute("position") as { array: Float32Array }).array, R = host.rest;
    let dx = 0, dy = 0, dz = 0;
    const n = R.length / 3;
    for (let i = 0; i < n; i++) { dx += P[3 * i] - R[3 * i]; dy += P[3 * i + 1] - R[3 * i + 1]; dz += P[3 * i + 2] - R[3 * i + 2]; }
    dx /= n; dy /= n; dz /= n;
    const out = new Float32Array(o.rest.length);
    for (let i = 0; i < out.length; i += 3) { out[i] = o.rest[i] + dx; out[i + 1] = o.rest[i + 1] + dy; out[i + 2] = o.rest[i + 2] + dz; }
    closeSeams(view, o, host, out, P);
    view.setPositions(o, out);
  }
}

/** Integration fix: a rigidly moved piece keeps its seam to the host shut. The gap along each seam between them
 *  (sampled every ~1.5 cm) is spread into the piece with a falloff, so the edge meets the host and the rest of
 *  the piece (the collar leaf) follows smoothly. Without it the collar stood 4.4 cm off a button-down stand. */
function closeSeams(view: ShirtView, o: ShirtView["objects"] extends Map<string, infer T> ? T : never, host: typeof o, out: Float32Array, hostPos: Float32Array) {
  const pts: { x: number; y: number; d: [number, number, number] }[] = [];
  for (const s of view.seams) {
    if (s.type !== "seam" || !s.b || !isSide(s.a)) continue;
    const [own, other] = s.a.piece === o.piece.id && s.b.piece === host.piece.id ? [s.a, s.b]
      : s.b.piece === o.piece.id && s.a.piece === host.piece.id ? [s.b, s.a] : [null, null];
    if (!own || !other) continue;
    const wo = walkSide(o.piece.outline, own), wh = walkSide(host.piece.outline, other);
    const n = Math.max(4, Math.ceil(wo.total / 1.5));
    for (let i = 0; i <= n; i++) {
      const [x, y] = sidePoint(o.piece.outline, wo, i / n), [hx, hy] = sidePoint(host.piece.outline, wh, i / n);
      const p = boundaryPoint(o, out, x, y), q = boundaryPoint(host, hostPos, hx, hy);
      if (p && q) pts.push({ x, y, d: [q[0] - p[0], q[1] - p[1], q[2] - p[2]] });
    }
  }
  if (!pts.length) return;
  const f = o.flat.flat, R2 = 6 * 6;
  for (let v = 0; v < f.length / 2; v++) {
    const x = f[2 * v], y = f[2 * v + 1];
    let sw = 0, dmin = Infinity, ax = 0, ay = 0, az = 0;
    for (const q of pts) {
      const d2 = (q.x - x) ** 2 + (q.y - y) ** 2;
      dmin = Math.min(dmin, d2);
      const w = 1 / (d2 * d2 + 0.01);
      sw += w; ax += q.d[0] * w; ay += q.d[1] * w; az += q.d[2] * w;
    }
    const k = Math.exp(-dmin / R2) / sw;
    out[3 * v] += ax * k; out[3 * v + 1] += ay * k; out[3 * v + 2] += az * k;
  }
}
/** What the body holds in place in the cloth: a waistband all round (a skirt or trousers hang from it). */
export function clothPins(o: { piece: { pattern: string; bbox: [number, number, number, number] } }): boolean | ((x: number, y: number) => boolean) {
  if (o.piece.pattern === "waistband") return true;
  return false;
}

