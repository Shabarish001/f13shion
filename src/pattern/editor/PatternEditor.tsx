// Person B's 2D pattern editor: the pieces at true scale on a cutting mat, or laid out on the fabric.
// Pieces view: click a piece to select it (shared with the 3D view), drag its points to reshape it, click a seam
// to change its sewing order or direction or to unpick it, join two edges into a new seam, drag graphics.
// Fabric view: drag pieces to rearrange the cutting layout. "Make pattern" rebuilds and lays the pieces out.
import { useEffect, useMemo, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import type { Graphic, Piece, Print, Seam, SeamSide, Size } from "../../contract";
import { useStore } from "../../store";
import { currentExtras, generateEdited, hasPattern } from "../actions";
import { patternLimits } from "../engine/garments";
import { edits, falloff, hasEdits, mirrorIndex, pairOf, sideBetween, usePatternEdits } from "../edits";
import { walk, type Pt } from "../engine/geometry";
import { computeLayout, hasNap, layoutProblems, shelfPack, type Placement } from "../engine/layout";
import { isSide, seamIssues, type SeamIssue } from "../engine/seamCheck";
import { exportDxf, exportMarkerSvg, exportPieceSvg } from "../export";
import { cutLine, edgeSa, grainArrow, maxSa, notchSlit, seamSegments } from "../allowance";
import { pieceMarks, type Mark } from "../marks";
import { alongOutline, capEase, capEaseText, easeText, seamPair } from "../measure";
import { drawPieceTexture, pieceLook, svgAspect, svgDataUrl } from "../texture";
import { zoneRect } from "../look";
import { analyse, applyDeltas, type DeltaSet, type SeamChange, bendSpan, densify, smoothSpan, type Span, fullMove, moveCorner, moveProblem, moveSpan, seamChanges, seamEnds, shapeProblem, snap, type Shape } from "../smart";
import { seamName } from "./seamNames";
import { Sewing2D } from "../../three/Sewing2D";   // "Sewing" toggle: CLO-style numbered seam connectors (3D cloth)
import { useSewing } from "../../three/sewingView";
import { undoLatest } from "../../voice/router";
import "./editor.css";
import { PatternMark } from "../../mark/PatternMark";   // a zone marked in the studio (src/mark)

type Mode = "pieces" | "fabric";
type Box = { x: number; y: number; w: number; h: number };
type PointPick = { pieceId: string; i: number };
/** A ruler end: a point on the board (cm), and the outline point it snapped to, if any. */
type RulerPt = { p: Pt; pieceId?: string; i?: number };
/** A smart drag: a corner (k = key number), the middle of an edge (bend) or a whole edge (k = span number). */
type SmartDrag = { pieceId: string; kind: "corner" | "bend" | "edge"; k: number; sx: number; sy: number; dx: number; dy: number; shift: boolean; alt: boolean; densified?: boolean };
const SNAP_CM = 0.5, FINE_CM = 0.1;
const DART_W = 2, DART_LEN = 8;
const NEST_COLORS = ["#2f6fd6", "#16a085", "#b07d00", "#d35400", "#a2307a"];   // XS .. XL   // a new dart: width at the edge and length (cm)
const SIZES: Size[] = ["XS", "S", "M", "L", "XL"];
const BOARD_W = 130;   // cm: width of the pieces board
const REMOVABLE = /^(pocket|collar$|cuff_|sleeve_placket_|loop$|patch_|hood_)/;
const JOIN_STEPS = [
  "Click the point where the first edge starts.",
  "Click the point where the first edge ends.",
  "Click the point on the other edge that meets the first start.",
  "Click the point where the other edge ends.",
];

const pathOf = (outline: Pt[]) => "M" + outline.map(([x, y]) => `${x},${y}`).join("L") + "Z";
const sidePoints = (outline: Pt[], s: Pick<SeamSide, "start" | "end" | "dir">) => walk(outline.length, s.start, s.end, s.dir).map((i) => outline[i]);
/** "That would make the edge cross itself." -> "would make the edge cross itself." */
const lower = (why: string) => why.replace(/^That /, "");
const fmt = (v: number) => (Math.round(v * 10) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 });

