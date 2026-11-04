/**
 * Who may open an assessment that has been given to batches.
 *
 * An assessment that is in no batch works as before: anyone with the link.
 * Once it is assigned to a batch it is for that batch's candidates only, each
 * of whom gets one attempt. The owner and admins can still open it to preview.
 */
const { Batches } = require("../models");
const { roleOf, isAdminOrAbove } = require("../utils/roles");

const batchesOfAssessment = (assessmentId) => Batches.find((b) => (b.assessmentIds || []).includes(assessmentId));

const isBatchOnly = (assessment) => batchesOfAssessment(assessment._id).length > 0;

// Returns { status, message } to refuse, or null to let the person through.
function accessProblem(assessment, user) {
  const batches = batchesOfAssessment(assessment._id);
  if (batches.length === 0) return null;
  if (!user) return { status: 401, message: "This assessment is for a batch. Please log in with your candidate account." };
  if (user._id === assessment.user || isAdminOrAbove(user)) return null;
  if (batches.some((b) => (b.candidateIds || []).includes(user._id))) return null;
  return { status: 403, message: "This assessment hasn't been given to you." };
}

// A candidate gets one attempt at a batch assessment.
const limitedToOneAttempt = (assessment, user) =>
  !!user && roleOf(user) === "candidate" && isBatchOnly(assessment);

module.exports = { batchesOfAssessment, isBatchOnly, accessProblem, limitedToOneAttempt };
