// src/routes/index.js
import { Router } from "express";
import mongoose from "mongoose";
import analyticsRoutes from "./analytics.routes.js";
import authRoutes from "./auth.routes.js";
import companyRoutes from "./companies.routes.js";
import companySetupRoutes from "./company.routes.js";
import financingRoutes from "./financing.routes.js";
import historyRoutes from "./history.routes.js";
import reportRoutes from "./reports.routes.js";
import sampleCompanyRoutes from "./sampleCompany.routes.js";
import incidentRoutes from "./incidents.routes.js";
import scenarioRoutes from "./scenarios.routes.js";
import strategyRoutes from "./strategy.routes.js";
import userRoutes from "./users.routes.js";

const router = Router();

router.get("/health", (req, res) => {
  res.json({ ok: true, db: mongoose.connection.readyState === 1 ? "up" : "down" });
});

router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/companies", companyRoutes);
router.use("/company", companySetupRoutes);
router.use("/strategy", strategyRoutes);
router.use("/scenarios", scenarioRoutes);
router.use("/incidents", incidentRoutes);
router.use("/financing", financingRoutes);
router.use("/analytics", analyticsRoutes);
router.use("/reports", reportRoutes);
router.use("/history", historyRoutes);
router.use("/sample-company", sampleCompanyRoutes);

export default router;
