// The F13 sketch, live: hover highlights a part, click opens colour / print / hide. Recolour and print write
// spec.colors and spec.prints, and the sketch redraws from the spec, so voice edits show here too.
import DOMPurify from "dompurify";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PartName, Print } from "../contract";
import { store, useStore } from "../store";
import { recolorPart, setPartPrint } from "./actions";
import { colorDistance, hexToRgb, patternId, patternSvg, rgbToHex, SWATCHES } from "./prints";

const SHAPES = "path,circle,rect,polygon,ellipse";
/** A spec colour this far (RGB distance) from what F13 drew replaces it; closer keeps F13's own shading. */
const RECOLOR_THRESHOLD = 40;
const LABEL: Record<PartName, string> = {
  body: "Body", collar: "Collar", sleeve: "Sleeves", cuff: "Cuffs", pocket: "Pocket", placket: "Placket",
  // v2 parts (orchestrator patch)
  bodice: "Bodice", skirt: "Skirt", waistband: "Waistband", leg: "Legs", hood: "Hood", lapel: "Lapels",
  strap: "Straps", belt: "Belt", yoke: "Yoke", hem: "Hem", lining: "Lining",
};

function sanitize(svg: string) {
  return DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } });
}

function useElapsed(on: boolean) {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t0 = Date.now();
    setS(0);
    const t = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(t);
  }, [on]);
  return s;
}

