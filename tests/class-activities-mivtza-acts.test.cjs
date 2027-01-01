'use strict';
// The mivtza's own rules for the boys (issue #1683, docs/class-activities-campaign.md): its list of acts, each once a day, two approved totals, Undo.
// The real server code on a pretend school. Fictional boys only. MIVTZA_FILE=<path> also checks a private file (never kept in this repository).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { school, FILE, ACTS, ACTS_FILE, WS, me, teacher, boy, core } = require('./helpers/class-activities-campaign-world.cjs'), C = require('../backend/functions/class-activities-campaign.cjs');
const code = (p, c, reason) => assert.rejects(p, e => { assert.equal(e.code, c, e.message); if (reason) assert.equal(e.reason, reason); return true; });
const DAY = 86400000, HOUR = 3600000, iso = ms => new Date(ms).toISOString().slice(0, 10), flat = d => d.replace(/-/g, '');
const today = iso(Date.now()), back = n => iso(Date.now() - n * DAY);
async function start(file = ACTS_FILE) {
  const s = await school({ file }), id = await s.give(), run = (b, c, body) => s.w.run(boy(b, c), { id, ...body });
  const mark = (b, c, n, date = today, text = ACTS[n - 1]) => run(b, c, { action: 'approvalSubmit', entry: { id: flat(date) + '-' + String(n).padStart(2, '0'), date, category: '10+ minutes', text } });
  const other = (b, c, text, date = today) => run(b, c, { action: 'approvalSubmit', entry: { id: flat(date) + '-other', date, category: 'Other', text } });
  const see = async (b, c) => { const r = await run(b, c, { action: 'approvalState' }); return { ...r.mivtza, entries: r.entries }; };
  const answer = (c, b, eid, decision = 'approve', rev = 1) => s.decide(id, c, b, eid, decision, undefined, rev);
  return { ...s, id, run, mark, other, see, answer, key: (n, d = today) => flat(d) + '-' + String(n).padStart(2, '0') };
}
const totals = s => [s.mine, s.classTotal];

test('the list comes from the approved file; a broken list is refused, and a file without one works as before', async () => {
  assert.deepEqual(C.actsIn(ACTS_FILE), ACTS); assert.equal(C.actsIn(FILE), null);
  for (const bad of ['[]', '{}', 'x', '["a","a"]', '[1]', '[" a"]', '["a<b"]', JSON.stringify(Array(41).fill(0).map((_, i) => 'a' + i)), JSON.stringify(['x'.repeat(61)])]) {
    const html = ACTS_FILE.replace(JSON.stringify(ACTS), bad), s = await school({ file: html }); await code(s.give(), 400); assert.equal(s.w.data.teacherAddons.profile, undefined, bad); assert.equal(s.w.data.teacherAddons.campaignActivity, undefined);
  }
  const t = await school(), id = await t.give(), r = await t.w.run(boy('a0', 'sec01'), { action: 'approvalState', id }); assert.equal(r.mivtza, undefined);
  await t.send(id, 'a0', 'sec01', 'free-id', 'Anything'); await code(t.w.run(boy('a0', 'sec01'), { action: 'approvalUndo', id, entryId: 'free-id' }), 400, 'not_enabled');
});

test('the same act once a day: again, from a second device, at the same moment; the next day it counts again', async () => {
  const s = await start(); await Promise.all([s.mark('a0', 'sec01', 1), s.mark('a0', 'sec01', 1), s.mark('a0', 'sec01', 1)]); await s.mark('a0', 'sec01', 2); await s.mark('a0', 'sec01', 1, back(1));
  assert.deepEqual((await s.see('a0', 'sec01')).entries.map(e => e.id).sort(), [s.key(1, back(1)), s.key(1), s.key(2)].sort());
  for (const e of [{ id: 'x1' }, { id: s.key(1) + 'b' }, { id: s.key(4) }, { id: s.key(0) }, { id: s.key(1, back(1)) }, { id: s.key(3), text: ACTS[0] }, { id: s.key(3), text: ACTS[2] + 'x' }])
    await code(s.run('a0', 'sec01', { action: 'approvalSubmit', entry: { date: today, category: '', text: ACTS[0], ...e } }), 400);
  assert.equal((await s.see('a0', 'sec01')).entries.length, 3);
});

