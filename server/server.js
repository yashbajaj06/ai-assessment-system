require("dotenv").config();
const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const helmet = require("helmet");
const compression = require("compression");
const rateLimit = require("express-rate-limit");
const { backend } = require("./data");
const { notFound, errorHandler } = require("./middleware/errorHandler");
const sanitizeBody = require("./middleware/sanitize");
const logger = require("./utils/logger");

const authRoutes = require("./routes/authRoutes");
const assessmentRoutes = require("./routes/assessmentRoutes");
const adminRoutes = require("./routes/adminRoutes");
const batchRoutes = require("./routes/batchRoutes");
const accounts = require("./services/accountService");
const { requireAuth } = require("./middleware/authMiddleware");
const { requireTeacher } = require("./middleware/roleMiddleware");

// ---------- Boot-time environment validation ----------
// JWT_SECRET is the one thing that MUST be set correctly for the app to be
// secure at all (an empty/default secret means anyone can forge an admin
// token) - fail loudly and immediately rather than silently running insecure.
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  logger.error("JWT_SECRET is missing or too short (needs 16+ characters). Refusing to start.");
  process.exit(1);
}
if (!process.env.GEMINI_API_KEY && !process.env.OLLAMA_API_KEY) {
  logger.warn("Neither GEMINI_API_KEY nor OLLAMA_API_KEY is set - AI question generation will fail until at least one is configured.");
}

logger.info(`Database: ${backend.describe()}.`);
// On a host with no persistent disk the local JSON file is wiped on every
// deploy and restart. Say so loudly rather than let someone find out later.
if (process.env.NODE_ENV === "production" && !process.env.MONGODB_URI && !process.env.DATA_DIR) {
  logger.warn("Running in production on the local file database with no DATA_DIR. Everything will be lost on the next deploy or restart. Set MONGODB_URI (a free MongoDB Atlas cluster works) or mount a persistent disk and set DATA_DIR.");
}

const app = express();

// Trust the first proxy hop (needed for correct req.ip behind a reverse
// proxy / load balancer, which the per-IP guest cap and rate limiters rely on).
app.set("trust proxy", 1);

app.use(helmet());
app.use(compression());
// CLIENT_URL is the address of the website (the Vercel URL). Several can be
// given, separated by commas, e.g. your Vercel address and a custom domain.
// Requests with no Origin header (health checks, curl) are always allowed.
const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:5173")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);
app.use(
  cors({
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin)),
    credentials: true,
  })
);
app.use(express.json({ limit: "2mb" }));
app.use(sanitizeBody);
if (process.env.NODE_ENV !== "test") app.use(morgan("dev"));

// Broad safety net on the whole API. Auth and AI-generation routes carry
// their own tighter, purpose-specific limiters (see rateLimiters.js) on top
// of this.
// (Skipped under test: one test file makes far more requests than a real visitor would.)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
});
app.use("/api", apiLimiter);

app.get("/api/health", (req, res) => res.json({ status: "ok", time: new Date().toISOString() }));

app.use("/api/auth", authRoutes);
app.use("/api/assessments", assessmentRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/batches", requireAuth, requireTeacher, batchRoutes.batches);
app.use("/api/candidates", requireAuth, requireTeacher, batchRoutes.candidates);
app.use("/api/people", requireAuth, requireTeacher, batchRoutes.people);
// A logged-in student's own attempts across all assessments
const attemptCtrl = require("./controllers/attemptController");
const batchCtrl = require("./controllers/batchController");
app.get("/api/my-assignments", requireAuth, batchCtrl.myAssignments);
app.get("/api/my-attempts", requireAuth, attemptCtrl.listMyAttempts);
app.get("/api/my-attempts/:attemptId", requireAuth, attemptCtrl.getMyAttempt);
app.get("/api/my-attempts/:attemptId/marksheet.pdf", requireAuth, attemptCtrl.myMarksheet);

app.use(notFound);
app.use(errorHandler);

// Only start listening when run directly (`node server.js`). Tests import
// `app` and drive it in-process, so they never bind a port.
if (require.main === module) {
  const PORT = process.env.PORT || 5000;

  (async () => {
    // MongoDB must be connected and loaded before the first request arrives.
    try {
      await backend.init();
    } catch (err) {
      logger.error(`Could not start the database (${err.message}). Check MONGODB_URI, or remove it to use the local file database.`);
      process.exit(1);
    }
    try {
      const done = accounts.runStartupTasks();
      if (done.released) logger.info(`Released ${done.released} old account(s). Their emails can sign up again.`);
    } catch (err) {
      logger.error(`Start-up account tasks failed: ${err.message}`);
    }
    try {
      // Set RESTORE_RELEASED_ACCOUNTS=true on the server to undo the one-time account release.
      if (String(process.env.RESTORE_RELEASED_ACCOUNTS || "").toLowerCase() === "true") {
        const back = accounts.restoreAccounts();
        logger.warn(`RESTORE_RELEASED_ACCOUNTS: restored ${back.restored} account(s)${back.skipped.length ? `, skipped ${back.skipped.length} whose email is already used again` : ""}. Remove that variable now.`);
      }
    } catch (err) {
      logger.error(`Could not restore accounts: ${err.message}`);
    }
    try {
      const pw = await accounts.applySuperAdminPassword();
      if (pw === "too_short") logger.warn("SUPER_ADMIN_PASSWORD is shorter than 8 characters, so it was ignored.");
      else if (pw) logger.warn(`SUPER_ADMIN_PASSWORD applied (${pw}). Remove that variable from the server settings now.`);
    } catch (err) {
      logger.error(`Could not apply SUPER_ADMIN_PASSWORD: ${err.message}`);
    }
    const server = app.listen(PORT, () => logger.info(`Server running on http://localhost:${PORT}`));

    // Graceful shutdown - finish in-flight requests, then make sure every
    // change has reached the database, instead of dropping them when the
    // process is asked to stop (Ctrl+C locally, or a deploy/restart signal).
    function shutdown(signal) {
      logger.info(`${signal} received, shutting down gracefully...`);
      server.close(async () => {
        try {
          await backend.close();
        } catch (err) {
          logger.error(`Could not save the last changes to the database: ${err.message}`);
        }
        logger.info("Server closed.");
        process.exit(0);
      });
      // Don't hang forever if a connection never closes on its own.
      setTimeout(() => process.exit(1), 10000).unref();
    }
    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
  })();
}

module.exports = app;
