// POST /api/draw { request, labels?, language?, photo? } -> { svg, png?, cached, ms }
// Errors -> { error } with F13's status (422 gets a friendly message). Owned by the Sketch subchat.
import { Router } from "express";
import { draw, F13Error } from "../f13.ts";

const router = Router();

router.post("/draw", async (req, res) => {
  const { request, labels, language, photo } = req.body ?? {};
  if (typeof request !== "string" || !request.trim()) {
    res.status(400).json({ error: "Send { request: \"what to draw\" }." });
    return;
  }
  try {
    const r = await draw({
      request: request.trim(),
      labels: Boolean(labels),
      language: typeof language === "string" && language ? language : undefined,
      photo: Boolean(photo),
    });
    res.json({ svg: r.svg, png: r.png, cached: r.cached, ms: r.ms });
  } catch (e) {
    if (e instanceof F13Error) {
      if (e.status === 422) {
        res.status(422).json({ error: "F13 couldn't draw that. Try naming the garment.", code: e.code });
        return;
      }
      const status = e.status >= 400 && e.status < 600 ? e.status : 502;
      res.status(status).json({ error: e.status === 429 ? "F13 is busy. Try again in a moment." : e.message, code: e.code });
      return;
    }
    console.error("[draw]", e);
    res.status(500).json({ error: "Drawing failed on the server." });
  }
});

export default router;
