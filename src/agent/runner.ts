// The co-pilot's runner: one plan of tool calls, executed visibly, the way a person would do it. Used by typed text
// and push-to-talk (src/voice/router.ts routeText), hands-free Talk (/api/talk), and Gemini Live (src/assistant/live.ts).
//
// For each step: switch to the screen that shows its effect (the page dot gets the spotlight first, so the user learns
// where it lives), spotlight the control, glide the ghost cursor to it and press, run the real function (src/agent/ui.ts or the
// store), mark the step done with what changed. One spoken sentence when the plan starts (words.ts planSentence);
// afterwards only results worth hearing (a failure, a finished render/pack/redraw, what's on screen).
//   - Long jobs (render, factory pack) run in the background with a timer; the plan and new commands go on.
//   - Commands that arrive while a plan's foreground steps run are queued, never dropped.
//   - Esc, "stop", the card's ✕ or any manual click on the app cancels after the current step.
//   - "Undo all" reverts the plan: its edits (one history group) and the screen state it changed.
//   - Never claims what didn't happen: every note on the card comes from the step's real outcome.
import type { PartName, Size } from "../contract";
import { store } from "../store";
import { speak, currentLang } from "../assistant/narrator";
import { errorPhrase, phrase } from "../assistant/confirm";
import { dispatch, provideVersions, useEditLog, type LogEntry } from "../voice/router";
import { useVersions } from "../versions/store";
import { describeCall, TOOL_META, type Call, type Screen } from "../voice/tools";
import { agent, patchPlan, patchStep, useAgent, type Plan, type Step } from "./state";
import * as ui from "./ui";
import { resolveGraphic, takeGraphicNote } from "../region/ops";
import { remember } from "../voice/memory";
import { screenFor, SKETCH_NOTICE } from "./stay";
import { skinHint } from "../spec/skins";
import { takeLengthNote } from "../pattern/length";
import { lengthChange, LENGTH_GARMENTS } from "../pattern/lengthText";
import { pickLine as pick, planSentence, stepLabel, STOPPED, NOTHING_TO_UNDO, UNDONE_ALL } from "./words";

// ---- timing of the choreography (ms) ----
const GLIDE = 280, PRESS = 140, AFTER_NAV = 220, LINGER = 900;
const fast = () => (window as unknown as { __agentFast?: boolean }).__agentFast === true;

export interface StepResult { name: string; ok: boolean; note?: string; error?: string; started?: boolean; data?: unknown; tab?: Window | null }
export interface RunOpts {
  source?: Plan["source"];
  /** The plan sentence is already being spoken (Talk mode streamed it with the route). */
  spoken?: string | null;
  /** Gemini Live speaks for itself: say nothing, just act. */
  silent?: boolean;
  routeMs?: number;
  model?: string;
  t0?: number;
  /** Don't leave this screen for steps whose effect it shows too (a 3D comment: the studio has the 3D and the pattern). */
  stayOn?: Screen;
  /** Live: when a background job finishes, tell the model. */
  onBackgroundDone?: (r: StepResult & { step: string }) => void;
}

let seq = 0;
let ctrl: AbortController | null = null;
let undoMark: { planId: number; history: number; ui: ui.UiSnap } | null = null;

export const isAgentBusy = () => agent().busy;
/** Queue a line while a plan is busy (src/brief/submit.ts runs the queue when it is free). */
export function enqueue(text: string) {
  useAgent.setState((s) => ({ queue: [...s.queue, text] }));
}

/** Stop the running plan after its current step. */
export function cancel(_why = "stopped") {
  if (ctrl && !ctrl.signal.aborted) ctrl.abort();
  useAgent.setState({ queue: [] });
}

// ---------- the spotlight and the ghost cursor ----------
const visible = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
};
const first = (sel: string) => [...document.querySelectorAll(sel)].find(visible) ?? null;

