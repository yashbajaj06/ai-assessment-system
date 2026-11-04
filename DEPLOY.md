# Deploying the AI Assessment System

Two pieces, hosted separately, plus a database:

| Piece | Folder | Goes on | Config file |
|---|---|---|---|
| Backend (API) | `server/` | Render | `render.yaml` |
| Frontend (website) | `client/` | Vercel | `client/vercel.json` |
| Database | - | MongoDB Atlas | - |

Everything below works on free plans. Do the steps in this order, because each
one gives you an address or value the next one needs.

---

## 1. Database: MongoDB Atlas

1. Create a free account at <https://www.mongodb.com/atlas> and create a free **M0** cluster.
2. **Database Access** -> add a database user with a password. Use letters and numbers only in the password; special characters have to be URL-encoded.
3. **Network Access** -> **Add IP Address** -> **Allow access from anywhere** (`0.0.0.0/0`). Render's free plan has no fixed IP address, so this is needed.
4. **Connect** -> **Drivers** -> copy the connection string. It looks like
   `mongodb+srv://myuser:<password>@cluster0.abcde.mongodb.net/?retryWrites=true&w=majority`
5. Put your password in place of `<password>` and add a database name before the `?`:
   `mongodb+srv://myuser:MyPass123@cluster0.abcde.mongodb.net/assessment?retryWrites=true&w=majority`

Keep this string. It is your `MONGODB_URI`.

## 2. Put the project on GitHub

Render and Vercel both deploy from a GitHub repository. In the project folder (the one containing `client`, `server` and `render.yaml`):

```
git init
git add .
git commit -m "AI Assessment System"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

The included `.gitignore` keeps your `.env` files (API keys), `node_modules` and the local database (`server/data-store`, which has user accounts) out of GitHub. Check on github.com that no `.env` file appears. If one ever did, treat those keys as leaked and create new ones.

## 3. Backend: Render

1. At <https://render.com> choose **New** -> **Blueprint** and pick your repository. Render reads `render.yaml` and proposes the `ai-assessment-api` service.
2. It asks for the values marked in `render.yaml`:

| Variable | Value |
|---|---|
| `MONGODB_URI` | the string from step 1 |
| `GEMINI_API_KEY` | your Google AI Studio key |
| `OLLAMA_API_KEY` | your Ollama key (backup provider; at least one of the two is required) |
| `CLIENT_URL` | your Vercel address. You don't have it yet, so type `http://localhost:5173` for now and change it in step 5 |
| `SMTP_*`, `EMAIL_FROM` | optional. Without them, "Forgot password" and email verification only write the link to the server log, so real users can't use them. Any SMTP provider works (for Gmail, an app password) |
| `CLOUDINARY_URL`, `GOOGLE_CLIENT_ID` | optional |

   `JWT_SECRET` is generated for you.
3. Click **Apply** and wait for the first deploy to finish.
4. Open `https://<your-service>.onrender.com/api/health`. You should see `{"status":"ok", ...}`. Copy the service address, without `/api/health`. It is your backend address.

In the Render logs you should see `Database: MongoDB (assessment)`. If you see a warning about "local file database", `MONGODB_URI` is missing.

## 4. Frontend: Vercel

1. At <https://vercel.com> choose **Add New** -> **Project** and import the same repository.
2. Set **Root Directory** to `client`. The framework is detected as Vite and the settings come from `client/vercel.json`.
3. Under **Environment Variables** add:

   `VITE_API_URL` = `https://<your-service>.onrender.com/api`

   It must start with `https://` and end with `/api`.
4. Deploy. Copy the address Vercel gives you, for example `https://my-app.vercel.app`.

## 5. Tell the backend where the website is

On Render, open the service -> **Environment** and set `CLIENT_URL` to your Vercel address (no slash at the end, for example `https://my-app.vercel.app`). Render restarts the service. To allow a second address, such as a custom domain, separate them with a comma.

Open your Vercel address. The site should load, sign up should work, and Generate should produce a paper.

## 6. Make yourself the admin

