# AI Assessment System

A full-stack app that generates exam-ready question papers with AI (or lets you
build your own), and exports them as matching PDF/DOCX files. Built from the
project roadmap: React + Express, JWT auth with two roles (user and admin), a
section-based paper builder (MCQ / multi-correct MCQ / error-finding / coding / a free-text custom type,
each with its own marks), a manual question builder, save & history, randomized
versions, negative marking, branding headers, a shareable auto-scored attempt
link, and a full admin panel.

## Stack

- **Frontend:** React 18 + Vite + Tailwind CSS, `react-router-dom`, `axios`,
  `recharts` (admin analytics), `react-hot-toast`. Light theme throughout with
  a glassmorphism "3D tilt" card component (`ThreeDCard.jsx`) used across the app.
- **Backend:** Node.js + Express, JWT auth (with account lockout and
  password-change token invalidation), `helmet` + `compression`, per-route
  rate limiting, request body sanitization, `pdfkit` for PDF export, `docx`
  for Word export.
- **Storage:** a small embedded JSON-file database (`server/data/jsonStore.js`) —
  **no MongoDB, no separate database service to install or run.** All data
  (users, assessments, questions, moderation logs) lives in one file,
  `server/data-store/db.json`, created automatically the first time the
  server starts. Good for a college project or single-machine deployment;
  see the note at the bottom if you ever need to scale past that.
- **AI:** every "Generate for me" request calls Google Gemini (`GEMINI_API_KEY`)
  first for real, subject-accurate questions. If Gemini fails for any reason
  (bad key, rate limit, network), it automatically retries with Ollama Cloud
  (`OLLAMA_API_KEY`, `gpt-oss:20b` — chosen for speed) as a backup. There is
  no offline placeholder generator — if both providers fail, the request
  returns a clear error instead of fabricated content.

## Project structure

```
ai-assessment-system/
├── server/                  Express API
│   ├── data/jsonStore.js    the embedded file database
│   ├── data-store/db.json   created automatically on first run (not in git)
│   ├── models/index.js      Users, Assessments, Questions, ModerationLogs
│   ├── middleware/          auth + role guards, error handler
│   ├── services/            aiService, pdfService, docxService
│   ├── controllers/         auth, assessment, admin
│   ├── routes/
│   └── server.js
└── client/                  React app
    └── src/
        ├── api/axios.js
        ├── context/AuthContext.jsx
        ├── components/      Navbar, ThreeDCard, QuestionCard, guards...
        └── pages/           Landing, Login/Signup, Generate, Build, Preview,
                              History, AttemptAssessment, Leaderboard, admin/*
```

## Running it locally

Only Node.js (v18+) is required — no database to install.

### 1. Backend

```bash
cd server
npm install
npm run dev
```
That's it — a working `.env` (with a random `JWT_SECRET` already generated)
is already included in this download. Server runs on `http://localhost:5000`.
On first start it also creates `server/data-store/db.json` automatically —
nothing else to configure.

### 2. Frontend

```bash
cd client
npm install
npm run dev
```
Its `.env` is included too. App runs on `http://localhost:5173`.

### 3. Create an admin account

Regular signup always creates a `role: "user"` account — this is intentional
(Section 4 of the roadmap: admin is never granted through signup). To make
someone an admin:

1. Sign up normally through the app.
2. Stop the server.
3. Open `server/data-store/db.json` in any text editor, find that user
   under `"users"`, and change `"role": "user"` to `"role": "admin"`.
4. Save the file and restart the server (`npm run dev`), then log out and
   back in — the Admin tab will appear in the navbar.

## What's implemented

