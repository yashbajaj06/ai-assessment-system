const express = require("express");
const ctrl = require("../controllers/batchController");

// Mounted in server.js behind requireAuth + requireTeacher: batches and
// candidates belong to trainers (and the admins above them).
const batches = express.Router();
batches.get("/", ctrl.listBatches);
batches.post("/", ctrl.createBatch);
batches.get("/:id", ctrl.getBatch);
batches.patch("/:id", ctrl.updateBatch);
batches.delete("/:id", ctrl.deleteBatch);
batches.get("/:id/results", ctrl.batchResults);
batches.get("/:id/results.csv", ctrl.batchResultsCsv);
batches.post("/:id/candidates", ctrl.addCandidates);
batches.delete("/:id/candidates/:candidateId", ctrl.removeCandidate);
batches.post("/:id/assessments", ctrl.addAssessment);
batches.delete("/:id/assessments/:assessmentId", ctrl.removeAssessment);

const candidates = express.Router();
candidates.get("/", ctrl.listCandidates);
candidates.post("/", ctrl.createCandidate);
candidates.post("/bulk", ctrl.createCandidates);
candidates.post("/:id/reset-password", ctrl.resetCandidatePassword);
candidates.patch("/:id/toggle-disable", ctrl.toggleCandidate);

const people = require("express").Router();
const person = require("../controllers/personController");
people.get("/", person.listPeople);
people.post("/", person.createPerson);
people.post("/bulk", person.createPeople);
people.patch("/:id", person.updatePerson);
people.delete("/:id", person.deletePerson);
people.post("/:id/password", person.setPersonPassword);
people.patch("/:id/toggle-disable", person.togglePerson);

module.exports = { batches, candidates, people };
