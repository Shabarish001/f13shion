// The edit loop's router (owned by the Edit loop subchat; the co-pilot runs through it).
//   routeText(text): the command bar calls this once a design exists. "handled" = the plan was started (src/agent/runner
//   shows and runs it) or answered; "new-design" = it reads as a brand-new garment, so the bar calls runDesign(text).
//   It resolves once the plan's foreground steps are done; long jobs (render, factory pack) go on in the background.
//   dispatch(call): runs one edit command on the store. The runner, /dev/edit's buttons and runCalls end up here.
import type { Commands, CoreMeasurement, PartName, Size } from "../contract";
import { isStub, store, useStore as useStoreRef } from "../store";
import { setPartPrint } from "../sketch/actions";
import { putF13Print } from "../pattern/printTile";
import { bodyOf } from "../pattern/engine";
import { describeCall, fabricOnlyPlan, motifPrintPlan, type Call, type CommandState, type Screen } from "./tools";
import { edits, usePatternEdits } from "../pattern/edits";
import { planning, runPlan } from "../agent/runner";
import { agent } from "../agent/state";
import { usePhysics } from "../three/physics";
import { useView3D } from "../three/viewOptions";
import { useSketchUi } from "../sketch/state";
import { toast } from "./toast";
import { create } from "zustand";
import { recentTurns } from "./memory";
import { skinFix } from "../spec/skins";
import { lookNow } from "../agent/look";
import { applyLengthChange } from "../pattern/length";
import { keepExactLength } from "../pattern/lengthText";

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

const SCREEN_OF: Record<string, Screen> = { "/": "start", "/sketch": "sketch", "/pattern": "pattern", "/studio": "studio" };
const currentScreen = (): Screen => (typeof location === "undefined" ? "sketch" : SCREEN_OF[location.pathname.replace(/\/$/, "") || "/"] ?? "start");

export function summarize(): CommandState {
  const s = store();
  const { size, ...raw } = s.measurements;
  const derived = raw.waist == null || raw.hip == null ? bodyOf(raw) : null;
  const measurements = {
    ...raw,
    ...(raw.waist == null && derived ? { waist: Math.round(derived.waist * 10) / 10 } : {}),
    ...(raw.hip == null && derived ? { hip: Math.round(derived.hip * 10) / 10 } : {}),
  };
  return {
    screen: currentScreen(),
    selection: { part: s.selectedPart ?? null, piece: s.selectedPieceId },
    sketchView: useSketchUi.getState().view === "back" ? "back" : "front",
    physics: { on: usePhysics.getState().on, status: usePhysics.getState().status },
    shading: useView3D.getState().fitMap ? "strain" : "fabric",
    versions: versionsSummary(),
    busy: [s.busy.sketch && "sketch", s.busy.spec && "spec", agent().busy && "plan"].filter(Boolean) as string[],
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
    canUndo: s.history.length > 0 || usePatternEdits.getState().past.length > 0,
    // the edit memory: follow-ups ("add flames", "bigger", "on the hem too") resolve against it
    ...(recentTurns().length ? { recent: recentTurns() } : {}),
    // where the user looks and points: "here", "this" and edits that name no place aim there
    look: lookNow(),
    printMotifs: Object.fromEntries(Object.entries(s.spec.prints).filter(([, p]) => p?.type === "f13" && p.motif).map(([k, p]) => [k, p!.motif!])),
  };
}

/** Versions live in src/versions (it imports this file): read them through a provider it doesn't need to know about. */
let versionsSummary: () => { current: number | null; count: number } = () => ({ current: null, count: 0 });
export function provideVersions(fn: typeof versionsSummary) { versionsSummary = fn; }

// ---- local plans: unambiguous navigation and stop phrases skip the model (instant, offline) ----
const NAV: [RegExp, Screen][] = [
  [/\b(pattern|patterns|sewing pattern|schnitt(muster)?|patr[oó]n(es)?|2d)\b/i, "pattern"],
  [/\b(3d|3-d|studio|three d|tres d|drei ?d)\b/i, "studio"],
  [/\b(sketch|drawing|skizze|zeichnung|boceto|dibujo)\b/i, "sketch"],
  [/\b(start|home|start ?page|startseite|inicio)\b/i, "start"],
];
const SHOW = /^\s*(please\s+)?(show( me)?|go( back)? to|open|take me to|switch to|back to|zeig( mir)?|geh( zu(m|r)?)?|öffne|wechsle zu(m|r)?|zur[üu]ck zu(m|r)?|mu[eé]strame|ve a(l)?|abre|vuelve a(l)?|ir a(l)?)\b/i;
const NAV_TAIL = /^\s*(the|a|das|die|den|dem|der|el|la|los|las)?\s*(\S+(\s+\S+)?)\s*(view|screen|page|tab|ansicht|seite|vista|pantalla)?\s*(please|bitte|por favor)?\s*[.!]*\s*$/i;
const SIMULATE = /^\s*(please\s+)?(simulate( it)?|run the (simulation|sim)|drape it|let it (fall|drape)|simulier(e|en)?( es)?|starte die simulation|simula(r|lo)?|ejecuta la simulaci[oó]n)\s*[.!]*\s*$/i;
export const STOP_PLAN = /^\s*(stop|cancel|halt|abort|never mind|nevermind|stopp|abbrechen|halt stopp|para|cancela(r)?|det[eé]n(te)?)\s*[.!]*\s*$/i;

