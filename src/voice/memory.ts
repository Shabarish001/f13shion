// The edit memory in the browser: the last few turns (what was said, where it landed, what ran, what came of it),
// sent with every command as state.recent (src/voice/router.ts summarize). src/voice/context.ts reads it.
// Recorded by the runner after each plan (src/agent/runner.ts), so typed text, push-to-talk, Talk, Live and a box drawn
// on the sketch all count. A new design starts a fresh memory.
import { create } from "zustand";
import { store, useStore } from "../store";
import { region } from "../region/state";
import type { Call } from "./tools";
import { coarseLook, RECENT_MAX, turnFromCalls, type Turn } from "./context";
import { lookNow } from "../agent/look";

export const useMemory = create<{ turns: Turn[] }>()(() => ({ turns: [] }));
export const recentTurns = (): Turn[] => useMemory.getState().turns;

let watching = false;
function watch() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  useStore.subscribe((s, prev) => { if (s.brief !== prev.brief) useMemory.setState({ turns: [] }); });
}

const pieceName = (id: string) => store().pieces.find((p) => p.id === id)?.name.toLowerCase() ?? id;

/** The graphic a command acted on (by label, else the selected / last placed one), with its spot. */
function graphicNamed(label?: string) {
  const { labels, selected, last } = region();
  const all = store().pieces.flatMap((p) => p.graphics.map((g) => ({ p, g })));
  const hit = (label && all.filter(({ g }) => (labels[g.id] ?? "").toLowerCase().includes(label.toLowerCase())).at(-1))
    || all.find(({ g }) => g.id === selected?.graphicId) || all.find(({ g }) => g.id === last) || all.at(-1);
  if (!hit) return undefined;
  const l = labels[hit.g.id] ?? label ?? "graphic";
  return { pieceId: hit.p.id, label: l, prompt: l, x: hit.g.x, y: hit.g.y, widthCm: hit.g.widthCm };
}

/**
 * Remember one finished plan. `title` is the plan card's title (“text” or “text” · where), `results` the steps' real
 * outcomes. UI-only plans (navigate, describe_screen, say) are not edits and are not remembered.
 */
export function remember(title: string, calls: Call[], results: { name: string; ok: boolean; note?: string; error?: string }[]) {
  watch();
  const m = /^“(.*)”(?:\s·\s(.+))?$/s.exec(title.trim());
  const text = m ? m[1] : title;
  const ok = results.length > 0 && results.every((r) => r.ok);
  const target = calls.find((c) => /_graphic$/.test(c.name) && c.name !== "place_graphic") as { args: { target?: string } } | undefined;
  const turn = turnFromCalls(text, calls, { where: m?.[2], ok, pieceName, lastGraphic: target ? graphicNamed(target.args.target) : undefined });
  if (!turn) return;
  const look = coarseLook(lookNow()) ?? { screen: lookNow().screen };
  turn.look = look;
  // the real spot and size of a graphic just placed (a box gives one; a plain "on the chest" gets the default)
  if (turn.graphic && turn.pieceId && calls.some((c) => c.name === "place_graphic")) {
    const placed = graphicNamed(turn.graphic.label);
    if (placed && placed.pieceId === turn.pieceId) Object.assign(turn.graphic, { x: placed.x, y: placed.y, widthCm: placed.widthCm });
  }
  const notes = results.map((r) => (r.ok ? r.note : `failed: ${r.error ?? ""}`)).filter(Boolean);
  if (notes.length) turn.result = `${turn.result} (${notes.join("; ")})`.slice(0, 240);
  useMemory.setState((s) => ({ turns: [...s.turns, turn].slice(-RECENT_MAX) }));
}
