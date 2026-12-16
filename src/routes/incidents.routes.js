// src/routes/incidents.routes.js
import { Router } from "express";
import { createIncident, deleteIncident, getIncident, listIncidents, updateIncident } from "../controllers/incidentController.js";
import { authenticate, requireRole } from "../middleware/auth.js";

const router = Router();
const canEdit = requireRole("user"); // read-only users can look, not change

router.use(authenticate());

router.get("/", listIncidents);
router.post("/", canEdit, createIncident);
router.get("/:id", getIncident);
router.put("/:id", canEdit, updateIncident);
router.delete("/:id", canEdit, deleteIncident);

export default router;
