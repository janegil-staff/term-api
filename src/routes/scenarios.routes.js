// src/routes/scenarios.routes.js
import { Router } from "express";
import {
  createScenario,
  deleteScenario,
  duplicateScenario,
  getScenario,
  listScenarios,
  updateScenario,
} from "../controllers/scenarioController.js";
import { authenticate, requireRole } from "../middleware/auth.js";

const router = Router();
const canEdit = requireRole("user"); // read-only users can look, not change

router.use(authenticate());

router.get("/", listScenarios);
router.post("/", canEdit, createScenario);
router.get("/:id", getScenario);
router.put("/:id", canEdit, updateScenario);
router.post("/:id/duplicate", canEdit, duplicateScenario);
router.delete("/:id", canEdit, deleteScenario);

export default router;
