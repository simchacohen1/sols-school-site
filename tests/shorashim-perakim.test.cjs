'use strict';
// Shorashim "Perakim" (owner 2026-12-21): a boy picks a perek of Bereishis and practices the words of our own lists that are in it, on the same cards and progress.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), { execFileSync } = require('node:child_process');
const L = require('../shorashim/revamp/lists.js'), E = require('../shorashim/revamp/engine.js');
const data = require('../shorashim/revamp/perakim.json'), src = require('../scripts/shorashim-revamp/perakim-words.json'), bank = require('../shorashim/revamp/bank.json');
const APPROVED_23 = ["Was", "Life", "Hundred", "Year", "Twenty", "Seven", "die", "Four", "She", "Land", "Come", "Eulogized", "Cried", "Get up", "On", "Face", "Speak", "To", "Son", "Said", "Convert/stranger", "Sat", "I", "With", "Gave", "to me", "Held", "Grave", "Before", "Answered", "To him", "Listen", "Master", "You", "Inside", "Chose", "Man", "From", "Not", "Bowed down", "Nation", "With him", "If", "There is", "Soul", "Met/Davened", "Cave", "Double", "That", "Edge", "field", "Money/Silver", "Full", "Ear", "All", "Gate", "City", "In it", "Eye", "Only/But", "Took", "There", "Weight (like in a scale)", "Between", "What", "Went through", "Tree", "Border", "Around", "Bought", "After", "Like this/So", "Woman", "From"];
const RANK = { mastered: 3, learning: 2, needs: 1 }, rank = w => RANK[E.statusOf(w)] || 0;

test('perakim.json is built from the checked list, and every word is really in its pasuk', () => {
  execFileSync('node', ['scripts/shorashim-revamp/build-perakim.cjs', '--check']);
  assert.deepEqual(Object.keys(data.perakim), Array.from({ length: 50 }, (_, i) => String(i + 1)));
});

test('perek 23 is exactly the 74 words the owner approved, in the order of the perek', () => {
  const he = data.perakim[23].map(id => data.words[id].en);
  assert.deepEqual(he, APPROVED_23);
  assert.ok(!he.includes('Two'), 'shnei chayei Sarah is "years of", not two');
});

test('related words count too (owner: "Include the 5 too")', () => {
  const ids = src.perakim[23].map(x => x[2].replace(/[\u0591-\u05C7]/g, ''));
  for (const w of ['אחזת', 'במבחר', 'המכפלה', 'שקל', 'למקנה']) assert.ok(ids.includes(w), w);
});

test('every perek is a playable list: enough different words, levels of 4 to 7, no word twice', () => {
  for (const n of Object.keys(data.perakim)) {
    const b = L.perekBank(data, n, bank.entries);
    assert.equal(b.entries.length, data.perakim[n].length, 'perek ' + n);
    assert.ok(L.validate(b.entries).ok, 'perek ' + n + ': ' + L.validate(b.entries).problems[0]);
    assert.ok(b.levels.every(l => l.ids.length >= 4 && l.ids.length <= 7), 'perek ' + n);
  }
});

test('same progress as the main path: one card id, and work done on a twin card shows without being counted twice', () => {
  const b = L.perekBank(data, '23', bank.entries), main = new Set(bank.entries.map(e => e.id));
  assert.ok(b.entries.filter(e => main.has(e.id)).length > 60, 'the main path\'s own cards');
  const e = b.entries.find(x => x.same.length), done = Object.assign(E.newWord('2026-12-01'), { s: 'mastered' }), started = Object.assign(E.newWord('2026-12-01'), { s: 'learning' });
  let p = L.perekWords(b, { [e.id]: done }, rank);
  assert.equal(p.words[e.id], done); assert.deepEqual(p.borrowed, {});
  p = L.perekWords(b, { [e.same[0]]: done }, rank);
  assert.equal(p.words[e.id], done); assert.equal(p.borrowed[e.id], done);
  p = L.perekWords(b, { [e.id]: started, [e.same[0]]: done }, rank);
  assert.equal(p.words[e.id], started, 'his own card always wins'); assert.deepEqual(p.borrowed, {});
  // a class whose main list is the Booklet keeps the Booklet's card, so the progress is one there too
  const booklet = require('../shorashim/revamp/lists.json').lists.find(l => l.key === 'booklet').entries;
  const bb = L.perekBank(data, '23', booklet), own = new Set(booklet.map(x => x.id));
  assert.ok(bb.entries.filter(x => own.has(x.id)).length > 20);
  assert.equal(new Set(bb.entries.map(x => x.id)).size, bb.entries.length);
});

test('the page: borrowed progress is never saved or counted as a second word, and only the class setting opens a perek (owner 2026-12-28)', () => {
  const app = fs.readFileSync('shorashim/revamp/app.js', 'utf8');
  assert.ok(app.includes('st.words[e.id] === st.borrowed[e.id]) return;') && app.includes('w[id] !== st.borrowed[id]'));
  assert.ok(app.includes("perek = Src.perekOf(key)") && app.includes("if (perek) await useTab('perek', perek);"), 'the teacher\'s setting');
  assert.equal(app.split("useTab('perek'").length - 1, 1, 'nothing else opens a perek');
});

test('View all words: every word of the perek once, mastered last, the rest in the order of the perek, three simple statuses', () => {
  const b = L.perekBank(data, '23', bank.entries), ids = b.entries.map(e => e.id), w = s => Object.assign(E.newWord('2026-12-01'), { s });
  const words = { [ids[0]]: w('mastered'), [ids[1]]: w('learning'), [ids[2]]: w('needs'), [ids[5]]: w('mastered') };
  const list = L.perekList(b, words, E.statusOf);
  assert.deepEqual(list.map(x => x.e.id), ids.filter((_, i) => i !== 0 && i !== 5).concat([ids[0], ids[5]]));
  assert.deepEqual(list.slice(0, 3).map(x => x.status), ['learning', 'learning', 'new']);
  assert.deepEqual(list.slice(-2).map(x => x.status), ['mastered', 'mastered']);
  assert.equal(list.length, 74);
});

test('View all words: only for looking (nothing saved, nothing plays by itself) and only on a perek', () => {
  const app = fs.readFileSync('shorashim/revamp/app.js', 'utf8'), fn = app.slice(app.indexOf('function renderAllWords()'), app.indexOf('/* every word he ever answered'));
  assert.ok(fn.length > 200 && !/speak\(|st\.store|save/.test(fn.replace('nothing is saved', '')), 'no saving, no sound by itself');
  assert.ok(fn.includes('Hear it') && fn.includes('data-say'));
  assert.ok(app.includes("$('allWordsBtn').classList.toggle('hidden', tabOfKey(st.side) !== 'perek')"));
});
