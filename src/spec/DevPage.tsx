// /dev/spec: the Spec subchat's standalone page.
// Brief (any garment, any language) + the sketch's parts -> POST /api/spec -> Spec, its one-line summary in
// en/de/es, colour swatches, features, and a diff against mocks/spec.json.
import { useRef, useState } from "react";
import type { PartName, Sketch, Spec } from "../contract";
import { store } from "../store";
import { describeSpecParts, type SummaryPart } from "./describe";
import { requestSpec, type SpecResponse } from "./generate";
import { GARMENT_RULES, PART_NAMES } from "./vocab";
import mockSpec from "../../mocks/spec.json";

type PartsMode = "unknown" | PartName[];
const SHIRT_ALL: PartName[] = ["body", "collar", "sleeve", "cuff", "pocket", "placket"];
const CHIPS: { label: string; brief: string; parts: PartsMode }[] = [
  { label: "Oxford shirt", brief: "Light blue oxford shirt, button-down collar, chest pocket", parts: SHIRT_ALL },
  { label: "Linen shirt", brief: "White linen shirt, mandarin collar, short sleeves", parts: ["body", "collar", "sleeve", "placket"] },
  { label: "Striped shirt", brief: "Striped poplin shirt, spread collar, French cuffs", parts: ["body", "collar", "sleeve", "cuff", "placket"] },
  { label: "Wrap dress", brief: "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves", parts: "unknown" },
  { label: "Trousers", brief: "High-waisted wide-leg trousers in camel wool", parts: "unknown" },
  { label: "Coat", brief: "Black double-breasted wool coat with peak lapels", parts: "unknown" },
  { label: "Hoodie (de)", brief: "Grauer Hoodie mit Kängurutasche und Kordelzug", parts: "unknown" },
  { label: "Vestido (es)", brief: "Vestido largo de lino rojo sin mangas", parts: "unknown" },
  { label: "Summer wedding", brief: "summer wedding, flowy, pastel pink, no sleeves", parts: "unknown" },
  { label: "Jeans", brief: "jeans", parts: "unknown" },
  { label: "Bomber", brief: "Olive bomber jacket with ribbed cuffs", parts: "unknown" },
  { label: "No sleeves vs drawing", brief: "no sleve sleeve black shirt, men. no buttons", parts: ["body", "collar", "sleeve"] },
  { label: "Pocket vs parts", brief: "Light blue oxford shirt, button-down collar, chest pocket", parts: ["body", "collar", "sleeve", "cuff", "placket"] },
];

type Row = { path: string; mock: unknown; got: unknown };
function diff(a: unknown, b: unknown, path = ""): Row[] {
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    return keys.flatMap((k) => diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], path ? `${path}.${k}` : k));
  }
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [{ path, mock: a, got: b }];
}
const show = (v: unknown) => (v === undefined ? "—" : JSON.stringify(v));

