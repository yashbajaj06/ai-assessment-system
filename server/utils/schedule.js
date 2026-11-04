// "not_started", "open" or "closed", from an assessment's opening and closing times.
function scheduleStatus(schedule) {
  const now = new Date();
  if (schedule && schedule.startsAt && now < new Date(schedule.startsAt)) return "not_started";
  if (schedule && schedule.endsAt && now > new Date(schedule.endsAt)) return "closed";
  return "open";
}

module.exports = { scheduleStatus };
