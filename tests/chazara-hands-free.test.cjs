'use strict';
// New Chazara, Hands-free reading (owner, 28 Dec 2026): a boy reads aloud from his own Chumash without touching the screen.
// The timer and mic run by themselves; at the end he MAY tap where he finished. Only that confirmed tap moves his place,
// it is saved as his own (self-reported) finish, and it is never counted as pesukim moved through. Skip changes nothing.
// These tests keep those promises, and keep the Next mode, points and the live mic status exactly as they were.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const CC = require('../chazara-cycle/cycle-core.js');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const k = (p, v) => CC.keyOf('Bereishis', p, v);
function cycleOf(n, next) {
  let c = CC.normalize(null);
  for (let v = 1; v <= n; v++) c = CC.add(c, k(1, v), v);
  if (next) { c.next = next; c.started = true; }
  return c;
}
const APP = read('chazara-cycle/app.js');
const fnBody = name => { const i = APP.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists'); const j = APP.indexOf('\n  }\n', i); return APP.slice(i, j); };

test('finishing at a pasuk moves his place to the one after it, and counts nothing', () => {
  const c = cycleOf(6, k(1, 2));
  const r = CC.finishAt(c, k(1, 2), k(1, 4), 1000);
  assert.equal(r.saved, true);
  assert.equal(r.next, k(1, 5));
  assert.equal(r.cycle.next, k(1, 5));
  assert.deepEqual(r.range, [k(1, 2), k(1, 3), k(1, 4)]);
  assert.equal(r.newRound, false);
  // His own report is not a review: no counts, no week tally, no "moved through".
  assert.equal(r.cycle.log.total, 0);
  assert.deepEqual(r.cycle.log.counts, {});
  assert.equal(CC.reviewTotals(r.cycle, 1000).week, 0);
});

test('finishing on the last pasuk, or wrapping past it, starts a new round once', () => {
  const c = cycleOf(5, k(1, 3));
  const last = CC.finishAt(c, k(1, 3), k(1, 5), 1);
  assert.equal(last.next, k(1, 1)); assert.equal(last.newRound, true); assert.equal(last.cycle.round, 2);
  const wrap = CC.finishAt(c, k(1, 4), k(1, 2), 1);
  assert.equal(wrap.next, k(1, 3)); assert.equal(wrap.newRound, true);
  assert.deepEqual(wrap.range, [k(1, 4), k(1, 5), k(1, 1), k(1, 2)]);
  // Changing his answer starts from the round he had before the first answer: never a second new round.
  const again = CC.finishAt(last.cycle, k(1, 3), k(1, 5), 2, 1);
  assert.equal(again.cycle.round, 2);
  const changed = CC.finishAt(last.cycle, k(1, 3), k(1, 4), 2, 1);
  assert.equal(changed.cycle.round, 1); assert.equal(changed.next, k(1, 5));
});

test('a pasuk not in his list saves nothing; a start no longer in his list reports just the one pasuk', () => {
  const c = cycleOf(4, k(1, 2));
  const none = CC.finishAt(c, k(1, 2), k(3, 1), 1);
  assert.equal(none.saved, false); assert.equal(none.cycle.next, k(1, 2));
  const gone = CC.finishAt(c, k(9, 9), k(1, 3), 1);
  assert.equal(gone.saved, true); assert.deepEqual(gone.range, [k(1, 3)]); assert.equal(gone.next, k(1, 4));
});

test('the session row keeps hands-free and his self-reported finish apart from the pesukim moved through', () => {
  let c = cycleOf(5, k(1, 1));
  c = CC.recordSession(c, 'sabcdefgh', { at: 5, secs: 120, heard: 110, keys: [], hf: true });
  assert.deepEqual(CC.noteSelfFinish(c, 'snosuchrow', { to: k(1, 3), n: 3 }).sessions, CC.normalize(c).sessions, 'no row, no change');
  c = CC.noteSelfFinish(c, 'sabcdefgh', { from: k(1, 1), to: k(1, 3), n: 3 });
  const row = CC.normalize(c).sessions.sabcdefgh;
  assert.equal(row.hf, true);
  assert.deepEqual(row.self, { to: k(1, 3), n: 3, from: k(1, 1) });
  assert.deepEqual(row.keys, [], 'the self-reported pesukim are not pesukim moved through');
  // Bad data is dropped: no "to", or a made-up pasuk.
  const bad = CC.normalizeSessions({ sabcdefgh: { at: 5, secs: 1, heard: 1, keys: [], self: { to: 'Nowhere_1_1', n: 999 } } });
  assert.equal(bad.sabcdefgh.self, undefined);
  const capped = CC.normalizeSessions({ sabcdefgh: { at: 5, secs: 1, heard: 1, keys: [], self: { to: k(1, 1), n: 99999 } } });
  assert.equal(capped.sabcdefgh.self.n, CC.MAX_ITEMS);
});

