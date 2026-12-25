/* Owner 2026-12-23, from the class transcripts: boys kept too low by "Test my level again", "75 mastered" read as a level, slow matching. */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const D = path.join(__dirname, '..', 'shorashim', 'revamp'), read = f => fs.readFileSync(path.join(D, f), 'utf8').replace(/\r\n/g, '\n');
const E = require('../shorashim/revamp/engine.js'), L = require('../shorashim/revamp/lists.js');
const bank = L.activeFor({ settings: {}, vocabBank: JSON.parse(read('bank.json')), builtin: [], custom: null }).bank, app = read('app.js');
function run(from, knows, seed) { const rand = E.mulberry32(seed || 1); let s = E.placementStart(bank, from), n = 0; const levels = [];
  while (!s.done) { const q = E.placementNext(s, bank, rand, {}); assert.ok(q, 'a question while the test is running'); levels.push(q.level); s = E.placementAnswer(s, q, knows(q, rand)); assert.ok(++n <= 130); } return { s, levels: [...new Set(levels)] }; }

test('missing his own level does not end the test: he gets one level further on, and goes up from there', () => {
  const r = run(15, q => q.level !== 15 && q.level < 40);
  assert.equal(r.levels[0], 15); assert.equal(r.levels[1], 17); assert.equal(r.s.start, 40);
});
test('missing both ends the test where he is: never lower, and only two levels were asked', () => {
  for (const from of [1, 2, 15, 60, 135, 136]) { const r = run(from, () => false); assert.equal(r.s.start, from); assert.ok(r.levels.length <= 2); }
  assert.equal(run(137, () => false).s.start, 137);
});
test('the first test of all is unchanged: a boy who knows nothing answers one level and starts at 1', () => {
  let s = E.placementStart(bank), n = 0; while (!s.done) { const q = E.placementNext(s, bank, E.mulberry32(3)); s = E.placementAnswer(s, q, false); n++; }
  assert.equal(s.start, 1); assert.ok(n <= 8);
});
test('a boy who misses only the words he is still learning is hardly ever stuck', () => {
  let stay = 0; for (let i = 1; i <= 300; i++) { const r = run(15, (q, rand) => rand() < (q.level === 15 ? 0.4 : q.level < 45 ? 0.95 : 0.1), i); if (r.s.start === 15) stay++; }
  assert.ok(stay < 15, 'stayed ' + stay + ' of 300');
});
test('a kept test goes on exactly where it stopped (it is plain data)', () => {
  let a = E.placementStart(bank, 15); const rand = E.mulberry32(4);
  for (let i = 0; i < 9; i++) a = E.placementAnswer(a, E.placementNext(a, bank, rand, {}), true);
  const b = JSON.parse(JSON.stringify(a)); assert.deepEqual(b, a); const q = E.placementNext(b, bank, rand, {}); assert.ok(!a.asked.some(x => x.id === q.id));
  assert.match(app, /if \(kept\) \{ st\.retestNo = kept\.no; return placeBegin\(kept\.from, kept\.pl\); \}/, 'going on never uses up another try');
  assert.notEqual(E.placementTag(bank), E.placementTag(Object.assign({}, bank, { levels: bank.levels.slice(1) })));
});
test('a perek remembers where he starts, in a key the database rules already allow, and My Path never reads it', () => {
  const key = E.perekKey('23', 7); assert.match(key, /^[a-z]{3,12}:[a-z0-9-]{1,30}$/);
  const un = { [key]: 500, [E.perekKey('23', 4)]: 300, [E.perekKey('2', 9)]: 900 };
  assert.deepEqual(E.perekCheck(un, '23'), { start: 7, at: 500 }); assert.deepEqual(E.perekCheck(un, '50'), { start: 1, at: 0 }); assert.deepEqual(E.perekCheck({}, '1'), { start: 1, at: 0 });
  assert.deepEqual(E.retests(un), []);
  assert.match(app, /start: perakim \? E\.perekCheck\(st\.unlocked, perek\)\.start : 1/);
});
test('the home page says "75 words mastered in all", never a bare "75 mastered"', () => {
  assert.match(app, /'word' : 'words'\} mastered in all/); assert.doesNotMatch(app, /<\/b> mastered<\/span>/);
});
test('every pair of a match board is credited, once, and only words he has met', () => {
  assert.match(app, /pairs: q\.pairs\.map\(p => \(\{ id: p\.id, ok: !missed\.has\(p\.id\) \}\)\)/);
  assert.match(app, /filter\(p => p\.id !== st\.item\.id && st\.words\[p\.id\]\)/);
  assert.match(read('games.js'), /pairs: q\.pairs\.map\(p => \(\{ id: p\.id \}\)\)/);
});
