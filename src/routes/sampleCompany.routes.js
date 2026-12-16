// src/routes/sampleCompany.routes.js
import { Router } from "express";
import {
  createSampleCompany,
  getSampleCompany,
  removeSampleCompany,
  resetSampleCompany,
} from "../controllers/sampleCompanyController.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { sampleDataLimiter } from "../middleware/security.js";

const router = Router();

router.use(authenticate(), requireRole("superadmin"));

router.get("/", getSampleCompany);
router.post("/", sampleDataLimiter, createSampleCompany);
router.post("/reset", sampleDataLimiter, resetSampleCompany);
router.delete("/", sampleDataLimiter, removeSampleCompany);

export default router;
