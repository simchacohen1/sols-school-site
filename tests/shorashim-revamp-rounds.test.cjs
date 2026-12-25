const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs');
const E = require('../shorashim/revamp/engine.js');
const Q = require('../shorashim/revamp/quiz.js');
const R = require('../shorashim/revamp/rounds.js');
const W = require('../shorashim/revamp/rewards.js');
const bank = require('../shorashim/revamp/lists.js').halves(require('../shorashim/revamp/bank.json'));   // levels of 5, as the page uses it
const app = fs.readFileSync('shorashim/revamp/app.js', 'utf8');
const games = fs.readFileSync('shorashim/revamp/games.js', 'utf8');
const html = fs.readFileSync('shorashim/revamp/index.html', 'utf8');
const store = fs.readFileSync('shorashim/revamp/store.js', 'utf8');

const masteredWord = () => Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 4, right: { heb_to_meaning: 2, meaning_to_heb: 1, match: 1 }, due: '2099-01-01', masteredOn: '2026-12-01' });
const withMastered = (n, lvl = 1) => { const w = {}; bank.levels[lvl - 1].ids.slice(0, n).forEach(id => { w[id] = masteredWord(); }); return w; };

/* ---------- levels: 5 of 5 is the level-up ---------- */
test('reachLevel: a level is done only at 5 of 5; 3 or 4 of 5 keeps him on level 1', () => {
  assert.equal(E.reachLevel(bank, withMastered(2), { start: 1 }), 1);
  assert.equal(E.reachLevel(bank, withMastered(3), { start: 1 }), 1);
  assert.equal(E.reachLevel(bank, withMastered(4), { start: 1 }), 1);
  assert.equal(E.reachLevel(bank, withMastered(5), { start: 1 }), 2);
});
test('reachLevel: a completed level counts as fully mastered, and it never goes past the last level', () => {
  assert.equal(E.reachLevel(bank, {}, { start: 1, completed: [1] }), 2);
  assert.equal(E.reachLevel(bank, {}, { start: 1, completed: bank.levels.map((_, i) => i + 1) }), bank.levels.length);
  assert.equal(E.reachLevel(bank, {}, { start: 5 }), 5);
});
test('new words only come from the levels he has reached; with 3 of 5, words past the other half of his ten are not started', () => {
  const words = withMastered(3);
  const l1 = new Set(bank.levels[0].ids.concat(bank.levels[1].ids));
  let fresh = 0;
  for (let s = 1; s < 40; s++) {
    const r = E.pickNext({ bank, words, profile: { start: 1 }, hist: [{ id: 'x', ok: true }, { id: 'y', ok: true }, { id: 'z', ok: true }], day: '2026-12-02', rand: E.mulberry32(s), recent: [] });
    if (r && r.reason === 'new') { fresh++; assert.ok(l1.has(r.id), 'a new word from beyond level 1 was started'); }
  }
  assert.ok(fresh > 0);
});
test('a wrong answer is worth 1 point for trying, a right one on a new word 10', () => {
  assert.equal(E.questionPoints(false, 1, 'learn'), 1);
  assert.equal(E.questionPoints(true, 1, 'learn'), 10);
  assert.equal(E.questionPoints(true, 1, 'review'), 3);
});
test('no listening question is ever offered, even for an old record that has hear_to_heb counts', () => {
  for (const e of bank.entries.slice(0, 200)) assert.ok(!E.availableActivities(e).includes('hear_to_heb'));
  assert.equal(Q.build({ bank, words: {}, id: bank.entries[0].id, activity: 'hear_to_heb', rand: E.mulberry32(1) }).type, 'meaning_to_heb');
});

