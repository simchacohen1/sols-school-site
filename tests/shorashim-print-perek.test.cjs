'use strict';
// Shorashim Print cards for one perek (owner 2026-12-30, issue 1608): chosen pesukim, and only the words that are not in the perakim the boys already had. Printing only: nothing is saved.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), { execFileSync } = require('node:child_process');
const D = 'shorashim/revamp/', read = f => fs.readFileSync(D + f, 'utf8'), json = f => JSON.parse(read(f));
const WB = require('../shorashim/revamp/wordbook.js'), B = require('../scripts/shorashim-revamp/build-pesukim.cjs');
const source = JSON.parse(fs.readFileSync('scripts/shorashim-revamp/pesukim-words.json', 'utf8')), torah = JSON.parse(fs.readFileSync('weekly-quiz/torah-pointed.json', 'utf8')).books.Genesis;
const perakim = json('perakim.json'), index = json('pesukim.json').perakim['24'];
const words = WB.book({ vocab: json('bank.json').entries, lists: json('lists.json').lists.filter(l => l.entries), perakim });
const list = n => WB.find(words, { where: 'p' + n, order: perakim.perakim[n] }), upTo = (a, b) => new Set(Array.from({ length: b - a + 1 }, (_, i) => a + i));
const pick = (pesukim, skip, n = '24', cardsOnly = false) => WB.perekCards(list(n), { cardsOnly, index: n === '24' ? index : null, pesukim, skip, words }), en = cards => cards.map(c => c.en);
const pesukimOf = name => { const id = Object.keys(index.at).filter(i => perakim.words[i].en === name); assert.equal(id.length, 1, name); return [...new Set(index.at[id[0]].map(p => Math.floor(p / 100)))]; };

