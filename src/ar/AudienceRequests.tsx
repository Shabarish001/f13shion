// While live, the review room: a vote between 2 or 3 variants, and the changes people ask for from their phones,
// to approve or skip.
import { useState } from "react";
import { applyWinner, approve, closeVote, skip, startVote, useAudience } from "./audience";
import { useLive } from "./live";

export function AudienceRequests() {
  const on = useLive((s) => s.on);
  const { waiting, applying, problem, approved, votes } = useAudience();
  if (!on) return null;
  return (
    <section aria-label="Audience requests" style={box}>
      <span style={quiet}>Approved: {approved} · Votes: {votes}</span>
      {problem && <span role="alert" style={alert}>{problem}</span>}
      <VoteBox />
      <strong style={title}>Audience requests{waiting.length ? ` (${waiting.length})` : ""}</strong>
      {!waiting.length && <span style={quiet}>none yet</span>}
      {!!waiting.length && (
        <ul style={list}>
          {waiting.map((r) => (
            <li key={r.id} style={item}>
              <span style={text}>“{r.text}”</span>
              <span style={actions}>
                <button type="button" onClick={() => void approve(r)} disabled={!!applying} style={look(yes, !!applying)}>{applying === r.id ? "Applying…" : "Approve"}</button>
                <button type="button" onClick={() => skip(r)} disabled={applying === r.id} style={look(no, applying === r.id)}>Skip</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "Start a vote": the designer writes 2 or 3 variants, the phones vote, "Apply winner" puts it on the garment. */
function VoteBox() {
  const vote = useAudience((s) => s.vote);
  const applying = useAudience((s) => s.applying);
  const [writing, setWriting] = useState(false);
  const [options, setOptions] = useState(["", "", ""]);
  const ready = options.filter((o) => o.trim()).length >= 2;

  if (writing) return (
    <form aria-label="New vote" style={group} onSubmit={(e) => {
      e.preventDefault();
      if (ready) void startVote(options.map((o) => o.trim()).filter(Boolean)).then((started) => { if (started) { setWriting(false); setOptions(["", "", ""]); } });
    }}>
      {["navy stripes", "sunflower print", "a third one (optional)"].map((hint, i) => (
        <input key={hint} aria-label={`Option ${i + 1}`} placeholder={hint} maxLength={60} value={options[i]} autoFocus={i === 0} style={field}
          onKeyDown={(e) => e.stopPropagation()}
          onChange={(e) => setOptions((o) => o.map((v, k) => (k === i ? e.target.value : v)))} />
      ))}
      <span style={actions}>
        <button type="submit" disabled={!ready} style={look(yes, !ready)}>Start</button>
        <button type="button" onClick={() => setWriting(false)} style={no}>Cancel</button>
      </span>
    </form>
  );

  const total = vote?.votes.reduce((a, b) => a + b, 0) ?? 0;
  const best = Math.max(0, ...(vote?.votes ?? []));
  const leaders = vote?.votes.flatMap((n, i) => (n === best && best > 0 ? [i] : [])) ?? [];
  const undecided = !!vote && vote.winner === null;
  const busy = !!applying;
  return (
    <div role="group" aria-label="Vote" style={group}>
      {vote && (
        <>
          <strong style={title}>{vote.open ? "Voting now" : vote.winner === null ? "Vote closed" : "Winner applied"} · {total} {total === 1 ? "vote" : "votes"}</strong>
          {vote.options.map((option, i) => (
            <div key={i} style={row}>
              <span style={{ ...bar, width: `${total ? (100 * vote.votes[i]) / total : 0}%` }} />
              <span style={rowText}>{vote.winner === i ? "✓ " : ""}{option}</span>
              <span style={count}>{vote.votes[i]}</span>
              {undecided && leaders.length > 1 && leaders.includes(i) && <button type="button" onClick={() => void applyWinner(i)} disabled={busy} style={{ ...look(yes, busy), position: "relative" }}>Apply</button>}
            </div>
          ))}
          {undecided && leaders.length > 1 && <span style={quiet}>A tie: pick one.</span>}
        </>
      )}
      <span style={actions}>
        {vote && undecided && leaders.length < 2 && (
          <button type="button" onClick={() => void applyWinner(leaders[0])} disabled={busy || !leaders.length} style={look(yes, busy || !leaders.length)}>{applying === vote.id ? "Applying…" : "Apply winner"}</button>
        )}
        {vote?.open
          ? <button type="button" onClick={closeVote} disabled={busy} style={look(no, busy)}>Close vote</button>
          : <button type="button" onClick={() => setWriting(true)} disabled={busy} style={look(no, busy)}>{vote ? "New vote" : "Start a vote"}</button>}
      </span>
    </div>
  );
}

// under the live switch, above the view buttons
const box: React.CSSProperties = { position: "absolute", right: 12, top: 122, width: 200, maxWidth: "calc(100% - 24px)", maxHeight: "calc(100% - 204px)", minHeight: 44, overflowY: "auto", zIndex: 3, display: "flex", flexDirection: "column", gap: 4, padding: "6px 8px", borderRadius: 6, background: "rgba(255,255,255,0.95)", border: "1px solid #c9c4bc", color: "#222", fontSize: 12 };
const title: React.CSSProperties = { fontSize: 12 };
const quiet: React.CSSProperties = { color: "#666" };
const alert: React.CSSProperties = { color: "#8f1d12", overflowWrap: "anywhere" };
const group: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4, margin: 0, padding: "4px 0 6px", borderBottom: "1px solid #ddd8d0" };
const field: React.CSSProperties = { width: "100%", boxSizing: "border-box", padding: "3px 6px", fontSize: 12, borderRadius: 4, border: "1px solid #c9c4bc" };
const row: React.CSSProperties = { position: "relative", display: "flex", alignItems: "center", gap: 6, padding: "2px 4px", borderRadius: 4, background: "#f1eee8", overflow: "hidden" };
const bar: React.CSSProperties = { position: "absolute", left: 0, top: 0, bottom: 0, background: "#cfd9f7", transition: "width .4s ease-out" };
const rowText: React.CSSProperties = { position: "relative", flex: 1, overflowWrap: "anywhere" };
const count: React.CSSProperties = { position: "relative", fontWeight: 700, fontVariantNumeric: "tabular-nums" };
const list: React.CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 };
const item: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 3, borderTop: "1px solid #eee", paddingTop: 4 };
const text: React.CSSProperties = { overflowWrap: "anywhere" };
const actions: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 6 };
const yes: React.CSSProperties = { padding: "3px 10px", fontSize: 12, borderRadius: 4, border: "1px solid #1d1d22", background: "#1d1d22", color: "#fff", cursor: "pointer" };
const no: React.CSSProperties = { padding: "3px 10px", fontSize: 12, borderRadius: 4, border: "1px solid #c9c4bc", background: "#fff", color: "#222", cursor: "pointer" };
const look = (style: React.CSSProperties, off: boolean): React.CSSProperties => (off ? { ...style, opacity: 0.45, cursor: "default" } : style);