- **Section-based generation** — describe the paper as sections: pick a question type (MCQ, multi-correct MCQ, error-finding, coding, or Custom — describe it), how many questions of that type, and how many marks each is worth. For a Custom section you write what you want in your own words (e.g. "5 true/false statements on deadlocks"); the AI picks whichever concrete format (MCQ, multi-correct, short answer, coding, or error-finding) fits that description best, per question. Marks always come from the section, never from a question's difficulty — a "hard" question can still be worth just 1 mark if that's what its section pays. Every question is real, AI-researched content — never placeholder text.
- **Manual builder ("Build Your Own")** — add/edit/reorder/delete questions across all four types (plus a plain descriptive type), same export pipeline.
- **Two categories only** — Technical and Non-Technical. Coding is a question type available under Technical, not a separate category.
- **Difficulty is internal only** — the AI still tags each question's difficulty for its own variety, but it's never shown on the exported paper or in the preview, and never affects marks.
- **Marks shown at the right margin** — on both the PDF and DOCX, marks appear right-aligned next to the question (e.g. `[3 marks]`), not as a prefix in front of it, and each section prints its own header (Section A, B, C...).
- **Answer key toggle, optional duration.**
- **Question regeneration** — regenerate a single question of the same type without redoing the whole section.
- **Randomized versions** — shuffle 2–3 versions of the same paper.
- **Negative marking option.**
- **Branding header** — institute name / exam title on the exported file.
- **Save & history** — logged-in users can save, view, and revisit past assessments.
- **Shareable attempt link with exam integrity controls** — a public link where anyone can attempt the paper online, with auto-scoring for MCQ (single correct) and MSQ (multiple correct) questions; error-finding and coding are left for an instructor to grade. From History → "Share settings" the owner can optionally require: a one-time access code, one attempt per email (re-enforced server-side on submit, not just on start), and a scheduled open/close window. Every student who starts an attempt gets their own independently shuffled option order per MCQ/MSQ question (scoring compares answer text, not position, so this never affects correctness).
- **Guest usage cap** — a configurable number of free generations before login is required (`GUEST_FREE_GENERATIONS`).
- **Admin panel** — user list + disable toggle (with search & pagination), all-assessments view (search & pagination), question moderation queue (approve/edit/flag/remove) with an audit trail (`ModerationLog`), a usage-stats dashboard (topic breakdown, category split, daily volume charts, estimated AI spend), and a platform-settings page (max sections per request, allowed categories).
- **Role security** — every admin route runs `requireAuth` then `requireAdmin`; a client token gets a 403, not the data, even hitting the URL directly.
- **User profile** — edit name/institute and change password from a dedicated Profile page.
- **History management** — search by topic, filter by category, paginate, delete a saved assessment, or reopen one to re-export/re-download.
- **More export formats** — PDF, DOCX, JSON, and CSV, all from the same question data.
- **Timed online attempts** — the shareable attempt link shows a live countdown when the paper has a duration set, and auto-submits when time runs out.
- **Leaderboard** — top 10 scorers for any shareable link, linked from both the attempt page and the owner's history.
- **AI usage tracking** — each AI-generated paper gets a rough cost estimate, aggregated on the admin stats dashboard.

## Backend hardening

Beyond the features above, the API itself has several production-minded
protections:

- **Account lockout** — 5 consecutive wrong passwords locks the account for
  15 minutes (`423 Locked`), even if the 6th attempt uses the correct
  password. Clears automatically once the lockout window passes, or on a
  successful login after that.
- **Token invalidation on password change** — every JWT carries a
  `tokenVersion`. Changing your password bumps it server-side, which
  instantly invalidates every token issued before that point — anyone
  logged in elsewhere (another browser, a stolen token) is signed out. The
  tab that made the change gets a fresh token back in the response so it
  isn't logged out by its own action.
- **Per-route rate limiting** — a broad limiter covers the whole API, with
  tighter limits layered on top for the two kinds of routes that actually
  need them: auth (`/api/auth/*` — brute-force / enumeration protection) and
  AI generation (`/api/assessments/generate`, `/regenerate-question` — these
  cost real money and provider rate limit, so they're capped more strictly
  than everything else).
- **Security headers & compression** — `helmet` sets standard protective
  headers (`X-Content-Type-Options`, etc.) and hides `X-Powered-By`;
  `compression` gzips responses.
- **Request body sanitization** — every request body is stripped of
  `__proto__`, `constructor`, `prototype`, and `$`-prefixed keys before it
  reaches a controller, closing off prototype-pollution-style payloads
  against any endpoint that spreads `req.body` into an object (e.g. admin
  settings).
