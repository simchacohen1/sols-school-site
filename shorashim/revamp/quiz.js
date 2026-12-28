/* Shorashim revamp: builds the questions (pure, no DOM, no Firebase). Used by the student page and the tests.
   Question types (engine activity names): heb_to_meaning, meaning_to_heb, hear_to_heb, odd_one_out, match.
   Only one answer can ever be right: wrong choices never share a meaning or a spelling with the right one. */
(function (root, factory) {
  const api = factory(typeof require === 'function' && typeof module === 'object' ? require('./engine.js') : root.ShorashimEngine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimQuiz = api;
})(typeof window !== 'undefined' ? window : globalThis, function (Engine) {
  'use strict';

  const STOP = new Set(['the', 'a', 'an', 'to', 'of', 'and', 'or', 'be']);
  const words = en => String(en || '').toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^a-z0-9']+/).filter(w => w && !STOP.has(w));
  const sameMeaning = (a, b) => { const A = new Set(words(a)); return words(b).some(w => A.has(w)); };
  const hebKey = he => String(he || '').replace(/[֑-ׇ]/g, '');
  const sumRight = w => Object.values((w && w.right) || {}).reduce((t, n) => t + (Number(n) || 0), 0);

  function byId(bank) { return bank._qById || (bank._qById = new Map(bank.entries.map(e => [e.id, e]))); }

  /* wrong choices for entry `id`: look-alike words first (only after he has been right once), then words of the same level, then any */
  function wrongChoices(bank, wordsState, id, n, rand, labelOf) {
    const E = byId(bank), me = E.get(id);
    const ok = e => e.id !== id && !sameMeaning(e.en, me.en) && hebKey(e.he) !== hebKey(me.he);
    const out = [], labels = new Set([labelOf(me)]);
    const add = e => { if (out.length >= n || !e || !ok(e)) return; const l = labelOf(e); if (labels.has(l)) return; labels.add(l); out.push(e); };
    if (sumRight(wordsState && wordsState[id]) >= 1) Engine.shuffle(me.look || [], rand).forEach(o => add(E.get(o)));
    const mine = bank.levels[me.level - 1], lvl = mine.was ? bank.levels.filter(l => l.was === mine.was).reduce((a, l) => a.concat(l.ids), []) : mine.ids;   // both halves of its ten, so 5-word levels do not repeat the same 4 wrong answers
    Engine.shuffle(lvl, rand).forEach(o => add(E.get(o)));
    Engine.shuffle(bank.entries, rand).forEach(e => add(e));
    return out;
  }

  /* One question. activity = an engine activity name; the item is { id, activity }. */
  function build(opts) {
    const { bank, words: ws, id, rand } = opts;
    let activity = opts.activity;
    const E = byId(bank), me = E.get(id);
    if (!me) throw new Error('unknown word ' + id);
    if (activity === 'odd_one_out' && !(me.look && me.look.length)) activity = 'meaning_to_heb';
    if (activity === 'hear_to_heb') activity = 'meaning_to_heb';   // no listening questions any more
    if (!['heb_to_meaning', 'meaning_to_heb', 'odd_one_out', 'match'].includes(activity)) activity = 'heb_to_meaning';
    const shuffle = a => Engine.shuffle(a, rand);

    if (activity === 'match') {
      const others = wrongChoices(bank, ws, id, 3, rand, e => e.en);
      if (others.length >= 3) {
        const pairs = [me].concat(others).map(e => ({ id: e.id, he: e.he, en: e.en }));
        return { type: 'match', activity, target: id, pairs, hebOrder: shuffle(pairs.map(p => p.id)), enOrder: shuffle(pairs.map(p => p.id)) };
      }
      activity = 'heb_to_meaning';
    }
    const toEn = activity === 'heb_to_meaning';
    const label = toEn ? (e => e.en) : (e => e.he);
    const wrong = wrongChoices(bank, ws, id, 3, rand, label);
    const choices = shuffle([me].concat(wrong)).map(e => ({ id: e.id, label: label(e) }));
    return {
      type: activity, activity, target: id, choices, answer: id,
      prompt: activity === 'heb_to_meaning' ? { he: me.he } : (activity === 'hear_to_heb' ? { speak: me.en } : { en: me.en }),
      text: activity === 'heb_to_meaning' ? 'What does this word mean?' : (activity === 'hear_to_heb' ? 'Listen, then tap the Hebrew word.' : (activity === 'odd_one_out' ? 'Careful, these look alike. Which one is this?' : 'Which Hebrew word means this?')),
    };
  }

  /* The extra quick games (tap only, no typing). They use the same words as the questions and give points but never change a word's mastery.
       memory:    { type, target, pairs: [3 x {id,he,en}], cards: [6 x {n, id, side:'he'|'en'}] }  numbered face-down cards
       truefalse: { type, target, rounds: [2 x {id, he, en, yes}] }  "does this Hebrew word mean this?": both about HIS word, one true and one false,
                  so one question is 2 quick taps (it used to be 5, which made a 5-question stretch 25 taps) and only his word is judged */
  function buildGame(opts) {
    const { bank, words: ws, id, rand, game } = opts, E = byId(bank), me = E.get(id), shuffle = a => Engine.shuffle(a, rand);
    if (!me) throw new Error('unknown word ' + id);
    const others = wrongChoices(bank, ws, id, 3, rand, e => e.en);
    if (others.length < 3) return null;
    const pick = e => ({ id: e.id, he: e.he, en: e.en });
    if (game === 'memory') {
      const pairs = [me].concat(others.slice(0, 2)).map(pick);
      const cards = shuffle(pairs.reduce((t, p) => t.concat([{ id: p.id, side: 'he' }, { id: p.id, side: 'en' }]), [])).map((c, i) => Object.assign({ n: i + 1 }, c));
      return { type: 'memory', game, target: id, pairs, cards };
    }
    if (game === 'truefalse') {
      const rounds = shuffle([{ id: me.id, he: me.he, en: me.en, yes: true }, { id: me.id, he: me.he, en: others[0].en, yes: false }]);
      return { type: 'truefalse', game, target: id, rounds };
    }
    return null;
  }

  /* Drag and drop: 5 Hebrew words and their 5 meanings (owner 2026-12-23). The word being asked, up to 2 more he is learning, then words to review (due or longest
     unseen first), then more he is learning; a boy with too few words gets others of his level. No two mean the same, so only one place is right for each word.
       { type: 'drag', target, pairs: [5 x {id, he, en}], hebOrder, enOrder } */
  const DRAG_PAIRS = 5;
  function buildDrag(opts) {
    const { bank, words: ws, id, rand, day } = opts, E = byId(bank), me = E.get(id), shuffle = a => Engine.shuffle(a, rand);
    if (!me) throw new Error('unknown word ' + id);
    const known = Object.keys(ws || {}).filter(k => k !== id && E.has(k)), st = k => Engine.statusOf(ws[k]), pairs = [me];
    const learning = shuffle(known.filter(k => st(k) !== 'mastered')), due = k => (ws[k].due && ws[k].due <= day ? 0 : 1);
    const review = known.filter(k => st(k) === 'mastered').sort((a, b) => due(a) - due(b) || String(ws[a].last || '').localeCompare(String(ws[b].last || '')) || (a < b ? -1 : 1));
    const add = (e, max) => { if (e && pairs.length < max && pairs.every(p => p.id !== e.id && !sameMeaning(p.en, e.en) && !sameMeaning(e.en, p.en) && p.en !== e.en && hebKey(p.he) !== hebKey(e.he))) pairs.push(e); };
    learning.forEach(k => add(E.get(k), 3)); review.forEach(k => add(E.get(k), DRAG_PAIRS)); learning.forEach(k => add(E.get(k), DRAG_PAIRS));
    wrongChoices(bank, ws, id, 12, rand, e => e.en).forEach(e => add(e, DRAG_PAIRS));
    if (pairs.length < DRAG_PAIRS) return null;
    const list = pairs.map(e => ({ id: e.id, he: e.he, en: e.en }));
    return { type: 'drag', activity: 'match', target: id, pairs: list, hebOrder: shuffle(list.map(p => p.id)), enOrder: shuffle(list.map(p => p.id)) };
  }

  /* The first n of these words that can stand together on one board: no two mean the same or are spelled the same. null when there are not enough. */
  function distinct(bank, ids, n) {
    const E = byId(bank), out = [];
    ids.forEach(id => { const e = E.get(id); if (e && out.length < n && out.every(p => p.id !== e.id && !sameMeaning(p.en, e.en) && !sameMeaning(e.en, p.en) && p.en !== e.en && hebKey(p.he) !== hebKey(e.he))) out.push(e); });
    return out.length === n ? out.map(e => e.id) : null;
  }

  /* Wrong-answer feedback and right-answer feedback, kind and short. */
  const RIGHT = ['Yes!', 'Right!', 'Great!', 'You got it!', 'Correct!'];
  const WRONG = ['Not quite.', 'Almost.', 'Good try.', 'Next time!'];
  const pickFrom = (list, rand) => list[Math.floor(((rand || Math.random)()) * list.length)];

  /* The line under the Start button: there is no daily plan, so it says what is waiting. */
  function homeText(o) {
    if (o.allDone) return 'You mastered every word here. Keep going to review.';
    const bits = [];
    if (o.reviews) bits.push(o.reviews + (o.reviews === 1 ? ' word' : ' words') + ' to review');
    if (o.hasNew) bits.push('new words waiting');
    const line = bits.join(' and ');
    return line ? line.charAt(0).toUpperCase() + line.slice(1) + '. Go as long as you like.' : 'Go as long as you like.';
  }

  return { distinct, build, buildGame, buildDrag, DRAG_PAIRS, sameMeaning, hebKey, wrongChoices, homeText, RIGHT, WRONG, pickFrom };
});
