// Where the user is looking and pointing, for the co-pilot: "add a logo" while the 3D shows the back goes on the back,
// "make this red" over the left sleeve recolours the sleeve. Sent with every command as state.look (src/voice/router.ts
// summarize) and kept with each remembered turn (src/voice/memory.ts); src/voice/context.ts aimAtLook uses it.
//   studio: the camera's side of the garment (azimuth relative to the body's turn), the piece under the cursor or last
//           clicked, the parts facing the camera.
//   sketch: front or back view, the part hovered (a moment ago counts: the cursor goes to the chat box to type) or
//           selected, the box drawn and waiting.
//   pattern: the selected piece.
import * as THREE from "three";
import type { PartName } from "../contract";
import { store, useStore } from "../store";
import { region } from "../region/state";
import { sketchUi } from "../sketch/state";
import { partForPiece } from "../sketch/partLink";
import { viewOfAzimuth, type Look } from "../voice/context";
import * as ui from "./ui";

/** How long a hover still counts after the cursor left (to type the sentence in the chat). */
const HOVER_KEEP_MS = 20_000;

type Pointed = { part?: PartName; side?: "left" | "right"; pieceId?: string; how: "hover" | "click"; at: number; screen: string };
let pointed: Pointed | null = null;

/** The sketch (src/sketch/SketchPanel.tsx) reports the part under the cursor; fx is the cursor's x across the drawing (0-1). */
export function noteSketchHover(part: PartName | null, fx?: number) {
  if (!part) return;   // leaving keeps the last one a while
  const back = sketchUi().view === "back";
  // the front view faces the viewer: its left half is the wearer's right (the back view is the other way round)
  const side = fx == null || Math.abs(fx - 0.5) < 0.08 ? undefined : (fx < 0.5) !== back ? "right" : "left";
  pointed = { part, side, how: "hover", at: Date.now(), screen: "sketch" };
}

const sideOfPiece = (id: string): "left" | "right" | undefined => (/_left\b|_left$/.test(id) ? "left" : /_right\b|_right$/.test(id) ? "right" : undefined);
function pieceLook(id: string, how: "hover" | "click", screen: string): Pointed | null {
  const piece = store().pieces.find((p) => p.id === id);
  if (!piece) return null;
  const parts = Object.keys(store().sketch?.parts ?? {}) as PartName[];
  return { pieceId: id, part: partForPiece(piece, parts.length ? parts : undefined) ?? undefined, side: sideOfPiece(id), how, at: Date.now(), screen };
}

// ---- the 3D: who is under the cursor (polled; the view keeps it as hoveredId) and the last click ----
let watching = false;
function watch() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  setInterval(() => {
    if (ui.screen() !== "studio") return;
    void import("../ar/viewActions").then(({ liveView }) => {
      const id = liveView()?.hoveredId;
      if (id) pointed = pieceLook(id, "hover", "studio") ?? pointed;
    });
  }, 250);
  useStore.subscribe((s, prev) => {
    if (s.selectedPieceId && s.selectedPieceId !== prev.selectedPieceId) pointed = pieceLook(s.selectedPieceId, "click", ui.screen()) ?? pointed;
    if (s.brief !== prev.brief) pointed = null;
  });
}
if (typeof window !== "undefined") watch();

// ---- the camera ----
type View3D = NonNullable<Look["view"]>;
let cam: { view: View3D; facing: PartName[] } | null = null;
async function readCamera() {
  const { liveView } = await import("../ar/viewActions");
  const v = liveView();
  if (!v) { cam = null; return; }
  const centre = new THREE.Vector3(), dir = v.camera.position.clone().sub(v.controls.target);
  v.stage.getWorldPosition(centre);
  const turn = new THREE.Euler().setFromQuaternion(v.stage.getWorldQuaternion(new THREE.Quaternion()), "YXZ").y;
  const az = THREE.MathUtils.radToDeg(Math.atan2(dir.x, dir.z) - turn);
  dir.y = 0; dir.normalize();
  const parts = Object.keys(store().sketch?.parts ?? {}) as PartName[];
  const facing = new Set<PartName>();
  const box = new THREE.Box3(), c = new THREE.Vector3();
  for (const [id, o] of v.objects) {
    if (!o.mesh.visible) continue;
    box.setFromObject(o.mesh).getCenter(c);
    c.sub(centre).setY(0);
    if (c.lengthSq() < 1e-6 || c.normalize().dot(dir) > 0.35) {
      const piece = store().pieces.find((p) => p.id === id);
      const part = piece && partForPiece(piece, parts.length ? parts : undefined);
      if (part) facing.add(part);
    }
  }
  cam = { view: viewOfAzimuth(az), facing: [...facing] };
}
if (typeof window !== "undefined") setInterval(() => { if (ui.screen() === "studio") void readCamera().catch(() => { cam = null; }); }, 400);

/** Where the user is looking right now (coarse: what a target depends on). */
export function lookNow(): Look {
  watch();
  const screen = ui.screen();
  const look: Look = { screen };
  const p = pointed && pointed.screen === screen && (pointed.how === "click" || Date.now() - pointed.at < HOVER_KEEP_MS) ? pointed : null;
  if (screen === "studio") {
    if (cam) { look.view = cam.view; look.facing = cam.facing; }
  } else if (screen === "sketch") {
    look.view = sketchUi().view === "back" ? "back" : "front";
    const draft = region().draft;
    if (draft) look.region = draft.where;
    const sel = store().selectedPart;
    if (!p && sel) look.pointing = { part: sel, how: "click" };
  } else if (screen === "pattern") {
    const id = store().selectedPieceId;
    if (id) look.piece = id;
  }
  if (p) look.pointing = { ...(p.part ? { part: p.part } : {}), ...(p.side ? { side: p.side } : {}), ...(p.pieceId ? { pieceId: p.pieceId } : {}), how: p.how };
  return look;
}