const CSS = `
.devspec { --line:#e3e3e0; --muted:#666; --accent:#2457c5; padding:16px; max-width:1180px; margin:0 auto; font-size:14px; }
.devspec h1 { margin:0 0 4px; font-size:22px; }
.devspec .sub { margin:0 0 12px; color:var(--muted); }
.devspec button, .devspec input[type=text] { font:inherit; }
.devspec button { padding:6px 10px; border:1px solid #c9c9c4; border-radius:6px; background:#fff; cursor:pointer; }
.devspec button:hover:not(:disabled) { border-color:var(--accent); }
.devspec button:disabled { opacity:.55; cursor:default; }
.devspec .primary { background:var(--accent); color:#fff; border-color:var(--accent); min-width:150px; }
.devspec :focus-visible { outline:3px solid #f0a020; outline-offset:2px; }
.devspec .chips { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:8px; }
.devspec .row { display:flex; gap:8px; }
.devspec .row input { flex:1; min-width:0; padding:8px 10px; font-size:15px; border:1px solid #c9c9c4; border-radius:6px; }
.devspec fieldset { margin:8px 0; border:1px solid var(--line); border-radius:6px; display:flex; flex-wrap:wrap; gap:4px 12px; align-items:center; }
.devspec fieldset label { white-space:nowrap; }
.devspec .status { min-height:22px; margin:8px 0; color:#555; }
.devspec .alert { background:#fde8e8; color:#a00; padding:8px; border-radius:6px; }
.devspec .warn { background:#fff6dd; color:#7a5a00; padding:8px; border-radius:6px; }
.devspec .summary { font-size:17px; margin:4px 0; }
.devspec .summary small { color:var(--muted); font-size:13px; display:block; }
.devspec .assumed { text-decoration:underline dotted #b07a00; text-decoration-thickness:2px; text-underline-offset:3px; color:#6b4f00; }
.devspec .legend { margin:0 0 6px; font-size:12px; color:var(--muted); }
.devspec .grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; transition:opacity .15s; }
.devspec .grid.loading { opacity:.45; }
.devspec .grid > section { min-width:0; }
.devspec .summary, .devspec [data-testid=features] { overflow-wrap:anywhere; }
.devspec [data-testid=features] code { display:inline-block; }
.devspec pre { background:#fff; border:1px solid var(--line); padding:8px; font-size:12px; overflow:auto; max-height:520px; margin:0; }
.devspec table { border-collapse:collapse; font-size:12px; width:100%; }
.devspec td, .devspec th { padding:2px 6px; text-align:left; border-top:1px solid #eee; vertical-align:top; }
.devspec .sw { display:inline-block; width:14px; height:14px; border-radius:3px; border:1px solid #0003; vertical-align:-2px; margin-right:4px; }
.devspec h3 { margin:10px 0 6px; font-size:14px; }
@media (max-width: 760px) { .devspec .grid { grid-template-columns:1fr; } .devspec .row { flex-direction:column; } .devspec .primary { width:100%; } }
`;

function Summary({ parts }: { parts: SummaryPart[] }) {
  return <>{parts.map((p, i) => (
    <span key={i}>{p.sep}<span className={p.assumed ? "assumed" : undefined} title={p.assumed ? `assumed: ${p.paths.join(", ")}` : undefined}>{p.text}</span></span>
  ))}</>;
}

