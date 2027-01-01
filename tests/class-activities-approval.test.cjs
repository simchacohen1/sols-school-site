'use strict';
// Class Activities, Teacher approval (issue #1630, docs/class-activities-teacher-approval.md). Fictional boys, a small pretend database.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const core = require('../backend/functions/class-activities-core.cjs'), Bridge = require('../class-activities/approval.js');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const DAY = 86400000, HTML = read('e2e-staging/fixtures/class-activity-approval.html');

const { world, teacher, boy } = require('./helpers/class-activities-world.cjs');
async function given(html = HTML) { const w = world(); w.id = (await w.run(teacher('both'), { action: 'upload', name: 'Yud Shvat', classIds: ['cA', 'cB'], html })).id; return w; }
const act = (id, text = 'I helped my brother', more = {}) => ({ id, date: '2027-01-12', category: 'Helping', text, ...more });
const send = (w, who, entry) => w.run(who, { action: 'approvalSubmit', id: w.id, entry });
const mine = (w, who) => w.run(who, { action: 'approvalState', id: w.id });
const answer = (w, who, body) => w.run(who, { action: 'approvalDecide', classId: 'cA', id: w.id, studentId: 's1', entryId: 'a1', rev: 1, decision: 'approve', ...body });
const refused = (p, reason, code) => assert.rejects(p, e => { if (reason) assert.equal(e.reason, reason); if (code) assert.equal(e.code, code); return true; });

test('two acts, one approved: the boy sees one approved and one waiting, also after opening again', async () => {
  const w = await given();
  assert.deepEqual(await mine(w, boy('s1')), { entries: [], counts: { pending: 0, approved: 0, sentBack: 0 } });
  await send(w, boy('s1'), act('a1')); await send(w, boy('s1'), act('a2', 'I shared my snack'));
  const list = (await w.run(teacher('tA'), { action: 'approvals', classId: 'cA' })).activities[0];
  assert.equal(list.name, 'Yud Shvat'); assert.equal(list.students[0].name, 'Avi'); assert.deepEqual(list.counts, { pending: 2, approved: 0, sentBack: 0 });
  assert.equal((await answer(w, teacher('tA'))).entry.status, 'approved');
  const now = await mine(w, boy('s1'));
  assert.deepEqual(now.counts, { pending: 1, approved: 1, sentBack: 0 });
  assert.equal(now.entries.find(e => e.id === 'a1').status, 'approved');
  assert.ok(!JSON.stringify(now).includes('tA'), 'the boy is not told which account answered');
});

test('one activity in two classes: separate lists, and no reading or approving across classes', async () => {
  const w = await given();
  await send(w, boy('s1'), act('a1')); await send(w, boy('s3', 'cB'), act('a1', 'Class B act'));
  assert.equal((await mine(w, boy('s2'))).entries.length, 0, 'not another boy of his class');
  assert.equal((await mine(w, boy('s3', 'cB'))).entries[0].text, 'Class B act');
  assert.ok(!JSON.stringify(await w.run(teacher('tB'), { action: 'approvals', classId: 'cB' })).includes('brother'));
  await refused(w.run(teacher('tB'), { action: 'approvals', classId: 'cA' }), null, 403);
  await refused(answer(w, teacher('tB')), null, 403);
  await refused(answer(w, teacher('tB'), { classId: 'cB' }), null, 403); // his own class, a boy who is not in it
  await refused(answer(w, teacher('tA'), { classId: 'cB', studentId: 's3' }), null, 403);
  assert.equal((await mine(w, boy('s1'))).counts.approved, 0);
});

