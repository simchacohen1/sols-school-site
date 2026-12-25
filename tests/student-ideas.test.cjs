'use strict';
// "Suggest an idea": only a signed-in boy can send one, his name and class come from his sign-in, boys can never read ideas, a
// teacher reads only his own classes, the owner reads all, and the weekly summary reads only and carries no names.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../backend/functions/student-ideas-core.cjs');
const week = require('../scripts/student-ideas-week.cjs');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');

const WS = 'b3Games/workspaces/b3-2026/';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
function makeDb() {
  const tree = {};
  const parts = p => p.split('/');
  const get = p => parts(p).reduce((o, k) => (o == null ? null : o[k] ?? null), tree);
  const set = (p, v) => { const k = parts(p), last = k.pop(); let o = tree; for (const x of k) o = o[x] ??= {}; if (v === null) delete o[last]; else o[last] = structuredClone(v); };
  for (const [id, name] of [['ALEF', 'Alef Class'], ['BEIS', 'Beis Class']]) { set(`${WS}classes/${id}/active`, true); set(`${WS}classes/${id}/name`, name); }
  set(`${WS}classes/ALEF/members/s1`, { active: true }); set('b3Games/students/s1/profile', { name: 'Test Student A1' });
  set(`${WS}classes/BEIS/members/s2`, { active: true }); set('b3Games/students/s2/profile', { name: 'Test Student B1' });
  set(`${WS}classes/ALEF/members/gone`, { active: false });
  set(`${WS}teachers/tAlef`, { active: true, classIds: { ALEF: true } });
  set(`${WS}teachers/tOff`, { active: false, classIds: { ALEF: true } });
  set('b3Games/admins/owner1/active', true);
  let n = 0, clock = 1_800_000_000_000;
  const store = {
    get: async p => structuredClone(get(p)), set: async (p, v) => set(p, v),
    lastChildren: async (p, max) => Object.fromEntries(Object.entries(get(p) || {}).sort().slice(-max)),
    increment: async (p, cap) => { const c = get(p) || 0; if (c >= cap) return false; set(p, c + 1); return true; },
    claimGap: async (p, now, gap) => { const last = get(p) || 0; if (last && now - last < gap) return false; set(p, now); return true; }
  };
  return { get, advance: ms => { clock += ms; }, run: (identity, body) => core.handle({ body, identity, store, ownerEmail: '', now: () => clock, newId: () => 'id' + (++n) }) };
}
const boy = (id, classId) => ({ uid: 'u-' + id, b3StudentRole: 'student', b3StudentId: id, b3ClassId: classId });
const adult = uid => ({ uid, email: uid + '@x.test', firebase: { sign_in_provider: 'google.com' } });
const A1 = boy('s1', 'ALEF'), B1 = boy('s2', 'BEIS');
const send = (over = {}) => ({ action: 'idea-submit', text: 'A timer in Chazara', page: { path: '/chazara/index.html?ticket=SECRET', title: 'Chazara' }, ...over });

test('an idea is saved with his name, class, page and date; name and class come from his sign-in', async () => {
  const db = makeDb();
  const { id } = await db.run(A1, send({ screenshot: JPEG, classId: 'BEIS', studentName: 'Somebody Else' }));
  assert.deepEqual(db.get('b3StudentIdeas/ideas/' + id), { id, at: 1_800_000_000_000, text: 'A timer in Chazara', classId: 'ALEF', className: 'Alef Class', studentId: 's1', studentName: 'Test Student A1', page: { path: '/chazara/index.html', title: 'Chazara' }, hasShot: true });
  assert.equal(db.get('b3StudentIdeas/shots/' + id), JPEG);
  assert.equal(db.get('b3StudentIdeas/byClass/ALEF/' + id), true);
});

test('Hebrew is kept, long text is cut, and an empty idea or a bad picture is refused', async () => {
  const db = makeDb();
  const { id } = await db.run(A1, send({ text: 'משחק חדש ' + 'x'.repeat(2000) }));
  const { text } = db.get('b3StudentIdeas/ideas/' + id);
  assert.ok(text.startsWith('משחק חדש') && text.length === core.LIMITS.text);
  await assert.rejects(db.run(B1, send({ text: '  \n ' })), { code: 400 });
  await assert.rejects(db.run(B1, send({ screenshot: 'data:text/html;base64,AAAA' })), { code: 400 });
});

test('only a boy of the class can send: not a visitor, a teacher, or a boy who was removed', async () => {
  const db = makeDb();
  await assert.rejects(db.run(null, send()), { code: 401 });
  for (const who of [adult('tAlef'), adult('owner1'), boy('gone', 'ALEF'), boy('s2', 'ALEF')]) await assert.rejects(db.run(who, send()), { code: 403 });
  assert.equal(db.get('b3StudentIdeas'), null);
});

test('one idea every 30 seconds and at most 5 an hour for each boy; another boy is not held back', async () => {
  const db = makeDb();
  await db.run(A1, send());
  await assert.rejects(db.run(A1, send()), { code: 429 });
  await db.run(B1, send());
  for (let i = 0; i < 4; i += 1) { db.advance(31000); await db.run(A1, send()); }
  db.advance(31000);
  await assert.rejects(db.run(A1, send()), { code: 429 });
});

test('boys can never read ideas, not even their own; neither can anyone who is not an active teacher or the owner', async () => {
  const db = makeDb();
  const { id } = await db.run(A1, send());
  for (const who of [A1, B1, adult('stranger'), adult('tOff')]) {
    for (const action of ['idea-list', 'idea-get', 'idea-read', 'idea-unread']) await assert.rejects(db.run(who, { action, id }), { code: 403 }, who.uid + ' ' + action);
  }
  await assert.rejects(db.run(null, { action: 'idea-list' }), { code: 401 });
});

