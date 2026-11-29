// The version strip (V1 · V2 · V3 · Compare in the sketch toolbar) and the read-only views it opens: one older
// version, or two side by side. "Use this version" makes a version the live design again (one undo step).
import DOMPurify from "dompurify";
import { useId, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import type { PartName, Print, Sketch, Spec } from "../contract";
import { colorDistance, hexToRgb, patternId, patternSvg, rgbToHex } from "../sketch/prints";
import { useStore } from "../store";
import { usePartBoxes } from "./boxes";
import { closeCompare, compare, partLabel, restoreVersion, useVersions, view, type Version } from "./store";

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const what = (v: Version) => (v.comment ? `${partLabel(v.comment.part)}: ${v.comment.text}` : v.label);

export function VersionStrip() {
  const { versions, current, viewing, compare: cmp } = useVersions();
  const drawing = useStore((s) => s.busy.sketch);
  const pinDrawing = useVersions((s) => s.pins.some((p) => p.status === "drawing"));
  if (!versions.length) return <span className="gl-label">VERSIONS APPEAR AFTER THE FIRST DRAWING</span>;
  const shown = cmp ? null : viewing ?? current;
  return (
    <div className="gl-seg vr-strip" role="group" aria-label="Versions">
      {versions.map((v) => (
        <button key={v.n} type="button" className="gl-btn vr-v" aria-pressed={shown === v.n || (cmp?.includes(v.n) ?? false)}
          title={`V${v.n} · ${what(v)} · ${clock(v.at)}${v.n === current ? " · live" : ""}`}
          onClick={() => view(v.n)}>
          V{v.n}{v.n === current ? <i className="vr-live" aria-label="live" /> : null}
        </button>
      ))}
      {drawing && pinDrawing && <span className="gl-btn vr-v vr-next" aria-live="polite">V{versions.at(-1)!.n + 1} · DRAWING</span>}
      <button type="button" className="gl-btn" disabled={versions.length < 2} aria-pressed={!!cmp}
        title={versions.length < 2 ? "Comment on a part to make a second version" : "Show two versions side by side"}
        onClick={() => {
          if (cmp) { closeCompare(); return; }
          const b = current ?? versions.at(-1)!.n;
          const a = versions.filter((v) => v.n !== b).at(-1)!.n;
          compare(Math.min(a, b), Math.max(a, b));
        }}>Compare</button>
    </div>
  );
}

/** What the sketch area shows instead of the live sketch: an older version, or two side by side (null = live). */
export function VersionStage(): ReactNode {
  const { versions, viewing, compare: cmp, current } = useVersions();
  if (cmp) {
    const [a, b] = cmp.map((n) => versions.find((v) => v.n === n));
    if (!a || !b) return null;
    return (
      <div className="vr-stage" role="region" aria-label={`Compare V${a.n} and V${b.n}`}>
        <div className="vr-stage-bar">
          <span className="gl-label">COMPARE V{a.n} / V{b.n} · {b.only ? `in V${b.n} only the ${partLabel(b.only).toLowerCase()} changed` : "each version is a full new drawing of the garment"}</span>
          <button type="button" className="gl-btn gl-btn--sm" onClick={closeCompare}>Close compare</button>
        </div>
        <div className="vr-compare">
          <VersionCard v={a} live={a.n === current} side="a" other={b} />
          <VersionCard v={b} live={b.n === current} side="b" other={a} />
        </div>
      </div>
    );
  }
  const v = viewing != null ? versions.find((x) => x.n === viewing) : null;
  if (!v) return null;
  return (
    <div className="vr-stage" role="region" aria-label={`Version ${v.n}`}>
      <div className="vr-stage-bar">
        <span className="gl-label">VIEWING V{v.n} · read-only{current != null ? ` · V${current} is live` : ""}</span>
        <button type="button" className="gl-btn gl-btn--sm" onClick={() => view(null)}>Back to the live sketch</button>
      </div>
      <div className="vr-single"><VersionCard v={v} live={v.n === current} /></div>
    </div>
  );
}

function VersionCard({ v, live, side, other }: { v: Version; live: boolean; side?: "a" | "b"; other?: Version }) {
  const busy = useStore((s) => s.busy.sketch || s.busy.spec);
  const versions = useVersions((s) => s.versions);
  return (
    <figure className="vr-fig" data-version={v.n}>
      <figcaption className="vr-cap">
        <span className="vr-cap-n gl-mono">V{v.n}{live ? " · LIVE" : ""}</span>
        <span className="vr-cap-what">{v.comment ? <>Comment {v.comment.pin} · <b>{partLabel(v.comment.part)}</b>: {v.comment.text}</> : v.label}</span>
        <span className="gl-mono vr-cap-t">{clock(v.at)}</span>
      </figcaption>
      <VersionSvg sketch={v.sketch} spec={v.spec} pin={v.comment ? v.comment : null} label={`Version ${v.n} sketch`} />
      <div className="vr-fig-foot">
        {side && other && versions.length > 2 && (
          <label className="gl-label">SHOW
            <select className="gl-hsel" value={v.n} onChange={(e) => compare(...order(side, Number(e.target.value), other.n))}>
              {versions.filter((x) => x.n !== other.n).map((x) => <option key={x.n} value={x.n}>V{x.n}</option>)}
            </select>
          </label>
        )}
        {v.comment && <span className="gl-label">{v.only ? `Only the ${partLabel(v.only).toLowerCase()} changed` : "A new drawing of the whole garment with this comment"}</span>}
        <button type="button" className="gl-btn gl-btn--sm gl-btn--inv" disabled={live || busy} onClick={() => restoreVersion(v.n)}>
          {live ? "In use" : "Use this version"}
        </button>
      </div>
    </figure>
  );
}

const order = (side: "a" | "b", n: number, o: number): [number, number] => (side === "a" ? [n, o] : [o, n]);

const VER_SHAPES = "path,circle,rect,polygon,ellipse,polyline,line";
const VER_RECOLOR_THRESHOLD = 40;

/** A version's drawing, read-only, zoomed to fit, with the pin of the comment that made it. */
export function VersionSvg({ sketch, spec, pin, label }: { sketch: Sketch; spec?: Spec; pin: { pin: number; part: PartName } | null; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/:/g, "");
  const html = useMemo(() => DOMPurify.sanitize(sketch.svg, { USE_PROFILES: { svg: true, svgFilters: true } }), [sketch]);
  useLayoutEffect(() => {
    const svg = box.current?.querySelector("svg");
    if (!svg) return;
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
    if (spec) {
      svg.querySelector("defs#f13-prints")?.remove();
      const rawDefs = Object.entries(spec.prints ?? {})
        .map(([part, p]) => (p ? patternSvg(part as PartName, p as Print) : ""))
        .join("");
      if (rawDefs) {
        const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        defs.id = "f13-prints";
        defs.innerHTML = DOMPurify.sanitize(`<svg xmlns="http://www.w3.org/2000/svg">${rawDefs}</svg>`, { USE_PROFILES: { svg: true, svgFilters: true } })
          .replace(/^<svg\b[^>]*\/>$|^<svg\b[^>]*>|<\/svg>$/gi, "");
        defs.querySelectorAll("pattern").forEach((el) => { if (el.id) el.id = `${uid}-${el.id}`; });
        svg.prepend(defs);
      }
      for (const [part, ids] of Object.entries(sketch.parts) as [PartName, string[]][]) {
        const groups = (ids ?? []).map((id) => svg.querySelector<SVGGElement>(`#${CSS.escape(id)}`)).filter(Boolean) as SVGGElement[];
        const shapes = groups.flatMap((g) => [...g.querySelectorAll<SVGElement>(VER_SHAPES)]);
        for (const el of shapes) if (!el.hasAttribute("data-orig-fill")) el.setAttribute("data-orig-fill", el.getAttribute("fill") ?? "");
        const rgbs = shapes.map((el) => hexToRgb(el.getAttribute("data-orig-fill")!)).filter(Boolean) as number[][];
        const avg = rgbs.length ? rgbToHex([0, 1, 2].map((i) => rgbs.reduce((s, c) => s + c[i], 0) / rgbs.length)) : null;
        const want = spec.colors?.[part];
        const recolor = want && (!avg || colorDistance(want, avg) > VER_RECOLOR_THRESHOLD) ? want : null;
        const fill = spec.prints?.[part] && !spec.prints[part]!.zone ? `url(#${uid}-${patternId(part)})` : recolor;
        for (const el of shapes) {
          const orig = el.getAttribute("data-orig-fill");
          if (fill && orig !== "none") el.setAttribute("fill", fill);
          else if (orig) el.setAttribute("fill", orig);
          else el.removeAttribute("fill");
        }
      }
    }
    try {
      const b = (svg as SVGSVGElement).getBBox();
      const m = Math.max(b.width, b.height) * 0.03;
      if (b.width > 0) svg.setAttribute("viewBox", `${b.x - m} ${b.y - m} ${b.width + 2 * m} ${b.height + 2 * m}`);
    } catch { /* not laid out */ }
  }, [html, label, sketch, spec, uid]);
  const { boxes } = usePartBoxes(box, () => box.current?.querySelector("svg") ?? null, sketch);
  const pb = pin ? boxes[pin.part] : null;
  const fx = useVersions((s) => (pin ? s.pins.find((p) => p.n === pin.pin) : null));
  return (
    <div className="vr-svg-wrap" ref={box}>
      <div className="vr-svg" dangerouslySetInnerHTML={{ __html: html }} />
      {pin && pb && (
        <>
          <div className="vr-outline" style={{ left: pb.x, top: pb.y, width: pb.w, height: pb.h }} aria-hidden />
          <span className="vr-pin vr-pin--done" aria-hidden
            style={{ left: pb.x + (fx?.fx ?? 0.5) * pb.w - 13, top: pb.y + (fx?.fy ?? 0.3) * pb.h - 13 }}>{pin.pin}</span>
        </>
      )}
    </div>
  );
}
