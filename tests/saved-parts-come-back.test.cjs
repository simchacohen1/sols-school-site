'use strict';
// 24 Dec 2026: a boy's page loaded again in the middle of "Smaller parts". His parts were saved, but he tapped the button before they
// were looked up, got an empty list and recorded everything again. Browser proof: e2e-staging/saved-parts-come-back.spec.ts.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const page = fs.readFileSync(path.join(__dirname, '../record_pesukim/student.html'), 'utf8').replace(/\r\n/g, '\n');
const share = fs.readFileSync(path.join(__dirname, '../class-pointer-prototype/activity-share.js'), 'utf8');
const cut = (from, to) => { const i = page.indexOf(from), j = page.indexOf(to, i); assert.ok(i >= 0 && j > i, from); return page.slice(i, j); };

function boy(tries, start = {}) {
  const writes = [], state = { splitOn: false, splitLevel: '', splitKey: null, splitTexts: [], splitRecs: [], splitDraft: null, splitDraftPromise: null, splitRecIdx: -1, ...start };
  const ref = p => ({ once: async () => ({ val: () => tries }), child: c => ref(p + '/' + c), set: async v => { writes.push(['set', p, v]); }, update: async v => { writes.push(['update', p, v]); } });
  const el = { textContent: '' };
  const env = { state, db: { ref }, storage: { ref: p => ({ getDownloadURL: async () => { if (/gone/.test(p)) throw new Error('missing'); return 'url:' + p; } }) }, el,
    ensure: async () => state.splitDraft || (state.splitDraft = { key: 'K', id: 'new', ref: ref('new') }) };
  const names = Object.keys(state);
  const code = 'with(state){' + cut('async function restoreSplitDraft(', 'async function submitSplitParts(').replace('async function restoreSplitDraft', 'restoreSplitDraft = async function') + '; return restoreSplitDraft("K", {}, 1); }';
  const args = { state: Object.assign(state, { restoreSplitDraft: null }), teacherPreview: false, studentId: 'boy', wholeRecordingExists: () => false, db: env.db, storage: env.storage, B3SmallerParts: { MAX_PARTS: 12 }, currentPosukText: 'a b c',
    splitRecordedCount: () => state.splitRecs.filter(Boolean).length, combinedLoadToken: 1, currentPosukKey: 'K', combinedLocked: false, renderSplitRows() {}, applySplitUi() {}, drawAllSplitRows() {}, refreshSplitSend() {},
    combinedEl: () => el, combinedDate: () => 'today', mimeTypeToExtension: () => 'webm', ensureSplitDraft: env.ensure, console: { warn() {} } };
  void names;
  return new Function(...Object.keys(args), code)(...Object.values(args)).then(() => ({ state, writes, el }));
}
const draft = (timestamp, parts, more = {}) => ({ timestamp, splitLevel: 'small', partsCount: 3, partTexts: ['a', 'b', 'c'], combinedSubmitted: false, partAudio: Object.fromEntries(parts.map(n => [n, { path: 'p' + timestamp + '_' + n }])), ...more });
const paths = s => s.splitRecs.map(r => (r ? r.path || 'here' : null));

test('saved parts open by themselves', async () => {
  const { state, writes, el } = await boy({ one: draft(1, [1, 2]) });
  assert.equal(state.splitOn, true); assert.deepEqual(paths(state), ['p1_1', 'p1_2', null]); assert.match(el.textContent, /are back/); assert.deepEqual(writes, []);
});
test('he tapped Smaller parts first: the empty list is filled in', async () => {
  const { state } = await boy({ one: draft(1, [1, 2]) }, { splitOn: true, splitLevel: 'small', splitKey: 'K', splitTexts: ['a', 'b', 'c'], splitRecs: [null, null, null] });
  assert.deepEqual(paths(state), ['p1_1', 'p1_2', null]); assert.equal(state.splitDraft.id, 'one');
});
test('he already recorded part 1 again: that one stays, the rest comes back into the same draft', async () => {
  const { state, writes } = await boy({ one: draft(1, [1, 2]) }, { splitOn: true, splitLevel: 'small', splitKey: 'K', splitTexts: ['a', 'b', 'c'], splitRecs: [{ blob: {}, path: '' }, null, null] });
  assert.deepEqual(paths(state), ['here', 'p1_2', null]);
  assert.deepEqual(writes[0], ['set', 'new/partAudio/2', { path: 'p1_2' }]);
  assert.equal(writes[1][2].joinedInto, 'new');
});
test('parts from two visits are joined; the newer recording of a part wins', async () => {
  const { state, writes } = await boy({ old: draft(1, [1, 2, 3]), later: draft(2, [1]) });
  assert.deepEqual(paths(state), ['p2_1', 'p1_2', 'p1_3']); assert.equal(state.splitDraft.id, 'later');
  assert.deepEqual(writes.filter(w => w[0] === 'set').map(w => w[2].path), ['p1_2', 'p1_3']);
});
test('sent, thrown away, other-text drafts stay out; a missing file never retires the older draft', async () => {
  assert.equal((await boy({ a: draft(1, [1], { combinedSubmitted: true }), b: draft(2, [1], { combinedDiscarded: true }), c: draft(3, [1], { partTexts: ['x', 'y'] }) })).state.splitOn, false);
  const old = draft(1, [2]); old.partAudio[3] = { path: 'gone' };
  assert.equal((await boy({ old, later: draft(2, [1]) })).writes.some(w => w[0] === 'update'), false);
});
test('while his saved recordings are looked up he cannot start over, and never for longer than 8 seconds', () => {
  assert.match(page, /const free = !combinedLocked && !savedCheckOn/);
  assert.match(page, /disabled = combinedLocked \|\| savedCheckOn/);
  assert.match(page, /savedCheck\(false\); \}, 8000\)/);
  assert.match(page, /finally\{ if\(token === combinedLoadToken\) savedCheck\(false\); \}/);
});
test('after a reload the same posuk opens again, only for the same boy and only after a reload', () => {
  assert.match(page, /nav\.type === 'reload' && was && was\.studentId === studentId/);
  assert.match(page, /const was = posukBeforeReload\(\);/);
});
test('a lesson he closed stays closed after a reload, until something new or Show large to everyone', () => {
  const code = share.slice(share.indexOf('    function savedView()'), share.indexOf('    function wantedView()'));
  const store = {};
  const at = (activityPage, room = 'r') => new Function('sessionStorage', 'VIEW_KEY', 'presentationView', 'activityPage', 'presenceTarget', code + ';return {saveView,closedBefore};')({ getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } }, 'k', false, activityPage, room);
  at(false).saveView({ closed: 'L1' });
  assert.equal(at(false).closedBefore('L1'), true);
  assert.equal(at(false).closedBefore('L2'), false, 'a new share opens');
  assert.equal(at(false, 'other').closedBefore('L1'), false);
  assert.equal(at(true).closedBefore('L1'), false, 'games keep their own small column');
  assert.match(share, /saveView\(\{view:'big',closed:'',large:/);
  assert.match(share, /userClosed=closedBefore\(message\.id\)/);
});

test('a part recorded while the saved list was still coming does not stop the earlier parts from coming back', () => {   // found by e2e-staging/holds-and-two-visits
  const page = fs.readFileSync(path.join(__dirname, '..', 'record_pesukim/student.html'), 'utf8');
  assert.match(page, /if\(state\.kind === 'open' && !wholeRecordingExists\(\)\) await restoreSplitDraft\(key, subs, token\);/);
  assert.doesNotMatch(page, /!hasCombinedRecording\(\)\) await restoreSplitDraft/);
});