test('a boy cannot approve himself: not by extra fields, not by asking, not by saved progress', async () => {
  const w = await given();
  const r = await send(w, boy('s1'), act('a1', 'x', { status: 'approved', rev: 9, note: 'wow', studentId: 's2', classId: 'cB', decidedAt: 5, decidedBy: 'tA' }));
  assert.deepEqual([r.entry.status, r.entry.rev, r.entry.note, r.entry.decidedAt], ['pending', 1, '', 0]);
  assert.deepEqual(Object.keys(w.node().cA[w.id].students), ['s1']);
  await w.run(boy('s1'), { action: 'approvalSubmit', id: w.id, classId: 'cB', studentId: 's2', status: 'approved', entry: act('a2') });
  assert.equal(w.node().cB, undefined);
  await refused(answer(w, boy('s1')), null, 403);
  await refused(w.run(boy('s1'), { action: 'approvals', classId: 'cA' }), null, 403);
  await w.set(`classActivityProgress/b3-2026/cA/${w.id}/s1`, { state: JSON.stringify({ a1: 'approved', status: 'approved' }), size: 9, at: 1 });
  assert.deepEqual((await mine(w, boy('s1'))).counts, { pending: 2, approved: 0, sentBack: 0 });
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json']) {
    const rules = JSON.parse(read(f).replace(/^\uFEFF/, '')).rules;
    assert.equal(rules['.read'], false); assert.equal(rules['.write'], false); assert.equal(rules.classActivityApprovals, undefined, f + ': browsers have no access');
  }
});

test('who is refused: signed out, no class, other class, hidden, locked, deleted, not an approval activity, removed teacher', async () => {
  const w = await given();
  await send(w, boy('s1'), act('a1'));
  for (const no of [null, {}, { uid: 'x' }]) { await assert.rejects(answer(w, no)); await assert.rejects(w.run(no, { action: 'approvals', classId: 'cA' })); await assert.rejects(send(w, no, act('z'))); }
  await refused(send(w, boy('s1', ''), act('z')), 'not_in_class');
  await refused(send(w, boy('s1', 'cB'), act('z')), 'not_in_class');
  await refused(send(w, boy('s4', 'cC'), act('z')), 'not_available');
  await refused(send(w, teacher('tA'), act('z')), 'preview');
  await w.run(teacher('both'), { action: 'update', id: w.id, hidden: true });
  await refused(mine(w, boy('s1')), 'not_available'); await refused(send(w, boy('s1'), act('z')), 'not_available');
  assert.equal((await answer(w, teacher('tA'))).entry.status, 'approved', 'the teacher can still answer while it is hidden');
  await w.run(teacher('both'), { action: 'update', id: w.id, hidden: false });
  await w.set('b3Games/workspaces/b3-2026/classes/cA/toolGrants/class-activities', false);
  await refused(send(w, boy('s1'), act('z')), 'locked'); await refused(mine(w, boy('s1')), 'locked');
  await w.set('b3Games/workspaces/b3-2026/classes/cA/toolGrants/class-activities', true);
  await w.set('b3Games/workspaces/b3-2026/teachers/tA/classIds/cA', null);
  await refused(answer(w, teacher('tA'), { decision: 'undo' }), null, 403);
  await w.set('b3Games/workspaces/b3-2026/teachers/both/active', false);
  await refused(answer(w, teacher('both'), { decision: 'undo' }), null, 403);
  await w.set('b3Games/workspaces/b3-2026/classes/cA/members/s1/active', false);
  await refused(mine(w, boy('s1')), 'not_in_class');
  const plain = await given('<html><body>x</body></html>');
  await refused(mine(plain, boy('s1')), 'not_enabled'); await refused(send(plain, boy('s1'), act('a1')), 'not_enabled');
  assert.equal(plain.node(), undefined);
});

test('the same submit or the same click twice changes nothing', async () => {
  const w = await given();
  const one = await send(w, boy('s1'), act('a1')); w.clock.t += 5000;
  assert.deepEqual(await send(w, boy('s1'), act('a1')), one);
  const first = await answer(w, teacher('tA')); w.clock.t += 5000;
  const second = await answer(w, teacher('both'));
  assert.equal(first.changed, true); assert.equal(second.changed, false); assert.deepEqual(second.entry, first.entry);
  assert.deepEqual((await send(w, boy('s1'), act('a1'))).entry, first.entry, 'sent again after approval: still approved');
  assert.equal(w.node().cA[w.id].students.s1.a1.history.length, 1);
  assert.equal(w.node().cA[w.id].students.s1.a1.decidedBy, 'tA');
});