- **Boot-time environment validation** — the server refuses to start if
  `JWT_SECRET` is missing or under 16 characters (a weak secret means
  anyone can forge an admin token), and warns clearly if neither AI
  provider key is configured.
- **Hardened data layer** — `server/data/jsonStore.js` now writes
  atomically (temp file + rename, so a crash mid-write can never corrupt
  `db.json`) and keeps an in-memory id → index map per collection, so
  `findById` — used on essentially every authenticated request to resolve
  the JWT's user id — is O(1) instead of scanning the whole collection.
  Verified with 1,000 inserts: ~0.3ms total for 1,000 lookups.
- **Graceful shutdown** — `SIGINT`/`SIGTERM` let in-flight requests finish
  before the process exits, instead of dropping them.
- **Consistent error handling** — `utils/appError.js` and
  `utils/catchAsync.js` give new routes a clean way to throw expected
  errors; `middleware/errorHandler.js` logs full details server-side always,
  but only echoes the real error message to the client for *operational*
  errors — unexpected bugs get a generic message in production instead of
  leaking stack traces or library internals.

## Account recovery, verification, and backups

- **Password reset** — "Forgot password?" on the login page sends a reset
  link (`CLIENT_URL/reset-password/:token`). The endpoint always returns
  the same generic message whether or not the email exists, so it can't be
  used to find out who has an account. The link expires in 1 hour, is
  single-use, and resetting a password signs out every existing session
  (same `tokenVersion` mechanism as changing your password from Profile).
- **Email verification** — every new signup gets a verification link
  (`CLIENT_URL/verify-email/:token`, 24-hour expiry). It's informational,
  not a login gate — `isEmailVerified` just comes back on `/auth/me` for
  future features to check. An unverified account sees a banner on the
  Profile page with a "Resend verification email" button.
- **No real email account needed to develop or demo this** — if
  `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS` aren't set in `.env` (the default),
  the server logs the reset/verification link to the console instead of
  sending real email, so the whole flow works end-to-end immediately. Fill
  those three in with any SMTP provider (Gmail app password, SendGrid,
  Mailgun, your own server) to send real email instead.
- **Self-hosted CAPTCHA on signup and login** — a simple arithmetic
  challenge (`GET /api/auth/captcha`), answer hashed and held server-side
  for 5 minutes, one-shot (consumed on first check whether right or wrong).
  No third-party account or API key needed. If real reCAPTCHA/hCaptcha
  keys are ever added, only `middleware/captcha.js` needs to change — every
  route already calls `requireCaptcha()` the same way.
- **Admin database backup** — Admin → Settings → "Download backup" (or
  `GET /api/admin/backup`) streams the entire current database as a JSON
  file. Deliberately includes everything, hashed passwords included — a
  backup that left those out couldn't actually restore a working system;
  this is the same reason any real database backup contains hashed
  credentials too.

## Stored files, logos, platform limits and analytics

- **Stored PDF/DOCX for saved assessments** — "Save to account" now also
  renders and keeps a PDF and a DOCX copy. History shows **PDF** and **DOCX**
  buttons that download the stored copy (rebuilt automatically if it was ever
  lost). Downloads go through `GET /api/assessments/:id/files/:format`, owner
  only — the files are never behind a public link. They are deleted with the
  assessment, and dropped when an admin edits or removes one of its questions
  so a stale copy can't be served. If storing a file fails, the save itself
  still succeeds.
  - **Where files live:** local disk by default (`DATA_DIR/files`, which is
    `server/data-store/files` unless you set `DATA_DIR`). Set `CLOUDINARY_URL`
    in `server/.env` to keep them on Cloudinary instead — no code change.
    Cloudinary files are fetched back through the app, but the underlying
    Cloudinary link is unlisted rather than private, so use local disk if the
    answer keys must never sit at any URL.
  - Local files are **not** inside the admin "Download backup" JSON — back up
    the `files` folder too, or rely on the automatic rebuild.
- **Logo on exports** — Generate and Build Your Own both have a "Branding"
  section with an optional logo upload (PNG, JPEG, WebP or GIF). The browser
  shrinks it first; the server only accepts real PNG/JPEG data up to 500 KB
  and checks the file's actual bytes, not its name. The logo is centred above
  the institute name on both the PDF and the DOCX, and is kept with saved
  assessments.