test('nothing counts before the rebbi approves; then his own total and his class\'s go up, and go down when it is taken back', async () => {
  const s = await start(); await s.mark('a0', 'sec01', 1); await s.mark('a0', 'sec01', 2); await s.mark('b0', 'sec01', 1); await s.mark('a1', 'sec02', 1);
  assert.deepEqual(totals(await s.see('a0', 'sec01')), [0, 0]);
  await s.answer('sec01', 'a0', s.key(1)); await s.answer('sec01', 'b0', s.key(1)); await s.answer('sec02', 'a1', s.key(1));
  assert.deepEqual(totals(await s.see('a0', 'sec01')), [1, 2]); assert.deepEqual(totals(await s.see('b0', 'sec01')), [1, 2]); assert.deepEqual(totals(await s.see('a1', 'sec02')), [1, 1]);
  await s.mark('a0', 'sec01', 1); assert.equal((await s.see('a0', 'sec01')).entries.find(e => e.id === s.key(1)).status, 'approved', 'marking it again changes nothing');
  await s.answer('sec01', 'a0', s.key(1), 'undo'); assert.deepEqual(totals(await s.see('a0', 'sec01')), [0, 1]);
  await s.answer('sec01', 'a0', s.key(2), 'sendBack'); assert.deepEqual(totals(await s.see('a0', 'sec01')), [0, 1]);
});

test('a boy learns only his own acts and one class number: no other boy, no other class', async () => {
  const s = await start(); await s.mark('b0', 'sec01', 3); await s.answer('sec01', 'b0', s.key(3)); await s.other('b0', 'sec01', 'A private thing'); await s.mark('a1', 'sec02', 2);
  const r = await s.run('a0', 'sec01', { action: 'approvalState', classId: 'sec02', studentId: 'b0' }), text = JSON.stringify(r);
  assert.deepEqual(r.entries, []); assert.deepEqual(Object.keys(r.mivtza).sort(), ['classTotal', 'elsewhere', 'mine', 'now']); assert.equal(r.mivtza.classTotal, 1); assert.deepEqual(r.mivtza.elsewhere, []);
  for (const no of ['b0', 'Ben', 'private', ACTS[2], 'sec02']) assert.ok(!text.includes(no), no);
});

test('a boy in two classes: an act is his once, whichever class he marked it in', async () => {
  const s = await start(); await s.mark('both', 'sec01', 1); await code(s.mark('both', 'sec02', 1), 409, 'already_marked'); await s.mark('both', 'sec02', 2);
  await s.answer('sec01', 'both', s.key(1)); await s.answer('sec02', 'both', s.key(2)); await code(s.mark('both', 'sec02', 1), 409, 'already_marked');
  const one = await s.see('both', 'sec01'), two = await s.see('both', 'sec02'); assert.deepEqual(totals(one), [2, 1]); assert.deepEqual(totals(two), [2, 1]); assert.deepEqual(two.elsewhere.map(e => [e.id, e.status]), [[s.key(1), 'approved']]);
  assert.equal((await s.report()).totals.approved, 2);
  // Sent back in one class: he may do it in the other. Taken off a class: what was approved there stays his.
  await s.mark('both', 'sec01', 3); await s.answer('sec01', 'both', s.key(3), 'sendBack'); await s.mark('both', 'sec02', 3);
  await s.w.run(me, { action: 'assign', id: s.id, remove: ['sec01'] }); assert.equal((await s.see('both', 'sec02')).mine, 2);
});

