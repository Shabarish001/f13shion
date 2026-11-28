// Design panel (A, orchestrator): a simple test surface for Person A. Shows the current design recipe with
// guessed ("assumed") values marked, every detail and colour, and one-click examples for every feature:
// new designs in several languages, voice-style edits, undo, sketch import samples and the factory pack.
import { useEffect, useState } from "react";
import { describeSpecParts } from "../spec/describe";
import { colorName } from "../spec/colors";
import { submitText, newDesign, isBusy, importFile } from "../brief/submit";
import { hasPattern as patternFor } from "../pattern/actions";
import { canDrape } from "../three/sync";
import type { Spec } from "../contract";
import { useStore } from "../store";
import { useConflicts } from "../pipeline";
import handDrawn from "../sketch/samples/hand-drawn-dress.png";
import lineArt from "../sketch/samples/line-art-dress.svg?url";

const LANGS: [string, string][] = [["en", "EN"], ["de", "DE"], ["es", "ES"]];

export const EDITS = [
  "make the sleeves red and size L",
  "Mach den Kragen schwarz",
  "put a bee on the chest",
  "make it maxi length",
  "add stripes in navy",
  "undo that",
  "Fabrikpaket auf Türkisch",
];

export const DESIGNS = [
  "Light blue oxford shirt, button-down collar, chest pocket",
  "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves",
  "High-waisted wide-leg trousers in camel wool",
  "Black double-breasted wool coat with peak lapels",
  "Grauer Hoodie mit Kängurutasche und Kordelzug",
  "Falda plisada azul marino hasta la rodilla",
  "somethin for a summer weding, flowy, pastel pink, no sleeves",
];

const SAMPLES: [string, string, string][] = [
  ["Hand-drawn dress (PNG)", handDrawn, "image/png"],
  ["Line-art dress (SVG)", lineArt, "image/svg+xml"],
];

const label = (k: string) => k.replace(/_/g, " ");
declare const __APP_COMMIT__: string;

function useHealth() {
  const [h, setH] = useState<{ cacheOnly?: boolean; commit?: string; keys?: Record<string, boolean> } | null>(null);
  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then(setH).catch(() => setH(null));
  }, []);
  return h;
}

function Details({ spec }: { spec: Spec }) {
  const assumed = new Set(spec.assumed ?? []);
  const rows: [string, string, string][] = [
    ["garment", spec.garment, "garment"],
    ["fabric", spec.fabric, "fabric"],
    ["fit", spec.fit, "fit"],
  ];
  const shirtish: (keyof Spec)[] = ["collar", "sleeve", "cuff", "pocket"];
  for (const k of shirtish) if (spec[k] !== "none") rows.push([k, String(spec[k]), k]);
  for (const [k, v] of Object.entries(spec.features)) rows.push([label(k), v, `features.${k}`]);
  return (
    <dl className="dp-details">
      {rows.map(([k, v, path]) => (
        <div key={path} className={assumed.has(path) ? "assumed" : ""}>
          <dt>{k}</dt>
          <dd>{v}{assumed.has(path) && <span className="dp-tag" title="Not in your words: the AI chose it. Say it to change it.">assumed</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The brief and the drawing disagree: say so, and that the recipe follows the brief. */
export function Conflicts() {
  const list = useConflicts((c) => c.list);
  if (!list.length) return null;
  return (
    <ul className="dp-conflicts" aria-label="Brief and drawing disagree">
      {list.map((c) => <li key={c.path}>{c.message}</li>)}
    </ul>
  );
}

export function DesignPanel() {
  const spec = useStore((s) => s.spec);
  const brief = useStore((s) => s.brief);
  const steps = useStore((s) => (s as unknown as { history?: unknown[] }).history?.length ?? 0);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec || s.busy.transcribe);
  const [lang, setLang] = useState("en");
  const health = useHealth();
  const parts = describeSpecParts(spec, lang);
  const assumed = new Set(spec.assumed ?? []);
  const hasPattern = patternFor(spec);
  const drapes = useStore((s) => canDrape(s.spec, s.pieces));

  const run = (text: string) => { if (!isBusy()) void submitText(text); };
  const importSample = async (name: string, url: string, type: string) => {
    if (isBusy()) return;
    const blob = await (await fetch(url)).blob();
    await importFile(new File([blob], name.includes("SVG") ? "line-art-dress.svg" : "hand-drawn-dress.png", { type }));
  };

  return (
    <div className="dp">
      <div className="dp-status">
        {health?.cacheOnly ? <span className="dp-pill demo" title="CACHE_ONLY=1: only cached drawings work">Demo mode</span>
          : <span className="dp-pill live">Live</span>}
        {health?.commit && __APP_COMMIT__ !== "unknown" && health.commit !== "unknown" && health.commit !== __APP_COMMIT__ && (
          <span className="dp-pill stale" title={`Page ${__APP_COMMIT__}, server ${health.commit}`}>
            Old server running: restart npm run dev
          </span>
        )}
        {health && health.keys?.gemini === false && (
          <span className="dp-pill demo" title="Put GEMINI_API_KEY in .env and restart npm run dev">No Gemini key: voice, recipe and edits are off</span>
        )}
        <span className="dp-pill">{steps} undo step{steps === 1 ? "" : "s"}</span>
        <span className="dp-pill" title="Sewing pattern (B) and 3D drape (C) for this garment">
          Pattern {hasPattern ? "ready" : "coming soon"}, 3D {drapes ? "ready" : "coming soon"}
        </span>
      </div>

      {brief ? (
        <>
          <div className="dp-summary-head">
            <h3>Recipe</h3>
            <div className="dp-langs" role="group" aria-label="Summary language">
              {LANGS.map(([c, n]) => (
                <button key={c} type="button" aria-pressed={lang === c} onClick={() => setLang(c)}>{n}</button>
              ))}
            </div>
          </div>
          <p className="dp-summary">
            {parts.map((p, i) => (
              <span key={i}>{p.sep}<span className={p.assumed ? "assumed" : ""} title={p.assumed ? "assumed" : undefined}>{p.text}</span></span>
            ))}
          </p>
          <p className="dp-brief">“{brief}”</p>
          <Conflicts />
          <Details spec={spec} />
          <h3>Colours</h3>
          <ul className="dp-colors">
            {Object.entries(spec.colors).map(([part, hex]) => (
              <li key={part} className={assumed.has(`colors.${part}`) ? "assumed" : ""}>
                <span className="dp-swatch" style={{ background: hex }} />
                {label(part)} <small>{colorName(hex!, "en")}{spec.prints[part as keyof Spec["prints"]] ? ` · ${spec.prints[part as keyof Spec["prints"]]!.type}` : ""}</small>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="dp-empty">Type or say a garment below, pick a design, or drop a sketch.</p>
      )}

      <h3>Try a design</h3>
      <div className="dp-chips">
        {DESIGNS.map((d) => <button key={d} type="button" disabled={busy} onClick={() => { if (!isBusy()) void newDesign(d); }}>{d}</button>)}
      </div>

      <h3>Try an edit <small>or say it</small></h3>
      <div className="dp-chips">
        {EDITS.map((d) => <button key={d} type="button" disabled={busy || !brief} onClick={() => run(d)}>{d}</button>)}
      </div>

      <h3>Try an import</h3>
      <div className="dp-chips">
        {SAMPLES.map(([n, url, type]) => (
          <button key={n} type="button" disabled={busy} onClick={() => void importSample(n, url, type)}>{n}</button>
        ))}
      </div>
    </div>
  );
}
