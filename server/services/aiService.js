/**
 * aiService.js
 * Generates REAL, subject-accurate exam questions using live AI providers -
 * there is no offline/placeholder fallback.
 *
 * Reliability strategy (in order):
 *   1. Gemini, primary model  - retried with backoff on temporary errors
 *                               (503 overloaded, 429 rate limit, 5xx, timeouts)
 *   2. Gemini, fallback models - different models have separate capacity, so a
 *                               503 on one is often fine on another
 *   3. Ollama Cloud           - retried too, with a longer timeout because
 *                               gpt-oss is a reasoning model
 * If everything fails the caller gets a clear error, never fabricated content.
 *
 * Generation happens per-section (see utils/sectionTypes.js): each section
 * has its own question type and count, so this module is asked for exactly
 * one type/count pair at a time. Marks are attached by the controller from
 * the section's own marksPerQuestion, not from anything returned here.
 */

const { typeInstructions, difficultyInstruction, effectiveLevel } = require("../utils/sectionTypes");
const { findDuplicateIndexes, trimForPrompt } = require("../utils/dedupe");

// ---------- Tunables (all overridable from .env) ----------

// Timeout for ONE Gemini attempt.
const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS) || 30000;
// Timeout for ONE Ollama attempt. Longer than Gemini because gpt-oss "thinks"
// before answering; 25s was too short and caused constant timeouts.
const OLLAMA_TIMEOUT_MS = Number(process.env.OLLAMA_TIMEOUT_MS) || 60000;
// Extra attempts (after the first) per Gemini model / for Ollama.
const GEMINI_RETRIES = Number(process.env.GEMINI_RETRIES ?? 2);
const OLLAMA_RETRIES = Number(process.env.OLLAMA_RETRIES ?? 1);
// Hard ceiling for everything one section does (all providers, all retries).
// The client's request timeout (client/src/api/axios.js) must stay above this.
const TOTAL_BUDGET_MS = Number(process.env.AI_TOTAL_BUDGET_MS) || 110000;

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

// ---------- Helpers ----------

class ProviderError extends Error {
  constructor(message, { status, retryable = false, retryAfterMs, config = false } = {}) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
    this.retryable = retryable; // worth trying the same model again
    this.retryAfterMs = retryAfterMs;
    this.config = config; // key/model problem the developer must fix
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Exponential backoff with jitter: ~1s, ~2s, ~4s ...
function backoffMs(attempt) {
  return Math.min(1000 * 2 ** attempt, 8000) + Math.floor(Math.random() * 500);
}

// fetch with a hard timeout, capped by whatever is left of the overall budget.
async function fetchWithTimeout(url, options, timeoutMs, deadline) {
  const remaining = deadline - Date.now();
  if (remaining < 3000) {
    throw new ProviderError("Ran out of time before the AI could answer.", { retryable: false });
  }
  const effective = Math.min(timeoutMs, remaining);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effective);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err.name === "AbortError") {
      throw new ProviderError(`Request timed out after ${Math.round(effective / 1000)}s.`, { retryable: true });
    }
    // Network-level failure (DNS, connection reset, offline) - often temporary.
    throw new ProviderError(`Network error: ${err.message}`, { retryable: true });
  } finally {
    clearTimeout(timer);
  }
}

function buildPrompt({ topic, category, type, count, customPrompt, difficulty = "mixed", avoid = [] }) {
  const typeField = type === "custom" ? `"mcq" | "msq" | "short" | "coding" | "error-finding"` : `"${type}"`;

  // Coding carries its difficulty inside its own instructions; every other
  // type gets a separate difficulty paragraph.
  const level = effectiveLevel(type, difficulty);
  const difficultyBlock = type === "coding" ? "" : `\n\n${difficultyInstruction(level)}`;

  // Questions that already exist elsewhere in the paper. Without this, each
  // section is written blind and the same concept turns up more than once.
  const existing = trimForPrompt(avoid);
  const avoidBlock = existing.length
    ? `\n\nThese questions ALREADY exist in this paper. Do not repeat, rephrase, or test the same fact or concept as ANY of them - every new question must cover a clearly different concept:\n${existing
        .map((t) => `- ${t}`)
        .join("\n")}`
    : "";
  const distinctLine =
    count > 1 ? `\n\nThe ${count} questions you write must also test clearly different concepts from each other.` : "";

  return `You are an expert exam-setter. Write ${count} genuine, subject-accurate exam question(s) on "${topic}" (category: ${category}).

${typeInstructions(type, customPrompt, difficulty)}${difficultyBlock}${avoidBlock}${distinctLine}

Return ONLY a JSON array of exactly ${count} item(s) (no prose, no markdown fences, no commentary before or after). Each item must have exactly these fields:
{
  "text": string,               // the actual question, real subject content, no marks or difficulty label inside it
  "type": ${typeField},
  "options": string[],
  "correctAnswer": string,
  "explanation": string,
  "difficulty": "easy" | "moderate" | "hard"   // follow the difficulty instruction above; otherwise your honest assessment of this individual question
}`;
}

