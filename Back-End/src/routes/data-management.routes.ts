import { Router } from "express";
import { asyncHandler } from "../middleware/error.middleware.js";
import { dataManagementController } from "../controllers/data-management.controller.js";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware.js";

const router = Router();

// Apply auth middleware to all data-management endpoints
router.use(authenticateToken);
// Every role may see Data Management (30 Nov 2026, role-based access); loading stays Data analyst only (upload.routes.ts).
router.use(authorizeRoles(["data-analyst", "tcc-operator", "incident-operator"]));

router.get("/", asyncHandler(dataManagementController));

export default router;
