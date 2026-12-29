#!/usr/bin/env node
/**
 * Local helper to exchange a Google Cloud OAuth Client JSON (Web application)
 * for a Chrome Web Store Publishing API refresh token.
 *
 * Usage:
 *   node scripts/get-cws-refresh-token.mjs "C:\path\to\client_secret.json"
 */
import fs from "node:fs";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const jsonPath = process.argv[2];
if (!jsonPath) {
  console.error("Usage: node scripts/get-cws-refresh-token.mjs <path-to-client-secret.json>");
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
const cfg = raw.web || raw.installed;
if (!cfg?.client_id || !cfg?.client_secret) {
  console.error("[ERROR] JSON must contain a 'web' or 'installed' OAuth client with client_id and client_secret.");
  process.exit(1);
}

const redirectUri = (Array.isArray(cfg.redirect_uris) && cfg.redirect_uris[0]) || "https://amnishield.com/callback";
const scope = "https://www.googleapis.com/auth/chromewebstore";

const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
authUrl.searchParams.set("client_id", cfg.client_id);
authUrl.searchParams.set("redirect_uri", redirectUri);
authUrl.searchParams.set("response_type", "code");
authUrl.searchParams.set("scope", scope);
authUrl.searchParams.set("access_type", "offline");
authUrl.searchParams.set("prompt", "consent");

console.log("\n1. Open this URL in your browser (signed into your CWS publisher Google account):\n");
console.log(authUrl.toString());
console.log("\n2. Approve access. Your browser will redirect to:", redirectUri);
console.log("   Copy the FULL redirected URL from the address bar (or just the 'code' query parameter).\n");

const rl = readline.createInterface({ input, output });
const answer = (await rl.question("Paste redirected URL or code here: ")).trim();
rl.close();

let code = answer;
if (answer.startsWith("http://") || answer.startsWith("https://")) {
  const parsed = new URL(answer);
  code = parsed.searchParams.get("code") || "";
}
if (!code) {
  console.error("[ERROR] No authorization code found.");
  process.exit(1);
}

const body = new URLSearchParams({
  client_id: cfg.client_id,
  client_secret: cfg.client_secret,
  code,
  grant_type: "authorization_code",
  redirect_uri: redirectUri,
});

const res = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body,
});
const data = await res.json();

if (!res.ok || !data.refresh_token) {
  console.error("[ERROR] Token exchange failed:", JSON.stringify(data, null, 2));
  process.exit(1);
}

console.log("\n[OK] Refresh token generated. Add these 4 GitHub Repository Secrets:\n");
console.log(`CHROME_EXTENSION_ID = llbdoeiphjhnjlohogddiignodbmlomo`);
console.log(`CHROME_CLIENT_ID     = ${cfg.client_id}`);
console.log(`CHROME_CLIENT_SECRET = ${cfg.client_secret}`);
console.log(`CHROME_REFRESH_TOKEN = ${data.refresh_token}\n`);
