const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const P = require('../shorashim/revamp/pics.js');
const bank = require('../shorashim/revamp/bank.json'), lists = require('../shorashim/revamp/lists.json');
const sug = require('../shorashim/revamp/picture-suggestions.json');
const dir = path.join(__dirname, '..', 'shorashim', 'revamp');
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const rules = require('../firebase-rules.json');
const urlRule = new RegExp(rules.rules.shorashimPictures.approved.$wordId.url['.validate'].match(/matches\(\/(.*)\/\)/)[1]);

const allIds = bank.entries.map(e => e.id).concat(...lists.lists.filter(l => l.entries).map(l => l.entries.map(e => e.id)));

test('every word of every list (main path, booklet, Perek 18, Perek 19) has 1 to 4 picture suggestions', () => {
  assert.equal(allIds.length, 1101);
  for (const id of allIds) {
    const w = sug.words[id];
    assert.ok(w && Array.isArray(w.p) && w.p.length >= 1 && w.p.length <= 4, 'suggestions for ' + id);
  }
  assert.deepEqual(Object.keys(sug.words).sort(), allIds.slice().sort(), 'no suggestion for a word that is not in a list');
});

test('every suggestion is emoji only and becomes an address the database rules accept, and back', () => {
  for (const id of allIds) for (const x of sug.words[id].p) {
    const u = P.emojiUrl(x);
    assert.ok(u, id + ' ' + x);
    assert.ok(urlRule.test(u), 'rules accept ' + u);
    assert.ok(/^[a-z0-9-]{3,40}$/.test(id), 'picture id ' + id);
    assert.deepEqual(P.parse(u), { emoji: x });
  }
});

test('class rules: no women or girls, no symbols of other religions, no wine or beer in a suggestion', () => {
  const bad = /[\u{1F469}\u{1F467}\u{1F470}\u{1F478}\u{1F491}\u{1F48F}\u{1F46B}\u{1F46D}\u{1F930}\u{1F931}\u{271D}\u{262A}\u{1F549}\u{2638}\u{26EA}\u{1F54C}\u{1F6D5}\u{262F}\u{1F377}\u{1F37A}\u{1F37B}\u{1F942}\u{1F37E}\u{1F378}\u{1F379}\u{1F943}\u{1F60D}\u{1F618}]/u;
  for (const id of allIds) for (const x of sug.words[id].p) assert.ok(!bad.test(x), id + ': ' + x);
});

test('the owner examples: bayis is a house, shalach (sent) is a mailbox', () => {
  const he = (h, en) => bank.entries.find(e => e.he === h && e.en === en);
  assert.equal(sug.words[he('בַּיִת', 'House').id].p[0], '🏠');
  assert.equal(sug.words[he('שָׁלַח', 'Sent').id].p[0], '📮');
});

test('pictures: only https addresses; our emoji and drawings work on any site; "no picture" shows nothing; text is not an emoji', () => {
  assert.equal(P.parse('http://x.test/a.png'), null);
  assert.equal(P.parse('javascript:alert(1)'), null);
  assert.equal(P.parse(P.NONE), null);
  assert.equal(P.html(P.NONE, 'x'), '');
  assert.deepEqual(P.parse('https://funtorahtools.com/shorashim/revamp/pics/tent.svg'), { src: '/shorashim/revamp/pics/tent.svg' });
  assert.deepEqual(P.parse('https://x.test/a.png'), { src: 'https://x.test/a.png' });
  assert.equal(P.emojiUrl('house'), ''); assert.equal(P.emojiUrl('<b>'), ''); assert.equal(P.emojiUrl(''), '');
  assert.match(P.html(P.emojiUrl('🏠'), 'House"<'), /^<span class="picemoji n1" role="img" aria-label="House&quot;&lt;"><span>🏠<\/span><\/span>$/);
  assert.deepEqual(['🏠', '⬆️🧱', '✉️➡️', '👨‍👦', '1️⃣0️⃣', '🐑🔥🪨'].map(P.count), [1, 2, 2, 1, 2, 3], 'two or three emoji are drawn smaller so they are never cut off');
  assert.match(P.html('https://x.test/a.png?a=1&b=2', 'a'), /src="https:\/\/x.test\/a.png\?a=1&amp;b=2"/);
  assert.equal(P.parse('https://x.test/a"onerror="x'), null, 'a quote never gets into a picture address');
});

test('a boy sees only an APPROVED picture: suggestions and proposals never reach the boy page', () => {
  assert.equal(P.approvedOf({}, 'cv-l1-001'), '');
  assert.equal(P.approvedOf({ 'cv-l1-001': { url: 'http://x' } }, 'cv-l1-001'), '');
  assert.equal(P.approvedOf({ 'cv-l1-001': { url: P.emojiUrl('🏠') } }, 'cv-l1-001'), P.emojiUrl('🏠'));
  const boy = read('index.html') + read('app.js') + read('games.js');
  assert.ok(!/picture-suggestions|readProposed/.test(boy), 'the boy page never reads suggestions or proposals');
  assert.match(read('app.js'), /const pictureOf = id => Pics \? Pics\.approvedOf\(st\.pictures, id\) : ''/);
  assert.match(read('app.js'), /st\.pictures = await S\.readPictures\(db\)/);
});

test('the owner page: owner only, each word with its picture, Approve and Replace, 12 to a page', () => {
  const js = read('pictures.js'), html = read('pictures.html');
  assert.match(js, /access\.role !== 'admin'/);
  assert.match(js, /const PAGE = 12;/);
  assert.match(js, /data-act="approve"/); assert.match(js, /data-act="replace"/);
  assert.match(html, /id="pDlg"/); assert.match(html, /pics\.js/);
});
