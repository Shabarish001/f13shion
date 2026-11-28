// f13shion API server (Express, port 8787). Vite proxies /api here. All keys stay server-side.
import express from "express";
import draw from "./routes/draw.ts";
import spec from "./routes/spec.ts";
import transcribe from "./routes/transcribe.ts";
import importRoute from "./routes/import.ts";
import command from "./routes/command.ts";
import pack from "./routes/pack.ts";

const app = express();
app.use(express.json({ limit: "20mb" }));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    keys: {
      espresso: Boolean(process.env.ESPRESSO_API_KEY),
      gemini: Boolean(process.env.GEMINI_API_KEY),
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

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`[server] http://localhost:${port}`));
