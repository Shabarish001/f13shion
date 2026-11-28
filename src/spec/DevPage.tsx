// /dev/spec: the Spec subchat's standalone page. Brief + parts picker -> POST /api/spec -> JSON, diffed against mocks/spec.json.
import { useState } from "react";
import type { PartName, Sketch } from "../contract";
import { store } from "../store";
import { requestSpec, type SpecResponse } from "./generate";
import { PART_NAMES } from "./schema";
import mockSpec from "../../mocks/spec.json";

const CHIPS: { brief: string; parts: PartName[] }[] = [
  { brief: "Light blue oxford shirt, button-down collar, chest pocket", parts: ["body", "collar", "sleeve", "cuff", "pocket", "placket"] },
  { brief: "White linen shirt, mandarin collar, short sleeves", parts: ["body", "collar", "sleeve", "placket"] },
  { brief: "Striped poplin shirt, spread collar, French cuffs", parts: ["body", "collar", "sleeve", "cuff", "placket"] },
];

type Row = { path: string; mock: unknown; got: unknown };
function diff(a: unknown, b: unknown, path = ""): Row[] {
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    return keys.flatMap((k) => diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], path ? `${path}.${k}` : k));
  }
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [{ path, mock: a, got: b }];
}
const show = (v: unknown) => (v === undefined ? "—" : JSON.stringify(v));

export function DevSpec() {
  const [brief, setBrief] = useState(CHIPS[0].brief);
  const [parts, setParts] = useState<Set<PartName>>(new Set(CHIPS[0].parts));
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<(SpecResponse & { roundTripMs: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(b = brief, p = parts) {
    setBusy(true); setError(null);
    const sketchParts: Sketch["parts"] = Object.fromEntries([...p].map((name) => [name, [`component-${name}`]]));
    const t0 = performance.now();
    try {
      const r = await requestSpec(b, sketchParts);
      setRes({ ...r, roundTripMs: Math.round(performance.now() - t0) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (p: PartName) => setParts((s) => { const n = new Set(s); n.has(p) ? n.delete(p) : n.add(p); return n; });
  const rows = res ? diff(mockSpec, res.spec).filter((r) => r.path !== "brief") : [];

  return (
    <div style={{ padding: 16, maxWidth: 1100, margin: "0 auto", fontSize: 14 }}>
      <h1 style={{ margin: "0 0 4px" }}>/dev/spec</h1>
      <p style={{ margin: "0 0 12px", color: "#666" }}>Brief + sketch parts → <code>POST /api/spec</code> → <code>Spec</code>. <a href="/">Back to app</a></p>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        {CHIPS.map((c) => (
          <button key={c.brief} data-chip disabled={busy}
            onClick={() => { const p = new Set(c.parts); setBrief(c.brief); setParts(p); run(c.brief, p); }}>
            {c.brief}
          </button>
        ))}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); run(); }} style={{ display: "flex", gap: 8 }}>
        <input aria-label="brief" value={brief} onChange={(e) => setBrief(e.target.value)} style={{ flex: 1, padding: 8, fontSize: 15 }} />
        <button type="submit" disabled={busy || !brief.trim()}>{busy ? "Reading the design…" : "Generate spec"}</button>
      </form>

      <fieldset style={{ margin: "8px 0", border: "1px solid #ddd", borderRadius: 6 }}>
        <legend>Parts in the sketch</legend>
        {PART_NAMES.map((p) => (
          <label key={p} style={{ marginRight: 12 }}>
            <input type="checkbox" checked={parts.has(p)} onChange={() => toggle(p)} /> {p}
          </label>
        ))}
      </fieldset>

      {error && <div role="alert" style={{ background: "#fde8e8", color: "#a00", padding: 8, borderRadius: 6 }}>{error}</div>}
      {res?.warning && <div role="status" style={{ background: "#fff6dd", color: "#7a5a00", padding: 8, borderRadius: 6 }}>{res.warning}</div>}

      {res && (
        <>
          <p data-testid="timing" style={{ color: "#555" }}>
            {res.model} · server {res.ms} ms · round trip {res.roundTripMs} ms · attempts {res.attempts}
            {" "}<button onClick={() => store().setSpec(res.spec)}>Send to store</button>
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <section>
              <h3>Spec</h3>
              <pre data-testid="spec-json" style={{ background: "#fff", border: "1px solid #e3e3e0", padding: 8, fontSize: 12, overflow: "auto" }}>
                {JSON.stringify(res.spec, null, 2)}
              </pre>
            </section>
            <section>
              <h3>Diff vs mocks/spec.json ({rows.length})</h3>
              <table style={{ borderCollapse: "collapse", fontSize: 12, width: "100%" }}>
                <thead><tr><th align="left">field</th><th align="left">mock</th><th align="left">got</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.path} style={{ borderTop: "1px solid #eee" }}>
                      <td style={{ padding: "2px 6px" }}><code>{r.path}</code></td>
                      <td style={{ padding: "2px 6px", color: "#a00" }}>{show(r.mock)}</td>
                      <td style={{ padding: "2px 6px", color: "#070" }}>{show(r.got)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 && <p style={{ color: "#777" }}>Same as the mock (apart from the brief).</p>}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
