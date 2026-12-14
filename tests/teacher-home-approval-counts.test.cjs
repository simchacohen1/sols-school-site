// Regression: Teacher Home's Approvals pop-up lists Rashi recordings (opening the Rashi Letters recordings tab),
// shows how many items wait next to each queue ("Posuk recordings · 3") and greys out queues with nothing waiting.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
require(path.join(root, 'shared/home-tool-registry.js'));
const R = globalThis.B3HomeToolRegistry;
const C = require(path.join(root, 'shared/approval-counts.js'));
const html = fs.readFileSync(path.join(root, 'teacher-home.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'teacher-home.css'), 'utf8');

test('Approvals lists Rashi recordings for classes with Rashi Letters, next to Posuk recordings', () => {
  const rashi = R.approvalLinks.find(l => l.grant === 'rashi-letters');
  assert.ok(rashi, 'Rashi recordings is in the Approvals list');
  assert.strictEqual(rashi.title, 'Rashi recordings');
  assert.match(rashi.href, /^rashi-letters\/teacher\.html\?tab=recordings$/);
  assert.ok(fs.existsSync(path.join(root, 'rashi-letters/teacher.html')));
  assert.strictEqual(R.withClass(rashi.href, 'wt'), 'rashi-letters/teacher.html?tab=recordings&class=wt');
  const titles = R.approvalLinks.map(l => l.title);
  assert.strictEqual(titles.indexOf('Rashi recordings'), titles.indexOf('Posuk recordings') + 1);
  for (const want of ['Chazara recordings', 'Shorashim recordings', 'Posuk recordings']) assert.ok(titles.includes(want), want + ' is still listed');
});

test('counts come from the same lists the teacher pages use', () => {
  assert.strictEqual(C.rashiCount({ requests: [{}, {}, {}] }), 3);
  assert.strictEqual(C.rashiCount({ error: 'x' }), null);
  assert.deepStrictEqual(C.chazaraSplit({ requests: [
    { source: 'chazara', status: 'pending' }, { source: 'chazara-recording' },
    { source: 'shorashim-recording', status: 'pending' }, { source: 'reading100', status: 'pending' },
    { source: 'chazara', status: 'approved' }
  ] }), { chazara: 2, shorashim: 1 });
  assert.deepStrictEqual(C.chazaraSplit(null), { chazara: null, shorashim: null });
  assert.strictEqual(C.homeworkCount({ assignments: [{ counts: { submitted: 2 } }, { counts: { submitted: 0 } }, {}] }), 2);
  assert.strictEqual(C.homeworkCount({}), null);
  // Newer servers send counts.waiting (also photos/recordings sent on simple assignments): that is the number used.
  assert.strictEqual(C.homeworkCount({ assignments: [{ counts: { submitted: 0, waiting: 3 } }, { counts: { submitted: 1, waiting: 1 } }] }), 4);
  assert.strictEqual(C.prizeCount({ count: 4 }), 4);
  assert.strictEqual(C.prizeCount({}), null);
  assert.strictEqual(C.rewardsCount(1, true, { chazara: 2, shorashim: 1 }), 4);
  assert.strictEqual(C.rewardsCount(1, false, null), 1);
  assert.strictEqual(C.rewardsCount(1, true, null), null, 'unknown point requests: no number, never a false 0');
});

test('label: "Title · n", "· …" while loading, title alone when unknown', () => {
  assert.strictEqual(C.label('Posuk recordings', 3, false), 'Posuk recordings · 3');
  assert.strictEqual(C.label('Rashi recordings', 0, false), 'Rashi recordings · 0');
  assert.strictEqual(C.label('Rashi recordings', null, true), 'Rashi recordings · …');
  assert.strictEqual(C.label('Rashi recordings', null, false), 'Rashi recordings');
});

test('load asks only the queues the class has, on this page\'s own Firebase project', async () => {
  const calls = [];
  global.fetch = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ requests: [{}, {}] }) }; };
  try {
    const out = C.load({ grants: { 'rashi-letters': true }, classId: 'wt', projectId: 'fun-torah-tools-staging', getToken: () => 't' });
    assert.deepStrictEqual(Object.keys(out), ['rashi-letters']);
    assert.strictEqual(await out['rashi-letters'], 2);
    assert.strictEqual(calls[0].url, 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/studentRewardsAutoAward');
    assert.deepStrictEqual(calls[0].body, { action: 'rashi-list-pending', classId: 'wt' });
    global.fetch = async () => ({ ok: false, status: 403, json: async () => ({ error: 'no' }) });
    assert.strictEqual(await C.load({ grants: { 'rashi-letters': true }, classId: 'wt', projectId: 'p', getToken: () => 't' })['rashi-letters'], null);
  } finally { delete global.fetch; }
});

test('Teacher Home loads the counter and greys out empty queues', () => {
  for (const src of ['approval-queue.js', 'record_pesukim/grading-queue.js', 'shared/approval-counts.js']) assert.ok(html.includes('src="' + src), src + ' is loaded');
  assert.match(html, /classList\.toggle\('is-empty',empty\)/);
  assert.match(html, /const empty=n===0;/, 'only a known zero is greyed out');
  assert.match(css, /\.approvals-card a\.is-empty\{/);
});

test('the red prize badge stays off the Approvals list (it has its own count)', () => {
  const pa = fs.readFileSync(path.join(root, 'prize-alerts.js'), 'utf8');
  assert.match(pa, /a\.closest\('#approvalsModal'\)/);
});
