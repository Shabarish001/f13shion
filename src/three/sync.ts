// Keeps the 3D view in step with the store: pieces, seams, version, changedPieceIds, spec.colors, spec.prints
// and selectedPieceId. A pattern change rebuilds only changedPieceIds (all when empty); a colour or print change
// rebuilds only the textures.
// Garments B does not draft yet (not in PATTERN_GARMENTS) drape an approximate pattern made by the 3D itself
// (src/three/proxyPatterns.ts); the panel labels it. B's exact pattern always wins when there is one.
import { EXACT_DRAPE_GARMENTS } from "./drapeGarments";
import { type Measurements, type Piece, type Seam, type Spec } from "../contract";
import { useStore } from "../store";
import type { ShirtView } from "./scene";
import { onTextureChange } from "./texture";
import { proxyPattern } from "./proxyPatterns";
import { applyFabric } from "./physics";

export type DrapeSource = "exact" | "approximate";

let memo: { key: string; value: { pieces: Piece[]; seams: Seam[] } | null } = { key: "", value: null };

/** The approximate pattern for this design (cached: the same design gives the very same objects). */
export function approximatePattern(spec: Spec, m: Measurements): { pieces: Piece[]; seams: Seam[] } | null {
  const { size: _size, ...mm } = m;
  const key = JSON.stringify([spec.garment, spec.sleeve, spec.collar, spec.cuff, spec.pocket, spec.fit, spec.features, mm]);
  if (memo.key !== key) {
    let value: { pieces: Piece[]; seams: Seam[] } | null = null;
    try { value = proxyPattern(spec, mm); } catch (e) { console.warn("[3d] approximate pattern failed", e); }
    memo = { key, value };
  }
  return memo.value;
}

/** Where the 3D gets its pattern: B's exact one, an approximate one, or none. */
export function drapeSource(spec: Spec, pieces: Piece[], m?: Measurements): DrapeSource | null {
  if (EXACT_DRAPE_GARMENTS.includes(spec.garment ?? "shirt")) return pieces.some((p) => p.drape) ? "exact" : null;
  if (!m) return "approximate";
  return approximatePattern(spec, m)?.pieces.some((p) => p.drape) ? "approximate" : null;
}

/** True when the 3D can drape this design (exactly or approximately). */
export function canDrape(spec: Spec, pieces: Piece[], m?: Measurements): boolean {
  return drapeSource(spec, pieces, m) !== null;
}

/** The pieces and seams the 3D drapes for a store state. */
export function draped(s: { spec: Spec; pieces: Piece[]; seams: Seam[]; measurements: Measurements }): { pieces: Piece[]; seams: Seam[] } {
  const src = drapeSource(s.spec, s.pieces, s.measurements);
  if (src === "exact") return { pieces: s.pieces, seams: s.seams };
  if (src === "approximate") return approximatePattern(s.spec, s.measurements)!;
  return { pieces: [], seams: [] };
}

export function attachSync(view: ShirtView): () => void {
  let prev = useStore.getState();
  let prevShown = draped(prev);
  view.update({ ...prevShown, spec: prev.spec, changed: [], measurements: prev.measurements });
  view.setSelected(prev.selectedPieceIds);
  const offTex = onTextureChange((ids) => view.refreshTextures(ids));
  const off = useStore.subscribe((s) => {
    const shown = draped(s);
    const geom = shown.pieces !== prevShown.pieces || shown.seams !== prevShown.seams || s.version !== prev.version || s.spec.garment !== prev.spec.garment;
    const tex = s.spec.colors !== prev.spec.colors || s.spec.prints !== prev.spec.prints || s.spec.fabric !== prev.spec.fabric;
    const changed = shown.pieces === s.pieces ? s.changedPieceIds ?? [] : [];
    prevShown = shown;
    if (geom || s.measurements.chest !== prev.measurements.chest) view.update({ ...shown, spec: s.spec, changed, measurements: s.measurements });
    if (tex) view.update({ ...shown, spec: s.spec, changed: [], texturesOnly: true });
    // a new fabric moves differently: drop the cloth again with its physics
    // (the cloth on screen takes the new physics as it hangs; only without one is it dropped again)
    if (!geom && s.spec.fabric !== prev.spec.fabric && !applyFabric(s.spec.fabric)) view.redrape();
    if (s.selectedPieceIds !== prev.selectedPieceIds) view.setSelected(s.selectedPieceIds);
    // the realistic photo shows one design: a new design (or size) makes it stale, for the panel and the pack
    if ((s.spec !== prev.spec || s.version !== prev.version) && s.renderImage && s.renderImage === prev.renderImage) {
      prev = s;
      useStore.setState({ renderImage: null });
      return;
    }
    prev = s;
  });
  return () => { off(); offTex(); };
}
