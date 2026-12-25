'use strict';
// spokenWord: the natural English voice for Shorashim and Class Activities (see spoken-word-core.cjs). No key is needed: Google's
// voice service accepts this server's own sign-in. GET only wakes the server up, so a boy's first word does not wait for it.
// The same file is kept, byte for byte, in backend/functions and backend/functions-staging (a test checks that).
const crypto = require('node:crypto');
const { onRequest } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const core = require('./spoken-word-core.cjs');
if (!admin.apps.length) admin.initializeApp();
const STAGING = process.env.GCLOUD_PROJECT === 'fun-torah-tools-staging';
const ORIGINS = STAGING
  ? ['https://fun-torah-tools-staging.web.app', /^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/]
  : ['https://sols.tools', 'https://www.sols.tools', 'https://simchacohen1.github.io'];

const store = () => {
  const db = admin.database();
  return { get: async p => (await db.ref(p).get()).val(), set: (p, v) => db.ref(p).set(v), tx: (p, fn) => db.ref(p).transaction(fn) };
};

async function make(text) {
  const { access_token } = await admin.app().options.credential.getAccessToken();
  const response = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: { text }, voice: { languageCode: 'en-US', name: core.VOICE }, audioConfig: { audioEncoding: 'MP3' } })
  });
  if (!response.ok) throw new Error('Google voice service answered ' + response.status);
  return (await response.json()).audioContent;
}

exports.spokenWord = onRequest({ region: 'us-central1', cors: ORIGINS, maxInstances: 5, minInstances: 0, timeoutSeconds: 30 }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.method === 'GET') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  try {
    const bearer = String(req.headers.authorization || '').replace(/^Bearer /, '');
    if (!bearer) return res.status(401).json({ error: 'Sign-in required.' });
    let token;
    try { token = await admin.auth().verifyIdToken(bearer); } catch (_) { return res.status(401).json({ error: 'Sign in again, then try again.' }); }
    const result = await core.speak({ text: req.body && req.body.text, token, store: store(), make, staging: STAGING, lease: crypto.randomUUID() });
    return res.status(200).json(result);
  } catch (error) {
    const code = Number.isInteger(error.code) && error.code >= 400 && error.code < 500 ? error.code : 503;
    if (code === 503) console.error('spokenWord', error.message);
    return res.status(code).json({ error: code === 503 ? 'The voice is not available right now.' : error.message });
  }
});
