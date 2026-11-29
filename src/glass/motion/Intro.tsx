// The entrance (docs/design/motion.md), on every load: a swarm of agent cursors flies in and builds the logo.
// One rides around and draws the oval, the others each drag out a selection box (with its size tag) and draw a
// letter of F13SHION into it; the letters take the brand gradient, a shine runs through them, then the ground
// dissolves top to bottom and the wordmark flies into the header logo. Near the cursor the letters rise and glow.
// A click, a key or the wheel enters at once. Not under automation (checks, recordings) unless the URL has ?intro.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { reducedMotion } from "./motion";
import "./intro.css";

const WORD = "F13SHION";
const FONT = 104, TRACK = 12, W = 1000, H = 380, CY = 226, CX = W / 2, RX = 486, RY = 168;
const COLORS = ["#ff6a1a", "#2f6bff", "#b75d69", "#1a9f57", "#8a5cf6", "#e0a400", "#00a3a3", "#e0566a", "#1a1423"];

export function shouldShowIntro(): boolean {
  const q = new URLSearchParams(location.search);
  if (q.has("intro")) return true;
  return !q.has("nointro") && !navigator.webdriver;
}

function layout(): { x: number; w: number }[] {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return WORD.split("").map((_, i) => ({ x: 150 + i * 92, w: 82 }));
  c.font = `400 ${FONT}px Michroma`;
  const ws = WORD.split("").map((ch) => c.measureText(ch).width);
  const total = ws.reduce((a, b) => a + b, 0) + TRACK * (WORD.length - 1);
  let x = (W - total) / 2;
  return ws.map((w) => { const at = x; x += w + TRACK; return { x: at, w }; });
}

/** Keyframes for the agent that rides the oval while it is drawn (the stroke starts at 3 o'clock, clockwise). */
function ovalKeyframes(): string {
  const n = 24, f: string[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    f.push(`${(14 + (i / n) * 72).toFixed(1)}% { transform: translate(${(CX + RX * Math.cos(a)).toFixed(1)}px, ${(H / 2 + RY * Math.sin(a)).toFixed(1)}px) scale(1.3); opacity: 1; }`);
  }
  return `@keyframes mo-in-oval-cursor { 0% { transform: translate(${W + 120}px, ${H / 2 + 40}px); opacity: 0; } ${f.join(" ")} 100% { transform: translate(${W + 160}px, ${H / 2 - 120}px); opacity: 0; } }`;
}

const Arrow = ({ c }: { c: string }) => (
  <path d="M0 0 L0 17 L4.6 12.6 L7.8 19.6 L10.6 18.4 L7.4 11.6 L13.4 11.6 Z" fill={c} stroke="#fff" strokeWidth={1.4} strokeLinejoin="round" />
);

export function Intro({ onDone }: { onDone(): void }) {
  const [xs, setXs] = useState<{ x: number; w: number }[] | null>(null);
  const [leaving, setLeaving] = useState(false);
  const lock = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const left = useRef(false);
  const reduced = reducedMotion();
  const kf = useMemo(ovalKeyframes, []);

  useEffect(() => {
    let live = true;
    const go = () => { if (live) setXs((v) => v ?? layout()); };
    document.fonts?.load(`400 ${FONT}px Michroma`).then(go, go) ?? go();
    const t = setTimeout(go, 500);   // slow fonts: lay out with what is there
    return () => { live = false; clearTimeout(t); };
  }, []);

  const leave = () => {
    if (left.current) return;
    left.current = true;
    setLeaving(true);
    const logo = document.querySelector<HTMLElement>(".gl-logo");
    const l = lock.current;
    if (logo && l && !reduced) {
      const a = l.getBoundingClientRect(), b = logo.getBoundingClientRect();
      const s = Math.max(0.06, (b.width * 0.66) / a.width);
      l.style.transform = `translate(${b.left + b.width / 2 - (a.left + a.width / 2)}px, ${b.top + b.height / 2 - (a.top + a.height / 2)}px) scale(${s})`;
    }
    setTimeout(onDone, reduced ? 320 : 950);
  };

  useEffect(() => {
    if (!xs) return;
    const t = setTimeout(leave, reduced ? 1400 : 3600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [xs]);

  useEffect(() => {
    const go = (e: Event) => { if (e.type === "pointerdown") e.preventDefault(); leave(); };
    window.addEventListener("pointerdown", go, true);
    window.addEventListener("keydown", go, true);
    window.addEventListener("wheel", go, { passive: true });
    return () => { window.removeEventListener("pointerdown", go, true); window.removeEventListener("keydown", go, true); window.removeEventListener("wheel", go); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the real cursor: letters rise and glow by distance, a light runs along the outlines under it
  useLayoutEffect(() => {
    const s = svg.current;
    if (!s || !xs || reduced) return;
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
  }, [xs, reduced]);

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
              {!reduced && <animate attributeName="x1" values="-300;1000" dur="1s" begin="2.5s" fill="freeze" />}
              {!reduced && <animate attributeName="x2" values="-60;1240" dur="1s" begin="2.5s" fill="freeze" />}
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
          {xs && WORD.split("").map((ch, i) => {
            const { x, w } = xs[i], top = CY - FONT * 0.76, h = FONT * 0.8;
            return (
              <g key={i} style={{ "--i": i } as CSSProperties}>
                {/* the agent's selection box and its size tag */}
                <g className="mo-in-sel">
                  <rect className="mo-in-box" x={x - 4} y={top - 4} width={w + 8} height={h + 8} style={{ transformOrigin: `${x - 4}px ${top - 4}px` }} />
                  <g className="mo-in-tag" transform={`translate(${x + w / 2 - 26} ${top + h + 12})`}>
                    <rect width={52} height={16} /><text x={26} y={11.5}>{Math.round(w)} × {Math.round(h)}</text>
                  </g>
                </g>
                <g className="mo-in-l" data-cx={x + w / 2}>
                  <text x={x} y={CY} className="mo-in-t">{ch}</text>
                  <text x={x} y={CY} className="mo-in-t mo-in-t--shine">{ch}</text>
                  <text x={x} y={CY} className="mo-in-t mo-in-t--light">{ch}</text>
                </g>
              </g>
            );
          })}
          {/* the agents: one per letter, dragging its box; one rides the oval */}
          {xs && !reduced && WORD.split("").map((_, i) => {
            const { x, w } = xs[i], top = CY - FONT * 0.76, h = FONT * 0.8;
            const side = i % 2 ? 1 : -1;
            const vars = { "--sx": `${x + side * (260 + i * 30)}px`, "--sy": `${i % 3 === 0 ? -140 : H + 120}px`, "--x0": `${x - 4}px`, "--y0": `${top - 4}px`,
              "--x1": `${x + w + 4}px`, "--y1": `${top + h + 4}px`, "--i": i } as CSSProperties;
            return <g key={`c${i}`} className="mo-in-agent" style={vars}><Arrow c={COLORS[i % COLORS.length]} /></g>;
          })}
          {!reduced && <g className="mo-in-agent mo-in-agent--oval"><Arrow c={COLORS[8]} /></g>}
        </svg>
        <div className="mo-intro-tag">Cool fashion · Sketch to factory</div>
      </div>
      <div className="mo-intro-hint">Click to enter</div>
    </div>
  );
}