function download(name: string, svg: string, type = "image/svg+xml") {
  const url = URL.createObjectURL(new Blob([svg], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PatternEditor() {
  const pieces = useStore((s) => s.pieces);
  const seams = useStore((s) => s.seams);
  const spec = useStore((s) => s.spec);
  const measurements = useStore((s) => s.measurements);
  const grading = useStore((s) => s.grading);
  const size = measurements.size;
  const selectedId = useStore((s) => s.selectedPieceId);
  const litIds = useStore((s) => s.selectedPieceIds);   // a drawing part lights all its pieces
  const fabricW = useStore((s) => s.layout?.fabricWidthCm ?? 150);
  const { selectPiece, set_size, remove_piece, updateGraphic, removeGraphic, makePattern, setDarts } = useStore.getState();
  const [darts, setDartsShown] = useState(() => !!currentExtras().darts);
  const dartable = ["dress", "blouse", "skirt", "trousers", "shorts"].includes(spec.garment ?? "shirt");
  const ed = usePatternEdits();

  const [mode, setMode] = useState<Mode>("pieces");
  const [gather, setGather] = useState(false);
  const [hoverSeam, setHoverSeam] = useState<string | null>(null);
  const [selSeam, setSelSeam] = useState<string | null>(null);
  const sewSel = useSewing((s) => s.selectedId);
  useEffect(() => { setSelSeam((cur) => (cur === sewSel ? cur : sewSel)); }, [sewSel]);
  useEffect(() => () => { if (useSewing.getState().hoveredId) useSewing.setState({ hoveredId: null }); }, []);
  const pickSeam = (id: string | null) => {
    setSelSeam(id);
    if (useSewing.getState().selectedId !== id) useSewing.setState({ selectedId: id });
  };
  const hoverSeamBoth = (id: string | null) => {
    setHoverSeam(id);
    if (useSewing.getState().hoveredId !== id) useSewing.setState({ hoveredId: id });
  };
  const [join, setJoin] = useState<PointPick[] | null>(null);
  const [graphicSel, setGraphicSel] = useState<{ pieceId: string; id: string } | null>(null);
  const [gDrag, setGDrag] = useState<{ pieceId: string; id: string; x: number; y: number; ox: number; oy: number } | null>(null);
  const [pDrag, setPDrag] = useState<{ pieceId: string; i: number; sx: number; sy: number; dx: number; dy: number; single: boolean } | null>(null);
  const [mDrag, setMDrag] = useState<{ key: string; sx: number; sy: number; dx0: number; dy0: number; dx: number; dy: number } | null>(null);
  const [sDrag, setSDrag] = useState<SmartDrag | null>(null);
  const [activeKey, setActiveKey] = useState<{ pieceId: string; k: number } | null>(null);
  const [selEdge, setSelEdge] = useState<{ pieceId: string; k: number } | null>(null);   // an edge clicked: its seam allowance
  const [hoverSpan, setHoverSpan] = useState<number | null>(null);
  const [allPoints, setAllPoints] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [userView, setUserView] = useState<Box | null>(null);
  // Ruler: two clicks on the board (snapping to outline points) give the distance, and the length along the outline
  // when both points are on the same piece.
  const [ruler, setRuler] = useState<{ a: RulerPt | null; b: RulerPt | null; cur: Pt | null } | null>(null);
  // Dart tool: click an edge to cut a dart there; the last dart cut can then be resized (or taken out).
  const [dartMode, setDartMode] = useState(false);
  const [nest, setNest] = useState(false);   // nest view: the selected piece at every size, one over the other
  const [lastDart, setLastDart] = useState<{ at: { pieceId: string; seg: number; t: number }[]; w: number; len: number; name: string; past: number } | null>(null);
  const [, setResize] = useState(0);
  const svgRef = useRef<SVGSVGElement>(null);
  const panRef = useRef<{ x: number; y: number; view: Box } | null>(null);
  const boardRef = useRef<{ key: string; placements: Placement[]; height: number } | null>(null);

  const byId = useMemo(() => new Map(pieces.map((p) => [p.id, p])), [pieces]);
  const issues = useMemo(() => seamIssues(seams), [seams]);
  const issueOf = useMemo(() => new Map(issues.map((x) => [x.seamId, x])), [issues]);
  const marks = useMemo(() => pieceMarks(pieces, seams, spec.collar, spec.features?.closure, spec.cuff), [pieces, seams, spec.collar, spec.features?.closure, spec.cuff]);

  // Pieces board: packed once per set of pieces and size, so hand edits don't make pieces jump around (unless a piece outgrew its spot and overlaps).
  const overlapsBoard = (pls: Placement[]) => {
    const bs = pls.map((pl) => {
      const p = byId.get(pl.pieceId);
      if (!p) return null;
      const sa = maxSa(p);
      return [p.bbox[0] - sa + pl.dx, p.bbox[1] - sa + pl.dy, p.bbox[2] + sa + pl.dx, p.bbox[3] + sa + pl.dy] as const;
    }).filter((x): x is readonly [number, number, number, number] => Boolean(x));
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i], b = bs[j];
      if (a[0] < b[2] - 0.1 && b[0] < a[2] - 0.1 && a[1] < b[3] - 0.1 && b[1] < a[3] - 0.1) return true;
    }
    return false;
  };
  const boardKey = pieces.map((p) => p.id).join() + JSON.stringify(measurements) + spec.collar + spec.pocket + spec.sleeve + spec.cuff + spec.fit + spec.garment + JSON.stringify(spec.features);
  if (!boardRef.current || boardRef.current.key !== boardKey || (!pDrag && !sDrag && overlapsBoard(boardRef.current.placements))) {
    const b = shelfPack(pieces.map((p) => ({ key: p.id, pieceId: p.id, copy: 0, poly: p.outline, sa: maxSa(p) })), BOARD_W, 5);
    boardRef.current = { key: boardKey, ...b };
  }
  const board = boardRef.current;
  const boardW = Math.max(BOARD_W, ...board.placements.map((pl) => {
    const p = byId.get(pl.pieceId);
    return p ? p.bbox[2] + maxSa(p) + pl.dx : 0;
  }));
  const offset = useMemo(() => new Map(board.placements.map((pl) => [pl.pieceId, pl])), [board]);
  const marker = useMemo(() => computeLayout(pieces, fabricW, ed.moves, { allowFlip: !hasNap(spec.fabric, spec.prints) }), [pieces, fabricW, ed.moves, spec.fabric, spec.prints]);
  const problems = useMemo(() => layoutProblems(marker, pieces), [marker, pieces]);
  const placed = mode === "pieces" ? board.placements : marker.placements;

  // Corners, seam ends and edges of the selected piece: the only handles a designer needs.
  const smartShape = useMemo<Shape | null>(() => {
    const p = selectedId ? byId.get(selectedId) : null;
    return p ? analyse(p.outline, seamEnds(p.id, seams)) : null;
  }, [selectedId, byId, seams]);

  // The smart move being dragged: snapped, mirrored, with the seams that follow, and whether it can be cut.
  // Past the point where the shape would break, the piece stops at its last good shape (`blocked` says why).
  const lastGood = useRef<{ d: [number, number]; out: number; move: DeltaSet; changes: SeamChange[] } | null>(null);
  const preview = useMemo(() => {
    if (!sDrag || !smartShape || sDrag.pieceId !== selectedId) return null;
    const step = sDrag.alt ? FINE_CM : SNAP_CM;
    let d: [number, number];
    if (sDrag.kind === "corner") d = snap([sDrag.dx, sDrag.dy], step, sDrag.shift);
    else if (sDrag.shift) d = snap([sDrag.dx, sDrag.dy], step);
    else {   // square to the edge
      const n = smartShape.spans[sDrag.k].normal;
      const t = Math.round((sDrag.dx * n[0] + sDrag.dy * n[1]) / step) * step;
      d = [n[0] * t + 0, n[1] * t + 0];
    }
    const n = sDrag.kind === "corner" ? null : smartShape.spans[sDrag.k].normal;
    const out = n ? d[0] * n[0] + d[1] * n[1] : 0;
    if (d[0] === 0 && d[1] === 0) {
      lastGood.current = { d, out, move: new Map(), changes: [] };
      return { ...lastGood.current, blocked: null as string | null };
    }
    const own = sDrag.kind === "corner" ? moveCorner(smartShape, sDrag.k, d) : sDrag.kind === "bend" ? bendSpan(smartShape, sDrag.k, d) : moveSpan(smartShape, sDrag.k, d);
    const move = fullMove(pieces, seams, sDrag.pieceId, own, ed.symmetric, ed.followSeams);
    const problem = moveProblem(pieces, move);
    if (problem) return { ...(lastGood.current ?? { d: [0, 0] as [number, number], out: 0, move: new Map() as DeltaSet, changes: [] }), blocked: problem.why };
    const dragged = byId.get(sDrag.pieceId);
    const pair = dragged && ed.symmetric ? pairOf(dragged, pieces) : null;
    lastGood.current = { d, out, move, changes: seamChanges(pieces, seams, move, new Set([sDrag.pieceId, ...(pair ? [pair.id] : [])])) };
    return { ...lastGood.current, blocked: null as string | null };
  }, [sDrag, smartShape, selectedId, byId, pieces, seams, ed.symmetric, ed.followSeams]);

  // The outline as drawn: while a point is dragged, the live preview of the reshaped piece.
  const shape = (p: Piece): Pt[] => {
    const pv = preview?.move.get(p.id);
    if (pv) return applyDeltas(p.outline, pv);
    if (!pDrag || pDrag.pieceId !== p.id) return p.outline;
    const d = falloff(p.outline, pDrag.i, pDrag.dx, pDrag.dy, pDrag.single ? 0 : 2.5);
    return p.outline.map(([x, y], k) => { const v = d.get(k); return v ? [x + v[0], y + v[1]] : [x, y]; });
  };

  // Fabric fill from the same texture code C uses, without graphics (those are drawn live so they can be dragged).
  const textures = useMemo(() => {
    const out = new Map<string, string>();
    for (const p of pieces) out.set(p.id, drawPieceTexture({ ...p, graphics: [] }, spec, 4).toDataURL());
    return out;
  }, [pieces, spec.colors, spec.prints]);   // not spec: geometry options reach us through pieces

  // F13 prints are tiled as vector on top of the fill, so they stay sharp at any zoom: one tile per print.
  const f13Tiles = useMemo(() => {
    const out = new Map<string, { url: string; w: number; h: number; key: string; zone?: Print["zone"] }>();
    const keys = new Map<string, string>();
    for (const p of pieces) {
      const pr = pieceLook(p, spec).print;
      if (pr?.type !== "f13" || !pr.svg) continue;
      if (!keys.has(pr.svg)) keys.set(pr.svg, `pe-f13-${keys.size}`);
      out.set(p.id, { url: svgDataUrl(pr.svg), w: pr.widthCm, h: pr.widthCm / svgAspect(pr.svg), key: keys.get(pr.svg)!, zone: pr.zone });
    }
    return out;
  }, [pieces, spec.colors, spec.prints]);

  const content: Box = mode === "pieces"
    ? { x: -4, y: -4, w: boardW + 8, h: board.height + 8 }
    : { x: -6, y: -14, w: fabricW + 12, h: marker.lengthCm + 20 };
  const view = userView ?? content;
  useEffect(() => { setUserView(null); hoverSeamBoth(null); }, [mode]);   // seam lines unmount without a pointerleave

  // Handle sizes are set in screen pixels, so they stay grabbable at any zoom.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const ro = new ResizeObserver(() => setResize((n) => n + 1));
    ro.observe(svg);
    return () => ro.disconnect();
  }, []);
  const svgPx = svgRef.current?.clientWidth || 600, svgPy = svgRef.current?.clientHeight || 600;
  const cmPerPx = Math.max(view.w / svgPx, view.h / svgPy);

  // Wheel zoom around the pointer. A native listener, because React's wheel handler can't preventDefault.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const k = Math.exp(e.deltaY * 0.0015);
      setUserView((v) => {
        const b = v ?? content;
        const w = Math.min(Math.max(b.w * k, 10), content.w * 4), h = (w / b.w) * b.h;
        return { x: p.x - ((p.x - b.x) * w) / b.w, y: p.y - ((p.y - b.y) * h) / b.h, w, h };
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [content.w, content.h, content.x, content.y]);

  // Escape cancels whatever is in progress. Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) undo and redo hand edits.
  // Arrow keys nudge the chosen corner by 0.5 cm (Alt: 1 mm).
  const nudgeRef = useRef<(dx: number, dy: number) => boolean>(() => false);
  const deleteRef = useRef<() => boolean>(() => false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (e.key === "Escape") {
        setJoin(null); pickSeam(null); setSelEdge(null); setPDrag(null); setGDrag(null); setMDrag(null); setGraphicSel(null); setSDrag(null); setActiveKey(null); setRuler(null); setDartMode(false);
        return;
      }
      if (typing || e.defaultPrevented) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) edits().redo(); else undoLatest(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); edits().redo(); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && !mod) { if (deleteRef.current()) e.preventDefault(); return; }
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const a = arrows[e.key];
      if (a && !mod) { const st = e.altKey ? FINE_CM : SNAP_CM; if (nudgeRef.current(a[0] * st, a[1] * st)) e.preventDefault(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A refused move explains itself for a moment, then the message goes.
  useEffect(() => { if (!refused) return; const t = setTimeout(() => setRefused(null), 3500); return () => clearTimeout(t); }, [refused]);
  // A chosen corner belongs to the selected piece.
  useEffect(() => { if (activeKey && activeKey.pieceId !== selectedId) setActiveKey(null); }, [selectedId, activeKey]);
  useEffect(() => { if (selEdge && selEdge.pieceId !== selectedId) setSelEdge(null); }, [selectedId, selEdge]);

  // Forget a selected seam that no longer exists (unpicked, or gone with a removed piece).
  useEffect(() => { if (selSeam && !seams.some((s) => s.id === selSeam)) pickSeam(null); }, [seams, selSeam]);

  const toSvg = (e: { clientX: number; clientY: number }) => {
    const ctm = svgRef.current?.getScreenCTM();
    return ctm ? new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse()) : new DOMPoint();
  };
  const clearSelection = () => { selectPiece(null); setGraphicSel(null); pickSeam(null); };

  // Background drag pans; a click without movement clears the selection.
  const onBgDown = (e: RPointerEvent<SVGRectElement>) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    panRef.current = { x: e.clientX, y: e.clientY, view };
  };
  const onBgMove = (e: RPointerEvent<SVGRectElement>) => {
    const pan = panRef.current;
    const ctm = svgRef.current?.getScreenCTM();
    if (!pan || !ctm) return;
    const dx = (e.clientX - pan.x) / ctm.a, dy = (e.clientY - pan.y) / ctm.d;
    if (Math.abs(dx) + Math.abs(dy) > 0.5) setUserView({ ...pan.view, x: pan.view.x - dx, y: pan.view.y - dy });
  };
  const onBgUp = (e: RPointerEvent<SVGRectElement>) => {
    const pan = panRef.current;
    panRef.current = null;
    if (pan && Math.hypot(e.clientX - pan.x, e.clientY - pan.y) < 4 && !join) clearSelection();
  };

  // Graphic drag: local while moving, written to the store once on release (so 3D re-textures once, not per frame).
  const onGraphicDown = (e: RPointerEvent<SVGImageElement>, pieceId: string, g: Graphic) => {
    if (mode !== "pieces" || join) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = toSvg(e);
    setGDrag({ pieceId, id: g.id, x: g.x, y: g.y, ox: p.x - g.x, oy: p.y - g.y });
    setGraphicSel({ pieceId, id: g.id });
    pickSeam(null);
    selectPiece(pieceId);
  };
  const onGraphicMove = (e: RPointerEvent<SVGImageElement>) => {
    if (!gDrag) return;
    const p = toSvg(e);
    const pc = byId.get(gDrag.pieceId);
    if (!pc) return;
    const [x0, y0, x1, y1] = pc.bbox;
    setGDrag({ ...gDrag, x: Math.min(Math.max(p.x - gDrag.ox, x0), x1), y: Math.min(Math.max(p.y - gDrag.oy, y0), y1) });
  };
  const onGraphicUp = () => {
    if (gDrag) updateGraphic(gDrag.pieceId, gDrag.id, { x: Math.round(gDrag.x * 10) / 10, y: Math.round(gDrag.y * 10) / 10 });
    setGDrag(null);
  };

  // Point handles: drag to reshape (neighbours follow; Shift moves one point), or pick points while joining edges.
  const onHandleDown = (e: RPointerEvent<SVGCircleElement>, pieceId: string, i: number) => {
    e.stopPropagation();
    if (join) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = toSvg(e);
    setPDrag({ pieceId, i, sx: p.x, sy: p.y, dx: 0, dy: 0, single: e.shiftKey });
  };
  const onHandleMove = (e: RPointerEvent<SVGCircleElement>) => {
    if (!pDrag) return;
    const p = toSvg(e);
    setPDrag({ ...pDrag, dx: p.x - pDrag.sx, dy: p.y - pDrag.sy, single: e.shiftKey });
  };
  const onHandleUp = () => {
    if (pDrag && Math.hypot(pDrag.dx, pDrag.dy) >= 0.05) {
      const p = byId.get(pDrag.pieceId);
      const why = p ? shapeProblem(shape(p), p.outline) : null;
      if (why) setRefused(why + " The piece was left as it was.");
      else edits().dragPoint(pieces, pDrag.pieceId, pDrag.i, Math.round(pDrag.dx * 100) / 100, Math.round(pDrag.dy * 100) / 100, pDrag.single, seams);
    }
    setPDrag(null);
  };
  const onHandleClick = (e: RMouseEvent, pieceId: string, i: number) => {
    e.stopPropagation();
    if (!join) return;
    const picks = [...join];
    if (picks.length === 1 && picks[0].pieceId !== pieceId) { setJoin([{ pieceId, i }]); return; }   // start again on this piece
    if (picks.length === 3 && picks[2].pieceId !== pieceId) { setJoin([picks[0], picks[1], { pieceId, i }]); return; }
    if ((picks.length === 1 || picks.length === 3) && picks[picks.length - 1].i === i) return;    // an edge needs two points
    picks.push({ pieceId, i });
    if (picks.length < 4) { setJoin(picks); return; }
    const a = byId.get(picks[0].pieceId)!, b = byId.get(picks[2].pieceId)!;
    const id = edits().addJoin(a, picks[0].i, picks[1].i, b, picks[2].i, picks[3].i);
    setJoin(null);
    pickSeam(id);
  };

  // Smart handles: corners, edge middles (bend) and whole edges. Written once on release, if the shape is valid.
  const onSmartDown = (e: RPointerEvent<SVGElement>, pieceId: string, kind: SmartDrag["kind"], k: number) => {
    e.stopPropagation();
    if (join) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    lastGood.current = null;
    // Bending an edge with few points (a straight hem, a sparse curve): add points along it first, so the bend is a
    // smooth curve, not a fold at the one point in the middle. Undone together with the bend.
    let densified = false;
    if (kind === "bend" && smartShape) {
      const at = densifyTargets(pieceId, smartShape.spans[k]);
      if (at.length) { edits().insertPoints({ pieces, seams }, at); densified = true; }
    }
    // sx / sy in screen pixels: the board can shift under the pointer while dragging (the info bar below the board
    // changes height, points get added), so the drag is measured on screen and scaled to cm as it goes.
    setSDrag({ pieceId, kind, k, sx: e.clientX, sy: e.clientY, dx: 0, dy: 0, shift: e.shiftKey, alt: e.altKey, densified });
    if (kind === "corner") setActiveKey({ pieceId, k });
    setRefused(null);
  };
  const onSmartMove = (e: RPointerEvent<SVGElement>) => {
    if (!sDrag) return;
    const ctm = svgRef.current?.getScreenCTM();
    if (!ctm) return;
    setSDrag({ ...sDrag, dx: (e.clientX - sDrag.sx) / ctm.a, dy: (e.clientY - sDrag.sy) / ctm.d, shift: e.shiftKey, alt: e.altKey });
  };
  const onSmartUp = () => {
    const drag = sDrag;
    setSDrag(null);
    if (!drag || !preview) { if (drag?.densified) edits().undo(); return; }
    if (drag.densified && !preview.move.size) edits().undo();   // a click on a bend dot: take the added points back
    if (preview.move.size) {
      edits().applyMove(pieces, preview.move);
      if (drag.densified) edits().squashLast();
      if (preview.blocked) setRefused(`Stopped there: going further ${lower(preview.blocked)}`);
      return;
    }
    if (preview.blocked) { setRefused(preview.blocked + " The piece was left as it was."); return; }
    // A click on an edge without moving it: pick the seam sewn along that edge.
    if (drag.kind === "edge" && smartShape) {
      const sp = smartShape.spans[drag.k];
      const at = sp.idx[Math.floor(sp.idx.length / 2)];
      const n = byId.get(drag.pieceId)!.outline.length;
      const hit = seams.find((s) => [s.a, s.b].some((x) => isSide(x) && x.piece === drag.pieceId && walk(n, x.start, x.end, x.dir).includes(at)));
      pickSeam(hit ? hit.id : null); setActiveKey(null);
      setSelEdge({ pieceId: drag.pieceId, k: drag.k });
    }
  };
  deleteRef.current = () => {
    if (!activeKey || !smartShape || activeKey.pieceId !== selectedId || mode !== "pieces") return false;
    deletePoint(activeKey.pieceId, smartShape.keys[activeKey.k]);
    return true;
  };
  nudgeRef.current = (dx, dy) => {
    if (!activeKey || !smartShape || activeKey.pieceId !== selectedId || mode !== "pieces") return false;
    const move = fullMove(pieces, seams, activeKey.pieceId, moveCorner(smartShape, activeKey.k, [dx, dy]), ed.symmetric, ed.followSeams);
    const bad = moveProblem(pieces, move);
    if (bad) setRefused(bad.why + " The piece was left as it was.");
    else edits().applyMove(pieces, move);
    return true;
  };

  // Fabric view: drag a piece to place it by hand; it is written once on release.
  const onPieceDown = (e: RPointerEvent<SVGGElement>, pl: Placement) => {
    if (mode !== "fabric") return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = toSvg(e);
    setMDrag({ key: pl.key, sx: p.x, sy: p.y, dx0: pl.dx, dy0: pl.dy, dx: 0, dy: 0 });
  };
  const onPieceMove = (e: RPointerEvent<SVGGElement>) => {
    if (!mDrag) return;
    const p = toSvg(e);
    setMDrag({ ...mDrag, dx: p.x - mDrag.sx, dy: p.y - mDrag.sy });
  };
  const onPieceUp = () => {
    if (mDrag && Math.hypot(mDrag.dx, mDrag.dy) >= 0.3) edits().movePlacement(mDrag.key, mDrag.dx0 + mDrag.dx, mDrag.dy0 + mDrag.dy);
    setMDrag(null);
  };

  const onMakePattern = () => {
    makePattern();
    setJoin(null);
    setMode("fabric");
    setGather(true);   // pieces start together in the middle of the fabric, then fly to their places
    requestAnimationFrame(() => requestAnimationFrame(() => setGather(false)));
  };

  const selected = selectedId ? byId.get(selectedId) ?? null : null;
  const pieceSeams = selected ? seams.filter((s) => [s.a, s.b].some((x) => x && x.piece === selected.id) || ("placeOn" in s.a && s.a.placeOn === selected.id)) : [];
  const lit = new Set([...(hoverSeam ? [hoverSeam] : pieceSeams.map((s) => s.id)), ...(selSeam ? [selSeam] : [])]);
  const hovered = hoverSeam ? seams.find((s) => s.id === hoverSeam) ?? null : null;
  const chosen = selSeam ? seams.find((s) => s.id === selSeam) ?? null : null;
  const selGraphic = graphicSel ? byId.get(graphicSel.pieceId)?.graphics.find((g) => g.id === graphicSel.id) ?? null : null;
  const pieceEdited = !!selected && (!!ed.points[selected.id] || !!(ed.symmetric && pairOf(selected, pieces) && ed.points[pairOf(selected, pieces)!.id]));
  const handleR = 4 * cmPerPx;
  const nameOf = (id: string) => byId.get(id)?.name ?? id;

  // Nest view: the selected piece drafted at every size (with the same hand edits), aligned on its centre line and top
  const nestShapes = useMemo(() => {
    if (!nest || !selectedId || mode !== "pieces") return [];
    return SIZES.flatMap((sz) => {
      const m = grading[sz];
      if (!m) return [];
      const p = sz === size ? byId.get(selectedId) : generateEdited(spec, m).pieces.find((x) => x.id === selectedId);
      return p ? [{ size: sz, outline: p.outline as Pt[], bbox: p.bbox }] : [];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nest, selectedId, mode, grading, spec, size, byId, ed.shape, ed.points, ed.sa]);

  // ---- adding, deleting and smoothing points (mirrored onto the other side when "Mirror" is on) ----
  const mirrorPiece = (id: string) => { const p = byId.get(id); const q = p && ed.symmetric ? pairOf(p, pieces) : null; return p && q ? { p, q } : null; };
  /** Points to add along a span so it can bend smoothly, on its piece and on the mirrored span. */
  const densifyTargets = (pieceId: string, sp: Span) => {
    const p = byId.get(pieceId)!;
    const out = densify(p.outline, sp).map((x) => ({ pieceId, ...x }));
    const m = mirrorPiece(pieceId);
    if (m) {
      const a = mirrorIndex(m.p, m.q, sp.a), b = mirrorIndex(m.p, m.q, sp.b);
      if (a !== null && b !== null && !(m.q === m.p && a === sp.b && b === sp.a)) {
        const idx = walk(m.q.outline.length, b, a, 1);   // a mirror image runs the other way round
        if (idx.length <= sp.idx.length + 1) out.push(...densify(m.q.outline, { idx } as Span).map((x) => ({ pieceId: m.q.id, ...x })));
      }
    }
    return out;
  };
  const addPointAt = (e: RMouseEvent, pieceId: string) => {
    e.stopPropagation();
    const p = byId.get(pieceId), o = offset.get(pieceId);
    if (!p || !o) return;
    const q = toSvg(e), x = q.x - o.dx, y = q.y - o.dy, ol = p.outline, n = ol.length;
    let best = { seg: 0, t: 0.5, d: Infinity };
    for (let i = 0; i < n; i++) {
      const a = ol[i], b = ol[(i + 1) % n], vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / L2));
      const d = Math.hypot(a[0] + vx * t - x, a[1] + vy * t - y);
      if (d < best.d) best = { seg: i, t, d };
    }
    if (best.t < 0.02 || best.t > 0.98) { setRefused("There is a point there already."); return; }
    const at = [{ pieceId, seg: best.seg, t: best.t }];
    const m = mirrorPiece(pieceId);
    if (m) {
      const a = mirrorIndex(m.p, m.q, best.seg), b = mirrorIndex(m.p, m.q, (best.seg + 1) % n), nq = m.q.outline.length;
      const seg = a !== null && b === (a + 1) % nq ? { seg: a, t: best.t } : a !== null && b !== null && a === (b + 1) % nq ? { seg: b, t: 1 - best.t } : null;
      if (seg && !(m.q === m.p && seg.seg === best.seg)) at.push({ pieceId: m.q.id, ...seg });
    }
    edits().insertPoints({ pieces, seams }, at);
  };
  const deletePoint = (pieceId: string, i: number) => {
    const p = byId.get(pieceId);
    if (!p) return;
    if (seamEnds(pieceId, seams).has(i)) { setRefused("That point is where a seam starts or ends, so it stays. Unpick the seam first."); return; }
    if (p.outline.length <= 4) { setRefused("A piece needs at least four points."); return; }
    const at = [{ pieceId, i }];
    const m = mirrorPiece(pieceId);
    if (m) { const j = mirrorIndex(m.p, m.q, i); if (j !== null && !(m.q === m.p && j === i) && !seamEnds(m.q.id, seams).has(j)) at.push({ pieceId: m.q.id, i: j }); }
    edits().deletePoints({ pieces, seams }, at);
    setActiveKey(null);
  };
  /** Dart tool: the edge point nearest the click (within 10 px), on any piece as placed on the board. */
  const onDartDown = (e: RPointerEvent<SVGRectElement>) => {
    const q = toSvg(e);
    let best: { pieceId: string; seg: number; t: number; d: number } | null = null;
    for (const p of pieces) {
      const o = offset.get(p.id);
      if (!o) continue;
      const ol = p.outline, n = ol.length, x = q.x - o.dx, y = q.y - o.dy;
      for (let i = 0; i < n; i++) {
        const a = ol[i], b = ol[(i + 1) % n], vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1e-9;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / L2));
        const d = Math.hypot(a[0] + vx * t - x, a[1] + vy * t - y);
        if (d < (best?.d ?? 10 * cmPerPx)) best = { pieceId: p.id, seg: i, t, d };
      }
    }
    if (!best) { setRefused("Click on the edge of a piece."); return; }
    const at = [{ pieceId: best.pieceId, seg: best.seg, t: best.t }];
    const m = mirrorPiece(best.pieceId);
    if (m) {
      const n = m.p.outline.length, a = mirrorIndex(m.p, m.q, best.seg), b = mirrorIndex(m.p, m.q, (best.seg + 1) % n), nq = m.q.outline.length;
      const seg = a !== null && b === (a + 1) % nq ? { seg: a, t: best.t } : a !== null && b !== null && a === (b + 1) % nq ? { seg: b, t: 1 - best.t } : null;
      // on a centre piece the mirror image must be well away from the dart itself
      if (seg && !(m.q === m.p && Math.abs(seg.seg - best.seg) <= 2)) at.push({ pieceId: m.q.id, ...seg });
    }
    cutDarts(at, DART_W, DART_LEN);
  };
  const cutDarts = (at: { pieceId: string; seg: number; t: number }[], w: number, len: number) => {
    const st = useStore.getState();
    const n = edits().addDarts({ pieces: st.pieces, seams: st.seams }, at.map((a) => ({ ...a, w, len })));
    if (!n) { setRefused("No dart there: it would cut through a seam's end, a closure or the corner. Try further along the edge."); return false; }
    setLastDart({ at, w, len, name: nameOf(at[0].pieceId), past: edits().past.length });
    setDartMode(false);
    selectPiece(at[0].pieceId);
    return true;
  };
  const redoDart = (patch: { w?: number; len?: number }) => {
    if (!lastDart) return;
    edits().undo();   // the dart (and its mirror) were the last edit: take them out and cut them again, resized
    const w = patch.w ?? lastDart.w, len = patch.len ?? lastDart.len;
    if (!cutDarts(lastDart.at, w, len)) { edits().redo(); }
  };
  const smoothEdge = () => {
    if (!selected || !smartShape || !selEdge) return;
    const d = smoothSpan(selected.outline, smartShape, selEdge.k);
    if (!d.size) { setRefused("That edge is already smooth."); return; }
    const move = fullMove(pieces, seams, selected.id, d, ed.symmetric, ed.followSeams);
    const bad = moveProblem(pieces, move);
    if (bad) setRefused(bad.why + " The piece was left as it was."); else edits().applyMove(pieces, move);
  };

  // Seam allowance of the clicked edge: the span's segments, on the piece, its mirror, and the other side of the seam
  // the edge belongs to (both edges of a seam are cut with the same allowance).
  const edgeSel = selEdge && selected && selEdge.pieceId === selected.id && smartShape ? smartShape.spans[selEdge.k] ?? null : null;
  const edgeSegs = edgeSel ? edgeSel.idx.slice(0, -1) : [];
  const edgeSaNow = edgeSel && selected ? edgeSa(selected)[edgeSegs[0] ?? 0] : null;
  const saTargets = () => {
    if (!selected || !edgeSel) return [];
    const out = new Map<string, Set<number>>();
    const add = (p: Piece, segs: number[]) => { const s0 = out.get(p.id) ?? new Set<number>(); segs.forEach((k) => s0.add(k)); out.set(p.id, s0); };
    const mirrorSegs = (from: Piece, to: Piece, segs: number[]) => segs.flatMap((k) => {
      const a = mirrorIndex(from, to, k), b = mirrorIndex(from, to, (k + 1) % from.outline.length);
      if (a === null || b === null) return [];
      const n = to.outline.length;
      return b === (a + 1) % n ? [a] : a === (b + 1) % n ? [b] : [];
    });
    const withMirror = (p: Piece, segs: number[]) => {
      add(p, segs);
      const q = ed.symmetric ? pairOf(p, pieces) : null;
      if (q && q !== p) add(q, mirrorSegs(p, q, segs));
    };
    withMirror(selected, edgeSegs);
    const n = selected.outline.length;
    for (const s of seams) {
      const sides = [s.a, s.b].filter(isSide);
      const mine = sides.find((x) => x.piece === selected.id && seamSegments(n, x).some((k) => edgeSegs.includes(k)));
      if (!mine || s.type !== "seam") continue;
      for (const o of sides) if (o !== mine) { const q = byId.get(o.piece); if (q) withMirror(q, seamSegments(q.outline.length, o)); }
    }
    return [...out].map(([pieceId, segs]) => ({ pieceId, n: byId.get(pieceId)!.outline.length, segs: [...segs] }));
  };
  const saControl = edgeSel && edgeSaNow !== null ? (
    <span className="pe-sa">
      Seam allowance
      {[0.7, 1, 1.5, 2, 3, 4].map((v) => (
        <button key={v} className="pe-ghost" aria-pressed={Math.abs(edgeSaNow - v) < 0.05} onClick={() => ed.setSa(v, saTargets())}>{fmt(v)}</button>
      ))}
      <input type="number" step="0.1" min="0" max="10" aria-label="Seam allowance in cm" key={`${selEdge!.pieceId}-${selEdge!.k}-${edgeSaNow}`} defaultValue={edgeSaNow}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        onBlur={(e) => { const v = Number(e.target.value); if (e.target.value && v >= 0 && Math.abs(v - edgeSaNow) >= 0.05) ed.setSa(v, saTargets()); }} /> cm
      {!edgeSel.straight && <button className="pe-ghost" onClick={smoothEdge} title="Even out the curve (ends stay)">Smooth edge</button>}
    </span>
  ) : null;

  // Ruler: snap to the nearest outline point (any piece, as placed on the board) within 8 px, else the raw point.
  const rulerSnap = (e: { clientX: number; clientY: number }): RulerPt => {
    const q = toSvg(e);
    let best: RulerPt = { p: [q.x, q.y] }, bd = 8 * cmPerPx;
    for (const p of pieces) {
      const o = offset.get(p.id);
      if (!o) continue;
      shape(p).forEach(([x, y], i) => {
        const d = Math.hypot(x + o.dx - q.x, y + o.dy - q.y);
        if (d < bd) { bd = d; best = { p: [x + o.dx, y + o.dy], pieceId: p.id, i }; }
      });
    }
    return best;
  };
  const onRulerDown = (e: RPointerEvent<SVGRectElement>) => {
    const pt = rulerSnap(e);
    setRuler((r) => (!r || !r.a || r.b ? { a: pt, b: null, cur: pt.p } : { ...r, b: pt }));
  };
  const onRulerMove = (e: RPointerEvent<SVGRectElement>) => { const pt = rulerSnap(e); setRuler((r) => (r && r.a && !r.b ? { ...r, cur: pt.p } : r)); };
  const rulerEnd = ruler?.b?.p ?? ruler?.cur ?? null;
  const rulerDist = ruler?.a && rulerEnd ? Math.hypot(rulerEnd[0] - ruler.a.p[0], rulerEnd[1] - ruler.a.p[1]) : null;
  const rulerAlong = ruler?.a?.pieceId && ruler.b?.pieceId === ruler.a.pieceId && byId.get(ruler.a.pieceId)
    ? alongOutline(shape(byId.get(ruler.a.pieceId)!), ruler.a.i!, ruler.b.i!) : null;
  const labelSeam = mode === "pieces" && !ruler ? hovered ?? chosen : null;   // its two lengths are written on the board
  const centre = { x: content.x + content.w / 2, y: content.y + content.h / 2 };

  // Partly picked edges while joining, drawn in thread colour.
  const joinEdges = join ? [join.slice(0, 2), join.slice(2, 4)].filter((e) => e.length === 2).map((e) => {
    const p = byId.get(e[0].pieceId)!;
    return { p, side: sideBetween(p, e[0].i, e[1].i) };
  }) : [];

  const limits = patternLimits(spec);
  if (!hasPattern(spec)) {
    return (
      <div className="pe pe-soon" role="status">
        <p className="pe-soon-title">Sewing pattern coming soon for the {spec.garment}</p>
        <p>The sketch, the spec and the factory pack already work for every garment. Exact sewing patterns are ready for shirts today.</p>
      </div>
    );
  }

  return (
    <div className={"pe" + (gather ? " is-gathering" : "")} data-mode={mode}>
      <div className="pe-bar">
        <button className="pe-primary" onClick={onMakePattern}>Make pattern</button>
        <div className="pe-seg" role="group" aria-label="View">
          <button aria-pressed={mode === "pieces"} onClick={() => setMode("pieces")}>Pieces</button>
          <button aria-pressed={mode === "fabric"} onClick={() => { setMode("fabric"); setJoin(null); }}>On fabric</button>
        </div>
        <label className="pe-size">
          Size
          <select value={size} onChange={(e) => set_size(e.target.value as Size)}>
            {SIZES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <span className="pe-stat">
          {mode === "pieces"
            ? `${pieces.length} pieces, ${seams.filter((s) => s.type !== "topstitch").length} seams`
            : `${(marker.lengthCm / 100).toFixed(2)} m of ${fabricW} cm fabric, ${Math.round(marker.usage * 100)}% used`}
        </span>
        {issues.length > 0 && (
          <button className="pe-warn" onClick={() => { setMode("pieces"); pickSeam(issues[0].seamId); }}>
            {issues.length === 1 ? "1 seam doesn't match" : `${issues.length} seams don't match`}
          </button>
        )}
        {limits.length > 0 && (
          <span className="pe-limit" role="status" data-testid="pattern-limits" title={limits.join(" ")}>
            Not in the pattern yet: {limits.join(" ")}
          </span>
        )}
        {mode === "fabric" && problems.size > 0 && <span className="pe-bad">{problems.size} pieces overlap or hang off the fabric</span>}
        {mode === "fabric" && Object.keys(ed.moves).length > 0 && <button className="pe-ghost" onClick={() => ed.repack()}>Re-pack</button>}
        <span className="pe-seg" role="group" aria-label="History">
          <button disabled={!ed.past.length} onClick={() => ed.undo()} title="Undo (Ctrl+Z)">Undo</button>
          <button disabled={!ed.future.length} onClick={() => ed.redo()} title="Redo (Ctrl+Shift+Z)">Redo</button>
        </span>
        {hasEdits(ed) && <button className="pe-ghost" onClick={() => ed.resetAll()}>Clear hand edits</button>}
        {mode === "pieces" && dartable && (
          <label className="pe-check" title="Bust darts (dress, blouse) and back waist darts (skirt, trousers), drafted for you.">
            <input type="checkbox" checked={darts} onChange={(e) => { setDarts(e.target.checked); setDartsShown(e.target.checked); }} /> Darts
          </label>
        )}
        {mode === "pieces" && <button className="pe-ghost" aria-pressed={dartMode} title="Click an edge to cut a dart there (Esc to stop)"
          onClick={() => { setDartMode(!dartMode); setRuler(null); setJoin(null); setLastDart(null); }}>Dart</button>}
        {mode === "pieces" && <button className="pe-ghost" aria-pressed={!!ruler} title="Measure: click two points (Esc to stop)"
          onClick={() => { setRuler(ruler ? null : { a: null, b: null, cur: null }); setJoin(null); }}>Ruler</button>}
        {mode === "pieces" && selectedId && <button className="pe-ghost" aria-pressed={nest} title="The selected piece at every size, nested"
          onClick={() => setNest(!nest)}>Nest</button>}
        <button className="pe-ghost" title="Every piece as DXF (AAMA, mm) for Gerber, Lectra, Optitex or CLO"
          onClick={() => download(`pattern_${nest ? "XS-XL" : size}.dxf`, exportDxf(nest ? SIZES : [size]), "application/dxf")}>{nest ? "DXF, all sizes" : "DXF"}</button>
        {userView && <button className="pe-ghost" onClick={() => setUserView(null)}>Fit</button>}
      </div>
      {issues.length > 0 && hasEdits(ed) && (
        <div className="pe-alert" role="alert">
          <span>
            Hand edits changed {issues.length === 1 ? "a seam" : `${issues.length} seams`} so the two sides no longer
            match ({issues.map((x) => `${x.seamId.replace(/_/g, " ")} ${fmt(Math.abs(x.diffCm))} cm`).slice(0, 2).join(", ")}
            {issues.length > 2 ? "…" : ""}). The 3D can't sew {issues.length === 1 ? "it" : "them"} cleanly.
          </span>
          {ed.past.length > 0 && <button className="pe-ghost" onClick={() => ed.undo()}>Undo last edit</button>}
          <button className="pe-alert-btn" onClick={() => ed.resetAll()}>Undo hand edits</button>
        </div>
      )}

      <svg ref={svgRef} className={"pe-mat" + (join ? " is-joining" : "") + (ruler || dartMode ? " is-measuring" : "")} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet" role="img" aria-label={`Sewing pattern, size ${size}`}>
        <defs>
          <pattern id="pe-cm" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" className="pe-grid-minor" /></pattern>
          <pattern id="pe-10cm" width="10" height="10" patternUnits="userSpaceOnUse">
            <rect width="10" height="10" fill="url(#pe-cm)" /><path d="M10 0H0V10" className="pe-grid-major" />
          </pattern>
          {pieces.map((p) => <clipPath key={p.id} id={`pe-clip-${p.id}`}><path d={pathOf(shape(p))} /></clipPath>)}
        </defs>
        <rect x={-2000} y={-2000} width={4000} height={4000} fill="url(#pe-10cm)" className="pe-bg"
          onPointerDown={onBgDown} onPointerMove={onBgMove} onPointerUp={onBgUp} />

        {mode === "fabric" && (
          <g className="pe-bolt">
            <rect x={0} y={0} width={fabricW} height={marker.lengthCm} />
            <text x={0} y={-3}>{`Fabric, ${fabricW} cm wide`}</text>
            <text x={fabricW} y={-3} textAnchor="end">{`${marker.lengthCm} cm`}</text>
          </g>
        )}

        {placed.map((pl) => {
          const p = byId.get(pl.pieceId);
          if (!p) return null;
          const outline = shape(p);
          const [x0, y0, x1, y1] = p.bbox;
          const first = pl.copy === 0;
          const fs = Math.min(Math.max(1.2, 10 * cmPerPx), Math.max(1, (x1 - x0) / 5.5));
          const moving = mDrag && mDrag.key === pl.key;
          const dx = gather ? centre.x - (x0 + x1) / 2 : moving ? mDrag.dx0 + mDrag.dx : pl.dx;
          const dy = gather ? centre.y - (y0 + y1) / 2 : moving ? mDrag.dy0 + mDrag.dy : pl.dy;
          const flipped = mode === "fabric" && pl.rot === 180;
          const cls = ["pe-piece", (p.id === selectedId || litIds.includes(p.id)) && "is-selected", !first && "is-copy", moving && "is-moving",
            mode === "fabric" && problems.has(pl.key) && "is-problem"].filter(Boolean).join(" ");
          return (
            <g key={first ? p.id : pl.key} className={cls} style={{ transform: `translate(${dx}px, ${dy}px)` }} data-piece={p.id}
              tabIndex={first ? 0 : -1} aria-label={p.name}
              onClick={() => { if (!join) { selectPiece(p.id); setGraphicSel(null); pickSeam(null); } }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectPiece(p.id); } }}
              onPointerDown={(e) => onPieceDown(e, pl)} onPointerMove={onPieceMove} onPointerUp={onPieceUp}>
              <g transform={flipped ? `rotate(180 ${(x0 + x1) / 2} ${(y0 + y1) / 2})` : undefined}>
                <path d={pathOf(cutLine({ ...p, outline }))} className="pe-allow" strokeWidth={0.1} />
                <path d={pathOf(cutLine({ ...p, outline }))} className="pe-cut" />
                <image href={textures.get(p.id)} x={x0} y={y0} width={x1 - x0} height={y1 - y0} preserveAspectRatio="none" clipPath={`url(#pe-clip-${p.id})`} />
                {(() => {
                  const t = f13Tiles.get(p.id);
                  if (!t) return null;
                  const pid = `${t.key}-${first ? p.id : pl.key}`.replace(/[^\w-]/g, "_");
                  return (
                    <g className="pe-f13-print" data-motif="f13">
                      <pattern id={pid} patternUnits="userSpaceOnUse" x={0} y={0} width={t.w} height={t.h}>
                        <image href={t.url} width={t.w} height={t.h} preserveAspectRatio="none" />
                      </pattern>
                      {(() => {
                        // contract v2.5: a zoned print covers only its band / side, and may fade
                        const r = zoneRect(p, t.zone);
                        if (!r) return null;
                        const fade = t.zone?.fade;
                        return (
                          <>
                            {fade && (
                              <linearGradient id={`${pid}-fade`} gradientUnits="userSpaceOnUse" x1={0} y1={r[1]} x2={0} y2={r[3]}>
                                <stop offset="0" stopColor="#fff" stopOpacity={fade === "up" ? 0 : 1} />
                                <stop offset={0.5} stopColor="#fff" stopOpacity={0.9} />
                                <stop offset="1" stopColor="#fff" stopOpacity={fade === "up" ? 1 : 0} />
                              </linearGradient>
                            )}
                            {fade && <mask id={`${pid}-mask`} maskUnits="userSpaceOnUse" x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]}><rect x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} fill={`url(#${pid}-fade)`} /></mask>}
                            <g clipPath={`url(#pe-clip-${p.id})`}>
                              <rect x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} fill={`url(#${pid})`} mask={fade ? `url(#${pid}-mask)` : undefined} />
                            </g>
                          </>
                        );
                      })()}
                    </g>
                  );
                })()}
                <path d={pathOf(outline)} className="pe-sew" />
                {grainArrow(p).map((l, i) => <polyline key={`g${i}`} points={l.map(([x, y]) => `${x},${y}`).join(" ")} className="pe-grain" />)}
                {p.notches.map((nt, i) => { const [[ax, ay], [bx, by]] = notchSlit({ ...p, outline }, nt); return <line key={i} x1={ax} y1={ay} x2={bx} y2={by} className="pe-notch" />; })}
                <Marks marks={marks.get(p.id) ?? []} />
                <PatternMark pieceId={p.id} scale={(11 * cmPerPx) / 2.6} />
                {p.graphics.map((g) => {
                  const live = gDrag && gDrag.id === g.id ? gDrag : g;
                  const w = g.widthCm, h = w / svgAspect(g.svg);
                  const img = (
                    <image key={g.id} href={svgDataUrl(g.svg)} x={live.x - w / 2} y={live.y - h / 2} width={w} height={h}
                      transform={`rotate(${g.rotateDeg} ${live.x} ${live.y})`}
                      tabIndex={mode === "pieces" ? 0 : -1} role="button" aria-label={`Graphic on ${p.name}`}
                      className={"pe-graphic" + (graphicSel?.id === g.id ? " is-selected" : "")}
                      onPointerDown={(e) => onGraphicDown(e, p.id, g)} onPointerMove={onGraphicMove} onPointerUp={onGraphicUp}
                      onKeyDown={(e) => { if (mode === "pieces" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); setGraphicSel({ pieceId: p.id, id: g.id }); pickSeam(null); selectPiece(p.id); } }}
                      onClick={(e) => e.stopPropagation()} />
                  );
                  // contract v2.5: an engineered artwork is cut by the piece's outline
                  return g.clip ? <g key={g.id} clipPath={`url(#pe-clip-${p.id})`}>{img}</g> : img;
                })}
              </g>
              <text x={(x0 + x1) / 2} y={(y0 + y1) / 2} fontSize={fs} className="pe-label">{p.name}</text>
            </g>
          );
        })}

        {mode === "pieces" && seams.map((s) => [s.a, s.b].filter(isSide).map((side, k) => {
          const p = byId.get(side.piece), o = offset.get(side.piece);
          if (!p || !o) return null;
          const pts = sidePoints(shape(p), side);
          const on = lit.has(s.id);
          const bad = issueOf.has(s.id);
          const [mx, my] = pts[Math.floor(pts.length / 2)];
          return (
            <g key={`${s.id}-${k}`} className={"pe-seam" + (on ? " is-lit" : "") + (bad ? " is-bad" : "") + (s.type === "closure" ? " is-closure" : "")}
              tabIndex={k === 0 ? 0 : -1} role="button" aria-label={`${seamName(s)}, step ${s.order}`}
              onPointerEnter={() => hoverSeamBoth(s.id)} onPointerLeave={() => hoverSeamBoth(null)}
              onKeyDown={(e) => { if (!join && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); pickSeam(s.id); selectPiece(side.piece); setGraphicSel(null); } }}
              onClick={(e) => { e.stopPropagation(); if (join) return; pickSeam(s.id); selectPiece(side.piece); setGraphicSel(null); }}>
              <polyline points={pts.map(([x, y]) => `${x + o.dx},${y + o.dy}`).join(" ")} className="pe-seam-hit" />
              <polyline points={pts.map(([x, y]) => `${x + o.dx},${y + o.dy}`).join(" ")} className="pe-seam-line" />
              {(on || bad) && <circle cx={pts[0][0] + o.dx} cy={pts[0][1] + o.dy} r={0.5} className="pe-seam-start" />}
              {on && <g transform={`translate(${mx + o.dx} ${my + o.dy})`}><circle r={1.3} /><text dy={0.45}>{s.order}</text></g>}
            </g>
          );
        }))}

        {mode === "pieces" && <Sewing2D seams={seams} byId={byId} offset={offset} shape={shape} />}

        {mode === "pieces" && joinEdges.map(({ p, side }, n) => {
          const o = offset.get(p.id)!;
          return <polyline key={n} className="pe-join-edge" points={sidePoints(p.outline, side).map(([x, y]) => `${x + o.dx},${y + o.dy}`).join(" ")} />;
        })}

        {mode === "pieces" && !join && !allPoints && selected && smartShape && !graphicSel && offset.get(selected.id) && (() => {
          const o = offset.get(selected.id)!;
          const live = shape(selected);
          const pv = preview?.move.get(selected.id);
          const hs = handleR * 1.1;
          const dragging = (kind: SmartDrag["kind"], k: number) => sDrag?.kind === kind && sDrag.k === k;
          const lenK = sDrag && sDrag.kind !== "corner" ? sDrag.k : hoverSpan;
          const lenSpan = lenK !== null ? smartShape.spans[lenK] ?? null : null;
          return (
            <g className={"pe-smart" + (preview?.blocked ? " is-bad" : "")} transform={`translate(${o.dx} ${o.dy})`}>
              {smartShape.spans.map((sp) => (
                <polyline key={`e${sp.k}`} points={sp.idx.map((i) => `${live[i][0]},${live[i][1]}`).join(" ")}
                  className={"pe-edge" + (hoverSpan === sp.k || dragging("edge", sp.k) || dragging("bend", sp.k) ? " is-hot" : "")}
                  strokeWidth={12 * cmPerPx} tabIndex={0} role="button" aria-label={`Edge ${sp.k + 1} of ${selected.name}, ${fmt(sp.len)} cm`}
                  onPointerEnter={() => setHoverSpan(sp.k)} onPointerLeave={() => setHoverSpan(null)}
                  onPointerDown={(e) => onSmartDown(e, selected.id, "edge", sp.k)} onPointerMove={onSmartMove} onPointerUp={onSmartUp}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault(); e.stopPropagation();
                    const at = sp.idx[Math.floor(sp.idx.length / 2)];
                    const hit = seams.find((s) => [s.a, s.b].some((x) => isSide(x) && x.piece === selected.id && walk(live.length, x.start, x.end, x.dir).includes(at)));
                    pickSeam(hit ? hit.id : null); setActiveKey(null);
                    setSelEdge({ pieceId: selected.id, k: sp.k });
                  }}
                  onDoubleClick={(e) => addPointAt(e, selected.id)} />
              ))}
              {smartShape.spans.filter((sp) => sp.len >= 3).map((sp) => {   // any edge 3 cm or longer can be bent (points are added first)
                // the bend handle rides on its edge: it moves with the offset of the outline point nearest to it
                const near = sp.idx[Math.floor(sp.idx.length / 2)];
                const off = pv?.get(near) ?? [0, 0];
                return (
                  <circle key={`b${sp.k}`} cx={sp.mid[0] + off[0]} cy={sp.mid[1] + off[1]} r={hs * 0.75}
                    className={"pe-bend" + (dragging("bend", sp.k) ? " is-active" : "")}
                    onPointerEnter={() => setHoverSpan(sp.k)} onPointerLeave={() => setHoverSpan(null)}
                    onPointerDown={(e) => onSmartDown(e, selected.id, "bend", sp.k)} onPointerMove={onSmartMove} onPointerUp={onSmartUp} />
                );
              })}
              {smartShape.keys.map((i, k) => {
                const [x, y] = live[i];
                return (
                  <rect key={`c${k}`} x={x - hs} y={y - hs} width={2 * hs} height={2 * hs} rx={hs * 0.3}
                    tabIndex={0} role="button" aria-label={`Corner ${k + 1} of ${selected.name}`}
                    className={"pe-corner" + (dragging("corner", k) ? " is-active" : "") + (activeKey?.k === k && activeKey.pieceId === selected.id ? " is-chosen" : "")}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setActiveKey({ pieceId: selected.id, k }); } }}
                    onPointerDown={(e) => onSmartDown(e, selected.id, "corner", k)} onPointerMove={onSmartMove} onPointerUp={onSmartUp} />
                );
              })}
              {lenSpan && (() => {   // live length of the edge under the pointer or being moved
                let L = 0;
                for (let m = 1; m < lenSpan.idx.length; m++) {
                  const a = live[lenSpan.idx[m - 1]], b = live[lenSpan.idx[m]];
                  L += Math.hypot(b[0] - a[0], b[1] - a[1]);
                }
                const [mx, my] = live[lenSpan.idx[Math.floor(lenSpan.idx.length / 2)]];
                const fsz = 13 * cmPerPx;
                return <text x={mx + lenSpan.normal[0] * fsz * 1.8} y={my + lenSpan.normal[1] * fsz * 1.8} fontSize={fsz} className="pe-len">{fmt(L)} cm</text>;
              })()}
            </g>
          );
        })()}

        {mode === "pieces" && (join || allPoints) && pieces.filter((p) => (join ? true : p.id === selectedId && !graphicSel)).map((p) => {
          const o = offset.get(p.id);
          if (!o) return null;
          const picked = new Set((join ?? []).filter((x) => x.pieceId === p.id).map((x) => x.i));
          // While joining, only corners and seam ends are offered (unless every point is asked for).
          const keys = allPoints ? null : new Set(analyse(p.outline, seamEnds(p.id, seams)).keys);
          return (
            <g key={`h-${p.id}`} className="pe-handles" transform={`translate(${o.dx} ${o.dy})`}>
              {shape(p).map(([x, y], i) => keys && !keys.has(i) && !picked.has(i) ? null : (
                <circle key={i} cx={x} cy={y} r={handleR} className={"pe-handle" + (picked.has(i) ? " is-picked" : "") + (pDrag?.pieceId === p.id && pDrag.i === i ? " is-active" : "")}
                  onPointerDown={(e) => onHandleDown(e, p.id, i)} onPointerMove={onHandleMove} onPointerUp={onHandleUp}
                  onClick={(e) => onHandleClick(e, p.id, i)} onDoubleClick={(e) => { e.stopPropagation(); if (!join) deletePoint(p.id, i); }} />
              ))}
            </g>
          );
        })}

        {nestShapes.length > 0 && selected && offset.get(selected.id) && (() => {
          const o = offset.get(selected.id)!, [bx0, by0, bx1] = selected.bbox, cx = (bx0 + bx1) / 2;
          return (
            <g className="pe-nest" transform={`translate(${o.dx} ${o.dy})`}>
              {nestShapes.map((n, k) => {
                const dx = cx - (n.bbox[0] + n.bbox[2]) / 2, dy = by0 - n.bbox[1];
                return (
                  <g key={n.size} className={n.size === size ? "is-current" : ""} style={{ color: NEST_COLORS[k % NEST_COLORS.length] }}>
                    <polygon points={n.outline.map(([x, y]) => `${x + dx},${y + dy}`).join(" ")} strokeWidth={(n.size === size ? 2 : 1.2) * cmPerPx} />
                    <text x={n.bbox[2] + dx + 0.6} y={n.bbox[3] + dy} fontSize={11 * cmPerPx}>{n.size}</text>
                  </g>
                );
              })}
            </g>
          );
        })()}

        {labelSeam && [labelSeam.a, labelSeam.b].filter(isSide).map((side, k) => {   // the hovered or chosen seam's lengths
          const p = byId.get(side.piece), o = offset.get(side.piece);
          const pair = seamPair(labelSeam);
          if (!p || !o) return null;
          const pts = sidePoints(shape(p), side);
          const [mx, my] = pts[Math.floor(pts.length / 2)];
          const extra = pair && Math.abs(pair.diff) >= 0.05 && (k === 1) === pair.diff > 0 ? ` (+${fmt(Math.abs(pair.diff))})` : "";
          const fsz = 13 * cmPerPx;
          return <text key={`sl${k}`} x={mx + o.dx} y={my + o.dy - fsz * 1.2} fontSize={fsz} className="pe-len">{fmt(side.lengthCm)} cm{extra}</text>;
        })}

        {dartMode && <rect x={-2000} y={-2000} width={4000} height={4000} className="pe-ruler-hit" onPointerDown={onDartDown} />}

        {ruler && (
          <g className="pe-ruler">
            <rect x={-2000} y={-2000} width={4000} height={4000} className="pe-ruler-hit" onPointerDown={onRulerDown} onPointerMove={onRulerMove} />
            {ruler.a && rulerEnd && (() => {
              const [ax, ay] = ruler.a.p, [bx, by] = rulerEnd, fsz = 13 * cmPerPx;
              return (
                <>
                  <line x1={ax} y1={ay} x2={bx} y2={by} strokeWidth={2 * cmPerPx} />
                  <circle cx={ax} cy={ay} r={4 * cmPerPx} />
                  {ruler.b && <circle cx={bx} cy={by} r={4 * cmPerPx} />}
                  <text x={(ax + bx) / 2} y={(ay + by) / 2 - fsz} fontSize={fsz} className="pe-len">
                    {fmt(rulerDist ?? 0)} cm{rulerAlong !== null ? ` · ${fmt(rulerAlong)} cm along the edge` : ""}
                  </text>
                </>
              );
            })()}
          </g>
        )}
      </svg>

      <div className="pe-info" aria-live="polite">
        {nestShapes.length > 0 && selected && !dartMode && !ruler ? (
          <div className="pe-row">
            <strong>{selected.name}, every size</strong>
            {nestShapes.map((n, k) => {
              const w = n.bbox[2] - n.bbox[0], h = n.bbox[3] - n.bbox[1];
              const prev = nestShapes[k - 1];
              const dw = prev ? w - (prev.bbox[2] - prev.bbox[0]) : 0, dh = prev ? h - (prev.bbox[3] - prev.bbox[1]) : 0;
              return <span key={n.size} style={{ color: NEST_COLORS[k % NEST_COLORS.length] }}>{n.size} {fmt(w)} × {fmt(h)} cm{prev ? ` (+${fmt(dw)} / +${fmt(dh)})` : ""}</span>;
            })}
            <span className="pe-hint">Lined up on the centre line and the top. Each size is drafted from its own measurements, hand edits included.</span>
            <button className="pe-ghost" onClick={() => setNest(false)}>Done</button>
          </div>
        ) : dartMode ? (
          <div className="pe-row">
            <strong>Dart</strong>
            <span>Click an edge of a piece to cut a dart there: {fmt(DART_W)} cm wide, {fmt(DART_LEN)} cm long, square to the edge{ed.symmetric ? ", mirrored on the other side" : ""}.</span>
            <span className="pe-hint">A dart in a sewn edge splits that seam round it. Esc stops.</span>
            <button className="pe-ghost" onClick={() => setDartMode(false)}>Done</button>
          </div>
        ) : lastDart && lastDart.past === ed.past.length ? (   // only while the dart is still the last edit
          <div className="pe-row">
            <strong>Dart on the {lastDart.name.toLowerCase()}</strong>
            <label className="pe-sa">Width <input type="number" step="0.5" min="0.5" max="8" defaultValue={lastDart.w} key={`w${lastDart.w}`} aria-label="Dart width in cm"
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              onBlur={(e) => { const v = Number(e.target.value); if (v > 0 && v !== lastDart.w) redoDart({ w: v }); }} /> cm</label>
            <label className="pe-sa">Length <input type="number" step="0.5" min="2" max="40" defaultValue={lastDart.len} key={`l${lastDart.len}`} aria-label="Dart length in cm"
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              onBlur={(e) => { const v = Number(e.target.value); if (v > 0 && v !== lastDart.len) redoDart({ len: v }); }} /> cm</label>
            <button className="pe-ghost" onClick={() => { edits().undo(); setLastDart(null); }}>Take it out</button>
            <button className="pe-ghost" onClick={() => setLastDart(null)}>Done</button>
          </div>
        ) : ruler ? (
          <div className="pe-row">
            <strong>Ruler</strong>
            {ruler.a && rulerDist !== null && rulerEnd ? <>
              <span>{fmt(rulerDist)} cm straight ({fmt(Math.abs(rulerEnd[0] - ruler.a.p[0]))} across, {fmt(Math.abs(rulerEnd[1] - ruler.a.p[1]))} down)</span>
              {rulerAlong !== null && <span>{fmt(rulerAlong)} cm along the {nameOf(ruler.a.pieceId!).toLowerCase()} outline</span>}
            </> : <span>Click the first point.</span>}
            <span className="pe-hint">{ruler.b ? "Click again to measure something else." : ruler.a ? "Click the second point." : "Points snap to the outlines."} Esc stops.</span>
            <button className="pe-ghost" onClick={() => setRuler(null)}>Done</button>
          </div>
        ) : join ? (
          <div className="pe-row">
            <strong>Join two edges</strong>
            <span>{JOIN_STEPS[join.length]}</span>
            <button className="pe-ghost" onClick={() => setJoin(null)}>Cancel</button>
          </div>
        ) : sDrag && preview ? (
          <div className="pe-row">
            <strong>{sDrag.kind === "corner" ? "Moving a corner" : sDrag.kind === "bend" ? "Curving an edge" : "Moving an edge"} of the {byId.get(sDrag.pieceId)?.name.toLowerCase()}</strong>
            <span>{sDrag.kind === "corner" || sDrag.shift
              ? `${fmt(Math.abs(preview.d[0]))} cm ${preview.d[0] < 0 ? "left" : "right"}, ${fmt(Math.abs(preview.d[1]))} cm ${preview.d[1] < 0 ? "up" : "down"}`
              : `${fmt(Math.abs(preview.out))} cm ${preview.out >= 0 ? "out" : "in"}`}</span>
            {preview.blocked && <span className="pe-bad">Stopped: going further {lower(preview.blocked)}</span>}
            {preview.changes.map((c) => <SeamChangeNote key={c.seam.id} c={c} byId={byId} followed={preview.move.has(c.other.piece)} />)}
            <span className="pe-hint">{sDrag.alt ? "Fine moves (1 mm)." : "Snaps to 0.5 cm; hold Alt for 1 mm."} {sDrag.kind === "corner" ? "Shift: straight across or down." : "Shift: move freely."}</span>
          </div>
        ) : refused ? (
          <div className="pe-row"><span className="pe-bad">{refused}</span></div>
        ) : pDrag ? (
          <div className="pe-row">
            <strong>Reshaping {byId.get(pDrag.pieceId)?.name.toLowerCase()}</strong>
            <span>Moved {fmt(pDrag.dx)} cm across, {fmt(pDrag.dy)} cm down</span>
            <span className="pe-hint">{pDrag.single ? "Moving this point only" : "Nearby points follow. Hold Shift to move one point."}</span>
          </div>
        ) : hovered && hovered.id !== selSeam ? (
          <SeamInfo seam={hovered} byId={byId} issue={issueOf.get(hovered.id)} />
        ) : chosen ? (
          <SeamEditor seam={chosen} byId={byId} issue={issueOf.get(chosen.id)} flipped={ed.flipped.includes(chosen.id)} extra={saControl} />
        ) : edgeSel && selected ? (
          <div className="pe-row">
            <strong>Edge of the {selected.name.toLowerCase()}</strong>
            <span>{fmt(edgeSel.len)} cm, not sewn to anything{edgeSaNow !== null && edgeSaNow > (selected.seamAllowanceCm + 0.05) ? " (a hem)" : ""}</span>
            {saControl}
          </div>
        ) : selGraphic && graphicSel ? (
          <div className="pe-row">
            <strong>Graphic on {byId.get(graphicSel.pieceId)?.name.toLowerCase()}</strong>
            <label>Width <input type="range" min={2} max={30} step={0.5} value={selGraphic.widthCm}
              onChange={(e) => updateGraphic(graphicSel.pieceId, selGraphic.id, { widthCm: +e.target.value })} /> {fmt(selGraphic.widthCm)} cm</label>
            <label>Turn <input type="range" min={-180} max={180} step={5} value={selGraphic.rotateDeg}
              onChange={(e) => updateGraphic(graphicSel.pieceId, selGraphic.id, { rotateDeg: +e.target.value })} /> {selGraphic.rotateDeg}°</label>
            <button className="pe-ghost" onClick={() => { removeGraphic(graphicSel.pieceId, selGraphic.id); setGraphicSel(null); }}>Remove graphic</button>
          </div>
        ) : selected ? (
          <div className="pe-row">
            <strong>{selected.name}</strong>
            <span>Cut {selected.cutInFabric}, {selected.grain} grain, {fmt(selected.areaCm2)} cm²</span>
            {(() => { const c = capEase(selected.id, seams); return c ? <span className="pe-good">{capEaseText(c)}</span> : null; })()}
            {mode === "pieces" && <span className="pe-hint">{allPoints
              ? "Drag any point; nearby points follow. Shift moves one point. Double-click a point to delete it."
              : activeKey ? "Arrow keys nudge the chosen corner by 0.5 cm (Alt: 1 mm). Delete removes it."
              : "Drag a corner to move it, a round dot to curve its edge, or an edge to push it in or out. Click an edge for its seam and allowance; double-click it to add a point."}</span>}
            {pieceSeams.some((s) => issueOf.has(s.id)) && (
              <span className="pe-bad">{pieceSeams.filter((s) => issueOf.has(s.id)).map((s) => seamName(s)).join(", ")}: lengths don't match</span>
            )}
            <span className="pe-actions">
              <button className="pe-ghost" onClick={() => download(`${selected.id}_${size}.svg`, exportPieceSvg(selected.id, size))}>Download at 1:1</button>
              {mode === "pieces" && <button className="pe-ghost" onClick={() => { setJoin([]); pickSeam(null); }}>Join two edges</button>}
              {pieceEdited && <button className="pe-ghost" onClick={() => ed.resetPiece(pieces, selected.id)}>Reset shape</button>}
              {REMOVABLE.test(selected.id) && <button className="pe-ghost" onClick={() => remove_piece(selected.id)}>Remove piece</button>}
            </span>
            {mode === "pieces" && (
              <span className="pe-toggles">
                <label className="pe-check"><input type="checkbox" checked={ed.symmetric} onChange={(e) => ed.setSymmetric(e.target.checked)} /> Mirror to the other side</label>
                <label className="pe-check"><input type="checkbox" checked={ed.followSeams} onChange={(e) => ed.setFollowSeams(e.target.checked)} /> Keep seams matched</label>
                <label className="pe-check"><input type="checkbox" checked={allPoints} onChange={(e) => setAllPoints(e.target.checked)} /> Show every point</label>
              </span>
            )}
          </div>
        ) : (
          <div className="pe-row pe-hint">
            {mode === "pieces"
              ? <span>Click a piece to reshape it or see its seams. Drag a graphic to move it. Scroll to zoom.</span>
              : <span>Drag pieces to arrange the layout. Each piece appears as many times as it is cut. Grain runs down the fabric.</span>}
            {mode === "fabric" && <button className="pe-ghost" onClick={() => download(`cutting_layout_${size}.svg`, exportMarkerSvg(size, fabricW))}>Download cutting layout</button>}
            {(ed.unpicked.length > 0 || ed.joins.length > 0 || ed.flipped.length > 0 || Object.keys(ed.seamOrder).length > 0) &&
              <button className="pe-ghost" onClick={() => ed.resetSeams()}>Restore original seams</button>}
          </div>
        )}
      </div>
    </div>
  );
}

