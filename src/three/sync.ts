// Keeps the 3D view in step with the store: pieces, seams, version, changedPieceIds, spec.colors, spec.prints
// and selectedPieceId. A pattern change rebuilds only changedPieceIds (all when empty); a colour or print change
// rebuilds only the textures.
import { useStore } from "../store";
import type { ShirtView } from "./scene";
import { onTextureChange } from "./texture";

export function attachSync(view: ShirtView): () => void {
  let prev = useStore.getState();
  view.update({ pieces: prev.pieces, seams: prev.seams, spec: prev.spec, changed: [] });
  view.setSelected(prev.selectedPieceId);
  const offTex = onTextureChange((ids) => view.refreshTextures(ids));
  const off = useStore.subscribe((s) => {
    const geom = s.pieces !== prev.pieces || s.seams !== prev.seams || s.version !== prev.version;
    const tex = s.spec.colors !== prev.spec.colors || s.spec.prints !== prev.spec.prints;
    if (geom) view.update({ pieces: s.pieces, seams: s.seams, spec: s.spec, changed: s.changedPieceIds ?? [] });
    if (tex) view.update({ pieces: s.pieces, seams: s.seams, spec: s.spec, changed: [], texturesOnly: true });
    if (s.selectedPieceId !== prev.selectedPieceId) view.setSelected(s.selectedPieceId);
    prev = s;
  });
  return () => { off(); offTex(); };
}
