const express = require("express");
const ctrl = require("../controllers/adminController");
const { requireAuth } = require("../middleware/authMiddleware");
const { requireAdmin } = require("../middleware/roleMiddleware");

const router = express.Router();

// Every route below runs requireAuth THEN requireAdmin - a client token gets
// a 403, not the data, even if it hits the URL directly (Section 7.2).
router.use(requireAuth, requireAdmin);

router.get("/users", ctrl.listUsers);
router.patch("/users/:id/toggle-disable", ctrl.toggleDisableUser);

router.get("/assessments", ctrl.listAllAssessments);

router.get("/questions", ctrl.listQuestionsForModeration);
router.patch("/questions/:id/moderate", ctrl.moderateQuestion);

router.get("/stats", ctrl.getStats);
router.get("/analytics", ctrl.getAnalytics);

router.get("/settings", ctrl.getPlatformDefaults);
router.put("/settings", ctrl.updatePlatformDefaults);

router.get("/backup", ctrl.getBackup);

module.exports = router;
