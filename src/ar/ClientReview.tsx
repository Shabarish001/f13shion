// "Client review": the designer's side of the review room, in the 3D studio (Glass). Like comments on a document:
// what clients asked for (from their phones, or noted down here), approve or skip, and the vote between variants with
// bars that grow as votes arrive. It works with live off too; "Share" shows the QR big, to project.
import { useEffect, useMemo, useRef, useState } from "react";
import { GALLERY_URL } from "./gallery";
import { addNote, addVote, applyWinner, approve, closeVote, skip, startVote, useAudience } from "./audience";
import { setLive, useLive } from "./live";
import { qrSvg } from "./qr";
import "./review.css";

const clock = (at: string) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function ClientReview() {
  const [open, setOpen] = useState(true);
  const [sharing, setSharing] = useState(false);
  const { waiting, viewers, approved, applying, problem } = useAudience();
  const live = useLive((s) => s.on);
  const [note, setNote] = useState("");
  return (
    <section className="cr" aria-label="Client review">
      <header className="cr-head">
        <button type="button" className="cr-title" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span aria-hidden>{open ? "▾" : "▸"}</span>
          <span><b>Client review</b>
            <small role="status">{live ? `${viewers} ${viewers === 1 ? "client" : "clients"} viewing` : "live off"}{!open && waiting.length ? ` · ${waiting.length} waiting` : ""}</small></span>
        </button>
        <button type="button" className="gl-btn gl-btn--sm" onClick={() => setSharing(true)}>Share</button>
      </header>
      {open && (
        <div className="cr-body">
          {problem && <p className="cr-problem" role="alert">{problem}</p>}
          <h3 className="gl-label">Requests{waiting.length ? ` (${waiting.length})` : ""}{approved ? ` · ${approved} approved` : ""}</h3>
          {waiting.length ? (
            <ul className="cr-list">
              {waiting.map((r) => (
                <li key={r.id}>
                  <div className="cr-meta gl-mono"><span>{r.from === "phone" ? "FROM A PHONE" : "CLIENT NOTE"}</span><time dateTime={r.at}>{clock(r.at)}</time></div>
                  <p>“{r.text}”</p>
                  <div className="cr-actions">
                    <button type="button" className="gl-btn gl-btn--sm gl-btn--inv" disabled={!!applying} onClick={() => void approve(r)}>{applying === r.id ? "Applying…" : "Approve"}</button>
                    <button type="button" className="gl-btn gl-btn--sm" disabled={applying === r.id} onClick={() => skip(r)}>Skip</button>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="cr-empty">Nothing waiting.</p>}
          <form className="cr-note" onSubmit={(e) => { e.preventDefault(); addNote(note); setNote(""); }}>
            <label className="gl-label" htmlFor="cr-note">Add client note</label>
            <div>
              <input id="cr-note" value={note} maxLength={60} placeholder="shorter sleeves" onKeyDown={(e) => e.stopPropagation()} onChange={(e) => setNote(e.target.value)} />
              <button type="submit" className="gl-btn gl-btn--sm" disabled={!note.trim()}>Add</button>
            </div>
          </form>
          <VoteBox />
        </div>
      )}
      {sharing && <Share onClose={() => setSharing(false)} />}
    </section>
  );
}

/** 2 or 3 variants written here (or up to 6 sent by another part of the app, with pictures); bars grow as votes arrive. */
function VoteBox() {
  const vote = useAudience((s) => s.vote);
  const applying = useAudience((s) => s.applying);
  const [writing, setWriting] = useState(false);
  const [options, setOptions] = useState(["", "", ""]);
  const ready = options.filter((o) => o.trim()).length >= 2;
  const total = vote?.votes.reduce((a, b) => a + b, 0) ?? 0;
  const best = Math.max(0, ...(vote?.votes ?? []));
  const leaders = vote?.votes.flatMap((n, i) => (n === best && best > 0 ? [i] : [])) ?? [];
  const undecided = !!vote && vote.winner === null;

  return (
    <div className="cr-vote" role="group" aria-label="Vote">
      <h3 className="gl-label">{!vote || writing ? "Vote" : `${vote.open ? "Voting now" : undecided ? "Vote closed" : "Winner applied"} · ${total} ${total === 1 ? "vote" : "votes"}`}</h3>
      {writing ? (
        <form aria-label="New vote" onSubmit={(e) => {
          e.preventDefault();
          if (ready) void startVote(options.map((o) => o.trim()).filter(Boolean)).then((ok) => { if (ok) { setWriting(false); setOptions(["", "", ""]); } });
        }}>
          {["navy stripes", "sunflower print", "a third one (optional)"].map((hint, i) => (
            <input key={hint} aria-label={`Option ${i + 1}`} placeholder={hint} maxLength={60} autoFocus={i === 0} value={options[i]}
              onKeyDown={(e) => e.stopPropagation()} onChange={(e) => setOptions((o) => o.map((v, k) => (k === i ? e.target.value : v)))} />
          ))}
          <div className="cr-actions">
            <button type="submit" className="gl-btn gl-btn--sm gl-btn--inv" disabled={!ready}>Start</button>
            <button type="button" className="gl-btn gl-btn--sm" onClick={() => setWriting(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <>
          {vote && (
            <ul className="cr-options">
              {vote.options.map((option, i) => (
                <li key={i} className={vote.winner === i ? "won" : ""}>
                  {option.image && <img src={option.image} alt="" />}
                  <div className="cr-bar">
                    <i style={{ transform: `scaleX(${total ? vote.votes[i] / total : 0})` }} />
                    <span>{vote.winner === i ? "✓ " : ""}{option.text}</span>
                    <b>{vote.votes[i]}</b>
                  </div>
                  {vote.open && <button type="button" className="gl-btn gl-btn--sm" aria-label={`Add a vote for ${option.text}`} title="Count a vote given to you in person" onClick={() => addVote(i)}>+1</button>}
                  {undecided && leaders.length > 1 && leaders.includes(i) && <button type="button" className="gl-btn gl-btn--sm gl-btn--inv" disabled={!!applying} onClick={() => void applyWinner(i)}>Apply</button>}
                </li>
              ))}
            </ul>
          )}
          {undecided && leaders.length > 1 && <p className="cr-empty">A tie: pick one.</p>}
          <div className="cr-actions">
            {vote && undecided && leaders.length < 2 && (
              <button type="button" className="gl-btn gl-btn--sm gl-btn--inv" disabled={!!applying || !leaders.length} onClick={() => void applyWinner(leaders[0])}>{applying === vote.id ? "Applying…" : "Apply winner"}</button>
            )}
            {vote?.open
              ? <button type="button" className="gl-btn gl-btn--sm" disabled={!!applying} onClick={closeVote}>Close vote</button>
              : <button type="button" className="gl-btn gl-btn--sm" disabled={!!applying} onClick={() => setWriting(true)}>{vote ? "New vote" : "Start a vote"}</button>}
          </div>
        </>
      )}
    </div>
  );
}

/** The QR as big as the screen allows, for the people in the room. */
function Share({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const live = useLive((s) => s.on);
  const status = useLive((s) => s.status);
  const viewers = useAudience((s) => s.viewers);
  const svg = useMemo(() => qrSvg(GALLERY_URL).replace(/ width="\d+" height="\d+"/, ' width="100%" height="100%" aria-hidden="true"'), []);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={dialog} className="cr-share" aria-labelledby="cr-share-title" onClose={onClose}
      onClick={(e) => { if (e.target === dialog.current) dialog.current.close(); }}>
      <div>
        <h2 id="cr-share-title">Review this design</h2>
        <div className="cr-qr" role="img" aria-label={`QR code for ${GALLERY_URL}`} dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="gl-mono">{GALLERY_URL.replace("https://", "")}</p>
        <p role="status">{!live ? "Live is off: phones see the published collection."
          : status === "on-air" ? `On air · ${viewers} ${viewers === 1 ? "client" : "clients"} viewing`
          : status === "no-relay" ? "Start «npm run live», then phones see this design." : "Going live…"}</p>
        <div className="cr-actions">
          {!live && <button type="button" className="gl-btn gl-btn--inv" onClick={() => setLive(true)}>Go live</button>}
          <button type="button" className="gl-btn" onClick={() => dialog.current?.close()}>Close</button>
        </div>
      </div>
    </dialog>
  );
}
