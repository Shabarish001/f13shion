// /dev/pattern: Person B's standalone page. Works with mocks only, no server: pick a spec, run commands,
// and see what C receives (version, changedPieceIds, the selected piece's texture).
import { useEffect, useRef, useState } from "react";
import type { Commands, PartName, Spec } from "../contract";
import { MockCommandBar } from "../../mocks/commands";
import specDefault from "../../mocks/spec.json";
import specMandarin from "../../mocks/spec_mandarin.json";
import specShort from "../../mocks/spec_short.json";
import beeSvg from "../../mocks/graphics/bee.svg?raw";
import heartSvg from "../../mocks/graphics/heart.svg?raw";
import { useStore } from "../store";
import { PatternEditor } from "./editor/PatternEditor";
import { onTextureChange, pieceTexture } from "./texture";

const base = specDefault as Spec;
const SPECS: Record<string, Spec> = {
  "Button-down, chest pocket (spec.json)": base,
  "Mandarin, no pocket (spec_mandarin.json)": specMandarin as Spec,
  "Short sleeves, striped body (spec_short.json)": specShort as Spec,
  // contract v2 shirt options
  "Sleeveless, no collar, V-neck": { ...base, collar: "none", sleeve: "none", cuff: "none", pocket: "none", features: { neckline: "v-neck" } },
  "Three-quarter sleeves, scoop neck": { ...base, collar: "none", sleeve: "three-quarter", cuff: "none", features: { neckline: "scoop" } },
  // a garment without a pattern yet: the editor must say so and show no shirt (example from b-and-c-v2.md)
  "Wrap dress (no pattern yet)": {
    ...base, brief: "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves", garment: "dress", collar: "none",
    pocket: "none", cuff: "none", sleeve: "three-quarter", fabric: "silk crepe de chine",
    colors: { bodice: "#0F7B5F", skirt: "#0F7B5F", sleeve: "#0F7B5F", belt: "#0F7B5F" }, prints: {},
    features: { neckline: "v-neck", length: "midi", silhouette: "wrap", closure: "wrap tie", waist: "natural" },
  },
};

export function DevPattern() {
  const s = useStore();
  const [specName, setSpecName] = useState(Object.keys(SPECS)[0]);

  // Stand-ins for A's actions, so every button on the mock command bar does something here.
  const actions: Partial<Commands> = {
    set_size: s.set_size, set_measurement: s.set_measurement, add_piece: s.add_piece, remove_piece: s.remove_piece,
    recolor: (part: PartName, color: string) => s.setSpec({ ...s.spec, colors: { ...s.spec.colors, [part]: color } }),
    place_graphic: async (prompt: string, pieceId: string) => {
      try { s.addGraphic(pieceId, /heart/i.test(prompt) ? heartSvg : beeSvg); } catch { /* addGraphic already set store.error */ }
    },
    change_design: async () => s.setSpec({ ...s.spec, collar: "mandarin", pocket: "none" }),
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 300px", height: "100%", gap: 12, padding: 12 }}>
      <div style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <strong>/dev/pattern</strong>
          <select value={specName} onChange={(e) => { setSpecName(e.target.value); s.setSpec(SPECS[e.target.value]); }}>
            {Object.keys(SPECS).map((k) => <option key={k}>{k}</option>)}
          </select>
          <button onClick={() => { try { s.addGraphic(s.selectedPieceId ?? "front_left", heartSvg); } catch { /* error shown below */ } }}>Heart on selected piece</button>
          <a href="/">Back to app</a>
        </div>
        <MockCommandBar actions={actions} />
        {s.error && <div className="error-banner" onClick={() => s.setError(null)}>{s.error} (click to dismiss)</div>}
        <div style={{ flex: 1, minHeight: 0 }}><PatternEditor /></div>
      </div>
      <aside style={{ overflow: "auto", fontSize: 12 }}>
        <h3 style={{ margin: "0 0 6px" }}>What C receives</h3>
        <TexturePreview pieceId={s.selectedPieceId} version={s.version} spec={s.spec} />
        <pre>{JSON.stringify({
          version: s.version, changedPieceIds: s.changedPieceIds, selectedPieceId: s.selectedPieceId,
          measurements: s.measurements, layout: s.layout, pieces: s.pieces.length, seams: s.seams.length,
          spec: { collar: s.spec.collar, pocket: s.spec.pocket, sleeve: s.spec.sleeve, cuff: s.spec.cuff, fit: s.spec.fit },
        }, null, 1)}</pre>
      </aside>
    </div>
  );
}

function TexturePreview({ pieceId, version, spec }: { pieceId: string | null; version: number; spec: Spec }) {
  const box = useRef<HTMLDivElement>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => onTextureChange(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.replaceChildren();
    if (!pieceId) return;
    try {
      const c = pieceTexture(pieceId, 4);
      const copy = document.createElement("canvas");   // show a copy: the cached canvas belongs to the 3D view
      copy.width = c.width; copy.height = c.height;
      copy.getContext("2d")!.drawImage(c, 0, 0);
      copy.style.maxWidth = "100%";
      copy.style.border = "1px solid #ccc";
      el.append(copy, Object.assign(document.createElement("div"), { textContent: `pieceTexture("${pieceId}", 4): ${c.width} × ${c.height} px` }));
    } catch (e) {
      el.textContent = String(e);
    }
  }, [pieceId, version, spec, tick]);
  return <div>{!pieceId && <p>Select a piece to see its texture.</p>}<div ref={box} /></div>;
}
