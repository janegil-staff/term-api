// src/routes/users.routes.js
import { Router } from "express";
import {
  createUser,
  deleteUser,
  getUser,
  listUsers,
  resetUserTwoFactor,
  updateUser,
} from "../controllers/userController.js";
import { authenticate, requireRole } from "../middleware/auth.js";

const router = Router();

router.use(authenticate(), requireRole("admin"));

router.get("/", listUsers);
router.post("/", createUser);
router.get("/:id", getUser);
router.patch("/:id", updateUser);
router.delete("/:id", deleteUser);
router.post("/:id/reset-2fa", resetUserTwoFactor);

export default router;
