'use strict';
// Report a bug: the server side. Students' reports go to their teacher first, teachers' straight to the owner, the
// owner sees everything, nobody reads another class's reports, nothing sensitive is kept, and the database rules and
// the live function deploy are left alone. Pure logic with an in-memory database: no Firebase, no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../backend/functions/bug-report-core.cjs');

const WS = 'b3Games/workspaces/b3-2026/';
const ROOT = 'b3BugReports';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const AUDIO = 'data:audio/webm;codecs=opus;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQ==';

function makeDb(extra = {}) {
  const data = {};
  const put = (p, v) => { data[p] = v; };
  put(`${WS}classes/ALEF/active`, true); put(`${WS}classes/ALEF/name`, 'Alef Class');
  put(`${WS}classes/BEIS/active`, true); put(`${WS}classes/BEIS/name`, 'Beis Class');
  put(`${WS}classes/ALEF/members/s1`, { active: true }); put(`b3Games/students/s1/profile`, { name: 'Test Student A1' });
  put(`${WS}classes/BEIS/members/s2`, { active: true }); put(`b3Games/students/s2/profile`, { name: 'Test Student B1' });
  put(`${WS}teachers/tAlef`, { active: true, name: 'Teacher Alef', classIds: { ALEF: true } });
  put(`${WS}teachers/tBeis`, { active: true, name: 'Teacher Beis', classIds: { BEIS: true } });
  put(`${WS}teachers/tNone`, { active: true, classIds: {} });
  put('b3Games/admins/owner1/active', true);
  Object.entries(extra).forEach(([k, v]) => put(k, v));
  let n = 0, clock = 1_800_000_000_000;
  const store = {
    get: async p => (p in data ? data[p] : (() => {
      // a parent path: gather children (only what these tests need)
      const kids = Object.keys(data).filter(k => k.startsWith(p + '/'));
      if (!kids.length) return null;
      const out = {};
      kids.forEach(k => { const rest = k.slice(p.length + 1).split('/'); let o = out; rest.forEach((part, i) => { if (i === rest.length - 1) o[part] = data[k]; else o = o[part] = o[part] || {}; }); });
      return out;
    })()),
    set: async (p, v) => { data[p] = v; },
    update: async (p, v) => { data[p] = { ...(data[p] || {}), ...v }; },
    lastChildren: async (p, max) => {
      const out = {};
      Object.keys(data).filter(k => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')).slice(-max).forEach(k => { out[k.slice(p.length + 1)] = data[k]; });
      return out;
    },
    increment: async (p, cap) => { const c = Number(data[p]) || 0; if (c >= cap) return false; data[p] = c + 1; return true; },
    // Same rule as the live store: one use per `gapMs`.
    claimGap: async (p, nowMs, gapMs) => { const last = Number(data[p]) || 0; if (last && nowMs - last < gapMs && nowMs >= last) return false; data[p] = nowMs; return true; }
  };
  return { data, store, now: () => (clock += 1000), advance: ms => { clock += ms; }, newId: () => 'id' + (++n) };
}
const student = (id, classId) => ({ uid: 'u-' + id, b3StudentRole: 'student', b3StudentId: id, b3ClassId: classId });
const teacher = uid => ({ uid, email: uid + '@x.test', name: 'T ' + uid, firebase: { sign_in_provider: 'google.com' } });
const owner = { uid: 'owner1', email: 'o@x.test', firebase: { sign_in_provider: 'google.com' } };
const body = (over = {}) => ({ action: 'submit', report: { reason: 'stuck', page: { path: '/chavrusa/index.html?ticket=SECRET', title: 'Chavrusa' }, viewport: { w: 1366, h: 657 } }, screenshot: JPEG, ...over });
const run = (db, identity, b) => core.handle({ body: b, identity, store: db.store, ownerEmail: '', now: db.now, newId: db.newId });

test('a student report goes to their teacher first, and the class comes from the sign-in, not the request', async () => {
  const db = makeDb();
  const res = await run(db, student('s1', 'ALEF'), body({ report: { ...body().report, classHint: 'BEIS' } }));
  assert.equal(res.routedTo, 'teacher');
  const meta = db.data[`${ROOT}/reports/${res.id}`];
  assert.equal(meta.status, 'pending_teacher');
  assert.equal(meta.classId, 'ALEF');
  assert.equal(meta.studentName, 'Test Student A1');
  assert.equal(meta.className, 'Alef Class');
  assert.equal(meta.source, 'student');
  assert.equal(db.data[`${ROOT}/byClass/ALEF/${res.id}`], true);
  assert.equal(db.data[`${ROOT}/byClass/BEIS/${res.id}`], undefined);
  assert.equal(db.data[`${ROOT}/shots/${res.id}`], JPEG);
});

test('a student whose class has no teacher goes straight to the owner', async () => {
  const db = makeDb({ [`${WS}classes/NOTEACH/members/s3`]: { active: true }, [`${WS}classes/NOTEACH/active`]: true });
  const res = await run(db, student('s3', 'NOTEACH'), body());
  assert.equal(res.routedTo, 'owner');
  assert.equal(db.data[`${ROOT}/reports/${res.id}`].status, 'forwarded');
});

test('a student who is not really in that class is accepted but never reaches a teacher', async () => {
  const db = makeDb();
  const res = await run(db, student('ghost', 'ALEF'), body());
  const meta = db.data[`${ROOT}/reports/${res.id}`];
  assert.equal(meta.status, 'forwarded');
  assert.equal(meta.unverified, true);
  assert.equal(db.data[`${ROOT}/byClass/ALEF/${res.id}`], undefined);
});

test('a teacher, an owner and a signed-out visitor all go straight to the owner', async () => {
  const db = makeDb();
  const t = await run(db, teacher('tAlef'), body());
  const o = await run(db, owner, body());
  const v = await run(db, null, body({ audio: AUDIO }));
  for (const r of [t, o, v]) { assert.equal(r.routedTo, 'owner'); assert.equal(db.data[`${ROOT}/reports/${r.id}`].status, 'forwarded'); }
  assert.equal(db.data[`${ROOT}/reports/${t.id}`].role, 'teacher');
  assert.equal(db.data[`${ROOT}/reports/${o.id}`].role, 'admin');
  assert.equal(db.data[`${ROOT}/reports/${v.id}`].source, 'visitor');
  assert.equal(db.data[`${ROOT}/audio/${v.id}`], undefined, 'a signed-out visitor cannot attach a voice note');
});

test('a student can attach a voice note', async () => {
  const db = makeDb();
  const res = await run(db, student('s1', 'ALEF'), body({ audio: AUDIO }));
  assert.equal(db.data[`${ROOT}/audio/${res.id}`], AUDIO);
  assert.equal(db.data[`${ROOT}/reports/${res.id}`].hasAudio, true);
});

test('what is saved is cleaned: no query strings, no tokens, no bad pictures, capped lists', async () => {
  const db = makeDb();
  const longToken = 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjEifQ.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnopqrstuvwxyz0123456789';
  const clicks = Array.from({ length: 80 }, (_, i) => ({ t: i, what: 'button "Go ' + i + '"', path: '/x?secret=1' }));
  const res = await run(db, student('s1', 'ALEF'), body({ report: {
    reason: 'hacked', page: { path: 'https://sols.tools/a/b.html?passcode=1234#frag', title: 'T' },
    errors: [{ t: 3, msg: 'Failed with Bearer ' + longToken + ' and token abc123', src: 'https://sols.tools/app.js?key=1', line: 4 }],
    requests: [{ t: 1, method: 'post', url: 'https://us-central1-b3-games.cloudfunctions.net/f?x=secret', status: 500, ms: 120 }], clicks
  } }));
  const meta = db.data[`${ROOT}/reports/${res.id}`];
  assert.equal(meta.reason, '', 'an unknown reason is dropped');
  assert.equal(meta.page.path, '/a/b.html');
  assert.ok(!JSON.stringify(meta).includes(longToken));
  assert.ok(!/passcode=1234|secret|abc123/.test(JSON.stringify(meta)));
  assert.equal(meta.clicks.length, core.LIMITS.clicks);
  assert.equal(meta.requests[0].url.includes('?'), false);
  assert.equal(meta.requests[0].method, 'POST');
  await assert.rejects(run(db, student('s1', 'ALEF'), body({ screenshot: 'data:text/html;base64,PHNjcmlwdD4=' })), /screenshot/);
  await assert.rejects(run(db, student('s1', 'ALEF'), body({ screenshot: 'data:image/jpeg;base64,' + 'A'.repeat(core.LIMITS.shotChars) })), /too big/);
  await assert.rejects(run(db, student('s1', 'ALEF'), body({ audio: 'data:video/mp4;base64,AAAA' })), /voice note/);
});

test('a boy: one report every 2 minutes, at most 3 an hour; visitors keep 40 an hour; adults 12 an hour', async () => {
  const db = makeDb();
  assert.equal(core.LIMITS.studentGapMs, 120000);
  assert.equal(core.LIMITS.perHourStudent, 3);
  assert.equal(core.LIMITS.perHourVisitor, 40);
  const first = await run(db, student('s1', 'ALEF'), body());
  assert.equal(first.ok, true);
  // pressing again right away: friendly answer, nothing saved
  const before = Object.keys(db.data).filter(k => k.startsWith(`${ROOT}/reports/`)).length;
  await assert.rejects(run(db, student('s1', 'ALEF'), body()), e => e.code === 429 && e.already === true && e.message === 'We already got your report, thank you.');
  db.advance(60000); // one minute later: still too soon
  await assert.rejects(run(db, student('s1', 'ALEF'), body()), e => e.code === 429 && e.already === true);
  assert.equal(Object.keys(db.data).filter(k => k.startsWith(`${ROOT}/reports/`)).length, before);
  // somebody else is not affected, and a second device of the same boy does not get around it
  await run(db, student('s2', 'BEIS'), body());
  await assert.rejects(run(db, { ...student('s1', 'ALEF'), uid: 'another-device-uid' }, body()), e => e.code === 429);
  db.advance(121000); await run(db, student('s1', 'ALEF'), body()); // 2 minutes later: allowed (2nd)
  db.advance(121000); await run(db, student('s1', 'ALEF'), body()); // allowed (3rd)
  db.advance(121000); // a 4th within the same hour is refused even though the 2 minutes passed
  await assert.rejects(run(db, student('s1', 'ALEF'), body()), e => e.code === 429 && e.already === true);
  db.advance(3600000); await run(db, student('s1', 'ALEF'), body()); // a new hour: fine again
  // signed-out visitors keep 40 an hour, with no 2-minute wait
  const v = makeDb();
  for (let i = 0; i < core.LIMITS.perHourVisitor; i += 1) await run(v, null, body());
  await assert.rejects(run(v, null, body()), e => e.code === 429);
  // a teacher keeps 12 an hour, with no 2-minute wait
  const t = makeDb();
  for (let i = 0; i < core.LIMITS.perHourSigned; i += 1) await run(t, teacher('tAlef'), body());
  await assert.rejects(run(t, teacher('tAlef'), body()), e => e.code === 429);
});

test('the Report a bug box shows a refused-too-soon answer as a thank-you, not a red error', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'report-bug.js'), 'utf8');
  assert.match(src, /data\.already/);
  assert.match(src, /already \? \(res\.data\.error/);
  for (const f of ['bug-report.js']) {
    for (const dir of ['functions', 'functions-staging']) {
      assert.match(fs.readFileSync(path.join(__dirname, '..', 'backend', dir, f), 'utf8'), /already:true/);
      assert.match(fs.readFileSync(path.join(__dirname, '..', 'backend', dir, f), 'utf8'), /claimGap/);
    }
  }
});

