// src/routes/strategy.routes.js
import { Router } from "express";
import {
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
router.put("/control-qualities", canEdit, updateControlQualities);
router.post("/reset", canEdit, resetSection);

export default router;