Sign up on the live site first. Then, on your own computer, in the `server` folder (run `npm install` there once if you haven't):

PowerShell (Windows):
```
$env:MONGODB_URI="mongodb+srv://..."; node scripts/make-admin.js you@example.com
```
Mac / Linux:
```
MONGODB_URI="mongodb+srv://..." node scripts/make-admin.js you@example.com
```

Then **restart the service on Render** (the service's menu -> **Restart**), log out of the site and log in again. The Admin tab appears. The restart matters: the running server keeps a copy of the data in memory and would otherwise write your old role back.

Already have users and assessments on your local copy? With `MONGODB_URI` set in the same way, run `node scripts/migrate-json-to-mongo.js` in `server/` to copy `server/data-store/db.json` into Atlas. Your local admin account comes with it.

## 7. Share links

Open the app from your Vercel address, log in, and make the share link from **History -> Share settings**. The link now looks like `https://my-app.vercel.app/attempt/<code>`. It is a normal web address: it turns blue in WhatsApp and opens on any phone. Students can also paste it into the **Student panel** on the home page.

---

## Free-plan behaviour to know about

- **Render free services go to sleep after about 15 minutes without traffic.** The next visit waits roughly a minute while the server wakes up. Open the site a few minutes before a class starts. A paid Render plan removes the sleeping.
- **Don't redeploy or restart during an exam.** Answers are auto-saved in a small file on the server's disk, and that disk is wiped on every restart on the free plan. A student's session and clock survive, but their auto-saved draft would be lost.
- **Saved PDF/DOCX copies are rebuilt on demand**, since the disk is temporary. Nothing is lost. Add `CLOUDINARY_URL` if you want them stored.
- **Atlas M0 gives 512 MB.** That is a lot of text; thousands of attempts fit.
- Run **one** instance of the backend only.
- Free-plan limits change from time to time, so check the current limits on Render, Vercel and Atlas.

## Troubleshooting

| What you see | Cause and fix |
|---|---|
| "Couldn't reach the server" on every page | `VITE_API_URL` on Vercel is missing, has no `/api` at the end, or has a typo. Fix it, then **redeploy** on Vercel: Vite bakes this value in at build time. |
| Browser console says "blocked by CORS policy" | `CLIENT_URL` on Render doesn't exactly match your Vercel address (check `https`, spelling, and no slash at the end). |
| First request takes a minute | The free Render service was asleep. |
| Render log: "Could not start the database" | `MONGODB_URI` is wrong, the password has special characters, or Atlas Network Access doesn't allow `0.0.0.0/0`. |
| Render log: "JWT_SECRET is missing" | Add `JWT_SECRET` (16+ random characters) in Render's Environment tab. |
| Page refresh gives a 404 | You deployed `client` without `vercel.json`. Make sure Root Directory is `client`. |
| "Forgot password" email never arrives | Fill in the `SMTP_*` variables on Render. |

## Running it on your own computer

Nothing changes: `npm run dev` in `server/` and in `client/` (copy `server/.env.example` to `server/.env` first). Or double-click `start-lan.bat` to let phones on the same Wi-Fi use it.


## Running code in every language (Judge0)

Coding questions let students pick any language and press **Run** to see the output or the compile / runtime error.

- **JavaScript** runs in the server's own sandbox. Nothing to set up.
- **Every other language** (Python, Java, C++, C, C#, Go, Rust, Kotlin, ...) runs on a **Judge0** server. Judge0 is a service made to run untrusted code in an isolated sandbox, so student code never runs on your own server.

Without a Judge0 server the app still works: other languages show "can't be run here", and that code is read by the AI marker and the teacher after submitting.

### Add the settings on Render

Render dashboard, your service, **Environment**, add:

| Key | Value |
|---|---|
| `JUDGE0_URL` | the address of your Judge0, with no slash at the end |
| `JUDGE0_KEY` | only for the RapidAPI-hosted Judge0: your RapidAPI key |
| `JUDGE0_AUTH_TOKEN` | only if your own Judge0 asks for a token |

Save. Render restarts the service.

### Where to get a Judge0

1. **Hosted on RapidAPI** (quickest). Subscribe to the "Judge0 CE" API there. The basic plan is free but small: every test of every run counts as one request, so it is fine for trying things out, not for a class.
2. **Your own server** (best for real exams). Judge0 needs Docker on a Linux server that you control, with about 2 GB of memory. Render's free web service cannot run it, so this needs a small paid server (a cloud VM). Follow the install guide on the Judge0 site.

### Check that it works

On your own computer, with the same `JUDGE0_URL` in `server/.env`:

    cd server
    node scripts/check-judge.js

It runs one tiny program in each language and prints OK or the reason it failed.

Student code is sent to whichever Judge0 server you choose, so pick one you trust.

## Accounts and roles

There are four kinds of account: Super Admin, Admin, Trainer and Candidate.

- Anyone who signs up on the site becomes a Trainer. The email in `SUPER_ADMIN_EMAIL` (default `yashkumarbajaj06@gmail.com`) becomes the Super Admin instead.
- The Super Admin makes Admin and Trainer accounts and changes roles from Admin > Users. Settings and backup are Super Admin only.
- Trainers create candidates (name + email; a password and a unique ID are generated), put them in batches, and give assessments to batches. Candidates log in with email and password and see only their assigned assessments and their results.
- The first time this version starts, every account except the Super Admin's is switched off and its email is freed, so people can sign up again. Nothing is deleted. `node scripts/restore-accounts.js` puts the old accounts back (set `MONGODB_URI` to run it against Atlas).

## Email (forgot password)

Render's free plan blocks the SMTP ports, so Gmail SMTP won't work there. Use Brevo's web API instead (free, 300 emails a day, no domain needed):

1. Sign up at brevo.com. Under Senders, add and verify the address you want mail to come from (a Gmail address is fine).
2. SMTP & API > API Keys > create a key.
3. On Render, add `BREVO_API_KEY` = that key and `EMAIL_FROM` = `Your Name <the verified address>`. The sender must be exactly the verified one.
4. Check `CLIENT_URL` is your Vercel address, because reset links are built from it.

## Batch results and login emails

- Open a batch to see every member's status for each assessment given to it (not attempted, awaiting result, final) and download it as CSV.
- When adding people, tick "Email each person their login" to send them their email, password and ID. It only works once email is set up (see Email above).

## Locked out of the Super Admin account

Add `SUPER_ADMIN_PASSWORD` on Render with the new password you want (8+ characters). When the server restarts, the Super Admin's password becomes that value (the account is created if it doesn't exist). Log in, then delete the variable.

## Getting released accounts back

The one-time account release only switches old accounts off and renames their emails; their data is untouched. To undo it, add `RESTORE_RELEASED_ACCOUNTS` = `true` on Render. At the next start every released account gets its email back and is switched on again (skipped if someone has signed up with that email since). Then delete the variable.
