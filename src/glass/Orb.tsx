// The assistant's wireframe orb (Orb.dc.html): idle, listening, thinking, speaking. Used by the orb bar and the
// floating Assistant. Owned by A (Glass UI).
import { useRef } from "react";
import { useStore } from "../store";
import { useOrbRate } from "./motion/motion";
import { useTalk } from "../assistant/conversation";
import { useSpeaker } from "../assistant/speaker";

export type OrbMode = "idle" | "listening" | "thinking" | "speaking";
export function Orb({ mode = "idle", size = 40 }: { mode?: OrbMode; size?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useOrbRate(ref, mode);   // the meridians spin up and down smoothly between states (motion.md)
  return (
    <span ref={ref} className={`gl-orb gl-orb--${mode}`} role="img" aria-label={`Assistant ${mode}`} style={{ width: size, height: size }}>
      {mode === "listening" && <><span className="gl-orb-halo" /><span className="gl-orb-ring" /><span className="gl-orb-ring" /></>}
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden>
        <g className="gl-orb-tilt" fill="none" stroke="currentColor" strokeWidth={size < 24 ? 4 : 2.2}>
          <circle cx="50" cy="50" r="48" />
          <ellipse cx="50" cy="50" rx="48" ry="16" />
          <ellipse cx="50" cy="32" rx="40" ry="11" />
          <ellipse cx="50" cy="68" rx="40" ry="11" />
          <ellipse className="gl-orb-m" cx="50" cy="50" rx="34" ry="48" />
          <ellipse className="gl-orb-m" cx="50" cy="50" rx="17" ry="48" />
          <line x1="50" y1="2" x2="50" y2="98" />
        </g>
      </svg>
    </span>
  );
}

export function useOrbMode(mic: string): OrbMode {
  const phase = useTalk((s) => s.phase);
  const speaking = useSpeaker((s) => s.speaking);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec || s.busy.transcribe);
  if (speaking || phase === "speaking") return "speaking";
  if (mic === "recording" || phase === "listening" || phase === "hearing") return "listening";
  if (busy || phase === "thinking" || mic === "starting") return "thinking";
  return "idle";
}
