// React host for the 3D view: mounts ShirtView, keeps it synced with the store, click-to-select.
import { useEffect, useRef } from "react";
import { useStore } from "../store";
import { ShirtView } from "./scene";
import { attachSync } from "./sync";
import { attachInteraction } from "./interact";
import { useView3D } from "./viewOptions";
import { attachPhysics, currentCloth, usePhysics } from "./physics";
import { bodyFor, useBody } from "./body";
import { drapeReport } from "./report";
import { pickSeamAt } from "./seams";
import { useSewing } from "./sewingView";
import { registerCapture } from "../render/renderNow";
import { attachStudio } from "./scenes/studio";

/** Comment mode (src/agent/comments3d.ts): a click on the garment goes here first; return true to take it (no select). */
export const onPick: { fn: ((view: ShirtView, clientX: number, clientY: number) => boolean) | null } = { fn: null };
let live: ShirtView | null = null;
/** The 3D view on screen (null when the studio isn't open). */
export const current3D = () => live;

export function Shirt3D({ onView }: { onView?: (v: ShirtView | null) => void }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current!;
    const view = new ShirtView(el, useStore.getState().grading.M);
    live = view;
    const detach = attachSync(view);
    const unregister = registerCapture(() => view.captureProduct());
    let cancelled = false, unregAr: (() => void) | null = null, unregCam: (() => void) | null = null;
    void import("../ar/exportGlb").then((ar) => { if (!cancelled) unregAr = ar.registerView(view); }); // QR / AR (src/ar)
    void import("../ar/viewActions").then((ar) => { if (!cancelled) unregCam = ar.registerCamera(view); }); // view buttons (src/ar)
    const detachPhysics = attachPhysics(view);
    const detachStudio = attachStudio(view);   // scene presets, framing, turntable, runway, clip (scenes/studio.ts)
    const detachInteraction = attachInteraction(view, el);
    // man or woman dress form, from the panel's choice and the garment
    // (the brief's gender first: women's trousers go on the woman); height and inseam reshape the person
    const applyBody = () => {
      const b = useBody.getState(), s = useStore.getState();
      view.setBody(bodyFor(b.choice, s.spec.garment, s.spec.brief ?? s.brief));
      view.setProportions(b.height, b.inseam);
    };
    applyBody();
    const offBody = useBody.subscribe(applyBody);
    const offGarment = useStore.subscribe((s, p) => { if (s.spec.garment !== p.spec.garment || s.brief !== p.brief || s.spec.brief !== p.spec.brief) applyBody(); });
    // fit map, compare sizes, printed or embroidered graphics, wireframe
    const applyOptions = () => {
      const o = useView3D.getState(), grading = useStore.getState().grading;
      view.setGraphicMode(o.graphics);
      view.setFitMap(o.fitMap);
      view.setWireframe(o.wireframe);
      view.setCompare(o.compare ? grading[o.compare] ?? null : null);
      if (o.pose !== view.poseName) view.setPose(o.pose);
    };
    applyOptions();
    const offOptions = useView3D.subscribe(applyOptions);
    // click (not drag) selects
    let down: [number, number] | null = null;
    const onDown = (e: PointerEvent) => { down = [e.clientX, e.clientY]; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      down = null;
      if (onPick.fn?.(view, e.clientX, e.clientY)) return;
      const hit = view.pickHit(e.clientX, e.clientY);
      const pieceId = (hit?.object.userData.pieceId as string | undefined) ?? null;
      let seamId: string | null = null;
      if (hit?.uv && pieceId) {
        const o = view.objects.get(pieceId);
        if (o) {
          const [x0, y0, x1, y1] = o.piece.bbox;
          seamId = pickSeamAt(o.piece, view.seams, x0 + hit.uv.x * (x1 - x0), y0 + (1 - hit.uv.y) * (y1 - y0))?.id ?? null;
        }
      }
      useSewing.setState((st) => ({ selectedId: seamId ? (st.selectedId === seamId ? null : seamId) : null }));
      useStore.getState().selectPiece(pieceId);      // that piece alone
    };
    const canvas = view.renderer.domElement;
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    onView?.(view);
    const w = window as unknown as { __shirt3d?: ShirtView; __drapeReport?: () => ReturnType<typeof drapeReport> };
    w.__shirt3d = view;
    // for the headless 3D check and the chain check (src/integration/)
    const report = () => {
      const { status, info } = usePhysics.getState();
      const s = useStore.getState();
      return drapeReport(view, currentCloth(), status, info, s.pieces, view.seams);
    };
    w.__drapeReport = report;
    return () => {
      cancelled = true;
      unregAr?.();
      unregCam?.();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      offBody(); offGarment(); offOptions();
      detachStudio();
      detachInteraction();
      detachPhysics();
      detach();
      unregister();
      onView?.(null);
      if (live === view) live = null;
      if (w.__shirt3d === view) delete w.__shirt3d;
      if (w.__drapeReport === report) delete w.__drapeReport;
      view.dispose();
    };
  }, [onView]);
  return <div ref={host} style={{ position: "absolute", inset: 0 }} />;
}
