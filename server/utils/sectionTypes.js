// The question types a section can be built from, and the labels used
// when printing a section header on the exported paper. "custom" lets the
// person describe what they want in their own words instead of picking one
// of the four fixed formats - the AI then picks whichever concrete type
// (mcq/msq/short/coding/error-finding) best fits that description, per
// question, so QUESTION_TYPES below is the set it's allowed to choose from.
const SECTION_TYPES = ["mcq", "msq", "error-finding", "coding", "custom"];
const QUESTION_TYPES = ["mcq", "msq", "short", "coding", "error-finding"];

// "mixed" = the AI decides per question (coding then defaults to medium).
// "moderate" is the internal name for what the UI calls "Medium".
const DIFFICULTIES = ["mixed", "easy", "moderate", "hard"];
const QUESTION_DIFFICULTIES = ["easy", "moderate", "hard"];

// The level a section actually asks for. Coding has no "mixed" - it defaults
// to medium, because that is what a coding section is meant to be.
function effectiveLevel(type, difficulty) {
  const d = DIFFICULTIES.includes(difficulty) ? difficulty : "mixed";
  if (d !== "mixed") return d;
  return type === "coding" ? "moderate" : "mixed";
}

const CODING_LEVELS = {
  easy: `Write easy coding problems, comparable to a LeetCode "Easy": one clear idea (for example a single pass over an array or string, counting with a hash map, a simple simulation, or a basic use of sorting) that a beginner can solve in a few lines. They must still be real problems with a small twist, not trivial one-liners such as adding two numbers or reversing a string.`,
  moderate: `Write medium-difficulty coding problems, comparable to a LeetCode "Medium": a solid algorithmic or data-structure problem that needs a real idea (for example hashing, two pointers, sliding window, sorting with a twist, stack or queue, binary search, BFS/DFS on a grid or graph, greedy choice, or basic dynamic programming). Do NOT write beginner exercises such as summing a list, reversing a string, finding a maximum, or checking a palindrome.`,
  hard: `Write hard coding problems, comparable to a LeetCode "Hard": the obvious approach fails and the solution needs a non-obvious idea or a combination of techniques (for example advanced dynamic programming, shortest paths or union-find on graphs, binary search on the answer, monotonic stacks, or a greedy choice that needs careful justification). Use constraints that force an efficient solution (for example N up to 100000 or more).`,
};

// Difficulty wording for every non-coding type (coding carries its own, above).
function difficultyInstruction(difficulty) {
  switch (difficulty) {
    case "easy":
      return `Difficulty: every question must be EASY - direct recall of a core definition or fact, or a very simple application, answerable by a beginner without multi-step reasoning. Set "difficulty" to "easy" on every item.`;
    case "moderate":
      return `Difficulty: every question must be MODERATE - it needs real understanding and applying a concept, not just recall, and wrong options (where there are options) should reflect common misunderstandings. Set "difficulty" to "moderate" on every item.`;
    case "hard":
      return `Difficulty: every question must be HARD - it needs deeper understanding, multi-step reasoning, edge cases, or subtle distinctions between similar ideas, but not obscure trivia. Set "difficulty" to "hard" on every item.`;
    default:
      return `Difficulty: vary it across the questions - a sensible spread of easy, moderate and hard - and report each question's honest difficulty in "difficulty".`;
  }
}

const TYPE_LABELS = {
  mcq: "Multiple Choice Questions (MCQ)",
  msq: "Multiple Choice Questions (Multiple Correct)",
  "error-finding": "Error Finding Questions",
  coding: "Coding Questions",
  custom: "Custom Questions",
};

function typeInstructions(type, customPrompt, difficulty = "mixed") {
  switch (type) {
    case "mcq":
      return `Write standard multiple-choice questions with exactly 4 options and exactly ONE correct answer. Return "correctAnswer" as the exact text of the single correct option. Set "type" to "mcq" on every item.`;
    case "msq":
      return `Write multiple-choice questions with 4 to 6 options where MORE THAN ONE option is correct (at least 2 correct options). Return "correctAnswer" as a comma-separated list of the exact text of every correct option, e.g. "Option A, Option C". Set "type" to "msq" on every item.`;
    case "error-finding":
      return `Write a short code snippet, statement, or piece of logic that contains exactly one deliberate error (a bug, a logical mistake, or an incorrect fact). Ask the student to identify and correct the error. Leave "options" as an empty array. "correctAnswer" should state the error and its fix; "explanation" should explain why it's wrong. Set "type" to "error-finding" on every item.`;
    case "coding": {
      const level = effectiveLevel("coding", difficulty);
      return `${CODING_LEVELS[level]}

The problem must be solvable in ANY programming language:
- Never mention or require a specific language, library, framework or special built-in (no NumPy, PyTorch, pandas, regex libraries, and so on).
- Use only plain inputs: integers, strings, arrays/lists, matrices, or simple graphs given as edge lists.
- Describe input and output as language-neutral text (for example "first line contains N, the second line contains N integers"), not as a function signature in one language.

Lay each question text out on separate lines with these parts: a short problem statement; "Input:" with the exact format; "Output:" with the exact format; "Constraints:" with concrete sizes (for example 1 <= N <= 100000) chosen so that an obvious brute-force solution is too slow when that is the point of the problem; and at least one "Example:" showing sample input, sample output and a one-line explanation of why.

If the topic is a technical subject (for example machine learning, databases or networking), turn one of its ideas into a pure algorithmic task over plain numbers or arrays, so the student needs only logic, no domain library. If the topic is general, pick a fitting algorithmic theme.

Leave "options" as an empty array. "correctAnswer" must be a language-neutral reference solution written as clear pseudocode with short comments, one step per line, indentation preserved, and no syntax or library tied to a single language. "explanation" must state the key idea plus the time and space complexity. Set "type" to "coding" and "difficulty" to "${level}" on every item.`;
    }
    case "custom":
      return `The person has described exactly what they want, in their own words:
"${customPrompt}"

Follow that description precisely - it overrides everything else about format. For each question, pick whichever of these five formats fits best and set "type" accordingly:
- "mcq": single correct answer, exactly 4 options, "correctAnswer" is the one correct option's exact text.
- "msq": multiple correct answers, 4-6 options, "correctAnswer" is a comma-separated list of the correct options' exact text.
- "short": an open-ended short-answer question. Leave "options" empty.
- "coding": a language-independent coding problem at the difficulty required below (medium if none is required), with plain inputs, no library or language named, Input/Output/Constraints/Example sections, and "correctAnswer" as language-neutral pseudocode. Leave "options" empty.
- "error-finding": a snippet containing one deliberate error to find and fix. Leave "options" empty.
Pick a single consistent format for all of them unless the description itself implies a mix.`;
    default:
      return `Write short-answer questions. Leave "options" as an empty array. Set "type" to "short" on every item.`;
  }
}

module.exports = {
  SECTION_TYPES,
  QUESTION_TYPES,
  DIFFICULTIES,
  QUESTION_DIFFICULTIES,
  TYPE_LABELS,
  effectiveLevel,
  difficultyInstruction,
  typeInstructions,
};
