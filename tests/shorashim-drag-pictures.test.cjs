'use strict';
/* Owner 2026-12-23: tracing and memory flip are extra games only; drag and drop; the picture helps while a word is new; say it 3 times. */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const E = require('../shorashim/revamp/engine.js'), Q = require('../shorashim/revamp/quiz.js'), R = require('../shorashim/revamp/rounds.js');
const read = f => fs.readFileSync('shorashim/revamp/' + f, 'utf8').replace(/\r\n/g, '\n'), app = read('app.js'), html = read('index.html');
const makeBank = () => { const entries = [], levels = []; for (let i = 0; i < 60; i++) entries.push({ id: 'w' + i, he: 'מ' + String.fromCharCode(0x5d0 + i % 22) + String.fromCharCode(0x5d0 + Math.floor(i / 22)), en: 'meaning' + i, level: Math.floor(i / 5) + 1 }); for (let n = 1; n <= 12; n++) levels.push({ n, ids: entries.filter(e => e.level === n).map(e => e.id) }); return { entries, levels }; };
const DAY = '2026-12-23', word = o => Object.assign(E.newWord(DAY), o);

test('tracing and memory flip never come up by themselves: not in a round, not after a skip, not for any question type', () => {
  assert.deepEqual([...R.EXTRA_GAMES].sort(), ['memory', 'trace']);
  const counts = { heb_to_meaning: 9, meaning_to_heb: 9, match: 9, odd_one_out: 9, trace: 9, flash: 9 }, seen = new Set();
  for (let s = 1; s < 600; s++) {
    const rand = E.mulberry32(s), plan = R.planRound({ total: 9999, rand, counts }); plan.forEach(b => seen.add(b.game));
    R.skipBlock(plan, 1, { total: 9999, rand, counts }).forEach(b => seen.add(b.game));
    for (const a of ['heb_to_meaning', 'meaning_to_heb', 'match', 'odd_one_out', 'flash']) seen.add(R.gameFor({ style: 'mc', activity: a, total: 9999, rand }));
  }
  assert.ok(!seen.has('trace') && !seen.has('memory'), [...seen].join()); assert.ok(seen.has('drag') && seen.has('match'));
});
test('a word that was waiting on tracing or memory flip is still mastered on the path', () => {
  for (const last of ['trace', 'match', 'flash']) for (let s = 1; s < 25; s++) {
    const bank = makeBank(), rand = E.mulberry32(s), words = {}; bank.levels[0].ids.forEach(id => { words[id] = word({ sp: 2, right: { trace: 2 }, lastAct: last }); });
    const hist = []; let plan = R.planRound({ total: 9999, rand }), n = 0;
    for (let i = 0; i < 80 && bank.levels[0].ids.some(id => words[id].s !== 'mastered'); i++) {
      n++; let b = R.blockAt(plan, n); if (!b) { plan = R.planRound({ total: 9999, rand }); n = 1; b = plan[0]; }
      const it = E.pickNext({ bank, words, profile: { start: 1 }, day: DAY, rand, hist, sinceMaint: 0, sinceGame: 0, allowed: R.STYLE_ACTIVITIES[b.game] });
      assert.notEqual(it.activity, 'trace'); words[it.id] = E.applyAnswer(words[it.id] || null, { activity: it.activity, correct: true, day: DAY, gap: E.gapSince(hist, it.id) }); hist.push({ id: it.id, ok: true });
    }
    assert.ok(bank.levels[0].ids.every(id => words[id].s === 'mastered'), last + ' ' + s);
  }
});
test('extra games use words he already met: 5 tracings or 3 memory boards, and nothing when he has none', () => {
  assert.equal(R.planExtra('trace', ['a', 'b', 'c', 'd', 'e', 'f']).length, 5); assert.equal(R.planExtra('memory', ['a', 'b', 'c', 'd']).length, 3); assert.deepEqual(R.planExtra('trace', []), []); assert.deepEqual(R.planExtra('mc', ['a']), []);
  assert.ok(R.planExtra('memory', ['a']).every(x => R.gameFor({ style: x.game, activity: x.activity, total: 60 }) === 'memory'));
  assert.match(html, /id="extraBtn"/); for (const g of R.EXTRA_GAMES) assert.match(html, new RegExp('data-g="' + g + '"'));
});
test('a word is never mastered on a question that showed its picture, and a miss without it brings it back', () => {
  let hidden = 0, back = 0, mastered = 0;
  for (let s = 1; s < 400; s++) {
    const rand = E.mulberry32(s), acts = ['heb_to_meaning', 'meaning_to_heb', 'match', 'odd_one_out', 'trace', 'flash']; let w = null;
    for (let i = 0; i < 40; i++) {
      const activity = acts[Math.floor(rand() * acts.length)], gap = Math.floor(rand() * 6), correct = rand() < 0.7, pic = E.needsPicture(w, activity, gap), next = E.applyAnswer(w, { activity, correct, day: DAY, gap });
      if (E.statusOf(w) !== 'mastered' && E.statusOf(next) === 'mastered') { assert.equal(pic, false, 'mastered with its picture showing'); mastered++; }
      if (!pic && E.statusOf(w) !== 'mastered' && !correct && !['trace', 'flash'].includes(activity)) { hidden++; for (const a of acts) assert.equal(E.needsPicture(next, a, 9), true, 'the picture is back after a miss'); back++; }
      w = next;
    }
  }
  assert.ok(mastered > 200 && hidden > 20 && back === hidden);
  assert.equal(E.needsPicture(null, 'match', 9), true); assert.equal(E.needsPicture(word({ s: 'mastered' }), 'match', 9), false);
});
test('drag and drop: 5 words, words he is learning and words to review, one right place each', () => {
  const bank = makeBank(), words = {}; bank.entries.slice(0, 6).forEach(e => { words[e.id] = word({ sp: 1 }); }); bank.entries.slice(6, 20).forEach(e => { words[e.id] = word({ s: 'mastered', due: '2026-12-20' }); });
  for (let s = 1; s < 200; s++) {
    const q = Q.buildDrag({ bank, words, id: 'w0', day: DAY, rand: E.mulberry32(s) }), ids = q.pairs.map(p => p.id);
    assert.equal(ids.length, 5); assert.equal(new Set(ids).size, 5); assert.equal(q.target, 'w0'); assert.ok(ids.includes('w0'));
    const learning = ids.filter(id => words[id] && words[id].s !== 'mastered').length; assert.equal(learning, 3); assert.equal(ids.filter(id => words[id].s === 'mastered').length, 2);
    assert.deepEqual([...q.hebOrder].sort(), [...ids].sort()); assert.deepEqual([...q.enOrder].sort(), [...ids].sort());
    for (const a of q.pairs) for (const b of q.pairs) if (a !== b) assert.ok(!Q.sameMeaning(a.en, b.en));
  }
  assert.equal(Q.buildDrag({ bank, words: {}, id: 'w0', day: DAY, rand: E.mulberry32(1) }).pairs.length, 5, 'a boy with no other words yet gets words of his level');
  assert.equal(R.countsTowardMastery('drag'), true); assert.ok(R.BOARDS.includes('drag')); assert.equal(R.ACTIVITY_OF.drag, 'match');
});
test('a new word: say it 3 times, one button, no mic and no checking', () => {
  assert.match(app, /'I said it 3 times ✓'/); assert.doesNotMatch(app + html, /getUserMedia|SpeechRecognition/);
  assert.match(app, /if \(batch\) r = null;/);
});
test('the level test never shows a picture on the Hebrew word', () => { assert.match(app, /const helpPic = \(id, act\) => \(st\.mode === 'place' \|\|/); });
