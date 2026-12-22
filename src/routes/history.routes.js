// src/routes/history.routes.js
import { Router } from "express";
import { listHistory } from "../controllers/historyController.js";
import { authenticate } from "../middleware/auth.js";

const router = Router();

router.use(authenticate());

router.get("/", listHistory);

export default router;
