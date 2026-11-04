/**
 * Undoes the one-time release of the old accounts: every released account gets
 * its original email back and is switched on again. An account is skipped if
 * its email has been used for a new sign-up since.
 *
 *   node scripts/restore-accounts.js
 *
 * Uses whichever database the server uses (set MONGODB_URI for MongoDB).
 * Restart the server afterwards.
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const { backend } = require("../data");
const accounts = require("../services/accountService");

(async () => {
  await backend.init();
  const { restored, skipped } = accounts.restoreAccounts();
  await backend.close();
  console.log(`Restored ${restored} account(s).`);
  if (skipped.length) console.log(`Skipped (email already used again): ${skipped.join(", ")}`);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