const PAIRS = ['After/Another', 'Angel/Work', 'Appearance/Saw', 'Day/Today', 'Get up/Place', 'Grew/Big', 'Knew/Knowledge', 'Place/Get up', 'Saw/Appearance', 'Slave/Servant/Worked', 'Speak/Thing/Word', 'Tell/Against', 'Tell/Book', 'Tell/Number', 'Thing/Word/Speak', 'Today/Day', 'Was born/Boy', 'Was born/Children', 'Went up/Highest', 'bless/Blessing', 'drink/Feast'];
test('the index is built from the checked file, and every one of the 918 words of the perek has an answer', () => {
  execFileSync('node', ['scripts/shorashim-revamp/build-pesukim.cjs', '--check']);
  assert.equal(torah[23].reduce((n, p) => n + B.wordsOf(p).length, 0), 918);
  assert.equal(index.pesukim, 67); assert.deepEqual(Object.keys(index.at).sort(), perakim.perakim['24'].slice().sort(), 'exactly the cards of the perek: no card more, none less');
});
test('a word nobody accounted for, or a wrong place, stops the build instead of being guessed', () => {
  const copy = () => JSON.parse(JSON.stringify(source));
  let s = copy(); s.perakim['24'].names.shift(); assert.throws(() => B.build(s), /not accounted for/);
  s = copy(); s.perakim['24'].small.push('שלום'); assert.throws(() => B.build(s), /is not in the perek/);
  s = copy(); const camel = Object.keys(s.perakim['24'].cards).find(i => perakim.words[i].en === 'Camel'); s.perakim['24'].cards[camel].push(s.perakim['24'].names[0]); assert.throws(() => B.build(s), /twice/);
});
test('every pasuk of a word, not only its first one (read in the Chumash)', () => {
  assert.deepEqual(pesukimOf('Camel'), [10, 11, 14, 19, 20, 22, 30, 31, 32, 35, 44, 46, 61, 63, 64]);
  assert.deepEqual(pesukimOf('Pitcher'), [14, 15, 16, 17, 18, 20, 43, 45, 46]);
  assert.deepEqual(pesukimOf('Was successful'), [21, 40, 42, 56]); assert.deepEqual(pesukimOf('Gold'), [22, 35, 53]); assert.deepEqual(pesukimOf('Asked'), [47, 57]);
  assert.deepEqual(pesukimOf('Return'), [5, 6, 8]); assert.ok(!pesukimOf('Sat').includes(8), 'lo sashev shamah is "bring back", not "sit"'); assert.ok(pesukimOf('Sat').includes(55));
  assert.ok(!pesukimOf('bless').includes(11), 'vayavrech hagemalim: he made them kneel');
  assert.ok(pesukimOf('Son').includes(44) && pesukimOf('Son').includes(51), 'l\'ven-adoni is a son, not Lavan');
});
test('the owner\'s example: Perek 24, pesukim 1 to 20, without the words of perakim 18 to 23', () => {
  const all = pick(upTo(1, 20), new Set()); assert.equal(all.cards.length, 100); assert.equal(all.left.length, 0);
  const r = pick(upTo(1, 20), upTo(18, 23)), NEW = ['Ruled', 'Thigh', 'Wanted', 'Camel', 'River', 'Happened/encountered', 'Stretched out/turned away', 'Pitcher', 'Unmarried girl']; assert.equal(r.left.length, 91); assert.deepEqual(en(r.cards), NEW);
  assert.deepEqual(r.left.filter(x => x.same.length).map(x => [x.c.en, x.same.map(w => w.en), x.from]), [['drink', ['Feast'], [19, 21]], ['Appearance', ['Saw'], [18, 19, 20, 21, 22]]], 'another word of a root they had is left out, and said so');
  const cards = pick(upTo(1, 20), upTo(18, 23), '24', true); assert.equal(cards.left.length, 89); assert.deepEqual(en(cards.cards), [...NEW.slice(0, 8), 'drink', 'Appearance', 'Unmarried girl'], 'only the same cards: as before');
  assert.equal(pick(null, upTo(18, 23)).cards.length, 27); assert.equal(pick(null, upTo(18, 23), '24', true).cards.length, 29); assert.equal(pick(null, new Set()).cards.length, 170);
  assert.deepEqual(pick(null, new Set()).cards, list('24'), 'nothing chosen: the same cards in the same order as before');
});
test('a word in a chosen and in an unchosen pasuk stays; a word only in unchosen pesukim goes', () => {
  const r = en(pick(new Set([20, 22]), new Set()).cards);
  assert.ok(r.includes('Camel') && r.includes('Gold')); assert.ok(!r.includes('Was successful') && !r.includes('Ruled'));
  assert.deepEqual(en(pick(new Set([64, 22]), upTo(18, 23)).cards), ['Camel', 'Gold', 'Fell'], 'in the order of the first place inside the choice'); assert.equal(pick(new Set(), new Set()).cards.length, 0);
});
test('skipping perakim: any of them, by the card and all its other cards, and nothing disappears unseen', () => {
  for (const skip of [new Set([18]), new Set([18, 20]), new Set([19, 23]), upTo(1, 23)]) for (const p of [null, upTo(1, 20)]) {
    const r = pick(p, skip); assert.equal(r.cards.length + r.left.length, r.all.length); assert.equal(new Set(r.all).size, r.all.length);
    r.cards.forEach(c => c.ids.forEach(id => skip.forEach(n => assert.ok(!perakim.perakim[n].includes(id), c.en)))); r.left.forEach(x => assert.ok(x.from.length && x.from.every(n => skip.has(n))));
  }
  const t = pick(null, new Set([22]), '23'); assert.ok(t.cards.length && t.left.length, 'any other perek can skip words too'); assert.throws(() => pick(upTo(1, 3), new Set(), '23'), /no pesukim/, 'but its pesukim are not guessed');
});
test('a word that may not be new, or that means something else here, is printed with a note and never dropped', () => {
  const r = pick(upTo(1, 20), upTo(18, 23)), note = name => r.notes[r.all.find(c => c.en === name).id] || '';
  assert.match(note('River'), /אֲרַם/); assert.match(note('Eye'), /spring/); assert.match(note('Young man'), /girl/); assert.equal(note('Camel'), '');
  const whole = pick(null, new Set()); assert.ok(!whole.notes[whole.all.find(c => c.en === 'Eye').id], 'pasuk 63 has a real eye'); assert.ok(!whole.notes[whole.all.find(c => c.en === 'Appearance').id], 'nothing skipped: nothing to say');
});
test('the Hebrew root of a card, and the earlier word it may belong with (review of 2026-12-30)', () => {
  const r = pick(upTo(1, 20), upTo(18, 23)), root = name => r.roots[r.all.find(c => c.en === name).id];
  assert.equal(root('Appearance'), 'ר־א־ה'); assert.equal(root('drink'), 'ש־ת־ה'); for (const n of ['Camel', 'Pitcher', 'Unmarried girl']) assert.equal(root(n), undefined, 'no root is made up: ' + n);
  assert.match(pick(null, new Set([20])).notes[r.all.concat(list('24')).find(c => c.en === 'Family').id], /May be the same root as/); assert.equal(pick(null, new Set([18])).notes[list('24').find(c => c.en === 'Family').id], undefined, 'only when that word is in a skipped perek');
  // the only roots used are the bank's, and every same-root pair is one of these (looked over one by one); a new pair must be looked at first
  const pair = id => perakim.words[id].en, pairs = Object.entries(index.family).flatMap(([id, l]) => l.map(o => pair(id) + '/' + pair(o))).sort();
  assert.deepEqual(pairs, PAIRS); Object.keys(index.family).forEach(id => index.family[id].forEach(o => assert.equal(B.rootOf(perakim.words[id]), B.rootOf(perakim.words[o]))));
  // matches that are not sure: the word stays, with a note
  for (const [name, skip, other] of [['Put', 3, 'Put'], ['A lot', 1, 'multiply'], ['middle, bowels', 20, 'Near'], ['Called', 14, 'Toward'], ['Toward', 1, 'Called']]) {
    const q = pick(null, new Set([skip])), c = q.cards.find(k => k.en === name); assert.ok(c, name + ' stays'); assert.match(q.notes[c.id], /May be the same root as/); assert.ok(q.notes[c.id].includes('(' + other + ')'));
  }
});
test('real words without a card are listed with their pesukim, never printed or guessed', () => {
  const r = pick(upTo(1, 20), new Set()); assert.deepEqual(r.missing.map(m => m.root), ['ברך', 'שאב', 'יכח', 'שכם', 'גמא', 'ערה']); assert.deepEqual(r.missing[1].at.map(a => a[0]), [11, 13, 19, 20, 20]);
  assert.equal(pick(null, new Set()).missing.length, 25); assert.deepEqual(pick(new Set([22]), new Set()).missing.map(m => m.root), ['נזם', 'בקע', 'צמיד']); assert.deepEqual(pick(null, new Set([22]), '23').missing, []);
});
test('Hebrew numbers', () => {
  assert.deepEqual([1, 15, 16, 20, 24, 67, 115].map(WB.heNum), ['א׳', 'ט״ו', 'ט״ז', 'כ׳', 'כ״ד', 'ס״ז', 'קט״ו']); assert.equal(WB.heList([18, 19, 20, 23]), 'י״ח–כ׳, כ״ג');
});
test('the choices are the teacher\'s only, and nothing about them is saved', () => {
  const app = read('app.js'), part = app.slice(app.indexOf('function perekPick()'), app.indexOf('function printList()'));
  assert.match(part, /const m = st\.demo && /); assert.doesNotMatch(part, /st\.store|localStorage|sessionStorage|\.set\(|\.update\(/);
});