test('the days: his own today anywhere on earth, two days back, and no further', async () => {
  const s = await start(), now = Date.now(), rules = C.rulesFor({ campaign: true, acts: ACTS }), at = (t, h) => new Date(t + h * HOUR).toISOString().slice(0, 10);
  for (const t of [Date.parse('2027-01-04T00:30:00Z'), Date.parse('2027-01-04T12:00:00Z'), Date.parse('2027-01-04T23:30:00Z')]) for (const h of [-10, -5, 0, 2, 10, 13]) // Hawaii, New York, London, Israel, Australia, New Zealand
    for (const d of [0, 1, 2]) { const day = at(t - d * DAY, h); assert.ok(day <= rules.newest(t) && day >= rules.oldest(t), [new Date(t).toISOString(), h, d].join(' ')); }
  await s.mark('a0', 'sec01', 1, back(2)); await code(s.mark('a0', 'sec01', 1, iso(now - 4 * DAY)), 400); await code(s.mark('a0', 'sec01', 1, iso(now + 2 * DAY)), 400);
  // One that was sent back can be corrected later, also after those days.
  const old = iso(now - 9 * DAY), p = `classActivityApprovals/b3-2026/sec01/${s.id}/students/a0/${s.key(2, old)}`;
  await s.w.set(p, { date: old, category: '', text: ACTS[1], status: 'sent_back', note: 'Tell me more', rev: 1, submittedAt: now - 9 * DAY, updatedAt: 1, decidedAt: 1, history: [{ what: 'sendBack', at: 1 }] });
  const r = await s.mark('a0', 'sec01', 2, old, ACTS[1] + ': We set up the guest room'); assert.equal(r.entry.status, 'pending'); assert.equal(r.entry.rev, 2);
  await code(s.mark('a0', 'sec01', 2, old, ACTS[1] + ': ' + 'x'.repeat(201)), 400);
});

test('Other: 5 to 200 letters, once a day, and it waits for the rebbi like every act', async () => {
  const s = await start(); for (const t of ['', '    ', 'abcd', 'x'.repeat(201)]) await code(s.other('a0', 'sec01', t), 400);
  await s.other('a0', 'sec01', 'Fixed a toy'); assert.deepEqual(totals(await s.see('a0', 'sec01')), [0, 0]); await s.answer('sec01', 'a0', flat(today) + '-other'); assert.deepEqual(totals(await s.see('a0', 'sec01')), [1, 1]);
  await code(s.other('a0', 'sec01', 'Another thing'), 409, 'already_approved'); await s.other('a0', 'sec01', 'x'.repeat(200), back(1)); assert.equal((await s.see('a0', 'sec01')).entries.length, 2);
});

test('Undo: only his own act, only while it waits, and only within a day', async () => {
  const s = await start(), undo = (b, c, entryId) => s.run(b, c, { action: 'approvalUndo', entryId }); await s.mark('a0', 'sec01', 1); await s.mark('b0', 'sec01', 1);
  await undo('a0', 'sec01', s.key(1)); await undo('a0', 'sec01', s.key(1)); assert.deepEqual((await s.see('a0', 'sec01')).entries, []); assert.equal((await s.see('b0', 'sec01')).entries.length, 1, 'the other boy\'s act stays');
  await s.mark('a0', 'sec01', 1); await s.answer('sec01', 'a0', s.key(1)); await code(undo('a0', 'sec01', s.key(1)), 409, 'answered');
  await s.answer('sec01', 'a0', s.key(1), 'undo'); await code(undo('a0', 'sec01', s.key(1)), 409, 'answered'); // his rebbi already looked at it
  await s.mark('a0', 'sec01', 2); await s.w.set(`classActivityApprovals/b3-2026/sec01/${s.id}/students/a0/${s.key(2)}/submittedAt`, Date.now() - 25 * HOUR); await code(undo('a0', 'sec01', s.key(2)), 409, 'answered');
  for (const e of ['', null, '../x', 'a/b']) await code(undo('a0', 'sec01', e), 400);
  await code(s.w.run(teacher('r0'), { action: 'approvalUndo', id: s.id, classId: 'sec01', entryId: s.key(1) }), 403);
});

