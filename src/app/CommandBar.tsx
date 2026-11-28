// PLACEHOLDER. The Brief subchat owns this file and replaces it (text, mic, chips, progress).
import { useState } from "react";
import { runDesign } from "../pipeline";
import { useStore } from "../store";

export function submitText(text: string) {
  return runDesign(text);
}

export function CommandBar() {
  const [text, setText] = useState("");
  const busy = useStore((s) => s.busy);
  const label = busy.sketch ? "Drawing your shirt…" : busy.spec ? "Reading the design…" : "";
  return (
    <form className="command-bar" onSubmit={(e) => { e.preventDefault(); if (text.trim()) submitText(text.trim()); }}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Describe a shirt…" />
      <button type="submit">Send</button>
      <span className="progress">{label}</span>
    </form>
  );
}