test('a teacher sees only the reports of students of their own classes, and can forward or dismiss them once', async () => {
  const db = makeDb();
  const a = await run(db, student('s1', 'ALEF'), body());
  const b = await run(db, student('s2', 'BEIS'), body());
  await run(db, teacher('tAlef'), body()); // a teacher's own report is not in a teacher's list
  const list = await run(db, teacher('tAlef'), { action: 'list' });
  assert.deepEqual(list.reports.map(r => r.id), [a.id]);
  assert.equal(list.counts.pending_teacher, 1);
  await assert.rejects(run(db, teacher('tAlef'), { action: 'get', id: b.id }), /not for you/);
  await assert.rejects(run(db, teacher('tAlef'), { action: 'forward', id: b.id }), /not for you/);
  await assert.rejects(run(db, teacher('tAlef'), { action: 'resolve', id: a.id }), /Unknown request/);
  const got = await run(db, teacher('tAlef'), { action: 'get', id: a.id });
  assert.equal(got.screenshot, JPEG);
  const forwarded = await run(db, teacher('tAlef'), { action: 'forward', id: a.id });
  assert.equal(forwarded.status, 'forwarded');
  assert.equal(db.data[`${ROOT}/reports/${a.id}`].handledByRole, 'teacher');
  await assert.rejects(run(db, teacher('tAlef'), { action: 'dismiss', id: a.id }), e => e.code === 409);
  const d = await run(db, teacher('tBeis'), { action: 'dismiss', id: b.id });
  assert.equal(d.status, 'dismissed');
});