/** A whole sentence that is only "show me X", "simulate", a motif print on a part, or a standalone fabric swap. */
export function localPlan(text: string): Call[] | null {
  const t = text.trim();
  if (SIMULATE.test(t)) return [{ name: "simulate", args: { on: true } }];
  const printPlan = motifPrintPlan(t, { parts: Object.keys(store().sketch?.parts ?? {}) as PartName[] });
  if (printPlan) return skinFix(t, printPlan);   // "zebra print" = the markings, "little zebras" = the animals
  const fabricPlan = fabricOnlyPlan(t);
  if (fabricPlan) return fabricPlan;
  const m = SHOW.exec(t);
  if (!m) return null;
  const rest = t.slice(m[0].length);
  const tail = NAV_TAIL.exec(rest);
  if (!tail) return null;
  const words = rest.replace(/\b(the|me|view|screen|page|tab|please|bitte|por favor|das|die|den|dem|der|el|la|vista|pantalla|ansicht|seite)\b/gi, " ").trim();
  if (words.split(/\s+/).length > 3) return null;
  for (const [re, screen] of NAV) if (re.test(words)) return [{ name: "navigate", args: { screen } }];
  return null;
}

function allParts(): PartName[] {
  const s = store();
  const parts = new Set<PartName>(["body", ...(Object.keys(s.sketch?.parts ?? {}) as PartName[]), ...(Object.keys(s.spec.colors) as PartName[])]);
  return [...parts];
}

/** True (and the store's error set) when `part` isn't on this design: "This shirt has no skirt. Its parts: ...". */
function missingPart(part: PartName | "all"): boolean {
  if (part === "all" || allParts().includes(part)) return false;
  const s = store();
  const have = allParts().filter((p) => p !== "body" || !s.sketch?.parts || "body" in s.sketch.parts);
  s.setError(`This ${s.spec.garment} has no ${part}. Its parts: ${have.join(", ")}.`);
  return true;
}

// ---- hooks for the region tool and the graphic commands (src/region installs them; this file doesn't import it) ----
//   dispatch: the graphic tools (resize/move/rotate/remove_graphic, place_graphic at a drawn spot); undefined = not ours.
//   route: a sentence it plans locally (a drawn box is waiting, or "make the logo bigger"); true = handled.
type Hooks = { dispatch?: (c: Call) => Promise<string | null | undefined>; route?: (text: string, source: "text" | "voice" | "button") => Promise<boolean> };
const hooks: Hooks = {};
export function provideHooks(h: Hooks) { Object.assign(hooks, h); }

/** Undo whichever happened most recently: a pattern hand edit or a store/design step. */
export function undoLatest(): boolean {
  const pSeq = usePatternEdits.getState().past.at(-1)?.seq ?? -1;
  const sSeq = store().history.at(-1)?.seq ?? -1;
  if (pSeq < 0 && sSeq < 0) return false;
  if (pSeq > sSeq) edits().undo();
  else store().undo();
  return true;
}

