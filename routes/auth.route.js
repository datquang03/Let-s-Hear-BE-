//auth router
import express from "express";
import {
  register,
  login,
  logout,
  changePassword,
  changeEmail,
  getCurrentUser,
  verifyEmail,
  resendEmailVerification,
  forgotPassword,
  verifyPasswordResetOtp,
  resetPassword,
} from "../controller/auth.controller.js";
import authenticate from "../middlewares/auth.middleware.js";
import { finishGoogleLogin, startGoogleLogin } from "../controller/google-auth.controller.js";

const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.get("/google", startGoogleLogin);
router.get("/google/callback", finishGoogleLogin);
router.post("/logout", logout);
router.post("/change-password", authenticate, changePassword);
router.post("/change-email", authenticate, changeEmail);
router.get("/me", authenticate, getCurrentUser);
router.post("/heartbeat", authenticate, (_req, res) => res.json({ data: { isOnline: true } }));
router.get("/verify-email", verifyEmail);
router.post("/resend-verification", resendEmailVerification);
router.post("/forgot-password", forgotPassword);
router.post("/verify-reset-otp", verifyPasswordResetOtp);
router.post("/reset-password", resetPassword);

export default router;
