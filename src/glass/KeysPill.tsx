// Header pill: do the F13 and Gemini keys really work right now? (server/liveCheck.ts makes a tiny real call to each
// at start and every 5 minutes.) Green when both work, amber in demo mode without network (the cache still works),
// red when a key is missing or rejected. Click to check again.
import { useEffect, useState } from "react";
import { useStore } from "../store";
import "./keys.css";

type KeyState = "ok" | "missing" | "rejected" | "unreachable" | "error" | "checking";
interface Health { cacheOnly?: boolean; live?: { espresso: KeyState; gemini: KeyState; detail?: Record<string, string>; draws?: { failStreak: number; lastFailCode: number | null; lastFailAt: string | null } } }

const WORD: Record<KeyState, string> = {
  ok: "ok", missing: "no key", rejected: "key rejected", unreachable: "offline", error: "error", checking: "checking…",
};

export function KeysPill() {
  const [h, setH] = useState<Health | null>(null);
  const [down, setDown] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try { setH(await (await fetch("/api/health")).json()); setDown(false); } catch { setDown(true); }
  };
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {   // poll faster while the first check runs
    if (h?.live?.espresso !== "checking" && h?.live?.gemini !== "checking") return;
    const t = setTimeout(() => void load(), 2000);
    return () => clearTimeout(t);
  }, [h]);
  // After every drawing, ask again: a real F13 failure turns the pill amber at once, not 30 s later.
  const drawing = useStore((s) => s.busy.sketch);
  useEffect(() => { if (!drawing) void load(); }, [drawing]);
  const recheck = async () => {
    setBusy(true);
    try { await fetch("/api/health/check", { method: "POST" }); await load(); } finally { setBusy(false); }
  };

  if (down) return <span className="gl-keys gl-keys--bad" role="status" title="The app server is not answering">Server offline</span>;
  const f = h?.live?.espresso ?? "checking";
  const g = h?.live?.gemini ?? "checking";
  const demo = Boolean(h?.cacheOnly);
  const failing = !demo && f === "ok" && (h?.live?.draws?.failStreak ?? 0) >= 2;   // the key works but drawings fail
  const tone = failing ? "warn" : f === "ok" && g === "ok" ? "ok"
    : f === "checking" || g === "checking" ? "wait"
    : f === "missing" || f === "rejected" || g === "missing" || g === "rejected" ? (demo ? "warn" : "bad")
    : demo ? "warn" : "bad";
  // Short on purpose (the header is tight): the full story is in the tooltip.
  const text = failing ? "F13 failing" : f === "ok" && g === "ok" ? "Live"
    : demo ? "Demo cache"
    : f === "rejected" ? "F13 key rejected"
    : g === "rejected" ? "Gemini key rejected"
    : f === "missing" ? "No F13 key"
    : g === "missing" ? "No Gemini key"
    : f === "checking" || g === "checking" ? "Checking…"
    : f === g ? `Offline` : `F13 ${WORD[f]} · Gemini ${WORD[g]}`;
  const title = [
    `F13: ${f}${h?.live?.detail?.espresso ? ` (${h.live.detail.espresso})` : ""}`,
    `Gemini: ${g}${h?.live?.detail?.gemini ? ` (${h.live.detail.gemini})` : ""}`,
    f === "rejected" ? "The F13 key is expired or wrong: get a new one." : "",
    failing ? `The last ${h!.live!.draws!.failStreak} drawings failed (F13 answered ${h!.live!.draws!.lastFailCode}). Demo mode (CACHE_ONLY=1) still works.` : "",
    demo ? "Demo mode: saved drawings and answers only." : "",
    "Click to check again.",
  ].filter(Boolean).join("\n");
  return (
    <button type="button" className={`gl-keys gl-keys--${tone}`} onClick={recheck} disabled={busy} title={title} aria-label={`Service status: ${text}. F13 ${WORD[f]}, Gemini ${WORD[g]}. Check again`}>
      <span className="gl-keys-dot" aria-hidden="true" />{busy ? "Checking…" : text}
    </button>
  );
}
