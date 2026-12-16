// src/routes/financing.routes.js
import { Router } from "express";
import { getFinancing, resetLossFactors, updateDeductibles, updateLossFactors } from "../controllers/financingController.js";
import { authenticate, requireRole } from "../middleware/auth.js";

const router = Router();
const canEdit = requireRole("admin");

router.use(authenticate());

router.get("/", getFinancing);
router.put("/deductibles", canEdit, updateDeductibles);
router.put("/loss-factors", canEdit, updateLossFactors);
router.post("/loss-factors/reset", canEdit, resetLossFactors);

export default router;