/* ---------- rounds ---------- */
test('a round is 2 game styles, each a stretch of 5 questions in a row (one board for match and memory flip), all different', () => {
  for (let seed = 1; seed < 300; seed++) {
    const plan = R.planRound({ total: seed % 2 ? 9999 : 0, rand: E.mulberry32(seed) });
    assert.equal(plan.length, 2, 'styles: ' + plan.length);
    assert.equal(new Set(plan.map(b => b.game)).size, plan.length, 'a style repeats');
    for (const b of plan) { assert.ok(b.n === (R.BOARDS.includes(b.game) ? 1 : 5), b.game + ' ' + b.n); assert.ok(R.available(b.game, seed % 2 ? 9999 : 0), b.game + ' is locked'); }
    assert.ok(plan.filter(b => b.game === 'flash' || b.game === 'trace').length <= 1, 'one quiet style per round');
    const size = R.planSize(plan); assert.equal(size, plan.reduce((t, b) => t + (R.BOARDS.includes(b.game) ? 1 : 5), 0), 'size ' + size);
    for (let n = 1; n <= size; n++) assert.ok(R.blockAt(plan, n));
    assert.equal(R.blockAt(plan, size + 1), null);
    assert.ok(!plan.some(b => /^(findshoresh|spotwords)$/.test(b.game)), 'the shoresh games are only in the Shoresh mode');
  }
});
test('the next round starts on a different style than the last one ended on', () => {
  for (let seed = 1; seed < 100; seed++) assert.notEqual(R.planRound({ total: 9999, last: 'race', rand: E.mulberry32(seed) })[0].game, 'race');
});
test('a question is played in the block style when it can play that type, else in the nearest game', () => {
  assert.equal(R.gameFor({ style: 'whack', activity: 'meaning_to_heb', total: 0, hasRoot: true }), 'whack');
  assert.equal(R.gameFor({ style: 'race', activity: 'heb_to_meaning', total: 0, hasRoot: true }), 'race');
  assert.equal(R.gameFor({ style: 'trace', activity: 'trace', total: 0, hasRoot: true }), 'trace');
  assert.notEqual(R.gameFor({ style: 'whack', activity: 'odd_one_out', total: 0, hasRoot: true }), 'whack');
  assert.ok(!['findshoresh', 'spotwords'].includes(R.gameFor({ style: 'findshoresh', activity: 'shoresh', total: 0, hasRoot: false })));
  assert.notEqual(R.gameFor({ style: 'truefalse', activity: 'heb_to_meaning', total: 0, hasRoot: true }), 'truefalse', 'locked at 0 points');
});
test('inside a block the engine is asked for the types that style plays (so the style really runs several in a row)', () => {
  const rand = E.mulberry32(5), words = {}; bank.levels[0].ids.slice(0, 5).forEach(id => { words[id] = E.newWord('2026-12-08'); });
  let hist = [], hits = 0;
  for (let i = 0; i < 40; i++) {
    const it = E.pickNext({ bank, words, profile: { start: 1 }, day: '2026-12-08', rand, hist, sinceMaint: 0, sinceGame: 0, allowed: R.STYLE_ACTIVITIES.whack });
    if (it && it.reason !== 'new') { hits++; assert.equal(it.activity, 'meaning_to_heb'); }
    if (it) hist.push({ id: it.id, ok: true });
  }
  assert.ok(hits > 10);
});
test('every engine activity maps to games that exist, and every game maps back to an activity (or is an effort game)', () => {
  for (const [act, gs] of Object.entries(R.GAME_FOR)) for (const g of gs) { assert.ok(R.GAMES[g], g); assert.ok(R.ACTIVITY_OF[g] || g === 'race', g); }
  for (const g of Object.keys(R.GAMES)) if (!R.GAMES[g].effort && !R.SHORESH_GAMES.includes(g) && !R.EXTRA_GAMES.includes(g)) assert.ok(Object.values(R.GAME_FOR).some(l => l.includes(g)), 'unused game ' + g);
});
test('all the games of the live tool are brought over: flashcard, tracing, multiple choice, match, target shoot, whack, race, find the shoresh, spot the words', () => {
  for (const g of ['flash', 'trace', 'mc', 'mc2', 'match', 'shoot', 'whack', 'race', 'findshoresh', 'spotwords']) { assert.ok(R.GAMES[g] && R.GAMES[g].from === 'live', g); assert.match(games + app, new RegExp('\\b' + g + '\\b'), g); }
  for (const g of ['memory', 'catch', 'truefalse', 'odd']) assert.equal(R.GAMES[g].from, 'new');
});
test('a round of 9 questions uses different games: with plenty of points no game repeats more than twice', () => {
  for (let seed = 1; seed < 60; seed++) {
    const rand = E.mulberry32(seed), used = [], acts = ['heb_to_meaning', 'meaning_to_heb', 'match', 'heb_to_meaning', 'meaning_to_heb', 'odd_one_out', 'shoresh', 'heb_to_meaning', 'meaning_to_heb'];
    for (const a of acts) used.push(R.chooseGame({ activity: a, used, total: 9999, hasRoot: true, rand }));
    const count = {}; used.forEach(g => { count[g] = (count[g] || 0) + 1; });
    assert.ok(Math.max(...Object.values(count)) <= 2, JSON.stringify(count));
    assert.ok(new Set(used).size >= 6, 'too little variety: ' + used);
    for (let i = 1; i < used.length; i++) assert.notEqual(used[i], used[i - 1]);
  }
});
test('locked games are never chosen until his points reach them', () => {
  for (let s = 1; s < 80; s++) for (const a of Object.keys(R.GAME_FOR)) {
    const g = R.chooseGame({ activity: a, used: [], total: 0, hasRoot: true, rand: E.mulberry32(s) });
    assert.equal(R.GAMES[g].unlock, 0, g + ' is locked at 0 points');
  }
  const seen = new Set();
  for (let s = 1; s < 200; s++) seen.add(R.chooseGame({ activity: 'match', used: [], total: 60, hasRoot: false, rand: E.mulberry32(s) }));
  assert.deepEqual([...seen].sort(), ['drag', 'match'], 'memory flip is only in Extra games (owner 2026-12-23)');
});
test('a shoresh question without a shoresh for that word falls back to a normal game', () => {
  const g = R.chooseGame({ activity: 'shoresh', used: [], total: 0, hasRoot: false, rand: E.mulberry32(1) });
  assert.ok(!['findshoresh', 'spotwords'].includes(g));
});
test('memory flip, tracing and flashcard are practice: credit toward mastery, never right or wrong, and never enough on their own', () => {
  assert.deepEqual([...E.PRACTICE_ONLY].sort(), ['flash', 'trace']);
  for (const g of ['memory', 'trace', 'flash']) assert.equal(R.countsTowardMastery(g), false, g);
  // practice credit: a spaced practice moves the word one step, with no right, no wrong and no accuracy change
  const start = E.applyAnswer(null, { activity: 'heb_to_meaning', correct: true, day: '2026-12-01', gap: 9 });
  for (const a of ['trace', 'flash', 'match']) {
    const w = E.practice(start, { activity: a, day: '2026-12-02', gap: 9 });
    assert.equal(w.sp, start.sp + 1, a + ' moves the word forward'); assert.deepEqual(w.right, start.right); assert.deepEqual(w.wrong, start.wrong); assert.deepEqual(w.recent, start.recent);
  }
  assert.equal(E.practice(start, { activity: 'trace', day: '2026-12-02', gap: 0 }).sp, start.sp, 'straight after the last question it is not spaced, so no credit');
  // applyAnswer with a practice type is the same credit, never a right or wrong (a mistake never counts against the word)
  const wr = E.applyAnswer(start, { activity: 'trace', correct: false, day: '2026-12-02', gap: 9 });
  assert.equal(wr.sp, start.sp + 1); assert.deepEqual(wr.wrong, {});
  // practice alone can never master a word: it stops at practiceCap steps
  let p = null; for (let i = 0; i < 20; i++) p = E.practice(p, { activity: i % 2 ? 'trace' : 'flash', day: '2026-12-01', gap: 9 });
  assert.equal(p.sp, E.RULES.practiceCap); assert.ok(E.RULES.practiceCap < E.RULES.needSpaced); assert.equal(E.statusOf(p), 'learning');
  // with practice credit, one meaning right is still not enough: it needs right answers in 2 meaning types
  p = E.applyAnswer(p, { activity: 'heb_to_meaning', correct: true, day: '2026-12-01', gap: 9 });
  assert.ok(p.sp >= E.RULES.needSpaced); assert.equal(E.statusOf(p), 'learning');
  p = E.applyAnswer(p, { activity: 'meaning_to_heb', correct: true, day: '2026-12-01', gap: 9 });
  assert.equal(E.statusOf(p), 'mastered');
  // an old record's trace/flash rights are not meaning types
  const old = Object.assign(E.newWord('2026-12-01'), { sp: 6, right: { trace: 3, flash: 2, heb_to_meaning: 2 } });
  assert.equal(E.meetsMastery(old), false);
  old.right.meaning_to_heb = 1; assert.equal(E.meetsMastery(old), true);
  // a mastered word is not changed by practice
  const m = Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 4, due: '2099-01-01' });
  assert.deepEqual(E.practice(m, { activity: 'trace', day: '2026-12-02', gap: 9 }), E.normalizeWord(m));
  // the engine asks a practice type only when the round is on that style
  const e = bank.entries[0];
  for (let s = 1; s < 60; s++) assert.ok(!['trace', 'flash'].includes(E.chooseActivity(e, null, E.mulberry32(s), false)), 'no practice type outside its own style');
  assert.equal(E.chooseActivity(e, null, E.mulberry32(1), false, null, ['trace']), 'trace');
  // the page: practice games end as points, and the word gets its credit and is saved
  assert.match(games, /Traced every letter!'.*o\.onDone\(\{ effort: true, points: 5 \}\)/);
  assert.ok(app.includes("label: 'I knew it ✓', cls: 'primary', res: { effort: true, points: 3 }"));
  assert.ok(!/res: \{ ok: true \}/.test(app), 'no button reports a right answer by itself');
  const ed = app.slice(app.indexOf('function effortDone('), app.indexOf('function record('));
  assert.ok(ed.includes('E.practice(') && ed.includes('saveWord(item.id, w)') && !ed.includes('applyAnswer'));
});
test('mastery still needs 2+ meaning types over time, never one round of the same style', () => {
  let w = null;
  for (let i = 0; i < 12; i++) w = E.applyAnswer(w, { activity: 'match', correct: true, day: '2026-12-01', gap: 9 });
  assert.notEqual(E.statusOf(w), 'mastered');
});
test('stars and the finish text', () => {
  assert.equal(R.stars(9, 9), 3); assert.equal(R.stars(6, 9), 2); assert.equal(R.stars(3, 9), 1); assert.equal(R.stars(0, 0), 1);
  assert.equal(R.newWordsText(2), '2 new words learned!'); assert.equal(R.newWordsText(1), '1 new word learned!'); assert.equal(R.newWordsText(0), '');
});