- **Platform limits (Admin → Settings)** — max questions per request, max
  sections per request and the allowed categories are now saved in the
  database (they survive restarts) and enforced for everyone, guests
  included, on generation, manual build and single-question regeneration. The
  forms read the limits from `GET /api/assessments/settings`, hide turned-off
  categories and stop "Add section" / "Add question" at the limit. Admins can
  lower the limits but never raise them past 150 questions / 20 sections.
- **Analytics (Admin → Overview → "Trends & topics")** — pick 7, 30, 90 or 180
  days. You get totals with a comparison to the previous period of the same
  length, daily charts (assessments, questions, new users, estimated AI
  spend) with every day shown, a topic × week heatmap (full 7-day windows,
  newest on the right) and a table view of the daily numbers. Topics that
  differ only by capitalisation are counted as one. Days are bucketed in UTC.
  Served by `GET /api/admin/analytics?days=30`.

## Taking assessments online

Share an assessment from **History -> Share settings**. Students open the link (or paste it into the **Student panel** on the Home page), enter a name (and email if you require one) and start. Everything is marked on the server.

**Results are published by the teacher.** After submitting, a student sees only "Submitted" and a receipt code, never marks. The teacher opens **History -> Results**, reviews each paper, changes any marks that need changing (written answers, and an automatic MCQ mark can be overruled; clearing the box puts the automatic mark back) and then clicks **Finalize**. Only then can the student see the result, through **My attempts** (if they were logged in) or **Home -> Student panel -> Check my result** with the receipt code. A paper with written answers still waiting for marks can't be finalized. **Finalize all ready** publishes every fully marked paper at once, and **Withdraw** takes a published result back. The leaderboard, the marksheet PDF and the "email every student a marksheet" option all wait for finalizing too. Attempts saved before this rule existed are treated as already final.

