'use strict';
// The natural voice for Shorashim and Class Activities: reads one short piece of ENGLISH aloud (Google's "Puck", the same male
// voice the Game Show uses). Each text is made once, kept in b3Private/spokenWords (nobody can read it from a browser) and then
// given to everyone from there. Only a NEW text counts against the shared monthly speech allowance (paid-api-core.cjs reserve).
// The same file is kept, byte for byte, in backend/functions and backend/functions-staging (a test checks that).
const { reserve, hash } = require('./paid-api-core.cjs');
const VOICE = 'en-US-Chirp3-HD-Puck';
const MAX_CHARS = 300, ROOT = 'b3Private/spokenWords/', LEASE_MS = 20000;
const OWNER = 'simcha5770@gmail.com', STAGING_OWNER = 'owner@funtorahtools-staging.test';
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const goodKey = v => typeof v === 'string' && /^[^.#$/[\]\u0000-\u001f\u007f]{1,128}$/.test(v);

// "saw / appeared" is read "saw, appeared". Hebrew is refused: this voice would say it in an Israeli accent (owner, 23 Dec 2026: English only).
function cleanText(raw) {
  if (typeof raw !== 'string') fail(400, 'Nothing to read.');
  const text = raw.normalize('NFC').replace(/\s*\/\s*/g, ', ').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/[a-z0-9]/i.test(text)) fail(400, 'Nothing to read.');
  if (/[\u0590-\u05ff\ufb1d-\ufb4f]/.test(text)) fail(400, 'Only English is read aloud.');
  if (text.length > MAX_CHARS) fail(400, 'That is too long to read aloud.');
  return text;
}
const clipKey = text => hash(VOICE + ':v1:' + text);

async function allowed(store, token, staging) {
  if (goodKey(token.b3StudentId)) return { id: 'student:' + token.b3StudentId };
  const who = { id: 'teacher:' + token.uid }, email = String(token.email || '').toLowerCase();
  if (token.email_verified === true && email === (staging ? STAGING_OWNER : OWNER)) return who;
  if (goodKey(token.uid)) {
    const [admin, teacher] = await Promise.all([store.get('b3Games/admins/' + token.uid), store.get('b3Games/workspaces/b3-2026/teachers/' + token.uid)]);
    if ((admin && admin.active !== false) || (teacher && teacher.active === true)) return who;
  }
  return fail(403, 'This account cannot use the voice.');
}

// Two boys pressing the same new word together make it once: the second one waits for the first.
async function speak({ text: raw, token, store, make, staging = false, now = Date.now, wait = ms => new Promise(r => setTimeout(r, ms)), lease }) {
  const text = cleanText(raw), who = await allowed(store, token, staging), path = ROOT + clipKey(text);
  const saved = await store.get(path);
  if (saved && saved.audio) return { audioContent: saved.audio, made: false };
  const mine = await store.tx(path, c => (c && (c.audio || c.until > now())) ? undefined : { lease, until: now() + LEASE_MS });
  if (!mine.committed) {
    for (let i = 0; i < 12; i++) {
      const v = await store.get(path);
      if (v && v.audio) return { audioContent: v.audio, made: false };
      if (!v) break;
      await wait(400);
    }
    fail(409, 'This word is being prepared. Please try again.');
  }
  try {
    await reserve(store, 'speech', who, text.length, now());
    const audio = await make(/[.!?,;:]$/.test(text) ? text : text + '.');
    if (typeof audio !== 'string' || audio.length < 200) throw new Error('The voice service sent no sound.');
    await store.set(path, { audio, at: now() });
    return { audioContent: audio, made: true };
  } catch (error) {
    await store.tx(path, c => (c && c.lease === lease ? null : undefined)).catch(() => {}); // the lease also runs out by itself
    throw error;
  }
}

module.exports = { speak, cleanText, clipKey, allowed, VOICE, MAX_CHARS, ROOT };
