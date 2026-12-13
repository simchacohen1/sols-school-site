#!/usr/bin/env node
/* Builds the Story 2 ("Living Dream") lesson data from yiddish/story2/story.js.
   Writes the same data to the backend and to the student page, so they always agree:
     backend/functions/yiddish-service/story2.json
     yiddish/story2/words.js
   Run: node scripts/yiddish-story2-build.cjs
   It stops with an error if a word is a Story 1 word, is missing from its stage's
   paragraphs, or appears twice. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const root = path.join(__dirname, '..');
const story1 = require(path.join(root, 'backend/functions/yiddish-service/words.json'));
const sandbox = {window: {}};
vm.runInNewContext(fs.readFileSync(path.join(root, 'yiddish/story2/story.js'), 'utf8'), sandbox);
const S = sandbox.window.YIDDISH_STORY_2;

// Audio length in seconds (yiddish/story2/audio.mp3, 64 kbps mono).
const AUDIO_END = 2092;
// 8 stages = 4 sections x 2 steps, like Story 1. first/last are paragraph numbers in story.js.
const STAGES = [
  {first: 0, last: 2, words: [['קעניג', 'קעניג', 'king'], ['בוך', 'בוך', 'book'], ['נאמען', 'נאָמען', 'name'], ['שטאט', 'שטאָט', 'city']]},
  {first: 3, last: 6, words: [['שלעכטע', 'שלעכטע', 'bad'], ['ווייט', 'ווײַט', 'far'], ['העמדל', 'העמדל', 'shirt'], ['קויפן', 'קויפֿן', 'buy']]},
  {first: 7, last: 7, words: [['בעט', 'בעט', 'bed'], ['קליידער', 'קליידער', 'clothes'], ['הונגעריק', 'הונגעריק', 'hungry'], ['שטיל', 'שטיל', 'quiet']]},
  {first: 8, last: 13, words: [['וואלד', 'וואַלד', 'forest'], ['ארבעט', 'אַרבעט', 'work'], ['ציילן', 'ציילן', 'count'], ['טאג', 'טאָג', 'day']]},
  {first: 14, last: 19, words: [['מארגן', 'מאָרגן', 'tomorrow'], ['ביסל', 'ביסל', 'a little'], ['פלאץ', 'פּלאַץ', 'place'], ['וועלט', 'וועלט', 'world']]},
  {first: 20, last: 24, words: [['מלכה', 'מלכּה', 'queen'], ['פאפיר', 'פּאַפּיר', 'paper'], ['פען', 'פּען', 'pen'], ['מדינה', 'מדינה', 'country']]},
  {first: 25, last: 34, words: [['קינדער', 'קינדער', 'children'], ['טאטע', 'טאַטע', 'father'], ['שווימען', 'שווימען', 'swim'], ['וואסער', 'וואַסער', 'water']]},
  {first: 35, last: 44, words: [['צימער', 'צימער', 'room'], ['זייגער', 'זייגער', 'clock'], ['פרי', 'פֿרי', 'morning'], ['לעבן', 'לעבן', 'life']]}
];
// At most this many Story 1 words are shown per stage as "you know this" review words.
const KNOWN_PER_STAGE = 4;

const plain = s => String(s)
  .replace(/ײ/g, 'יי').replace(/װ/g, 'וו').replace(/ױ/g, 'וי')
  .replace(/[֑-ׇ]/g, '');
const tokens = s => plain(s).split(/[^א-ת]+/).filter(Boolean);
const id = yi => 'yi2_' + crypto.createHash('sha256').update('story2:' + yi).digest('hex').slice(0, 16);
const fail = m => { console.error('yiddish-story2-build: ' + m); process.exit(1); };

if (STAGES[0].first !== 0 || STAGES[STAGES.length - 1].last !== S.paras.length - 1) fail('stages must cover every paragraph');
STAGES.forEach((st, i) => { if (i && st.first !== STAGES[i - 1].last + 1) fail('stage ' + (i + 1) + ' is not continuous'); });

const story1Yi = new Set(story1.map(w => w.yi));
const seen = new Set(), words = [], known = [], knownSeen = new Set();
STAGES.forEach((st, i) => {
  const group = Math.floor(i / 2), toks = new Set();
  const paraOf = {};
  for (let p = st.first; p <= st.last; p++) for (const t of tokens(S.paras[p])) { toks.add(t); if (!(t in paraOf)) paraOf[t] = p; }
  for (const [yi, yiNikud, en] of st.words) {
    if (story1Yi.has(yi)) fail(yi + ' is already a Story 1 word');
    if (seen.has(yi)) fail(yi + ' is used twice');
    if (!toks.has(yi)) fail(yi + ' is not in paragraphs ' + st.first + '–' + st.last);
    seen.add(yi);
    words.push({id: id(yi), yi, yiNikud, en, group, step: i, paragraph: paraOf[yi]});
  }
  const order = [];
  for (let p = st.first; p <= st.last; p++) for (const t of tokens(S.paras[p])) {
    const w = story1.find(x => x.yi === t);
    if (w && !knownSeen.has(w.id) && !order.includes(w.id)) order.push(w.id);
  }
  const pick = order.slice(0, KNOWN_PER_STAGE);
  pick.forEach(x => knownSeen.add(x));
  known.push(pick);
});

const t = S.times || {};
const at = p => p === 0 ? 0 : Number(t[String(p)]);
const sections = [0, 1, 2, 3].map(g => {
  const a = STAGES[g * 2], b = STAGES[g * 2 + 1];
  return {start: at(a.first), end: g === 3 ? AUDIO_END : at(STAGES[g * 2 + 2].first), first: a.first, last: b.last,
    verified: true, words: words.filter(w => w.group === g).map(w => w.id)};
});
sections.forEach((s, g) => { if (!Number.isFinite(s.start) || !Number.isFinite(s.end) || s.end <= s.start) fail('bad audio times for section ' + (g + 1)); });

const data = {story: 2, title: S.title, audioEnd: AUDIO_END, paraLast: S.paras.length - 1,
  steps: STAGES.map(s => ({first: s.first, last: s.last})), sections, known,
  words: words.map(({yiNikud, ...w}) => w)};
fs.writeFileSync(path.join(root, 'backend/functions/yiddish-service/story2.json'), JSON.stringify(data, null, 1) + '\n');
const client = {...data, words};
fs.writeFileSync(path.join(root, 'yiddish/story2/words.js'),
  '/* Built by scripts/yiddish-story2-build.cjs from story.js. Do not edit by hand. */\n' +
  'window.YIDDISH_STORY_2_CONTENT=' + JSON.stringify(client) + ';\n');
console.log('Story 2: ' + words.length + ' words in ' + STAGES.length + ' stages. Known Story 1 words per stage: ' +
  known.map((k, i) => (i + 1) + ':' + k.map(x => story1.find(w => w.id === x).yi).join(',')).join('  '));
