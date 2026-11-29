// The entrance (docs/design/motion.md), on every load: a swarm of agent cursors flies in and draws the logo.
// One rides around the oval badge while it is drawn; each of the others takes a letter of F13SHION and traces its
// real outline (taken from the Michroma glyph), the pen line following its cursor. The letters then fill with the
// brand gradient, a shine passes, then the wordmark takes a breath and glides on a slow arc into the header logo
// while the ground recedes upward behind it.
// A boot-up sound (./bootSound) plays along. Near the pointer the letters rise and glow.
// A click, a key or the wheel enters at once. Not under automation (checks, recordings) unless the URL has ?intro.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { reducedMotion } from "./motion";
import { bootSound, type Boot } from "./bootSound";
import "./intro.css";

const WORD = "F13SHION";
const FONT = 104, TRACK = 12, W = 1000, H = 380, CY = 226, CX = W / 2, RX = 486, RY = 168;
const COLORS = ["#ff6a1a", "#2f6bff", "#b75d69", "#1a9f57", "#8a5cf6", "#e0a400", "#00a3a3", "#e0566a", "#1a1423"];
// per letter: the agent flies in, traces the outline, leaves
const START = (i: number) => 250 + i * 150, FLY = 380, TRACE = 780, LEAVE = 420;
const SHINE = 2550, AUTO_LEAVE = 3500;

export function shouldShowIntro(): boolean {
  const q = new URLSearchParams(location.search);
  if (q.has("intro")) return true;
  return !q.has("nointro") && !navigator.webdriver;
}

interface Glyph { ch: string; x: number; w: number; pts: [number, number][]; d: string }

/** Each letter's place and its outer outline: drawn on a canvas, traced (Moore neighbourhood), resampled. */
function glyphs(): Glyph[] {
  const m = document.createElement("canvas").getContext("2d");
  if (!m) return [];
  m.font = `400 ${FONT}px Michroma`;
  const ws = WORD.split("").map((ch) => m.measureText(ch).width);
  const total = ws.reduce((a, b) => a + b, 0) + TRACK * (WORD.length - 1);
  let x = (W - total) / 2;
  return WORD.split("").map((ch, i) => {
    const at = x; x += ws[i] + TRACK;
    const pts = outline(ch, at);
    return { ch, x: at, w: ws[i], pts, d: pts.length ? `M${pts.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join("L")}Z` : "" };
  });
}

