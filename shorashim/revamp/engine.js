/* Shorashim revamp: the learning engine (Level 1 pilot). Pure functions: no DOM, no Firebase, no clock of its own.
   Days are 'YYYY-MM-DD' strings; every function that needs "today" is given it, so thousands of days can be simulated in tests.
   Nothing here is loaded by the live Shorashim tool.

   Owner rules (2026-12-06):
   - No daily limits. A session never ends by itself while there is something to learn; new words keep coming while he is doing well.
   - A word is MASTERED when he gets it right several times, SPACED OUT (other words in between, never in a row), in different question types.
   - A mastered word still comes back in later reviews; one wrong answer drops it back to "learning".
   - A placement test (first time, 5 to 8 words at each level it tries) finds his starting level. Words he got right count as known but come back once
     in review to confirm (so a lucky guess cannot skip a word).

   A word's saved state (one per bank entry id):
     s        'learning' | 'mastered' | 'needs'   (a word with no state is 'new')
     right    { activity: count }     wrong { activity: count }
     sp       spaced right answers counted toward mastery (a right answer counts only with >= minGap other questions since the word was last asked)
     recent   last (up to 3) results while learning, 1 right / 0 wrong (two wrong among them = 'needs'); on a mastered word [0] = missed once in Quick review (see missedOnce)
     rightDays ['2026-12-04', ...]    days with at least one right answer
     due      day a mastered word is next reviewed     gap  its current review gap in days     m  reviews passed
     first / last  first and last day seen   lastAct  type of the latest question   masteredOn  day it was mastered
     src      'new' | 'placed' | 'migrated' | 'picked' (he said he knows it, on Words I know)     pk  1 = known from the placement test, not yet confirmed by a review
     recheck, sl, mig, pic  fields kept only so records written by earlier versions still fit the database rules
*/
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /* ---------- rules in one place (tuning = changing these numbers) ---------- */
  const RULES = Object.freeze({
    needSpaced: 3,           // (was 4; owner 2026-12-22: the boys want to go up faster) spaced steps needed for mastery (right answers in meaning games, plus practice credit up to practiceCap)
    practiceCap: 2,          // practice games (memory flip, tracing, flashcard) can bring a word up to this many steps, never all the way: the last needs a meaning game
    fastTrack: 2,            // a new word right the first 2 times he is asked, in 2 different meaning types, is mastered at once (owner 2026-12-22)
    testsPerDay: 3,          // "Test my level again": this many tests a day (owner 2026-12-22; was 1)
    needActivities: 2,       // different MEANING question types with a right answer (tracing, flashcard and memory flip are practice, never one of them)
    minGap: 3,               // a right answer is "spaced" when at least this many other questions came since the word was last asked
    wrongPenalty: 1,         // a wrong answer while learning takes this many spaced rights away (was 2: a boy right 6 times out of 10 never finished a level, 22 Dec 2026)
    backTo: 1,               // (was 2 when 4 were needed: still 2 more to come back) a mastered word that is missed returns to learning with this many spaced rights kept
    maintenanceGaps: [1, 3, 7, 14, 30, 45],   // days between reviews after mastery, the last gap repeats
    levelSize: 5,            // (was 10; owner 2026-12-22) lists.js halves() makes the levels; see "levels of 5" below for what was saved before
    lastWords: 2,            // a boy is not held in a level for ever by its last few words: with this many left or fewer...
    lastWordsAsked: 20,      // ...each asked this many times or more, the level is passed. Those words are not mastered: they keep coming until they are.
    openNextAt: 1,           // a level is done only when ALL its words are mastered; only then do the next level's words start
    batchSize: 5,            // new words come in batches of this many, all met one after another, then played together (owner 2026-12-13)
    wellAlong: 2,            // the next batch comes once every word he is learning has at least this many spaced rights (needSpaced masters it)
    stuckAfter: 10,          // ...or, for a boy who keeps missing, once each word still behind has been asked this many times
    poolMax: 5,              // (kept for old tests and reports) the size of a batch
    goodAccuracy: 0.7, accuracyWindow: 8,   // recent accuracy (reports); new words no longer wait for it
    maintEvery: 4,           // when a review is due, one comes in every this many questions
    gameEvery: 6,            // a quick match game about every this many questions
    keepRightDays: 12,
  });
  const PLACEMENT = Object.freeze({ minPerLevel: 5, perLevel: 8, passShare: 0.75, jumpMax: 16, maxQuestions: 130 });   // maxQuestions is a safety stop only: no test can reach it, so it never decides a level

  const ACTIVITIES = Object.freeze(['heb_to_meaning', 'meaning_to_heb', 'hear_to_heb', 'spot_base', 'odd_one_out', 'match', 'word_family', 'fill_pasuk', 'shoresh', 'trace', 'flash']);   // hear_to_heb: old records only, no listening question is ever asked
  // practice only: tracing the word and turning its flashcard do not test the meaning. They are never a right or wrong answer; finishing one gives practice credit (see practice())
  const PRACTICE_ONLY = Object.freeze(['trace', 'flash']);
  /* The separate "Shoresh" mode (owner 2026-12-22): these four are never asked in normal practice (My Path, Booklet, Perakim). He opens them himself, only after
     he mastered the words (see shoreshMode). An answer there never changes a word: not a step toward mastery, not a meaning type, and never a drop back to learning. */
  const SHORESH_MODE = Object.freeze(['shoresh', 'spot_base', 'word_family', 'fill_pasuk']);
  const SHORESH_READY = Object.freeze(['shoresh']);   // the ones that have games today (rounds.js SHORESH_GAMES); the others wait for content
  const meaningKinds = o => Object.keys(o || {}).filter(k => !PRACTICE_ONLY.includes(k) && !SHORESH_MODE.includes(k) && Number((o || {})[k]) > 0).length;
  // easiest first: used for a new word and after a mistake
  const EASE = Object.freeze(['heb_to_meaning', 'meaning_to_heb', 'match', 'odd_one_out']);

  /* ---------- days ---------- */
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  const toMs = d => { if (!DAY.test(d)) throw new Error('bad day: ' + d); return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); };
  const addDays = (d, n) => new Date(toMs(d) + n * 864e5).toISOString().slice(0, 10);
  const diffDays = (a, b) => Math.round((toMs(a) - toMs(b)) / 864e5);   // a - b
  const clone = o => JSON.parse(JSON.stringify(o));
  const sum = o => Object.values(o || {}).reduce((t, n) => t + (Number(n) || 0), 0);
  const kinds = o => Object.keys(o || {}).filter(k => Number((o || {})[k]) > 0).length;

  /* ---------- seeded random numbers (tests) ---------- */
  function mulberry32(seed) { let a = seed >>> 0; return function () { a += 0x6D2B79F5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function shuffle(arr, rand) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor((rand || Math.random)() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  /* ---------- one word ---------- */
  function newWord(day, src) { return { s: 'learning', right: {}, wrong: {}, rightDays: [], recheck: 0, sp: 0, due: day, gap: 1, recent: [], first: day, last: day, lastAct: '', m: 0, src: src || 'new' }; }
  /* The fields a word record may hold. The database rules (separate HIGH RISK PR) accept exactly these. */
  const WORD_FIELDS = Object.freeze(['s', 'right', 'wrong', 'rightDays', 'recheck', 'sp', 'due', 'gap', 'recent', 'first', 'last', 'lastAct', 'm', 'src', 'pk', 'masteredOn', 'sl', 'mig', 'pic']);
  const list = v => (Array.isArray(v) ? v.slice() : (v && typeof v === 'object' ? Object.keys(v).sort((a, b) => a - b).map(k => v[k]) : []));
  /* Firebase drops empty lists and objects and may give a list back as an object: this puts a record read from there into the full shape. */
  function normalizeWord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const w = clone(raw);
    w.right = (w.right && typeof w.right === 'object') ? w.right : {};
    w.wrong = (w.wrong && typeof w.wrong === 'object') ? w.wrong : {};
    w.rightDays = list(w.rightDays); w.recent = list(w.recent);
    w.recheck = Number(w.recheck) || 0; w.gap = Number(w.gap) || 1; w.m = Number(w.m) || 0; w.sp = Number(w.sp) || 0;
    if (w.sl) w.sl = { right: Number(w.sl.right) || 0, days: list(w.sl.days), acts: list(w.sl.acts) };
    return w;
  }
  const statusOf = w => (!w ? 'new' : (w.s === 'mastered' ? 'mastered' : (w.s === 'needs' ? 'needs' : 'learning')));

  /* Is the word mastered right now? Spaced right answers in several question types: never on a lucky streak of the same word in a row. */
  function meetsMastery(w) {
    return !!w && w.sp >= RULES.needSpaced && meaningKinds(w.right) >= RULES.needActivities;   // an old record's trace/flash rights are not counted
  }

  /* The first 2 times he was asked it he was right, in 2 different meaning types (practice games are not questions, so they do not matter here). */
  const fastTracked = w => sum(w.wrong) === 0 && meaningKinds(w.right) === RULES.fastTrack
    && Object.keys(w.right).reduce((t, k) => t + (PRACTICE_ONLY.includes(k) ? 0 : Number(w.right[k]) || 0), 0) === RULES.fastTrack;

  /* A word he already knew in the placement test: counts as mastered, but is reviewed once (tomorrow) to confirm. */
  function placedWord(day, activity) {
    const w = newWord(day, 'placed');
    w.s = 'mastered'; w.pk = 1; w.masteredOn = day; w.right[activity || 'heb_to_meaning'] = 1; w.rightDays = [day]; w.lastAct = activity || 'heb_to_meaning';
    w.gap = RULES.maintenanceGaps[0]; w.due = addDays(day, w.gap);
    return w;
  }

  /* Practice credit: he finished a practice game with this word (memory flip, tracing, flashcard). It is NEVER a right or wrong answer and a
     mistake in it never counts against the word: no right/wrong counts, no streak, no accuracy. When it is spaced out (like a right answer)
     it moves the word one step forward, but only up to RULES.practiceCap, so a word still needs right answers in MEANING games
     (in 2 meaning types, see meetsMastery) to be mastered. A mastered word is not changed. Returns a NEW state. p = { activity, day, gap } */
  function practice(word, p) {
    const w = word ? normalizeWord(word) : newWord(p.day);
    if (w.s === 'mastered') return w;
    const spaced = p.gap === undefined || p.gap === null || p.gap >= RULES.minGap;
    if (spaced && (w.sp || 0) < RULES.practiceCap) w.sp = (w.sp || 0) + 1;
    w.last = p.day; if (p.activity) w.lastAct = p.activity;   // so the next question for it is a different type
    return w;
  }

  /* A mastered word he missed once in Quick review and has not got right since. The next wrong answer, in any later round, drops it back to learning. */
  const missedOnce = w => statusOf(w) === 'mastered' && Array.isArray(w.recent) && w.recent.length > 0 && !w.recent[w.recent.length - 1];

  /* Record one answer. Returns a NEW state, the old one is never changed.
     answer = { activity, correct, day, gap, quick }
     quick = answered in Quick review: there ONE wrong tap on a mastered word only brings it back sooner (owner 2026-12-22); everywhere else nothing is different.
     gap = how many OTHER questions were asked since this word was last asked (undefined or Infinity = a long time ago, e.g. earlier today or yesterday). */
  function applyAnswer(word, answer) {
    const { activity, correct, day } = answer;
    if (!ACTIVITIES.includes(activity) && !/^legacy:/.test(activity)) throw new Error('unknown activity: ' + activity);
    if (PRACTICE_ONLY.includes(activity)) return practice(word, answer);   // practice: never right or wrong, only practice credit
    if (SHORESH_MODE.includes(activity)) return word ? normalizeWord(word) : null;   // the Shoresh mode never changes a word
    const w = word ? normalizeWord(word) : newWord(day);
    const spaced = answer.gap === undefined || answer.gap === null || answer.gap >= RULES.minGap;
    w.last = day; w.lastAct = activity;
    const bucket = correct ? 'right' : 'wrong';
    w[bucket][activity] = (w[bucket][activity] || 0) + 1;
    w.recheck = 0;
    if (correct) {
      if (!w.rightDays.includes(day)) w.rightDays.push(day);
      if (w.rightDays.length > RULES.keepRightDays) w.rightDays.splice(1, w.rightDays.length - RULES.keepRightDays);   // the record stays small
    }

    if (w.s === 'mastered') {
      // A review. Right: it stays mastered and comes back later. Wrong: it drops back to learning.
      if (!correct && answer.quick && !missedOnce(w)) { w.recent = [0]; w.m = 0; w.gap = 1; w.due = day; return w; }   // still mastered, asked again soon
      delete w.pk;
      if (correct) {
        w.recent = [];   // a right answer clears a Quick review miss
        w.m = (w.m || 0) + 1;
        w.gap = RULES.maintenanceGaps[Math.min(w.m, RULES.maintenanceGaps.length - 1)];
        w.due = addDays(day, w.gap);
      } else {
        w.s = 'learning'; w.sp = Math.min(w.sp || 0, RULES.backTo); w.m = 0; w.gap = 1; w.due = day; w.recent = [0];
      }
      return w;
    }

    w.recent = w.recent.concat(correct ? 1 : 0).slice(-3);
    if (correct) {
      if (spaced) w.sp = (w.sp || 0) + 1;     // a right answer straight after the last question about this word does not count
      if (spaced && fastTracked(w)) w.sp = Math.max(w.sp, RULES.needSpaced);   // the second time must come after other questions, not straight after the first
      if (meetsMastery(w)) {
        w.s = 'mastered'; w.m = 0; w.gap = RULES.maintenanceGaps[0]; w.due = addDays(day, w.gap); w.recent = []; w.masteredOn = day;
        return w;
      }
    } else {
      w.sp = Math.max(0, Math.min(w.sp || 0, RULES.needSpaced - 1) - RULES.wrongPenalty);   // never one right answer away straight after a miss: his next question has its picture again (needsPicture)
    }
    w.s = w.recent.filter(x => !x).length >= 2 ? 'needs' : 'learning';
    w.due = day;
    return w;
  }

  /* A real answer in the short checks between the review cards (cards.js). Pictures are always shown there, so it never makes a word mastered (that takes a
     question without a picture); and like Quick review, one miss on a mastered word only brings it back sooner. */
  function checkAnswer(word, answer) {
    const w = applyAnswer(word, Object.assign({}, answer, { quick: true }));
    return statusOf(word) !== 'mastered' && w.s === 'mastered' ? practice(word, answer) : w;
  }

  /* The picture on a Hebrew word is a help while the word is new (owner 2026-12-23). It goes away for the one question that would master the word, so he
     proves he knows it; a miss there takes a step away, so the picture is back the next time. A word is never mastered on a question that showed its picture.
     activity, gap = the question he is about to get, the same as for applyAnswer. */
  function needsPicture(word, activity, gap) {
    if (!word) return true;
    const w = normalizeWord(word);
    if (w.s === 'mastered') return false;
    if (PRACTICE_ONLY.includes(activity)) return (w.sp || 0) < RULES.needSpaced - 1;   // tracing and the flashcard never master a word: the picture goes when he is one step away
    return applyAnswer(w, { activity, correct: true, day: DAY.test(w.last || '') ? w.last : '2026-01-01', gap }).s !== 'mastered';
  }

  /* ---------- levels ---------- */
  const levelCounts = (bank, words) => bank.levels.map(l => ({ n: l.n, total: l.ids.length, mastered: l.ids.filter(id => statusOf(words[id]) === 'mastered').length }));
  const timesAsked = w => [w.right, w.wrong].reduce((t, o) => t + Object.values(o || {}).reduce((s, n) => s + (Number(n) || 0), 0), 0);
  /* All mastered, or only its last stubborn words are left and he really worked on them (RULES.lastWords). */
  function levelPassed(level, words) {
    const left = level.ids.filter(id => statusOf((words || {})[id]) !== 'mastered');
    if (!left.length) return level.ids.length > 0;
    return left.length <= RULES.lastWords && left.length < level.ids.length / 2 && left.every(id => { const w = normalizeWord((words || {})[id]); return !!w && timesAsked(w) >= RULES.lastWordsAsked; });
  }
  /* Updates the boy's level profile from his words. A level is complete when it is passed, see levelPassed (a badge is never taken back
     when a word slips). His working level is the first level from his starting level that is not complete. Returns a new profile plus the events to celebrate. */
  function updateProfile(bank, words, profile) {
    const p = Object.assign({ level: 1, start: 1, openLevels: [1], completed: [] }, clone(profile || {}));
    p.start = Math.max(1, Math.min(bank.levels.length, Number(p.start) || 1));
    p.completed = list(p.completed); p.openLevels = list(p.openLevels);
    const events = [];
    for (const l of bank.levels) {
      if (!p.completed.includes(l.n) && levelPassed(l, words)) { p.completed.push(l.n); events.push({ type: 'levelUp', level: l.n }); }
    }
    p.completed.sort((a, b) => a - b);
    let lv = p.start;
    while (lv < bank.levels.length && p.completed.includes(lv)) lv++;
    p.level = lv;
    p.openLevels = []; for (let n = p.start; n <= lv; n++) p.openLevels.push(n);
    return { profile: p, events };
  }

  /* The last level whose NEW words may be started: from his start level, every level up to and including the first one that is not yet
     fully mastered (5 of 5; a completed level counts as fully mastered). So he works on one level at a time. */
  function reachLevel(bank, words, profile) {
    const start = Math.max(1, Math.min(bank.levels.length, Number(profile && profile.start) || 1)), done = list(profile && profile.completed);
    let n = start;
    while (n < bank.levels.length) {
      const l = bank.levels[n - 1], m = l.ids.filter(id => { const w = (words || {})[id]; return statusOf(w) === 'mastered' || isKnown(w); }).length;   // a word he marked as known never holds back new ones
      if (done.includes(n) || m >= Math.ceil(RULES.openNextAt * l.ids.length)) n++; else break;
    }
    return n;
  }

  /* The last level new words may come from right now: reachLevel, and also the other half of its old ten, so 5-word levels never make him
     wait with nothing new (pickNext still brings those words only when the ones he is learning are well along). */
  function freshLevel(bank, words, profile) {
    const n = reachLevel(bank, words, profile), l = bank.levels[n - 1], next = bank.levels[n];
    return next && l.was && next.was === l.was ? n + 1 : n;
  }

  /* The new words he may meet now, in order, at most `most`. An old starting level says where he goes on from, but it never hides a word (issue 1606): when new words may come
     from the last level and none is left from his place on, the words before his starting level that he never met come too. */
  const atEnd = (bank, words, profile) => freshLevel(bank, words, profile) >= bank.levels.length;
  function freshIds(bank, words, profile, most) {
    const start = Math.max(1, Math.min(bank.levels.length, Number(profile && profile.start) || 1)), reach = freshLevel(bank, words, profile), out = [];
    const take = (a, b) => { for (let n = a; n <= b && out.length < most; n++) for (const id of bank.levels[n - 1].ids) if (out.length < most && !(words || {})[id]) out.push(id); };
    take(start, reach); if (!out.length && atEnd(bank, words, profile)) take(1, start - 1);
    return out;
  }

  function summary(bank, words, profile) {
    let mastered = 0, learning = 0, needsWork = 0;
    for (const id of Object.keys(words || {})) { const s = statusOf(words[id]); if (s === 'mastered') mastered++; else if (s === 'needs') needsWork++; else learning++; }
    return { mastered, learning, needsWork, level: (profile && profile.level) || 1 };
  }

  /* ---------- starting level: placement test ---------- */
  /* ---------- levels of 5 (owner 2026-12-22) ----------
     Levels used to have 10 words. Each was cut in two (a short one stayed whole), so every old level begins exactly at a new one (level.was = its old number)
     and nobody goes down. What is SAVED says by itself which kind it is: a whole number is an old level of 10, and a number and a half (21.5) is level 21
     of the new ones. It has to be so: the database rules never let a boy's saved start level change, and accept no new field.
     Old retests are saved as "retest:", the new ones as "retestb:". In memory every level is a plain new number. */
  const savedLevel = n => n + 0.5;
  function readLevel(v, bank) {
    const x = Number(v) || 0; if (x < 1) return 0;
    if (x % 1) return Math.floor(x);
    if (!bank) return x;
    const l = bank.levels.find(y => y.was === x); return l ? l.n : (bank.levels.some(y => y.was) ? bank.levels.length + 1 : x);   // past the end of this list
  }
  const readCompleted = (done, bank) => Array.from(new Set(list(done).reduce((out, v) => out.concat(Number(v) % 1 ? [Math.floor(v)] : bank.levels.filter(l => (l.was || l.n) === Number(v)).map(l => l.n)), []))).filter(n => n >= 1 && n <= bank.levels.length).sort((a, b) => a - b);

  /* What the page should do with the boy's saved profile and the teacher's note (teacher = { startLevel, retakeAt, updatedAt }):
     the teacher's level wins while it is newer than his last test, and a retake the teacher asked for is a test he still owes.
     levels = the class's bank (what was saved with levels of 10 is read as levels of 5), or just the number of levels. */
  function resolvePlacement(profile, teacher, levels, unlocked) {
    const bank = levels && levels.levels ? levels : null, maxLevel = bank ? bank.levels.length : levels;
    const p = Object.assign({}, profile || {}), t = teacher || {};
    const placedAt = Number(p.placedAt) || 0;
    let changed = false;
    const raw = Number(t.startLevel) || 0, tl = readLevel(raw, bank), tu = Number(t.updatedAt) || 0;
    if (tl >= 1 && tl <= (maxLevel || 500) && tu > placedAt) { if (p.start !== raw || p.startBy !== 'teacher' || p.placedAt !== tu) changed = true; p.start = raw; p.startBy = 'teacher'; p.placedAt = tu; }
    if (bank) {
      p.by5 = 1;
      if (Number(p.start) >= 1) { p.startRaw = p.start; p.start = Math.min(bank.levels.length, readLevel(p.start, bank)); }
      p.completed = readCompleted(p.completed, bank);
    }
    // a later test he asked for himself only ever moves him up; a newer level or retake from the teacher (a newer placedAt) counts over it
    const up = retests(unlocked, bank).filter(r => r.up > 0 && r.at > (Number(p.placedAt) || 0)).reduce((m, r) => Math.max(m, r.to), 0);
    const needTest = !(Number(p.start) >= 1) || (Number(t.retakeAt) || 0) > (Number(p.placedAt) || 0);
    return { profile: raiseStart(p, Math.min(up, maxLevel || 500)), needTest, changed };
  }

  /* ---------- "Test my level again": the boy's own retest (owner 2026-12-16) ----------
     It starts at his current level and goes up; it can only move him up, up to RULES.testsPerDay times a day. The database rules let only the teacher change a
     saved start level, so his saved start stays as it is (startSaved) and the retest is kept as a dated entry next to his unlocked rewards:
       points/unlocked/"retestb:<day>-n<which>-<from>"       he began test number <which> of that day (this alone uses it up)
       points/unlocked/"retestb:<day>-n<which>-<from>-<to>"  it finished: from level <from> to level <to>      (value = when)
     Before 2026-12-22, with levels of 10 and one test a day: "retest:<day>-<from>" and "retest:<day>-<from>-<to>". */
  const RETEST_RE = /^retest(b?):([0-9]{4}-[0-9]{2}-[0-9]{2})-(?:n([0-9]{1,2})-)?([0-9]{1,3})(?:-([0-9]{1,3}))?$/;
  const retestKey = (day, which, from, to) => 'retestb:' + day + '-n' + which + '-' + from + (to ? '-' + to : '');
  /* His retests, oldest first: { day, n (which one that day, 0 = an old one), from, to (0 = not finished), up (levels he moved), at }. */
  function retests(unlocked, bank) {
    const by = {};
    for (const k of Object.keys(unlocked || {})) {
      const m = RETEST_RE.exec(k); if (!m || !!m[1] !== !!m[3]) continue;
      const lv = v => (!v ? 0 : (m[1] || !bank ? Number(v) : Math.min(bank.levels.length, readLevel(v, bank))));
      const r = { day: m[2], n: Number(m[3]) || 0, from: lv(m[4]), to: lv(m[5]), at: Number(unlocked[k]) || 0 }; r.up = r.to ? Math.max(0, r.to - r.from) : 0;
      const one = r.day + '#' + r.n; if (!by[one] || r.to > by[one].to) by[one] = r;
    }
    return Object.values(by).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.n - b.n));
  }
  /* How many tests he may still take today. placedDay = the school day of his last placement test or teacher level: a first test he took today counts as one. */
  const testsLeft = (profile, unlocked, day, placedDay) => Math.max(0, RULES.testsPerDay - retests(unlocked).filter(r => r.day === day).length - (profile && profile.startBy === 'test' && placedDay === day ? 1 : 0));
  /* The number of his next test today, never one he already used. */
  const nextTest = (unlocked, day) => retests(unlocked).filter(r => r.day === day).reduce((m, r) => Math.max(m, r.n), 0) + 1;
  /* Moves his working start up (never down) and remembers the saved one. */
  function raiseStart(profile, to) {
    const p = Object.assign({}, profile);
    if (to > (Number(p.start) || 0) && Number(p.start) >= 1) { if (!p.startSaved) p.startSaved = p.start; p.start = to; }
    return p;
  }
  /* The profile as it is saved: the start level the test or the teacher gave him, never the raised one, in the words of "levels of 5" above. */
  function savedProfile(profile) {
    const p = Object.assign({}, profile); if (p.startSaved) p.start = p.startSaved;
    if (p.by5) { if (p.startRaw) p.start = p.startRaw; else if (Number(p.start) >= 1) p.start = savedLevel(p.start); p.completed = list(p.completed).map(savedLevel); }
    delete p.startSaved; delete p.startRaw; delete p.by5; return p;
  }

  /* The test is a small state machine, so it can be run (and tested) without a page.
     It starts easy and jumps ahead while he keeps getting words right (levels 1, 2, 5, 10, 17, ...), and when a level is missed
     it searches back between his last passed level and the missed one. "Not sure" counts as a miss.
     No level is ever decided on fewer than 5 words (owner 2026-12-17: 2 words were far too few to be fair), and nothing ends the test in the middle of a level.
     He starts at the first level where he does not know most (3 out of 4) of the words. */
  /* A level's words for the test: its own first, then (only when 3 of 5 is too close to call) those of the other half of its old ten. */
  function placementPool(bank, n) { const l = bank.levels[n - 1]; return l.was ? l.ids.concat(...bank.levels.filter(x => x.was === l.was && x !== l).map(x => x.ids)) : l.ids; }
  function placementStart(bank, from) { const f = Math.max(1, Math.min(bank.levels.length, Number(from) || 1)); return { max: bank.levels.length, sizes: bank.levels.map(l => l.ids.length), half: bank.levels.map((l, i) => bank.levels.findIndex((x, k) => l.was && x.was === l.was && k !== i) + 1), from: f, again: from ? 1 : 0, level: f, lo: f - 1, hi: null, jump: 1, results: {}, asked: [], done: false, start: f, cur: null }; }   // from = his current level in a retest: the result is never below it. again: he may miss his very first level once, see placementAnswer
  /* 5 words: 4 or 5 right = pass, 0 to 2 right = fail. 3 right is too close to call, so he gets up to 3 more words and needs 6 of 8.
     A level with fewer words is decided by what it has. */
  const passMark = n => Math.round(n * PLACEMENT.passShare);
  const levelVerdict = (res, size) => {
    const n = res.length, r = res.filter(x => x.ok).length, first = Math.min(PLACEMENT.minPerLevel, size), most = Math.min(PLACEMENT.perLevel, size);
    if (n < first) return null;
    if ((n === first && r >= passMark(first)) || r >= passMark(most)) return 'pass';
    return n >= most || r + (most - n) < passMark(most) ? 'fail' : null;   // fail as soon as the words left cannot save it
  };
  /* The next question: { id, level, activity } or null when the test is over. words (a retest): his words, so the ones he has not mastered yet are asked first. */
  function placementNext(state, bank, rand, words) {
    if (state.done) return null;
    const asked = new Set(state.asked.map(a => a.id));
    const own = bank.levels[state.level - 1].ids.filter(id => !asked.has(id));
    const pool = own.length ? own : placementPool(bank, state.level).filter(id => !asked.has(id));
    if (!pool.length) return null;
    const open = words ? pool.filter(id => statusOf(words[id]) !== 'mastered') : pool;
    const id = shuffle(open.length ? open : pool, rand)[0];
    const q = { id, level: state.level, activity: state.asked.length % 2 ? 'meaning_to_heb' : 'heb_to_meaning' };
    if (!own.length) q.lent = state.half[state.level - 1];   // a word of the other half
    return q;
  }
  function placementFinish(s, start) { s.done = true; s.start = Math.max(1, Math.min(s.max, start)); return s; }
  function placementAnswer(prev, q, ok) {
    const s = clone(prev);
    s.asked.push(Object.assign({ id: q.id, level: q.level, ok: !!ok }, q.lent ? { lent: q.lent } : {}));
    s.lent = s.lent || {};
    (s.results[q.level] = s.results[q.level] || s.lent[q.level] || []).push({ id: q.id, ok: !!ok });
    // a word lent by the other half counts there too if that level is tested later
    if (q.lent) (s.lent[q.lent] = s.lent[q.lent] || []).push({ id: q.id, ok: !!ok });
    const left = n => (n ? s.sizes[n - 1] - s.asked.filter(a => (a.lent || a.level) === n).length : 0);   // words of a level not asked yet
    if (s.asked.length >= PLACEMENT.maxQuestions) return placementFinish(s, s.lo + 1);   // the safe start: right after the last level he passed
    const v = levelVerdict(s.results[s.level], s.results[s.level].length + left(s.level) + left(s.half[s.level - 1]));
    if (!v) return s;
    if (v === 'pass') {
      s.lo = Math.max(s.lo, s.level);
      if (s.hi == null) {                                  // still climbing: jump ahead
        if (s.level >= s.max) return placementFinish(s, s.max);
        s.level = Math.min(s.max, s.level + s.jump); s.jump = Math.min(PLACEMENT.jumpMax, s.jump + 2);
        return s;
      }
    } else if (s.again && s.level === s.from && s.from < s.max) {
      // a retest: his own level holds the very words he is still learning, so missing it does not end the test. He gets one level a little further on (owner 2026-12-23).
      s.again = 0; s.level = Math.min(s.max, s.from + 2); return s;
    } else if (s.lo < s.from && s.level > s.from) {
      return placementFinish(s, s.from);   // the second chance was missed too: he stays where he is
    } else {
      s.hi = s.hi == null ? s.level : Math.min(s.hi, s.level);
    }
    if (s.hi != null && s.hi - s.lo <= 1) return placementFinish(s, s.hi);
    s.level = Math.floor((s.lo + s.hi) / 2);
    // a level may be probed again only if it has not been tested yet; otherwise move on
    while (s.results[s.level] && s.level > s.lo + 1) s.level--;
    if (s.results[s.level] && s.hi - s.lo > 1) return placementFinish(s, s.lo + 1);
    return s;
  }
  /* "Check what I know" on a perek (owner 2026-12-23): kept like a retest, next to his rewards: points/unlocked/"perek:<perek>-<level>" = when.
     The highest one is where he starts in that perek. Nothing of My Path changes. */
  const PEREK_RE = /^perek:([0-9]{1,2})-([0-9]{1,3})$/;
  const perekKey = (perek, level) => 'perek:' + perek + '-' + level;
  function perekCheck(unlocked, perek) {
    return Object.keys(unlocked || {}).reduce((o, k) => { const m = PEREK_RE.exec(k); if (!m || m[1] !== String(perek)) return o; return { start: Math.max(o.start, Number(m[2])), at: Math.max(o.at, Number(unlocked[k]) || 0) }; }, { start: 1, at: 0 });
  }

  /* tells one list from another, so a kept test is never carried on with other words */
  const placementTag = bank => bank.levels.reduce((h, l) => l.ids.reduce((x, id) => { for (let i = 0; i < id.length; i++) x = (x * 31 + id.charCodeAt(i)) >>> 0; return x; }, (h * 31 + 7) >>> 0), 7).toString(36);

  /* The words he got right in the test, as records of known words (to be confirmed by one review). */
  function placementKnown(state) { return state.asked.filter(a => a.ok).map(a => a.id); }

  /* ---------- what comes next (no plan, no limit: one question at a time) ---------- */
  const entryMap = bank => bank._byId || (bank._byId = new Map(bank.entries.map(e => [e.id, e])));
  /* the types normal practice may ask for a word */
  function availableActivities(entry) {
    return ACTIVITIES.filter(a => {
      if (SHORESH_MODE.includes(a)) return false;   // only in the Shoresh mode he opens himself
      if (a === 'hear_to_heb') return false;   // no listening questions: sound only when he presses Hear it on the English meaning
      if (a === 'odd_one_out') return !!((entry.look && entry.look.length) || (entry.same && entry.same.length));
      return true;
    });
  }
  /* the types the Shoresh mode could ask for a word */
  function shoreshActivities(entry) {
    const real = (entry.forms || []).filter(f => !f.base).length;
    return SHORESH_MODE.filter(a => (a === 'shoresh' ? !!entry.root   // the page marks the words that have a shoresh in the shoresh bank
      : (a === 'fill_pasuk' ? !!(entry.perek && entry.perek.length) : real >= 2)));
  }
  /* The Shoresh mode's button: { show, open, left, ids }.
       whole = true (a perek): opens when every word of the perek is mastered; ids = its words that have such a question; left = words still to master.
       else (My Path, Booklet): he goes up a level the moment he masters one, so it opens with his first finished level that has such words;
            ids = those words of all his finished levels; left = words still to master until it opens.
       show is false when the list has no such words to open it with. */
  function shoreshMode(bank, words, profile, whole) {
    const E = entryMap(bank), has = id => shoreshActivities(E.get(id)).some(a => SHORESH_READY.includes(a));
    const todo = ids => ids.filter(id => statusOf((words || {})[id]) !== 'mastered').length;
    if (whole) {
      const all = bank.entries.map(e => e.id), ids = all.filter(has), left = todo(all);
      return { show: ids.length > 0, open: ids.length > 0 && !left, left, ids };
    }
    const done = list(profile && profile.completed), start = Math.max(1, Number(profile && profile.start) || 1);
    const ids = bank.levels.filter(l => done.includes(l.n)).reduce((t, l) => t.concat(l.ids.filter(has)), []);
    if (ids.length) return { show: true, open: true, left: 0, ids };
    let left = 0;
    for (const l of bank.levels) { if (l.n < start || done.includes(l.n)) continue; left += todo(l.ids); if (l.ids.some(has)) return { show: true, open: false, left, ids: [] }; }
    return { show: false, open: false, left: 0, ids: [] };
  }
  /* The type he has used least for this word, never the one he just had; for a new word or after a mistake the easiest one first. */
  function chooseActivity(entry, word, rand, easy, skip, only) {
    let all = availableActivities(entry).filter(a => a !== skip && (!PRACTICE_ONLY.includes(a) || (only && only.includes(a))));   // practice styles only when the round is on one
    if (only && only.length && all.some(a => only.includes(a))) all = all.filter(a => only.includes(a));   // the game style the round is on (if the word cannot play it, any type)
    const avail = all.filter(a => !word || a !== word.lastAct);
    const pool = avail.length ? avail : all;
    if (easy) return EASE.find(a => pool.includes(a)) || pool[0];
    const used = a => (word ? (Number((word.right || {})[a]) || 0) + (Number((word.wrong || {})[a]) || 0) : 0);
    const least = Math.min(...pool.map(used));
    const ties = pool.filter(a => used(a) === least);
    return ties[Math.floor((rand || Math.random)() * ties.length)];
  }

  const recentAccuracy = recent => { const r = (recent || []).slice(-RULES.accuracyWindow); return r.length < 3 ? 1 : r.reduce((t, x) => t + (x ? 1 : 0), 0) / r.length; };

  /* "Words I know": a word he says he already knows. It is NOT mastered: it starts learning at once (mixed in with his new words, no Meet
     screen) and is mastered the normal way, by right answers in the meaning games. Unpicking takes it out again; once he has answered it,
     unpicking only takes the mark away (his answers stay). */
  function pickKnown(word, day) {
    if (word) return normalizeWord(word);
    return newWord(day, 'picked');
  }
  function unpickKnown(word) {
    if (!word) return null;
    const w = normalizeWord(word);
    if (w.src !== 'picked') return w;
    const answered = Object.values(w.right).concat(Object.values(w.wrong)).some(n => Number(n) > 0);
    if (!answered) return null;   // nothing to keep: the record goes
    w.src = 'new'; return w;
  }
  /* He says he knows it and has not missed it since: it comes as a REVIEW word (owner 2026-12-26), so it never holds back his new words, however many he
     marks. It is still not mastered. The first wrong answer makes it a word he is learning, like any other. */
  const isKnown = word => isPicked(word) && statusOf(word) !== 'needs' && !(normalizeWord(word).recent || []).some(x => !x);
  const isPicked = word => !!word && word.src === 'picked' && statusOf(word) !== 'mastered';

  /* The batch a new word belongs to: its level's words in groups of batchSize (a level of 7 or fewer is one batch). */
  function batchOf(bank, id) {
    const lv = bank.levels.find(l => l.ids.includes(id)); if (!lv) return [id];
    if (lv.ids.length <= RULES.batchSize + 2) return lv.ids.slice();
    const i = lv.ids.indexOf(id), k = Math.floor(i / RULES.batchSize) * RULES.batchSize;
    let out = lv.ids.slice(k, k + RULES.batchSize);
    const rest = lv.ids.length - (k + RULES.batchSize);
    if (rest > 0 && rest <= 2) out = lv.ids.slice(k);   // never leave a batch of 1 or 2 at the end of a level
    else if (k > 0 && lv.ids.length - k <= 2) out = lv.ids.slice(k - RULES.batchSize);
    return out;
  }

  /* How many of the words he is working with now can play each question type: his learning words, reviews due today and the
     next few new words. Used to plan a round with only game styles his words can play, so a style runs for its whole stretch. */
  function playCounts(bank, words, profile, day) {
    const E = entryMap(bank), ids = [];
    for (const id of Object.keys(words || {})) { const w = normalizeWord(words[id]); if (w && E.has(id) && (statusOf(w) !== 'mastered' || w.due <= day)) ids.push(id); }
    ids.push(...freshIds(bank, words || {}, profile, RULES.batchSize));
    const out = {};
    ids.forEach(id => availableActivities(E.get(id)).forEach(a => { out[a] = (out[a] || 0) + 1; }));
    return out;
  }

  /* The next question. opts = {
       bank, words (his records), profile, day, rand,
       hist   the questions asked in this sitting, oldest first: [{ id, ok }]
       sinceMaint, sinceGame  questions since the last review / quick game
       noNew  (optional) true = no word he has not met yet (the middle of a race)
       allowed  (optional) the question types the round's current game style can play. Words that can play the style come first (learning,
                review and new words alike), so a game runs for its whole stretch instead of switching for a word that cannot play it
     }
     Returns { id, activity, reason: 'new'|'learn'|'review'|'filler', game } or null when everything in his levels is mastered. */
  function pickNext(opts) {
    const { bank, profile, day } = opts;
    const rand = opts.rand || Math.random;
    const E = entryMap(bank), hist = opts.hist || [];
    const words = {};
    for (const id of Object.keys(opts.words || {})) { const n = normalizeWord(opts.words[id]); if (n && E.has(id)) words[id] = n; }
    const ids = Object.keys(words);
    // can this word play the round's current style? (a brand-new word's first question is never the match game)
    const plays = (id, first) => !opts.allowed || availableActivities(E.get(id)).some(a => opts.allowed.includes(a) && !(first && a === 'match'));
    const recentIds = new Set(hist.slice(-RULES.minGap).map(h => h.id));
    (opts.skipIds || []).forEach(id => recentIds.add(id));   // a word he skipped waits for a later round (the skip is not an answer, so it is not in hist)
    const known = ids.filter(id => isKnown(words[id])), active = ids.filter(id => statusOf(words[id]) !== 'mastered' && !isKnown(words[id]));
    const eligible = active.filter(id => !recentIds.has(id));
    const maint = ids.filter(id => (statusOf(words[id]) === 'mastered' || isKnown(words[id])) && words[id].due <= day && !recentIds.has(id))
      .sort((a, b) => (plays(b) - plays(a)) || (words[a].due < words[b].due ? -1 : words[a].due > words[b].due ? 1 : (a < b ? -1 : 1)));
    const recentWrong = new Set(hist.slice(-12).filter(h => !h.ok).map(h => h.id));
    const fresh = opts.noNew ? null : freshIds(bank, words, profile, 1)[0] || null;   // the next new word in order
    // New words come in BATCHES (owner 2026-12-13): once a batch has started, the rest of it comes at once, one after another (he meets
    // all of them before the games); the next batch starts when every word he is learning is mastered or well along. No waiting for accuracy.
    const batchStarted = !!fresh && batchOf(bank, fresh).some(id => words[id]);
    // a boy who keeps missing is not kept on the same few words for ever: a word asked stuckAfter times also lets the next batch come,
    // as long as he is not already learning more than one batch's worth
    const asked = w => Object.values(w.right || {}).concat(Object.values(w.wrong || {})).reduce((t, x) => t + (Number(x) || 0), 0);
    const wellAlong = active.every(id => words[id].sp >= RULES.wellAlong) || (active.length <= RULES.batchSize && active.every(id => words[id].sp >= RULES.wellAlong || asked(words[id]) >= RULES.stuckAfter));
    const wantNew = !!fresh && (batchStarted || wellAlong);
    const game = (opts.sinceGame || 0) >= RULES.gameEvery;

    const make = (id, reason, extra) => {
      const w = words[id], e = E.get(id);
      let activity;
      // the quick match game comes only on its turn (about every gameEvery questions), never as a word's first question, never twice in a row for a word
      if (reason !== 'new' && game && extra !== 'nogame' && (!opts.allowed || opts.allowed.includes('match')) && !(w && w.lastAct === 'match') && availableActivities(e).includes('match')) activity = 'match';
      else activity = chooseActivity(e, w, rand, reason === 'new' || (w && (w.s === 'needs' || recentWrong.has(id))), (opts.allowed && opts.allowed.includes('match') && reason !== 'new') ? null : 'match', opts.allowed);
      return { id, activity, reason, game: activity === 'match' };
    };
    const pickActive = () => {
      const score = id => (plays(id) ? 0 : 100) + (recentWrong.has(id) ? -10 : 0) + words[id].sp + rand() * 0.5;   // words that can play the style first
      return eligible.slice().sort((a, b) => score(a) - score(b))[0];
    };

    if (wantNew) return make(fresh, 'new');
    if (maint.length && (opts.sinceMaint || 0) >= RULES.maintEvery - 1) return make(maint[0], 'review');
    if (eligible.some(id => plays(id))) return make(pickActive(), 'learn');
    if (eligible.length) return make(pickActive(), 'learn');
    if (maint.length) return make(maint[0], 'review');
    // Nothing owed right now: he is allowed to keep going, so older mastered words come back (the ones due soonest first).
    const fillers = ids.filter(id => statusOf(words[id]) === 'mastered' && !recentIds.has(id))
      .sort((a, b) => (words[a].due < words[b].due ? -1 : words[a].due > words[b].due ? 1 : (a < b ? -1 : 1)));
    if (fillers.length) return make(fillers[0], 'filler');
    if (fresh) return make(fresh, 'new');
    // a very small pool: the learning word asked longest ago, even though it was asked recently (that answer will not count as spaced)
    if (active.length) { const order = hist.map(h => h.id); const last = id => order.lastIndexOf(id); return make(active.slice().sort((a, b) => last(a) - last(b))[0], 'learn', 'nogame'); }
    return null;
  }

  /* Cumulative count of other questions since a word was last asked, for applyAnswer's `gap`. hist = [{ id }] oldest first. */
  function gapSince(hist, id) {
    const i = (hist || []).map(h => h.id).lastIndexOf(id);
    return i < 0 ? Infinity : hist.length - 1 - i;
  }

  /* The three small counts on the home page: words of this list still to learn, words to review now (due, or he says he knows them), and mastered ones. */
  function tally(bank, words, day, start) {   // start: words before the place he began at, that he never met, are not counted as words to learn until they are what comes next (atEnd)
    const out = { learn: 0, review: 0, mastered: 0 }, before = new Set(); bank.levels.slice(0, Math.max(0, (Number(start) || 1) - 1)).forEach(l => l.ids.forEach(id => before.add(id)));
    bank.entries.forEach(e => { const w = (words || {})[e.id], m = statusOf(w) === 'mastered'; if (m) out.mastered++; if (m ? w.due <= day : isKnown(w)) out.review++; else if (!m && (w || !before.has(e.id))) out.learn++; });
    return out;
  }

  /* Review words due today (mastered words whose day has come), for the home screen. */
  function reviewsDue(words, day) { return Object.values(words || {}).filter(w => statusOf(w) === 'mastered' && w.due <= day).length; }

  /* ---------- points (stay inside Shorashim) ---------- */
  /* A right answer on a word he is learning is worth 10 (a wrong one is worth 1, for trying); a right answer on a review or filler word is worth 3 (so repeating old words cannot farm points). */
  function questionPoints(correct, tries, reason) { return correct ? (reason === 'review' || reason === 'filler' ? 3 : (tries >= 2 ? 5 : 10)) : 1; }   // mostly for right answers, 1 for trying


  /* ---------- Speed run and My Words Wall (pure, so they can be tested) ---------- */
  const SPEED_SIZES = Object.freeze([10, 25, 50]);
  const levelOfMap = bank => { const m = new Map(); bank.levels.forEach((l, i) => l.ids.forEach(id => { if (!m.has(id)) m.set(id, i + 1); })); return m; };
  /* His own words in the order a speed run asks them: needs practice and still-learning first, then review words that are due, then the other mastered ones.
     Words he has never met are not in it (a speed run is for words he has already seen). */
  function speedPool(bank, words, day, rand) {
    const have = entryMap(bank), r = rand || Math.random, ids = Object.keys(words || {}).filter(id => have.has(id) && normalizeWord(words[id]));
    const w = id => normalizeWord(words[id]), st = id => statusOf(w(id));
    const byDue = (a, b) => (w(a).due < w(b).due ? -1 : w(a).due > w(b).due ? 1 : (a < b ? -1 : 1));
    const needs = shuffle(ids.filter(id => st(id) === 'needs'), r), learning = shuffle(ids.filter(id => st(id) === 'learning'), r);
    const mastered = ids.filter(id => st(id) === 'mastered'), due = mastered.filter(id => w(id).due <= day).sort(byDue), later = mastered.filter(id => w(id).due > day).sort(byDue);
    return needs.concat(learning, due, later);
  }
  function speedQueue(opts) {
    const n = SPEED_SIZES.includes(Number(opts.count)) ? Number(opts.count) : SPEED_SIZES[0];
    return speedPool(opts.bank, opts.words, opts.day, opts.rand).slice(0, n);
  }
  /* ---------- Quick review (owner 2026-12-22): 10 to 15 of his OLD words, fast, one tap each ---------- */
  const QUICK = Object.freeze({ min: 10, max: 15, wordMs: 5000, slowMs: 3000, again: 7 });   // again = at most this many of the words he was slow or wrong on
  /* The words of one Quick review, or [] when he does not have enough old words yet. Old = mastered, or already answered at least once.
     First up to 7 he was slow on (slow = ids, kept by the page) or wrong on, then the ones he has not seen for the longest time; asked in a mixed order. */
  function quickQueue(o) {
    const have = entryMap(o.bank), r = o.rand || Math.random, slow = new Set(o.slow || []), w = {};
    Object.keys(o.words || {}).forEach(id => { const x = have.has(id) && normalizeWord(o.words[id]); if (x && (statusOf(x) === 'mastered' || sum(x.right) + sum(x.wrong) > 0)) w[id] = x; });
    const ids = shuffle(Object.keys(w), r); if (ids.length < QUICK.min) return [];
    const oldest = ids.sort((a, b) => (w[a].last || '') < (w[b].last || '') ? -1 : (w[a].last || '') > (w[b].last || '') ? 1 : 0);
    const hard = oldest.filter(id => slow.has(id) || statusOf(w[id]) === 'needs' || w[id].recent.some(x => !x)).slice(0, QUICK.again);
    return shuffle(hard.concat(oldest.filter(id => !hard.includes(id))).slice(0, QUICK.max), r);
  }
  /* The Words Wall: every word that is mastered right now (a word that slipped back to learning is not on it), newest first, with its level. */
  function wallWords(bank, words) {
    const lv = levelOfMap(bank), order = new Map(bank.entries.map((e, i) => [e.id, i]));
    return Object.keys(words || {}).filter(id => order.has(id) && statusOf(normalizeWord(words[id])) === 'mastered')
      .map(id => { const w = normalizeWord(words[id]); return { id, level: lv.get(id) || 1, on: String(w.masteredOn || w.first || '') }; })
      .sort((a, b) => (a.on < b.on ? 1 : a.on > b.on ? -1 : order.get(b.id) - order.get(a.id)));
  }

  return { checkAnswer, isKnown, tally, needsPicture, placementTag, perekKey, perekCheck, freshLevel, freshIds, atEnd, QUICK, quickQueue, missedOnce, SPEED_SIZES, speedPool, speedQueue, wallWords, RULES, PLACEMENT, WORD_FIELDS, normalizeWord, batchOf, pickKnown, unpickKnown, isPicked, ACTIVITIES, PRACTICE_ONLY, SHORESH_MODE, SHORESH_READY, shoreshActivities, shoreshMode, EASE, addDays, diffDays, mulberry32, shuffle, newWord, placedWord, statusOf, meetsMastery, practice, playCounts, applyAnswer, levelCounts, reachLevel, updateProfile, summary, resolvePlacement, retestKey, retests, testsLeft, nextTest, savedLevel, readLevel, raiseStart, savedProfile, placementStart, placementNext, placementAnswer, placementKnown, availableActivities, chooseActivity, pickNext, gapSince, reviewsDue, recentAccuracy, questionPoints };
});