function Marks({ marks }: { marks: Mark[] }) {
  return (
    <g className="pe-marks">
      {marks.map((m, i) => m.kind === "place" ? <path key={i} d={m.d} className="pe-mark-place" />
        : m.kind === "button" ? <circle key={i} cx={m.x} cy={m.y} r={0.55} className="pe-mark-button" />
        : <line key={i} className="pe-mark-hole" x1={m.vertical ? m.x : m.x - 0.75} x2={m.vertical ? m.x : m.x + 0.75}
            y1={m.vertical ? m.y - 0.75 : m.y} y2={m.vertical ? m.y + 0.75 : m.y} />)}
    </g>
  );
}

function lengths(seam: Seam, byId: Map<string, Piece>) {
  const sides = [seam.a, seam.b].filter(isSide);
  if (sides.length !== 2) return null;
  const ease = easeText(seam, (id) => byId.get(id)?.name ?? id);
  return <>
    <span>{byId.get(sides[0].piece)?.name} {fmt(sides[0].lengthCm)} cm to {byId.get(sides[1].piece)?.name} {fmt(sides[1].lengthCm)} cm</span>
    {ease && <span className={ease === "lengths match" ? "pe-good" : "pe-note"}>{ease}</span>}
  </>;
}

/** One seam a smart move lengthens or shortens: whether the other side follows, or how far apart they end up. */
function SeamChangeNote({ c, byId, followed }: { c: SeamChange; byId: Map<string, Piece>; followed: boolean }) {
  const other = byId.get(c.other.piece)?.name.toLowerCase();
  const otherBefore = c.other.lengthCm;
  const drift = (c.after - c.otherAfter) - (c.before - otherBefore);   // change in the difference the seam had
  const ok = Math.abs(drift) < 0.15;
  return (
    <span className={ok ? "pe-good" : "pe-bad"}>
      {seamName(c.seam)} {fmt(c.before)} → {fmt(c.after)} cm{followed && ok ? `, the ${other} follows` : ok ? "" : `, ${fmt(Math.abs(drift))} cm off the ${other}`}
    </span>
  );
}

