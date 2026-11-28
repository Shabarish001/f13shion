// POST /api/spec. EMPTY (Phase 0): the Spec subchat owns and fills this file.
import { Router } from "express";

const router = Router();

router.post("/spec", (_req, res) => {
  res.status(501).json({ error: "/api/spec not implemented yet" });
});

export default router;
