// f13shion API server (Express, port 8787). Vite proxies /api here. All keys stay server-side.
import express from "express";
import helmet from "helmet";
import { execSync } from "node:child_process";
import { geminiConfigured, MISSING_KEY } from "./ai.ts";
import { checkKeys, liveState, startKeyChecks } from "./liveCheck.ts";
import draw from "./routes/draw.ts";
import spec from "./routes/spec.ts";
import transcribe from "./routes/transcribe.ts";
import importRoute from "./routes/import.ts";
import command from "./routes/command.ts";
import pack from "./routes/pack.ts";
import say from "./routes/say.ts";
import live, { liveUpgrade } from "./routes/live.ts";
import render from "./routes/render.ts";
import research from "./routes/research.ts";
import { tavilyConfigured } from "./tavily.ts";
import { allowedOrigin } from "./origins.ts";
import { rateLimit } from "./limit.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** This server also serves the built app: SERVE_APP=1 (render.yaml) or npm start (--serve). */
const SERVE = process.env.SERVE_APP === "1" || process.argv.includes("--serve");

const app = express();
// Security headers (HSTS, CSP, X-Frame-Options, nosniff, ...) on every response.
app.use(helmet({
  // The app makes its own textures, audio and workers in the browser (blob:/data: URLs: 3D model textures, spoken
  // answers, F13 tiles), which matters once this server also serves the page (SERVE_APP=1). Nothing from other sites.
  contentSecurityPolicy: { directives: {
    "img-src": ["'self'", "data:", "blob:"],
    "media-src": ["'self'", "data:", "blob:"],
    // the last two: the live relay of a presenter's laptop (npm run live), when the app is served from that laptop
    "connect-src": ["'self'", "data:", "blob:", "http://127.0.0.1:8798", "http://localhost:8798"],
    "worker-src": ["'self'", "blob:"],
    // blob: for the mic's AudioWorklet (conversation.ts and brief/recorder.ts load it from a blob URL)
    "script-src": ["'self'", "'wasm-unsafe-eval'", "blob:"],
    // served from this laptop it is opened as http://localhost, which some browsers would "upgrade" to a blank page
    ...(process.argv.includes("--serve") ? { "upgrade-insecure-requests": null } : {}),
  } },
}));
app.set("trust proxy", 1);   // behind Render's / Vercel's proxy: req.ip is the visitor, for the rate limit
app.use("/api", (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !allowedOrigin(origin, req.headers.host)) {
    res.status(403).json({ error: "Forbidden origin" });
    return;
  }
  next();
});
app.use("/api", rateLimit());
app.use(["/api/import", "/api/render"], express.json({ limit: "20mb" }));
app.use(express.json({ limit: "1mb" }));

// The commit this server was started from, so the page can tell when an old server is still running.
const COMMIT = (() => { try { return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "unknown"; } })();

// POST /api/health/check: re-run the live key check now (the header pill's "check again").
app.post("/api/health/check", async (_req, res) => { res.json(await checkKeys()); });

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    commit: COMMIT,
    keys: {
      espresso: Boolean(process.env.ESPRESSO_API_KEY),
      gemini: geminiConfigured(),
      astra: Boolean(process.env.ASTRA_API_KEY),
      tavily: tavilyConfigured(),
    },
    cacheOnly: process.env.CACHE_ONLY === "1",
    // Does each key really work right now (a tiny real call at start and every 5 min)? See server/liveCheck.ts.
    live: liveState(),
  });
});

app.use("/api", draw);       // POST /api/draw        Sketch subchat
app.use("/api", spec);       // POST /api/spec        Spec subchat
app.use("/api", transcribe); // POST /api/transcribe  Brief subchat
app.use("/api", importRoute); // POST /api/import     Sketch subchat
app.use("/api", command);    // POST /api/command     Edit loop subchat
app.use("/api", pack);       // POST /api/pack        Factory pack subchat
app.use("/api", say);        // POST /api/say, /api/talk  Voice assistant subchat
app.use("/api", live);       // GET /api/live/status  Voice assistant subchat (WS /api/live below)
app.use("/api", render);     // POST /api/render      Person C (3D)
app.use("/api", research);   // POST /api/research    Factory pack sourcing (Tavily web search)

// Deployed (SERVE_APP=1, render.yaml) or npm start: this server also serves the built app (npm run build -> dist/), so
// the app and its API share one address. In development Vite serves the app and this stays off.
const DIST = join(process.cwd(), "dist");
if (process.argv.includes("--serve") && !existsSync(DIST)) {
  console.error("\n[server] dist/ is missing: run npm run build first.\n");
  process.exit(1);
}
if (SERVE && existsSync(DIST)) {
  app.use(express.static(DIST, { index: false, maxAge: "1h" }));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(join(DIST, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? "127.0.0.1";
const server = app.listen(port, host, (err?: Error) => {
  if (err) return; // Express 5 also calls back on errors; server.on("error") below explains them
  console.log(`[server] http://${host}:${port}`);
  startKeyChecks();
  const proxied = Boolean(process.env.HTTPS_PROXY || process.env.https_proxy);
  if (!geminiConfigured()) console.warn(`[server] WARNING ${MISSING_KEY} Voice, recipe, edits and import need it.`);
  if (!process.env.ESPRESSO_API_KEY && !proxied && process.env.CACHE_ONLY !== "1")
    console.warn("[server] WARNING no F13 key: put ESPRESSO_API_KEY=... in .env, or set CACHE_ONLY=1 for the saved demo drawings.");
});

// WS /api/live: Gemini Live proxy (Voice assistant). liveUpgrade accepts only /api/live; add other WS routes by path.
server.on("upgrade", liveUpgrade);

server.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EADDRINUSE") {
    console.error(`\n[server] Port ${port} is already in use: an older f13shion server is probably still running.`);
    console.error(`[server] Stop it, then run npm run dev again. On macOS or Linux:  lsof -ti:${port} | xargs kill\n`);
    process.exit(1);
  }
  throw e;
});
