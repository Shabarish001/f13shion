// POST /api/import  (SVG or image file -> Sketch + brief). EMPTY: the Sketch subchat owns and fills this file.
import { Router } from "express";

const router = Router();

router.post("/import", (_req, res) => {
  res.status(501).json({ error: "/api/import not implemented yet" });
});

export default router;
