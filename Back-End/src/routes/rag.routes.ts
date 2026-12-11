import { Router } from "express";
import { asyncHandler } from "../middleware/error.middleware.js";
import { ragQuery } from "../controllers/rag.controller.js";

const router = Router();

/**
 * Unauthenticated for the same reason as the ai-insight routes: the dashboard
 * carries no Supabase session today. It is a stub that reads and writes
 * nothing; it moves behind auth once it calls the model.
 */
router.post("/query", asyncHandler(ragQuery));

export default router;
