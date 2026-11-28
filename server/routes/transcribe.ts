// POST /api/transcribe. EMPTY (Phase 0): the Brief subchat owns and fills this file.
import { Router } from "express";

const router = Router();

router.post("/transcribe", (_req, res) => {
  res.status(501).json({ error: "/api/transcribe not implemented yet" });
});

export default router;
