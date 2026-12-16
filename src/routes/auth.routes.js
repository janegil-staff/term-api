// src/routes/auth.routes.js
import { Router } from "express";
import { changePassword, login, logout, me } from "../controllers/authController.js";
import { acceptInvite, checkInvite } from "../controllers/inviteController.js";
import { acceptReset, checkReset, forgotPassword } from "../controllers/passwordResetController.js";
import { disable, enable, regenerateRecoveryCodes, setup, verifyLogin } from "../controllers/twoFactorController.js";
import { authenticate } from "../middleware/auth.js";
import { authLimiter } from "../middleware/security.js";

const router = Router();
const signedIn = authenticate();
const signedInSetup = authenticate({ allowMfaPending: true }); // reachable before required 2FA is set up

router.post("/login", authLimiter, login);
router.post("/invite/check", authLimiter, checkInvite);
router.post("/invite/accept", authLimiter, acceptInvite);
router.post("/forgot", authLimiter, forgotPassword);
router.post("/reset/check", authLimiter, checkReset);
router.post("/reset/accept", authLimiter, acceptReset);
router.post("/logout", logout);
router.get("/me", signedInSetup, me);
router.post("/password", signedIn, changePassword);

router.post("/2fa/verify", authLimiter, verifyLogin);
router.post("/2fa/setup", signedInSetup, setup);
router.post("/2fa/enable", signedInSetup, enable);
router.post("/2fa/disable", signedIn, disable);
router.post("/2fa/recovery-codes", signedIn, regenerateRecoveryCodes);

export default router;