test('the Hands-free view only shows text: it never counts a pasuk or moves his place', () => {
  for (const name of ['fillReadText', 'setView']) {
    const body = fnBody(name);
    assert.doesNotMatch(body, /creditPasuk|CC\.advance|CC\.setPlace|CC\.finishAt|changeCycle/, name + ' must not save progress');
  }
  assert.match(APP, /\$\('viewRead'\)\.onclick = \(\) => setView\('read'\)/);
  assert.match(read('chazara-cycle/index.html'), /id="viewRead"[^>]*>Hands-free</);
  assert.match(read('chazara-cycle/index.html'), /id="liveRead"/);
});

test('his place moves only from his own confirmed tap; Skip and Done save nothing', () => {
  const pick = fnBody('pickFinish');
  const confirmAt = pick.indexOf('confirmBox('), saveAt = pick.indexOf('changeCycle(');
  assert.ok(confirmAt > 0 && saveAt > confirmAt, 'the save comes after his Yes');
  assert.match(pick, /if \(!\(await confirmBox\(/, 'No means nothing is saved');
  assert.match(pick, /CC\.noteSelfFinish\(/);
  // finishAt is used only for the preview and inside that one save.
  assert.equal((APP.match(/CC\.finishAt\(/g) || []).length, 2);
  const skip = /\$\('finishSkip'\)\.onclick = ([^\n]+)/.exec(APP)[1];
  assert.doesNotMatch(skip, /changeCycle|server\(|report\(/);
  const done = /\$\('afterDone'\)\.onclick = ([^\n]+)/.exec(APP)[1];
  assert.doesNotMatch(done, /changeCycle|server\(|report\(/);
  // A Done is always on the screen (staging run 52417705910: with the Next card hidden there was none), and it saves nothing.
  assert.match(fnBody('paintFinish'), /\$\('finishDoneRow'\)\.hidden = !\$\('reviewedCard'\)\.hidden;/);
  assert.match(APP, /\$\('finishDone'\)\.onclick = \(\) => \$\('afterDone'\)\.onclick\(\);/);
  assert.match(read('chazara-cycle/index.html'), /id="finishDone" class="btn primary">Done/);
  // The question is asked only after a hands-free session.
  assert.match(fnBody('paintFinish'), /s\.usedRead && keys\.length/);
});

test('time and points are saved when the session ends, before the question, and the points rules are unchanged', () => {
  const fin = fnBody('finishLive');
  assert.ok(fin.indexOf('report()') < fin.indexOf('openAfter()'), 'the final report goes before the summary');
  assert.ok(fin.indexOf('saveSessionLog()') < fin.indexOf('openAfter()'), 'the session row is saved before the summary');
  assert.match(APP, /const POINTS_PER_MINUTE = 3;/);
  assert.match(APP, /action: 'chazara-live-start'/);
  assert.match(APP, /action: 'chazara-live-report', sessionId: live\.sessionId, countedSeconds:/);
  // Points come only from mic-heard time: nothing in the hands-free code talks to the server.
  for (const name of ['setView', 'fillReadText', 'paintFinish', 'pickFinish', 'keepAwake']) assert.doesNotMatch(fnBody(name), /server\(|report\(/, name);
});

test('the Next mode, the live mic status and the lock are kept as they were', () => {
  assert.match(fnBody('nextPasuk'), /creditPasuk\(live\.keys\[live\.index\]\)/);
  assert.match(fnBody('creditPasuk'), /CC\.advance\(cur, key, Date\.now\(\), \{ count \}\)/);
  assert.match(APP, /liveStatus\('start'\)/);
  assert.match(APP, /liveStatus\('stop'\)/);
  const html = read('chazara-cycle/index.html');
  assert.match(html, /student-lock\.js[^"]*" data-feature="chazara"/);
  assert.match(html, /game-gate\.js[^"]*" data-game-id="chazara"/);
  assert.match(html, /live-status\.js\?v=/);
  // No new sound path: the only microphone use is the existing local sound detection.
  assert.equal((APP.match(/getUserMedia\(/g) || []).length, 1);
  assert.doesNotMatch(APP, /MediaRecorder|captureStream/);
});

test('the teacher report labels the self-reported finish as his own report, apart from mic minutes', () => {
  const t = read('chazara-cycle/teacher.html');
  // Each Hebrew reference is isolated (bdi), so the brackets around "(3 pesukim from ...)" stay on the right side (run 52419318415).
  assert.match(t, /Self-reported finish: <bdi class="r">/);
  assert.match(t, /pesukim from <bdi class="r">/);
  assert.match(t, /his own report, not checked, and not counted as pesukim moved through/);
  assert.match(t, /min heard<\/span>/, 'mic minutes stay on their own');
  assert.match(t, /cycle-core\.js\?v=20261228-handsfree1/);
});
