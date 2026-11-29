// The onboarding: seven short slides after the entrance (src/glass/motion/Intro.tsx), before the start page.
// It shows, with real F13 Espresso drawings and real captures of the app, how one vector drawing with named parts
// becomes a pattern, a garment in 3D, an edit and a factory pack. Once per browser (localStorage); the "…" menu
// opens it again. Skip, Esc or a click outside closes it; arrows, a swipe or the button move on.
// Never under automation (navigator.webdriver), with ?onboarding=0 or in the test mode (?nointro): checks see the app
// exactly as before. ?onboarding=1 shows it even when it was seen.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import DOMPurify from "dompurify";
import { reducedMotion } from "../glass/motion/motion";
import oxfordRaw from "./art/oxford.svg?raw";
import labelsRaw from "./art/oxford_labels.svg?raw";
import "./onboarding.css";

const KEY = "f13shion.onboarding.seen";
const OPEN = "f13shion:onboarding";

/** False under automation, with ?onboarding=0 and in the test mode (?nointro): then it never shows, not even from the menu. */
export function onboardingAllowed(): boolean {
  const q = new URLSearchParams(location.search);
  return !navigator.webdriver && q.get("onboarding") !== "0" && !q.has("nointro");
}
function firstVisit(): boolean {
  if (!onboardingAllowed()) return false;
  if (new URLSearchParams(location.search).get("onboarding") === "1") return true;
  try { return !localStorage.getItem(KEY); } catch { return false; }
}
function markSeen() { try { localStorage.setItem(KEY, "1"); } catch { /* private mode: it may show again */ } }
/** Opens the onboarding again (the "…" menu). */
export function openOnboarding() { window.dispatchEvent(new Event(OPEN)); }

const clean = (svg: string) => DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true } });
const OXFORD = clean(oxfordRaw), LABELS = clean(labelsRaw);
/** Each component's name, in order (F13 Espresso writes it as a comment in the group; read before sanitising). */
const PART_NAMES = [...oxfordRaw.matchAll(/data-component-id="\d+">.*?<!--(.*?)-->/g)].map((m) => m[1].trim());

/** An inline SVG, prepared once it is in the page (each slide mounts afresh, so its animations start from zero). */
function Art({ svg, className, prep }: { svg: string; className: string; prep?(s: SVGSVGElement): void | (() => void) }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const s = box.current?.querySelector("svg");
    if (!s) return;
    s.removeAttribute("width"); s.removeAttribute("height");
    s.setAttribute("aria-hidden", "true");
    return prep?.(s) ?? undefined;
  }, [prep]);
  return <div ref={box} className={className} dangerouslySetInnerHTML={{ __html: svg }} />;
}

// ---------- 1 · the brief, and F13 Espresso drawing it ----------
const BRIEF = "Light blue oxford shirt, button-down collar";
function Typed({ text, ms = 34, delay = 250 }: { text: string; ms?: number; delay?: number }) {
  const [n, setN] = useState(() => (reducedMotion() ? text.length : 0));
  useEffect(() => {
    if (reducedMotion()) return;
    let t = window.setTimeout(function tick() { setN((v) => { if (v < text.length) t = window.setTimeout(tick, ms); return Math.min(text.length, v + 1); }); }, delay);
    return () => clearTimeout(t);
  }, [text, ms, delay]);
  return <span className="ob-typed">{text.slice(0, n)}<span className="ob-caret" data-done={n >= text.length || undefined} /></span>;
}
const drawPrep = (s: SVGSVGElement) => {
  s.querySelectorAll("path").forEach((p, i) => { p.setAttribute("pathLength", "1"); p.style.setProperty("--i", String(i)); });
};
function VDraw() {
  return (
    <div className="ob-v ob-v--draw">
      <div className="ob-brief"><span className="ob-brief-dot" aria-hidden /><Typed text={BRIEF} /></div>
      <Art svg={OXFORD} className="ob-art ob-art--draw" prep={drawPrep} />
      <span className="ob-chip ob-chip--late">F13 Espresso · vector</span>
    </div>
  );
}

