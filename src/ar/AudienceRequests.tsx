// "Audience requests": while live, what people ask for from their phones, to approve or skip.
import { approve, skip, useAudience } from "./audience";
import { useLive } from "./live";

export function AudienceRequests() {
  const on = useLive((s) => s.on);
  const { waiting, drawing, problem } = useAudience();
  if (!on) return null;
  return (
    <section aria-label="Audience requests" style={box}>
      <strong style={title}>Audience requests{waiting.length ? ` (${waiting.length})` : ""}</strong>
      {!waiting.length && <span style={quiet}>none yet</span>}
      {problem && <span role="alert" style={alert}>{problem}</span>}
      {!!waiting.length && (
        <ul style={list}>
          {waiting.map((r) => (
            <li key={r.id} style={item}>
              <span style={text}>“{r.text}” <span style={quiet}>· {r.zone}</span></span>
              <span style={actions}>
                <button type="button" onClick={() => void approve(r)} disabled={!!drawing} style={yes}>{drawing === r.id ? "Drawing…" : "Approve"}</button>
                <button type="button" onClick={() => skip(r)} disabled={drawing === r.id} style={no}>Skip</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// under the live switch, above the view buttons
const box: React.CSSProperties = { position: "absolute", right: 12, top: 122, width: 200, maxWidth: "calc(100% - 24px)", maxHeight: "calc(100% - 204px)", minHeight: 44, overflowY: "auto", zIndex: 3, display: "flex", flexDirection: "column", gap: 4, padding: "6px 8px", borderRadius: 6, background: "rgba(255,255,255,0.95)", border: "1px solid #c9c4bc", color: "#222", fontSize: 12 };
const title: React.CSSProperties = { fontSize: 12 };
const quiet: React.CSSProperties = { color: "#666" };
const alert: React.CSSProperties = { color: "#8f1d12" };
const list: React.CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 };
const item: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 3, borderTop: "1px solid #eee", paddingTop: 4 };
const text: React.CSSProperties = { overflowWrap: "anywhere" };
const actions: React.CSSProperties = { display: "flex", gap: 6 };
const yes: React.CSSProperties = { padding: "3px 10px", fontSize: 12, borderRadius: 4, border: "1px solid #1d1d22", background: "#1d1d22", color: "#fff", cursor: "pointer" };
const no: React.CSSProperties = { padding: "3px 10px", fontSize: 12, borderRadius: 4, border: "1px solid #c9c4bc", background: "#fff", color: "#222", cursor: "pointer" };
