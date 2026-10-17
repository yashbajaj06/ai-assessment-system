// An online attempt's result stays hidden from the student until the teacher
// finalizes it. New attempts are saved with `finalizedAt: null`. Attempts saved
// before this rule existed have no such field at all; they were already visible
// to their students, so they count as final.
function isFinal(attempt) {
  if (!attempt) return false;
  if (!Object.prototype.hasOwnProperty.call(attempt, "finalizedAt")) return true;
  return !!attempt.finalizedAt;
}

module.exports = { isFinal };