- **Scoring:** MCQ and multiple-answer questions are marked automatically using each question's own marks. Multiple-answer questions need the exact set. Negative marking only applies to answered, wrong questions; blanks lose nothing. The final score is never below 0.
- **Written answers** (short, coding, error-finding) wait for you. Open **History -> Results**, expand a student, enter marks (0 to the question's marks) and save. The student sees nothing until you finalize.
- **Privacy:** a student only ever sees their own marks. The public leaderboard (all names and scores) is off by default; turn it on in Share settings if you want it.
- **Results page:** every attempt, average / highest / lowest, per-student answers, delete an attempt, and CSV download (opens in Excel; text starting with = + - @ is neutralised).
- **Student result (after you finalize):** score out of total, percentage, and a question-by-question review. Turn the review off in Share settings if the link is still open to other students.
- **Timer:** the start time is in a signed token, so the server rejects submissions after the time limit (60 s grace). Refreshing the page keeps answers and the running clock.

Known limits: a student who gives no email and clears their browser data can start a fresh clock; an expired session also starts fresh. The review shows correct answers, so a student can pass them on.

## Students, analytics, anti-cheating and coding tests

- **Student accounts:** a logged-in student's name and email are filled in, attempts are saved to the account, and **My attempts** lists their own marks (and answer review, if the teacher allows it). Guests can still attempt with a name and email. With "one attempt per email", the account counts too.
- **Question analysis:** on the Results page, the share of students who got each question right, how often each option was picked, the average grade for written questions, and the three questions to re-teach.
- **Anti-cheating (in Share settings):** shuffle question order per student, and count how often a student leaves the tab (shown in the Results table and CSV). Students are told tracking is on. It is a signal only: it comes from the browser and can be bypassed.
- **Admin:** the Assessments page shows attempts, average score and how many need grading for every assessment, with a link to its results; the Stats page shows platform totals. Admins can open, grade, export and delete attempts on any assessment, but only the owner changes share settings.
- **Coding questions with test cases:** in Build Your Own, add test cases (input and expected output, optionally hidden) to a coding question. Students write JavaScript that reads `input` and prints with `console.log`; marks are given in proportion to the tests passed, and the teacher can still change the mark. Questions without test cases are graded by hand as before.

Student code runs in a separate Node process started with `--permission` (no file access, no child processes), an empty environment, a 64 MB memory cap, a 2 second limit per test and a capped output size. This needs Node 22.13 or newer (`render.yaml` is set to 22). On an older Node the runner switches itself off and coding answers wait for manual grading; it never runs student code without the sandbox. The sandbox does not block network access, so keep secrets out of the server's reach and consider this when deciding who may share links.

## Login page

- **Sign in with Google:** set `GOOGLE_CLIENT_ID` in `server/.env` (see `.env.example` for the Google Cloud steps). The server checks Google's signature, expiry and that the token was issued for your client id, and only accepts verified emails. A matching email logs into the existing account; a new one creates a normal student account. Leave it blank and the button simply doesn't appear. After adding the package, run `npm install` in `server`.
- **Errors that don't reveal accounts:** a wrong password and an unknown email give the same message, the same lock after 5 failures (15 minutes) and about the same response time. A disabled account is only mentioned to someone who typed the right password.
- **Remember me:** ticked keeps the login for 30 days on that device; unticked keeps it for the browser session (1 day at most).
- **Back to where you were:** opening a page that needs login, or the Log in link on an assessment page, returns you to that page afterwards. Only same-site paths are followed.
- **Captcha:** the built-in arithmetic check stays on login and signup. Questions never have negative answers (phone keypads have no minus sign) and there is a "New question" link.
- **Phones:** correct keyboard types, autofill hints, a show/hide password button, and a scrollable menu row because the top links are hidden on small screens.

## Auto-save and "Run my code"

- **Auto-save on the server:** while a student works, their answers (and tab-switch counts) are saved to the server a few seconds after each change, every 15 seconds, and the moment the page is hidden or closed. The top bar shows "Saved 02:31 PM". If the student refreshes, or logs in on another device after theirs died, the answers come back and the clock keeps running. Drafts are kept for 48 hours and removed on submit.
  - **Who gets the answers back:** only the holder of the attempt's token (a refresh) or the logged-in account that saved them. A guest who only types an email gets the same running clock but not the answers, so a classmate who knows an email can't read someone else's work. The page tells guests to log in to continue on another device.
  - **How it is stored:** in a separate small file, `drafts.json` next to `db.json`, written at most every 2 seconds, so the main database is not rewritten for every keystroke. Back it up together with `db.json` if you back up by hand.
- **Run my code:** on a coding question that has test cases, **Run on examples** runs the student's code on the examples the teacher left visible and shows passed/failed, the expected output, what the program printed and a one-line error if it crashed. Hidden tests are never sent or shown, and nothing is marked or saved. Each attempt has 40 runs, one at a time, using the same sandbox as marking (see above).

## Marksheet PDF and e-mail

Every finished attempt has a marksheet: a PDF with the institute logo and name, the student's name, score, percentage, time taken and a marks-per-question table. It is black and grey only, so it prints cleanly. It never contains question text or correct answers.

- **Students** get "Download marksheet (PDF)" and "Email marksheet" with their published result (works without an account, through a 6-hour download pass issued when they look the result up), and a download button for each published attempt under "My attempts". Nothing is available before the teacher finalizes.
- **Teachers** get download and e-mail buttons on every row of the results page.
- **Auto-send:** in the share settings, tick "Email every student a marksheet when I finalize their result". It goes to the address the student typed in, and only to that address, at the moment you finalize.
- If the teacher has turned the review off, the student's marksheet shows totals only (no per-question table).
- E-mail needs SMTP (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`). Without it nothing is delivered; the message is written to the server log and the screen says so. Repeat sends to one student are limited to one per minute.

## MongoDB (optional)

By default the app keeps everything in `server/data-store/db.json`. To use MongoDB instead, set `MONGODB_URI` in `server/.env` (a free MongoDB Atlas cluster is enough).

```
cd server
node scripts/migrate-json-to-mongo.js     # one-time copy of your existing db.json (safe to repeat)
```

Then start the server as usual; the log shows `Database: MongoDB (...)`. Remove `MONGODB_URI` to go back to the file.

How it behaves: data is loaded into memory at start-up and every change is saved to MongoDB per document (quick repeated changes to one document are merged into one write; failed writes are kept and retried; shutdown waits until everything is saved). Saving one submission no longer rewrites the whole database.

Know the limits:
- Run **one** server instance. The in-memory copy is the working copy, so two instances on one database would overwrite each other.
- A crash within a few tens of milliseconds of a change can lose that one change.
- A MongoDB document is capped at 16 MB and attempts are stored inside their assessment, so a single assessment can hold about a thousand attempts or more before nearing that.
- `draftStore` (auto-saved answers) still uses `drafts.json` in `DATA_DIR`; keep a disk or accept that drafts reset on redeploy.
- The admin "Download backup" button works on both databases. With Atlas you also get its own backups.
- It was tested here against an in-memory stand-in for the MongoDB driver (no MongoDB server is available in the test environment), including a 30-student simultaneous submission and a restart. Try it once against your own Atlas cluster before an exam.

## Tests

```bash
cd server && npm test     # 210 server tests: API, scoring, timer, grading, marksheets, MongoDB store, storage, logos, limits, analytics
cd client && npm test     # 59 tests: question editing, limits, analytics, logo, downloads
```

Server tests use a throw-away temp database and never read your real keys, so
they can't touch your data or call Gemini/Ollama. Needs Node 18+ (`server`
declares it in `engines`). GitHub Actions runs both suites plus a client build
on every push (`.github/workflows/ci.yml`).

## Letting students on the same Wi-Fi open the app

A link that starts with `localhost` only works on the computer that runs the app. To let students on the same Wi-Fi take an assessment (a class or lab, no hosting needed), double-click **`start-lan.bat`** in the project folder. It starts the server and the app and opens the app at your PC's network address, such as `http://192.168.1.20:5173`. Log in on that page and make the share link from History -> Share settings: the link will carry the same address, and anyone on the same Wi-Fi can open it. Windows may ask to let Node.js through the firewall the first time; tick "Private networks".

The app talks to the server through the Vite dev server (`VITE_API_URL=/api`), so no address has to be edited by hand. Both windows must stay open, and students have to be on the same network. For students anywhere else, deploy it (below). A raw `http://192.168...` address may not turn blue in WhatsApp; students can paste it into their browser.

## Deploying

The backend (`server/`) goes on Render and the frontend (`client/`) on Vercel, with a free MongoDB Atlas database. **Follow [DEPLOY.md](DEPLOY.md)**; it is a step-by-step walk-through with every value to enter. `render.yaml` (backend) and `client/vercel.json` (frontend) are already set up.

## Notes / next steps

- **On speed:** sections are generated in parallel (one AI call per section, fired together, not one-at-a-time), temporary AI errors (503/429/timeouts) are retried with backoff, then fallback Gemini models and finally Ollama are tried, all within a 110s cap per section, and the client gives up after 130s with a clear message rather than hanging indefinitely. Route code is also split per page, so the initial page load no longer pulls in admin-only dependencies (like the charting library) unless an admin actually visits that page.
- **On the AI providers:** Gemini and Ollama Cloud are both live, internet-
  connected services — the backend needs outbound network access to
  `generativelanguage.googleapis.com` and `ollama.com` for generation to
  work. If you're behind a restrictive firewall/proxy, allow those two
  hosts. `AI Usage: estimated $X` on the admin dashboard is a rough
  per-question estimate, not a real billing figure — check Google AI
  Studio / Ollama's own dashboard for actual usage.
- **On the file database:** every write rewrites the whole `db.json` file,
  and there's no query indexing — completely fine at the scale of a student
  project or a small live demo, but if you ever need multiple server
  instances or heavier concurrent load, swap `server/data/jsonStore.js` out
  for a real database (MongoDB, Postgres, etc.) — every other file only
  talks to the `Collection` methods (`find`, `findOne`, `insert`, `update`,
  `remove`, ...), so that's the only layer that would need to change.
- Back up `server/data-store/db.json` before editing it by hand, and always
  stop the server first — it's plain JSON, so a syntax error in a manual
  edit will stop the app from starting until it's fixed.
- The chunk-size build warning from Vite is cosmetic — split routes with
  `React.lazy` later if you want smaller initial bundles.
