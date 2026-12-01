/* Shorashim guided path: pure logic (no DOM, no Firebase) so it can be tested.

   The path walks a student through his words in study order, one BATCH at a time (about 5 words):
     1. learn every word of the batch,
     2. practise them in the seven activities: Matching, Multiple Choice, Tracing, and the games Match, Target Shoot,
        Whack-a-Word and Word Race. Which activity comes next is picked at random (never the same one twice in a
        row) so the boy cannot predict it. A word is MASTERED once it has been gotten right in 5 DIFFERENT activities;
        the same activity twice counts once. Tracing counts once the word has been traced, and a word is traced only
        once, ever,
     3. only then unlock the next batch: every word of the batch must be mastered.
   An activity is only credited for a right answer (first try), so a missed word is not credited for it and comes
   back in the same batch until he gets it right. Earlier words are mixed in for review (never for Tracing).
   Progress already earned is never taken away: a word that was already mastered under the old rule stays mastered
   (opts.isLegacy, from mastery-core.js), and a word partly done keeps its activities.

   Saved on the student record as  rec.path = { batch, doneBatches, keys:[wordId], weak:{wordId:n}, sessions, summary,
   pending (the activity picked to come next), lastStage (the activity he did last) }.
   A "word" here is { id, keys:[itemKey...], traceable } - the same word in two lists is one word (id = keys[0]). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimPathCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // The seven activities of the path. Their ids are the same as the stage ids recorded per word (mastery-core.js).
  const STEPS = [
    { id: 'match', label: 'Matching' },
    { id: 'mc', label: 'Multiple Choice' },
    { id: 'trace', label: 'Tracing' },
    { id: 'g_match', label: 'Match' },
    { id: 'g_shoot', label: 'Target Shoot' },
    { id: 'g_whack', label: 'Whack-a-Word' },
    { id: 'g_race', label: 'Word Race' }
  ];
  const STEP_IDS = STEPS.map(s => s.id);
  const GAME_IDS = ['g_match', 'g_shoot', 'g_whack', 'g_race'];
  const MASTERY_NEEDED = 5;
  const DEFAULT_BATCH = 5, MIN_BATCH = 3, MAX_BATCH = 10, WEAK_ROUNDS = 2, MAX_FOCUS = 5, MAX_REVIEW = 2;

  const batchSizeOf = settings => {
    const n = Math.floor(Number(settings && settings.pathBatchSize));
    return Number.isFinite(n) ? Math.max(MIN_BATCH, Math.min(MAX_BATCH, n)) : DEFAULT_BATCH;
  };

  function ensurePath(rec) {
    if (!rec.path || typeof rec.path !== 'object') rec.path = {};
    const p = rec.path;
    if (!(Number(p.batch) >= 1)) p.batch = 1;
    if (!(Number(p.doneBatches) >= 0)) p.doneBatches = 0;
    if (!Array.isArray(p.keys)) p.keys = [];
    if (!p.weak || typeof p.weak !== 'object') p.weak = {};
    return p;
  }

  const countOf = (rec, word, stage, countFor) => word.keys.reduce((t, k) => t + countFor(rec, k, stage), 0);
  const isLearned = (rec, word) => word.keys.some(k => rec.cards && rec.cards[k] && rec.cards[k].learnedAt);
  const lastTouched = (rec, word) => word.keys.reduce((m, k) => Math.max(m, Number(rec.practice && rec.practice[k] && rec.practice[k].last) || 0, Number(rec.cards && rec.cards[k] && rec.cards[k].lastReviewedAt) || 0), 0);

  /* Where one word stands. opts.games === false takes the four games out (nothing to play them with). */
  function wordStatus(rec, word, opts) {
    const countFor = opts.countFor, p = (rec.path && rec.path.weak) || {};
    const available = STEP_IDS.filter(st => (st === 'trace' ? word.traceable !== false : true) && (GAME_IDS.includes(st) ? opts.games !== false : true));
    const needed = Math.min(MASTERY_NEEDED, available.length);
    const learned = isLearned(rec, word);
    const has = {}; STEP_IDS.forEach(st => { has[st] = countOf(rec, word, st, countFor) > 0; });
    const doneCount = STEP_IDS.filter(st => has[st]).length;
    const legacy = !!(opts.isLegacy && opts.isLegacy(rec, word));
    const need = legacy || doneCount >= needed ? [] : available.filter(st => !has[st]);
    const weak = Number(p[word.id]) > 0;
    return { learned, has, available, needed, doneCount, need, weak, legacy, complete: learned && (legacy || doneCount >= needed),
      steps: 1 + needed, stepsDone: (learned ? 1 : 0) + (legacy ? needed : Math.min(needed, doneCount)) };
  }
  const isMastered = (rec, word, countFor, opts) => wordStatus(rec, word, { ...(opts || {}), countFor }).complete;

  /* Picks / keeps the current batch. Returns { words, status, justFinished, empty }. Changes rec.path. */
  function ensureBatch(rec, words, opts) {
    const p = ensurePath(rec), byId = new Map(); words.forEach(w => w.keys.forEach(k => byId.set(k, w)));
    const idMap = new Map(words.map(w => [w.id, w]));
    let batch = p.keys.map(id => idMap.get(id) || byId.get(id)).filter(Boolean);
    let justFinished = false;
    if (batch.length && batch.every(w => wordStatus(rec, w, opts).complete)) {
      p.doneBatches += 1; p.batch += 1; p.keys = []; batch = []; justFinished = true; delete p.pending;
    }
    if (!batch.length) {
      const size = opts.batchSize || DEFAULT_BATCH;
      batch = words.filter(w => !wordStatus(rec, w, opts).complete).slice(0, size);
      p.keys = batch.map(w => w.id);
    } else p.keys = batch.map(w => w.id);
    return { words: batch, status: batch.map(w => wordStatus(rec, w, opts)), justFinished, empty: !batch.length };
  }

  /* Numbers for the "which batch / how close to mastered" display, from an already chosen batch.
     stages: one chip per activity with how many of the batch's words have done it. */
  function progressOf(rec, b) {
    const p = rec.path, total = b.words.length, done = b.status.filter(s => s.complete).length;
    const steps = b.status.reduce((t, s) => t + s.steps, 0), stepsDone = b.status.reduce((t, s) => t + s.stepsDone, 0);
    const stages = STEPS.map(st => {
      const rel = b.status.filter(s => s.available.includes(st.id) || s.has[st.id]);
      const n = rel.filter(s => s.has[st.id]).length;
      return { id: st.id, label: st.label, count: n, of: rel.length, done: rel.length > 0 && n === rel.length };
    });
    return { batch: p.batch, doneBatches: p.doneBatches, total, wordsDone: done, learned: b.status.filter(s => s.learned).length, percent: steps ? Math.round(stepsDone / steps * 100) : 0, stages, needed: MASTERY_NEEDED, empty: b.empty };
  }

  /* Which activity comes next: random among the ones some word of the batch can still use, never the one he just did
     (unless it is the only one left). The pick is kept in rec.path.pending until that activity is finished, so the
     card and the button agree and the pick does not change every time the screen redraws. */
  function pickStage(rec, b, opts) {
    const p = rec.path, cand = STEP_IDS.filter(st => b.status.some(s => !s.complete && s.need.includes(st)));
    if (!cand.length) return null;
    if (p.pending && cand.includes(p.pending)) return p.pending;
    const pool = cand.filter(st => st !== p.lastStage), list = pool.length ? pool : cand, rand = opts.rand || Math.random;
    p.pending = list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
    return p.pending;
  }
  /* The activity is over: remember it so it is not offered again straight away. */
  function finishStage(rec, stage) { const p = ensurePath(rec); p.lastStage = stage; delete p.pending; }

  /* What the "Continue my path" button does next (includes .progress for the display). */
  function nextStep(rec, words, opts) {
    const b = ensureBatch(rec, words, opts), p = rec.path, progress = progressOf(rec, b);
    if (b.empty) return { type: 'allDone', batch: p.batch, justFinished: b.justFinished, progress, ...b };
    const learnedCount = b.status.filter(s => s.learned).length, firstNew = b.words.find((w, i) => !b.status[i].learned);
    if (firstNew) return { type: 'learn', word: firstNew, key: firstNew.keys[0], learnedCount, total: b.words.length, batch: p.batch, justFinished: b.justFinished, progress, ...b };
    let stage = pickStage(rec, b, opts);
    const weakInBatch = b.words.filter((w, i) => b.status[i].weak);
    if (!stage) stage = 'mc'; // cannot happen while the batch is open; kept so the path never crashes
    // Only words that still need this activity. Missed words are not credited, so they are still here next time.
    const focus = b.words.filter((w, i) => b.status[i].need.includes(stage)).slice(0, MAX_FOCUS);
    // Earlier words, mixed in: missed ones first, then the ones practised longest ago.
    const inBatch = new Set(b.words.map(w => w.id));
    const olds = words.filter(w => !inBatch.has(w.id) && isLearned(rec, w))
      .map(w => ({ w, weak: Number(p.weak[w.id]) > 0 ? 1 : 0, last: lastTouched(rec, w) }))
      .sort((a, c) => c.weak - a.weak || a.last - c.last);
    // Tracing is once per word, ever: never mix earlier words into it.
    const review = stage === 'trace' ? [] : olds.slice(0, MAX_REVIEW).map(o => o.w);
    return { type: 'practice', stage, focus, review, batch: p.batch, justFinished: b.justFinished, weakInBatch: weakInBatch.length, progress, ...b };
  }

  const progress = (rec, words, opts) => progressOf(rec, ensureBatch(rec, words, opts));

  /* An answer arrived (from any activity). Missed -> weak; right -> one step back toward not weak. */
  function applyAnswer(rec, word, ok) {
    const p = ensurePath(rec); if (!word) return;
    if (!ok) { p.weak[word.id] = WEAK_ROUNDS; return; }
    if (p.weak[word.id] > 0) { p.weak[word.id] -= 1; if (p.weak[word.id] <= 0) delete p.weak[word.id]; }
  }
  const weightOf = (rec, word) => { const n = Number(rec.path && rec.path.weak && word && rec.path.weak[word.id]) || 0; return 1 + Math.min(2, n); };

  /* Small summary saved for the teacher page. */
  function summaryFor(rec, words, opts, now) {
    const st = nextStep(rec, words, opts), pr = st.progress;
    const step = st.type === 'learn' ? 'Learning new words' : st.type === 'practice' ? (STEPS.find(s => s.id === st.stage) || {}).label : 'All words done';
    return { batch: pr.batch, size: pr.total, wordsDone: pr.wordsDone, learned: pr.learned, percent: pr.percent, batchesDone: pr.doneBatches, step, weak: Object.keys(rec.path.weak || {}).length, at: now || Date.now() };
  }

  return { STEPS, STEP_IDS, GAME_IDS, MASTERY_NEEDED, DEFAULT_BATCH, MIN_BATCH, MAX_BATCH, WEAK_ROUNDS, batchSizeOf, ensurePath, wordStatus, ensureBatch, nextStep, progress, applyAnswer, weightOf, summaryFor, isMastered, isLearned, finishStage };
});
