// Physics on/off for the 3D view. When on, every rebuild (size, piece, 2D edit) re-drops the cloth from the
// wrapped shirt; when off, or after a failure, the view shows the task-1 (no-physics) shirt.
import { create } from "zustand";
import { Cloth, type ClothStatus } from "./cloth";
import type { ShirtView } from "./scene";
import { isSide } from "./seams";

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
      cloth = current = new Cloth(view.avatar, sim, view.seams, attached, (o) => o.piece.pattern === "waistband");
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
      const info = `settled in ${wall.toFixed(1)} s (${frames} cloth frames, ${(msSum / frames).toFixed(1)} ms each)${eased}`;
      console.info(`[3d] cloth ${info}`);
      usePhysics.setState({ status: "settled", info, eased: cloth.eased.length });
    }
  };
  const off = usePhysics.subscribe((s, prev) => { if (s.on !== prev.on) start(); });
  start();
  return () => { off(); view.onRebuilt = null; view.onFrame = null; };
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
    view.setPositions(o, out);
  }
}