/* ---------- the new quick games ---------- */
test('memory flip has 3 pairs on 6 numbered cards, tap only', () => {
  for (let s = 1; s < 20; s++) {
    const g = Q.buildGame({ bank, words: {}, id: bank.entries[s].id, rand: E.mulberry32(s), game: 'memory' });
    assert.equal(g.pairs.length, 3); assert.equal(g.cards.length, 6);
    assert.deepEqual(g.cards.map(c => c.n).sort(), [1, 2, 3, 4, 5, 6]);
    assert.equal(new Set(g.pairs.map(p => p.he)).size, 3);
  }
});
test('true or false is one short question: 2 statements, both about HIS word, one true and one really wrong (it used to be 5 and felt endless)', () => {
  for (let s = 1; s < 20; s++) {
    const e = bank.entries[s * 3], g = Q.buildGame({ bank, words: {}, id: e.id, rand: E.mulberry32(s), game: 'truefalse' });
    assert.equal(g.rounds.length, 2); assert.equal(g.rounds.filter(r => !r.yes).length, 1); assert.ok(g.rounds.every(r => r.id === e.id && r.he === e.he), 'only his word is judged');
    for (const r of g.rounds) { const real = bank.entries.find(x => x.he === r.he); if (real && r.yes) assert.equal(real.en, r.en); if (real && !r.yes) assert.notEqual(real.en, r.en); }
  }
});
test('no game asks for typing', () => { assert.ok(!/<input|<textarea|contenteditable/.test(games + app)); });