// ---------- 2 · the parts, with their names, come apart ----------
const NAMED = ["sleeve", "cuff", "collar band", "chest pocket", "shoulder yoke", "button placket"];
const SVGNS = "http://www.w3.org/2000/svg";
function VParts() {
  const [count, setCount] = useState(0);
  const prep = useRef((s: SVGSVGElement) => {
    const vb = s.viewBox.baseVal, cx = vb.x + vb.width / 2, cy = vb.y + vb.height / 2;
    const groups = [...s.querySelectorAll<SVGGElement>("g[data-component-id]")];
    setCount(groups.length);
    const tags = document.createElementNS(SVGNS, "g");
    tags.setAttribute("class", "ob-tags");
    const seen = new Set<string>();
    groups.forEach((g, i) => {
      const name = PART_NAMES[i] ?? "";
      const b = g.getBBox(), gx = b.x + b.width / 2, gy = b.y + b.height / 2;
      const dx = (gx - cx) * 0.26, dy = (gy - cy) * 0.26;
      g.classList.add("ob-part");
      g.style.setProperty("--dx", `${dx.toFixed(1)}px`); g.style.setProperty("--dy", `${dy.toFixed(1)}px`); g.style.setProperty("--i", String(i));
      if (!NAMED.includes(name) || seen.has(name)) return;
      seen.add(name);
      const t = document.createElementNS(SVGNS, "g");
      t.setAttribute("class", "ob-tag");
      t.setAttribute("transform", `translate(${(gx + dx).toFixed(1)} ${(gy + dy).toFixed(1)})`);
      t.style.setProperty("--i", String(seen.size));
      t.innerHTML = `<circle r="5"/><text x="11" y="6">${name}</text>`;
      tags.appendChild(t);
    });
    s.appendChild(tags);
    requestAnimationFrame(() => s.classList.add("is-apart"));
  }).current;
  return (
    <div className="ob-v ob-v--parts">
      <Art svg={OXFORD} className="ob-art ob-art--parts" prep={prep} />
      <span className="ob-chip ob-chip--late">{count ? `${count} named parts` : "named parts"}</span>
    </div>
  );
}

// ---------- 3–5 · real captures of the app ----------
function VShot({ src, alt, chip, children }: { src: string; alt: string; chip: string; children?: ReactNode }) {
  return (
    <div className="ob-v ob-v--shot">
      <figure className="ob-shot"><img src={src} alt={alt} draggable={false} /></figure>
      {children}
      <span className="ob-chip ob-chip--late">{chip}</span>
    </div>
  );
}

// ---------- 5 · the vector and the 3D stay linked (real captures: the collar selected on the drawing and in 3D) ----------
function VLink() {
  return (
    <div className="ob-v ob-v--link">
      <figure className="ob-link-fig ob-link-fig--vec" style={{ aspectRatio: "690 / 565" }}>
        <img src="/onboarding/link-sketch.webp" alt="The vector drawing with the collar selected" draggable={false} />
        <span className="ob-link-ring" style={{ left: "50%", top: "13%" }} aria-hidden />
        <figcaption>vector</figcaption>
      </figure>
      <div className="ob-link-wire" aria-hidden><span>collar</span></div>
      <figure className="ob-link-fig ob-link-fig--3d" style={{ aspectRatio: "420 / 520" }}>
        <img src="/onboarding/link-3d.webp" alt="The same collar lit on the garment in 3D" draggable={false} />
        <span className="ob-link-ring ob-link-ring--late" style={{ left: "45%", top: "24%" }} aria-hidden />
        <figcaption>3D</figcaption>
      </figure>
      <span className="ob-chip ob-chip--late">one part, everywhere</span>
    </div>
  );
}

