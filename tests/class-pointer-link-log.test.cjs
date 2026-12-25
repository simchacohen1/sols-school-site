'use strict';
// Failure log: which reason stops a boy connecting, and for how long. SYNTHETIC data only, in-memory database, no Firebase.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const lib = require('../class-pointer-prototype/link-log.js');
const share = fs.readFileSync(__dirname + '/../class-pointer-prototype/activity-share.js', 'utf8');
const source = fs.readFileSync(__dirname + '/../backend/functions/class-pointer-share-auth.js', 'utf8');

// ---------- reason codes ----------
test('codeFor: every message the page can show maps to a reason code, never the text itself', () => {
  const cases = [
    ['bad', 'Can’t connect – no internet or the school server can’t be reached.', 'no-internet'],
    ['bad', 'Can’t connect – your sign-in was not accepted. Sign out and sign in again.', 'sign-in-rejected'],
    ['bad', 'Can’t connect – you are not in a class that uses Class Pointer (class: none).', 'not-in-class'],
    ['bad', 'Can’t connect – the lesson list is blocked for your sign-in (PERMISSION_DENIED). Either…', 'lesson-list-blocked'],
    ['bad', 'Can’t connect – your class’s lesson list could not be read (network). Retrying.', 'lesson-list-error'],
    ['bad', 'Can’t connect – the classroom connection service could not be reached (network). The school network may block it (0.peerjs.com, port 443). Trying again.', 'relay-unreachable'],
    ['bad', 'Can’t connect – your teacher’s lesson is not reachable yet. Trying again.', 'teacher-unreachable'],
    ['bad', 'Can’t connect – classroom connection problem (webrtc). Trying again.', 'peer-error'],
    ['bad', 'Can’t connect – the class server did not accept your passcode (error 401). Sign out…', 'ticket-401'],
    ['bad', 'Can’t connect – too many tries. Wait a few minutes, then reload.', 'ticket-429'],
    ['bad', 'Can’t connect – the class server is busy or down. It will try again.', 'ticket-5xx'],
    ['bad', 'Can’t connect – your teacher removed you from this lesson.', 'removed'],
    ['bad', 'Can’t connect – you are already connected to this class in another window or tab.', 'elsewhere'],
    ['bad', 'Can’t connect – the class is full right now. Trying again soon.', 'full'],
    ['bad', 'Can’t connect – your teacher’s page did not accept the connection (your teacher may have refreshed). Trying again.', 'teacher-refused'],
    ['bad', 'dropped', 'dropped'],
    ['wait', 'Connecting to your teacher’s class…', 'joining'],
    ['wait', 'Found your teacher’s lesson. Connecting…', 'joining'],
    ['wait', 'Waiting for your teacher to open Class Pointer for your class (et).', 'waiting-for-teacher'],
    ['wait', 'No open lesson right now (the last one is old or ended). Waiting for your teacher.', 'waiting-for-teacher'],
    ['wait', 'Your teacher ended the lesson.', 'lesson-ended'],
    ['bad', 'something nobody planned for', 'other']
  ];
  for (const [kind, text, want] of cases) assert.equal(lib.codeFor(kind, text), want, text);
});

// ---------- the tracker ----------
function rig() {
  let t = 1000; const sent = [];
  const tracker = lib.createTracker({ now: () => t, send: r => sent.push(r), meta: () => ({ cls: 'et', anon: 'abc123', v: 'x', ua: 'chrome', mobile: false }) });
  return { tracker, sent, advance: ms => { t += ms; } };
}

test('a short wobble (under 8 seconds) is normal start-up and is not logged', () => {
  const r = rig();
  r.tracker.note('joining'); r.advance(5000); r.tracker.connected();
  assert.equal(r.sent.length, 0);
});

test('a problem that ends in a connection is logged with each reason and its time', () => {
  const r = rig();
  r.tracker.note('joining'); r.advance(10000);
  r.tracker.note('relay-unreachable'); r.advance(30000);
  r.tracker.note('teacher-unreachable'); r.advance(5000);
  r.tracker.connected();
  assert.equal(r.sent.length, 1);
  const s = r.sent[0];
  assert.equal(s.out, 'connected'); assert.equal(s.ms, 45000); assert.equal(s.first, 'joining'); assert.equal(s.last, 'teacher-unreachable');
  assert.deepEqual(s.reasons, { joining: 10000, 'relay-unreachable': 30000, 'teacher-unreachable': 5000 });
  assert.equal(s.cls, 'et'); assert.equal(s.anon, 'abc123');
  assert.match(s.ep, /^[a-f0-9]{8}$/);
});

