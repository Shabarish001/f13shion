// The 3D panel's "Live to phones" switch, with what is happening to it. A page opened with ?live=1 starts live.
import { useEffect } from "react";
import { setLive, useLive, type LiveStatus } from "./live";

const SAYS: Record<LiveStatus, string> = {
  off: "", connecting: "connecting…", sending: "sending…", "on-air": "on air", "no-relay": "start npm run live", failed: "could not send",
};

export function LiveSwitch() {
  const { on, status } = useLive();
  useEffect(() => { if (new URLSearchParams(window.location.search).get("live") === "1") setLive(true); }, []);
  return (
    <label style={box} title="Phones on the QR page see the garment on the person, as it changes">
      <input type="checkbox" role="switch" checked={on} onChange={(e) => setLive(e.target.checked)} />
      Live to phones
      <span role="status" style={{ ...note, color: status === "no-relay" || status === "failed" ? "#a02818" : "#555" }}>
        {status === "on-air" && <span aria-hidden="true" style={dot} />}
        {SAYS[status]}
      </span>
    </label>
  );
}

// under "View on your phone"
const box: React.CSSProperties = { position: "absolute", right: 12, top: 90, zIndex: 2, display: "flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: 4, background: "rgba(255,255,255,0.85)", color: "#222", fontSize: 13, cursor: "pointer" };
const note: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 4 };
const dot: React.CSSProperties = { width: 8, height: 8, borderRadius: "50%", background: "#d92d20" };
