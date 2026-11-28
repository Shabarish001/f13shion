// POST /api/pack  (factory pack data: labelled sketch, size chart, sewing flowchart). EMPTY: the Factory pack subchat owns and fills this file.
import { Router } from "express";

const router = Router();

router.post("/pack", (_req, res) => {
  res.status(501).json({ error: "/api/pack not implemented yet" });
});

export default router;