test('closing the page mid-problem logs it as page-closed; "no lesson" states are never problems on their own', () => {
  const r = rig();
  r.tracker.note('waiting-for-teacher'); r.advance(600000); r.tracker.hide();
  assert.equal(r.sent.length, 0, 'waiting for a lesson that has not started is not a failure');
  r.tracker.note('relay-unreachable'); r.advance(20000); r.tracker.hide();
  assert.equal(r.sent.length, 1); assert.equal(r.sent[0].out, 'page-closed');
  r.tracker.note('relay-unreachable'); r.advance(20000); r.tracker.note('lesson-ended');
  assert.equal(r.sent.length, 2); assert.equal(r.sent[1].out, 'lesson-over');
});

test('a long problem is reported once while still going, then again when it ends', () => {
  const r = rig();
  r.tracker.note('relay-unreachable');
  r.advance(60000); r.tracker.tick(); assert.equal(r.sent.length, 0);
  r.advance(40000); r.tracker.tick(); assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0].out, 'still-trying'); assert.equal(r.sent[0].ms, 100000);
  r.advance(10000); r.tracker.tick(); assert.equal(r.sent.length, 1, 'the snapshot is sent only once');
  r.advance(20000); r.tracker.connected();
  assert.equal(r.sent.length, 2); assert.equal(r.sent[1].out, 'connected'); assert.equal(r.sent[1].ep, r.sent[0].ep, 'same problem id, so it can be counted once');
  assert.equal(r.sent[1].ms, 130000);
});

test('a record carries no personal data: only the fields we listed', () => {
  const r = rig();
  r.tracker.note('relay-unreachable'); r.advance(9000); r.tracker.connected();
  assert.deepEqual(Object.keys(r.sent[0]).sort(), ['anon', 'cls', 'ep', 'first', 'last', 'mobile', 'ms', 'out', 'reasons', 'ua', 'v']);
});

// ---------- the page wiring ----------
test('page: logging is optional, never blocks the page, never runs in the sharing tab, and sends only the record', () => {
  assert.match(share, /load\(new URL\('class-pointer-prototype\/link-log\.js\?v=[\w-]+',root\)\.href\)\.then\(startLinkLog,\(\)=>\{\}\)/, 'loaded without waiting');
  assert.match(share, /if\(!lib\|\|linkTracker\|\|persistentShareWindow\)return/);
  assert.match(share, /body:JSON\.stringify\(Object\.assign\(\{action:'linkLog'\},record\)\)/);
  assert.match(share, /linkKey=key;linkNote\(kind,text\)/);
  assert.match(share, /timer\?\.unref\?\.\(\)/, 'the log timer never keeps a test process alive');
  const wiring = share.slice(share.indexOf('let linkTracker'), share.indexOf('function linkNote'));
  assert.doesNotMatch(wiring, /sessionStorage|studentId|\bpin\b|b3Games_/, 'no student id or passcode anywhere near the log');
});

// ---------- the function ----------
// now: an optional fixed server clock, so a stored time is the same on every run
function fixture(now) {
  const rows = new Map(); let handler;
  const Clock = now === undefined ? Date : class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
  const ref = path => ({
    once: async () => ({ val: () => (rows.has(path) ? JSON.parse(JSON.stringify(rows.get(path))) : null) }),
    push: async value => { const k = path + '/' + (rows.size + 1); rows.set(k, JSON.parse(JSON.stringify(value))); },
    transaction: async cb => {
      const before = rows.get(path) ?? null; const first = cb(null); let after = first;
      if (first !== undefined && before !== null) after = cb(JSON.parse(JSON.stringify(before)));
      if (after === undefined) return { committed: false };
      rows.set(path, after); return { committed: true };
    }
  });
  const database = () => ({ ref }); database.ServerValue = { TIMESTAMP: 'NOW' };
  const admin = { apps: [{}], database };
  const sandbox = { module: { exports: {} }, exports: {}, require: name => {
    if (name === 'firebase-functions/v2/https') return { onRequest: (_o, fn) => { handler = fn; return fn; } };
    if (name === 'firebase-admin') return admin;
    if (name === 'node:crypto') return require('node:crypto');
    if (name === './student-locks-core.cjs') return { featureLockedForClass: async () => ({ locked: false }) };
    if (name === './student-passcodes.cjs') return { readPasscode: async () => ({}), key: s => typeof s === 'string' && /^[a-z0-9_-]+$/i.test(s), equal: () => false };
    throw Error(name);
  }, Buffer, Date: Clock, console };
  vm.runInNewContext(source, sandbox);
  async function post(body, ip = '10.0.0.1') {
    const result = { statusCode: 200, body: null };
    const response = { set() { return this; }, status(c) { result.statusCode = c; return this; }, json(v) { result.body = v; return this; } };
    await handler({ method: 'POST', body, ip, headers: {} }, response);
    return result;
  }
  return { rows, post, sandbox };
}
const good = { action: 'linkLog', ep: 'abcd1234', anon: 'abc123abc123', ms: 45000, out: 'connected', first: 'joining', last: 'teacher-unreachable', reasons: { joining: 10000, 'relay-unreachable': 30000 }, cls: 'et', v: '20261202-log1', ua: 'chrome', mobile: false };

