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
  // every other garment (engine/garments.ts); the wrap dress is the example from b-and-c-v2.md
  "Wrap dress, V-neck, midi": {
    ...base, brief: "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves", garment: "dress", collar: "none",
    pocket: "none", cuff: "none", sleeve: "three-quarter", fabric: "silk crepe de chine",
    colors: { bodice: "#0F7B5F", skirt: "#0F7B5F", sleeve: "#0F7B5F", belt: "#0F7B5F" }, prints: {},
    features: { neckline: "v-neck", length: "midi", silhouette: "wrap", closure: "wrap tie", waist: "natural" },
  },
  ...garmentSpecs(base),
};

function garmentSpecs(b: Spec): Record<string, Spec> {
  const g = (garment: Spec["garment"], colors: Spec["colors"], o: Partial<Spec> = {}): Spec =>
    ({ ...b, garment, collar: "none", pocket: "none", cuff: "none", sleeve: "long", prints: {}, features: {}, colors, ...o });
  return {
    "Sheath dress, sleeveless, back zip": g("dress", { bodice: "#1f2a44", skirt: "#1f2a44" }, { sleeve: "none", features: { silhouette: "sheath", length: "knee", neckline: "round" } }),
    "Blouse, spread collar, cuffs": g("blouse", { body: "#f4efe6", collar: "#f4efe6" }, { collar: "spread", cuff: "barrel-1" }),
    "T-shirt, crew neck, chest pocket": g("t-shirt", { body: "#c94f3d" }, { sleeve: "short", pocket: "chest" }),
    "Hoodie, kangaroo pocket": g("hoodie", { body: "#7a8590", hood: "#7a8590" }, { pocket: "chest" }),
    "Zip hoodie": g("hoodie", { body: "#2f4f3e" }, { features: { closure: "zip" } }),
    "Jacket, patch pockets": g("jacket", { body: "#8a6a4a" }, { pocket: "two-flap" }),
    "Double-breasted coat, midi": g("coat", { body: "#c4a77d" }, { features: { closure: "double-breasted", length: "midi" } }),
    "A-line skirt, knee": g("skirt", { skirt: "#33416b", waistband: "#33416b" }, { features: { silhouette: "a-line", length: "knee" } }),
    "Wide-leg trousers, high rise": g("trousers", { leg: "#8c8c8c", waistband: "#8c8c8c" }, { features: { leg: "wide", rise: "high" }, pocket: "chest" }),
    "Shorts": g("shorts", { leg: "#c8b68a" }, { features: { length: "short" } }),
    "Jumpsuit, sleeveless, V-neck": g("jumpsuit", { bodice: "#4b2e39", leg: "#4b2e39" }, { sleeve: "none", features: { neckline: "v-neck", leg: "wide" } }),
  };
}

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