test('a teacher with no classes, a student and a signed-out visitor cannot read the inbox', async () => {
  const db = makeDb();
  const a = await run(db, student('s1', 'ALEF'), body());
  const nobody = (await run(db, teacher('tNone'), { action: 'list' })).reports;
  assert.deepEqual(nobody, []);
  await assert.rejects(run(db, student('s1', 'ALEF'), { action: 'list' }), /Only a teacher or the owner/);
  await assert.rejects(run(db, student('s1', 'ALEF'), { action: 'get', id: a.id }), /Only a teacher or the owner/);
  await assert.rejects(run(db, null, { action: 'list' }), e => e.code === 401);
  await assert.rejects(run(db, { uid: 'random', email: 'r@x.test', firebase: { sign_in_provider: 'google.com' } }, { action: 'list' }), /Only a teacher or the owner/);
});

test('the owner sees every report in one inbox and can resolve, dismiss and reopen', async () => {
  const db = makeDb();
  const a = await run(db, student('s1', 'ALEF'), body());
  const b = await run(db, student('s2', 'BEIS'), body());
  const c = await run(db, teacher('tAlef'), body());
  const d = await run(db, null, body());
  const list = await run(db, owner, { action: 'list' });
  assert.deepEqual(list.reports.map(r => r.id).sort(), [a.id, b.id, c.id, d.id].sort());
  assert.equal(list.role, 'admin');
  assert.equal(list.counts.pending_teacher, 2);
  assert.equal((await run(db, owner, { action: 'list', status: 'forwarded' })).reports.length, 2);
  assert.equal((await run(db, owner, { action: 'resolve', id: c.id })).status, 'resolved');
  assert.equal((await run(db, owner, { action: 'dismiss', id: d.id })).status, 'dismissed');
  assert.equal((await run(db, owner, { action: 'reopen', id: d.id })).status, 'forwarded');
  assert.equal((await run(db, owner, { action: 'get', id: a.id })).report.studentName, 'Test Student A1');
});

