// One toast per command: what was heard or typed, and what the router chose ("recolor · sleeve red").
// Mounts itself on first use, so the main app needs no wiring.
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { create } from "zustand";
import "./voice.css";

export type ToastState = "working" | "done" | "error" | "info";
export interface Toast {
  id: number; title: string; detail: string; state: ToastState; ms?: number;
  action?: { label: string; run: () => void };   // one button, e.g. "Undo last change"
}

interface Toasts {
  toasts: Toast[];
  show(t: Omit<Toast, "id">): number;
  update(id: number, t: Partial<Omit<Toast, "id">>): void;
  dismiss(id: number): void;
}

let nextId = 1;
export const useToasts = create<Toasts>()((set) => ({
  toasts: [],
  show: (t) => {
    const id = nextId++;
    set((s) => ({ toasts: [...s.toasts, { ...t, id }].slice(-4) }));
    return id;
  },
  update: (id, t) => set((s) => ({ toasts: s.toasts.map((x) => (x.id === id ? { ...x, ...t } : x)) })),
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
}));

const LIFE: Record<ToastState, number> = { working: 0, done: 4000, info: 7000, error: 8000 };

function ToastItem({ t }: { t: Toast }) {
  const dismiss = useToasts((s) => s.dismiss);
  useEffect(() => {
    const life = LIFE[t.state];
    if (!life) return;
    const h = setTimeout(() => dismiss(t.id), life);
    return () => clearTimeout(h);
  }, [t.state, t.id, dismiss]);
  return (
    <div className={`edit-toast edit-toast--${t.state}`} role={t.state === "error" ? "alert" : "status"}>
      <div className="edit-toast-title">{t.title}</div>
      <div className="edit-toast-detail">
        {t.state === "working" && <span className="edit-spinner" aria-hidden="true" />}
        {t.detail}
        {t.ms != null && <span className="edit-toast-ms"> · {t.ms < 1000 ? `${t.ms} ms` : `${(t.ms / 1000).toFixed(1)} s`}</span>}
      </div>
      {t.action && (
        <button type="button" className="edit-toast-action" onClick={() => { t.action!.run(); dismiss(t.id); }}>
          {t.action.label}
        </button>
      )}
      <button type="button" className="edit-toast-x" aria-label="Dismiss" onClick={() => dismiss(t.id)}>×</button>
    </div>
  );
}

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div className="edit-toasts" aria-live="polite">
      {toasts.map((t) => <ToastItem key={t.id} t={t} />)}
    </div>
  );
}

let mounted = false;
function mount() {
  if (mounted || typeof document === "undefined") return;
  mounted = true;
  const el = document.createElement("div");
  el.id = "edit-toasts-root";
  document.body.appendChild(el);
  createRoot(el).render(<Toaster />);
}

export const toast = {
  show: (t: Omit<Toast, "id">) => { mount(); return useToasts.getState().show(t); },
  update: (id: number, t: Partial<Omit<Toast, "id">>) => useToasts.getState().update(id, t),
};
