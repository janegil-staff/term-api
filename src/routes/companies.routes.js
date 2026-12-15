// src/routes/companies.routes.js
import { Router } from "express";
import { createCompany, listCompanies, updateCompany } from "../controllers/companyController.js";
import { authenticate, requireRole } from "../middleware/auth.js";

const router = Router();

router.use(authenticate(), requireRole("superadmin"));

router.get("/", listCompanies);
router.post("/", createCompany);
router.patch("/:id", updateCompany);

export default router;