// ---------- 6 · the same drawing, labelled in the factory's language ----------
// The Turkish labels are F13 Espresso's own (a drawing it made for a factory in Turkey); the others are the same words.
const LANGS: [string, Record<string, string>][] = [
  ["TR", {}],
  ["EN", { "gömlek gövdesi": "shirt body", kol: "sleeve", "arka roba": "back yoke", "göğüs cebi": "chest pocket", yaka: "collar", manşet: "cuff", "kol patı": "sleeve placket", "cep kapağı": "pocket flap", "manşet düğmesi": "cuff button", "manşet düğme iliği": "cuff buttonhole" }],
  ["PT", { "gömlek gövdesi": "corpo da camisa", kol: "manga", "arka roba": "pala traseira", "göğüs cebi": "bolso do peito", yaka: "gola", manşet: "punho", "kol patı": "carcela da manga", "cep kapağı": "pala do bolso", "manşet düğmesi": "botão do punho", "manşet düğme iliği": "casa do punho" }],
  ["ZH", { "gömlek gövdesi": "衣身", kol: "袖子", "arka roba": "后育克", "göğüs cebi": "胸袋", yaka: "领子", manşet: "袖口", "kol patı": "袖衩", "cep kapağı": "袋盖", "manşet düğmesi": "袖口纽扣", "manşet düğme iliği": "袖口扣眼" }],
  ["ES", { "gömlek gövdesi": "cuerpo de camisa", kol: "manga", "arka roba": "canesú trasero", "göğüs cebi": "bolsillo de pecho", yaka: "cuello", manşet: "puño", "kol patı": "aletilla de manga", "cep kapağı": "tapeta de bolsillo", "manşet düğmesi": "botón de puño", "manşet düğme iliği": "ojal de puño" }],
];
function VLangs() {
  const [k, setK] = useState(0);
  const texts = useRef<{ el: SVGTextElement; tr: string }[]>([]);
  const prep = useRef((s: SVGSVGElement) => {
    texts.current = [...s.querySelectorAll<SVGTextElement>("text")].map((el) => ({ el, tr: (el.textContent ?? "").trim() }));
  }).current;
  useEffect(() => {
    const t = window.setInterval(() => setK((v) => (v + 1) % LANGS.length), reducedMotion() ? 2600 : 1700);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const words = LANGS[k][1];
    const box = texts.current[0]?.el.ownerSVGElement;
    box?.classList.remove("is-swap"); void box?.getBoundingClientRect(); box?.classList.add("is-swap");
    texts.current.forEach(({ el, tr }) => { el.textContent = words[tr] ?? tr; });
  }, [k]);
  return (
    <div className="ob-v ob-v--langs">
      <Art svg={LABELS} className="ob-art ob-art--langs" prep={prep} />
      <div className="ob-langs" aria-label="Label language">
        {LANGS.map(([code], j) => <span key={code} data-on={j === k || undefined}>{code}</span>)}
      </div>
    </div>
  );
}

interface Slide { eyebrow: string; title: string; line: string; visual: () => ReactNode }
const SLIDES: Slide[] = [
  { eyebrow: "01 · F13 Espresso draws", title: "Built on F13 Espresso.", line: "Say a garment. F13 Espresso draws it as a vector, and everything in f13shion starts from that drawing.", visual: () => <VDraw /> },
  { eyebrow: "02 · F13 names the parts", title: "Named parts are the key.", line: "Every part arrives with its name. That one capability links the sketch, the pattern and the 3D garment.", visual: () => <VParts /> },
  { eyebrow: "03 · We build the pattern", title: "Its drawing becomes a pattern.", line: "Each named part turns into an exact pattern piece, in cm, sizes XS to XL.",
    visual: () => <VShot src="/onboarding/pattern.webp" alt="The pattern screen: the oxford shirt's pieces in cm" chip="from the named parts · cm" /> },
  { eyebrow: "04 · We sew it in 3D", title: "From vector to 3D.", line: "The pieces are sewn onto a person with cloth physics, each one linked to its part.",
    visual: () => <VShot src="/onboarding/studio.webp" alt="The 3D studio: the shirt on a person, next to its pattern" chip="each piece linked to its part" /> },
  { eyebrow: "05 · For designers", title: "See it worn before cutting fabric.", line: "Vector and 3D stay linked: touch a part in one, it lights up in the other. No physical samples, no pattern rounds.",
    visual: () => <VLink /> },
  { eyebrow: "06 · We edit one part", title: "Change only the collar.", line: "By voice or with a mark: one named part is redrawn, the rest stays identical.",
    visual: () => <VShot src="/onboarding/edit.webp" alt="V1 and V2 side by side: only the collar changed" chip="one named part redrawn" /> },
  { eyebrow: "07 · F13 draws the factory pack", title: "From tech into fashion.", line: "Labels in the factory's language, size charts, costs and schedules: all drawn by F13 Espresso.", visual: () => <VLangs /> },
];