test('send back, correct, approve, undo: words are never approved unseen, and the history stays', async () => {
  const w = await given();
  await send(w, boy('s1'), act('a1', 'helpd'));
  assert.equal((await answer(w, teacher('tA'), { decision: 'sendBack', note: 'Who did you help? <b>' })).entry.note, 'Who did you help? b');
  assert.equal((await mine(w, boy('s1'))).counts.sentBack, 1);
  await refused(answer(w, teacher('tA')), 'answered', 409);
  const fixed = await send(w, boy('s1'), act('a1', 'I helped my brother'));
  assert.deepEqual([fixed.entry.status, fixed.entry.rev, fixed.entry.note], ['pending', 2, '']);
  await refused(answer(w, teacher('tA')), 'changed', 409);
  await refused(answer(w, teacher('tA'), { rev: undefined }), 'changed', 409);
  await answer(w, teacher('tA'), { rev: 2 });
  await refused(send(w, boy('s1'), act('a1', 'something else')), 'already_approved', 409);
  assert.equal((await answer(w, teacher('tA'), { rev: 2, decision: 'undo' })).entry.status, 'pending');
  const kept = w.node().cA[w.id].students.s1.a1;
  assert.deepEqual(kept.history.map(h => h.what), ['sendBack', 'corrected', 'approve', 'undo']);
  assert.equal(kept.history[1].text, 'helpd'); assert.ok(!kept.decidedBy);
  await refused(answer(w, teacher('tA'), { entryId: 'nope' }), 'not_found', 404);
  await refused(answer(w, teacher('tA'), { studentId: undefined }), null, 400);
  await refused(answer(w, teacher('tA'), { decision: 'award' }), null, 400);
});

test('approvals stay through reset progress, a new file, archiving, taking off the class and deleting', async () => {
  const w = await given(), T = teacher('both');
  await send(w, boy('s1'), act('a1')); await answer(w, teacher('tA'));
  const same = async () => assert.equal(w.node().cA[w.id].students.s1.a1.status, 'approved');
  await w.run(T, { action: 'resetProgress', id: w.id, classId: 'cA' }); await same();
  await w.run(T, { action: 'upload', id: w.id, name: 'Yud Shvat', classIds: ['cA', 'cB'], html: HTML + ' ', resetProgress: true }); await same();
  assert.equal((await mine(w, boy('s1'))).counts.approved, 1);
  await w.run(T, { action: 'update', id: w.id, archived: true }); await same();
  await w.run(T, { action: 'update', id: w.id, archived: false, hidden: false, classIds: ['cB'] }); await same();
  let row = (await w.run(teacher('tA'), { action: 'approvals', classId: 'cA' })).activities[0];
  assert.equal(row.live, false); assert.equal(row.name, 'Yud Shvat');
  await refused(answer(w, teacher('tA'), { decision: 'undo' }), null, 404);
  await w.run(T, { action: 'delete', id: w.id }); await same();
  row = (await w.run(teacher('tA'), { action: 'approvals', classId: 'cA' })).activities[0];
  assert.deepEqual([row.live, row.name, row.counts.approved], [false, 'Yud Shvat', 1]);
});

test('limits: each field, dates by New York time, and 200 acts', async () => {
  const w = await given(), bad = e => refused(send(w, boy('s1'), e), 'bad_entry', 400);
  for (const e of [null, 'x', [], {}, act('has space'), act('x'.repeat(41)), act(5), act('a1', ''), act('a1', '  '), act('a1', 7), act('a1', 'x'.repeat(301)), act('a1', 'x', { category: 'c'.repeat(41) }),
    act('a1', 'x', { date: '2027-02-30' }), act('a1', 'x', { date: '1/2/2027' }), act('a1', 'x', { date: '2027-01-14' }), act('a1', 'x', { date: '2025-12-01' })]) await bad(e);
  assert.equal(w.node(), undefined, 'nothing was stored');
  w.clock.t = Date.parse('2027-01-14T03:00:00Z'); // 10 pm on the 13th in New York
  await bad(act('a1', 'x', { date: '2027-01-14' })); await send(w, boy('s1'), act('a1', 'x', { date: '2027-01-13' }));
  await send(w, boy('s1'), act('__proto__', 'odd id')); assert.equal((await mine(w, boy('s1'))).entries.length, 1 + (Object.keys(w.node().cA[w.id].students.s1).includes('__proto__') ? 1 : 0));
  await w.set(`classActivityApprovals/b3-2026/cA/${w.id}/students/s1`, Object.fromEntries([...Array(200)].map((_, i) => ['e' + i, { date: '2027-01-01', category: '', text: 't', status: 'pending', rev: 1, submittedAt: i }])));
  await refused(send(w, boy('s1'), act('more')), 'too_many', 409);
  assert.equal((await send(w, boy('s1'), act('e5', 'fixed'))).entry.rev, 2, 'he can still correct one');
});

