const express = require("express");
const ctrl = require("../controllers/authController");
const { requireAuth } = require("../middleware/authMiddleware");
const { authLimiter, captchaLimiter } = require("../middleware/rateLimiters");
const requireCaptcha = require("../middleware/captcha");

const router = express.Router();

router.get("/captcha", captchaLimiter, ctrl.getCaptcha);
router.post("/signup", authLimiter, requireCaptcha, ctrl.signup);
router.post("/login", authLimiter, requireCaptcha, ctrl.login);
router.get("/config", ctrl.getConfig);
router.post("/google", authLimiter, ctrl.googleLogin);
router.get("/me", requireAuth, ctrl.me);
router.patch("/me", requireAuth, ctrl.updateProfile);
router.patch("/me/password", requireAuth, ctrl.changePassword);
router.post("/me/password-prompt-seen", requireAuth, ctrl.passwordPromptSeen);

router.post("/forgot-password", authLimiter, ctrl.forgotPassword);
router.post("/reset-password/:token", authLimiter, ctrl.resetPassword);
router.get("/verify-email/:token", ctrl.verifyEmail);
router.post("/resend-verification", requireAuth, authLimiter, ctrl.resendVerification);

module.exports = router;
