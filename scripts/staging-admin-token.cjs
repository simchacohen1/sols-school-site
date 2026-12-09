#!/usr/bin/env node
'use strict';
// Prints a short-lived Google OAuth access token for the service account key in GOOGLE_APPLICATION_CREDENTIALS
// (the staging-only CI account), scoped to the Realtime Database only. No dependencies, no gcloud.
//   node scripts/staging-admin-token.cjs            -> token on stdout
// Refuses any key that does not belong to the fun-torah-tools-staging project.
const fs = require('node:fs');
const crypto = require('node:crypto');

const file = process.env.GOOGLE_APPLICATION_CREDENTIALS || '';
if (!file || !fs.existsSync(file)) { console.error('GOOGLE_APPLICATION_CREDENTIALS is not set'); process.exit(1); }
const key = JSON.parse(fs.readFileSync(file, 'utf8'));
if (key.type !== 'service_account' || key.project_id !== 'fun-torah-tools-staging') { console.error('refusing: the key is not a fun-torah-tools-staging service account'); process.exit(1); }

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = b64({ alg: 'RS256', typ: 'JWT' });
const claim = b64({
  iss: key.client_email,
  scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
  aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3000,
});
const sig = crypto.createSign('RSA-SHA256').update(head + '.' + claim).sign(key.private_key).toString('base64url');
fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claim + '.' + sig }),
}).then(async (r) => {
  const j = await r.json();
  if (!j.access_token) { console.error('token request failed: ' + (j.error_description || j.error || r.status)); process.exit(1); }
  process.stdout.write(j.access_token);
}).catch((e) => { console.error(String(e.message || e)); process.exit(1); });