export function Onboarding({ ready }: { ready: boolean }) {
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<"fwd" | "back">("fwd");
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const back = useRef<Element | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const last = i === SLIDES.length - 1;

  useEffect(() => { if (ready && firstVisit()) { markSeen(); setI(0); setOpen(true); } }, [ready]);
  useEffect(() => {
    const show = () => { if (!onboardingAllowed()) return; markSeen(); setI(0); setDir("fwd"); setOpen(true); };
    window.addEventListener(OPEN, show);
    return () => window.removeEventListener(OPEN, show);
  }, []);

  const close = () => setOpen(false);
  const goTo = (n: number) => { if (n < 0 || n >= SLIDES.length) return; setDir(n > i ? "fwd" : "back"); setI(n); };
  const step = (d: 1 | -1) => { if (d > 0 && last) close(); else goTo(i + d); };

  // focus moves in, and back where it was when it closes
  useEffect(() => {
    if (!open) return;
    back.current = document.activeElement;
    next.current?.focus({ preventScroll: true });
    return () => { (back.current as HTMLElement | null)?.focus?.({ preventScroll: true }); };
  }, [open]);

  // keys: Esc closes, arrows move, Tab stays inside. Caught first, so the app's own keys do not fire underneath.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      const k = e.key;
      if (k === "Escape" || k === "ArrowRight" || k === "ArrowLeft" || k === "PageDown" || k === "PageUp") {
        e.preventDefault(); e.stopPropagation();
        if (k === "Escape") close(); else step(k === "ArrowRight" || k === "PageDown" ? 1 : -1);
      } else if (k === "Tab" && card.current) {
        const f = [...card.current.querySelectorAll<HTMLElement>("button:not([disabled])")];
        if (!f.length) return;
        const at = f.indexOf(document.activeElement as HTMLElement);
        const to = e.shiftKey ? (at <= 0 ? f.length - 1 : at - 1) : (at < 0 || at === f.length - 1 ? 0 : at + 1);
        e.preventDefault(); e.stopPropagation(); f[to].focus();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });

  if (!open) return null;
  const s = SLIDES[i];
  return createPortal(
    <div className="ob" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={card} className="ob-card" role="dialog" aria-modal="true" aria-roledescription="carousel" aria-label="How f13shion works"
        onPointerDown={(e) => { swipe.current = { x: e.clientX, y: e.clientY }; }}
        onPointerUp={(e) => {
          const a = swipe.current; swipe.current = null;
          if (!a) return;
          const dx = e.clientX - a.x, dy = e.clientY - a.y;
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) step(dx < 0 ? 1 : -1);
        }}>
        <div className="ob-top">
          <span className="ob-kicker">f13shion × F13 Espresso</span>
          <button type="button" className="ob-skip" onClick={close}>Skip</button>
        </div>
        <div key={i} className="ob-slide" data-dir={dir} aria-roledescription="slide" aria-label={`${i + 1} of ${SLIDES.length}`}>
          <div className="ob-stage">{s.visual()}</div>
          <div className="ob-copy">
            <span className="ob-eyebrow">{s.eyebrow}</span>
            <h2 className="ob-title">{s.title}</h2>
            <p className="ob-line">{s.line}</p>
            {last && <p className="ob-stats"><b>14</b> features run on F13 Espresso · <b>634</b> drawings in 16 hours · <b>8,404</b> named parts · <b>166</b> production charts · <b>5</b> label languages</p>}
          </div>
        </div>
        <div className="ob-foot">
          <div className="ob-dots" role="tablist" aria-label="Slides">
            {SLIDES.map((x, j) => (
              <button key={j} type="button" role="tab" aria-selected={j === i} aria-label={`${j + 1}: ${x.title}`} data-on={j === i || undefined} onClick={() => goTo(j)} />
            ))}
          </div>
          <div className="ob-nav">
            {i > 0 && <button type="button" className="ob-btn" onClick={() => step(-1)} aria-label="Previous">←</button>}
            <button ref={next} type="button" className="ob-btn ob-btn--inv" onClick={() => step(1)}>{last ? "Start designing" : "Next"} <span aria-hidden>→</span></button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
