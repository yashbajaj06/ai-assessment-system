/**
 * All "models" are just named collections backed by the configured
 * store (see ../data/index.js: MongoDB when MONGODB_URI is set, otherwise a local JSON file). No schema enforcement here - each
 * controller is responsible for shaping the objects it inserts, same as
 * before but without Mongoose doing the validation for us.
 */
const { Collection } = require("../data");

const Users = new Collection("users");
const Assessments = new Collection("assessments");
const Questions = new Collection("questions");
const ModerationLogs = new Collection("moderationLogs");
const Settings = new Collection("settings");
const Batches = new Collection("batches");
// Small bookkeeping records (which one-time start-up tasks have already run).
const Meta = new Collection("meta");

module.exports = { Users, Assessments, Questions, ModerationLogs, Settings, Batches, Meta };
