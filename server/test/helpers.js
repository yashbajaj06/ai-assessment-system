/**
 * Shared test setup. Must be required BEFORE anything from ../ so the env
 * is in place when the app and the JSON store load: every test file gets its
 * own temp data folder and never touches the real server/data-store.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-test-secret-1234";
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "aas-test-"));
process.env.UPLOAD_DIR = path.join(process.env.DATA_DIR, "files");
// Make sure no real provider is ever called from a test. These are set to
// EMPTY STRINGS rather than deleted on purpose: server.js loads the real
// server/.env through dotenv, and dotenv never overrides a variable that is
// already defined - deleting them would let your real keys back in.
for (const key of [
  "GEMINI_API_KEY",
  "OLLAMA_API_KEY",
  "CLOUDINARY_URL",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "SMTP_HOST",
  "SMTP_USER",
  "SMTP_PASS",
  "MONGODB_URI",
]) {
  process.env[key] = "";
}

const bcrypt = require("bcryptjs");
const request = require("supertest");
const app = require("../server");
const { Users } = require("../models");
const generateToken = require("../utils/generateToken");

let counter = 0;

function makeUser(role = "user", extra = {}) {
  counter += 1;
  const user = Users.insert({
    name: `Test ${role} ${counter}`,
    email: `${role}${counter}-${Date.now()}@example.com`,
    password: bcrypt.hashSync("password123", 4),
    role,
    isDisabled: false,
    tokenVersion: 0,
    ...extra,
  });
  return { user, token: generateToken(user) };
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });

// Real 120x40 logo images (generated with Pillow) for logo tests.
const LOGO_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAHgAAAAoCAIAAAC6iKlyAAAAkklEQVR4nO3asQ2DQBAAQWO5DzcDOa7UBbgZ0wkVEP6CxEz6wZ1WF/40r/8H4z3PXuAuhI4IHRE6InRE6IjQkdfRw+/7Hj17+WyjR1yHi44IHRE6InRE6IjQEaEjQkeEjggdEToidEToiNARoSNCR4SOCB0ROiJ0ROiI0BGhI0JHJh/RGy46InRE6IjQEaEjQkd2MDgGOeSWrFcAAAAASUVORK5CYII=";
const LOGO_JPG_BASE64 =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCAAoAHgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDh6KK/QOv1nO87/svk9zm5r9bWtbyfc8mhQ9rfW1j8/KK/QOivB/12/wCnH/k3/wBqdH1L+9+B+flFfoHXw58S/wDko/ib/sL3f/o5q9rJc+/tOcoez5bK+9/0RhWoeySd7nP0UUV9Cc4UUUUAFFFFABRRRQAUUUUAFfoHX5+V+gdfCcbf8uP+3v8A2078F9r5BRRRXwh3BXw58S/+Sj+Jv+wvd/8Ao5q+46+HPiX/AMlH8Tf9he7/APRzV9pwX/Hq+i/M4sb8KOfooor9CPPCiiigAooooAKKKKACiiigAroP+E48a/8AQ4eIP/BlN/8AFUUVE6UKnxxT9RptbB/wnHjX/ocPEH/gym/+Ko/4Tjxr/wBDh4g/8GU3/wAVRRWf1Wh/IvuQ+eXcP+E48a/9Dh4g/wDBlN/8VWHczz3VzLc3M0k88zmSSSRizOxOSxJ5JJ5zRRVwo06esIpeiE23uR0UUVoIKKKKACiiigAooooAKKKKAP/Z";
const logoDataUrl = (type = "png") =>
  type === "png" ? `data:image/png;base64,${LOGO_PNG_BASE64}` : `data:image/jpeg;base64,${LOGO_JPG_BASE64}`;

function samplePayload(overrides = {}) {
  return {
    mode: "manual",
    topic: "Sample Topic",
    category: "technical",
    totalQuestions: 2,
    totalMarks: 3,
    totalDurationMinutes: 30,
    negativeMarking: { enabled: false, value: 0 },
    includeAnswerKey: true,
    branding: {},
    questions: [
      {
        text: "What is 2 + 2?",
        type: "mcq",
        options: ["3", "4", "5", "6"],
        correctAnswer: "4",
        explanation: "Basic arithmetic.",
        difficulty: "easy",
        marks: 1,
        section: "Section A: Multiple Choice Questions (MCQ)",
      },
      {
        text: "Explain recursion in one sentence.",
        type: "short",
        options: [],
        correctAnswer: "A function that calls itself.",
        explanation: "",
        difficulty: "moderate",
        marks: 2,
        section: "Section B: Custom Questions",
      },
    ],
    ...overrides,
  };
}

module.exports = { app, request, makeUser, auth, samplePayload, LOGO_PNG_BASE64, LOGO_JPG_BASE64, logoDataUrl, Users };