/** The element a person would press for this step, on the current screen (null: none to show). */
function controlFor(c: Call): Element | null {
  const a = c.args as Record<string, unknown>;
  const sketchPart = (part: string) => {
    const ids = store().sketch?.parts?.[part as PartName] ?? [];
    const els = ids.map((id) => document.querySelector(`.sk-host svg #${CSS.escape(id)}`)).filter((e): e is Element => !!e && visible(e));
    return els.sort((x, y) => { const p = x.getBoundingClientRect(), q = y.getBoundingClientRect(); return q.width * q.height - p.width * p.height; })[0] ?? null;
  };
  const piece = (id: string) => {
    const p = store().pieces.find((x) => x.id === id);
    return p ? first(`g.pe-piece[aria-label="${CSS.escape(p.name)}"]`) : null;
  };
  switch (c.name) {
    case "navigate": return first(`[data-agent="tab-${a.screen}"]`);
    case "set_size": return first(`[data-agent="size-${a.size}"]`);
    case "set_measurement": return first(`[data-agent="meas-${a.name}"]`);
    case "simulate": return first(`[data-agent="simulate"]`);
    case "shading": return first(`[data-agent="shade-${a.mode}"]`);
    case "avatar": return first(`[data-agent="avatar"]`) ?? first('select[aria-label="Body shown in 3D"]');
    case "compare_size": return first('select[aria-label="Compare with another size"]');
    case "pose": return first('select[aria-label="Pose"]');
    case "render": return first(`[data-agent="render"]`);
    case "open_pack": case "factory_pack": return first(`[data-agent="pack"]`);
    case "undo": return first(`[data-agent="undo"]`);
    case "sketch_view": return first(`.sk-seg[aria-label="View"] button:nth-child(${a.view === "back" ? 2 : 1})`);
    case "recolor": case "set_print":
      return a.part === "all" ? first(".sk-host") ?? first(".gl-3d-body") : sketchPart(String(a.part)) ?? first(".gl-3d-body");
    case "select_part": case "comment": {
      if (ui.screen() === "sketch") return sketchPart(String(a.part));
      const ids = store().pieces.filter((p) => p.pattern === a.part || p.id.startsWith(String(a.part))).map((p) => p.id);
      return ids.map(piece).find(Boolean) ?? sketchPart(String(a.part));
    }
    case "select_piece": case "remove_piece": return piece(String(a.id));
    case "place_graphic":
      // a spot from a drawn box: the box on the sketch (src/region); else the piece
      return (a.x != null ? first(".rg-box.is-working") : null) ?? piece(String(a.pieceId)) ?? first(".sk-host");
    case "resize_graphic": case "move_graphic": case "rotate_graphic": case "remove_graphic": {
      const g = resolveGraphic(a.target as string | undefined)?.g;
      return (g ? first(`.sk-host [data-graphic-id="${CSS.escape(g.id)}"]`) : null) ?? first(".sk-host");
    }
    case "change_design": return first(".sk-host");
    case "compare_versions": case "use_version": return first(`.vr-strip, [aria-label="Versions"]`);
    default: return null;
  }
}

function spotlight(el: Element | null, label: string) {
  if (!el) { useAgent.setState({ spot: null }); return null; }
  const r = el.getBoundingClientRect();
  const pad = 6;
  useAgent.setState({ spot: { x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2, label } });
  return r;
}

/** Spotlight the control, glide the cursor to it and press. */
async function point(el: Element | null, label: string, signal: AbortSignal) {
  const r = spotlight(el, label);
  if (!r) return;
  const x = r.left + Math.min(r.width / 2, 60), y = r.top + Math.min(r.height / 2, 40);
  const c = agent().cursor;
  if (!c.on) {   // the cursor enters from the orb
    const orb = document.querySelector('[data-agent="orb"]')?.getBoundingClientRect();
    useAgent.setState({ cursor: { ...c, x: orb ? orb.left + orb.width / 2 : x, y: orb ? orb.top : y, on: true } });
    await ui.settleFrames(2);
  }
  useAgent.setState((s) => ({ cursor: { ...s.cursor, x, y, on: true } }));
  await ui.sleep(fast() ? 30 : GLIDE, signal);
  useAgent.setState((s) => ({ cursor: { ...s.cursor, press: s.cursor.press + 1 } }));
  await ui.sleep(fast() ? 10 : PRESS, signal);
}

/** After a step: ring what changed (the recoloured part, the resized pattern, the 3D view) for a moment. */
async function showChange(c: Call, label: string, signal: AbortSignal) {
  await ui.settleFrames(2);
  const changed = changedFor(c) ?? controlFor(c);
  if (!changed) return;
  spotlight(changed, `✓ ${label}`);
  await ui.sleep(fast() ? 20 : 450, signal);
}

