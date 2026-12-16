// src/routes/strategy.routes.js
import { Router } from "express";
import {
  addExposure,
  deleteExposure,
  getStrategy,
  resetSection,
  updateControlQualities,
  updateExposures,
  updateMatrix,
  updateRiskLevels,
} from "../controllers/strategyController.js";
import { authenticate, requireRole } from "../middleware/auth.js";

const router = Router();
const canEdit = requireRole("admin");

router.use(authenticate());

router.get("/", getStrategy);
router.put("/matrix", canEdit, updateMatrix);
router.put("/risk-levels", canEdit, updateRiskLevels);
router.put("/exposures", canEdit, updateExposures);
router.post("/exposures", canEdit, addExposure);
router.delete("/exposures/:key", canEdit, deleteExposure);
router.put("/control-qualities", canEdit, updateControlQualities);
router.post("/reset", canEdit, resetSection);

export default router;