test('the class\'s normal lock: nothing is read, marked or taken back while it is closed', async () => {
  const s = await start(); await s.mark('a0', 'sec01', 1); await s.w.set(WS + 'classes/sec01/toolGrants', null); const before = JSON.stringify(s.w.data.classActivityApprovals);
  await code(s.see('a0', 'sec01'), 403, 'locked'); await code(s.mark('a0', 'sec01', 2), 403, 'locked'); await code(s.run('a0', 'sec01', { action: 'approvalUndo', entryId: s.key(1) }), 403, 'locked'); assert.equal(JSON.stringify(s.w.data.classActivityApprovals), before);
  await s.w.set(WS + 'classes/sec01/toolGrants', { 'class-activities': true }); assert.equal((await s.see('a0', 'sec01')).entries.length, 1);
});

test('kept numbers: the class is read once a minute, an approval shows at once here, and his own are always fresh', async () => {
  const s = await start(), cache = new Map(), run = (who, body) => core.handle({ body: { id: s.id, ...body }, identity: who, store: s.w.store, bucket: s.w.bucket, host: 'h', ownerEmail: '', stagingPassword: false, cache }), whole = `classActivityApprovals/b3-2026/sec01/${s.id}/students`;
  await s.mark('a0', 'sec01', 1); await s.mark('b0', 'sec01', 1); const see = async b => totals((await run(boy(b, 'sec01'), { action: 'approvalState' })).mivtza), reads = () => s.w.reads.filter(p => p === whole).length;
  await see('a0'); await see('b0'); await see('a0'); assert.equal(reads(), 1);
  await run(teacher('r0'), { action: 'approvalDecide', classId: 'sec01', studentId: 'a0', entryId: s.key(1), rev: 1, decision: 'approve' }); assert.deepEqual(await see('b0'), [0, 1]); assert.equal(reads(), 2);
  await s.answer('sec01', 'b0', s.key(1)); assert.deepEqual(await see('a0'), [1, 1], 'answered in another copy: up to a minute late'); assert.deepEqual(await see('b0'), [1, 2], 'never behind his own');
});

test('no points and no rewards: only the act\'s own record is written', async () => {
  const s = await start(), writes = []; for (const k of ['update', 'set', 'transaction']) { const real = s.w.store[k]; s.w.store[k] = (...a) => { writes.push(...(typeof a[0] === 'string' ? [a[0]] : Object.keys(a[0]))); return real(...a); }; }
  await s.mark('a0', 'sec01', 1); await s.answer('sec01', 'a0', s.key(1)); await s.see('a0', 'sec01'); await s.mark('a0', 'sec01', 2); await s.run('a0', 'sec01', { action: 'approvalUndo', entryId: s.key(2) });
  assert.ok(writes.length && writes.every(p => p.startsWith(`classActivityApprovals/b3-2026/sec01/${s.id}/`)), writes.join());
});

test('more than 200 acts fit: three weeks of every act', async () => {
  const s = await start(), rows = Object.fromEntries(Array.from({ length: 450 }, (_, i) => ['old-' + i, { date: today, category: '', text: 't', status: 'approved', rev: 1, submittedAt: 1 }]));
  await s.w.set(`classActivityApprovals/b3-2026/sec01/${s.id}/students/a0`, rows); await s.mark('a0', 'sec01', 1); assert.equal((await s.see('a0', 'sec01')).mine, 450);
});

test('the private file, when it is given: its list is usable and every act on it can be marked and approved', { skip: !process.env.MIVTZA_FILE }, async () => {
  const html = fs.readFileSync(process.env.MIVTZA_FILE, 'utf8'), acts = C.actsIn(html), s = await start(html); assert.equal(acts.length, 20);
  const ten = JSON.parse(/id="mivtza-ten-minutes">([\s\S]*?)<\/script>/.exec(html)[1]); assert.ok(ten.every(t => t === 'Other' || acts.includes(t)), 'only acts of the list, or Other, can ask about 10 minutes');
  for (const [i, text] of acts.entries()) { await s.mark('a0', 'sec01', i + 1, today, text); await s.answer('sec01', 'a0', s.key(i + 1)); } await s.other('a0', 'sec01', 'Something else'); await s.answer('sec01', 'a0', flat(today) + '-other');
  assert.deepEqual(totals(await s.see('a0', 'sec01')), [21, 21]);
});
