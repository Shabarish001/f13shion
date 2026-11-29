// "Live to phones": while the switch is on, every settled change is exported with the person and sent to the live
// relay on this laptop (server/live.ts, `npm run live`). At most one export every 3 s.
import { create } from "zustand";
import { useStore } from "../store";
import { useBody } from "../three/body";
import { usePhysics } from "../three/physics";
import { onTextureChange } from "../three/texture";
import { refreshRequests, RELAY, useAudience } from "./audience";

const EVERY_MS = 3000;           // at most one export in this time
const CALM_MS = 400;             // lets a burst of changes arrive together
const CHECK_MS = 5000;           // is the relay there, and does it still have our garment?

export type LiveStatus = "off" | "connecting" | "sending" | "on-air" | "no-relay" | "failed";

export const useLive = create<{ on: boolean; status: LiveStatus }>(() => ({ on: false, status: "off" }));

let stop: (() => void) | null = null;

export function setLive(on: boolean) {
  if (on === useLive.getState().on) return;
  stop?.();
  useLive.setState({ on, status: on ? "connecting" : "off" });
  stop = on ? start() : null;
}

/** The version the relay holds (null: it has none yet); throws when the relay is not running. */
async function relayVersion(): Promise<string | null> {
  const r = await fetch(`${RELAY}/live/version`, { signal: AbortSignal.timeout(2000) });
  if (!r.ok) throw new Error(`relay answered ${r.status}`);
  return ((await r.json()) as { version: string | null }).version;
}

function start(): () => void {
  let dirty = true, busy = false, stopped = false, last = 0;
  let timer: number | undefined;
  let sent: string | null = null;       // the version we know the relay has
  let sentDesign: string | null = null; // and the audience's request it was told about
  const status = (s: LiveStatus) => { if (!stopped) useLive.setState({ status: s }); };

  const schedule = () => {
    if (stopped || busy || !dirty || timer !== undefined) return;
    timer = window.setTimeout(() => void send(), Math.max(CALM_MS, last + EVERY_MS - Date.now()));
  };
  const changed = () => { dirty = true; schedule(); };

  const send = async () => {
    timer = undefined;
    if (usePhysics.getState().status === "running") return;     // still falling: its settling asks again
    busy = true;
    dirty = false;
    let relayUp = true;
    try {
      try { await relayVersion(); } catch { relayUp = false; status("no-relay"); dirty = true; return; }
      last = Date.now();
      const { exportCurrentGarment, hasGarmentView } = await import("./exportGlb");
      if (!hasGarmentView()) { dirty = true; return; }
      if (!sent) status("sending");
      const glb = await exportCurrentGarment({ includeBody: true, compact: true });
      const digest = await crypto.subtle.digest("SHA-1", glb);
      const version = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
      if (stopped) return;
      const design = useAudience.getState().latest;
      if (version !== sent || design !== sentDesign) {
        status("sending");
        const headers: Record<string, string> = { "Content-Type": "model/gltf-binary" };
        if (design) headers["X-Design"] = encodeURIComponent(design);
        const post = (h: Record<string, string>) => fetch(`${RELAY}/live/garment`, { method: "POST", headers: h, body: glb, signal: AbortSignal.timeout(10_000) });
        // a relay started before audience requests does not accept the extra header: send the garment without it
        const r = await post(headers).catch((e) => { if (!design) throw e; return post({ "Content-Type": "model/gltf-binary" }); });
        if (!r.ok) throw new Error(`relay refused the garment: ${r.status} ${await r.text()}`);
        sent = version;
        sentDesign = design;
      }
      status("on-air");
    } catch (e) {
      console.warn("[live] could not send the garment", e);
      status("failed");
      dirty = true;
      last = Date.now();
    } finally {
      busy = false;
      if (relayUp) schedule();          // without a relay, the check below asks again
    }
  };

  const check = window.setInterval(() => {
    if (busy) return;
    relayVersion().then((v) => {
      if (v === null || v !== sent) { sent = null; dirty = true; }      // a restarted relay has nothing, or not ours
      if (dirty) schedule(); else status("on-air");
    }, () => { sent = null; dirty = true; status("no-relay"); });
  }, CHECK_MS);

  useAudience.setState({ live: true });
  const requests = window.setInterval(() => void refreshRequests().catch(() => useAudience.setState({ viewers: 0 })), 2000);

  const offs = [
    useStore.subscribe((s, p) => {
      if (s.spec !== p.spec || s.pieces !== p.pieces || s.seams !== p.seams || s.version !== p.version || s.measurements !== p.measurements) changed();
    }),
    usePhysics.subscribe(changed),           // settled again: after a rebuild, or after someone pulled the cloth
    useBody.subscribe(changed),
    onTextureChange(changed),                // a late drawing landed on a piece
    useAudience.subscribe((s, p) => { if (s.latest !== p.latest) changed(); }),
  ];
  schedule();
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearInterval(check);
    clearInterval(requests);
    useAudience.setState({ live: false, viewers: 0 });
    for (const off of offs) off();
  };
}