// ---- the page's bridge ----
function page(call, preview) {
  const heard = {}, sent = [], frameWin = { postMessage: m => sent.push(JSON.parse(JSON.stringify(m))) }, timers = [];
  const on = (k, f) => { heard[k] = f; };
  const win = { document: { visibilityState: 'visible', addEventListener: on, removeEventListener: k => delete heard[k] }, addEventListener: on, removeEventListener: k => delete heard[k] };
  const b = Bridge.attach({ frame: { contentWindow: frameWin }, win, preview, call, setTimer: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimer: i => { if (timers[i - 1]) timers[i - 1].f = null; } });
  const say = (data, source = frameWin) => heard.message && heard.message({ source, data }), rest = () => new Promise(r => setTimeout(r, 5));
  return { b, say, sent, rest, timers, heard };
}
const E = { id: 'a1', status: 'pending' }, COUNTS = { pending: 1, approved: 0, sentBack: 0 };

test('the bridge: could not load is never sent as an empty list, and every error has a code', async () => {
  const errors = [[new Error('No internet'), 'offline', true], [Object.assign(new Error(''), { status: 500 }), 'server', true], [Object.assign(new Error(''), { status: 401 }), 'signed_out', false],
    [Object.assign(new Error('locked'), { status: 403, reason: 'locked' }), 'locked', false], [Object.assign(new Error('Unknown request.'), { status: 400 }), 'not_enabled', false]];
  for (const [err, code, retry] of errors) {
    const p = page(async () => { throw err; });
    p.say({ type: 'sols-approval-ready' }); await p.rest();
    assert.equal(p.sent.length, 1); assert.deepEqual([p.sent[0].ok, p.sent[0].error.code, p.sent[0].error.retry, 'entries' in p.sent[0], 'counts' in p.sent[0]], [false, code, retry, false, false]);
  }
  const odd = page(async () => ({})); odd.say({ type: 'sols-approval-ready' }); await odd.rest(); assert.equal(odd.sent[0].error.code, 'server');
  const empty = page(async () => ({ entries: [], counts: { pending: 0, approved: 0, sentBack: 0 } })); empty.say({ type: 'sols-approval-ready' }); await empty.rest();
  assert.equal(empty.sent[0].ok, true); assert.deepEqual(empty.sent[0].entries, []);
  const hung = page(() => new Promise(() => {})); hung.say({ type: 'sols-approval-ready' }); await hung.rest(); hung.timers.filter(t => t.f && t.ms === 20000).forEach(t => t.f()); await hung.rest();
  assert.equal(hung.sent[0].error.code, 'offline');
});

test('the bridge: only this frame, only the four fields, limits, preview, and news from the teacher', async () => {
  const calls = []; let status = 'pending';
  const p = page(async b => { calls.push(b); return b.action === 'approvalState' ? { entries: [{ ...E, status }], counts: COUNTS } : { entry: E }; });
  p.say({ type: 'sols-approval-ready' }, {}); p.say({ type: 'sols-save', state: 1 }); await p.rest(); assert.equal(calls.length, 0, 'another window, or an activity that does not use it: no requests');
  p.say({ type: 'sols-approval-submit', requestId: 'r1', entry: { ...act('a1'), status: 'approved', studentId: 's2' }, classId: 'cB' }); await p.rest();
  assert.deepEqual(calls[0], { action: 'approvalSubmit', entry: act('a1') });
  assert.deepEqual([p.sent[0].type, p.sent[0].requestId, p.sent[0].id, p.sent[0].ok], ['sols-approval-result', 'r1', 'a1', true]);
  assert.equal(p.sent[1].type, 'sols-approval-state');
  p.b.refresh(); await p.rest(); assert.equal(p.sent.length, 2, 'nothing new, nothing sent');
  status = 'approved'; p.b.refresh(); await p.rest(); assert.equal(p.sent[2].entries[0].status, 'approved');
  p.sent.length = 0; for (let i = 0; i < 7; i++) p.say({ type: 'sols-approval-submit', requestId: 'q' + i, entry: act('b' + i) }); await p.rest();
  assert.equal(p.sent.filter(m => m.error && m.error.code === 'busy').length, 2);
  p.sent.length = 0; p.say({ type: 'sols-approval-submit', entry: { id: 'a', date: {}, text: 'x' } }); p.say({ type: 'sols-approval-submit' }); await p.rest(); assert.equal(p.sent[0].error.code, 'bad_entry');
  p.b.detach(); assert.equal(p.heard.message, undefined);
  const t = page(async () => assert.fail('a preview never asks the server'), true);
  t.say({ type: 'sols-approval-ready' }); t.say({ type: 'sols-approval-submit', requestId: 'r', entry: act('a1') }); await t.rest();
  assert.equal(t.sent[0].mode, 'preview'); assert.equal(t.sent[1].error.code, 'preview');
});