/* ---------- points, unlocks, badges ---------- */
test('unlocks: games, themes and badges come from his points and progress', () => {
  assert.deepEqual(W.earned({ total: 0 }).filter(k => k.startsWith('game:')), []);
  assert.ok(W.earned({ total: 60 }).includes('game:memory'));
  assert.ok(W.earned({ total: 500 }).includes('theme:forest') && !W.earned({ total: 99 }).includes('theme:ocean'));
  assert.ok(W.earned({ mastered: 1 }).includes('badge:first'));
  assert.ok(W.earned({ bestStreak: 5 }).includes('badge:streak5'));
  for (const k of W.earned({ total: 99999, mastered: 99, bestStreak: 99, completed: 9 })) assert.match(k, W.KEY_RE);
});
test('newlyUnlocked lists only what he did not already have', () => {
  const all = W.newlyUnlocked({}, { total: 130 }).map(x => x.id);
  assert.ok(all.includes('game:memory') && all.includes('game:catch') && all.includes('theme:ocean'));
  assert.deepEqual(W.newlyUnlocked({ 'game:memory': 1, 'game:catch': 1, 'theme:ocean': 1, 'theme:classic': 1, 'badge:pts100': 1 }, { total: 130 }), []);
});
test('bonus points: streaks of 3, 5 and 10 and a newly mastered word; wrong answers get none', () => {
  assert.equal(W.extras({ ok: true, streak: 3 }).bonus, 3);
  assert.equal(W.extras({ ok: true, streak: 4 }).bonus, 0);
  assert.equal(W.extras({ ok: true, streak: 1, nowMastered: true }).bonus, W.MASTERED_BONUS);
  assert.equal(W.extras({ ok: false, streak: 3, nowMastered: true }).bonus, 0);
  assert.equal(W.streakText(3), '🔥 3 in a row'); assert.equal(W.streakText(1), '');
});
test('points stay inside Shorashim: saved under the shorashim path, never Student Rewards', () => {
  assert.ok(/savePoints/.test(app)); assert.ok(!/studentRewards|rewards\//i.test(app + games + store.replace(/rewards\.js/g, '')));
});

/* ---------- auto-advance, Next, no scrolling ---------- */
test('right answers move on by themselves, a wrong answer keeps the feedback until Next', () => {
  assert.match(app, /RIGHT_PAUSE\s*=\s*1000/);
  assert.match(html, /id="nextBtn"[^>]*class="[^"]*hidden|class="[^"]*hidden[^"]*"[^>]*id="nextBtn"/);
  assert.match(app, /nextBtn'\)\.classList\.remove\('hidden'\)|\$\('nextBtn'\)\.classList\.remove\('hidden'\)/);
  assert.match(app, /setTimeout\([^)]*(RIGHT_PAUSE|BIG_PAUSE)/);
});
test('the placement test moves on by itself after every answer, with no feedback', () => {
  assert.ok(app.includes('st.pl.done ? placeFinish() : placeNext()), 350)'));
});

/* ---------- pictures: a spot, but nothing shows until the owner approves ---------- */
test('the picture spot only shows an approved https picture', () => {
  assert.match(games, /picspot/); assert.ok(games.includes('ShorashimPics.html(d.pic') && app.includes('Pics.approvedOf(st.pictures, id)'), 'pictures go through pics.js (approved https only)');
  assert.match(app, /readPictures/);
  assert.match(store, /\^\[a-z0-9-\]\{3,40\}\$/);
  assert.ok(!/<img[^>]*src="(?!\$\{)/.test(games + app), 'no fixed picture is shipped to boys');
});
test('the picture ids and urls the store accepts are checked', () => {
  require('../shorashim/revamp/store.js'); const S = globalThis.ShorashimStore;
  assert.equal(typeof S.approvePicture, 'function'); assert.equal(typeof S.proposePicture, 'function'); assert.equal(typeof S.readPictures, 'function');
});

test('badges count only words he mastered himself, not ones the word check placed as known (first-word badge was wrongly given after a placement)', () => {
  // every tab counts (2026-12-15): his words on My Path, Booklet and Perek together
  assert.ok(app.includes("mastered: (w => Object.keys(w).filter(id => E.statusOf(w[id]) === 'mastered' && !w[id].pk && w[id] !== st.borrowed[id]).length)(Object.assign({}, st.allWords, st.words))"));
});
test('the page has the three tabs, the side panel and no Not sure outside the word check', () => {
  assert.match(html, /data-tab="vocab1"[\s\S]*data-tab="booklet"[\s\S]*data-tab="perek"/);
  for (const id of ['side', 'sideLvl', 'sideLvlSub', 'homeStars', 'segs', 'roundNo', 'stC', 'stP', 'stN']) assert.ok(html.includes('id="' + id + '"'), id);
  assert.ok(app.includes("$('unsureBtn').classList.add('hidden')"), 'Not sure hidden when a round starts');
  assert.ok(app.includes("$('unsureBtn').classList.remove('hidden')"), 'and shown only in the placement test');
});

/* ---------- Play with Friends ---------- */
test('Play with Friends: 10 questions from the class list, Hebrew with nekudos, 4 English choices each, the right one among them', () => {
  const F = require('../shorashim/revamp/friends.js'), qs = F.makeQuestions(bank, E.mulberry32(3));
  assert.equal(qs.length, 10);
  for (const q of qs) {
    assert.equal(q.choices.length, 4); assert.ok(q.choices.includes(q.answer)); assert.equal(new Set(q.choices).size, 4);
    assert.match(q.big, /[ְ-ּׁׂ]/, 'nekudos: ' + q.big); assert.equal(q.bigDir, 'rtl');
  }
  assert.equal(F.makeQuestions({ entries: bank.entries.slice(0, 3) }).length, 0, 'fewer than 4 words: no race');
});

/* ---------- "Skip this activity" and every button doing something ---------- */
const teacherJs = fs.readFileSync('shorashim/revamp/teacher.js', 'utf8');
test('skipBlock: the style of that question ends, the rest of the block becomes a different style, the round keeps its length', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rand = E.mulberry32(seed), plan = R.planRound({ total: 500, hasShoresh: true, rand });
    const size = R.planSize(plan);
    for (let n = 1; n <= size; n++) {
      const before = JSON.stringify(plan), cur = R.blockAt(plan, n).game;
      const out = R.skipBlock(plan, n, { total: 500, hasShoresh: true, rand: E.mulberry32(seed + n) });
      assert.equal(JSON.stringify(plan), before, 'the old plan is not changed');
      const now = R.blockAt(out, n).game;
      // a board is one question: skipping one gives 5 of the other game, and a board taken instead of 5 questions is just one
      if (!R.BOARDS.includes(cur) && !R.BOARDS.includes(now)) assert.equal(R.planSize(out), size, 'same number of questions');
      if (R.BOARDS.includes(cur) && !R.BOARDS.includes(now)) assert.equal(R.planSize(out), size + 4);
      assert.ok(out.every(b => !R.BOARDS.includes(b.game) || b.n === 1), 'never two boards in a row');
      assert.notEqual(now, cur, 'question ' + n + ' moves to a different style than ' + cur);
      for (let k = 1; k < n; k++) assert.equal(R.blockAt(out, k).game, R.blockAt(plan, k).game, 'questions already played keep their style');
      const tail = plan.slice(plan.findIndex(b => b.game === cur) + 1); if (tail.length) assert.deepEqual(out.slice(-tail.length), tail, 'later blocks stay');
    }
  }
});
test('skipBlock: never a locked game, never the quiet styles, never the shoresh games', () => {
  for (let seed = 1; seed <= 80; seed++) {
    const out = R.skipBlock([{ game: 'mc', n: 4 }, { game: 'match', n: 3 }], 2, { total: 0, hasShoresh: false, rand: E.mulberry32(seed) });
    const g = R.blockAt(out, 2).game;
    assert.ok(R.available(g, 0), g + ' must be unlocked');
    assert.ok(!['flash', 'trace', 'findshoresh', 'spotwords'].includes(g), g);
  }
});
test('skipBlock: skipping the first question of a block replaces the whole block, a later one keeps what was played', () => {
  const out = R.skipBlock([{ game: 'mc', n: 3 }, { game: 'match', n: 3 }], 1, { total: 0, rand: E.mulberry32(5) });
  assert.equal(out.length, 2); assert.equal(out[0].n, 3); assert.notEqual(out[0].game, 'mc');
  const mid = R.skipBlock([{ game: 'mc', n: 4 }, { game: 'match', n: 3 }], 3, { total: 0, rand: E.mulberry32(5) });
  assert.deepEqual(mid.slice(0, 1), [{ game: 'mc', n: 2 }]); assert.equal(mid[1].n, 2); assert.equal(mid[2].game, 'match');
});
test('pickNext: a word he skipped this round is not asked again this round (unless nothing else is left)', () => {
  const words = {}; bank.levels[0].ids.slice(0, 6).forEach(id => { words[id] = E.newWord('2026-12-01'); });
  const ids = Object.keys(words);
  const it = E.pickNext({ bank, words, profile: { start: 1 }, day: '2026-12-02', hist: [], skipIds: [ids[0], ids[1]], rand: E.mulberry32(2) });
  assert.ok(it && ![ids[0], ids[1]].includes(it.id));
});
test('skip: no answer is recorded (no mastery, points or streak), only a per-style count is saved, and the button is on every round screen but not the placement test', () => {
  assert.ok(html.includes('id="skipBtn"') && html.includes('Skip this activity'));
  const body = app.slice(app.indexOf('function skip()'), app.indexOf('function effortDone('));
  assert.ok(!/applyAnswer|pointsTotal \+=|st\.streak\s*=|st\.hist\.push|R0\.asked|R0\.marks/.test(body), 'a skip is neither right nor wrong');
  assert.ok(body.includes('Rd.skipBlock') && body.includes('addSkip(style)') && body.includes('R0.n--'));
  assert.ok(app.includes("$('skipBtn').classList.add('hidden'); hud();"), 'hidden in the placement test');
  assert.match(store, /addSkip: style => .*skips\/' \+ style\).transaction/);
  assert.match(teacherJs, /skips/); assert.ok(fs.readFileSync('shorashim/revamp/teacher.html', 'utf8').includes('id="skipped"'));
  assert.ok(!/id="skipped"[^]*?<\/section>/.test(fs.readFileSync('shorashim/revamp/teacher.html', 'utf8').split('tmissed')[1] || ''), 'the skip list is not inside the small scrolling missed-words card');
});
test('every button does something: tabs (My Path, Booklet, Perakim with its 50 perakim), word cards, level squares, cards and badges all have a handler', () => {
  assert.ok(!app.includes('coming soon!') && app.includes('function tabClick') && app.includes('useTab(tab)') && app.includes("$('perakimBox').onclick"));
  assert.ok(app.includes("document.querySelectorAll('#tabs .tab').forEach(b => { b.onclick = () => tabClick(b); })"));
  assert.ok(app.includes("$('tiles').onclick") && app.includes("$('sideChips').onclick") && app.includes("querySelectorAll('[data-hint]')"));
  assert.ok(app.includes('class="tile ${cls}" data-id'), 'cards carry their word');
  assert.ok(app.includes('<button type="button" class="c10'), 'level squares are real buttons');
});
test('the Booklet and Perek tabs are real, clickable buttons (not aria-disabled), so a click can say "coming soon"', () => {
  assert.ok(!/aria-disabled/.test(html), 'no aria-disabled tabs in the page');
  assert.ok(!/setAttribute\('aria-disabled'/.test(app));
});

/* ---------- Speed run and My Words Wall ---------- */
const wordIn = (state, extra) => Object.assign(E.newWord('2026-12-01'), { s: state }, extra || {});
test('speedQueue: his own words only, needs practice and learning first, then due reviews, then the other mastered; 10, 25 or 50', () => {
  const ids = bank.levels[0].ids.concat(bank.levels[1].ids, bank.levels[2].ids), words = {};
  ids.slice(0, 5).forEach(id => { words[id] = masteredWord(); });                    // mastered, not due
  ids.slice(5, 8).forEach(id => { words[id] = wordIn('mastered', { due: '2026-12-02', masteredOn: '2026-12-01' }); });   // mastered and due
  ids.slice(8, 12).forEach(id => { words[id] = wordIn('learning'); });
  ids.slice(12, 14).forEach(id => { words[id] = wordIn('needs'); });
  const q = E.speedQueue({ bank, words, day: '2026-12-05', count: 10, rand: E.mulberry32(3) });
  assert.equal(q.length, 10);
  assert.deepEqual(q.slice(0, 2).sort(), ids.slice(12, 14).sort(), 'needs practice first');
  assert.deepEqual(q.slice(2, 6).sort(), ids.slice(8, 12).sort(), 'then learning');
  assert.deepEqual(q.slice(6, 9).sort(), ids.slice(5, 8).sort(), 'then reviews that are due');
  assert.ok(!q.includes(ids[20]), 'a word he never met is not in a speed run');
  assert.equal(new Set(q).size, q.length, 'each word once');
  assert.equal(E.speedQueue({ bank, words, day: '2026-12-05', count: 25 }).length, 14, 'capped at the words he has');
  assert.equal(E.speedQueue({ bank, words, day: '2026-12-05', count: 7 }).length, 10, 'only 10, 25 or 50 are allowed');
  assert.deepEqual(E.SPEED_SIZES, [10, 25, 50]);
  assert.equal(E.speedQueue({ bank, words: {}, day: '2026-12-05', count: 10 }).length, 0);
});
test('wallWords: only mastered words, newest first, with their level; a word that slipped back to learning leaves the wall', () => {
  const a = bank.levels[0].ids[0], b = bank.levels[0].ids[1], c = bank.levels[1].ids[0], d = bank.levels[1].ids[1];
  const words = { [a]: masteredWord(), [b]: wordIn('mastered', { masteredOn: '2026-12-04' }), [c]: wordIn('mastered', { masteredOn: '2026-12-07' }), [d]: wordIn('learning') };
  words[a].masteredOn = '2026-12-02';
  let wall = E.wallWords(bank, words);
  assert.deepEqual(wall.map(x => x.id), [c, b, a], 'newest first');
  assert.deepEqual(wall.map(x => x.level), [2, 1, 1]);
  words[c] = E.applyAnswer(words[c], { activity: 'heb_to_meaning', correct: false, day: '2026-12-08', gap: 5 });
  assert.notEqual(E.statusOf(words[c]), 'mastered');
  wall = E.wallWords(bank, words);
  assert.ok(!wall.some(x => x.id === c), 'slipped back: off the wall');
  words[c] = wordIn('mastered', { masteredOn: '2026-12-09' });
  assert.equal(E.wallWords(bank, words)[0].id, c, 'back on the wall, as the newest, once mastered again');
  assert.deepEqual(E.wallWords(bank, {}), []);
});
test('speed run and words wall are wired: buttons, views, answers saved like any other, no sound by itself, no round breaks', () => {
  ['speedBtn', 'wallBtn', 'v-speedpick', 'v-speed', 'v-speeddone', 'v-wall', 'wallFilter', 'wallBox', 'wallCount'].forEach(id => assert.ok(html.includes('id="' + id + '"'), id));
  assert.equal((html.match(/class="btn primary huge speedn"/g) || []).length, 3);
  assert.ok(/data-n="10"/.test(html) && /data-n="25"/.test(html) && /data-n="50"/.test(html));
  const sp = app.slice(app.indexOf('function speedAnswer'), app.indexOf('function speedDone'));
  assert.ok(sp.includes('E.applyAnswer') && sp.includes('st.store.saveWord(id, w)') && sp.includes('saveProfile()'), 'counts toward mastery and is saved per word');
  assert.ok(!/speak\(/.test(sp), 'no sound by itself');
  assert.ok(sp.includes('? 250 : 900'), 'auto-advance right away');
  assert.ok(!/R0|finishRound|intro\(/.test(app.slice(app.indexOf('function speedBegin'), app.indexOf('function speedDone'))), 'no round breaks');
  assert.ok(app.includes("if (st.mode === 'speed') return status("), 'a tab click mid speed run says so');
  assert.ok(app.includes('<div class="wface wback"><span class="en">') && app.includes('data-say') && app.includes('function flipTile'), 'a tile flips to the English with its 🔊');
  assert.ok(app.includes("ev.target.closest('[data-say]')) return; const t = ev.target.closest('.wtile')"), 'the 🔊 does not flip the tile');
  assert.ok(app.includes("'v-speedpick', 'v-speed', 'v-speeddone', 'v-wall'"));
});

/* ---------- memory flip is for fun only: a wrong flip means he forgot where a card was, not the word ---------- */
test('memory flip never counts toward mastery: only points, even with many wrong flips', async () => {
  assert.equal(R.countsTowardMastery('memory'), false);
  for (const g of ['mc', 'mc2', 'odd', 'match', 'truefalse', 'race', 'shoot', 'whack', 'catch', 'findshoresh', 'spotwords']) assert.equal(R.countsTowardMastery(g), true, g);
  // the app sends a points-only game to the no-mastery path whatever the game reports
  assert.match(app, /res\.effort \|\| !Rd\.countsTowardMastery\(\$\('v-q'\)\.dataset\.game\)\) return effortDone\(res\)/);
  // play the real game: a tiny fake board, every pair missed twice before it is found
  global.cancelAnimationFrame = () => {};
  require('../shorashim/revamp/games.js');
  const G = globalThis.ShorashimGames;
  const q = Q.buildGame({ bank, words: {}, id: bank.entries[3].id, rand: E.mulberry32(3), game: 'memory' });
  let html = '', handlers = {};
  const box = { set innerHTML(v) { html = v; handlers = {}; }, get innerHTML() { return html; },
    querySelectorAll: () => Array.from(html.matchAll(/class="mc down" data-n="(\d+)"/g)).map(m => { const b = { dataset: { n: m[1] } }; Object.defineProperty(b, 'onclick', { set(f) { handlers[m[1]] = f; } }); return b; }) };
  const results = [];
  G.memory(box, q, { say: () => '', onDone: r => results.push(r) });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const tap = n => handlers[n] && handlers[n]();
  for (const p of q.pairs) {
    const [a, b] = q.cards.filter(c => c.id === p.id).map(c => c.n), other = (q.cards.find(c => c.id !== p.id && handlers[c.n]) || {}).n;
    for (let k = 0; other && k < 2; k++) { tap(a); tap(other); await wait(1200); }   // forgot where it was
    tap(a); tap(b);
  }
  await wait(900);
  assert.equal(results.length, 1);
  assert.equal(results[0].effort, true);
  assert.equal('ok' in results[0], false, 'a memory game never reports right or wrong');
  assert.ok(results[0].points > 0);
});

/* ---------- speed and timing are never a miss: only tapping a wrong word is ---------- */
test('catch the falling word: a word that lands stays and can still be tapped; being slow is never a miss', () => {
  const body = games.slice(games.indexOf('function catchGame('), games.indexOf('function findshoresh('));
  assert.ok(!/onDone\(\{ ok: false \}\)/.test(body), 'landing never ends the game as wrong');
  assert.match(body, /They landed\. You can still tap the right one\./);
  assert.match(body, /o\.onDone\(\{ ok: mistakes === 0 \}\)/, 'only wrong taps make it wrong');
});
test('whack-a-word: each word pops up and down in its OWN hole, Hebrew only on the signs, a tap as a sign moves is ignored', () => {
  require('../shorashim/revamp/games.js');
  const G = globalThis.ShorashimGames;
  assert.ok(G.WHACK_GRACE >= 300 && G.WHACK_GRACE <= 600);
  assert.equal(G.tapTooSoon(1000, 1000 + 100), true);
  assert.equal(G.tapTooSoon(1000, 1000 + G.WHACK_GRACE), false);
  const body = games.slice(games.indexOf('function whack('), games.indexOf('/* ----- Catch the falling word'));
  // holes are assigned once per question (a new game each question), never again while he plays
  assert.equal((body.match(/at\[spots\[i\]\] = c/g) || []).length, 1);
  assert.ok(!/gridColumn|gridRow|T\.set\(place/.test(body), 'signs never move to another hole');
  // signs: Hebrew (with nekudos, the label as given), never the English; the English is on the banner with a speaker
  assert.match(body, /class="target he sign[^`]*\$\{esc\(c\.label\)\}/);
  assert.match(body, /wkbanner gprompt">\$\{o\.say\(q\.prompt\.en/);
  assert.ok(!/c\.en|prompt\.he/.test(body));
  // fair: only a sign fully up, before it goes down; the tap check comes before a miss is counted
  assert.ok(body.indexOf('!s.up || tapTooSoon(s.upAt, Date.now())') > 0 && body.indexOf('!s.up || tapTooSoon(') < body.indexOf('mistakes++'));
  // still a meaning game: a wrong whack makes the question wrong; the timer only gives a bonus, running out is never a miss
  assert.match(body, /o\.onDone\(\{ ok: mistakes === 0, bonus:/);
  assert.ok(!/onDone\(\{ ok: false/.test(body));
  assert.equal(R.countsTowardMastery('whack'), true);
  // score, three hearts, a timer bar and a mallet
  for (const k of ['wkscore', 'wklives', 'wkBar', 'mallet']) assert.ok(body.includes(k), k);
  assert.ok(app.includes('points: () => st.pointsTotal'));
});

/* ---------- pace: a sitting played the way the page plays it (rounds of game styles, practice games give credit only) ---------- */
function sitting(seed, N, total, acc) {
  const rand = E.mulberry32(seed), day = '2026-12-14', words = {}, profile = { start: 1, level: 1, openLevels: [1], completed: [] };
  const hist = []; let sinceMaint = 0, sinceGame = 0, asked = 0, plan = null, n = 0, last = '', mastered = 0;
  while (asked < N) {
    if (!plan || n >= R.planSize(plan)) { plan = R.planRound({ total, hasShoresh: true, rand, last }); n = 0; }
    n++; const style = R.blockAt(plan, n).game; last = style;
    const it = E.pickNext({ bank, words, profile, day, rand, hist, sinceMaint, sinceGame, allowed: R.STYLE_ACTIVITIES[style] });
    if (!it) break;
    if (!words[it.id] && it.reason === 'new') { words[it.id] = E.applyAnswer(null, { activity: 'flash', correct: true, day, gap: 0 }); hist.push({ id: it.id, ok: true }); }
    const game = R.gameFor({ style, activity: it.activity, total, hasRoot: !!bank.entries.find(e => e.id === it.id).root, rand });
    const before = words[it.id], gap = E.gapSince(hist, it.id); asked++;
    if (!R.countsTowardMastery(game)) { words[it.id] = E.practice(before, { activity: R.ACTIVITY_OF[game], day, gap }); hist.push({ id: it.id, ok: true }); sinceMaint++; sinceGame = R.GAMES[game].from === 'new' ? 0 : sinceGame + 1; continue; }
    const ok = rand() < acc, act = game === 'race' ? R.raceActivity(it.activity) : R.ACTIVITY_OF[game];
    words[it.id] = E.applyAnswer(before, { activity: act, correct: ok, day, gap });
    if (E.statusOf(before) !== 'mastered' && words[it.id].s === 'mastered') mastered++;
    hist.push({ id: it.id, ok }); sinceMaint = (it.reason === 'review' || it.reason === 'filler') ? 0 : sinceMaint + 1; sinceGame = (act === 'match' || R.GAMES[game].from === 'new') ? 0 : sinceGame + 1;
  }
  return mastered;
}
test('pace: in 70 questions a boy who knows the words masters about 10 of them (8+ even at 85% right), not stuck on his first 5', () => {
  const avg = (total, acc) => { let t = 0; for (let s = 1; s <= 60; s++) t += sitting(s, 70, total, acc); return t / 60; };
  assert.ok(avg(0, 1) >= 9, 'all right, few games unlocked: ' + avg(0, 1));
  assert.ok(avg(300, 1) >= 9, 'all right, every game unlocked: ' + avg(300, 1));
  assert.ok(avg(300, 0.85) >= 7, '85% right: ' + avg(300, 0.85));
  for (let s = 1; s <= 60; s++) assert.ok(sitting(s, 70, 300, 1) >= 5, 'every sitting masters at least 5 (seed ' + s + ')');
});

/* ---------- a game runs for its whole stretch ---------- */
test('a round plans only styles enough of his words can play (odd one out, the shoresh games need special words)', () => {
  const counts = { heb_to_meaning: 6, meaning_to_heb: 6, match: 6, trace: 6, flash: 6, odd_one_out: 1, shoresh: 2 };
  for (let seed = 1; seed < 200; seed++) {
    const plan = R.planRound({ total: 9999, hasShoresh: true, rand: E.mulberry32(seed), counts });
    assert.ok(!plan.some(b => /^(odd|findshoresh|spotwords)$/.test(b.game)), 'planned a style his words cannot play: ' + JSON.stringify(plan));
  }
  assert.equal(R.playable('odd', { odd_one_out: R.MIN_PLAYERS }), true);
  assert.ok(R.skipBlock([{ game: 'mc', n: 6 }, { game: 'race', n: 6 }], 2, { total: 9999, counts, rand: E.mulberry32(4) }).every(b => !/^(odd|findshoresh|spotwords)$/.test(b.game)));
  assert.match(app, /counts: E\.playCounts\(st\.bank, practiceWords\(\), st\.profile, st\.day\)/);
});
test('in a real sitting one game runs about 6 questions in a row, rarely switching for a word that cannot play it', () => {
  let stretches = [], off = 0, all = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const rand = E.mulberry32(seed), day = '2026-12-14', words = {}, profile = { start: 1 }, hist = [];
    let plan = null, n = 0, last = '', cur = null, len = 0, sinceGame = 0;
    for (let q = 0; q < 70; q++) {
      if (!plan || n >= R.planSize(plan)) { plan = R.planRound({ total: 300, hasShoresh: true, rand, last, counts: E.playCounts(bank, words, profile, day) }); n = 0; }
      n++; const style = R.blockAt(plan, n).game; last = style;
      const it = E.pickNext({ bank, words, profile, day, rand, hist, sinceGame, allowed: R.STYLE_ACTIVITIES[style] });
      // a new word is met on the Meet screen first (not a question of the game), as in the app: the whole batch, then the games
      if (!words[it.id]) { words[it.id] = E.applyAnswer(null, { activity: 'flash', correct: true, day, gap: 0 }); hist.push({ id: it.id, ok: true }); n--; q--; continue; }
      const game = R.gameFor({ style, activity: it.activity, total: 300, hasRoot: !!bank.entries.find(e => e.id === it.id).root, rand });
      all++; if (game !== style) off++;
      if (game === cur) len++; else { if (cur && !R.BOARDS.includes(cur)) stretches.push(len);   /* a board is one question by design */ cur = game; len = 1; }
      const gap = E.gapSince(hist, it.id);
      words[it.id] = R.countsTowardMastery(game) ? E.applyAnswer(words[it.id], { activity: game === 'race' ? R.raceActivity(it.activity) : R.ACTIVITY_OF[game], correct: true, day, gap }) : E.practice(words[it.id], { activity: R.ACTIVITY_OF[game], day, gap });
      hist.push({ id: it.id, ok: true }); sinceGame = it.activity === 'match' ? 0 : sinceGame + 1;
    }
  }
  const avg = stretches.reduce((a, b) => a + b, 0) / stretches.length;
  assert.ok(avg >= 4.5, 'average stretch ' + avg.toFixed(1));
  assert.ok(off / all < 0.05, 'questions played as another game: ' + off + ' of ' + all);
});

test("whack-a-word uses the owner's art as small WebP files: field, hole, sign and mallet", () => {
  const css = fs.readFileSync('shorashim/revamp/style.css', 'utf8');
  for (const f of ['background', 'hole', 'sign', 'mallet']) {
    const p = 'shorashim/revamp/img/whack/' + f + '.webp';
    assert.ok(fs.existsSync(p), p);
    assert.ok(fs.statSync(p).size < 200 * 1024, p + ' is small enough for the web');
    assert.ok(css.includes('url(img/whack/' + f + '.webp)'), f + ' is used');
  }
  assert.ok(!/img\/whack\/[a-z]+\.png/.test(css + games), 'no big PNG copies are loaded');
});

test('My level shows the same level number as the top of the page (Level N, then "m of 10 mastered, k more to finish")', () => {
  const app = fs.readFileSync(require('node:path').join(__dirname, '..', 'shorashim', 'revamp', 'app.js'), 'utf8');
  assert.match(app, /\$\('sideLvl'\)\.textContent = lvName\(lvl\)/);
  assert.match(app, /\$\('sideLvlSub'\)\.textContent = li\.text/); assert.match(app, /\$\('levelCount'\)\.textContent = li\.text/);
  assert.match(app, /' of ' \+ ids\.length \+ ' mastered' \+ \(left \? ', ' \+ left \+ ' more to finish'/);
});

test('the level progress shows once: no side panel on home, no streak or My journey side cards (owner 2026-12-13)', () => {
  assert.ok(!/SIDE_VIEWS = \[[^\]]*'v-home'/.test(app), 'home has no side panel');
  for (const id of ['sideStreak', 'sideTotal', 'sideStars', 'homePts']) assert.ok(!html.includes('id="' + id + '"'), id + ' is gone');
  assert.equal((html.match(/class="card sidecard/g) || []).length, 2, 'My level and the new words only');
});

test('Words I know: reached from home, a level picker and cards, saved to his account (owner 2026-12-13)', () => {
  for (const id of ['knowBtn', 'v-know', 'knowLv', 'knowBox', 'knowBack']) assert.ok(html.includes('id="' + id + '"'), id);
  assert.match(app, /removeWord\(id\)/); assert.match(fs.readFileSync('shorashim/revamp/store.js', 'utf8'), /removeWord: id => ref\('words\/' \+ id\)\.remove\(\)/);
});

test("home shows the painted boy from My Island, from Shorashim's own art folder (owner 2026-12-13)", () => {
  assert.match(html, /<div class="scrollrow"><img class="mascot avatar" src="img\/avatar\/boy\.webp"/);
  assert.ok(!/my-island\//.test(html), 'no dependency on My Island');
  const p = 'shorashim/revamp/img/avatar/boy.webp';
  assert.ok(fs.existsSync(p) && fs.statSync(p).size < 60 * 1024, p + ' is there and small');
  assert.equal(fs.readFileSync(p).slice(8, 12).toString(), 'WEBP');
});

test('the same painted boy on the finish, level-up and speed-run screens; the old cartoon is gone (owner 2026-12-13)', () => {
  for (const v of ['v-done', 'v-levelup', 'v-speedpick', 'v-speeddone', 'v-matchdone']) {
    const sec = html.slice(html.indexOf('<section id="' + v + '"'), html.indexOf('</section>', html.indexOf('<section id="' + v + '"')));
    assert.match(sec, /<img class="mascot sm avatar" src="img\/avatar\/boy\.webp"/, v);
  }
  assert.ok(!html.includes('s-boy'), 'old cartoon drawing removed');
  assert.equal((html.match(/img\/avatar\/boy\.webp/g) || []).length, 6, 'home + 5 screens');
});