export function DevSpec() {
  const [brief, setBrief] = useState(CHIPS[0].brief);
  const [parts, setParts] = useState<PartsMode>(CHIPS[0].parts);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<(SpecResponse & { roundTripMs: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const runId = useRef(0);

  async function run(b = brief, p = parts) {
    const id = ++runId.current;
    setBusy(true); setError(null); setSent(false);
    const sketchParts: Sketch["parts"] = p === "unknown" ? {} : Object.fromEntries(p.map((name, i) => [name, [`component-${i + 1}`]]));
    const t0 = performance.now();
    try {
      const r = await requestSpec(b, sketchParts);
      if (id === runId.current) setRes({ ...r, roundTripMs: Math.round(performance.now() - t0) });
    } catch (e) {
      if (id === runId.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === runId.current) setBusy(false);
    }
  }

  const list = parts === "unknown" ? [] : parts;
  const toggle = (p: PartName) => setParts(list.includes(p) ? list.filter((x) => x !== p) : [...list, p]);
  const spec: Spec | undefined = res?.spec;
  const rows = spec ? diff(mockSpec, spec).filter((r) => r.path !== "brief") : [];

  return (
    <div className="devspec">
      <style>{CSS}</style>
      <h1>/dev/spec</h1>
      <p className="sub">Brief + sketch parts → <code>POST /api/spec</code> → <code>Spec</code>. Any garment, any language. <a href="/">Back to app</a></p>

      <div className="chips" role="group" aria-label="Example briefs">
        {CHIPS.map((c) => (
          <button key={c.label} data-chip title={c.brief} disabled={busy}
            onClick={() => { setBrief(c.brief); setParts(c.parts); run(c.brief, c.parts); }}>
            {c.label}
          </button>
        ))}
      </div>

      <form className="row" onSubmit={(e) => { e.preventDefault(); if (brief.trim()) run(); }}>
        <input type="text" aria-label="Brief" value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Describe the garment, in any language" />
        <button className="primary" type="submit" disabled={busy || !brief.trim()} aria-busy={busy}>
          {busy ? "Reading the design…" : "Generate spec"}
        </button>
      </form>

      <fieldset>
        <legend>Parts in the sketch</legend>
        <label><input type="checkbox" checked={parts === "unknown"} onChange={(e) => setParts(e.target.checked ? "unknown" : [])} /> <em>no sketch (unknown)</em></label>
        {PART_NAMES.map((p) => (
          <label key={p} style={{ opacity: parts === "unknown" ? 0.45 : 1 }}>
            <input type="checkbox" disabled={parts === "unknown"} checked={list.includes(p)} onChange={() => toggle(p)} /> {p}
          </label>
        ))}
        {spec && (
          <button type="button" onClick={() => setParts([...GARMENT_RULES[spec.garment].core, ...GARMENT_RULES[spec.garment].optional.filter((p) => p in spec.colors)])}>
            Use this {spec.garment}'s parts
          </button>
        )}
      </fieldset>

      <div className="status" role="status" aria-live="polite" data-testid="timing">
        {busy ? "Reading the design…" : res ? `${res.model} · server ${res.ms} ms · round trip ${res.roundTripMs} ms · attempts ${res.attempts}` : "Pick an example or type a brief."}
      </div>
      {error && <div role="alert" className="alert">{error}</div>}
      {res?.warning && <div role="status" className="warn">{res.warning}</div>}
      {res?.conflicts?.length ? (
        <div role="status" className="warn" data-testid="conflicts">
          {res.conflicts.map((c) => <div key={c.path}>{c.message}</div>)}
        </div>
      ) : null}

      {spec && (
        <div className={`grid${busy ? " loading" : ""}`} aria-busy={busy}>
          <section>
            <p className="summary" data-testid="summary">
              <Summary parts={describeSpecParts(spec)} />
              <small lang="de"><Summary parts={describeSpecParts(spec, "de")} /></small>
              <small lang="es"><Summary parts={describeSpecParts(spec, "es")} /></small>
            </p>
            <p className="legend"><span className="assumed">dotted</span> = assumed, not in the brief
              {spec.assumed?.length ? <> · <code data-testid="assumed">{spec.assumed.join(", ")}</code></> : null}</p>
            <h3>Colours</h3>
            <div>
              {Object.entries(spec.colors).map(([part, hex]) => (
                <span key={part} style={{ marginRight: 12, whiteSpace: "nowrap" }}>
                  <span className="sw" style={{ background: hex }} />{part}{spec.prints[part as PartName] ? ` (${spec.prints[part as PartName]!.type})` : ""}
                </span>
              ))}
            </div>
            <h3>Features</h3>
            <div data-testid="features">
              {Object.keys(spec.features).length ? Object.entries(spec.features).map(([k, v]) => <code key={k} style={{ marginRight: 10 }}>{k}: {v}</code>) : <em>none</em>}
            </div>
            <p>
              <button type="button" onClick={() => { store().setSpec(spec); setSent(true); }}>Send to store</button>
              {sent && <span style={{ marginLeft: 8, color: "#070" }}>Sent.</span>}
            </p>
            <h3>Spec</h3>
            <pre data-testid="spec-json">{JSON.stringify(spec, null, 2)}</pre>
          </section>
          <section>
            <h3>Diff vs mocks/spec.json ({rows.length})</h3>
            <table>
              <thead><tr><th>field</th><th>mock</th><th>got</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.path}>
                    <td><code>{r.path}</code></td>
                    <td style={{ color: "#a00" }}>{show(r.mock)}</td>
                    <td style={{ color: "#070" }}>{show(r.got)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <p style={{ color: "#777" }}>Same as the mock (apart from the brief).</p>}
          </section>
        </div>
      )}
    </div>
  );
}
