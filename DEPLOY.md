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
