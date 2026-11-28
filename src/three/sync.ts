// Keeps the 3D view in step with the store: pieces, seams, version, changedPieceIds, spec.colors, spec.prints
// and selectedPieceId. A pattern change rebuilds only changedPieceIds (all when empty); a colour or print change
// rebuilds only the textures.
import { PATTERN_GARMENTS, type Piece, type Spec } from "../contract";
import { useStore } from "../store";
import type { ShirtView } from "./scene";
import { onTextureChange } from "./texture";

/** True when the 3D can drape this design: a garment B drafts (contract PATTERN_GARMENTS) with pieces. */
export function canDrape(spec: Spec, pieces: Piece[]): boolean {
  return PATTERN_GARMENTS.includes(spec.garment ?? "shirt") && pieces.some((p) => p.drape);
}

export function attachSync(view: ShirtView): () => void {
  let prev = useStore.getState();
  // A garment without a pattern shows nothing (the panel says "coming soon"): never a shirt for a dress.
  const shown = (s: typeof prev) => (canDrape(s.spec, s.pieces) ? { pieces: s.pieces, seams: s.seams } : { pieces: [], seams: [] });
  view.update({ ...shown(prev), spec: prev.spec, changed: [] });
  view.setSelected(prev.selectedPieceId);
  const offTex = onTextureChange((ids) => view.refreshTextures(ids));
  const off = useStore.subscribe((s) => {
    const geom = s.pieces !== prev.pieces || s.seams !== prev.seams || s.version !== prev.version || s.spec.garment !== prev.spec.garment;
    const tex = s.spec.colors !== prev.spec.colors || s.spec.prints !== prev.spec.prints || s.spec.fabric !== prev.spec.fabric;
    if (geom) view.update({ ...shown(s), spec: s.spec, changed: s.changedPieceIds ?? [] });
    if (tex) view.update({ ...shown(s), spec: s.spec, changed: [], texturesOnly: true });
    if (s.selectedPieceId !== prev.selectedPieceId) view.setSelected(s.selectedPieceId);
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
