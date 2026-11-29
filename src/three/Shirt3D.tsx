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
import { registerCapture } from "../render/renderNow";

export function Shirt3D({ onView }: { onView?: (v: ShirtView | null) => void }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current!;
    const view = new ShirtView(el, useStore.getState().grading.M);
    const detach = attachSync(view);
    const unregister = registerCapture(() => view.captureProduct());
    void import("../ar/exportGlb").then((ar) => ar.registerView(view)); // QR / AR (src/ar)
    void import("../ar/viewActions").then((ar) => ar.registerCamera(view)); // view buttons (src/ar)
    const detachPhysics = attachPhysics(view);
    const detachInteraction = attachInteraction(view, el);
    // man or woman dress form, from the panel's choice and the garment
    const applyBody = () => view.setBody(bodyFor(useBody.getState().choice, useStore.getState().spec.garment));
    applyBody();
    const offBody = useBody.subscribe(applyBody);
    const offGarment = useStore.subscribe((s, p) => { if (s.spec.garment !== p.spec.garment) applyBody(); });
    // fit map, compare sizes, printed or embroidered graphics
    const applyOptions = () => {
      const o = useView3D.getState(), grading = useStore.getState().grading;
      view.setGraphicMode(o.graphics);
      view.setFitMap(o.fitMap);
      view.setCompare(o.compare ? grading[o.compare] ?? null : null);
      if (o.pose !== view.poseName) view.setPose(o.pose);
      // runway: a new pose every 4.5 s while the view turns slowly
      if (o.runway && !runway) {
        runway = window.setInterval(() => {
          const order = ["a", "down", "turn"] as const;
          useView3D.setState({ pose: order[(order.indexOf(useView3D.getState().pose) + 1) % order.length] });
        }, 4500);
        view.controls.autoRotate = true;
      }
      if (!o.runway && runway) { clearInterval(runway); runway = 0; }
    };
    let runway = 0;
    applyOptions();
    const offOptions = useView3D.subscribe(applyOptions);
    // click (not drag) selects
    let down: [number, number] | null = null;
    const onDown = (e: PointerEvent) => { down = [e.clientX, e.clientY]; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      down = null;
      useStore.getState().selectPiece(view.pick(e.clientX, e.clientY));      // that piece alone
    };
    const canvas = view.renderer.domElement;
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    onView?.(view);
    const w = window as unknown as { __shirt3d?: ShirtView; __drapeReport?: () => ReturnType<typeof drapeReport> };
    w.__shirt3d = view;
    // for the headless 3D check and the chain check (src/integration/)
    w.__drapeReport = () => {
      const { status, info } = usePhysics.getState();
      const s = useStore.getState();
      return drapeReport(view, currentCloth(), status, info, s.pieces, view.seams);
    };
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      offBody(); offGarment(); offOptions(); clearInterval(runway);
      detachInteraction();
      detachPhysics();
      detach();
      unregister();
      onView?.(null);
      view.dispose();
    };
  }, [onView]);
  return <div ref={host} style={{ position: "absolute", inset: 0 }} />;
}
