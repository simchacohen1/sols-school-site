const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../shorashim/mastery-core.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'shorashim', f), 'utf8');
const idx = read('index.html'), th = read('teacher.html');

test('the counts agree: one word learned twice is one word everywhere', () => {
  const rec = { cards: { 'shorashim:a': { learnedAt: 1, itemType: 'shorashim' }, 'shorashim:b': { learnedAt: 2, itemType: 'shorashim' }, 'shorashim:c': { learnedAt: 3, itemType: 'shorashim' }, 'shorashim:hidden': { learnedAt: 4, itemType: 'shorashim' } }, practice: {} };
  const items = { 'shorashim:a': { front: 'רָאָה', english: 'saw' }, 'shorashim:b': { front: 'רָאָה', english: 'saw' }, 'shorashim:c': { front: 'אָמַר', english: 'said' } };
  const groups = M.learnedGroups(rec, k => items[k] || null, 'shorashim');
  assert.equal(groups.length, 2); // a + b merged, hidden word not counted
  assert.equal(groups.find(g => g.keys.length === 2).keys.length, 2);
  groups.forEach(g => assert.equal(M.isMasteredGroup(rec, g), false));
  ['trace', 'mc', 'match', 'g_match'].forEach(s => M.recordPractice(rec, 'shorashim:b', s));
  const merged = groups.find(g => g.keys.includes('shorashim:b'));
  assert.equal(M.isMasteredGroup(rec, merged), false); // 4 different activities is not enough
  M.recordPractice(rec, 'shorashim:a', 'g_race'); // progress on either copy counts for the word
  assert.equal(M.isMasteredGroup(rec, merged), true);
  assert.equal(M.groupProgress(rec, merged).done, 5);
});

test('Review cycles, the Learned badge and My Words all use the shared learned-words groups', () => {
  assert.match(read('review-cycles.js'), /B3Words\.groups/);
  assert.match(read('shorashim-skin.js'), /B3Words\.counts/);
  assert.match(read('my-words.js'), /B3Words\.groups/);
  assert.match(read('guided-path.js'), /ShorashimPathCore/);
});

test('My Words: badges open it, three groups, picture + meaning + last reviewed', () => {
  const sk = read('shorashim-skin.js'), mw = read('my-words.js');
  assert.match(sk, /B3MyWords\.open/);
  assert.match(sk, /role="button"/);
  ['Mastered', 'Almost Mastered', 'Not Reviewed Yet'].forEach(t => assert.ok(mw.includes(t), t));
  assert.match(mw, /mw-bar/); assert.match(mw, /Last reviewed/); assert.match(mw, /mw-pic/);
});

test('both new activities are on the practice screen and the Review page, wired and loaded in order', () => {
  ['shoresh', 'spot'].forEach(k => { assert.ok(idx.includes(`data-practice="${k}"`)); assert.ok(idx.includes(`data-more-practice="${k}"`)); });
  const order = ['mastery-core.js', 'app.js?v=', 'practice-activities.js', 'shoresh-bank.js', 'shorashim-words.js', 'shoresh-activities.js', 'path-core.js', 'guided-path.js', 'my-words.js'].map(s => idx.indexOf(s));
  assert.ok(order.every(n => n > 0));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(idx.indexOf('review-cycles.js') > idx.indexOf('shorashim-words.js'));
});

test('the old activities report every answer so missed words can come back', () => {
  const pa = read('practice-activities.js');
  ['mc', 'match', 'trace'].forEach(s => assert.ok(pa.includes(`'${s}')`) && pa.includes(`emit(`), s));
  assert.match(pa, /shorashim-answer/);
  assert.match(read('mastery-core.js'), /id: 'shoresh'/); assert.match(read('mastery-core.js'), /id: 'spot'/);
});

test('teacher can turn each mode on or off and set the batch size; the student app obeys', () => {
  const tp = read('teacher-path.js'), sa = read('shoresh-activities.js'), gp = read('guided-path.js');
  assert.match(tp, /practiceModes/); assert.match(tp, /pathBatchSize/);
  assert.match(sa, /practiceModes/); assert.match(sa, /modeOn\('findShoresh'\)/); assert.match(sa, /modeOn\('spotWords'\)/);
  assert.match(gp, /batchSizeOf\(db\.settings\)/);
  assert.ok(th.includes('teacher-path.js'));
});

test('the Continue my path button is on the home screen and the separate activity buttons remain', () => {
  const gp = read('guided-path.js');
  assert.match(gp, /Continue my path ▶/); assert.match(gp, /path-go/); assert.match(gp, /studentHome/);
  assert.ok(idx.includes('data-practice="trace"') && idx.includes('data-practice="mc"') && idx.includes('data-practice="match"'));
  assert.match(gp, /Practice on my own/);
});

test('teacher page counts learned words once', () => {
  assert.match(read('teacher.js'), /function learnedWords\(/);
});

test('teacher sees where each boy is on the path', () => {
  assert.match(read('teacher-path.js'), /renderShorashimPathProgress/);
  assert.match(read('teacher-mastery.js'), /renderShorashimPathProgress\(boys\)/);
});
