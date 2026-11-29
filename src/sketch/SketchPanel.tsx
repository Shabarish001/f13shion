// The sketch, live. Hover highlights a part; click (or Tab to a part and press Enter) opens colour / print / hide.
// Recolour and print write spec.colors and spec.prints, and the sketch repaints from the spec, so voice edits
// show here too. Toolbar: front/back view, zoom to fit, download SVG. When F13 sent a photo of the drawing,
// PhotoSlider wipes or fades from one to the other. After an import the user's original sits small in the corner.
import DOMPurify from "dompurify";
import { noteSketchHover } from "../agent/look";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PartName, Print, Sketch } from "../contract";
import { store, useStore } from "../store";
import { recolorPart, setPartPrint } from "./actions";
import { drawBackView } from "./generate";
import { graphicView, withGraphics } from "./graphics";
import { redrawImported } from "./import";
import { PhotoSlider } from "./PhotoSlider";
import { colorDistance, hexToRgb, patternId, patternSvg, rgbToHex, SWATCHES } from "./prints";
import { SELECTION_CSS, selectPartAt, useSelectionHighlight } from "./link";
import { setSketchUi, useSketchUi } from "./state";
import { GarmentGhost, GHOST_CSS } from "./Ghost";
import { RULE_LABEL, ruledOut, suppressedIds } from "./suppress";
const COVER_FROM: PartName[] = ["body", "bodice", "skirt", "leg", "placket"];