// Parses the model's text into an array. A bad/truncated reply is marked
// retryable because the very next attempt usually comes back clean.
function extractJsonArray(raw) {
  try {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const start = cleaned.indexOf("[");
    const end = cleaned.lastIndexOf("]");
    const jsonSlice = start !== -1 && end !== -1 ? cleaned.slice(start, end + 1) : cleaned;
    const parsed = JSON.parse(jsonSlice);
    if (!Array.isArray(parsed)) throw new Error("not an array");
    return parsed;
  } catch (err) {
    throw new ProviderError(`AI reply was not valid JSON (${err.message}).`, { retryable: true });
  }
}

// Builds a ProviderError from a failed HTTP response, with a short readable
// reason pulled out of the body.
async function errorFromResponse(response) {
  const status = response.status;
  const rawText = await response.text();
  let detail;
  try {
    const parsed = JSON.parse(rawText);
    detail = parsed?.error?.message || parsed?.message || (typeof parsed?.error === "string" ? parsed.error : null);
  } catch {
    // not JSON (API gateways sometimes return an HTML page)
  }
  if (!detail) {
    const stripped = rawText.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    detail = stripped.slice(0, 200) + (stripped.length > 200 ? "..." : "");
  }

  let retryAfterMs;
  const header = Number(response.headers?.get?.("retry-after"));
  if (Number.isFinite(header) && header > 0) retryAfterMs = header * 1000;

  return new ProviderError(`${status} - ${detail}`, {
    status,
    retryable: RETRYABLE_STATUS.has(status),
    retryAfterMs,
    // 400/401/403 = bad key or bad request; 404 = model name no longer valid.
    config: [400, 401, 403, 404].includes(status),
  });
}

// Runs `attemptFn` up to (1 + retries) times, backing off between tries, and
// only retrying errors that are actually temporary.
async function withRetries(label, retries, deadline, attemptFn) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await attemptFn();
    } catch (err) {
      lastErr = err;
      const canRetry = err instanceof ProviderError && err.retryable && attempt < retries;
      if (!canRetry) throw err;

      // Respect Retry-After, but never wait long - better to move on to the
      // next model/provider than to stall the person staring at a spinner.
      if (err.retryAfterMs && err.retryAfterMs > 10000) throw err;
      const wait = Math.max(err.retryAfterMs || 0, backoffMs(attempt));
      if (Date.now() + wait >= deadline - 3000) throw err;

      console.warn(`${label} failed (${err.message}) - retrying in ${Math.round(wait / 1000)}s (${attempt + 1}/${retries})`);
      await sleep(wait);
    }
  }
  throw lastErr;
}

// ---------- Provider 1: Google Gemini (primary + fallback models) ----------

function geminiModelChain() {
  const primary = process.env.GEMINI_MODEL || "gemini-flash-latest";
  const fallbacks = (process.env.GEMINI_FALLBACK_MODELS ?? "gemini-2.5-flash,gemini-2.5-flash-lite")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return [...new Set([primary, ...fallbacks])];
}

