// "View on your phone": a QR to the public gallery (the closest published garment, or the whole collection)
// and the current garment as a .glb download. The QR is drawn here; the exporter loads on first use.
import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../store";
import { closestModel, GALLERY_URL, modelUrl } from "./gallery";
import { useLive } from "./live";
import { LiveSwitch } from "./LiveSwitch";
import { AudienceRequests } from "./AudienceRequests";
import { qrSvg } from "./qr";

export function ArButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} style={openButton}>View on your phone</button>
      <LiveSwitch />
      <AudienceRequests />
      {open && <ArDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function ArDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const spec = useStore((s) => s.spec);
  const match = closestModel(spec);
  // while live, the gallery's front page is the garment on stage: that is the QR to show first
  const live = useLive((s) => s.on);
  const [whole, setWhole] = useState(live);
  const [body, setBody] = useState(false);
  const [state, setState] = useState<{ busy: boolean; note: string; error: boolean }>({ busy: false, note: "", error: false });
  const shown = whole ? null : match;
  const url = shown ? modelUrl(shown) : GALLERY_URL;
  const svg = useMemo(() => qrSvg(url), [url]);

  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);

  const download = async () => {
    setState({ busy: true, note: "Preparing the 3D file…", error: false });
    try {
      const { exportCurrentGarment } = await import("./exportGlb");
      const glb = await exportCurrentGarment({ includeBody: body });
      const href = URL.createObjectURL(new Blob([glb], { type: "model/gltf-binary" }));
      const a = document.createElement("a");
      a.href = href;
      a.download = `f13shion-${spec.garment ?? "shirt"}.glb`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
      setState({ busy: false, note: `Saved ${a.download} (${(glb.byteLength / 1e6).toFixed(1)} MB)`, error: false });
    } catch (e) {
      console.warn("[ar] export failed", e);
      setState({ busy: false, note: `Could not make the file: ${e instanceof Error ? e.message : e}`, error: true });
    }
  };

  return (
    <dialog
      ref={dialog}
      className="f13ar"
      aria-labelledby="f13ar-title"
      onClose={onClose}
      onClick={(e) => { if (e.target === dialog.current) dialog.current.close(); }}
      style={box}
    >
      <div style={inner}>
        <div style={head}>
          <h2 id="f13ar-title" style={title}>View on your phone</h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" style={close}>✕</button>
        </div>
        {match && (
          <div role="group" aria-label="What the QR opens" style={tabs}>
            <button type="button" aria-pressed={!whole} onClick={() => setWhole(false)} style={tab(!whole)}>{match.name}</button>
            <button type="button" aria-pressed={whole} onClick={() => setWhole(true)} style={tab(whole)}>{live ? "Live view" : "Whole collection"}</button>
          </div>
        )}
        <div role="img" aria-label={`QR code for ${url}`} style={code} dangerouslySetInnerHTML={{ __html: svg.replace(/ width="\d+" height="\d+"/, ' width="100%" height="100%" aria-hidden="true"') }} />
        <p style={text}>
          {shown ? `Scan to turn the ${shown.name.toLowerCase()} in 3D and see it in your room.`
            : live ? "Scan to watch the garment on stage, live, in 3D and AR." : "Scan to browse the collection in 3D and AR."}
          <br /><small style={small}>{!shown && live ? "It changes on the phones when it changes here." : "From our published collection. Your design as it is now is in the file below."}</small>
        </p>
        <a href={url} target="_blank" rel="noreferrer" style={link}>{url.replace("https://", "")}</a>
        <button type="button" onClick={() => void download()} disabled={state.busy} style={primary}>Download .glb</button>
        <label style={check}><input type="checkbox" checked={body} onChange={(e) => setBody(e.target.checked)} /> Include the body</label>
        <p role="status" style={{ ...status, color: state.error ? "#a00" : "#555" }}>{state.note}</p>
      </div>
      <style>{".f13ar::backdrop { background: rgba(0, 0, 0, 0.6) }"}</style>
    </dialog>
  );
}

// under the body selector: the bottom edge is taken by the panel's labels on narrow screens
const openButton: React.CSSProperties = { position: "absolute", right: 12, top: 52, padding: "6px 12px", zIndex: 2 };
const box: React.CSSProperties = { border: 0, borderRadius: 12, padding: 0, background: "#fff", color: "#111", width: "min(380px, calc(100vw - 24px))", maxHeight: "calc(100vh - 24px)" };
const inner: React.CSSProperties = { display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: 16, textAlign: "center", fontFamily: "system-ui, sans-serif" };
const head: React.CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", alignSelf: "stretch" };
// the app's panel headings are small capitals: this title is not one of them
const title: React.CSSProperties = { margin: 0, fontSize: 18, color: "#111", textTransform: "none", letterSpacing: "normal" };
const close: React.CSSProperties = { border: 0, background: "none", fontSize: 16, cursor: "pointer", color: "#555", padding: 6 };
const tabs: React.CSSProperties = { display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" };
const tab = (on: boolean): React.CSSProperties => ({ fontSize: 13, padding: "4px 12px", borderRadius: 999, cursor: "pointer", border: "1px solid " + (on ? "#1d1d22" : "#ddd"), background: on ? "#1d1d22" : "#fff", color: on ? "#fff" : "#333" });
const code: React.CSSProperties = { width: "min(300px, 70vw, 42vh)", aspectRatio: "1", flex: "none" };
const text: React.CSSProperties = { margin: 0, fontSize: 14, lineHeight: 1.45, color: "#222" };
const small: React.CSSProperties = { color: "#666" };
const link: React.CSSProperties = { fontSize: 12, color: "#3a4fb5", wordBreak: "break-all" };
const primary: React.CSSProperties = { padding: "9px 18px", fontSize: 14, borderRadius: 8, border: "1px solid #1d1d22", background: "#1d1d22", color: "#fff", cursor: "pointer" };
const check: React.CSSProperties = { fontSize: 13, color: "#444" };
const status: React.CSSProperties = { margin: 0, fontSize: 12, minHeight: 16 };