function outline(ch: string, x0: number): [number, number][] {
  const pad = 6, cw = Math.ceil(FONT * 1.1) + 2 * pad, chh = Math.ceil(FONT * 1.3) + 2 * pad;
  const cv = document.createElement("canvas"); cv.width = cw; cv.height = chh;
  const c = cv.getContext("2d", { willReadFrequently: true });
  if (!c) return [];
  c.font = `400 ${FONT}px Michroma`; c.fillStyle = "#000"; c.textBaseline = "alphabetic";
  const base = pad + FONT;
  c.fillText(ch, pad, base);
  const a = c.getImageData(0, 0, cw, chh).data;
  const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < cw && y < chh && a[(y * cw + x) * 4 + 3] > 120;
  let sx = -1, sy = -1;
  scan: for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) if (ink(x, y)) { sx = x; sy = y; break scan; }
  if (sx < 0) return [];
  const D = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]];
  const raw: [number, number][] = [[sx, sy]];
  let px = sx, py = sy, bx = sx - 1, by = sy;
  for (let guard = 0; guard < 40000; guard++) {
    let bi = D.findIndex(([dx, dy]) => px + dx === bx && py + dy === by);
    if (bi < 0) bi = 0;
    let moved = false;
    for (let k = 1; k <= 8; k++) {
      const [dx, dy] = D[(bi + k) % 8];
      if (ink(px + dx, py + dy)) {
        const [pdx, pdy] = D[(bi + k - 1) % 8];
        bx = px + pdx; by = py + pdy; px += dx; py += dy; moved = true;
        break;
      }
    }
    if (!moved || (px === sx && py === sy)) break;
    raw.push([px, py]);
  }
  // resample to even steps along the outline (so the cursor moves at a steady speed) and lightly smooth
  const len = [0];
  for (let i = 1; i < raw.length; i++) len.push(len[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const L = len.at(-1)!, N = 110, out: [number, number][] = [];
  for (let k = 0, j = 0; k < N; k++) {
    const s = (k / N) * L;
    while (j < len.length - 2 && len[j + 1] < s) j++;
    const t = (s - len[j]) / Math.max(1e-6, len[j + 1] - len[j]);
    out.push([raw[j][0] + (raw[j + 1][0] - raw[j][0]) * t, raw[j][1] + (raw[j + 1][1] - raw[j][1]) * t]);
  }
  const sm = out.map((p, i) => {
    const q = out[(i + N - 1) % N], r = out[(i + 1) % N];
    return [(q[0] + 2 * p[0] + r[0]) / 4, (q[1] + 2 * p[1] + r[1]) / 4] as [number, number];
  });
  return sm.map(([x, y]) => [x0 + x - pad, CY + y - base]);
}

/** Keyframes for the agent that rides the oval while it is drawn (the stroke starts at 3 o'clock, clockwise). */
function ovalKeyframes(): string {
  const n = 24, f: string[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    f.push(`${(14 + (i / n) * 72).toFixed(1)}% { transform: translate(${(CX + RX * Math.cos(a)).toFixed(1)}px, ${(H / 2 + RY * Math.sin(a)).toFixed(1)}px) scale(1.3); opacity: 1; }`);
  }
  return `@keyframes mo-in-oval-cursor { 0% { transform: translate(${W + 120}px, ${H / 2 + 40}px) scale(1.3); opacity: 0; } ${f.join(" ")} 100% { transform: translate(${W + 160}px, ${H / 2 - 120}px) scale(1.3); opacity: 0; } }`;
}

const Arrow = ({ c }: { c: string }) => (
  <path d="M0 0 L0 17 L4.6 12.6 L7.8 19.6 L10.6 18.4 L7.4 11.6 L13.4 11.6 Z" fill={c} stroke="#fff" strokeWidth={1.4} strokeLinejoin="round" />
);

export function Intro({ onDone }: { onDone(): void }) {
  const [gs, setGs] = useState<Glyph[] | null>(null);
  const [leaving, setLeaving] = useState(false);
  const lock = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const left = useRef(false);
  const boot = useRef<Boot | null>(null);
  const reduced = reducedMotion();
  const kf = useMemo(ovalKeyframes, []);

  useEffect(() => {
    let live = true;
    const go = () => { if (live) setGs((v) => v ?? glyphs()); };
    document.fonts?.load(`400 ${FONT}px Michroma`).then(go, go) ?? go();
    const t = setTimeout(go, 500);   // slow fonts: draw with what is there
    return () => { live = false; clearTimeout(t); };
  }, []);

  const leave = () => {
    if (left.current) return;
    left.current = true;
    setLeaving(true);
    boot.current?.resolve();
    const logo = document.querySelector<HTMLElement>(".gl-logo");
    const l = lock.current;
    if (!logo || !l || reduced) { setTimeout(onDone, 420); return; }
    // A breath, then a slow arc into the header logo: it rises first and eases into the corner (a quadratic curve),
    // the scale shrinking evenly (geometric), and it hands over to the real logo underneath as it lands.
    const a = l.getBoundingClientRect(), b = logo.getBoundingClientRect();
    const s1 = Math.max(0.06, (b.width * 0.66) / a.width);
    const ex = b.left + b.width / 2 - (a.left + a.width / 2), ey = b.top + b.height / 2 - (a.top + a.height / 2);
    const cx = ex * 0.12, cy = ey * 0.92;   // the control point: mostly up first, then across
    const frames: Keyframe[] = [{ transform: "translate(0px, 0px) scale(1)", opacity: 1, offset: 0 },
      { transform: "translate(0px, -4px) scale(1.025)", opacity: 1, offset: 0.13, easing: "cubic-bezier(.6,0,.18,1)" }];
    // time is sampled evenly; the place on the arc follows an ease-in-out (slow lift-off, long soft landing)
    const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    const n = 40;
    for (let k = 1; k <= n; k++) {
      const tau = k / n, t = ease(tau), u = 1 - t;
      const x = 2 * u * t * cx + t * t * ex, y = u * u * -4 + 2 * u * t * cy + t * t * ey;
      frames.push({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(1.025 * Math.pow(s1 / 1.025, t)).toFixed(4)})`,
        opacity: tau < 0.84 ? 1 : 1 - (tau - 0.84) / 0.16, offset: 0.13 + 0.87 * tau });
    }
    l.animate(frames, { duration: 2000, easing: "linear", fill: "forwards" });
    setTimeout(onDone, 2080);
  };

  // the sound, and the moment it enters by itself
  useEffect(() => {
    if (!gs) return;
    boot.current = bootSound(reduced ? [] : WORD.split("").map((_, i) => START(i) + FLY), reduced ? 99999 : SHINE);
    const t = setTimeout(leave, reduced ? 1400 : AUTO_LEAVE);
    return () => { clearTimeout(t); boot.current?.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gs]);

  useEffect(() => {
    const go = (e: Event) => { if (e.type === "pointerdown") e.preventDefault(); leave(); };
    window.addEventListener("pointerdown", go, true);
    window.addEventListener("keydown", go, true);
    window.addEventListener("wheel", go, { passive: true });
    return () => { window.removeEventListener("pointerdown", go, true); window.removeEventListener("keydown", go, true); window.removeEventListener("wheel", go); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the agents: each flies to its letter's outline, rides it while the pen line follows, then leaves
  useLayoutEffect(() => {
    const s = svg.current;
    if (!s || !gs || reduced) return;
    const anims: Animation[] = [];
    gs.forEach((g, i) => {
      const cur = s.querySelector<SVGGElement>(`.mo-in-agent[data-i="${i}"]`);
      const pen = s.querySelector<SVGPathElement>(`.mo-in-pen[data-i="${i}"]`);
      if (!cur || !pen || !g.pts.length) return;
      const total = FLY + TRACE + LEAVE, d = START(i);
      const side = i % 2 ? 1 : -1;
      const tf = (x: number, y: number) => `translate(${x}px, ${y}px) scale(1.3)`;
      const [p0x, p0y] = g.pts[0], end = g.pts.at(-1)!;
      const frames: Keyframe[] = [
        { transform: tf(g.x + side * (300 + i * 26), i % 3 === 0 ? -150 : H + 130), opacity: 0, offset: 0, easing: "cubic-bezier(.32,.72,0,1)" },
        { opacity: 1, offset: 0.06 },
        { transform: tf(p0x, p0y), opacity: 1, offset: FLY / total },
        ...g.pts.slice(1).map(([x, y], k) => ({ transform: tf(x, y), offset: (FLY + ((k + 1) / g.pts.length) * TRACE) / total })),
        { transform: tf(p0x, p0y), offset: (FLY + TRACE) / total, easing: "cubic-bezier(.65,0,.35,1)" },
        { transform: tf(end[0] + 60, end[1] + 240), opacity: 0, offset: 1 },
      ];
      anims.push(cur.animate(frames, { duration: total, delay: d, fill: "both" }));
      anims.push(pen.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: TRACE, delay: d + FLY, fill: "both" }));
    });
    return () => anims.forEach((a) => a.cancel());
  }, [gs, reduced]);

  // the real pointer: letters rise and glow by distance, a light runs along the outlines under it
  useLayoutEffect(() => {
    const s = svg.current;
    if (!s || !gs || reduced) return;
    const letters = [...s.querySelectorAll<SVGGElement>(".mo-in-l")];
    const light = s.querySelector<SVGRadialGradientElement>("#mo-in-light");
    let raf = 0, px = -1e4, py = -1e4;
    const frame = () => {
      raf = 0;
      const box = s.getBoundingClientRect(), k = W / box.width;
      const ux = (px - box.left) * k, uy = (py - box.top) * k;
      light?.setAttribute("cx", ux.toFixed(1)); light?.setAttribute("cy", uy.toFixed(1));
      for (const g of letters) {
        const near = Math.max(0, 1 - Math.hypot(ux - Number(g.dataset.cx), uy - (CY - FONT * 0.36)) / 220);
        g.style.setProperty("--near", (near * near * (3 - 2 * near)).toFixed(3));
      }
    };
    const move = (e: PointerEvent) => { px = e.clientX; py = e.clientY; if (!raf) raf = requestAnimationFrame(frame); };
    window.addEventListener("pointermove", move);
    return () => { window.removeEventListener("pointermove", move); cancelAnimationFrame(raf); };
  }, [gs, reduced]);

  return (
    <div className={`mo-intro${leaving ? " is-leaving" : ""}${reduced ? " is-reduced" : ""}`} role="img" aria-label="f13shion">
      <style>{kf}</style>
      <div ref={lock} className="mo-intro-lock">
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} aria-hidden>
          <defs>
            <linearGradient id="mo-in-grad" gradientUnits="userSpaceOnUse" x1="80" y1="0" x2="920" y2="0">
              <stop offset="0" stopColor="#1a1423" />
              <stop offset=".42" stopColor="#6b3550" />
              <stop offset=".7" stopColor="#b75d69" />
              <stop offset="1" stopColor="#2f5fd0" />
            </linearGradient>
            <linearGradient id="mo-in-shine" gradientUnits="userSpaceOnUse" x1="-300" y1="0" x2="-60" y2="0">
              <stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".85" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
              {!reduced && <animate attributeName="x1" values="-300;1000" dur="1s" begin={`${SHINE / 1000}s`} fill="freeze" />}
              {!reduced && <animate attributeName="x2" values="-60;1240" dur="1s" begin={`${SHINE / 1000}s`} fill="freeze" />}
            </linearGradient>
            <radialGradient id="mo-in-light" gradientUnits="userSpaceOnUse" cx="-999" cy="-999" r="140">
              <stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* the oval badge (the orb's outline stretched), its equator and two meridians */}
          <ellipse className="mo-in-oval" cx={CX} cy={H / 2} rx={RX} ry={RY} pathLength={1} />
          <ellipse className="mo-in-meri" cx={CX} cy={H / 2} rx={RX} ry={44} pathLength={1} />
          <ellipse className="mo-in-meri mo-in-meri--2" cx={CX} cy={H / 2} rx={160} ry={RY} pathLength={1} />
          <ellipse className="mo-in-meri mo-in-meri--3" cx={CX} cy={H / 2} rx={70} ry={RY} pathLength={1} />
          {gs?.map((g, i) => (
            <g key={i}>
              <path className="mo-in-pen" data-i={i} d={g.d} pathLength={1} style={{ stroke: COLORS[i % COLORS.length], animationDelay: `${START(i) + FLY + TRACE}ms` }} />
              <g className="mo-in-l" data-cx={g.x + g.w / 2}>
                <text x={g.x} y={CY} className="mo-in-t" style={{ animationDelay: `${START(i) + FLY + TRACE - 220}ms` }}>{g.ch}</text>
                <text x={g.x} y={CY} className="mo-in-t mo-in-t--shine">{g.ch}</text>
                <text x={g.x} y={CY} className="mo-in-t mo-in-t--light">{g.ch}</text>
              </g>
            </g>
          ))}
          {gs && !reduced && gs.map((_, i) => <g key={`c${i}`} className="mo-in-agent" data-i={i}><Arrow c={COLORS[i % COLORS.length]} /></g>)}
          {!reduced && <g className="mo-in-agent mo-in-agent--oval"><Arrow c={COLORS[8]} /></g>}
        </svg>
        <div className="mo-intro-tag">Cool fashion · Sketch to factory</div>
      </div>
      <div className="mo-intro-hint">Click to enter</div>
    </div>
  );
}