async function callGeminiModel(model, prompt, deadline, temperature = 0.7) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new ProviderError("GEMINI_API_KEY is not set.", { config: true });

  const response = await fetchWithTimeout(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      // Key in a header (not the URL) so it never ends up in logs or error text.
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature, responseMimeType: "application/json" },
      }),
    },
    GEMINI_TIMEOUT_MS,
    deadline
  );

  if (!response.ok) throw await errorFromResponse(response);

  const data = await response.json();
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  if (!text) {
    // Blocked or empty reply - a retry can succeed since output is sampled.
    throw new ProviderError("Gemini returned an empty response (it may have blocked the prompt).", { retryable: true });
  }
  return extractJsonArray(text);
}

async function callGemini(prompt, deadline, failures, temperature) {
  if (!process.env.GEMINI_API_KEY) {
    failures.push("Gemini: GEMINI_API_KEY is not set.");
    return null;
  }
  // Gemini only gets the first half of the budget, so a slow/hanging Gemini
  // can never starve the Ollama backup of time to run.
  const geminiDeadline = Math.min(deadline, Date.now() + Math.floor(TOTAL_BUDGET_MS * 0.5));
  const models = geminiModelChain();
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    // Full retries on the primary model; one retry on each fallback model.
    const retries = i === 0 ? GEMINI_RETRIES : Math.min(1, GEMINI_RETRIES);
    try {
      return await withRetries(`Gemini (${model})`, retries, geminiDeadline, () =>
        callGeminiModel(model, prompt, geminiDeadline, temperature)
      );
    } catch (err) {
      failures.push(`Gemini ${model}: ${err.message}`);
      console.error(`Gemini model ${model} gave up: ${err.message}`);
      // A key problem (401/403) will fail on every model - don't waste time.
      if (err.status === 401 || err.status === 403) break;
    }
  }
  return null;
}

// ---------- Provider 2: Ollama Cloud (secondary fallback) ----------

async function callOllamaOnce(prompt, deadline, temperature = 0.7) {
  const apiKey = process.env.OLLAMA_API_KEY;
  if (!apiKey) throw new ProviderError("OLLAMA_API_KEY is not set.", { config: true });
  const model = process.env.OLLAMA_MODEL || "gpt-oss:20b";

  const body = {
    model,
    messages: [
      { role: "system", content: "You reply with ONLY valid JSON. No prose, no markdown fences, no commentary." },
      { role: "user", content: prompt },
    ],
    stream: false,
    options: { temperature },
  };
  // gpt-oss reasons before answering; "low" cuts that thinking time sharply,
  // which is what makes it fast enough to be a useful backup.
  if (/^gpt-oss/i.test(model)) body.think = process.env.OLLAMA_THINK || "low";

  const response = await fetchWithTimeout(
    "https://ollama.com/api/chat",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    },
    OLLAMA_TIMEOUT_MS,
    deadline
  );

  if (!response.ok) throw await errorFromResponse(response);

  const data = await response.json();
  const text = data.message?.content || "";
  if (!text) throw new ProviderError("Ollama returned an empty response.", { retryable: true });
  return extractJsonArray(text);
}

async function callOllama(prompt, deadline, failures, temperature) {
  if (!process.env.OLLAMA_API_KEY) {
    failures.push("Ollama: OLLAMA_API_KEY is not set.");
    return null;
  }
  try {
    return await withRetries("Ollama", OLLAMA_RETRIES, deadline, () => callOllamaOnce(prompt, deadline, temperature));
  } catch (err) {
    failures.push(`Ollama: ${err.message}`);
    console.error(`Ollama gave up: ${err.message}`);
    return null;
  }
}

// ---------- Public API ----------

// Generates exactly `count` questions of `type` for one section of the paper.
// `customPrompt` is only used when type === "custom" - the person's own
// description of what they want. `difficulty` is "mixed" | "easy" |
// "moderate" | "hard". `avoid` lists questions that already exist in the
// paper so the new ones cover different ground.
async function generateSectionQuestions({ topic, category, type, count, customPrompt, difficulty = "mixed", avoid = [] }) {
  const prompt = buildPrompt({ topic, category, type, count, customPrompt, difficulty, avoid });
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  const failures = [];

  const fromGemini = await callGemini(prompt, deadline, failures);
  if (fromGemini) return fromGemini;

  console.error("Gemini unavailable, falling back to Ollama.");
  const fromOllama = await callOllama(prompt, deadline, failures);
  if (fromOllama) return fromOllama;

  // Full technical detail always goes to the server log.
  console.error("All AI providers failed:\n  " + failures.join("\n  "));

  // The person only sees a short, honest message. If it's a setup problem
  // (bad key / wrong model name) say so; otherwise it's just load.
  const looksLikeConfig = failures.some((f) => /not set|\b(400|401|403|404) -/.test(f));
  const err = new Error(
    looksLikeConfig
      ? `AI generation is misconfigured on the server. Details: ${failures.join(" | ")}`
      : "The AI service is very busy right now. Please try again in a minute."
  );
  err.statusCode = 502;
  throw err;
}

