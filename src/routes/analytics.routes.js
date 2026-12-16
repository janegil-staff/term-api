// src/routes/analytics.routes.js
import { Router } from "express";
import {
  createBia,
  createCorrelation,
  createScenarioFromBia,
  deleteBia,
  deleteCorrelation,
  getAnalytics,
  updateBia,
  updateCorrelation,
} from "../controllers/analyticsController.js";
import { authenticate, requireRole } from "../middleware/auth.js";

const router = Router();
const canEdit = requireRole("user"); // read-only users can look, not change

router.use(authenticate());

router.get("/", getAnalytics);
router.post("/bia", canEdit, createBia);
router.put("/bia/:id", canEdit, updateBia);
router.delete("/bia/:id", canEdit, deleteBia);
router.post("/bia/:id/scenario", canEdit, createScenarioFromBia);
router.post("/correlations", canEdit, createCorrelation);
router.put("/correlations/:id", canEdit, updateCorrelation);
router.delete("/correlations/:id", canEdit, deleteCorrelation);

export default router;