export function SketchPanel() {
  const sketch = useStore((s) => s.sketch);
  const drawing = useStore((s) => s.busy.sketch);
  const colors = useStore((s) => s.spec.colors);
  const prints = useStore((s) => s.spec.prints);
  const [hidden, setHidden] = useState<PartName[]>([]);
  const [hover, setHover] = useState<PartName | null>(null);
  const [menu, setMenu] = useState<{ part: PartName; x: number; y: number } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const elapsed = useElapsed(drawing);

  const html = useMemo(() => (sketch ? sanitize(sketch.svg) : ""), [sketch]);
  const idToPart = useMemo(() => {
    const m = new Map<string, PartName>();
    for (const [part, ids] of Object.entries(sketch?.parts ?? {})) for (const id of ids ?? []) m.set(id, part as PartName);
    return m;
  }, [sketch]);

  // The spec colours when this drawing arrived. Only a colour changed since then repaints a part, so a new
  // drawing isn't repainted with the previous design's colours while its own spec is still on the way.
  const baseline = useMemo(() => (sketch ? store().spec.colors : {}), [sketch]);

  // A new drawing starts with every part visible and no menu open.
  useEffect(() => { setHidden([]); setMenu(null); setHover(null); }, [sketch]);

  // Apply the spec (colours, prints), hidden parts and hover to the live SVG.
  useLayoutEffect(() => {
    const svg = host.current?.querySelector("svg");
    if (!svg || !sketch) return;

    svg.querySelector("defs#f13-prints")?.remove();
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    defs.id = "f13-prints";
    defs.innerHTML = Object.entries(prints).map(([part, p]) => patternSvg(part as PartName, p as Print)).join("");
    svg.prepend(defs);

    for (const [part, ids] of Object.entries(sketch.parts) as [PartName, string[]][]) {
      const groups = ids.map((id) => svg.querySelector<SVGGElement>(`#${CSS.escape(id)}`)).filter(Boolean) as SVGGElement[];
      const shapes = groups.flatMap((g) => [...g.querySelectorAll<SVGElement>(SHAPES)]);
      for (const el of shapes) if (!el.hasAttribute("data-orig-fill")) el.setAttribute("data-orig-fill", el.getAttribute("fill") ?? "");
      // The part's average drawn colour, to decide whether the spec colour is a real change.
      const rgbs = shapes.map((el) => hexToRgb(el.getAttribute("data-orig-fill")!)).filter(Boolean) as number[][];
      const avg = rgbs.length ? rgbToHex([0, 1, 2].map((i) => rgbs.reduce((s, c) => s + c[i], 0) / rgbs.length)) : null;
      const want = colors[part];
      const recolor = want && want !== baseline[part] && (!avg || colorDistance(want, avg) > RECOLOR_THRESHOLD) ? want : null;
      const fill = prints[part] ? `url(#${patternId(part)})` : recolor;
      for (const el of shapes) {
        const orig = el.getAttribute("data-orig-fill");
        if (fill) el.setAttribute("fill", fill);
        else if (orig) el.setAttribute("fill", orig);
        else el.removeAttribute("fill");
      }
      for (const g of groups) {
        g.setAttribute("data-part", part);
        g.style.display = hidden.includes(part) ? "none" : "";
        g.classList.toggle("hl", hover === part || menu?.part === part);
      }
    }
  }, [html, sketch, baseline, colors, prints, hidden, hover, menu]);

  const partAt = (target: EventTarget | null): PartName | null => {
    const g = (target as Element | null)?.closest?.('g[id^="component-"]');
    return g ? idToPart.get(g.id) ?? null : null;
  };

  if (!sketch) {
    return <div className="placeholder">{drawing ? `Drawing your shirt… ${elapsed} s` : "No sketch yet"}</div>;
  }

  return (
    <div className="sketch-wrap" style={{ position: "relative" }}>
      <style>{CSS_TEXT}</style>
      <div
        ref={host}
        className={`sketch sketch-host${drawing ? " is-drawing" : ""}`}
        data-testid="sketch"
        onMouseMove={(e) => setHover(partAt(e.target))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          const part = partAt(e.target);
          if (!part) { setMenu(null); return; }
          const r = host.current!.getBoundingClientRect();
          setMenu({ part, x: e.clientX - r.left, y: e.clientY - r.top });
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {hover && !menu && <div className="sketch-tip">{LABEL[hover]}</div>}
      {drawing && <div className="sketch-progress">Drawing your shirt… {elapsed} s</div>}
      {hidden.length > 0 && (
        <button className="sketch-showall" onClick={() => setHidden([])}>Show hidden ({hidden.map((p) => LABEL[p]).join(", ")})</button>
      )}
      {menu && (
        <PartMenu
          part={menu.part}
          x={menu.x}
          y={menu.y}
          color={colors[menu.part]}
          print={prints[menu.part]?.type ?? null}
          onClose={() => setMenu(null)}
          onHide={() => { setHidden((h) => [...h, menu.part]); setMenu(null); }}
        />
      )}
    </div>
  );
}

function PartMenu(props: {
  part: PartName; x: number; y: number; color?: string; print: Print["type"] | null;
  onClose(): void; onHide(): void;
}) {
  const { part, x, y, color, print } = props;
  return (
    <div className="part-menu" role="dialog" aria-label={`${LABEL[part]} menu`} style={{ left: x, top: y }} onClick={(e) => e.stopPropagation()}>
      <div className="part-menu-head">
        <strong>{LABEL[part]}</strong>
        <button aria-label="Close" onClick={props.onClose}>×</button>
      </div>
      <div className="part-menu-row">
        {SWATCHES.map((c) => (
          <button key={c} className={`swatch${color === c ? " on" : ""}`} title={c} aria-label={`Colour ${c}`} data-color={c}
            style={{ background: c }} onClick={() => recolorPart(part, c)} />
        ))}
        <input type="color" aria-label="Pick colour" value={color && /^#[0-9a-f]{6}$/i.test(color) ? color : "#9dbdeb"}
          onChange={(e) => recolorPart(part, e.target.value)} />
      </div>
      <div className="part-menu-row">
        {([null, "stripes", "check", "dots"] as const).map((t) => (
          <button key={t ?? "plain"} className={`chip${print === t ? " on" : ""}`} onClick={() => setPartPrint(part, t)}>
            {t ?? "plain"}
          </button>
        ))}
      </div>
      <div className="part-menu-row">
        <button className="chip" onClick={props.onHide}>Hide</button>
      </div>
    </div>
  );
}

const CSS_TEXT = `
.sketch-host { transition: opacity .2s; }
.sketch-host.is-drawing { opacity: .35; pointer-events: none; }
.sketch-host svg { width: 100%; height: auto; display: block; }
.sketch-host g[data-part] { cursor: pointer; }
.sketch-host g.hl path, .sketch-host g.hl circle { stroke: #ff4f00; stroke-width: 3; paint-order: stroke; filter: brightness(1.04); }
.sketch-progress { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-weight: 600; color: #333; pointer-events: none; }
.sketch-tip { position: absolute; left: 8px; top: 8px; background: #222; color: #fff; font-size: 12px; padding: 2px 8px; border-radius: 4px; pointer-events: none; }
.sketch-showall { position: absolute; right: 8px; top: 8px; font-size: 12px; }
.part-menu { position: absolute; z-index: 10; background: #fff; border: 1px solid #ddd; border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,.15); padding: 8px; width: 220px; transform: translate(-50%, 8px); }
.part-menu-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.part-menu-head button { border: 0; background: none; font-size: 18px; cursor: pointer; }
.part-menu-row { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 0; align-items: center; }
.swatch { width: 20px; height: 20px; border-radius: 50%; border: 1px solid #ccc; cursor: pointer; padding: 0; }
.swatch.on { outline: 2px solid #ff4f00; outline-offset: 1px; }
.part-menu input[type=color] { width: 28px; height: 22px; padding: 0; border: 0; background: none; }
.chip { font-size: 12px; padding: 2px 8px; border-radius: 12px; border: 1px solid #ccc; background: #f7f7f5; cursor: pointer; }
.chip.on { background: #222; color: #fff; border-color: #222; }
`;