// True when at least one AI provider has a key, so AI features can be offered.
const isConfigured = () => !!(process.env.GEMINI_API_KEY || process.env.OLLAMA_API_KEY);

// Sends any prompt that must be answered with a JSON array, through the same
// Gemini -> Gemini fallbacks -> Ollama chain. Used where the answer isn't a
// set of questions (for example marking written answers). Throws when every
// provider fails; `err.message` is a short reason for the log, not for students.
async function askJsonArray(prompt, { temperature = 0.2, budgetMs = TOTAL_BUDGET_MS } = {}) {
  const deadline = Date.now() + budgetMs;
  const failures = [];
  const fromGemini = await callGemini(prompt, deadline, failures, temperature);
  if (fromGemini) return fromGemini;
  const fromOllama = await callOllama(prompt, deadline, failures, temperature);
  if (fromOllama) return fromOllama;
  throw new Error(failures.join(" | ") || "No AI provider is available.");
}

// Same as above, then checks the result for near-repeats of anything in
// `avoid` (or of each other) and asks for fresh replacements for just those.
// If a replacement still repeats after two tries it is kept rather than
// failing the whole paper - a rare repeat is better than no paper.
async function generateUniqueSectionQuestions(params) {
  const avoid = params.avoid || [];
  const questions = await generateSectionQuestions({ ...params, avoid });

  for (let attempt = 0; attempt < 2; attempt++) {
    const dupes = findDuplicateIndexes(questions, avoid);
    if (!dupes.length) break;

    try {
      const fresh = await generateSectionQuestions({
        ...params,
        count: dupes.length,
        // Everything already used, including this batch, so replacements differ from all of it.
        avoid: [...avoid, ...questions.map((q) => q && q.text)],
      });
      dupes.forEach((questionIndex, k) => {
        if (fresh[k] && fresh[k].text) questions[questionIndex] = fresh[k];
      });
    } catch (err) {
      console.warn(`Could not replace ${dupes.length} repeated question(s): ${err.message}`);
      break;
    }
  }
  return questions;
}

// Regenerate a single question of a given type (or custom description),
// keeping its section/marks untouched - the caller re-attaches those.
// `avoid` should hold every question in the paper, including the one being
// replaced, so the new one is genuinely different.
async function regenerateSingleQuestion({ topic, category, type, customPrompt, difficulty = "mixed", avoid = [] }) {
  const [q] = await generateUniqueSectionQuestions({ topic, category, type, count: 1, customPrompt, difficulty, avoid });
  return q;
}

function validateSectionSet(questions, expectedCount, { allowedTypes } = {}) {
  if (!Array.isArray(questions)) return "AI response was not a list of questions.";
  if (questions.length !== expectedCount) {
    return `Expected ${expectedCount} question(s), got ${questions.length}.`;
  }
  for (const q of questions) {
    if (!q.text) return "A question in the AI response was missing its text.";
    if (allowedTypes && !allowedTypes.includes(q.type)) {
      return `AI returned an unrecognized question type "${q.type}".`;
    }
  }
  return null;
}

// Rough per-generation cost estimate for the admin usage dashboard. Not
// billing-accurate - just enough to show relative AI spend over time.
function estimateCostUSD(questionCount) {
  const COST_PER_QUESTION_USD = 0.004;
  return Number((questionCount * COST_PER_QUESTION_USD).toFixed(4));
}

module.exports = {
  isConfigured,
  askJsonArray,
  generateSectionQuestions,
  generateUniqueSectionQuestions,
  regenerateSingleQuestion,
  validateSectionSet,
  estimateCostUSD,
};
