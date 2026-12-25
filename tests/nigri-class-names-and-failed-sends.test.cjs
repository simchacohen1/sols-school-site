'use strict';
// 24 Dec 2026: "B3 ET · Afternoon" / "B3 WT · Afternoon" go to Nigri's "B3 ET" / "B3 WT" from EVERY page that sends; a send that did not go
// through is kept; a Lamdan draft follows the ratings until it is sent. Nothing here reaches Nigri: fetch is a stand-in.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8').replace(/\r\n/g, '\n');
const SECTIONS = JSON.parse(read('shared/nigri-class-sections.json')).sections;
const tick = () => new Promise(r => setTimeout(r, 20));

function load({ answer, cloud = 'ok', kept, user = { uid: 't1', displayName: 'Test Teacher', getIdToken: async () => 'tok' }, connect } = {}) {
  const sent = [], pushed = [], store = kept ? { 'nigriFailedSends-v1': JSON.stringify(kept) } : {};
  const ref = p => ({ push: async v => { if (cloud !== 'ok') throw new Error('PERMISSION_DENIED'); pushed.push({ p, v }); }, limitToLast() { return this; },
    once: async () => ({ val: () => { if (cloud !== 'ok') throw new Error('PERMISSION_DENIED'); const mine = {}; pushed.forEach((x, i) => { mine['k' + i] = x.v; }); return /\/teachers\//.test(p) ? { displayName: 'Test Teacher' } : p.endsWith('nigriFailedSends') ? { t1: mine } : mine; } }) });
  const auth = { currentUser: user, onAuthStateChanged: cb => { setTimeout(() => cb(user), 0); return () => {}; } };
  const app = { auth: () => auth, database: () => ({ ref }) };
  const window = { location: { pathname: '/sync-to-nigri/x.html' }, firebase: { apps: [app], app: () => app, auth: () => auth, database: () => ({ ref }) } };
  const document = { readyState: 'complete', querySelectorAll: () => [], addEventListener() {}, getElementById: () => null, createElement: () => ({ style: {}, append() {}, appendChild() {} }), head: { appendChild() {} }, body: {} };
  const box = { window, document, console, setTimeout, clearTimeout, AbortController, URL, location: window.location,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    fetch: async (url, init) => { if (/\/health$/.test(url)) return { status: 200, ok: true }; if (/nigri-login/.test(url)) return new Response(JSON.stringify({ saved: true }), { status: 200 });
      sent.push({ url, init, body: JSON.parse(init.body) }); return answer(init); } };
  vm.createContext(box); vm.runInContext(read('sync-to-nigri/nigri-auth.js'), box);
  if (connect) { window.B3NigriGate = { ready: Promise.resolve({ allowed: true, reason: 'teacher' }), result: { allowed: true, reason: 'teacher' } }; vm.runInContext(read('sync-to-nigri/nigri-connect.js'), box); }
  return { A: window.NigriAuth, C: window.NigriConnect, sent, pushed, local: () => JSON.parse(store['nigriFailedSends-v1'] || '[]') };
}
const reply = (data, status = 200) => async () => new Response(JSON.stringify(data), { status });
const post = body => ({ method: 'POST', headers: {}, body: JSON.stringify(body) });
const BODY = { class_section: 'B3 ET · Afternoon', topic: 'A Chossid is a Lamdan', test_name: 'Parshas Test', date: '2026-12-25', students: [{ name: 'Test One', mark: 97, comment: 'secret comment' }] };

test('every way a class is written becomes the class Nigri has', () => {
  const { nigriClass } = load({ answer: reply({}) }).A;
  for (const [a, b] of [['B3 ET · Afternoon', 'B3 ET'], ['B3 WT · Afternoon', 'B3 WT'], ['B3 ET Afternoon', 'B3 ET'], ['B3 WT - Afternoon', 'B3 WT'], ['B3 ET (Morning)', 'B3 ET'], ['b3_et_afternoon', 'B3 ET'],
    ['b3_wt_afternoon', 'B3 WT'], ['et', 'B3 ET'], ['wt', 'B3 WT'], ['B4 ET 2 · Morning', 'B4 ET 2'], ['b6_et_1_afternoon', 'B6 ET 1']]) assert.equal(nigriClass(a), b, a);
  for (const s of SECTIONS) assert.equal(nigriClass(s), s, 'a real Nigri class is never changed');
  for (const s of ['B4 ET 1+2 Afternoon', 'Test Class Alef', '', 'Class B3']) assert.equal(nigriClass(s), s, 'never guessed: ' + s);
});

for (const path of ['/sync-marks', '/sync-points', '/attach-reports']) test('owner route ' + path + ': the afternoon class is sent as B3 ET, the rest of the body is untouched', async () => {
  const w = load({ answer: reply({ status: 'success', results: ['Test One: filled'] }) });
  await w.A.request(path, post(BODY)); await tick();
  assert.equal(w.sent.length, 1); assert.deepEqual(w.sent[0].body, { ...BODY, class_section: 'B3 ET' });
  assert.equal(w.pushed.length, 0, 'a send that went through is not listed'); assert.equal(w.local().length, 0);
});
test('teacher route (his own Nigri login): the afternoon class is sent as B3 WT, and a refusal is kept once', async () => {
  const w = load({ connect: true, answer: reply({ status: 'error', detail: 'Unknown class' }, 500) });
  const { response } = await w.C.sendMarks({ ...BODY, class_section: 'B3 WT · Afternoon' });
  assert.equal((await response.json()).detail, 'Unknown class', 'the page can still read the answer');
  await tick(); assert.equal(w.sent[0].body.class_section, 'B3 WT'); assert.equal(w.pushed.length, 1); assert.equal(w.pushed[0].v.section, 'B3 WT');
});

test('a refused send is kept as codes and counts only', async () => {
  const w = load({ answer: reply({ status: 'error', detail: 'Topic never appeared' }, 500) });
  await w.A.request('/sync-marks', post(BODY)); await tick();
  assert.equal(w.pushed.length, 1); const { p, v } = w.pushed[0];
  assert.equal(p, 'b3Quiz/nigriFailedSends/t1');
  assert.deepEqual({ ...v, at: 0 }, { at: 0, action: 'marks', result: 'refused', reason: 'topic', boys: 1, failed: 1, status: 500, section: 'B3 ET', date: '2026-12-25' }); assert.equal(w.local().length, 0);
});
test('saved partly: some boys failed, or Nigri broke after the mark was made', async () => {
  let w = load({ answer: reply({ status: 'success', test_id: 5, results: ['Mark created (testID=5)', 'Test Two: FAILED - No known childID'] }) });
  await w.A.request('/sync-marks', post(BODY)); await tick();
  assert.deepEqual([w.pushed[0].v.result, w.pushed[0].v.testId, w.pushed[0].v.reason, w.pushed[0].v.failed], ['partial', '5', 'some-boys', 1]); assert.doesNotMatch(JSON.stringify(w.pushed), /Test Two|childID/);
  w = load({ answer: reply({ status: 'error', detail: 'Save failed', completed_before_failure: ['Mark created (testID=77)'] }, 500) });
  await w.A.request('/sync-marks', post(BODY)); await tick();
  assert.deepEqual([w.pushed[0].v.result, w.pushed[0].v.testId], ['partial', '77']); assert.equal('failed' in w.pushed[0].v, false, 'how many boys is not known, so it is not guessed');
});
test('no name, comment, mark or Nigri text is ever kept, whatever Nigri answers', async () => {
  const NAME = 'Zztest Ploni', body = { ...BODY, class_section: 'Class of ' + NAME, topic: NAME, test_name: 'Makeup for ' + NAME, date: NAME, students: [{ name: NAME, mark: 97, comment: 'secret comment' }, { name: 'Two', mark: 5 }] };
  const answers = [
    [{ status: 'success', test_id: NAME, results: [NAME + ': FAILED - locator.fill("97") secret comment', 'Two: filled'] }, 200, 'some-boys', 1],
    [{ status: 'success', test_id: 5, results: ["Could not set 'Marking done': " + NAME] }, 200, 'not-finished', 0],
    [{ status: 'error', detail: NAME + ' secret comment', completed_before_failure: ['Mark created (testID=7)', NAME + ': filled', 'Two: POINTS FAILED - ' + NAME] }, 500, 'server', 1],
    [{ status: 'error', detail: "Could not select grade 'B3 ET': " + NAME }, 500, 'class', 2], [{ detail: "Failed during period 'x': " + NAME }, 500, 'period', 2],
    [{ error: NAME }, 403, 'not-allowed', 2], [{ detail: 'Could not submit: ' + NAME }, 500, 'form', 2], [{ detail: { x: NAME } }, 422, 'rejected', 2], [{ detail: 'Nigri login failed ' + NAME }, 500, 'nigri-login', 2] ];
  for (const cloud of ['ok', 'denied']) for (const [data, status, reason, failed] of answers) {
    const w = load({ cloud, answer: reply(data, status) }); await w.A.request('/sync-marks', post(body)); await tick();
    const kept = cloud === 'ok' ? w.pushed.map(x => x.v) : w.local(); assert.equal(kept.length, 1, reason); assert.deepEqual([kept[0].reason, kept[0].failed, kept[0].boys], [reason, failed, 2]);
    assert.doesNotMatch(JSON.stringify(kept), /Zztest|Ploni|secret|Teacher|"97"|Makeup/);
    for (const k of Object.keys(kept[0])) assert.ok(['at', 'action', 'result', 'reason', 'boys', 'failed', 'status', 'section', 'date', 'testId', 'id', 'uid'].includes(k), k);
  }
});
test('records this browser kept earlier lose names and free text as soon as the page opens, and old shared ones are never shown raw', async () => {
  const old = { id: 'l1', uid: 't1', at: 1766600000000, action: 'Marks (check only)', page: '/x', section: 'B3 ET', topic: 'T', name: 'Makeup for Ploni', date: '2026-12-24', boys: 3, result: 'partial', reason: 'Ploni Test: FAILED - No known childID', status: 200, testId: '12', who: 'Test Teacher' };
  const w = load({ kept: [old], cloud: 'denied', answer: reply({}) });
  assert.deepEqual(w.local(), [{ at: old.at, action: 'marks-check', result: 'partial', reason: 'some-boys', boys: 3, status: 200, section: 'B3 ET', date: '2026-12-24', testId: '12', id: 'l1', uid: 't1' }]);
  const { id, uid, ...shared } = old, s = load({ answer: reply({}) }); s.pushed.push({ p: 'x', v: shared });
  const all = (await s.A.failedSends(true)).list; assert.equal(all.length, 1); assert.doesNotMatch(JSON.stringify(all), /Ploni|childID/); assert.equal(all[0].who, 'Test Teacher', 'the owner still sees whose send it was');
  assert.equal('who' in (await s.A.failedSends(false)).list[0], false);
});
test('a broken connection is kept as "not sure" and the page still gets the error', async () => {
  const w = load({ answer: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(w.A.request('/sync-marks', post(BODY)), /may or may not have reached Nigri/); await tick();
  assert.equal(w.sent.length, 1, 'never sent twice'); assert.deepEqual([w.pushed[0].v.result, w.pushed[0].v.reason], ['unknown', 'no-answer']);
});
test('sign-in refused but the old key worked: that is not a failure', async () => {
  const w = load({ answer: async init => new Response(JSON.stringify({ status: 'success' }), { status: init.headers['X-Sync-Key'] ? 200 : 401 }) });
  assert.equal((await w.A.request('/sync-points', post(BODY), 'fake-key')).via, 'key'); await tick(); assert.equal(w.pushed.length, 0);
});
test('when the shared list cannot be written the record stays in this browser and is still shown', async () => {
  const w = load({ cloud: 'denied', answer: reply({ status: 'error', detail: 'No' }, 500) });
  await w.A.request('/sync-marks', post(BODY)); await tick();
  assert.equal(w.local().length, 1);
  const r = await w.A.failedSends(false); assert.equal(r.list.length, 1); assert.equal(r.list[0].onlyHere, true); assert.match(r.error, /PERMISSION/);
});

test('every page that sends to Nigri goes through the shared helper, never its own fetch', () => {
  for (const f of ['chossid-lamdan.html', 'weekly-quiz/chossid-lamdan.html', 'weekly-quiz/B3SchoolMarksBridge.html']) {
    const p = read(f); assert.match(p, /NigriAuth\.track\('\/sync-marks'/, f); assert.match(p, /nigri-auth\.js/, f);
    assert.doesNotMatch(p, /await fetch\(SYNC_URL,\{[^\n]*\}\);\n/, f);
  }
  assert.match(read('sync-to-nigri/index.html'), /NigriAuth\.request\("\/sync-points"/);
  assert.match(read('weekly-quiz/nigri-sync.js'), /\^\(b3_\)\?wt\(_\|\$\)/, 'the old quiz screen no longer calls B3 WT Afternoon B3 ET');
});
test('Attendance: a B3 afternoon class is B3 ET / B3 WT, with the afternoon list of names', () => {
  const p = read('sync-to-nigri/index.html'), code = /function nigriRoster\(\) \{[\s\S]*?\n\/\/ A teacher's own Student Rewards classes/.exec(p)[0];
  const run = (c, W) => { const box = { window: { NigriAuth: load({ answer: reply({}) }).A, WEEKLY_NIGRI_ROSTER: W }, classSelect: { value: 'x' }, ROSTERS: { 'B3 ET': ['Morning Boy'], 'B3 WT': ['West Boy'] }, dp: { teacherClasses: [{ id: 'x', ...c }] } };
    vm.createContext(box); return vm.runInContext(code + '\n;[sectionLabel(), nigriRoster()]', box); };
  const W = { rosters: { b3_et_afternoon: ['a', 'b'] }, names: { a: 'One Test', b: 'Two Test' } }, j = x => JSON.parse(JSON.stringify(x));
  assert.deepEqual(j(run({ name: 'B3 ET · Afternoon', b3ClassId: 'b3_et_afternoon' }, W)), ['B3 ET', ['One Test', 'Two Test']]);
  assert.deepEqual(j(run({ name: 'B3 WT · Afternoon', b3ClassId: 'b3_wt_afternoon' }, null)), ['B3 WT', ['West Boy']]);
  assert.deepEqual(j(run({ name: 'B3 ET', b3ClassId: 'et' }, W)), ['B3 ET', ['Morning Boy']]);
  assert.deepEqual(j(run({ name: 'Test Class' }, W)), ['Test Class', null]);
});
test('Lamdan page: the afternoon classes have their own drafts and names, and Nigri\'s class name', () => {
  const p = read('sync-to-nigri/chossid-lamdan.html');
  const code = p.slice(p.indexOf('const sectionOf=c=>'), p.indexOf('// ---------- drafts: this browser'));
  const w = {}; vm.runInNewContext(read('record_pesukim/weekly-nigri-roster.js'), { window: w });
  const box = { ROSTER: w.WEEKLY_NIGRI_ROSTER, window: { NigriAuth: load({ answer: reply({}) }).A } }; vm.createContext(box);
  const f = c => { box.c = c; return JSON.parse(vm.runInContext('(()=>{' + code + ';return JSON.stringify([classSection(c),classTitle(c),wsClassOf(c),(nigriNames(c)||[]).length])})()', box)); };
  assert.deepEqual(f({ name: 'B3 ET · Afternoon', b3ClassId: 'b3_et_afternoon' }), ['B3 ET', 'B3 ET Afternoon', 'b3_et_afternoon', 13]);
  assert.deepEqual(f({ name: 'B3 WT · Afternoon', b3ClassId: 'b3_wt_afternoon' }), ['B3 WT', 'B3 WT Afternoon', 'b3_wt_afternoon', 6]);
  assert.deepEqual(f({ name: 'B3 ET', b3ClassId: 'et' }), ['B3 ET', 'B3 ET', 'et', 12]);
  assert.equal(f({ name: 'B5 ET · Morning', b3ClassId: 'b5_et_morning' })[0], 'B5 ET');
});

test('Lamdan draft: new ratings change the untouched marks, never the teacher\'s own', () => {
  const L = require('../shared/chossid-lamdan-marks.js');
  const row = (name, mark, o) => ({ name, mark, comment: 'c' + mark, learning: null, participation: null, noRatings: true, edited: false, ...o });
  const old = { a: row('A', 95), b: row('B', '88', { comment: 'mine', edited: true }), c: row('C', 95), gone: row('Gone', 95) };
  const fresh = { a: row('A', 100, { learning: 4, participation: 4, noRatings: false }), b: row('B', 100, { learning: 4, noRatings: false }), c: row('C', 95), n: row('New', 95) };
  const r = L.refreshStudents(old, fresh, []);
  assert.deepEqual([r.students.a.mark, r.students.a.learning, r.students.a.noRatings], [100, 4, false]);
  assert.deepEqual([r.students.b.mark, r.students.b.comment, r.students.b.learning], ['88', 'mine', 4]);
  assert.ok(r.students.n && r.students.gone); assert.deepEqual(r.changed, ['A', 'New']); assert.equal(old.a.mark, 95, 'the old draft object is not changed');
  assert.deepEqual(L.refreshStudents(r.students, { ...fresh }, []), { students: r.students, changed: [], touched: false });
  assert.equal(L.refreshStudents({ a: row('A', 100) }, { a: row('A', 95) }, ['a']).students.a.mark, 100, 'ratings that could not be read never turn a mark back to 95');
});
test('Lamdan page: a draft is refreshed when opened and again before it is sent, and a sent week never moves', () => {
  const p = read('sync-to-nigri/chossid-lamdan.html');
  assert.match(p, /if\(!d\|\|d\.sent\)return \{changed:\[\]\}/); assert.match(p, /extra=await refreshDraft\(draft\)/);
  const send = p.slice(p.indexOf("$('sendBtn').onclick"));
  assert.ok(send.indexOf('refreshDraft(d)') > 0 && send.indexOf('refreshDraft(d)') < send.indexOf('sendToNigri(j.body)'));
});
test('Lamdan page: unreadable name matches count as unread (never 95), and changing class during the check sends nothing', async () => {
  const p = read('sync-to-nigri/chossid-lamdan.html'), code = p.slice(p.indexOf('async function buildDraft('), p.indexOf('// The ratings keep coming in after'));
  const run = async load => { const box = { L: require('../shared/chossid-lamdan-marks.js'), NM: require('../sync-to-nigri/nigri-name-match.js'), nigriNames: () => ['Zeldovich Berel'], classSection: () => 'B3 ET', parshaFor: async () => 'x',
    world: { students: async () => [{ id: 's', name: 'Someone Else' }], days: async () => ({ ratings: {}, att: {} }), store: { load } } };
    vm.createContext(box); vm.runInContext(code, box); return box.buildDraft({ id: 'c' }, '2026-12-25'); };
  assert.equal((await run(async () => { throw new Error('offline'); })).unread.length, 1);
  assert.equal((await run(async () => ({}))).unread.length, 0, 'a boy who is simply not matched is not an error');
  const send = p.slice(p.indexOf("$('sendBtn').onclick"));
  assert.ok(send.indexOf('if(draft!==d)return') > send.indexOf('refreshDraft(d)') && send.indexOf('if(draft!==d)return') < send.indexOf('sendToNigri(j.body)'));
});
test('rules: a teacher adds and reads only his own failed sends, nobody changes one, the owner reads all', () => {
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json']) {
    const r = JSON.parse(read(f)).rules.b3Quiz.nigriFailedSends;
    assert.match(r.$uid['.read'], /auth\.uid == \$uid/); assert.match(r.$uid.$id['.write'], /auth\.uid == \$uid.*!data\.exists\(\) && newData\.exists\(\)/);
    assert.doesNotMatch(r['.read'], /teachers/); assert.equal(r.$uid.$id.$other['.validate'], false);
    // The page, the list and the rules know the same codes, and the rules take no free text.
    const codes = /const REASONS = \[(.*?)\]/.exec(read('sync-to-nigri/nigri-auth.js'))[1].replace(/'/g, '').split(', ');
    assert.ok(r.$uid.$id.reason['.validate'].includes('/^(' + codes.join('|') + ')$/'), f);
    const list = read('sync-to-nigri/nigri-failed-sends.js'); for (const c of codes) assert.ok(list.includes("'" + c + "': '"), c);
    assert.deepEqual(Object.keys(r.$uid.$id).filter(k => !/^[.$]/.test(k)).sort(), ['action', 'at', 'boys', 'date', 'failed', 'reason', 'result', 'section', 'status', 'testId']);
    for (const [k, v] of Object.entries(r.$uid.$id)) if (!/^[.$]/.test(k)) assert.match(v['.validate'], /matches\(|isNumber\(\)/, k);
  }
});
