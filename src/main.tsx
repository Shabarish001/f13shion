import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { DevSketch } from "./sketch/DevPage";
import { DevSpec } from "./spec/DevPage";
import { DevBrief } from "./brief/DevPage";
import "./app/app.css";

// Tiny path router: the main app plus one dev page per subchat, so each can work alone.
const routes: Record<string, () => React.JSX.Element> = {
  "/": App,
  "/dev/sketch": DevSketch,
  "/dev/spec": DevSpec,
  "/dev/brief": DevBrief,
};
const Page = routes[window.location.pathname.replace(/\/$/, "") || "/"] ?? App;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
