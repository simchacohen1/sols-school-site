const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const bank = require('../shorashim/revamp/bank.json');
const H = require('../shorashim/revamp/hebrew-text.js');
const builder = require('../scripts/shorashim-revamp/build-bank.cjs');
const root = path.join(__dirname, '..');

const byId = new Map(bank.entries.map(e => [e.id, e]));
const torah = JSON.parse(fs.readFileSync(path.join(root, 'weekly-quiz', 'torah-pointed.json'), 'utf8'));
const realKeys = new Set();
for (const book of Object.values(torah.books)) for (const p of book) for (const t of H.tokensOf(p)) realKeys.add(H.consonants(t));

test('the committed bank.json is exactly what the build script makes (nobody edited it by hand)', () => {
  assert.equal(JSON.stringify(builder.build()).length, JSON.stringify(bank).length);
  assert.deepEqual(JSON.parse(JSON.stringify(builder.build())), bank);
});

test('the small first version is exactly Vocab Level 1: 231 words, 24 levels: 22 of 10, then 6 and 5 (no tiny last level)', () => {
  assert.equal(bank.entries.length, 231);
  assert.ok(bank.entries.every(e => e.tier === 1 && /^cv-l1-[0-9]{3}$/.test(e.id)));
  assert.equal(bank.levels.length, 24);
  assert.deepEqual(bank.levels.slice(-2).map(l => l.ids.length), [6, 5], 'a last level of 1 word shares with the level before');
  assert.equal(Object.keys(bank.oldIdMap).length, 231);
  for (const [o, id] of Object.entries(bank.oldIdMap)) { assert.match(o, /^chumash-vocab-l1-[0-9]{3}$/); assert.ok(byId.has(id)); }
});

test('no prefix/suffix forms, no Booklet or Perek words yet (held for a later stage)', () => {
  assert.ok(bank.entries.every(e => e.forms.length === 1 && e.forms[0].base));
  assert.ok(bank.entries.every(e => e.sources.every(s => s.s === 'vocab1')));
});

test('ids are unique and permanent-looking; entries are in level order with 10 per level', () => {
  assert.equal(new Set(bank.entries.map(e => e.id)).size, bank.entries.length);
  let i = 0; bank.levels.forEach(l => l.ids.forEach(id => { assert.equal(bank.entries[i].id, id); assert.equal(bank.entries[i].level, l.n); i++; }));
  assert.equal(i, bank.entries.length);
  assert.ok(bank.levels.every(l => l.ids.length >= 5 && l.ids.length <= 10), 'every level has 5 to 10 words');
});

test('order: Vocab 1, then 2, then 3, then booklet-new, then perek-new; most frequent first inside a tier', () => {
  for (let i = 1; i < bank.entries.length; i++) {
    const a = bank.entries[i - 1], b = bank.entries[i];
    assert.ok(a.tier <= b.tier, 'tier order at ' + i);
    if (a.tier === b.tier) assert.ok(a.freq >= b.freq, 'frequency order at ' + i);
  }
});

test('homographs stay apart: same spelling, different vowels or meaning are different entries', () => {
  const he = s => bank.entries.filter(e => H.exactKey(e.he) === H.exactKey(s));
  assert.ok(he('שֵׁם').length >= 1 && he('שָׁם').length >= 1);
  assert.notEqual(he('שֵׁם')[0].id, he('שָׁם')[0].id);
});

test('look-alike groups: same length, never the same word, one sound-class letter apart or reordered', () => {
  assert.ok(bank.groups.lookalike.length >= 10);
  for (const g of bank.groups.lookalike) {
    const [a, b] = g.ids.map(i => byId.get(i));
    assert.notEqual(a.stem, b.stem);
    assert.equal(builder.lookalikeType(a.stem, b.stem), g.type);
    assert.ok(a.stem.length >= 3 && b.stem.length >= 3);
    assert.ok(a.look.includes(b.id) && b.look.includes(a.id));
  }
});

test('same-meaning groups: 2 to 6 entries, different spellings, entries point at each other', () => {
  assert.ok(bank.groups.same.length >= 5);
  for (const g of bank.groups.same) {
    assert.ok(g.ids.length >= 2 && g.ids.length <= 6);
    assert.ok(new Set(g.ids.map(i => byId.get(i).stem)).size >= 2);
    for (const id of g.ids) for (const o of g.ids) if (o !== id) assert.ok(byId.get(id).same.includes(o));
  }
});

test('text helpers: nikud and trop stripped, final letters folded, maqaf splits words', () => {
  assert.equal(H.consonants('וַיֹּאמֶר'), 'ויאמר');
  assert.equal(H.consonants('מֶלֶךְ'), 'מלכ');
  assert.deepEqual(H.tokensOf('עַל־פְּנֵי הַמָּיִם'), ['עַל', 'פְּנֵי', 'הַמָּיִם']);
  assert.notEqual(H.exactKey('שֵׁם'), H.exactKey('שָׁם'));
});

test('nothing in the live Shorashim tool loads the revamp files (Stage 1 is invisible to boys)', () => {
  for (const f of ['index.html', 'app.js', 'teacher.html', 'teacher.js']) {
    let t = fs.readFileSync(path.join(root, 'shorashim', f), 'utf8');
    // since 2026-12-14 the old page sends boys to the new page (its only mention of revamp); it still loads none of its files
    if (f === 'app.js') t = t.replace("function oldShorashimRedirectUrl(loc){return 'revamp/index.html'", '');
    assert.ok(!/revamp/.test(t), f + ' mentions revamp');
  }
});
