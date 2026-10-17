const captchaService = require("../services/captchaService");

// Applied to signup/login. Expects { captchaId, captchaAnswer } in the
// request body alongside the normal credentials.
function requireCaptcha(req, res, next) {
  const { captchaId, captchaAnswer } = req.body || {};
  if (!captchaService.verifyChallenge(captchaId, captchaAnswer)) {
    return res.status(400).json({ message: "Incorrect or expired verification answer. Please try again." });
  }
  next();
}

module.exports = requireCaptcha;