test('the pages and the two server copies', () => {
  for (const f of ['class-activities-approval.cjs', 'class-activities-core.cjs']) assert.equal(read('backend/functions/' + f), read('backend/functions-staging/' + f), f);
  for (const d of ['functions', 'functions-staging']) assert.match(read(`backend/${d}/class-activities.js`), /reason:error\.reason/);
  for (const f of ['approvals.html', 'approvals.js', 'approval.js']) assert.doesNotMatch(read('class-activities/' + f), /innerHTML|document\.write/);
  assert.match(read('class-activities/view.html'), /ClassActivitiesApproval\.attach\(\{ frame: frame, win: window, preview: !!teacherClass/);
  assert.match(read('class-activities/teacher.html'), /href="approvals\.html"/);
  assert.match(read('class-activities/approvals.js'), /This list could not be loaded/);
});

test('the bridge, the mivtza only: totals are passed on, also when only they changed; Undo sends one id and says what happened', async () => {
  const calls = []; let mivtza = { mine: 0, classTotal: 3, elsewhere: [], now: 1 }, fail = null;
  const p = page(async b => { calls.push(b); if (fail) throw fail; return b.action === 'approvalState' ? { entries: [E], counts: COUNTS, mivtza } : { withdrawn: true }; }), again = async () => { p.sent.length = 0; p.b.refresh(); await p.rest(); return p.sent.filter(m => m.type === 'sols-approval-state'); };
  p.say({ type: 'sols-approval-ready' }); await p.rest(); assert.deepEqual(p.sent[0].mivtza, mivtza);
  mivtza = { ...mivtza, now: 2 }; assert.equal((await again()).length, 0, 'only the clock moved'); mivtza = { ...mivtza, classTotal: 4 }; assert.equal((await again())[0].mivtza.classTotal, 4);
  p.sent.length = 0; calls.length = 0; p.say({ type: 'sols-approval-undo', requestId: 'u1', id: 'a1', classId: 'cB', studentId: 's2' }); await p.rest(); assert.deepEqual(calls[0], { action: 'approvalUndo', entryId: 'a1' }); const r = p.sent.find(m => m.requestId === 'u1'); assert.deepEqual([r.ok, r.undone, r.id], [true, true, 'a1']);
  fail = Object.assign(new Error('Your teacher already answered this one.'), { status: 409, reason: 'answered' }); p.sent.length = 0; p.say({ type: 'sols-approval-undo', requestId: 'u2', id: 'a1' }); await p.rest(); const no = p.sent.find(m => m.requestId === 'u2'); assert.deepEqual([no.ok, no.error.code, no.error.retry], [false, 'answered', false]);
  const t = page(async () => { throw new Error('never asked'); }, true); t.say({ type: 'sols-approval-undo', requestId: 'u3', id: 'a1' }); await t.rest(); assert.equal(t.sent[0].error.code, 'preview');
  const plain = page(async () => ({ entries: [E], counts: COUNTS })); plain.say({ type: 'sols-approval-ready' }); await plain.rest(); assert.equal('mivtza' in plain.sent[0], false);
});