/** Tools whose result also changes the drawing: applied elsewhere, the sketch updates in the background. */
const SKETCH_TOO = new Set<string>(["recolor", "set_print", "place_graphic", "resize_graphic", "move_graphic", "rotate_graphic", "remove_graphic"]);

/** The area that shows a step's result (null: the control itself is the best place). */
function changedFor(c: Call): Element | null {
  // a print, colour or graphic applied from the pattern or the 3D: ring it there (the sketch follows in the background)
  const scr = ui.screen();
  if (SKETCH_TOO.has(c.name) && scr !== "sketch") return scr === "studio" ? first(".gl-3d-body") : first(".gl-pat-body");
  switch (c.name) {
    case "set_size": case "set_measurement": case "add_piece": case "remove_piece": return first(".gl-pat-body") ?? first(".pe-stage, .pe svg");
    case "simulate": case "shading": case "compare_size": case "avatar": case "pose": return first(".gl-3d-body");
    case "change_design": case "use_version": case "compare_versions": case "sketch_view": return first(".gl-sketch-body") ?? first(".sk-host");
    case "render": return first(".gl-look .rv") ?? first(".gl-photo");
    // the graphic, where it now is (src/region selects it, so its handles show)
    case "place_graphic": case "resize_graphic": case "move_graphic": case "rotate_graphic": return first(".rg-sel");
    default: return null;
  }
}

async function showScreen(s: Screen, signal: AbortSignal) {
  if (ui.screen() === s) return;
  await point(controlFor({ name: "navigate", args: { screen: s } }), `Open ${s}`, signal);
  ui.navigate(s);
  await ui.settleFrames(2);
  await ui.sleep(fast() ? 30 : AFTER_NAV, signal);
}

// ---------- one step ----------
const err = (name: string, error: string): StepResult => ({ name, ok: false, error });

async function act(c: Call, step: Step, plan: Plan, signal: AbortSignal, opts: RunOpts): Promise<StepResult> {
  const s = store();
  const a = c.args as Record<string, any>;
  const name = c.name;
  switch (c.name) {
    case "navigate": ui.navigate(c.args.screen); await ui.settleFrames(2); return { name, ok: true, note: `on ${c.args.screen}` };
    case "select_part": { const e = ui.selectPart(c.args.part); return e ? err(name, e) : { name, ok: true, note: `${store().selectedPieceIds.length} piece(s) lit` }; }
    case "select_piece": { const e = ui.selectPiece(c.args.id); return e ? err(name, e) : { name, ok: true, note: store().pieces.find((p) => p.id === c.args.id)?.name }; }
    case "sketch_view": { const e = ui.sketchView(c.args.view); return e ? err(name, e) : { name, ok: true, note: c.args.view }; }
    case "shading": ui.setShading(c.args.mode); return { name, ok: true, note: c.args.mode };
    case "compare_size": ui.setCompareSize(c.args.size as Size | "none"); return { name, ok: true, note: c.args.size === "none" ? "off" : `${c.args.size} over ${s.measurements.size}` };
    case "avatar": ui.setAvatar(c.args.body); return { name, ok: true, note: c.args.body };
    case "pose": ui.setPose(c.args.pose); return { name, ok: true, note: c.args.pose };
    case "compare_versions": { const e = ui.compareVersions(c.args.a, c.args.b); return e ? err(name, e) : { name, ok: true, note: `V${c.args.a} | V${c.args.b}` }; }
    case "use_version": { const e = ui.useVersion(c.args.n); return e ? err(name, e) : { name, ok: true, note: `V${c.args.n} is live` }; }
    case "describe_screen": { const f = ui.screenFacts(); return { name, ok: true, note: ui.describeScreen(f), data: f }; }
    case "say": case "reply": return { name, ok: true, note: a.message };
    case "simulate": {
      patchStep(plan.id, step.i, { note: c.args.on ? "dropping the cloth…" : undefined });
      const r = await ui.simulate(c.args.on, signal);
      if (!c.args.on) return { name, ok: true, note: "off" };
      if (r.status === "failed") return err(name, "The simulation failed; the 3D shows the static garment.");
      return { name, ok: true, note: r.status === "settled" ? `settled in ${(r.ms / 1000).toFixed(1)} s` : `still ${r.status} after ${(r.ms / 1000).toFixed(0)} s`, data: r };
    }
    case "comment": {
      const e = await ui.addComment(c.args.part, c.args.text, c.args.fx, c.args.fy);
      return e ? err(name, e) : { name, ok: true, note: `pin on the ${c.args.part}, new version drawn` };
    }
    case "open_pack": case "factory_pack": case "render":
      return background(c, step, plan, opts, signal);
    default: {
      // the edit tools: the store, as before (router.dispatch)
      const before = { size: s.measurements.size, m: s.measurements, pieces: s.pieces.length, history: s.history.length, colors: { ...s.spec.colors } };
      store().setError(null);
      const owner = await dispatch(c);
      const e = store().error;
      if (owner) return err(name, `${describeCall(c)} isn't wired yet (${owner}).`);
      if (e) return err(name, e);
      const now = store();
      const note = c.name === "set_size" ? `${before.size} → ${now.measurements.size}`
        : c.name === "set_measurement" ? `${c.args.name} ${(before.m as unknown as Record<string, number>)[c.args.name] ?? "?"} → ${c.args.cm} cm`
        : c.name === "add_piece" || c.name === "remove_piece" ? `${before.pieces} → ${now.pieces.length} pieces`
        : c.name === "undo" ? (before.history === 0 ? "nothing to undo" : "undone")
        : c.name === "recolor" ? recolorNote(c.args, before.colors)
        : c.name === "change_design" ? takeLengthNote() ?? "redrawn"
        // "zebra" with no "print" or "little": the markings, and one line on how to get the animals (src/spec/skins.ts)
        // a change to the print on ("make the print thicker"): what changed, in words
        : c.name === "set_print" && c.args.look?.words ? `${c.args.motif ?? "print"}: ${c.args.look.words}`
        : (c.name === "set_print" && c.args.type === "motif" && c.args.motif ? skinHint(c.args.motif) : null) ?? takeGraphicNote() ?? (c.name === "place_graphic" ? "placed" : undefined);
      return { name, ok: true, note };
    }
  }
}

