#!/usr/bin/env node
/* Shorashim revamp: builds the built-in word lists a teacher can give a class (static file, no Firebase).
     vocab1   Vocab Levels 1-3: the 688 words of bank.json (not copied here, the page uses the bank itself)
     booklet  3rd grade booklet: 180 roots (shorashim/booklet-3rd-grade.js)
     perek18, perek19  the words of Perek 18 and 19 (shorashim/revamp/data/perek-18-19-export.json)
   Output: shorashim/revamp/lists.json. Usage: node scripts/shorashim-revamp/build-lists.cjs [--check] */
'use strict';
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const R = (...p) => path.join(root, ...p);
const OUT = R('shorashim', 'revamp', 'lists.json');

function build() {
  const bank = JSON.parse(fs.readFileSync(R('shorashim', 'revamp', 'bank.json'), 'utf8'));
  const g = {};
  new Function('window', fs.readFileSync(R('shorashim', 'booklet-3rd-grade.js'), 'utf8'))(g);
  const booklet = g.FTT_BOOKLET_SHORASHIM.filter(x => !x.hidden).sort((a, b) => a.bookletWeek - b.bookletWeek || a.bookletNumber - b.bookletNumber)
    .map(x => ({ id: 'bk-' + String(x.id).replace(/^booklet-3rd-/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-'), he: x.front, en: x.english }));
  const perek = JSON.parse(fs.readFileSync(R('shorashim', 'revamp', 'data', 'perek-18-19-export.json'), 'utf8')).filter(x => !x.hidden);
  const pk = n => perek.filter(x => x.perek === n).map(x => ({ id: ('pk' + n + '-' + String(x.id)).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40), he: x.front, en: x.english }));
  const lists = [
    { key: 'vocab1', name: 'Vocab Levels 1-3', note: 'The main path: Vocab 1, then 2, then 3, 10 words to a level', bank: true, count: bank.entries.length },
    { key: 'booklet', name: '3rd grade booklet', note: 'The 180 roots of the booklet, week by week', entries: booklet },
    { key: 'perek18', name: 'Perek 18', note: 'The words of Bereishis 18', entries: pk(18) },
    { key: 'perek19', name: 'Perek 19', note: 'The words of Bereishis 19', entries: pk(19) },
  ];
  lists.forEach(l => { if (l.entries) l.count = l.entries.length; });
  return { version: 1, note: 'Built by scripts/shorashim-revamp/build-lists.cjs. Do not edit by hand.', lists };
}
const text = JSON.stringify(build(), null, 1) + '\n';
if (process.argv.includes('--check')) { const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === text; console.log(same ? 'lists.json is up to date' : 'lists.json is OUT OF DATE'); process.exit(same ? 0 : 1); }
fs.writeFileSync(OUT, text);
console.log('wrote', OUT, build().lists.map(l => l.key + ':' + l.count).join(' '));
