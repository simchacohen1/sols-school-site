#!/usr/bin/env node
/* Shorashim Perakim: which words of our own lists appear in each perek of Bereishis (static file, no Firebase).
   Source: perakim-words.json (checked by hand; to fix a word, change it there). Hebrew and English come from bank.json / lists.json, so a card reads the same everywhere.
   Every word is checked to really be written in its pasuk (weekly-quiz/torah-pointed.json).
   Output: shorashim/revamp/perakim.json. Usage: node scripts/shorashim-revamp/build-perakim.cjs [--check] */
'use strict';
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const read = (...p) => JSON.parse(fs.readFileSync(path.join(root, ...p), 'utf8'));
const OUT = path.join(root, 'shorashim', 'revamp', 'perakim.json');
const letters = s => String(s).replace(/\([^)]*\)|\{[^}]*\}/g, '').replace(/[^א-ת]/g, '');

function build() {
  const src = read('scripts', 'shorashim-revamp', 'perakim-words.json');
  const cards = new Map();
  read('shorashim', 'revamp', 'bank.json').entries.forEach(e => cards.set(e.id, e));
  read('shorashim', 'revamp', 'lists.json').lists.forEach(l => (l.entries || []).forEach(e => cards.set(e.id, e)));
  const torah = read('weekly-quiz', 'torah-pointed.json').books.Genesis;
  const words = {}, perakim = {}, owner = new Map();
  torah.forEach((pesukim, i) => {
    const n = String(i + 1), seen = new Set();
    perakim[n] = src.perakim[n].map(([id, pasuk, form]) => {
      const card = cards.get(id);
      if (!card) throw new Error('Perek ' + n + ': no card ' + id);
      if (seen.has(id)) throw new Error('Perek ' + n + ': ' + id + ' is there twice');
      if (!letters(pesukim[pasuk - 1]).includes(letters(form))) throw new Error('Perek ' + n + ':' + pasuk + ' does not have ' + form);
      seen.add(id);
      words[id] = { he: card.he, en: card.en };
      return id;
    });
  });
  Object.keys(src.sameWord).forEach(id => {
    if (!words[id]) throw new Error('sameWord: ' + id + ' is in no perek');
    src.sameWord[id].forEach(o => { if (!cards.has(o) || words[o] || owner.has(o)) throw new Error('sameWord: bad card ' + o); owner.set(o, id); });
    words[id].same = src.sameWord[id];
  });
  return { version: 1, note: 'Built by scripts/shorashim-revamp/build-perakim.cjs. Do not edit by hand.', words, perakim };
}
module.exports = { build };
if (require.main === module) {
  const text = JSON.stringify(build()) + '\n';
  if (process.argv.includes('--check')) { const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') === text; console.log(same ? 'perakim.json is up to date' : 'perakim.json is OUT OF DATE'); process.exit(same ? 0 : 1); }
  fs.writeFileSync(OUT, text); console.log('wrote', OUT, text.length);
}
