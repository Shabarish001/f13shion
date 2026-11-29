import { StrictMode, Suspense, lazy, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { GlassApp, GLASS_PATHS } from "./glass/Glass";
import "./app/app.css";

const pick = <K extends string>(load: () => Promise<Record<K, ComponentType<any>> & Record<string, any>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));

// Tiny path router: the Glass app (/, /sketch, /pattern, /studio), the previous test layout at /classic,
// and one dev page per subchat, so each can work alone.
const routes: Record<string, ComponentType> = {
  ...Object.fromEntries(GLASS_PATHS.map((p) => [p, GlassApp])),
  "/classic": pick(() => import("./app/App"), "App"),
  "/dev/sketch": pick(() => import("./sketch/DevPage"), "DevSketch"),
  "/dev/spec": pick(() => import("./spec/DevPage"), "DevSpec"),
  "/dev/brief": pick(() => import("./brief/DevPage"), "DevBrief"),
  "/dev/edit": pick(() => import("./voice/DevPage"), "DevEdit"),
  "/pack": pick(() => import("./pack/PackPage"), "PackPage"),
  "/dev/pattern": pick(() => import("./pattern/DevPage"), "DevPattern"),
  "/dev/3d": pick(() => import("./three/DevPage"), "Dev3D"),
  "/flow": pick(() => import("./flow/FlowPage"), "FlowPage"),
  "/dev/assistant": pick(() => import("./assistant/DevPage"), "DevAssistant"),
};
const Page = routes[window.location.pathname.replace(/\/$/, "") || "/"] ?? GlassApp;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={<div style={{ padding: 24, fontFamily: "system-ui, sans-serif" }}>Loading…</div>}>
      <Page />
    </Suspense>
  </StrictMode>,
);
