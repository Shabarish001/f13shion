// The app and its API for a check or for the video: on their own ports, never in watch mode. Offline means what the
// demo check means by it: CACHE_ONLY=1 and every outbound call sent to a dead proxy.
import { spawn } from "node:child_process";
import path from "node:path";

const DEAD = "http://127.0.0.1:9";
export const offlineEnv = { CACHE_ONLY: "1", NODE_USE_ENV_PROXY: "1", HTTPS_PROXY: DEAD, HTTP_PROXY: DEAD, https_proxy: DEAD, http_proxy: DEAD, NO_PROXY: "localhost,127.0.0.1" };
export const onlineEnv = { CACHE_ONLY: "0", NODE_USE_ENV_PROXY: "1" };

const answers = async (url) => { try { await fetch(url, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; } };

export async function startServers({ root, online, apiPort, appPort, log }) {
  for (const port of [apiPort, appPort]) {
    if (await answers(`http://localhost:${port}/`)) throw new Error(`Port ${port} is already in use: stop what runs there and try again.`);
  }
  const kids = [];
  const run = (args, env) => {
    const p = spawn(process.execPath, args, { cwd: root, env: { ...process.env, NODE_NO_WARNINGS: "1", ...env }, stdio: ["ignore", "pipe", "pipe"] });
    p.stdout.on("data", (d) => log?.(String(d)));
    p.stderr.on("data", (d) => log?.(String(d)));
    kids.push(p);
  };
  run(["--import", "tsx", "--env-file-if-exists=.env", "server/index.ts"], { PORT: String(apiPort), ...(online ? onlineEnv : offlineEnv) });
  // its own live-upload port: a check must never send a garment to a live relay that is on
  run([path.join("node_modules", "vite", "bin", "vite.js"), "--port", String(appPort), "--strictPort", "--bypass-lock"],
    { PORT: String(apiPort), APP_PORT: String(appPort), VITE_LIVE_UPLOAD_PORT: "8890" });
  const stop = () => { for (const k of kids) k.kill(); };
  process.once("exit", stop);
  const base = `http://localhost:${appPort}`;
  for (const url of [`http://localhost:${apiPort}/api/health`, base]) {
    const until = Date.now() + 60_000;
    while (!(await answers(url))) {
      if (Date.now() > until) { stop(); throw new Error(`${url} did not come up in 60 s`); }
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  return { base, stop };
}
