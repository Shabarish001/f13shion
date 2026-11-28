// What the Glass design shows that the app cannot do yet. Each entry is drawn in the UI as a dashed
// "not built" control (title = the note) and listed in the header's "Missing" panel and docs/design/gaps.md.
// Owned by A (orchestrator). When a feature lands, delete its entry here.

export type Screen = "start" | "sketch" | "pattern" | "studio" | "all";
export interface Gap { id: string; screen: Screen; what: string; owner: string; note: string }

export const GAPS: Gap[] = [
  { id: "projects", screen: "all", what: "Projects: save, name and reopen designs", owner: "A", note: "Everything lives in memory; a reload starts over. Needs a small save/load (local file or browser storage first)." },
  { id: "account", screen: "all", what: "Account avatar / sign-in", owner: "A", note: "No users yet; the demo is single-user." },
  { id: "brief-lang", screen: "start", what: "Language picker on the brief", owner: "Brief", note: "Language is detected automatically from what you type or say; there is no manual picker." },
  { id: "front-back", screen: "start", what: "Draw front + back in one go", owner: "Sketch", note: "The back view is drawn only when you open it (Back button on the sketch)." },
  { id: "versions", screen: "sketch", what: "Version strip V1 / V2 / V3 and compare", owner: "Edit loop", note: "Undo steps exist, but there is no list of versions to jump between or compare side by side." },
  { id: "pins", screen: "sketch", what: "Pinned comments on the drawing", owner: "Sketch", note: "You can click a part to recolour it, but you cannot drop a numbered comment on it and have F13 act on it." },
  { id: "tool-modes", screen: "sketch", what: "Select / Comment / Recolour tool modes", owner: "Sketch", note: "Clicking a part always opens the colour menu; there are no separate modes." },
  { id: "reply-chips", screen: "sketch", what: "Answer buttons under the assistant's questions", owner: "Voice assistant", note: "The assistant can ask (\"Should the back get a box pleat?\") but its answers are plain text, not buttons." },
  { id: "piece-dims", screen: "pattern", what: "Per-piece dimensions (sleeve length, cap height, cuff width)", owner: "B", note: "The inspector edits body measurements (chest, sleeve, …), not the selected piece's own dimensions." },
  { id: "seam-ease", screen: "pattern", what: "Ease per seam (armhole +3.1 cm, pleats)", owner: "B", note: "Seams list their lengths; the ease between the two sides is not reported." },
  { id: "photoreal-auto", screen: "pattern", what: "Photoreal look updates on every change", owner: "C", note: "The photoreal image is made only when you press Render." },
  { id: "wire", screen: "studio", what: "Wireframe shading", owner: "C", note: "Fabric and strain (fit map) exist; wireframe view does not." },
  { id: "sim-readout", screen: "studio", what: "Simulation readout (frame 86/120, particle size, FPS)", owner: "C", note: "Physics shows running/settled only." },
  { id: "trims-stitch", screen: "studio", what: "Trims and Stitch tabs", owner: "C + B", note: "Only fabric properties exist; buttons, zips and stitch types are not editable." },
  { id: "segment", screen: "studio", what: "Linked 2D↔3D segment readout (cap 28.9 ↔ armhole 26.2)", owner: "B + C", note: "Selecting a piece is shared, but there is no seam-length comparison shown." },
  { id: "gizmo", screen: "studio", what: "Axis gizmo", owner: "C", note: "Drag to turn; no axis widget." },
];

export const gapsFor = (s: Screen) => GAPS.filter((g) => g.screen === s || g.screen === "all");
export const gap = (id: string) => GAPS.find((g) => g.id === id);
