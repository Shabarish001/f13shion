// The co-pilot's visible state: the plan card, the spotlight ring and the ghost cursor all read this store.
// Kept apart from runner.ts so the narrator and the UI can read it without importing the runner.
import { create } from "zustand";
import type { Call } from "../voice/tools";

export type StepStatus = "pending" | "running" | "done" | "failed" | "skipped";
export interface Step {
  i: number;
  call: Call;
  label: string;
  status: StepStatus;
  /** What changed ("M → L", "settled in 4.1 s") or why it failed. */
  note?: string;
  /** Long jobs: seconds so far (shown as a progress bar that never claims a percentage it doesn't know). */
  elapsed?: number;
  ms?: number;
}
export type PlanStatus = "running" | "done" | "stopped" | "failed";
export interface Plan {
  id: number;
  title: string;
  steps: Step[];
  status: PlanStatus;
  sentence: string;
  /** Background jobs (render, pack) still running for this plan. */
  background: number;
  startedAt: number;
  endedAt?: number;
  /** A say step: the answer, and answer buttons. */
  answer?: { message: string; options?: string[] };
  undone?: boolean;
  source: "text" | "voice" | "live" | "button";
}

export interface Spot { x: number; y: number; w: number; h: number; label: string }
export interface AgentState {
  plans: Plan[];          // newest last; the card shows the newest and any older one still running in the background
  queue: string[];        // commands typed or said while a plan was busy: they run next, in order
  spot: Spot | null;
  cursor: { x: number; y: number; on: boolean; press: number };
  /** A plan's foreground steps are running (input is queued, never dropped). */
  busy: boolean;
  /** "Sketch updated": a change made from the pattern or the 3D redrew the sketch in the background (View goes there). */
  notice: { text: string; at: number } | null;
}

export const useAgent = create<AgentState>()(() => ({
  plans: [], queue: [], spot: null, cursor: { x: 0, y: 0, on: false, press: 0 }, busy: false, notice: null,
}));

export const agent = () => useAgent.getState();
export const latestPlan = () => agent().plans.at(-1) ?? null;
export function patchPlan(id: number, p: Partial<Plan> | ((pl: Plan) => Partial<Plan>)) {
  useAgent.setState((s) => ({ plans: s.plans.map((pl) => (pl.id === id ? { ...pl, ...(typeof p === "function" ? p(pl) : p) } : pl)) }));
}
export function patchStep(id: number, i: number, p: Partial<Step>) {
  patchPlan(id, (pl) => ({ steps: pl.steps.map((st) => (st.i === i ? { ...st, ...p } : st)) }));
}