const SHAPES = "path,circle,rect,polygon,ellipse,polyline,line";
/** A spec colour this far (RGB distance) from what F13 drew replaces it; closer keeps F13's own shading. */
const RECOLOR_THRESHOLD = 40;
export const PART_LABEL: Record<PartName, string> = {
  body: "Body", collar: "Collar", sleeve: "Sleeves", cuff: "Cuffs", pocket: "Pockets", placket: "Placket",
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
  const front = useStore((s) => s.sketch);
  const drawing = useStore((s) => s.busy.sketch);
  const specBusy = useStore((s) => s.busy.spec);
  const colors = useStore((s) => s.spec.colors);
  const prints = useStore((s) => s.spec.prints);
  const brief = useStore((s) => s.brief);
  const features = useStore((s) => s.spec.features);
  const [showRuledOut, setShowRuledOut] = useState(false);
  const { view, back, backBusy, backError, original, stage, importDescription, partClick, drawingGarment, garment: shownGarment } = useSketchUi();
  const [hidden, setHidden] = useState<PartName[]>([]);
  const [hover, setHover] = useState<PartName | null>(null);
  const [menu, setMenu] = useState<{ part: PartName; x: number; y: number } | null>(null);
  const [fit, setFit] = useState(true);
  const [bigOriginal, setBigOriginal] = useState(false);
  // The colour each part shows right now (spec colour when it repaints the part, else F13's own), for the chips.
  const [shown, setShown] = useState<Partial<Record<PartName, string>>>({});
  const host = useRef<HTMLDivElement>(null);
  const busy = drawing || backBusy;
  const elapsed = useElapsed(busy);
  // A new design of another garment: show that garment's outline, not the previous drawing faded out.
  const ghost = drawing && drawingGarment && drawingGarment !== shownGarment ? drawingGarment : null;

  // The drawing on screen: the front, or the back view of the same request once it has been drawn.
  const backReady = back && front?.request && back.forRequest === front.request ? back.sketch : null;
  const sketch: Sketch | null = view === "back" ? backReady ?? null : front;

  // Asking for the back view draws it (or reads it from cache) for the current front request.
  useEffect(() => {
    if (view === "back" && front?.request && !backReady && !backBusy && !backError) drawBackView(front).catch(() => {});
  }, [view, front, backReady, backBusy, backError]);

  // Graphics placed on the pattern ("put a bee on the chest") show on the drawing too, on the matching part.
  const pieces = useStore((s) => s.pieces);
  const html = useMemo(() => (sketch ? sanitize(withGraphics(sketch, pieces, view)) : ""), [sketch, pieces, view]);
  // A graphic just added where this view can't show it ("a flame on the back" while the front is up): switch views.
  const seenGraphics = useRef<Set<string> | null>(null);
  useEffect(() => {
    const now = pieces.flatMap((p) => (p.graphics ?? []).map((g) => ({ id: g.id, view: graphicView(p) })));
    const seen = seenGraphics.current;
    seenGraphics.current = new Set(now.map((g) => g.id));
    if (!seen) return;                                   // first render: nothing was "just added"
    const added = now.filter((g) => !seen.has(g.id));
    const want = added.at(-1)?.view;
    if (want && want !== "both" && want !== view) setSketchUi({ view: want, backError: null });
  }, [pieces, view]);
  const idToPart = useMemo(() => {
    const m = new Map<string, PartName>();
    for (const [part, ids] of Object.entries(sketch?.parts ?? {})) for (const id of ids ?? []) m.set(id, part as PartName);
    return m;
  }, [sketch]);
  // F13 ignores "no X": hide what the brief or spec rules out (buttons on a "no buttons" shirt), unless the
  // user asks to see them. Kept out of the download too.
  const rules = useMemo(() => ruledOut(brief, front?.request, { features }), [brief, front, features]);
  const ruledIds = useMemo(
    () => new Set(sketch && !showRuledOut ? suppressedIds(sketch, rules, "removed") : []),
    [sketch, rules, showRuledOut],
  );
  const coveredIds = useMemo(
    () => new Set(sketch && !showRuledOut ? suppressedIds(sketch, rules, "covered") : []),
    [sketch, rules, showRuledOut],
  );
  const partList = useMemo(
    () => (Object.keys(sketch?.parts ?? {}) as PartName[])
      .filter((p) => sketch?.parts[p]?.some((id) => !ruledIds.has(id) && !coveredIds.has(id))),
    [sketch, ruledIds, coveredIds],
  );

  // A new design starts with every part visible and no menu open.
  useEffect(() => { setHidden([]); setMenu(null); setHover(null); }, [front]);
  useEffect(() => { setMenu(null); }, [view]);

  // Apply the spec (colours, prints), hidden parts, hover, keyboard focus targets and zoom to the live SVG.
  useLayoutEffect(() => {
    const svg = host.current?.querySelector("svg");
    if (!svg || !sketch) return;
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `${view === "back" ? "Back" : "Front"} view sketch`);

    svg.querySelector("defs#f13-prints")?.remove();
    const rawDefs = Object.entries(prints).map(([part, p]) => patternSvg(part as PartName, p as Print)).join("");
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    defs.id = "f13-prints";
    defs.innerHTML = rawDefs
      ? sanitize(`<svg xmlns="http://www.w3.org/2000/svg">${rawDefs}</svg>`).replace(/^<svg\b[^>]*\/>$|^<svg\b[^>]*>|<\/svg>$/gi, "")
      : "";
    svg.prepend(defs);

    const nowShown: Partial<Record<PartName, string>> = {};
    for (const [part, ids] of Object.entries(sketch.parts) as [PartName, string[]][]) {
      const groups = ids.map((id) => svg.querySelector<SVGGElement>(`#${CSS.escape(id)}`)).filter(Boolean) as SVGGElement[];
      const shapes = groups.flatMap((g) => [...g.querySelectorAll<SVGElement>(SHAPES)]);
      for (const el of shapes) if (!el.hasAttribute("data-orig-fill")) el.setAttribute("data-orig-fill", el.getAttribute("fill") ?? "");
      // The part's average drawn colour, to decide whether the spec colour is a real change.
      const rgbs = shapes.map((el) => hexToRgb(el.getAttribute("data-orig-fill")!)).filter(Boolean) as number[][];
      const avg = rgbs.length ? rgbToHex([0, 1, 2].map((i) => rgbs.reduce((s, c) => s + c[i], 0) / rgbs.length)) : null;
      const want = !specBusy ? colors[part] : undefined;
      const recolor = want && (!avg || colorDistance(want, avg) > RECOLOR_THRESHOLD) ? want : null;
      // a zoned print (contract v2.5) keeps the part's colour; the print goes on top, only in its zone (below)
      const fill = prints[part] && !prints[part]!.zone ? `url(#${patternId(part)})` : recolor;
      const shownColor = recolor ?? avg;
      if (shownColor) nowShown[part] = shownColor;
      for (const el of shapes) {
        const orig = el.getAttribute("data-orig-fill");
        if (fill && orig !== "none") el.setAttribute("fill", fill);
        else if (orig) el.setAttribute("fill", orig);
        else el.removeAttribute("fill");
      }
      groups.forEach((g, i) => {
        g.setAttribute("data-part", part);
        g.style.display = hidden.includes(part) || ruledIds.has(g.id) ? "none" : "";
        if (g.hasAttribute("data-covered") && !coveredIds.has(g.id)) g.removeAttribute("data-covered");
        g.classList.toggle("hl", hover === part || menu?.part === part);
        // One tab stop per part (its first group); the part list below the drawing offers the same.
        if (i === 0) {
          g.setAttribute("tabindex", "0");
          g.setAttribute("role", "button");
          g.setAttribute("aria-label", `${PART_LABEL[part]}: open colour and print menu`);
        } else g.removeAttribute("tabindex");
      });
    }

    setShown((prev) => (JSON.stringify(prev) === JSON.stringify(nowShown) ? prev : nowShown));

    // Zoned prints: the part's shapes as a clip, the print's pattern over the zone's box (side, band, fade).
    svg.querySelector("g#f13-zone-prints")?.remove();
    const zoned = (Object.entries(prints) as [PartName, Print][]).filter(([part, p]) => p?.zone && sketch.parts[part]?.length && !hidden.includes(part));
    if (zoned.length) {
      const NS = "http://www.w3.org/2000/svg";
      const layer = document.createElementNS(NS, "g");
      layer.id = "f13-zone-prints";
      layer.setAttribute("pointer-events", "none");
      const defs2 = document.createElementNS(NS, "defs");
      layer.appendChild(defs2);
      for (const [part, p] of zoned) {
        const groups = (sketch.parts[part] ?? []).map((id) => svg.querySelector<SVGGElement>(`#${CSS.escape(id)}`)).filter((g): g is SVGGElement => !!g && g.style.display !== "none");
        if (!groups.length) continue;
        let bb: DOMRect[] = [];
        try { bb = groups.map((g) => g.getBBox()); } catch { continue; }
        const x0 = Math.min(...bb.map((b) => b.x)), y0 = Math.min(...bb.map((b) => b.y));
        const x1 = Math.max(...bb.map((b) => b.x + b.width)), y1 = Math.max(...bb.map((b) => b.y + b.height));
        const z = p.zone!;
        let lx = x0, rx = x1;
        if (z.side && part !== "sleeve" && part !== "cuff") {
          // wearer's left = the viewer's right on the front view, the viewer's left on the back view
          const viewerRight = (z.side === "left") === (view !== "back");
          const mid = (x0 + x1) / 2;
          if (viewerRight) lx = mid; else rx = mid;
        }
        const ty0 = y0 + (y1 - y0) * z.y0, ty1 = y0 + (y1 - y0) * z.y1;
        const clip = document.createElementNS(NS, "clipPath");
        clip.id = `f13-zone-clip-${part}`;
        for (const g of groups) for (const el of g.querySelectorAll<SVGElement>(SHAPES)) {
          if (el.getAttribute("data-orig-fill") === "none") continue;
          const c = el.cloneNode(false) as SVGElement;
          c.removeAttribute("id");
          const tr = el.getAttribute("transform");
          if (tr) c.setAttribute("transform", tr);
          clip.appendChild(c);
        }
        defs2.appendChild(clip);
        const rect = document.createElementNS(NS, "rect");
        rect.setAttribute("x", String(lx)); rect.setAttribute("y", String(ty0));
        rect.setAttribute("width", String(Math.max(0, rx - lx))); rect.setAttribute("height", String(Math.max(0, ty1 - ty0)));
        rect.setAttribute("fill", `url(#${patternId(part)})`);
        if (z.fade) {
          const grad = document.createElementNS(NS, "linearGradient");
          grad.id = `f13-zone-fade-${part}`;
          grad.setAttribute("gradientUnits", "userSpaceOnUse");
          grad.setAttribute("x1", "0"); grad.setAttribute("x2", "0"); grad.setAttribute("y1", String(ty0)); grad.setAttribute("y2", String(ty1));
          const up = z.fade === "up";
          for (const [o, a] of [[0, up ? 0 : 1], [0.5, 0.9], [1, up ? 1 : 0]] as const) {
            const st = document.createElementNS(NS, "stop");
            st.setAttribute("offset", String(o)); st.setAttribute("stop-color", "#fff"); st.setAttribute("stop-opacity", String(a));
            grad.appendChild(st);
          }
          defs2.appendChild(grad);
          const mask = document.createElementNS(NS, "mask");
          mask.id = `f13-zone-mask-${part}`;
          mask.setAttribute("maskUnits", "userSpaceOnUse");
          const mr = rect.cloneNode() as SVGElement;
          mr.setAttribute("fill", `url(#${grad.id})`);
          mask.appendChild(mr);
          defs2.appendChild(mask);
          rect.setAttribute("mask", `url(#${mask.id})`);
        }
        const g = document.createElementNS(NS, "g");
        g.setAttribute("clip-path", `url(#${clip.id})`);
        g.setAttribute("data-zone-part", part);
        g.appendChild(rect);
        layer.appendChild(g);
      }
      const placed = svg.querySelector('g[data-graphics="placed"]');
      if (placed) svg.insertBefore(layer, placed); else svg.appendChild(layer);
    }

    // Ruled out: removed (sleeves, collar...) or painted over in the fabric colour (buttons, pockets: F13 cuts
    // holes for them into the part underneath, so removing them would leave white dots).
    const cover = COVER_FROM.map((p) => nowShown[p]).find(Boolean) ?? null;
    for (const g of svg.querySelectorAll<SVGGElement>('g[id^="component-"]')) {
      const shapes = [...g.querySelectorAll<SVGElement>(SHAPES)];
      if (ruledIds.has(g.id)) {
        g.style.display = "none"; g.setAttribute("data-ruled-out", "");
      } else if (coveredIds.has(g.id) && cover) {
        g.style.display = ""; g.setAttribute("data-covered", "");
        for (const el of shapes) {
          if (!el.hasAttribute("data-orig-fill")) el.setAttribute("data-orig-fill", el.getAttribute("fill") ?? "");
          el.setAttribute("fill", cover);
          // F13 cuts the hole a little larger than the button: a stroke in the same colour closes the ring.
          if (!el.hasAttribute("data-orig-stroke")) el.setAttribute("data-orig-stroke", el.getAttribute("stroke") ?? "");
          el.setAttribute("stroke", cover);
          el.setAttribute("stroke-width", "9");
        }
      } else {
        if (g.hasAttribute("data-ruled-out") && !idToPart.has(g.id)) g.style.display = "";
        if (g.hasAttribute("data-covered") && !idToPart.has(g.id)) {
          for (const el of shapes) {
            const o = el.getAttribute("data-orig-fill"); if (o) el.setAttribute("fill", o);
            const st = el.getAttribute("data-orig-stroke");
            if (st) el.setAttribute("stroke", st); else el.removeAttribute("stroke");
            el.removeAttribute("stroke-width");
          }
        }
        g.removeAttribute("data-ruled-out"); g.removeAttribute("data-covered");
      }
    }

    // Zoom to fit: crop the viewBox to the drawing itself (F13 leaves wide margins), with a small border.
    if (!svg.hasAttribute("data-orig-viewbox")) svg.setAttribute("data-orig-viewbox", svg.getAttribute("viewBox") ?? "");
    const orig = svg.getAttribute("data-orig-viewbox");
    if (fit) {
      try {
        const b = (svg as SVGSVGElement).getBBox();
        if (b.width > 0 && b.height > 0) {
          const m = Math.max(b.width, b.height) * 0.03;
          svg.setAttribute("viewBox", `${b.x - m} ${b.y - m} ${b.width + 2 * m} ${b.height + 2 * m}`);
        }
      } catch { /* not rendered yet */ }
    } else if (orig) svg.setAttribute("viewBox", orig);
  }, [html, sketch, view, specBusy, colors, prints, hidden, hover, menu, fit, ruledIds, coveredIds, idToPart]);

  // Selected piece (from here, the pattern or the 3D) -> outline its part in the drawing.
  useSelectionHighlight(host, sketch, view, html);

  const partAt = (target: EventTarget | null): PartName | null => {
    const g = (target as Element | null)?.closest?.('g[id^="component-"]');
    return g ? idToPart.get(g.id) ?? null : null;
  };

  const openMenu = useCallback((part: PartName, anchor?: Element | null) => {
    const r = host.current?.getBoundingClientRect();
    const a = anchor?.getBoundingClientRect();
    if (!r) return;
    const x = a ? a.left + a.width / 2 - r.left : r.width / 2;
    const y = a ? Math.min(a.top + a.height / 2, r.bottom - 40) - r.top : r.height / 3;
    setMenu({ part, x: Math.max(110, Math.min(r.width - 110, x)), y });
  }, []);

  const download = () => {
    const svg = host.current?.querySelector("svg");
    if (!svg) return;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.querySelectorAll(".hl").forEach((g) => g.classList.remove("hl"));
    copy.querySelectorAll("[data-ruled-out]").forEach((g) => g.remove());
    copy.querySelectorAll("[tabindex],[role]").forEach((g) => { g.removeAttribute("tabindex"); g.removeAttribute("role"); g.removeAttribute("aria-label"); });
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const blob = new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `f13shion-${view}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const canBack = Boolean(front?.request);
  const canRedraw = front?.source === "import" && !front.request && Boolean(importDescription);
  const redraw = async () => {
    store().setError(null);
    store().setBusy("sketch", true);
    try {
      store().setSketch(await redrawImported());
    } catch (e) {
      store().setError(e instanceof Error ? e.message : String(e));
    } finally {
      store().setBusy("sketch", false);
    }
  };
  const label = stage ?? (backBusy ? "Drawing the back view…" : "Drawing your design…");

  if (!front) {
    return (
      <div className="placeholder" aria-live="polite">
        {busy && drawingGarment ? <div className="sk-stage"><style>{CSS_TEXT + GHOST_CSS}</style><GarmentGhost garment={drawingGarment} label={`${label} ${elapsed} s`} /></div>
          : busy ? <span className="sk-spin">{label} {elapsed} s</span> : "No sketch yet. Describe a garment or import a sketch."}
      </div>
    );
  }

  return (
    <div className="sk" onKeyDown={(e) => { if (e.key === "Escape") setMenu(null); }}>
      <style>{CSS_TEXT + SELECTION_CSS + GHOST_CSS}</style>
      <div className="sk-bar" role="toolbar" aria-label="Sketch tools">
        <div className="sk-seg" role="group" aria-label="View">
          <button aria-pressed={view === "front"} onClick={() => setSketchUi({ view: "front" })}>Front</button>
          <button aria-pressed={view === "back"} disabled={!canBack}
            title={canBack ? "Show the back view" : "Back view needs an F13 drawing: use Redraw with F13 first"}
            onClick={() => setSketchUi({ view: "back", backError: null })}>Back</button>
        </div>
        <button aria-pressed={fit} onClick={() => setFit((f) => !f)} title="Zoom the drawing to fit the panel">
          Fit
        </button>
        <button onClick={download} disabled={!sketch} title="Download this view as SVG, with your colours">Download SVG</button>
        {rules.length > 0 && (
          <button aria-pressed={showRuledOut} onClick={() => setShowRuledOut((v) => !v)}
            title="F13 sometimes draws parts the brief rules out; they are hidden here and in the download">
            {showRuledOut ? "Hide" : "Hidden:"} {rules.map((r) => RULE_LABEL[r]).join(", ")}{showRuledOut ? "" : " (show)"}
          </button>
        )}
        {canRedraw && (
          <button onClick={redraw} disabled={busy} title="Let F13 redraw your SVG as a clean vector with editable parts and a back view">
            Redraw with F13
          </button>
        )}
        {hidden.length > 0 && (
          <button onClick={() => setHidden([])} title="Show hidden parts">Show {hidden.map((p) => PART_LABEL[p]).join(", ")}</button>
        )}
      </div>

      <div className="sk-stage">
        {sketch ? (
          <div
            ref={host}
            className={`sketch sk-host${busy ? " is-drawing" : ""}${ghost ? " is-replaced" : ""}`}
            data-testid="sketch"
            onMouseMove={(e) => {
              const part = partAt(e.target);
              setHover(part);
              const r = host.current?.getBoundingClientRect();
              noteSketchHover(part, r && r.width ? (e.clientX - r.left) / r.width : undefined);   // the co-pilot's "this" (src/agent/look.ts)
            }}
            onMouseLeave={() => setHover(null)}
            onClick={(e) => {
              const part = partAt(e.target);
              if (!part) { setMenu(null); return; }
              selectPartAt(part, host.current, { x: e.clientX }, view);
              if (partClick === "select") { setMenu(null); return; }
              const r = host.current!.getBoundingClientRect();
              setMenu({ part, x: Math.max(110, Math.min(r.width - 110, e.clientX - r.left)), y: e.clientY - r.top });
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              const part = partAt(e.target);
              if (!part) return;
              e.preventDefault();
              selectPartAt(part, host.current, { el: e.target as Element }, view);
              if (partClick !== "select") openMenu(part, e.target as Element);
            }}
            onFocus={(e) => setHover(partAt(e.target))}
            onBlur={() => setHover(null)}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <div className="sk-empty" ref={host}>
            {backError ? (
              <div role="alert">
                <p>{backError}</p>
                <button onClick={() => setSketchUi({ backError: null })}>Try again</button>
              </div>
            ) : <span className="sk-spin">Drawing the back view… {elapsed} s</span>}
          </div>
        )}
        <PhotoSlider sketch={sketch} />
        {hover && !menu && <div className="sk-tip">{PART_LABEL[hover]}</div>}
        {ghost ? <GarmentGhost garment={ghost} label={`${label} ${elapsed} s`} />
          : busy && sketch && <div className="sk-progress" aria-live="polite"><span className="sk-spin">{label} {elapsed} s</span></div>}
        {original && front.source === "import" && (
          <button className={`sk-original${bigOriginal ? " big" : ""}`} onClick={() => setBigOriginal((b) => !b)}
            title={bigOriginal ? "Make the original small" : "Your original: click to enlarge"}>
            <img src={original.url} alt={`Your original: ${original.name}`} />
            <span>Original</span>
          </button>
        )}
        {menu && sketch && (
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

      {sketch && !ghost && partList.length > 0 && (
        <div className="sk-parts" role="group" aria-label="Parts">
          {partList.map((p) => (
            <button key={p} className={`chip${menu?.part === p ? " on" : ""}${hidden.includes(p) ? " off" : ""}`}
              onMouseEnter={() => setHover(p)} onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(p)} onBlur={() => setHover(null)}
              onClick={(e) => {
                if (hidden.includes(p)) { setHidden((h) => h.filter((x) => x !== p)); return; }
                const g = host.current?.querySelector(`#${CSS.escape(sketch.parts[p]![0])}`);
                selectPartAt(p, host.current, { el: g }, view);
                if (partClick !== "select") openMenu(p, g ?? e.currentTarget);
              }}>
              <span className="dot" style={{ background: prints[p] ? `repeating-linear-gradient(90deg, ${prints[p]!.colors[0]} 0 3px, ${prints[p]!.colors[1] ?? "#fff"} 3px 5px)` : shown[p] ?? "#ddd" }} />
              {PART_LABEL[p]}{hidden.includes(p) ? " (hidden)" : ""}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function PartMenu(props: {
  part: PartName; x: number; y: number; color?: string; print: Print["type"] | null;
  onClose(): void; onHide(): void;
}) {
  const { part, x, y, color, print } = props;
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    opener.current = document.activeElement;
    ref.current?.querySelector<HTMLElement>("button.swatch")?.focus({ preventScroll: true });
    const ret = opener.current;
    return () => { if (ret instanceof HTMLElement || ret instanceof SVGElement) (ret as HTMLElement).focus?.({ preventScroll: true }); };
  }, [part]);
  return (
    <div ref={ref} className="part-menu" role="dialog" aria-label={`${PART_LABEL[part]}: colour and print`}
      style={{ left: x, top: y }} onClick={(e) => e.stopPropagation()}>
      <div className="part-menu-head">
        <strong>{PART_LABEL[part]}</strong>
        <button aria-label="Close" onClick={props.onClose}>×</button>
      </div>
      <div className="part-menu-row" role="group" aria-label="Colour">
        {SWATCHES.map((c) => (
          <button key={c} className={`swatch${color === c ? " on" : ""}`} title={c} aria-label={`Colour ${c}`} data-color={c}
            aria-pressed={color === c} style={{ background: c }} onClick={() => recolorPart(part, c)} />
        ))}
        <input type="color" aria-label="Pick any colour" value={color && /^#[0-9a-f]{6}$/i.test(color) ? color : "#9dbdeb"}
          onChange={(e) => recolorPart(part, e.target.value)} />
      </div>
      <div className="part-menu-row" role="group" aria-label="Print">
        {([null, "stripes", "check", "dots"] as const).map((t) => (
          <button key={t ?? "plain"} className={`chip${print === t ? " on" : ""}`} aria-pressed={print === t}
            onClick={() => setPartPrint(part, t)}>
            {t ?? "plain"}
          </button>
        ))}
        {print === "f13" && (
          <button key="f13" type="button" className="chip on" aria-pressed={true} onClick={() => {}}>
            motif
          </button>
        )}
      </div>
      <div className="part-menu-row">
        <button className="chip" onClick={props.onHide}>Hide</button>
      </div>
    </div>
  );
}