/** Run one command on the store. Returns the owner's name when the action is still a stub. */
export async function dispatch(c: Call): Promise<string | null> {
  if (hooks.dispatch) { const r = await hooks.dispatch(c); if (r !== undefined) return r; }
  const s = store();
  switch (c.name) {
    case "recolor": {
      // A part this design doesn't have ("the skirt" on a shirt) used to be dropped silently while the step said
      // "done", so the voice confirmed a change that never happened. Say so instead; Live and the chat repeat it.
      if (missingPart(c.args.part)) return null;
      for (const p of c.args.part === "all" ? allParts() : [c.args.part]) store().recolor(p, c.args.color);
      if (c.args.part !== "all" && (store().spec.colors[c.args.part] ?? "").toLowerCase() !== c.args.color.toLowerCase())
        store().setError(`Couldn't recolour the ${c.args.part}.`);
      return null;
    }
    case "set_print":
      if (missingPart(c.args.part)) return null;
      if (c.args.type === "motif") {
        try { await putF13Print(c.args.part === "all" ? "all" : c.args.part, c.args.motif ?? "floral", c.args.look); }   // "all": one tile on every fabric part
        catch (e) { store().setError(e instanceof Error ? e.message : String(e)); }
        return null;
      }
      for (const p of c.args.part === "all" ? allParts() : [c.args.part]) {
        setPartPrint(p, c.args.type === "none" ? null : c.args.type, store().spec.colors[p] ?? "#ffffff");
      }
      return null;
    case "undo":
      for (let i = 0; i < c.args.steps; i++) undoLatest();
      return null;
    case "change_design":
      // "10 cm shorter" on trousers, a skirt, a dress...: an exact length change on the pattern and 3D (src/pattern/length.ts),
      // not a redraw that may ignore the number
      if (applyLengthChange(c.args.change)) return null;
      await s.change_design(c.args.change); return null;
    case "place_graphic": await s.place_graphic(c.args.prompt, c.args.pieceId ?? ""); return null;
    case "factory_pack": if (stubbed("factory_pack")) return "Factory pack"; await s.factory_pack(c.args.language); return null;
    case "set_size": if (stubbed("set_size")) return "B"; s.set_size(c.args.size as Size); return null;
    case "set_measurement": if (stubbed("set_measurement")) return "B"; s.set_measurement(c.args.name as CoreMeasurement, c.args.cm); return null;
    case "add_piece": if (stubbed("add_piece")) return "B"; s.add_piece(c.args.type); return null;
    case "remove_piece": if (stubbed("remove_piece")) return "B"; s.remove_piece(c.args.id); return null;
    case "render": if (stubbed("render")) return "C"; await s.render(); return null;
    case "open_pack": if (stubbed("factory_pack")) return "Factory pack"; await s.factory_pack(c.args.language); return null;
    default: return null;   // UI tools, say, new_design: the runner (src/agent) handles them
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
  const hadUndoBefore = store().history.length > 0 || usePatternEdits.getState().past.length > 0;
  store().setError(null);

  for (const u of undos) await dispatch(u);
  const undoneNothing = undos.length > 0 && !hadUndoBefore;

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

export async function routeText(text: string, opts: { source?: "text" | "voice" | "button" } = {}): Promise<RouteResult> {
  const t = text.trim();
  if (!t) return "handled";
  const t0 = performance.now();
  const title = `“${t}”`;
  const source = opts.source ?? "text";

  if (UNDO_ONLY.test(t)) {
    await runPlan(title, [{ name: "undo", args: { steps: 1 } }], { source, t0, routeMs: 0, model: "local" });
    return "handled";
  }
  if (hooks.route && await hooks.route(t, source)) return "handled";
  const local = localPlan(t);
  if (local) {
    await runPlan(title, local, { source, t0, routeMs: 0, model: "local" });
    return "handled";
  }

  // The plan card shows "Planning" at once; a toast only for failures.
  const plan = planning(title);
  const fail = (error: string) => {
    plan.done();
    toast.show({ title, detail: error, state: "error" });
    log({ text: title, calls: [], error, notWired: [] });
    return "handled" as const;
  };

  let body: { calls?: Call[]; reply?: string; error?: string; ms?: number; model?: string };
  try {
    const res = await fetch("/api/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: t, state: summarize() }),
      signal: plan.signal,
    });
    body = await res.json().catch(() => ({}));
    if (!res.ok) return fail(body.error ?? `The command router failed (${res.status}).`);
  } catch {
    if (plan.signal.aborted) { plan.done(); return "handled"; }
    return fail("Can't reach the server. Is `npm run dev` running?");
  }
  plan.done();

  const calls = keepExactLength(t, body.calls ?? [], store().spec.garment);
  if (calls.length === 1 && calls[0].name === "new_design") {
    log({ text: title, calls: ["new_design"], routeMs: body.ms, notWired: [], model: body.model });
    return "new-design";
  }
  if (!calls.length) {
    const message = body.reply || "Sorry, I didn't catch that.";
    await runPlan(title, [{ name: "say", args: { message } }], { source, t0, routeMs: body.ms, model: body.model });
    return "handled";
  }
  // A very short transcript that matched only an answer is often a mis-heard "undo": offer it as a button.
  if (calls.length === 1 && calls[0].name === "say" && t.split(/\s+/).length <= 3 && store().history.length && !calls[0].args.options?.length) {
    calls[0] = { ...calls[0], args: { ...calls[0].args, options: ["Undo"] } };
  }
  await runPlan(title, calls, { source, t0, routeMs: body.ms, model: body.model });
  return "handled";
}

// For the check scripts (src/integration/demo.check.mjs): read the store from Playwright.
if (typeof window !== "undefined") (window as unknown as { __store?: typeof useStoreRef }).__store ??= useStoreRef;