/** "skirt green", or, when the part already had a similar colour (the green wrap dress asked to go "green"), says so:
 *  the change is real but hard to see, and Live / the plan card should offer a clearly different shade. */
function recolorNote(a: { part: string; color: string; colorName?: string }, was: Record<string, string | undefined>): string {
  const name = a.colorName || a.color;
  const old = a.part === "all" ? Object.values(was).filter(Boolean) as string[] : was[a.part] ? [was[a.part] as string] : [];
  if (old.length && old.every((o) => similarColor(o, a.color)))
    return `${a.part} ${name} (${a.color}); it was already a similar ${name} (${old[0]}), so the change is hard to see. Tell the user and offer a clearly different shade.`;
  return `${a.part} ${name}`;
}

/** Same colour family and brightness: hue within 45 degrees, lightness within 0.2, or both nearly grey and close. */
function similarColor(x: string, y: string): boolean {
  const hsl = (h: string) => {
    const n = parseInt(h.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
    const r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    const hue = d === 0 ? 0 : mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    return { h: (hue + 360) % 360, s: sat, l };
  };
  const a = hsl(x), b = hsl(y);
  if (Math.abs(a.l - b.l) > 0.2) return false;
  if (a.s < 0.15 || b.s < 0.15) return a.s < 0.15 && b.s < 0.15;
  const dh = Math.abs(a.h - b.h);
  return Math.min(dh, 360 - dh) <= 45;
}

/** change_design that is really an exact length change (src/pattern/length.ts): applied on the pattern, no redraw. */
const isLengthEdit = (c: Call) => c.name === "change_design" && lengthChange(c.args.change) != null && LENGTH_GARMENTS.includes(store().spec.garment);

/** Render and the factory pack: start, show a timer, let the plan and new commands go on. */
function background(c: Call, step: Step, plan: Plan, opts: RunOpts, signal: AbortSignal): StepResult {
  const t0 = performance.now();
  patchPlan(plan.id, (p) => ({ background: p.background + 1 }));
  const tick = setInterval(() => patchStep(plan.id, step.i, { elapsed: Math.round((performance.now() - t0) / 1000) }), 500);
  const job = (async (): Promise<StepResult> => {
    if (c.name === "render") {
      try { await store().render(); } catch (e) { return err("render", e instanceof Error ? e.message : String(e)); }
      if (!store().renderImage) return err("render", store().error ?? "The render didn't come back.");
      return { name: "render", ok: true, note: `ready in ${Math.round((performance.now() - t0) / 1000)} s` };
    }
    const lang = String((c.args as { language: string }).language);
    const r = await ui.openPackAndWait(lang, (sec) => patchStep(plan.id, step.i, { elapsed: sec, note: `making the ${lang} pack… ${sec} s` }), signal);
    return r.ok ? { name: c.name, ok: true, note: `ready in ${Math.round(r.ms / 1000)} s (new tab)`, tab: r.tab } : err(c.name, r.error ?? "The pack failed.");
  })();
  void job.then((r) => {
    clearInterval(tick);
    patchStep(plan.id, step.i, { status: r.ok ? "done" : "failed", note: r.ok ? r.note : r.error, ms: Math.round(performance.now() - t0), elapsed: undefined });
    patchPlan(plan.id, (p) => {
      const background = p.background - 1;
      const failed = p.steps.some((x) => x.status === "failed") || !r.ok;
      const open = p.steps.some((x) => x.status === "pending" || x.status === "running");   // its foreground is still going
      return { background, ...(background === 0 && p.status === "running" && !open ? { status: failed ? "failed" : "done", endedAt: performance.now() } : {}) };
    });
    // Show the finished result where it lives (unless a plan is driving the screen right now).
    if (r.ok && !agent().busy) {
      // the studio shows the photo itself (its Real view): stay there
      if (c.name === "render") { if (ui.screen() !== "studio" && ui.screen() !== "pattern") ui.navigate("pattern"); void ui.settleFrames(3).then(() => spotlight(first(".gl-look .rv") ?? first(".gl-photo"), "✓ Photoreal render")); }
      else r.tab?.focus();
    }
    if (!opts.silent) {
      const lang = currentLang();
      const line = !r.ok ? errorPhrase(r.error ?? "", lang)
        : c.name === "render" ? pick(lang, ["Here's the render.", "Hier ist das Rendering.", "Aquí está el renderizado."])
        : phrase({ name: "factory_pack", args: {} }, lang);   // "Factory pack is ready." (the card shows the seconds)
      void speak(line);
    }
    opts.onBackgroundDone?.({ ...r, step: stepLabel(c) });
  });
  return { name: c.name, ok: true, started: true, note: c.name === "render" ? "rendering in the background…" : "opening the pack…" };
}

// ---------- the plan ----------
let queueTail: Promise<unknown> = Promise.resolve();

/** Show the card at once while the plan is being worked out (the router answers in ~0.7 s). Abortable with Esc / ✕. */
export function planning(title: string): { signal: AbortSignal; done: () => void } {
  const id = ++seq;
  const ac = new AbortController();
  ctrl = ac;
  const plan: Plan = { id, title, steps: [], status: "running", sentence: "", background: 0, startedAt: performance.now(), source: "text" };
  useAgent.setState((s) => ({ plans: [...s.plans.filter((p) => p.background > 0), plan].slice(-4), busy: true }));
  const done = () => {
    ac.signal.removeEventListener("abort", done);
    if (ctrl === ac) ctrl = null;
    useAgent.setState((s) => ({ plans: s.plans.filter((p) => p.id !== id), ...(ctrl ? {} : { busy: false }) }));
  };
  ac.signal.addEventListener("abort", done, { once: true });
  return { signal: ac.signal, done };
}

/** Run a plan (serialized so concurrent calls never race on ctrl/undoMark). Resolves when its foreground steps are done. */
export function runPlan(title: string, calls: Call[], opts: RunOpts = {}): Promise<StepResult[]> {
  const run = queueTail.then(() => executePlan(title, calls, opts));
  queueTail = run.catch(() => {});
  return run;
}

async function executePlan(title: string, calls: Call[], opts: RunOpts = {}): Promise<StepResult[]> {
  const t0 = opts.t0 ?? performance.now();
  const lang = currentLang();
  const steps: Step[] = calls.map((call, i) => ({ i, call, label: stepLabel(call), status: "pending" }));
  const sayOnly = calls.length === 1 && (calls[0].name === "say" || calls[0].name === "reply");
  const nothingToUndo = calls.length > 0 && calls.every((c) => c.name === "undo") && store().history.length === 0;
  const sentence = sayOnly ? String((calls[0].args as { message: string }).message)
    : nothingToUndo ? pick(lang, ["Nothing to undo yet.", "Es gibt noch nichts rückgängig zu machen.", "Todavía no hay nada que deshacer."])
    : planSentence(calls, lang);
  const plan: Plan = {
    id: ++seq, title, steps, status: "running", sentence, background: 0, startedAt: performance.now(), source: opts.source ?? "text",
    answer: sayOnly ? { message: String((calls[0].args as { message: string }).message), options: (calls[0].args as { options?: string[] }).options } : undefined,
  };
  // older plans stay on the card only while their background jobs run
  useAgent.setState((s) => ({ plans: [...s.plans.filter((p) => p.background > 0), plan].slice(-4), busy: true }));
  ctrl = new AbortController();
  const signal = ctrl.signal;
  undoMark = { planId: plan.id, history: store().history.length, ui: ui.uiSnap() };

  // One sentence, now (the speech cache makes the demo phrases instant).
  if (!opts.silent && sentence && sentence !== opts.spoken) void speak(sentence);

  const results: StepResult[] = [];
  let appliedMs: number | undefined;
  // The plan's edits are one undo step. An undo step runs outside that group (inside it, it would pop the group's own
  // snapshot and undo nothing), so the group opens at the first other step.
  let grouped = false;
  try {
    for (const step of steps) {
      if (signal.aborted) break;
      const c = step.call;
      patchStep(plan.id, step.i, { status: "running" });
      const started = performance.now();
      try {
        const meta = TOOL_META[c.name];
        if (c.name === "navigate") {
          await point(controlFor(c), step.label, signal);
        } else if (store().brief) {
          // A step goes to the screen that shows its effect, so the user watches it happen; but an edit made on the
          // studio or the pattern stays there (src/agent/stay.ts): the sketch updates behind, with a notice.
          // an exact length change shows on the pattern / 3D, like a measurement, not on the drawing
          const to = screenFor(isLengthEdit(c) ? ({ name: "set_measurement", args: { name: "chest", cm: 1 } } as Call) : c, ui.screen(), opts.stayOn);
          if (to) await showScreen(to, signal);
        }
        if (c.name !== "navigate") await point(controlFor(c), step.label, signal);
        if (signal.aborted) break;
        if (c.name === "undo" && grouped) { store().endStep(); grouped = false; }
        if (c.name !== "undo" && !grouped) { store().beginStep(true); grouped = true; }
        const r = await act(c, step, plan, signal, opts);
        results.push(r);
        if (r.ok && !r.started) await showChange(c, step.label, signal);   // pulse what changed
        if (r.ok && SKETCH_NOTICE.has(c.name) && store().brief && ui.screen() !== "sketch") {
          useAgent.setState({ notice: { text: "Sketch updated", at: Date.now() } });   // no jump: "Sketch updated · View"
        }
        if (meta.kind !== "slow" && meta.kind !== "bg") appliedMs ??= Math.round(performance.now() - t0);
        patchStep(plan.id, step.i, r.started
          ? { status: "running", note: r.note }
          : { status: r.ok ? "done" : "failed", note: r.ok ? r.note : r.error, ms: Math.round(performance.now() - started) });
        if (!r.ok) break;   // a failed step stops the plan: the rest would build on it
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        results.push(err(c.name, msg));
        patchStep(plan.id, step.i, { status: "failed", note: msg });
        break;
      }
    }
  } finally {
    if (grouped) store().endStep();
  }

  const failed = results.find((r) => !r.ok);
  const stopped = signal.aborted && !failed;
  patchPlan(plan.id, (p) => ({
    steps: p.steps.map((x) => (x.status === "pending" ? { ...x, status: "skipped" } : x)),
    status: failed ? "failed" : stopped ? "stopped" : p.background > 0 ? "running" : "done",
    endedAt: p.background > 0 && !failed && !stopped ? undefined : performance.now(),
  }));
  useAgent.setState({ busy: false });
  setTimeout(() => { if (!agent().busy) useAgent.setState((s) => ({ spot: null, cursor: { ...s.cursor, on: false } })); }, fast() ? 50 : LINGER);

  // What is worth saying afterwards: a failure, a stop, a finished slow step, what's on screen, a settled drape.
  if (!opts.silent) {
    const after: string[] = [];
    if (failed) after.push(errorPhrase(failed.error ?? "", lang));
    else if (stopped) after.push(pick(lang, STOPPED));
    else {
      const desc = results.find((r) => r.name === "describe_screen");
      if (desc?.note) after.push(desc.note);
      const sim = results.find((r) => r.name === "simulate" && r.ok && (r.data as { status?: string } | undefined)?.status === "settled");
      if (sim) after.push(pick(lang, ["It's settled.", "Es hat sich gesetzt.", "Ya se asentó."]));
      // placements and part-only prints say exactly what went where ("Two flowers, 10–12 cm, at the bottom left of the skirt")
      const told = results.filter((r) => r.ok && r.note && (r.name === "place_graphic" || (r.name === "set_print" && (/ print on the /.test(r.note) || / for the animals\.$/.test(r.note)))));
      for (const r of told) after.push(r.note!.replace(/[.\s]*$/, "."));
      const slow = results.filter((r) => r.ok && ["change_design", "place_graphic", "comment"].includes(r.name) && !told.includes(r));
      if (slow.length) after.push(pick(lang, ["Done, the new drawing is in.", "Fertig, die neue Zeichnung ist da.", "Listo, el nuevo dibujo está."]));
    }
    if (after.length) void speak(after.join(" "));
  }

  // One entry in the edit log, for the chat, the versions list and /dev/edit (the narrator doesn't speak it).
  const entry: LogEntry & { agent: true; raw: Call[] } = {
    text: title, calls: calls.map(describeCall), routeMs: opts.routeMs, model: opts.model, notWired: [], agent: true, raw: calls,
    appliedMs: appliedMs ?? Math.round(performance.now() - t0), doneMs: Math.round(performance.now() - t0),
    ...(failed ? { error: failed.error } : {}), ...(sayOnly ? { reply: plan.answer?.message } : {}),
  };
  useEditLog.setState((s) => ({ entries: [entry, ...s.entries].slice(0, 50) }));
  // The edit memory (src/voice/memory.ts): what this plan did, for the next follow-up.
  try { remember(title, calls, results); } catch (e) { console.warn("[memory]", e); }
  return results;   // queued lines run next (src/brief/submit.ts watches the queue)
}

/** Revert the newest plan: its edits (one history group) and the screen state it changed. */
export function undoAll(): boolean {
  const p = agent().plans.at(-1);
  if (!p || !undoMark || undoMark.planId !== p.id || agent().busy) return false;
  const s = store();
  let n = 0;
  while (store().history.length > undoMark.history && n < 20) { s.undo(); n++; }
  ui.restoreUi(undoMark.ui);
  patchPlan(p.id, { undone: true });
  void speak(pick(currentLang(), n || p.steps.some((x) => x.status === "done") ? UNDONE_ALL : NOTHING_TO_UNDO));
  undoMark = null;
  return true;
}

// ---------- interrupts: Esc, any manual click on the app ----------
let installed = false;
export function installAgent() {
  if (installed) return;
  installed = true;
  provideVersions(() => ({ current: useVersions.getState().current, count: useVersions.getState().versions.length }));
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && agent().busy) cancel("esc"); }, true);
  window.addEventListener("pointerdown", (e) => {
    if (!e.isTrusted || !agent().busy) return;
    const t = e.target as Element | null;
    if (t?.closest(".ag-card, .gl-head, .gl-orbbar, .gl-reply, .gl-chat-try, .fc, .c3-pop, [data-agent-keep]")) return;   // the card itself, the header, the orb, typing the next command
    cancel("click");
  }, true);
  // test hook (Playwright reads it)
  (window as unknown as { __agent?: unknown }).__agent = { state: () => useAgent.getState(), cancel, undoAll };
}

/** For Live: a short result object per call. */
export const forLive = (r: StepResult) => (r.ok ? { ok: true, ...(r.note ? { result: r.note } : {}), ...(r.started ? { status: "started" } : {}) } : { error: r.error });