const CSS_TEXT = `
.sk { display: flex; flex-direction: column; gap: 12px; min-height: 0; }
.sk button { font: inherit; }
.sk-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 13px; }
.sk-bar > button, .sk-seg button { height: 28px; padding: 0 12px; border: 1px solid var(--line-strong, #ccc); background: var(--surface, #fff); color: var(--ink, #1b1d1b); border-radius: var(--r-control, 8px); cursor: pointer; transition: background-color 140ms var(--ease, ease-out); }
.sk-bar > button:hover:not(:disabled), .sk-seg button:hover:not(:disabled) { background: var(--raised, #efefec); }
.sk-bar button:disabled { opacity: .45; cursor: not-allowed; }
.sk-seg { display: inline-flex; }
.sk-seg button { border-radius: 0; }
.sk-seg button:first-child { border-radius: var(--r-control, 8px) 0 0 var(--r-control, 8px); }
.sk-seg button:last-child { border-radius: 0 var(--r-control, 8px) var(--r-control, 8px) 0; border-left: 0; }
.sk-seg button[aria-pressed=true], .sk-bar > button[aria-pressed=true] { background: var(--raised, #efefec) var(--stitch); color: var(--ink, #1b1d1b); }
.sk-stage { position: relative; min-height: 240px; aspect-ratio: 4 / 3; max-height: 70vh; background: var(--surface, #fff); border-radius: var(--r-control, 8px); }
.sk-host { width: 100%; height: 100%; transition: opacity 200ms var(--ease, ease-out); }
.sk-host.is-drawing { opacity: .35; pointer-events: none; }
.sk-host.is-replaced { visibility: hidden; }
.sk-host svg { width: 100%; height: 100%; display: block; }
.sk-host g[data-part] { cursor: pointer; outline: none; }
.sk-host g.hl path, .sk-host g.hl circle, .sk-host g.hl rect, .sk-host g.hl polygon, .sk-host g.hl ellipse { stroke: var(--accent, #22443a); stroke-width: 3; stroke-dasharray: 6 4; paint-order: stroke; }
.sk-host g[data-part]:focus-visible path, .sk-host g[data-part]:focus-visible circle, .sk-host g[data-part]:focus-visible rect, .sk-host g[data-part]:focus-visible polygon, .sk-host g[data-part]:focus-visible ellipse { stroke: var(--accent, #22443a); stroke-width: 4; stroke-dasharray: 6 4; paint-order: stroke; }
.sk-host g[data-part]:focus { outline: none; }
.sk-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center; color: var(--ink-2, #555); padding: 16px; }
.sk-progress { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-weight: 500; color: var(--ink, #1b1d1b); pointer-events: none; }
.sk-spin::before { content: ""; display: inline-block; width: 12px; height: 12px; margin-right: 8px; vertical-align: -1px; border: 2px solid var(--line-strong, #ccc); border-top-color: var(--ink-2, #555); border-radius: 50%; animation: sk-spin .8s linear infinite; }
@keyframes sk-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .sk-spin::before { animation: none; } }
.sk-tip { position: absolute; left: 8px; top: 8px; background: var(--ink, #1b1d1b); color: var(--surface, #fff); font-size: 12px; padding: 2px 8px; border-radius: 6px; pointer-events: none; }
.sk-original { position: absolute; right: 8px; top: 8px; width: 92px; padding: 4px; background: var(--surface, #fff); border: 1px solid var(--line, #e6e6e3); border-radius: var(--r-control, 8px); box-shadow: 0 8px 24px rgba(0,0,0,.06); cursor: zoom-in; display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 11px; color: var(--ink-3, #767a75); z-index: 5; }
.sk-original.big { width: min(60%, 360px); cursor: zoom-out; }
.sk-original img { width: 100%; height: auto; max-height: 60vh; object-fit: contain; border-radius: 4px; }
.sk-parts { display: flex; flex-wrap: wrap; gap: 8px; }
.sk-parts .chip { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; }
.sk-parts .chip.off { opacity: .5; text-decoration: line-through; }
.sk-parts .dot { width: 10px; height: 10px; border-radius: 50%; border: 1px solid var(--line-strong, rgba(0,0,0,.2)); }
.part-menu { position: absolute; z-index: 10; background: var(--surface, #fff); border: 1px solid var(--line, #e6e6e3); border-radius: var(--r-card, 12px); box-shadow: 0 8px 24px rgba(0,0,0,.08); padding: 12px; width: 220px; transform: translate(-50%, 8px); }
.part-menu-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.part-menu-head button { border: 0; background: none; font-size: 18px; color: var(--ink-2, #555); cursor: pointer; line-height: 1; }
.part-menu-row { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 0; align-items: center; }
.swatch { width: 24px; height: 24px; border-radius: 50%; border: 1px solid var(--line-strong, #ccc); cursor: pointer; padding: 0; }
.swatch.on { outline: 1.5px dashed var(--accent, #22443a); outline-offset: 2px; }
.part-menu input[type=color] { width: 32px; height: 24px; padding: 0; border: 0; background: none; cursor: pointer; }
.chip { font-size: 12px; min-height: 28px; padding: 4px 12px; border-radius: var(--r-control, 8px); border: 1px solid var(--line-strong, #ccc); background: var(--surface, #fff); color: var(--ink, #1b1d1b); cursor: pointer; transition: background-color 140ms var(--ease, ease-out); }
.chip:hover { background: var(--raised, #efefec); }
.chip.on { background: var(--raised, #efefec) var(--stitch); }
`;
