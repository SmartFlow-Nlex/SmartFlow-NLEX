import { Router } from "express";
import { asyncHandler } from "../middleware/error.middleware.js";
import { getRetraining, getUploadFormats, getUploadHistory, handleFileUpload, undoUploadHandler } from "../controllers/upload.controller.js";
import { uploadMiddleware } from "../middleware/upload.middleware.js";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware.js";

const router = Router();

/*
 * Both endpoints below were unauthenticated.
 *
 * The Data Management page that calls them is already restricted to the
 * data-analyst role in the interface, which made them look protected without
 * being so: the route sits behind a hidden sidebar link, not behind a check.
 * Anyone able to reach the API could post a file into the ETL pipeline without
 * presenting a credential. (The training trigger this also mentioned was
 * removed on 17 Nov 2026: nothing called it and it trained nothing.)
 *
 * Mounted ahead of the route definitions so that an endpoint added later is
 * protected by default rather than by whoever remembers to add it.
 */
router.use(authenticateToken);

/* Role-based access (30 Nov 2026): every role may SEE Data Management (upload history, data freshness, the retrain
   schedule); only the Data analyst may load, publish or undo. Writes are refused by default: a POST, PUT, PATCH or
   DELETE added later is Data analyst only unless it says otherwise. */
const DATA_WRITERS = authorizeRoles(["data-analyst"]);
const DATA_READERS = authorizeRoles(["data-analyst", "tcc-operator", "incident-operator"]);
router.use((req, res, next) => (req.method === "GET" ? DATA_READERS : DATA_WRITERS)(req, res, next));

// POST /api/upload/file[?mode=check] — Accepts multipart file upload and runs the ETL pipeline
// (mode=check: every step, then rolled back)
router.post("/file", uploadMiddleware.single("file"), asyncHandler(handleFileUpload));

// GET /api/upload/history — The latest uploads, newest first
router.get("/history", asyncHandler(getUploadHistory));

// GET /api/upload/formats — The file layouts the pipeline accepts and where each lands
router.get("/formats", asyncHandler(getUploadFormats));

// POST /api/upload/:id/undo[?mode=check] — Undo a load: remove what it wrote, put back what it replaced
router.post("/:id/undo", asyncHandler(undoUploadHandler));

// GET /api/upload/retraining — The weekly retrain schedule (scheduled for Sunday 22:00) and its latest batches
router.get("/retraining", asyncHandler(getRetraining));

export default router;
