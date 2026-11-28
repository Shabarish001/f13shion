// f13shion API server (Express, port 8787). Vite proxies /api here. All keys stay server-side.
import express from "express";
import { geminiConfigured, MISSING_KEY } from "./ai.ts";
import draw from "./routes/draw.ts";
import spec from "./routes/spec.ts";
import transcribe from "./routes/transcribe.ts";
import importRoute from "./routes/import.ts";
import command from "./routes/command.ts";
import pack from "./routes/pack.ts";
import render from "./routes/render.ts";

const app = express();
app.use(express.json({ limit: "20mb" }));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    keys: {
      espresso: Boolean(process.env.ESPRESSO_API_KEY),
      gemini: geminiConfigured(),
      astra: Boolean(process.env.ASTRA_API_KEY),
    },
    cacheOnly: process.env.CACHE_ONLY === "1",
  });
});

app.use("/api", draw);       // POST /api/draw        Sketch subchat
app.use("/api", spec);       // POST /api/spec        Spec subchat
app.use("/api", transcribe); // POST /api/transcribe  Brief subchat
app.use("/api", importRoute); // POST /api/import     Sketch subchat
app.use("/api", command);    // POST /api/command     Edit loop subchat
app.use("/api", pack);       // POST /api/pack        Factory pack subchat
app.use("/api", render);     // POST /api/render      Person C (3D)

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => {
  console.log(`[server] http://localhost:${port}`);
  const proxied = Boolean(process.env.HTTPS_PROXY || process.env.https_proxy);
  if (!geminiConfigured()) console.warn(`[server] WARNING ${MISSING_KEY} Voice, recipe, edits and import need it.`);
  if (!process.env.ESPRESSO_API_KEY && !proxied && process.env.CACHE_ONLY !== "1")
    console.warn("[server] WARNING no F13 key: put ESPRESSO_API_KEY=... in .env, or set CACHE_ONLY=1 for the saved demo drawings.");
});
