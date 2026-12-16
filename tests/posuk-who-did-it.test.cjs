const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const W = require('../record_pesukim/who-did-it.js');
const html = fs.readFileSync('record_pesukim/teacher.html', 'utf8').replace(/\r\n/g, '\n');
const js = fs.readFileSync('record_pesukim/who-did-it.js', 'utf8').replace(/\r\n/g, '\n');

// Owner's rule (2026-12-16): days never matter. A boy is missing a pasuk when MORE THAN HALF of the class recorded it and he did not.
const cols = [1, 2, 3, 4].map(n => ({ key: 'Mikeitz_41_' + n, slug: 'Mikeitz', perek: 41, posuk: n }));
const run = (names, did) => W.tally(names, cols, (sid, c) => (did[sid] || []).includes(c.posuk) ? { ok: true } : null);
const six = { a: 'Avi', b: 'Ben', c: 'Chaim', d: 'Dov', e: 'Eli', f: 'Fishel' };

test('missing = more than half recorded it and he did not; exactly half does not count', () => {
  // pasuk 1: 6 of 6. pasuk 2: 4 of 6 (most). pasuk 3: 3 of 6 (half, not most). pasuk 4: 1 of 6.
  const t = run(six, { a: [1, 2, 3, 4], b: [1, 2, 3], c: [1, 2, 3], d: [1, 2], e: [1], f: [1] });
  assert.deepEqual([...t.due], ['Mikeitz_41_1', 'Mikeitz_41_2']);
  const missing = Object.fromEntries(t.rows.map(r => [r.sid, r.missing.map(c => c.posuk)]));
  assert.deepEqual(missing, { a: [], b: [], c: [], d: [], e: [2], f: [2] });
  assert.equal(W.isReached(3, 6), false); assert.equal(W.isReached(4, 6), true);
  assert.equal(W.isReached(3, 5), true); assert.equal(W.isReached(1, 2), false); assert.equal(W.isReached(0, 0), false);
});

test('most missing on top, then A to Z; a boy who never recorded is only missing what most of the class did', () => {
  const t = run(six, { a: [1, 2], b: [1, 2], c: [1, 2], d: [1, 2], e: [1] });
  assert.deepEqual(t.rows.map(r => r.name + ' ' + r.missing.length), ['Fishel 2', 'Eli 1', 'Avi 0', 'Ben 0', 'Chaim 0', 'Dov 0']);
  const nobody = run(six, { a: [1] });
  assert.ok(nobody.rows.every(r => r.missing.length === 0), 'the class has not reached anything: nobody is behind');
});

test('the newest recording of a pasuk decides its square; deleted ones do not count; one recording covers several pesukim', () => {
  const keysOf = s => s.posukKeys;
  const m = W.newestByPosuk({
    r1: { id: 'r1', status: 'scored', submittedAt: 10, posukKeys: ['x_1_1', 'x_1_2'] },
    r2: { id: 'r2', status: 'pending', submittedAt: 20, posukKeys: ['x_1_1'] },
    r3: { id: 'r3', status: 'deleted', submittedAt: 30, posukKeys: ['x_1_1', 'x_1_3'] },
  }, keysOf);
  assert.equal(m.x_1_1.id, 'r2'); assert.equal(m.x_1_2.id, 'r1'); assert.equal(m.x_1_3, undefined);
});

test('a whole perek fits across a 1366 screen (also the longest one, 67 pesukim); longer ranges scroll sideways instead', () => {
  const inner = 1366 - 32 - 24 - 4;
  for (const n of [18, 38, 57, 67]) assert.ok(W.sizes(inner, 480, 20, n, true, 24).width <= inner, n + ' pesukim fit');
  assert.ok(W.sizes(inner, 453, 22, 38, true, 24).row * 22 + 24 <= 453, '22 boys fit without scrolling down');
  assert.equal(W.sizes(inner, 440, 20, 38, true, 24, 180).name, 180, 'a long name is shown in full');
  const parsha = W.sizes(inner, 480, 20, 146, false, 44);
  assert.equal(parsha.col, 30); assert.ok(parsha.width > inner);
});

test('this week’s parsha names, double parshiyos too', () => {
  assert.deepEqual(W.parshaNames('פרשת מקץ'), ['Mikeitz']);
  assert.deepEqual(W.parshaNames('פרשת ויקהל־פקודי'), ['Vayakhel', 'Pekudei']);
  assert.deepEqual(W.parshaNames('פרשת אחרי מות-קדשים'), ['Acharei Mos', 'Kedoshim']);
  assert.deepEqual(W.parshaNames('something else'), []);
  // every parsha of the page (but the last, which is never a Shabbos) can be found from the calendar
  const block = html.slice(html.indexOf('const SEFORIM = {'), html.indexOf('const SEFER_ORDER'));
  const names = [...block.matchAll(/^\s+"([^"]+)": \[/gm)].map(m => m[1]).filter(n => n !== 'Vezos Habracha');
  assert.equal(names.length, 53);
  for (const n of names) assert.ok(js.includes("'" + n + "'"), n);
});

test('page: it is the first tab, and the other tabs use the same rule, never days', () => {
  assert.ok(html.indexOf('id="whoTabBtn"') > 0 && html.indexOf('id="whoTabBtn"') < html.indexOf('id="overviewTabBtn"'));
  assert.match(html, /function crStatusOf\(missing\)\{ return missing > 0/);
  assert.match(html, /crState\.missing = Object\.fromEntries\(ids\.map\(sid => \[sid, whoDidIt\.missingOf\(sid\)\]\)\)/);
  const report = html.slice(html.indexOf('/* ---------- Class Report'), html.indexOf('let studentSearchQuery'));
  assert.doesNotMatch(report, /Overdue|OVERDUE_DAYS|STALE_DAYS|no recording for|Inactive/);
  const roster = html.slice(html.indexOf('async function loadRoster'), html.indexOf('/* ---------- Reports tab'));
  assert.match(roster, /whoDidIt\.missingOf\(r\.id\)/); assert.doesNotMatch(roster, /STALE_DAYS/);
});

test('it plays only a tapped square: nothing starts after the tab is left or when it loaded late', () => {
  assert.match(html, /if\(tab !== 'who' && whoDidIt\) whoDidIt\.stop\(\)/);
  assert.equal(js.match(/\.play\(\)/g).length, 1);
  assert.match(js, /if\(!mine\(\)\) return;\n\s+if\(i === 0 && Date\.now\(\) - asked > PLAY_WAIT_MS\)/);
});
