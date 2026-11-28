// Physics on/off for the 3D view. When on, every rebuild (size, piece, 2D edit) re-drops the cloth from the
// wrapped shirt; when off, or after a failure, the view shows the task-1 (no-physics) shirt.
import { create } from "zustand";
import { Cloth, type ClothStatus } from "./cloth";
import type { ShirtView } from "./scene";
import { isSide } from "./seams";

export const usePhysics = create<{ on: boolean; status: ClothStatus | "off"; info: string }>(() => ({
  on: true, status: "off", info: "",
}));

export function setPhysics(on: boolean) { usePhysics.setState({ on }); }

export function attachPhysics(view: ShirtView): () => void {
  let cloth: Cloth | null = null;
  let frames = 0, msSum = 0, t0 = 0;

  const start = () => {
    cloth = null;
    if (!usePhysics.getState().on) { view.showRest(); usePhysics.setState({ status: "off", info: "" }); return; }
    const objs = [...view.objects.values()];
    // the collar is interfaced: it keeps its folded shape (no sim) and stays sewn to the stand by the seam weld
    const sim = objs.filter((o) => o.piece.drape && o.mesh.visible && o.piece.pattern !== "collar");
    if (!sim.length) { usePhysics.setState({ status: "off", info: "nothing to drape" }); return; }
    const attached = [];
    for (const s of view.seams) {
      if (s.type !== "topstitch" || isSide(s.a)) continue;
      const obj = view.objects.get(s.a.piece), host = view.objects.get(s.a.placeOn);
      if (!obj || !host || obj.piece.drape || !host.mesh.visible) continue;
      attached.push({ obj, host, at: s.a.at, bboxMin: [obj.piece.bbox[0], obj.piece.bbox[1]] as [number, number], lift: 0.2 });
    }
    try {
      cloth = new Cloth(view.avatar, sim, view.seams, attached);
      frames = 0; msSum = 0; t0 = performance.now(); debt = 0;
      (window as unknown as { __cloth?: Cloth }).__cloth = cloth;
      usePhysics.setState({ status: "running", info: `${cloth.n} particles` });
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
      cloth = null;
      return;
    }
    cloth.write((o, pos) => view.setPositions(o, pos));
    view.finishFrame();
    if (st === "settled") {
      const wall = (performance.now() - t0) / 1000;
      const info = `settled in ${wall.toFixed(1)} s (${frames} cloth frames, ${(msSum / frames).toFixed(1)} ms each)`;
      console.info(`[3d] cloth ${info}`);
      usePhysics.setState({ status: "settled", info });
    }
  };
  const off = usePhysics.subscribe((s, prev) => { if (s.on !== prev.on) start(); });
  start();
  return () => { off(); view.onRebuilt = null; view.onFrame = null; };
}
