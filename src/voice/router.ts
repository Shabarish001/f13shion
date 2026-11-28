// The edit loop's router (owned by the Edit loop subchat).
//   routeText(text): the command bar calls this once a design exists. "handled" = it was an edit and has been
//   applied (or answered); "new-design" = it reads as a brand-new garment, so the bar calls runDesign(text).
//   dispatch(call): runs one command on the store. Buttons, voice and typed text all end up here.
import type { Commands, PartName, Size } from "../contract";
import { isStub, store, useStore as useStoreRef } from "../store";
import { setPartPrint } from "../sketch/actions";
import { describeCall, type Call, type CommandState } from "./tools";
import { toast, useToasts } from "./toast";
import { create } from "zustand";

export type RouteResult = "handled" | "new-design";

// ---- log, for /dev/edit and the check script ----
export interface LogEntry {
  text: string; calls: string[]; reply?: string; error?: string;
  routeMs?: number;    // server: model time
  appliedMs?: number;  // text in -> instant commands applied in the store
  doneMs?: number;     // text in -> everything finished (includes F13 for slow commands)
  notWired: string[];  // commands whose owner (B/C) hasn't landed yet: still stubs
  model?: string;
}
export const useEditLog = create<{ entries: LogEntry[] }>()(() => ({ entries: [] }));
const log = (e: LogEntry) => useEditLog.setState((s) => ({ entries: [e, ...s.entries].slice(0, 50) }));

// Undo is so common, and so unambiguous, that it skips the model: instant, offline.
const UNDO_ONLY = /^\s*(undo( that| it| this)?|go back|back|take that back|revert( that)?|rückgängig( machen)?|mach(e)? das rückgängig|zurück|deshacer|deshaz(lo)?|atrás|annuler)\s*[.!]*\s*$/i;

/** Commands that wait on F13 (or another long stage). Instant ones run first, so they show at once. */
const SLOW = new Set<Call["name"]>(["change_design", "place_graphic", "factory_pack", "render"]);
const ORDER = (c: Call) => (c.name === "undo" ? 0 : SLOW.has(c.name) ? 2 : 1);

/** True while a store action is still the Phase-0 stub (B's and C's land later). */
const stubbed = (name: keyof Commands) => isStub(store()[name]);

export function summarize(): CommandState {
  const s = store();
  const { size, ...measurements } = s.measurements;
  return {
    garment: s.spec.garment,
    brief: s.brief || s.spec.brief,
    size,
    measurements,
    parts: Object.keys(s.sketch?.parts ?? {}) as PartName[],
    pieceIds: s.pieces.map((p) => p.id),
    spec: {
      collar: s.spec.collar, pocket: s.spec.pocket, cuff: s.spec.cuff, sleeve: s.spec.sleeve, fit: s.spec.fit,
      fabric: s.spec.fabric, colors: s.spec.colors, prints: Object.keys(s.spec.prints), features: s.spec.features,
    },
    canUndo: s.history.length > 0,
  };
}

function allParts(): PartName[] {
  const s = store();
  const parts = new Set<PartName>(["body", ...(Object.keys(s.sketch?.parts ?? {}) as PartName[]), ...(Object.keys(s.spec.colors) as PartName[])]);
  return [...parts];
}

/** Run one command on the store. Returns the owner's name when the action is still a stub. */
export async function dispatch(c: Call): Promise<string | null> {
  const s = store();
  switch (c.name) {
    case "recolor":
      for (const p of c.args.part === "all" ? allParts() : [c.args.part]) store().recolor(p, c.args.color);
      return null;
    case "set_print":
      for (const p of c.args.part === "all" ? allParts() : [c.args.part]) {
        setPartPrint(p, c.args.type === "none" ? null : c.args.type, store().spec.colors[p] ?? "#ffffff");
      }
      return null;
    case "undo":
      for (let i = 0; i < c.args.steps; i++) store().undo();
      return null;
    case "change_design": await s.change_design(c.args.change); return null;
    case "place_graphic": await s.place_graphic(c.args.prompt, c.args.pieceId); return null;
    case "factory_pack": if (stubbed("factory_pack")) return "Factory pack"; await s.factory_pack(c.args.language); return null;
    case "set_size": if (stubbed("set_size")) return "B"; s.set_size(c.args.size as Size); return null;
    case "set_measurement": if (stubbed("set_measurement")) return "B"; s.set_measurement(c.args.name, c.args.cm); return null;
    case "add_piece": if (stubbed("add_piece")) return "B"; s.add_piece(c.args.type); return null;
    case "remove_piece": if (stubbed("remove_piece")) return "B"; s.remove_piece(c.args.id); return null;
    case "render": if (stubbed("render")) return "C"; await s.render(); return null;
    case "new_design": case "reply": return null;
  }
}

