// While F13 draws a new design, the stage shows the outline of the garment that was asked for (a skirt for a
// skirt, a hoodie for a hoodie), drawn as a dashed sewing line that slowly runs, instead of the previous drawing.
// One outline per garment, front view, in a 200 × 240 box; the first path is the outline, the rest are details.
import type { Garment } from "../contract";

const SHAPES: Record<Garment, string[]> = {
  shirt: [
    "M80 20 L100 30 L120 20 L148 28 L170 42 L188 150 L170 154 L154 80 L154 222 Q100 230 46 222 L46 80 L30 154 L12 150 L30 42 L52 28 Z",
    "M80 20 L90 44 L100 30 L110 44 L120 20", "M100 30 L100 225", "M15 136 L33 140 M185 136 L167 140",
  ],
  blouse: [
    "M82 22 L100 32 L118 22 L146 30 L166 46 L180 140 L164 144 L150 84 Q146 140 156 214 Q100 222 44 214 Q54 140 50 84 L36 144 L20 140 L34 46 L54 30 Z",
    "M82 22 L92 40 L100 32 L108 40 L118 22", "M100 32 L100 218",
  ],
  "t-shirt": [
    "M78 22 Q100 36 122 22 L156 34 L184 70 L162 86 L150 72 L150 222 L50 222 L50 72 L38 86 L16 70 L44 34 Z",
    "M83 27 Q100 42 117 27",
  ],
  hoodie: [
    "M70 30 Q72 4 100 4 Q128 4 130 30 L156 40 L176 60 L190 168 L170 172 L154 92 L154 214 L46 214 L46 92 L30 172 L10 168 L24 60 L44 40 Z",
    "M80 34 Q84 14 100 14 Q116 14 120 34 Q100 44 80 34", "M66 158 L134 158 L144 194 L56 194 Z", "M46 202 L154 202",
    "M94 40 L92 64 M106 40 L108 64",
  ],
  jacket: [
    "M78 20 L100 26 L122 20 L152 30 L172 46 L188 164 L168 168 L154 84 L156 210 L44 210 L46 84 L32 168 L12 164 L28 46 L48 30 Z",
    "M78 20 L74 46 L86 52 L100 112 L114 52 L126 46 L122 20", "M100 112 L100 210", "M60 162 L84 162 M116 162 L140 162",
  ],
  coat: [
    "M78 16 L100 22 L122 16 L152 26 L172 42 L188 168 L168 172 L154 82 L162 236 L38 236 L46 82 L32 172 L12 168 L28 42 L48 26 Z",
    "M78 16 L72 44 L86 50 L100 118 L114 50 L128 44 L122 16", "M100 118 L100 236", "M49 128 L151 128",
  ],
  dress: [
    "M82 16 Q100 30 118 16 L136 20 L144 40 L136 70 Q132 92 124 100 Q150 170 168 232 Q100 240 32 232 Q50 170 76 100 Q68 92 64 70 L56 40 L64 20 Z",
    "M82 16 L100 44 L118 16", "M76 100 Q100 106 124 100",
  ],
  skirt: [
    "M60 30 L140 30 L142 46 Q160 140 176 214 Q100 224 24 214 Q40 140 58 46 Z",
    "M58 46 L142 46", "M84 60 L72 216 M116 60 L128 216",
  ],
  trousers: [
    "M56 14 L144 14 L148 30 L158 228 L112 228 L102 96 L98 96 L88 228 L42 228 L52 30 Z",
    "M52 30 L148 30", "M100 30 L100 70",
  ],
  shorts: [
    "M52 50 L148 50 L152 66 L166 156 L114 164 L102 116 L98 116 L86 164 L34 156 L48 66 Z",
    "M48 66 L152 66", "M100 66 L100 96",
  ],
  jumpsuit: [
    "M80 10 Q100 24 120 10 L146 18 L164 44 L150 56 L140 46 L142 100 L150 230 L108 230 L102 140 L98 140 L92 230 L50 230 L58 100 L60 46 L50 56 L36 44 L54 18 Z",
    "M80 10 L100 34 L120 10", "M58 100 L142 100",
  ],
};

const NAME: Record<Garment, string> = {
  shirt: "shirt", blouse: "blouse", "t-shirt": "T-shirt", hoodie: "hoodie", jacket: "jacket", coat: "coat",
  dress: "dress", skirt: "skirt", trousers: "trousers", shorts: "shorts", jumpsuit: "jumpsuit",
};

/** The outline of `garment`, with the drawing's progress label under it ("Drawing your skirt… 12 s"). */
export function GarmentGhost({ garment, label }: { garment: Garment; label: string }) {
  const [outline, ...details] = SHAPES[garment] ?? SHAPES.shirt;
  return (
    <div className="sk-ghost" role="status" aria-live="polite">
      <svg viewBox="-4 -4 208 248" aria-hidden="true" focusable="false">
        <path className="sk-ghost-body" d={outline} />
        {details.map((d) => <path key={d} className="sk-ghost-detail" d={d} />)}
        {/* a pen tracing the outline (shown by the Glass motion styles: docs/design/motion.md) */}
        <path className="sk-ghost-trace" d={outline} pathLength={1} />
        {details.map((d) => <path key={`t${d}`} className="sk-ghost-detail sk-ghost-trace" d={d} pathLength={1} />)}
      </svg>
      <span className="sk-spin">{label.replace("your design", `your ${NAME[garment]}`)}</span>
    </div>
  );
}

export const GHOST_CSS = `
.sk-ghost { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; padding: 24px; }
.sk-ghost svg { flex: 0 1 auto; height: min(48vh, 400px); min-height: 0; width: auto; overflow: visible; }
.sk-ghost-body { fill: color-mix(in srgb, var(--accent, #22443a) 5%, transparent); stroke: var(--accent, #22443a); stroke-opacity: .55;
  stroke-width: 1.4; stroke-dasharray: 5 4; stroke-linejoin: round; vector-effect: non-scaling-stroke; animation: sk-stitch 1.6s linear infinite; }
.sk-ghost-detail { fill: none; stroke: var(--accent, #22443a); stroke-opacity: .3; stroke-width: 1; stroke-dasharray: 3 3;
  stroke-linecap: round; vector-effect: non-scaling-stroke; }
.sk-ghost-trace { display: none; }
@keyframes sk-stitch { to { stroke-dashoffset: -18; } }
@media (prefers-reduced-motion: reduce) { .sk-ghost-body { animation: none; } }
`;
