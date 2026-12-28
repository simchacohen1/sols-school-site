/* Shorashim revamp: short rounds and which game each question is played as (pure, no DOM, no Firebase).
   A round has 2 game styles, each played for a stretch of 5 to 8 questions in a row (10 to 16 questions), so he can get into a game; then a finish screen.
   "Skip this activity" still ends a game early.
   The engine decides which word comes next and which kind of question (its "activity"); here that is turned into a game:
     heb_to_meaning  Hebrew shown, pick the meaning          multiple choice, word race, true or false
     meaning_to_heb  English meaning shown (with Hear it), pick the Hebrew   multiple choice, target shoot, whack-a-word, catch the falling word, word race
     odd_one_out     look-alike words, pick the right one      odd one out
     match           pairs of words                            match, drag and drop (memory flip only from Extra games)
   The shoresh games (find the shoresh, spot the words) are never in a normal round: only in the Shoresh mode he opens himself (planShoresh).
   Only games that test the MEANING give right or wrong answers. Three are PRACTICE: memory flip (a wrong flip means he forgot where a card was),
   tracing (copying letters is not the meaning) and the flashcard ("I knew it" is only his own word). Finishing one gives points and practice credit
   (a step toward mastery, engine practice()); they are never right or wrong, a mistake in them never counts against the word, and they can never master it alone. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimRounds = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  /* A round has 2 game STYLES, each played for 5 to 8 questions in a row, then it switches (10 to 16 questions in all). */
  const BLOCKS = Object.freeze({ min: 2, max: 2, perMin: 5, perMax: 5 });   // owner: a game runs 5 questions in a row at most, then switches
  /* a board of pairs: one board is that game's whole turn (owner 2026-12-23: 5 boards in a row were far too slow), and every pair on it counts */
  const BOARDS = Object.freeze(['match', 'memory', 'drag']), turn = (game, n) => (BOARDS.includes(game) ? 1 : n);
  /* Word race (owner 2026-12-27): ONE race over all the words of its turn. The robot goes from start to finish at one steady pace (perWordMs for each word);
     the car moves one step for each word he gets right, and only the last one brings it to the finish. winBonus: once, for the whole race. */
  const RACE = Object.freeze({ perWordMs: 9000, winBonus: 5 });
  /* The words of one race, picked before it starts: the first one, then up to n in all, no word twice. more(sofar) gives the next one, or null. */
  function raceItems(first, n, more) {
    const items = [first];
    while (items.length < n) { const it = more(items); if (!it || items.some(x => x.id === it.id)) break; items.push(it); }
    return items.map(x => Object.assign({}, x, { activity: raceActivity(x.activity) }));
  }
  /* The game that question n (1-based) is in gets only `len` questions from n on (and, if given, another style from there). */
  function setBlock(plan, n, len, game) {
    const out = []; let start = 0;
    plan.forEach(b => {
      if (n > start && n <= start + b.n) { const done = n - 1 - start; if (game && game !== b.game) { if (done) out.push({ game: b.game, n: done }); out.push({ game, n: len }); } else out.push({ game: b.game, n: done + len }); }
      else out.push(Object.assign({}, b));
      start += b.n;
    });
    return out;
  }
  const ROUND_SIZE = 10;   // a round: 2 games of 5 questions

  /* every game: where it comes from, and which engine activity it counts as. `unlock` = points needed (0 = always there). */
  const GAMES = Object.freeze({
    mc:         { name: 'Multiple choice', icon: '🅰️', from: 'live', unlock: 0 },
    mc2:        { name: 'Pick the Hebrew', icon: '🔤', from: 'live', unlock: 0 },
    odd:        { name: 'Odd one out', icon: '🧐', from: 'new', unlock: 0 },
    match:      { name: 'Match', icon: '🔗', from: 'live', unlock: 0 },
    drag:       { name: 'Drag and drop', icon: '✋', from: 'new', unlock: 0 },
    shoot:      { name: 'Target shoot', icon: '🎯', from: 'live', unlock: 0 },
    whack:      { name: 'Whack-a-word', icon: '🔨', from: 'live', unlock: 0 },
    race:       { name: 'Word race', icon: '🏎️', from: 'live', unlock: 0 },
    findshoresh:{ name: 'Find the shoresh', icon: '🔍', from: 'live', unlock: 0 },
    spotwords:  { name: 'Spot the words', icon: '🔎', from: 'live', unlock: 0 },
    flash:      { name: 'Flashcard', icon: '🃏', from: 'live', unlock: 0 },
    trace:      { name: 'Tracing', icon: '✍️', from: 'live', unlock: 0 },
    memory:     { name: 'Memory flip', icon: '🧠', from: 'new', unlock: 60 },
    catch:      { name: 'Catch the falling word', icon: '🪂', from: 'new', unlock: 120 },
    truefalse:  { name: 'True or false', icon: '✅', from: 'new', unlock: 200 },
  });
  const GAME_FOR = Object.freeze({
    heb_to_meaning: ['mc', 'race', 'truefalse'],
    meaning_to_heb: ['mc2', 'shoot', 'whack', 'catch', 'race'],
    odd_one_out: ['odd'],
    match: ['match', 'drag'],
    trace: ['trace'],
    flash: ['flash'],
  });
  /* the engine activity a game is planned as (memory, trace and flash are points only: see POINTS_ONLY) */
  const ACTIVITY_OF = Object.freeze({ mc: 'heb_to_meaning', truefalse: 'heb_to_meaning', mc2: 'meaning_to_heb', shoot: 'meaning_to_heb', whack: 'meaning_to_heb', catch: 'meaning_to_heb', odd: 'odd_one_out', match: 'match', drag: 'match', memory: 'match', findshoresh: 'shoresh', spotwords: 'shoresh', trace: 'trace', flash: 'flash' });
  /* the question types each game style can play (a race goes either way) */
  const STYLE_ACTIVITIES = Object.freeze({ mc: ['heb_to_meaning'], mc2: ['meaning_to_heb'], race: ['heb_to_meaning', 'meaning_to_heb'], truefalse: ['heb_to_meaning'], shoot: ['meaning_to_heb'], whack: ['meaning_to_heb'], catch: ['meaning_to_heb'], odd: ['odd_one_out'], match: ['match'], drag: ['match'], memory: ['match'], trace: ['trace'], flash: ['flash'] });
  /* the games of the Shoresh mode, never part of a normal round or a skip */
  const SHORESH_GAMES = Object.freeze(['findshoresh', 'spotwords']);
  /* extra games (owner 2026-12-23): never in a round or a skip, and never needed to master a word or finish a level. He opens them himself, with "Extra games". */
  const EXTRA_GAMES = Object.freeze(['trace', 'memory']);
  const NORMAL = Object.freeze(Object.keys(GAMES).filter(g => !SHORESH_GAMES.includes(g) && !EXTRA_GAMES.includes(g)));
  /* practice games: points and practice credit, never a right or wrong answer (countsTowardMastery = gives right/wrong answers) */
  const POINTS_ONLY = Object.freeze(['memory', 'trace', 'flash']);
  const countsTowardMastery = game => !POINTS_ONLY.includes(game);
  /* race is played in either direction */
  const raceActivity = activity => (activity === 'meaning_to_heb' ? 'meaning_to_heb' : 'heb_to_meaning');

  const available = (game, total) => total >= GAMES[game].unlock;
  /* a style is planned only when at least this many of the words he is working with can play it (engine playCounts), so it runs its whole stretch */
  const MIN_PLAYERS = 3;
  const playable = (game, counts) => !counts || STYLE_ACTIVITIES[game].some(a => (counts[a] || 0) >= MIN_PLAYERS);

  /* Which game for this question. o = { activity, used: [games already played this round], total: his points, rand } */
  function chooseGame(o) {
    const rand = o.rand || Math.random, used = o.used || [];
    const cands = (GAME_FOR[o.activity] || GAME_FOR.heb_to_meaning).filter(g => g !== 'race' && available(g, o.total || 0));   // a race is never one question on its own
    const fresh = cands.filter(g => !used.includes(g));
    const notLast = cands.filter(g => g !== used[used.length - 1]);
    const list = fresh.length ? fresh : (notLast.length ? notLast : cands);
    return list[Math.floor(rand() * list.length)];
  }
  /* The plan of one round: [{ game, n }], 2 different styles, each for 5 questions in a row, or one board of pairs (Skip ends one early). Two styles are never the same game.
     o = { total: his points, rand, last: the style the previous round ended on,
           counts: (optional) engine playCounts, so only styles enough of his words can play are planned } */
  function planRound(o) {
    const rand = (o && o.rand) || Math.random, total = (o && o.total) || 0;
    const base = NORMAL.filter(g => available(g, total) && g !== (o && o.last));
    const fit = base.filter(g => playable(g, o && o.counts)), pool = fit.length >= BLOCKS.max ? fit : base;
    const count = BLOCKS.min + Math.floor(rand() * (BLOCKS.max - BLOCKS.min + 1)), blocks = [], families = new Set();
    let left = pool.slice();
    while (blocks.length < count && left.length) {
      // different families first (so a round has real variety), then anything left
      const fresh = left.filter(g => !families.has(STYLE_ACTIVITIES[g][0]));
      const from = fresh.length ? fresh : left, g = from[Math.floor(rand() * from.length)];
      blocks.push({ game: g, n: turn(g, BLOCKS.perMin + Math.floor(rand() * (BLOCKS.perMax - BLOCKS.perMin + 1))) });
      if (g === 'flash' || g === 'trace') { blocks[blocks.length - 1].n = BLOCKS.perMin; left = left.filter(x => x !== 'flash' && x !== 'trace'); }   // the quiet styles: one per round, the shortest stretch
      families.add(STYLE_ACTIVITIES[g][0]); left = left.filter(x => x !== g);
    }
    return blocks;
  }
  /* A round of one extra game, with words he already met (ids, best first): 5 tracings or 3 memory boards. The questions in order: [{ id, activity, reason, game }]. */
  function planExtra(game, ids) {
    if (!EXTRA_GAMES.includes(game)) return [];
    return ids.slice(0, game === 'memory' ? 3 : BLOCKS.perMax).map(id => ({ id, activity: ACTIVITY_OF[game], reason: 'extra', game }));
  }
  const planSize = plan => plan.reduce((t, b) => t + b.n, 0);
  /* the block question number n (1-based) belongs to, or null past the end */
  /* where question n (1-based, across the round) falls: which game of the round, and which question of that game */
  function blockPos(plan, n) { let start = 0; for (let i = 0; i < plan.length; i++) { const b = plan[i]; if (n <= start + b.n) return { i, of: plan.length, q: n - start, n: b.n, game: b.game }; start += b.n; } return null; }
  function blockAt(plan, n) { let end = 0; for (const b of plan) { end += b.n; if (n <= end) return b; } return null; }
  /* "Skip this activity" on question n (1-based): the style it is in ends there. Questions already played in that block stay as they were;
     the rest of it (the skipped question included, so the round keeps its length) becomes a block of a DIFFERENT style.
     o = { total, avoid: [styles skipped earlier this round], rand }. Returns a new plan; the old one is not changed. */
  function skipBlock(plan, n, o) {
    o = o || {};
    const rand = o.rand || Math.random, total = o.total || 0, avoid = o.avoid || [];
    let start = 0, idx = -1;
    for (let i = 0; i < plan.length; i++) { if (n <= start + plan[i].n) { idx = i; break; } start += plan[i].n; }
    if (idx < 0) return plan.map(b => Object.assign({}, b));
    const cur = plan[idx], done = Math.max(0, n - 1 - start), rest = BOARDS.includes(cur.game) ? BLOCKS.perMin : cur.n - done;   // a skipped board gives a whole turn of the other game
    const quiet = g => g === 'flash' || g === 'trace';
    const inPlan = new Set(plan.map(b => b.game));
    const ok = (g, strict) => available(g, total) && g !== cur.game && !quiet(g) && (!strict || (!inPlan.has(g) && !avoid.includes(g) && playable(g, o.counts)));
    const fresh = NORMAL.filter(g => ok(g, true)), pool = fresh.length ? fresh : NORMAL.filter(g => ok(g, false));
    const other = pool.filter(g => STYLE_ACTIVITIES[g][0] !== (STYLE_ACTIVITIES[cur.game] || [])[0]), from = other.length ? other : pool;
    const game = from[Math.floor(rand() * from.length)];
    const out = plan.slice(0, idx).map(b => Object.assign({}, b));
    if (done > 0) out.push({ game: cur.game, n: done });
    out.push({ game, n: turn(game, rest) });
    return out.concat(plan.slice(idx + 1).map(b => Object.assign({}, b)));
  }
  /* The game for a question: the block's style when it can play the question's type, else the nearest game that can. */
  function gameFor(o) {
    if (o.style && STYLE_ACTIVITIES[o.style] && available(o.style, o.total || 0) && STYLE_ACTIVITIES[o.style].includes(o.activity)) return o.style;
    return chooseGame({ activity: o.activity, used: [], total: o.total, rand: o.rand });
  }

  /* A round of the Shoresh mode: Find the shoresh, then Spot the words, up to 5 questions each, a different shoresh every time.
     words = [{ id, root }] (his mastered words that have a shoresh), seen = { root: times asked this sitting }, so the next round brings other shorashim first.
     Returns the questions in order: [{ id, root, game }]. */
  function planShoresh(words, o) {
    const rand = (o && o.rand) || Math.random, seen = (o && o.seen) || {}, byRoot = new Map();
    words.map(w => ({ w, r: rand() })).sort((a, b) => a.r - b.r).forEach(({ w }) => { if (!byRoot.has(w.root)) byRoot.set(w.root, w); });
    const roots = Array.from(byRoot.values()).sort((a, b) => (seen[a.root] || 0) - (seen[b.root] || 0)), n = Math.min(BLOCKS.perMax, roots.length);
    return SHORESH_GAMES.reduce((out, game, k) => { for (let i = 0; i < n; i++) { const w = roots[(k * n + i) % roots.length]; out.push({ id: w.id, root: w.root, game }); } return out; }, []);
  }
  /* those questions as a round plan ([{ game, n }]), for "Game 1 of 2, question 3 of 5" */
  const planOf = items => items.reduce((p, x) => { const b = p[p.length - 1]; if (b && b.game === x.game) b.n++; else p.push({ game: x.game, n: 1 }); return p; }, []);
  /* "Skip this activity" on question n (1-based) there: the rest of that game goes; what was played and the other game stay */
  const skipShoresh = (items, n) => items.filter((x, i) => i < n - 1 || x.game !== items[n - 1].game);

  /* 1 to 3 stars from how many of the round's questions were right */
  function stars(right, asked) { if (!asked) return 1; const r = right / asked; return r >= 0.9 ? 3 : (r >= 0.6 ? 2 : 1); }
  const starText = n => '⭐'.repeat(n) + '☆'.repeat(3 - n);
  const newWordsText = n => (n ? n + ' new ' + (n === 1 ? 'word' : 'words') + ' learned!' : '');

  return { RACE, raceItems, setBlock, ROUND_SIZE, BLOCKS, BOARDS, MIN_PLAYERS, playable, POINTS_ONLY, countsTowardMastery, GAMES, GAME_FOR, ACTIVITY_OF, STYLE_ACTIVITIES, raceActivity, available, chooseGame, planRound, SHORESH_GAMES, EXTRA_GAMES, planExtra, planShoresh, planOf, skipShoresh, planSize, blockPos, blockAt, skipBlock, gameFor, stars, starText, newWordsText };
});