function Mismatch({ issue }: { issue?: SeamIssue }) {
  if (!issue) return null;
  return <span className="pe-bad">{fmt(Math.abs(issue.diffCm))} cm apart, more than the {fmt(issue.maxCm)} cm this seam can ease in</span>;
}

function SeamInfo({ seam, byId, issue }: { seam: Seam; byId: Map<string, Piece>; issue?: SeamIssue }) {
  return (
    <div className="pe-row">
      <strong>{seamName(seam)}</strong>
      <span>Sewing step {seam.order}{seam.type === "closure" ? (/^Zip/i.test(seam.note ?? "") ? ", zipped, not sewn" : ", buttoned, not sewn") : ""}</span>
      {lengths(seam, byId)}
      <Mismatch issue={issue} />
      {seam.note && <span className="pe-note">{seam.note}</span>}
    </div>
  );
}

function SeamEditor({ seam, byId, issue, flipped, extra }: { seam: Seam; byId: Map<string, Piece>; issue?: SeamIssue; flipped: boolean; extra?: ReactNode }) {
  const ed = usePatternEdits.getState();
  const twoSided = isSide(seam.a) && isSide(seam.b);
  return (
    <div className="pe-row">
      <strong>{seamName(seam)}</strong>
      <span className="pe-stepper">
        Sewing step
        <button className="pe-ghost" aria-label="Sew earlier" disabled={seam.order <= 1} onClick={() => ed.setSeamOrder(seam.id, seam.order - 1)}>−</button>
        <output>{seam.order}</output>
        <button className="pe-ghost" aria-label="Sew later" disabled={seam.order >= 20} onClick={() => ed.setSeamOrder(seam.id, seam.order + 1)}>+</button>
      </span>
      {lengths(seam, byId)}
      <Mismatch issue={issue} />
      <span className="pe-actions">
        {twoSided && <button className="pe-ghost" aria-pressed={flipped} onClick={() => ed.flipSeam(seam.id)}>Flip direction</button>}
        <button className="pe-ghost" onClick={() => ed.unpickSeam(seam.id)}>Unpick seam</button>
      </span>
      {extra}
      {twoSided && <span className="pe-note">The dots mark where the two edges start; they are sewn together from there.</span>}
      {seam.note && <span className="pe-note">{seam.note}</span>}
    </div>
  );
}
