/**
 * Makes an existing account an admin.
 *
 *   node scripts/make-admin.js you@example.com
 *
 * Sign up in the app first, then run this once. It uses whichever database the
 * server uses: the local file by default, or MongoDB when MONGODB_URI is set
 * (put it in server/.env, or put it in front of the command).
 *
 *   MONGODB_URI="mongodb+srv://..." node scripts/make-admin.js you@example.com
 *
 * IMPORTANT: restart the server afterwards. It keeps a working copy of the data
 * in memory, and a running server would write the old role back.
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const { backend } = require("../data");
const { Users } = require("../models");

async function main() {
  const email = String(process.argv[2] || "").trim().toLowerCase();
  if (!email) {
    console.error("Usage: node scripts/make-admin.js you@example.com");
    process.exit(1);
  }
  await backend.init();
  const user = Users.findOne((u) => String(u.email || "").toLowerCase() === email);
  if (!user) {
    console.error(`No account with the email ${email}. Sign up in the app first.`);
    await backend.close();
    process.exit(1);
  }
  Users.update(user._id, { role: "admin" });
  await backend.close();
  console.log(`${email} is now an admin. Restart the server, then log out and back in.`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
