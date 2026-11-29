// A small text field in the docked orb bar, so the co-pilot takes typed commands on every screen (the sketch screen
// has the chat's reply box). Enter sends; while a plan runs the line is queued, never dropped.
import { useState } from "react";
import { submitText } from "../brief/submit";

export function AskBox() {
  const [text, setText] = useState("");
  return (
    <form className="ag-ask" onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (!t) return; setText(""); void submitText(t); }}>
      <label htmlFor="gl-ask" className="sr-only">Tell the co-pilot</label>
      <input id="gl-ask" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type: “size L and show me in 3D”…" autoComplete="off" />
    </form>
  );
}