test('function: a valid record is stored under b3Private with a server time, and needs no lesson or sign-in', async () => {
  const f = fixture();
  const r = await f.post(good);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  const stored = [...f.rows.entries()].filter(([k]) => k.startsWith('b3Private/classPointerLinkLog/'));
  assert.equal(stored.length, 1);
  assert.match(stored[0][0], /^b3Private\/classPointerLinkLog\/\d{8}\//);
  assert.equal(stored[0][1].at, 'NOW'); assert.equal(stored[0][1].out, 'connected'); assert.equal(stored[0][1].cls, 'et');
  assert.deepEqual(stored[0][1].reasons, { joining: 10000, 'relay-unreachable': 30000 });
});

// A passcode is looked for as a whole number: the limit row stores a 13-digit time that can contain "2222" by chance.
const PERSONAL = /Avi|(?<!\d)(?:1111|2222)(?!\d)|example\.com|secret/;

test('function: stores only the known fields; junk, extra fields and personal data are dropped', async () => {
  // This clock makes the stored limit time 1798222231392, which failed the check on main on 25 Dec 2026.
  const f = fixture(1798222231392 - 3600000);
  await f.post({ ...good, name: 'Avi Synthetic', studentId: 'avi', pin: '1111', passcode: '2222', contact: 'someone', url: 'https://example.com/?q=1', reasons: { joining: 5, 'bad<script>': 9, 'relay-unreachable': 'abc' }, cls: 'has spaces!', v: 'v<b>1', ua: 'Mozilla/5.0 secret' });
  const stored = [...f.rows.values()].find(v => v && v.out);
  assert.deepEqual(Object.keys(stored).sort(), ['anon', 'at', 'cls', 'ep', 'first', 'last', 'mobile', 'ms', 'out', 'reasons', 'ua', 'v']);
  assert.equal(stored.cls, 'unknown'); assert.equal(stored.ua, 'other'); assert.equal(stored.v, 'vb1');
  assert.deepEqual(stored.reasons, { joining: 5 });
  const saved = JSON.stringify([...f.rows.values()]);
  assert.ok(saved.includes('1798222231392'), 'the time that contains 2222 really is stored');
  assert.equal(saved.match(PERSONAL), null);
  for (const leak of ['1111', '2222', 1111, 2222, 'pin 2222.']) assert.match(JSON.stringify([{ ...stored, leak }]), PERSONAL, 'a stored passcode is still caught');
});

test('function: invalid records are refused, and one address cannot write without limit', async () => {
  const f = fixture();
  assert.equal((await f.post({ ...good, out: 'whatever' })).statusCode, 400);
  assert.equal((await f.post({ ...good, first: 'made-up' })).statusCode, 400);
  assert.equal((await f.post({ ...good, ms: 'abc' })).statusCode, 400);
  assert.equal((await f.post({ ...good, ms: 99999999999 })).statusCode, 200, 'an absurd duration is clamped, not stored as is');
  assert.equal([...f.rows.values()].find(v => v && v.out).ms, 3600000);
  let blocked = 0;
  for (let i = 0; i < 620; i += 1) if ((await f.post(good, '10.9.9.9')).statusCode === 429) blocked += 1;
  assert.ok(blocked >= 15, 'over the hourly limit from one address is refused');
  assert.equal((await f.post(good, '10.8.8.8')).statusCode, 200, 'another address is unaffected');
});

test('function: the live allowed-origins list is exactly what the live function has today (checked against the live function before this change)', () => {
  assert.match(source, /cors:\['https:\/\/sols\.tools','https:\/\/www\.sols\.tools','https:\/\/simchacohen1\.github\.io'\],/);
  assert.equal((source.match(/cors:/g) || []).length, 1);
  assert.doesNotMatch(source, /fun-torah-tools-staging/, 'the live build never carries staging origins');
});

test('function: the log action is handled before any lesson or passcode check, and other actions still need a lesson', async () => {
  const f = fixture();
  assert.equal((await f.post({ action: 'joinIssue', studentId: 'avi', pin: '1', classId: 'et', room: 'class-pointer-12345678-1234-1234-1234-123456789abc', peerId: 'student-peer-0001' })).statusCode, 403);
});
