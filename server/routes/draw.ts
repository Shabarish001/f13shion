// POST /api/draw. EMPTY (Phase 0): the Sketch subchat owns and fills this file.
import { Router } from "express";

const router = Router();

router.post("/draw", (_req, res) => {
  res.status(501).json({ error: "/api/draw not implemented yet" });
});

export default router;
