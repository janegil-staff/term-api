// src/routes/reports.routes.js
import { Router } from "express";
import { createReport, deleteReport, duplicateReport, getReport, listReports, updateReport } from "../controllers/reportController.js";
import { authenticate, requireRole } from "../middleware/auth.js";

const router = Router();
const canEdit = requireRole("user"); // read-only users can view and print

router.use(authenticate());

router.get("/", listReports);
router.post("/", canEdit, createReport);
router.get("/:id", getReport);
router.put("/:id", canEdit, updateReport);
router.post("/:id/duplicate", canEdit, duplicateReport);
router.delete("/:id", canEdit, deleteReport);

export default router;
