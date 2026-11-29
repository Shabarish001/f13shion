// The entrance (docs/design/motion.md): on the first visit of a browser session, an oval is drawn by a pen, the
// F13SHION letters are traced one after the other and light up, then the lockup flies into the header logo.
// Near the cursor the letters rise and a light runs along their outlines. A click, a key or the wheel enters at once.
// Not under automation (checks, recordings) unless the URL has ?intro.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { reducedMotion } from "./motion";
import "./intro.css";

const WORD = "F13SHION";
const FONT = 96, TRACK = 14, W = 1000, H = 360, CY = 212;
const KEY = "f13-intro-seen";

export function shouldShowIntro(): boolean {
  const q = new URLSearchParams(location.search);
  if (q.has("intro")) return true;
  if (q.has("nointro") || navigator.webdriver) return false;
  try { return !sessionStorage.getItem(KEY); } catch { return false; }
}

/** Letter x positions, from the real Michroma advances (centred in the box). */
function layout(): { x: number; w: number }[] {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return WORD.split("").map((_, i) => ({ x: 160 + i * 90, w: 80 }));
  c.font = `400 ${FONT}px Michroma`;
  const ws = WORD.split("").map((ch) => c.measureText(ch).width);
  const total = ws.reduce((a, b) => a + b, 0) + TRACK * (WORD.length - 1);
  let x = (W - total) / 2;
  return ws.map((w) => { const at = x; x += w + TRACK; return { x: at, w }; });
}

export function Intro({ onDone }: { onDone(): void }) {
  const [xs, setXs] = useState<{ x: number; w: number }[] | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [ready, setReady] = useState(false);   // the draw is complete: the hint shows, the timer runs
  const root = useRef<HTMLDivElement>(null);
  const lock = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const reduced = reducedMotion();

  useEffect(() => {
    let live = true;
    const go = () => { if (live) setXs(layout()); };
    document.fonts?.load(`400 ${FONT}px Michroma`).then(go, go) ?? go();
    const t = setTimeout(go, 600);   // fonts slow: lay out with what is there
    return () => { live = false; clearTimeout(t); };
  }, []);

  // done drawing after the last letter's trace + fill; then wait a little for the cursor to play
  useEffect(() => {
    if (!xs) return;
    const t1 = setTimeout(() => setReady(true), reduced ? 900 : 2600);
    const t2 = setTimeout(() => leave(), reduced ? 2200 : 6200);
    return () => { clearTimeout(t1); clearTimeout(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [xs]);

  const leave = () => {
    if (leaving) return;
    setLeaving(true);
    try { sessionStorage.setItem(KEY, "1"); } catch { /* private mode */ }
    // fly into the header logo
    const logo = document.querySelector<HTMLElement>(".gl-logo");
    const l = lock.current;
    if (logo && l && !reduced) {
      const a = l.getBoundingClientRect(), b = logo.getBoundingClientRect();
      const s = Math.max(0.08, (b.width * 0.62) / a.width);
      const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
      l.style.transform = `translate(${dx}px, ${dy}px) scale(${s})`;
    }
    setTimeout(onDone, reduced ? 320 : 800);
  };

  // enter at once on a click, a key or the wheel
  useEffect(() => {
    const go = (e: Event) => { if (e.type === "pointerdown") e.preventDefault(); leave(); };
    window.addEventListener("pointerdown", go, true);
    window.addEventListener("keydown", go, true);
    window.addEventListener("wheel", go, { passive: true });
    return () => { window.removeEventListener("pointerdown", go, true); window.removeEventListener("keydown", go, true); window.removeEventListener("wheel", go); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  // the cursor: letters rise and glow by distance, a light runs along the outlines under it
  useLayoutEffect(() => {
    const s = svg.current, r = root.current;
    if (!s || !r || !xs || reduced) return;
    const letters = [...s.querySelectorAll<SVGGElement>(".mo-in-l")];
    const light = s.querySelector<SVGRadialGradientElement>("#mo-in-light");
    let raf = 0, px = -1e4, py = -1e4;
    const frame = () => {
      raf = 0;
      const box = s.getBoundingClientRect(), k = W / box.width;
      const ux = (px - box.left) * k, uy = (py - box.top) * k;
      light?.setAttribute("cx", ux.toFixed(1)); light?.setAttribute("cy", uy.toFixed(1));
      r.style.setProperty("--mx", `${px}px`); r.style.setProperty("--my", `${py}px`);
      for (const g of letters) {
        const cx = Number(g.dataset.cx), d = Math.hypot(ux - cx, uy - CY + FONT * 0.36);
        const near = Math.max(0, 1 - d / 230);
        g.style.setProperty("--near", (near * near * (3 - 2 * near)).toFixed(3));
      }
    };
    const move = (e: PointerEvent) => { px = e.clientX; py = e.clientY; if (!raf) raf = requestAnimationFrame(frame); };
    window.addEventListener("pointermove", move);
    return () => { window.removeEventListener("pointermove", move); cancelAnimationFrame(raf); };
  }, [xs, reduced]);

  return (
    <div ref={root} className={`mo-intro${leaving ? " is-leaving" : ""}${ready ? " is-ready" : ""}${reduced ? " is-reduced" : ""}`}
      role="img" aria-label="f13shion">
      <div className="mo-intro-spot" aria-hidden />
      <div ref={lock} className="mo-intro-lock">
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} aria-hidden>
          <defs>
            <radialGradient id="mo-in-light" gradientUnits="userSpaceOnUse" cx="-999" cy="-999" r="150">
              <stop offset="0" stopColor="#fff" stopOpacity="1" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </radialGradient>
            <filter id="mo-in-glow" x="-30%" y="-60%" width="160%" height="220%">
              <feGaussianBlur stdDeviation="7" result="b" />
              <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>
          {/* the oval: the orb's outline stretched into a badge, with its equator and two meridians */}
          <ellipse className="mo-in-oval" cx={W / 2} cy={H / 2} rx={480} ry={162} pathLength={1} />
          <ellipse className="mo-in-meri" cx={W / 2} cy={H / 2} rx={480} ry={40} pathLength={1} />
          <ellipse className="mo-in-meri mo-in-meri--2" cx={W / 2} cy={H / 2} rx={150} ry={162} pathLength={1} />
          <ellipse className="mo-in-meri mo-in-meri--3" cx={W / 2} cy={H / 2} rx={64} ry={162} pathLength={1} />
          {xs && WORD.split("").map((ch, i) => (
            <g key={i} className="mo-in-l" data-cx={xs[i].x + xs[i].w / 2} style={{ "--i": i } as CSSProperties}>
              <text x={xs[i].x} y={CY} className="mo-in-t">{ch}</text>
              <text x={xs[i].x} y={CY} className="mo-in-t mo-in-t--light">{ch}</text>
            </g>
          ))}
        </svg>
        <div className="mo-intro-tag">Sketch · Pattern · 3D · Factory</div>
      </div>
      <div className="mo-intro-hint">Click to enter</div>
    </div>
  );
}
