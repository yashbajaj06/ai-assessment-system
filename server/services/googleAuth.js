/**
 * googleAuth.js
 * "Sign in with Google". The browser gets a signed ID token from Google; this
 * checks the signature, the expiry and that the token was issued for THIS
 * app's client id (the `aud` claim) before anyone is logged in.
 *
 * Set GOOGLE_CLIENT_ID on the server to switch it on (the login page fetches it
 * from /api/auth/config, so the client needs no setting). Without it the
 * button is hidden and the endpoint refuses.
 */
const { OAuth2Client } = require("google-auth-library");

const clientId = () => String(process.env.GOOGLE_CLIENT_ID || "").trim();
const isConfigured = () => clientId() !== "";

let client = null;
let clientFor = "";

// Resolves { sub, email, emailVerified, name } or throws if the token is not valid for this app.
async function verifyCredential(credential) {
  const id = clientId();
  if (!id) throw new Error("Google sign-in is not configured.");
  if (!client || clientFor !== id) {
    client = new OAuth2Client(id);
    clientFor = id;
  }
  const ticket = await client.verifyIdToken({ idToken: credential, audience: id });
  const p = ticket.getPayload() || {};
  return {
    sub: String(p.sub || ""),
    email: String(p.email || "").trim().toLowerCase(),
    emailVerified: p.email_verified === true,
    name: String(p.name || "").trim(),
  };
}

module.exports = { isConfigured, clientId, verifyCredential };