/** Run a list of calls as one undo step, with one toast. Used by routeText and by /dev/edit's buttons. */
export async function runCalls(title: string, calls: Call[], t0 = performance.now(), routeMs?: number, model?: string): Promise<LogEntry> {
  const sorted = [...calls].sort((a, b) => ORDER(a) - ORDER(b));
  const labels = sorted.map(describeCall);
  const entry: LogEntry = { text: title, calls: labels, routeMs, notWired: [], model };
  const slow = sorted.some((c) => SLOW.has(c.name));
  const id = toast.show({ title, detail: labels.join(" + ") + (slow ? " · drawing…" : ""), state: "working" });

  const undos = sorted.filter((c) => c.name === "undo");
  const rest = sorted.filter((c) => c.name !== "undo");
  const historyBefore = store().history.length;
  store().setError(null);

  for (const u of undos) await dispatch(u);
  const undoneNothing = undos.length > 0 && historyBefore === 0;

  store().beginStep(true);
  try {
    for (const c of rest) {
      if (SLOW.has(c.name) && entry.appliedMs == null) entry.appliedMs = Math.round(performance.now() - t0);
      const owner = await dispatch(c);
      if (owner) entry.notWired.push(`${c.name} (${owner})`);
    }
  } finally {
    store().endStep();
  }
  entry.appliedMs ??= Math.round(performance.now() - t0);
  entry.doneMs = Math.round(performance.now() - t0);

  const err = store().error;
  if (err) {
    entry.error = err;
    toast.update(id, { state: "error", detail: `${labels.join(" + ")} · ${err}`, ms: entry.doneMs });
  } else if (undoneNothing && !rest.length) {
    toast.update(id, { state: "info", detail: "Nothing to undo yet." });
  } else if (entry.notWired.length) {
    toast.update(id, { state: "info", detail: `${labels.join(" + ")} · not wired yet: ${entry.notWired.join(", ")}`, ms: entry.appliedMs });
  } else {
    toast.update(id, { state: "done", detail: labels.join(" + "), ms: slow ? entry.doneMs : entry.appliedMs });
  }
  log(entry);
  return entry;
}

export async function routeText(text: string): Promise<RouteResult> {
  const t = text.trim();
  if (!t) return "handled";
  const t0 = performance.now();
  const title = `“${t}”`;

  if (UNDO_ONLY.test(t)) {
    await runCalls(title, [{ name: "undo", args: { steps: 1 } }], t0, 0, "local");
    return "handled";
  }

  // Show progress only if the router is slow to answer (most answers land in ~0.7-1 s).
  let id: number | null = null;
  const pending = setTimeout(() => { id = toast.show({ title, detail: "Working out the edit…", state: "working" }); }, 300);
  const fail = (error: string) => {
    clearTimeout(pending);
    if (id != null) toast.update(id, { state: "error", detail: error });
    else toast.show({ title, detail: error, state: "error" });
    log({ text: title, calls: [], error, notWired: [] });
    return "handled" as const;
  };

  let body: { calls?: Call[]; reply?: string; error?: string; ms?: number; model?: string };
  try {
    const res = await fetch("/api/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: t, state: summarize() }),
    });
    body = await res.json().catch(() => ({}));
    if (!res.ok) return fail(body.error ?? `The command router failed (${res.status}).`);
  } catch {
    return fail("Can't reach the server. Is `npm run dev` running?");
  }
  clearTimeout(pending);

  const calls = body.calls ?? [];
  if (calls.length === 1 && calls[0].name === "new_design") {
    if (id != null) toast.update(id, { state: "done", detail: "new design" });
    log({ text: title, calls: ["new_design"], routeMs: body.ms, notWired: [], model: body.model });
    return "new-design";
  }
  const reply = calls.length === 1 && calls[0].name === "reply" ? calls[0].args.message : !calls.length ? body.reply : undefined;
  if (reply) {
    // A very short transcript that matched nothing is often a mis-heard "undo" ("Rückgängig" -> "Ich gehe nicht"):
    // offer undo as a one-click button rather than guessing.
    const action = t.split(/\s+/).length <= 3 && store().history.length
      ? { label: "Undo last change", run: () => void runCalls("Undo", [{ name: "undo", args: { steps: 1 } }]) }
      : undefined;
    if (id != null) toast.update(id, { state: "info", detail: reply, action });
    else toast.show({ title, detail: reply, state: "info", action });
    log({ text: title, calls: [], reply, routeMs: body.ms, notWired: [], model: body.model });
    return "handled";
  }
  if (id != null) useToasts.getState().dismiss(id); // runCalls shows the command's own toast
  await runCalls(title, calls, t0, body.ms, body.model);
  return "handled";
}

// For the check scripts (src/integration/demo.check.mjs): read the store from Playwright.
if (typeof window !== "undefined") (window as unknown as { __store?: typeof useStoreRef }).__store ??= useStoreRef;