test('the list never carries the heavy parts (no screenshot, no sound, no click log)', async () => {
  const db = makeDb();
  await run(db, student('s1', 'ALEF'), body({ audio: AUDIO }));
  const row = (await run(db, owner, { action: 'list' })).reports[0];
  assert.equal(row.screenshot, undefined); assert.equal(row.audio, undefined); assert.equal(typeof row.errors, 'number');
});

// ---- the things that must not change ----
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
test('no database or storage rules change: b3BugReports is not named in any rules file, and the root keeps browsers out', () => {
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json', 'storage-rules.hardened.rules', 'staging/storage.rules']) {
    assert.ok(!read(f).includes('b3BugReports'), f + ' must not mention b3BugReports (the root rule already keeps browsers out)');
  }
  const live = JSON.parse(read('firebase-rules.json')).rules;
  assert.equal(live['.read'], false); assert.equal(live['.write'], false);
  assert.equal(live.b3BugReports, undefined);
});

test('the live and staging copies are the same checks, and both are exported', () => {
  assert.equal(read('backend/functions/bug-report-core.cjs'), read('backend/functions-staging/bug-report-core.cjs'));
  assert.match(read('backend/functions/index.js'), /exports\.bugReport\s*=\s*require\('\.\/bug-report'\)\.bugReport;/);
  assert.match(read('backend/functions-staging/index.js'), /exports\.bugReport = require\('\.\/bug-report'\)\.bugReport;/);
  const staging = read('backend/functions-staging/bug-report.js');
  assert.match(staging, /assertNoProductionFirebaseTarget/);
  assert.match(staging, /cors:STAGING_ORIGINS/);
  assert.ok(!/@gmail\.com/.test(read('backend/functions/bug-report.js') + read('backend/functions/bug-report-core.cjs')), 'no personal email in the function');
});

test('a saved tap keeps only its shape; names in old browsers tap text are cut off by the server', () => {
  assert.equal(core.tapShape('button#askShare "Ask Moshe Levi to share his screen"'), 'button#askShare');
  assert.equal(core.tapShape('div "Hi, Moshe Levi! Here is"'), 'div');
  assert.equal(core.tapShape('input#studentNameInput[text]'), 'input#studentNameInput[text]');
  assert.equal(core.tapShape('input#classPin [removed] (private field)'), 'input#classPin');
  assert.equal(core.tapShape('input#pin[password] (private field)'), 'input#pin[password] (private field)');
  assert.equal(core.tapShape('div[role=tab]'), 'div[role=tab]');
  assert.equal(core.tapShape('Moshe Levi'), '');
  const r = core.cleanReport({ clicks: [{ t: 3, what: 'body "Daily Checklist Moshe Levi"', path: '/x' }] });
  assert.deepEqual(r.clicks.map(c => c.what), ['body']);
});
