// POST /api/command  ({ text, state } -> { name, args } | { reply }). EMPTY: the Edit loop subchat owns and fills this file.
import { Router } from "express";

const router = Router();

router.post("/command", (_req, res) => {
  res.status(501).json({ error: "/api/command not implemented yet" });
});

export default router;