test('a teacher reads only the ideas of his own classes; the owner reads all of them', async () => {
  const db = makeDb();
  const a = await db.run(A1, send({ screenshot: JPEG })), b = await db.run(B1, send());
  assert.deepEqual((await db.run(adult('tAlef'), { action: 'idea-list' })).ideas.map(i => i.id), [a.id]);
  assert.equal((await db.run(adult('tAlef'), { action: 'idea-get', id: a.id })).screenshot, JPEG);
  for (const action of ['idea-get', 'idea-read']) await assert.rejects(db.run(adult('tAlef'), { action, id: b.id }), { code: 403 });
  assert.equal((await db.run(adult('owner1'), { action: 'idea-list' })).ideas.length, 2);
});

test('new and read are kept for each reader apart, and can be turned back to new', async () => {
  const db = makeDb();
  const { id } = await db.run(A1, send());
  const isRead = async uid => { const [idea] = (await db.run(adult(uid), { action: 'idea-list' })).ideas; assert.equal('readBy' in idea, false); return idea.read; };
  await db.run(adult('tAlef'), { action: 'idea-read', id });
  assert.deepEqual([await isRead('tAlef'), await isRead('owner1')], [true, false]);
  await db.run(adult('tAlef'), { action: 'idea-unread', id });
  assert.equal(await isRead('tAlef'), false);
});

test('no rules open the ideas to browsers: every rules file shuts the root and does not name them', () => {
  for (const f of ['firebase-rules.json', 'staging/database.rules.json', 'firebase-rules.hardened.json']) {
    const { rules } = JSON.parse(read(f));
    assert.deepEqual([rules['.read'], rules['.write']], [false, false], f);
    assert.ok(!Object.keys(rules).some(k => k === 'b3StudentIdeas' || k.startsWith('$')), f);
  }
});

test('the live and staging server files are the same, and both functions send ideas to them', () => {
  assert.equal(read('backend/functions/student-ideas-core.cjs'), read('backend/functions-staging/student-ideas-core.cjs'));
  for (const d of ['functions', 'functions-staging']) assert.match(read(`backend/${d}/bug-report.js`), /\(isIdea\?ideas:core\)\.handle/);
});

test('the idea button is for boys only, and the ideas page is in the owner sidebar and linked from Bug reports', () => {
  const widget = read('report-bug.js');
  assert.match(widget, /b3StudentRole === 'student'/);
  assert.match(widget, /ideaBtn\.style\.display = student &&/);
  assert.match(read('owner-sidebar.js'), /id: 'student-ideas'/);
  assert.match(read('bug-reports/index.html'), /href="\.\.\/student-ideas\/index\.html"/);
});

test('weekly summary: Sunday 6 pm to Sunday 6 pm, whenever that week\'s run really starts', () => {
  for (const now of ['2026-12-27T18:30:00', '2026-12-27T18:00:00', '2026-12-29T09:00:00']) {
    const { start, end } = week.week(new Date(now));
    assert.deepEqual([+start, +end], [+new Date('2026-12-20T18:00:00'), +new Date('2026-12-27T18:00:00')], now);
  }
  assert.equal(+week.week(new Date('2026-12-27T17:59:00')).end, +new Date('2026-12-20T18:00:00'));
});

test('weekly summary: only that week, boys are counted without their names, and the script can only read', () => {
  const range = week.week(new Date('2026-12-27T18:30:00'));
  const idea = (studentId, at, text) => ({ studentId, studentName: 'Moshe Levi', classId: 'ALEF', at: +new Date(at), text, page: { path: '/x' } });
  const out = week.summarize({ a: idea('s1', '2026-12-21T10:00:00', 'one'), b: idea('s1', '2026-12-22T10:00:00', 'two'), c: idea('s2', '2026-12-22T11:00:00', 'three'), old: idea('s3', '2026-12-20T17:00:00', 'old') }, range);
  assert.deepEqual([out.ideaCount, out.boyCount, out.ideas.map(i => i.boy)], [3, 2, ['boy 1', 'boy 1', 'boy 2']]);
  assert.ok(!/Moshe|"s1"|studentId/.test(JSON.stringify(out)));
  assert.equal(week.summarize(null, range).ideaCount, 0);
  assert.ok(week.keyAt(1000) < week.keyAt(2000) && week.keyAt(1000).length === 8);
  const src = read('scripts/student-ideas-week.cjs');
  assert.deepEqual(src.match(/firebase database:\w+/g), ['firebase database:get']);
});

test('REGRESSION: the idea button only looks at who is signed in; it never subscribes to the page\'s sign-in (that broke Owner Admin\'s sign-in test)', async () => {
  const src = read('report-bug.js'), a = src.indexOf('  function watchSignIn() {'), body = src.slice(a, src.indexOf('\n  }\n', a) + 4);
  const user = role => ({ getIdTokenResult: async () => ({ claims: { b3StudentRole: role } }) });
  const auth = { currentUser: null, onAuthStateChanged() { throw new Error('must not subscribe'); } };
  const w = new Function('win', 'schedulePlace', `let student=false,seenUser=null,spot={};${body}return{look:watchSignIn,isStudent:()=>student};`)({ firebase: { apps: [{}], auth: () => auth } }, () => {});
  const after = async who => { auth.currentUser = who; w.look(); await new Promise(setImmediate); return w.isStudent(); };
  assert.deepEqual([await after(null), await after(user('student')), await after(user('teacher')), await after(user('student')), await after(null)], [false, true, false, true, false]);
  assert.ok(!/onAuthStateChanged/.test(body));
});
