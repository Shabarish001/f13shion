// The 3D comment pins and the comment box, over the studio's 3D view (mounted by the studio screen).
// Portalled to document.body: .gl's backdrop filters break position: fixed. Pins follow the cloth every frame.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../store";
import { current3D } from "../three/Shirt3D";
import { closeDraft, deleteComment, resolveComment, screenOf, setCommentMode, submitDraft, useC3, type Comment3D } from "./comments3dState";
import "./floating.css";

const KIND: Record<string, string> = { measure: "measurement", graphic: "graphic", recolor: "colour", comment: "comment → new version", design: "redraw" };

/** The studio toolbar's Comment toggle. */
export function CommentToggle() {
  const mode = useC3((s) => s.mode);
  useEffect(() => () => setCommentMode(false), []);   // leaving the studio ends comment mode
  return (
    <button type="button" className="gl-btn" data-agent="comment-3d" aria-pressed={mode} aria-label="Comment on the 3D garment"
      title="Click the garment, then say what should change there (C)" onClick={() => setCommentMode()}>COMMENT</button>
  );
}

function Draft() {
  const draft = useC3((s) => s.draft);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setText(""); if (draft) setTimeout(() => input.current?.focus(), 0); }, [draft?.cx, draft?.cy]);
  if (!draft) return null;
  const left = Math.min(Math.max(8, draft.cx + 14), innerWidth - 308), top = Math.min(Math.max(8, draft.cy - 20), innerHeight - 120);
  return (
    <>
      <span className="c3-pin c3-pin--draft" style={{ transform: `translate(${draft.cx}px, ${draft.cy}px)` }} aria-hidden>+</span>
      <form className="c3-pop" style={{ left, top }} onSubmit={(e) => { e.preventDefault(); void submitDraft(text); }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); closeDraft(); } }}>
        <div className="c3-pop-h"><span className="c3-kicker">3D comment</span> {draft.where}</div>
        <input ref={input} id="c3-text" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off"
          placeholder="make this longer · put the logo here · …" aria-label={`Comment on the ${draft.where}`} />
        <div className="c3-pop-f">
          <button type="button" onClick={closeDraft}>Cancel</button>
          <button type="submit" className="c3-go" disabled={!text.trim()}>Send</button>
        </div>
      </form>
    </>
  );
}

function PinCard({ c, at, onLeave, onEnter }: { c: Comment3D; at: { x: number; y: number }; onLeave(): void; onEnter(): void }) {
  const left = Math.min(Math.max(8, at.x + 16), innerWidth - 288), top = Math.min(Math.max(8, at.y - 12), innerHeight - 140);
  return (
    <div className="c3-card" role="dialog" aria-label={`Comment ${c.n}`} style={{ left, top }} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <div className="c3-pop-h"><span className="c3-kicker">{c.n} · {c.where}</span>{c.kind && <span className="c3-kind">{KIND[c.kind]}</span>}</div>
      <p className="c3-text">{c.text}</p>
      <p className={`c3-note c3-note--${c.status}`}>{c.status === "working" ? "◐ working…" : c.status === "failed" ? `✕ ${c.note ?? "didn't work"}` : `✓ ${c.note ?? "done"}`}</p>
      <div className="c3-pop-f">
        <button type="button" onClick={() => resolveComment(c.n, !c.resolved)}>{c.resolved ? "Reopen" : "Resolve"}</button>
        <button type="button" onClick={() => deleteComment(c.n)}>Delete</button>
      </div>
    </div>
  );
}

/** Pins that ride on the cloth, the hover card, the comment box. */
export function Comments3D() {
  const items = useC3((s) => s.items);
  const mode = useC3((s) => s.mode);
  const brief = useStore((s) => s.brief);
  const shown = items.filter((c) => c.brief === brief);
  const refs = useRef(new Map<number, HTMLButtonElement>());
  const at = useRef(new Map<number, { x: number; y: number }>());
  const [hover, setHover] = useState<number | null>(null);
  const leave = useRef<number>(0);
  useEffect(() => {
    let raf = 0, frame = 0;
    const behind = new Map<number, boolean>();
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const view = current3D();
      const occl = frame++ % 8 === 0;   // the occlusion ray every few frames
      for (const c of useC3.getState().items) {
        const el = refs.current.get(c.n);
        if (!el) continue;
        const p = view ? screenOf(view, c, occl) : null;
        if (!p) { el.style.display = "none"; continue; }
        if (occl) behind.set(c.n, p.behind);
        el.style.display = "";
        el.style.transform = `translate(${p.x}px, ${p.y}px)`;
        el.classList.toggle("is-behind", !!behind.get(c.n));
        at.current.set(c.n, p);
      }
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => {
    document.body.classList.toggle("c3-on", mode);
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      if (e.key === "c" && !e.metaKey && !e.ctrlKey) setCommentMode();
      if (e.key === "Escape" && useC3.getState().mode) { closeDraft(); setCommentMode(false); }
    };
    addEventListener("keydown", key);
    return () => { removeEventListener("keydown", key); document.body.classList.remove("c3-on"); };
  }, [mode]);
  const open = shown.find((c) => c.n === hover);
  const hold = () => clearTimeout(leave.current);
  const drop = () => { leave.current = window.setTimeout(() => setHover(null), 220); };
  return createPortal(
    <div className="c3-layer">
      {shown.map((c) => (
        <button key={c.n} type="button" ref={(e) => { if (e) refs.current.set(c.n, e); else refs.current.delete(c.n); }}
          className={`c3-pin c3-pin--${c.status}${c.resolved ? " c3-pin--resolved" : ""}`} data-pin={c.n} aria-label={`Comment ${c.n}: ${c.text}`}
          onMouseEnter={() => { hold(); setHover(c.n); }} onMouseLeave={drop} onFocus={() => setHover(c.n)} onClick={() => setHover(c.n)}>
          {c.status === "working" ? "◐" : c.n}
        </button>
      ))}
      {open && at.current.get(open.n) && <PinCard c={open} at={at.current.get(open.n)!} onEnter={hold} onLeave={drop} />}
      <Draft />
    </div>,
    document.body,
  );
}
