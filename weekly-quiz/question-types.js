/* Weekly Quiz question types — ONE shared engine.
 *
 * The same file is loaded by the teacher page, the student page and (as a CommonJS
 * module) the secure Cloud Function that grades answers. Keep the three copies
 * identical: tests/weekly-quiz-question-types.test.cjs fails if they drift.
 *   weekly-quiz/question-types.js                         (this file, browser)
 *   backend/functions/weekly-quiz-question-types.cjs      (production function)
 *   backend/functions-staging/weekly-quiz-question-types.cjs
 *
 * STORED QUESTION SHAPES (a question with no "type" is multiple choice, as always):
 *   mc          {q, choices[2-4], correctIndex}
 *   checkbox    {type, q, choices[2-6], correctIndexes[]}              partial credit
 *   truefalse   {type, q (the statement), choices:['True','False'], correctIndex 0=True 1=False}
 *   highlight   {type, q, text (the pasuk), correctWords[] (word positions)}
 *   gap         {type, q, text with ___ blanks, gapMode 'typed'|'dropdown', options[], answers[[accepted,...],...]}
 *   sorter      {type, q, items[] written in the CORRECT order}
 *   categorizer {type, q, categories[2-4], items[{t, c}]}              c = category position
 *   freetext    {type, q, modelAnswer? (teacher-only answer key)}  the boy TYPES his answer; the same as the key marks itself
 *               correct (sameTyped), anything else waits for the teacher
 *
 * What a student is sent (publicQuestion) has no answer key until the teacher reveals
 * the answer or releases the score. Sorter / categorizer items are shuffled by a stable
 * seed, and a student's answer refers to the SHUFFLED positions, so grading always goes
 * through the same seed.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WQTypes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TYPE_IDS = ['mc', 'checkbox', 'truefalse', 'highlight', 'gap', 'sorter', 'categorizer', 'freetext'];
  var LABELS = {
    mc: 'Multiple choice', checkbox: 'Checkboxes', truefalse: 'True / False', highlight: 'Highlight text',
    gap: 'Fill in the gap', sorter: 'Sorter', categorizer: 'Categorizer', freetext: 'Free text'
  };
  var HINTS = {
    mc: 'Pick one answer.',
    checkbox: 'Several answers are correct — partial credit.',
    truefalse: 'Is the statement true or false?',
    highlight: 'Tap the correct words in a pasuk.',
    gap: 'Type or choose the missing word.',
    sorter: 'Drag the items into the right order.',
    categorizer: 'Drag each item into its group.',
    freetext: 'Type your answer. Your teacher marks it.'
  };
  var ICONS = { mc: '◉', checkbox: '☑', truefalse: '✓✗', highlight: '🖍', gap: '▭', sorter: '⇅', categorizer: '▦', freetext: '✎' };
  // Types that give partial credit (multiple choice and true/false are all-or-nothing).
  var PARTIAL = { checkbox: true, highlight: true, gap: true, sorter: true, categorizer: true, freetext: true };
  var LIMITS = { mcMax: 4, checkboxMax: 6, sorterMax: 8, categorizerItemsMax: 10, categoriesMax: 4, gapsMax: 8, wordsMax: 120, freetextMax: 1000, modelAnswerMax: 600 };

  function arr(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    if (typeof v === 'object') return Object.keys(v).sort(function (a, b) { return Number(a) - Number(b); }).map(function (k) { return v[k]; });
    return [];
  }
  function str(v) { return String(v == null ? '' : v); }
  function typeOf(q) { var t = q && q.type; return TYPE_IDS.indexOf(t) >= 0 ? t : 'mc'; }
  function round2(n) { return Math.round(n * 100) / 100; }
  function isInt(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }

  /* ---------- text helpers ---------- */
  // Compare typed answers loosely: ignore nekudos/trop, case, punctuation and spacing.
  function norm(s) {
    return str(s).normalize('NFC').replace(/[֑-ׇ]/g, '').replace(/[־]/g, ' ')
      .replace(/[.,;:!?'"“”‘’״׳()\[\]{}]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }
  // A typed (free text) answer that IS the answer key: only capital letters, extra spaces and one final period may differ.
  // Anything else (another word, other punctuation, a spelling slip) is not the same and waits for the teacher.
  function plainTyped(s) {
    return str(s).normalize('NFC').replace(/\s+/g, ' ').trim().replace(/ ?\.$/, '').toLowerCase();
  }
  function sameTyped(typed, key) {
    var k = plainTyped(key);
    return !!k && plainTyped(typed) === k;
  }
  // A pasuk split into tappable words. A lone sof-pasuk / punctuation joins the word before it.
  function tokenize(text) {
    var out = [];
    str(text).split(/\s+/).filter(Boolean).forEach(function (w) {
      if (out.length && /^[׃.,;:!?"'“”]+$/.test(w)) out[out.length - 1] += w;
      else out.push(w);
    });
    return out;
  }
  // "Meanings" answers (typed gaps with meanings:true): the key is ONE string such as "head, top, beginning" or
  // "1) call 2) read". A student gets full credit for typing ANY ONE of the listed meanings (or several), ignoring
  // case, punctuation and extra spaces, and half credit for a meaning that is one letter off. The key stays whole for teachers.
  function meaningList(s) {
    return str(s).replace(/\d+\s*\)/g, ',').split(/[,;\/־]|\s-\s/).map(norm).filter(Boolean);
  }
  function oneLetterOff(a, b) {
    if (a === b) return true;
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    var i = 0, j = 0, diff = 0;
    while (i < la && j < lb) {
      if (a.charAt(i) === b.charAt(j)) { i++; j++; continue; }
      if (++diff > 1) return false;
      if (la === lb) { i++; j++; } else if (la > lb) i++; else j++;
    }
    return diff + (la - i) + (lb - j) <= 1;
  }
  // 1 = a listed meaning, 0.5 = one letter off a listed meaning (only for meanings of 4+ letters), 0 = no match.
  function meaningScore(typed, keys) {
    var want = [], best = 0;
    arr(keys).forEach(function (k) { want = want.concat(meaningList(k)); });
    meaningList(typed).forEach(function (t) {
      want.forEach(function (k) {
        if (t === k) best = 1;
        else if (best < 0.5 && k.length >= 4 && t.length >= 4 && oneLetterOff(t, k)) best = 0.5;
      });
    });
    return best;
  }
  var BLANK_RE = /_{3,}/g;
  function gapCount(text) { return (str(text).match(BLANK_RE) || []).length; }
  function gapParts(text) { return str(text).split(/_{3,}/); }

  /* ---------- stable shuffle ---------- */
  function hashStr(s) { var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  function rng(seed) {
    var a = hashStr(str(seed)) || 1;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  // perm[k] = which original item is shown in position k.
  function permutation(n, seed, avoidSame) {
    var idx = [], i; for (i = 0; i < n; i++) idx.push(i);
    var r = rng(seed);
    for (i = n - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var tmp = idx[i]; idx[i] = idx[j]; idx[j] = tmp; }
    if (avoidSame && n > 1) {
      var same = true; for (i = 0; i < n; i++) if (idx[i] !== i) { same = false; break; }
      if (same) idx.push(idx.shift());
    }
    return idx;
  }
  function seedFor(q, opts) { return str(opts && opts.seed) + '|' + str(q && q.q) + '|' + str(q && q.text); }

  /* ---------- what a student may see ---------- */
  function publicQuestion(q, opts) {
    opts = opts || {};
    q = q || {};
    var t = typeOf(q), reveal = !!opts.reveal, seed = seedFor(q, opts), i;
    var v = { pub: true, type: t, q: str(q.q), skillType: str(q.skillType) };
    // Pointed spellings of unpointed Hebrew words, for read-aloud only (students still see the teacher's own text).
    var sp = arr(q.speech).slice(0, 300).map(function (x) { return { o: str(x && x.o), p: str(x && x.p) }; }).filter(function (x) { return x.o && x.p; });
    if (sp.length) v.speech = sp;
    // A hint is for students to open before answering; the explanation only comes with the answer.
    if (q.hint) v.hint = str(q.hint);
    if (reveal && q.explanation) v.explanation = str(q.explanation);
    if (t === 'mc' || t === 'truefalse') {
      v.choices = t === 'truefalse' ? ['True', 'False'] : arr(q.choices).map(str);
      if (reveal) v.correctIndex = Number(q.correctIndex);
    } else if (t === 'checkbox') {
      v.choices = arr(q.choices).map(str);
      if (reveal) v.correctIndexes = arr(q.correctIndexes).map(Number);
    } else if (t === 'highlight') {
      v.text = str(q.text); v.words = tokenize(q.text);
      if (reveal) v.correctWords = arr(q.correctWords).map(Number);
    } else if (t === 'gap') {
      v.text = str(q.text); v.gapCount = gapCount(q.text); v.gapMode = q.gapMode === 'dropdown' ? 'dropdown' : 'typed';
      if (q.meanings === true && v.gapMode === 'typed') v.meanings = true;
      if (v.gapMode === 'dropdown') {
        var opt = arr(q.options).map(str), po = permutation(opt.length, seed + '|opt', false);
        v.options = po.map(function (k) { return opt[k]; });
      }
      if (reveal) v.answers = arr(q.answers).map(function (a) { return arr(a).map(str); });
    } else if (t === 'freetext') {
      v.maxLength = LIMITS.freetextMax;
      // The teacher's own model answer is only for marking help; a boy never gets it before the answer is revealed.
      if (reveal && q.modelAnswer) v.modelAnswer = str(q.modelAnswer);
    } else if (t === 'sorter') {
      var items = arr(q.items).map(str), p = permutation(items.length, seed, true);
      v.items = p.map(function (k) { return items[k]; });
      if (reveal) { v.solution = []; for (i = 0; i < items.length; i++) v.solution.push(p.indexOf(i)); }
    } else if (t === 'categorizer') {
      var its = arr(q.items).map(function (x) { return { t: str(x && x.t), c: Number(x && x.c) }; }), pc = permutation(its.length, seed, false);
      v.categories = arr(q.categories).map(str);
      v.items = pc.map(function (k) { return { t: its[k].t }; });
      if (reveal) v.solution = pc.map(function (k) { return its[k].c; });
    }
    return v;
  }

  /* ---------- grading ---------- */
  // answer shapes (what a student sends):
  //   mc/truefalse {choiceIndex}   checkbox {choiceIndexes[]}   highlight {words[]}
  //   gap {gaps[]}                 sorter {order[]}             categorizer {assign[]}
  // Returns {valid, error, answer (cleaned), fraction, points, correct}.
  function uniqueInts(list, max) {
    var seen = {}, out = [];
    list = arr(list);
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (!isInt(n) || n < 0 || n >= max) return null;
      if (!seen[n]) { seen[n] = 1; out.push(n); }
    }
    return out;
  }
  function bad(msg) { return { valid: false, error: msg, fraction: 0, points: 0, correct: false }; }
  function finish(t, clean, fraction) {
    var points = PARTIAL[t] ? round2(Math.max(0, Math.min(1, fraction))) : (fraction >= 1 ? 1 : 0);
    return { valid: true, answer: clean, fraction: fraction, points: points, correct: points >= 1 };
  }
  function grade(q, answer, opts) {
    q = q || {}; answer = answer || {};
    opts = opts || {};
    var t = typeOf(q), i, n;
    if (t === 'mc' || t === 'truefalse') {
      var count = t === 'truefalse' ? 2 : arr(q.choices).length, ci = answer.choiceIndex;
      if (!isInt(ci) || ci < 0 || ci >= count) return bad('Choose a valid answer.');
      return finish(t, { choiceIndex: ci }, ci === Number(q.correctIndex) ? 1 : 0);
    }
    if (t === 'checkbox') {
      var total = arr(q.choices).length, sel = uniqueInts(answer.choiceIndexes, total);
      if (!sel || !sel.length) return bad('Choose at least one answer.');
      var key = uniqueInts(q.correctIndexes, total) || [], right = 0, wrong = 0;
      sel.forEach(function (x) { if (key.indexOf(x) >= 0) right++; else wrong++; });
      sel.sort(function (a, b) { return a - b; });
      return finish(t, { choiceIndexes: sel }, key.length ? (right - wrong) / key.length : 0);
    }
    if (t === 'highlight') {
      var words = tokenize(q.text).length, picked = uniqueInts(answer.words, words);
      if (!picked || !picked.length) return bad('Tap at least one word.');
      var want = uniqueInts(q.correctWords, words) || [];
      picked.sort(function (a, b) { return a - b; });
      var same = want.length === picked.length && want.slice().sort(function (a, b) { return a - b; }).every(function (x, k) { return x === picked[k]; });
      var r2 = 0, w2 = 0; picked.forEach(function (x) { if (want.indexOf(x) >= 0) r2++; else w2++; });
      return finish(t, { words: picked }, same ? 1 : (want.length ? Math.max(0, (r2 - w2) / want.length) : 0));
    }
    if (t === 'gap') {
      var gaps = arr(answer.gaps), nGaps = gapCount(q.text);
      if (!nGaps || gaps.length !== nGaps) return bad('Fill in every gap.');
      var clean = [], ok = 0, keys = arr(q.answers), meanings = q.meanings === true && q.gapMode !== 'dropdown';
      for (i = 0; i < nGaps; i++) {
        var g = str(gaps[i]).trim();
        if (g.length > 120) return bad('That answer is too long.');
        clean.push(g);
        if (meanings) { if (g) ok += meaningScore(g, keys[i]); }
        else if (g && arr(keys[i]).some(function (k) { return norm(k) === norm(g); })) ok++;
      }
      return finish(t, { gaps: clean }, ok / nGaps);
    }
    if (t === 'freetext') {
      // The same as the answer key: right by itself. Otherwise it is saved WAITING for the teacher (pending) and counts 0 until marked.
      var typed = str(answer.text).replace(/\r\n?/g, '\n').trim();
      if (!typed) return bad('Type your answer first.');
      if (typed.length > LIMITS.freetextMax) return bad('That answer is too long (most ' + LIMITS.freetextMax + ' letters).');
      if (sameTyped(typed, q.modelAnswer)) return { valid: true, answer: { text: typed }, fraction: 1, points: 1, correct: true, autoMarked: true };
      return { valid: true, answer: { text: typed }, fraction: 0, points: 0, correct: false, pending: true };
    }
    if (t === 'sorter') {
      n = arr(q.items).length;
      var order = arr(answer.order);
      if (order.length !== n) return bad('Put every item in order.');
      var us = uniqueInts(order, n);
      if (!us || us.length !== n) return bad('Put every item in order.');
      var perm = permutation(n, seedFor(q, opts), true), correctCount = 0;
      for (i = 0; i < n; i++) if (perm[order[i]] === i) correctCount++;
      return finish(t, { order: order.map(Number) }, correctCount === n ? 1 : correctCount / n);
    }
    if (t === 'categorizer') {
      var its = arr(q.items), cats = arr(q.categories).length, assign = arr(answer.assign);
      if (assign.length !== its.length) return bad('Put every item in a group.');
      var pcat = permutation(its.length, seedFor(q, opts), false), hit = 0;
      for (i = 0; i < its.length; i++) {
        if (!isInt(assign[i]) || assign[i] < 0 || assign[i] >= cats) return bad('Put every item in a group.');
        if (assign[i] === Number(its[pcat[i]] && its[pcat[i]].c)) hit++;
      }
      return finish(t, { assign: assign.map(Number) }, hit === its.length ? 1 : hit / its.length);
    }
    return bad('Unknown question type.');
  }

  // A saved response's points: new responses carry "points"; older ones only "correct".
  function pointsOf(r) {
    if (!r) return 0;
    if (r.points != null && isFinite(Number(r.points))) return Number(r.points);
    return r.correct === true ? 1 : 0;
  }
  // The answer object from a saved response, old or new.
  function answerOf(r) {
    if (!r) return null;
    if (r.answer && typeof r.answer === 'object') return r.answer;
    if (isInt(Number(r.choiceIndex)) && Number(r.choiceIndex) >= 0) return { choiceIndex: Number(r.choiceIndex) };
    return null;
  }
  function status(r) { // 'correct' | 'partial' | 'incorrect' | 'pending' (typed, waiting for the teacher) | 'none'
    if (!r) return 'none';
    if (r.pending === true) return 'pending';
    var p = pointsOf(r);
    return p >= 1 ? 'correct' : (p > 0 ? 'partial' : 'incorrect');
  }
  function fmtPoints(n) { n = round2(Number(n) || 0); return String(n); }

  /* ---------- readable text for teachers and for reviews ---------- */
  function listOf(view, idxs, from) { return idxs.map(function (k) { return str(from[k]); }).join('; '); }
  function keyText(v) {
    if (!v) return '';
    var t = v.type;
    if (t === 'mc' || t === 'truefalse') return str(v.choices[v.correctIndex]);
    if (t === 'checkbox') return listOf(v, arr(v.correctIndexes), v.choices);
    if (t === 'highlight') return arr(v.correctWords).map(function (k) { return v.words[k]; }).join(' · ');
    if (t === 'gap') return arr(v.answers).map(function (a) { a = arr(a); return a.length > 1 ? a[0] + ' (or ' + a.slice(1).join(' / ') + ')' : str(a[0]); }).join(' · ');
    if (t === 'sorter') return arr(v.solution).map(function (k) { return v.items[k]; }).join(' → ');
    if (t === 'categorizer') return groupText(v, arr(v.solution));
    if (t === 'freetext') return str(v.modelAnswer);
    return '';
  }
  function groupText(v, assign) {
    return v.categories.map(function (c, ci) {
      var mine = v.items.filter(function (_, k) { return Number(assign[k]) === ci; }).map(function (x) { return x.t; });
      return c + ': ' + (mine.length ? mine.join(', ') : '—');
    }).join('  |  ');
  }
  function answerText(v, ans) {
    if (!v || !ans) return '';
    var t = v.type;
    if (t === 'mc' || t === 'truefalse') return str(v.choices[ans.choiceIndex]);
    if (t === 'checkbox') return listOf(v, arr(ans.choiceIndexes), v.choices);
    if (t === 'highlight') return arr(ans.words).map(function (k) { return v.words[k]; }).join(' · ');
    if (t === 'gap') return arr(ans.gaps).join(' · ');
    if (t === 'sorter') return arr(ans.order).map(function (k) { return v.items[k]; }).join(' → ');
    if (t === 'categorizer') return groupText(v, arr(ans.assign));
    if (t === 'freetext') return str(ans.text);
    return '';
  }
  // The question's text for a one-line summary (e.g. a sentence with its blanks).
  function questionLine(v) {
    if (!v) return '';
    if (v.type === 'gap') return (v.q ? v.q + '  ' : '') + gapParts(v.text).join('____');
    if (v.type === 'highlight') return (v.q ? v.q + '  ' : '') + v.text;
    return v.q;
  }

  /* ---------- writing questions (editor rows) ---------- */
  // [[answer|other answer]] markup <-> text with ___ blanks plus an answers list.
  function parseGapMarkup(markup) {
    var answers = [], text = str(markup).replace(/\[\[([^\]]*)\]\]/g, function (_, inner) {
      answers.push(inner.split('|').map(function (s) { return s.trim(); }).filter(Boolean));
      return '___';
    });
    return { text: text, answers: answers };
  }
  function gapMarkup(q) {
    var parts = gapParts(q.text), answers = arr(q.answers), out = parts[0];
    for (var i = 1; i < parts.length; i++) out += '[[' + arr(answers[i - 1]).join('|') + ']]' + parts[i];
    return out;
  }
  function blankRow(type, skillType) {
    return {
      type: type || 'mc', q: '', skillType: skillType || 'general',
      choices: type === 'checkbox' ? ['', '', '', ''] : ['', '', ''], correctIndex: 0, correctIndexes: [],
      text: '', correctWords: [], markup: '', gapMode: 'typed', options: ['', ''],
      hint: '', explanation: '', points: '', modelAnswer: '',
      categories: ['', ''], items: type === 'categorizer' ? [{ t: '', c: 0 }, { t: '', c: 0 }, { t: '', c: 1 }, { t: '', c: 1 }] : ['', '', '']
    };
  }
  // A stored question -> an editor row (every field present).
  function toEditor(q, defaultSkill) {
    var t = typeOf(q), row = blankRow(t, str(q && q.skillType) || defaultSkill);
    row.q = str(q && q.q);
    row.hint = str(q && q.hint); row.explanation = str(q && q.explanation); row.points = q && q.points != null ? str(q.points) : '';
    if (t === 'mc') { row.choices = arr(q.choices).map(str); row.correctIndex = Number(q.correctIndex) || 0; }
    else if (t === 'truefalse') row.correctIndex = Number(q.correctIndex) === 1 ? 1 : 0;
    else if (t === 'checkbox') { row.choices = arr(q.choices).map(str); row.correctIndexes = arr(q.correctIndexes).map(Number); }
    else if (t === 'highlight') { row.text = str(q.text); row.correctWords = arr(q.correctWords).map(Number); }
    else if (t === 'gap') {
      row.gapMode = q.gapMode === 'dropdown' ? 'dropdown' : 'typed'; row.markup = gapMarkup(q);
      if (q.meanings === true) row.meanings = true;
      var accepted = {}; arr(q.answers).forEach(function (a) { arr(a).forEach(function (x) { accepted[norm(x)] = 1; }); });
      row.options = arr(q.options).map(str).filter(function (o) { return !accepted[norm(o)]; });
      if (!row.options.length) row.options = ['', ''];
    }
    else if (t === 'freetext') row.modelAnswer = str(q.modelAnswer);
    else if (t === 'sorter') row.items = arr(q.items).map(str);
    else if (t === 'categorizer') { row.categories = arr(q.categories).map(str); row.items = arr(q.items).map(function (x) { return { t: str(x && x.t), c: Number(x && x.c) || 0 }; }); }
    return row;
  }
  function describeBlank(type) { return LABELS[type] || LABELS.mc; }

  // An editor row -> {question} to save, or {problems[]} saying what is missing.
  // `soft` lets the editor still show a half-written row without complaining.
  function cleanQuestion(row, skillType) {
    row = row || {};
    var t = TYPE_IDS.indexOf(row.type) >= 0 ? row.type : 'mc', problems = [], q = { q: str(row.q).trim() }, i;
    if (t !== 'mc') q.type = t;
    q.skillType = str(skillType || row.skillType || 'general');
    function need(cond, msg) { if (!cond) problems.push(msg); }
    // Keep correct-answer positions right when blank choices are dropped.
    function compact(list, max) {
      var map = {}, out = [];
      arr(list).forEach(function (c, k) { var s = str(c).trim(); if (s) { map[k] = out.length; out.push(s); } });
      return { out: out.slice(0, max), map: map };
    }
    if (t === 'mc') {
      var c = compact(row.choices, LIMITS.mcMax), ci = c.map[Number(row.correctIndex)];
      need(q.q, 'Write the question.'); need(c.out.length >= 2, 'Give at least two answer choices.');
      need(ci !== undefined && ci < c.out.length, 'Mark which choice is correct (it must not be blank).');
      q.choices = c.out; q.correctIndex = ci !== undefined && ci < c.out.length ? ci : 0;
    } else if (t === 'truefalse') {
      need(q.q, 'Write the statement.');
      q.choices = ['True', 'False']; q.correctIndex = Number(row.correctIndex) === 1 ? 1 : 0;
    } else if (t === 'checkbox') {
      var cc = compact(row.choices, LIMITS.checkboxMax), keys = [];
      arr(row.correctIndexes).forEach(function (k) { var m = cc.map[Number(k)]; if (m !== undefined && m < cc.out.length && keys.indexOf(m) < 0) keys.push(m); });
      keys.sort(function (a, b) { return a - b; });
      need(q.q, 'Write the question.'); need(cc.out.length >= 2, 'Give at least two choices.');
      need(keys.length >= 1, 'Tick every correct choice (at least one).');
      need(keys.length < cc.out.length || cc.out.length < 2, 'Not every choice can be correct.');
      q.choices = cc.out; q.correctIndexes = keys;
    } else if (t === 'highlight') {
      var words = tokenize(row.text), cw = [];
      arr(row.correctWords).forEach(function (k) { k = Number(k); if (isInt(k) && k >= 0 && k < words.length && cw.indexOf(k) < 0) cw.push(k); });
      cw.sort(function (a, b) { return a - b; });
      if (!q.q) q.q = 'Tap the correct word.';
      need(words.length >= 2, 'Paste the pasuk or sentence students will tap.');
      need(words.length <= LIMITS.wordsMax, 'That text is too long (most ' + LIMITS.wordsMax + ' words).');
      need(cw.length >= 1, 'Tap the word(s) in the text that are the correct answer.');
      q.text = str(row.text).trim().replace(/\s+/g, ' '); q.correctWords = cw;
    } else if (t === 'gap') {
      var parsed = row.markup !== undefined && row.markup !== null && str(row.markup).trim()
        ? parseGapMarkup(row.markup) : { text: str(row.text), answers: arr(row.answers).map(function (a) { return arr(a).map(str); }) };
      var ans = parsed.answers.map(function (a) { return arr(a).map(function (s) { return str(s).trim(); }).filter(Boolean); });
      var n = gapCount(parsed.text);
      if (!q.q) q.q = 'Fill in the gap.';
      need(n >= 1, 'Wrap each missing word in double brackets, like [[word]].');
      need(n <= LIMITS.gapsMax, 'Use at most ' + LIMITS.gapsMax + ' gaps.');
      need(ans.length === n && ans.every(function (a) { return a.length; }), 'Every gap needs an answer.');
      q.text = str(parsed.text).trim().replace(/_{3,}/g, '___'); q.answers = ans.slice(0, n);
      q.gapMode = row.gapMode === 'dropdown' ? 'dropdown' : 'typed';
      if (row.meanings === true && q.gapMode === 'typed') q.meanings = true;
      if (q.gapMode === 'dropdown') {
        var seen = {}, opts = [];
        ans.forEach(function (a) { var o = a[0]; if (o && !seen[norm(o)]) { seen[norm(o)] = 1; opts.push(o); } });
        arr(row.options).forEach(function (o) { o = str(o).trim(); if (o && !seen[norm(o)]) { seen[norm(o)] = 1; opts.push(o); } });
        need(opts.length >= 2, 'Add at least one wrong word for the drop-down.');
        q.options = opts.slice(0, 12);
      }
    } else if (t === 'freetext') {
      need(q.q, 'Write the question students will answer in their own words.');
      var model = str(row.modelAnswer).trim();
      if (model) q.modelAnswer = model.slice(0, LIMITS.modelAnswerMax);
    } else if (t === 'sorter') {
      var si = arr(row.items).map(function (s) { return str(s).trim(); }).filter(Boolean);
      need(q.q, 'Write the instruction (for example "Put these in order").');
      need(si.length >= 2, 'Give at least two items.'); need(si.length <= LIMITS.sorterMax, 'Use at most ' + LIMITS.sorterMax + ' items.');
      q.items = si.slice(0, LIMITS.sorterMax);
    } else if (t === 'categorizer') {
      var cmap = {}, cats = [];
      arr(row.categories).forEach(function (c, k) { var s = str(c).trim(); if (s) { cmap[k] = cats.length; cats.push(s); } });
      var items = [], used = {};
      arr(row.items).forEach(function (it) {
        var s = str(it && it.t).trim(), cat = cmap[Number(it && it.c)];
        if (s && cat !== undefined) { items.push({ t: s, c: cat }); used[cat] = 1; }
      });
      if (!q.q) q.q = 'Drag each item into the right group.';
      need(cats.length >= 2, 'Name at least two groups.'); need(cats.length <= LIMITS.categoriesMax, 'Use at most ' + LIMITS.categoriesMax + ' groups.');
      need(items.length >= 2, 'Add at least two items, each with a group.');
      need(items.length <= LIMITS.categorizerItemsMax, 'Use at most ' + LIMITS.categorizerItemsMax + ' items.');
      need(cats.every(function (_, k) { return used[k]; }), 'Every group needs at least one item.');
      q.categories = cats.slice(0, LIMITS.categoriesMax); q.items = items.slice(0, LIMITS.categorizerItemsMax);
    }
    // Optional extras for every type: a hint students can open, an explanation shown after the answer, and a points value.
    var hintText = str(row.hint).trim(), explainText = str(row.explanation).trim(), pointsText = str(row.points).trim();
    if (hintText) q.hint = hintText.slice(0, 300);
    if (explainText) q.explanation = explainText.slice(0, 600);
    if (pointsText) {
      var pts = Number(pointsText);
      if (isFinite(pts) && pts > 0 && pts <= 100) q.points = Math.round(pts * 100) / 100; else problems.push('Points must be a number above 0 (or leave it empty).');
    }
    return problems.length ? { problems: problems, question: null } : { problems: [], question: q };
  }
  function clean(rows, skillType) {
    var out = [];
    arr(rows).forEach(function (r) { var c = cleanQuestion(r, skillType); if (c.question) out.push(c.question); });
    return out;
  }

  /* ---------- importing: CSV / Excel / pasted rows ---------- */
  function parseCSV(text) {
    text = str(text).replace(/^﻿/, '');
    var first = text.split(/\r?\n/)[0] || '';
    var delim = first.indexOf('\t') >= 0 ? '\t' : ((first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',');
    var rows = [], row = [], cell = '', inQ = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQ) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += ch;
      } else if (ch === '"' && !cell) inQ = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = ''; rows.push(row); row = [];
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return str(c).trim(); }); });
  }
  function toCSV(rows) {
    return rows.map(function (r) {
      return r.map(function (c) { c = str(c); return /[",\r\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(',');
    }).join('\r\n');
  }
  var TYPE_WORDS = {
    mc: ['mc', 'multiplechoice', 'multiple', 'choice', 'single', 'regular', 'standard'],
    checkbox: ['checkbox', 'checkboxes', 'checkall', 'multi', 'multiselect', 'multipleanswer', 'multipleanswers', 'selectall', 'manycorrect'],
    truefalse: ['truefalse', 'tf', 'tof', 'tfq', 'ft', 'true', 'false', 'yesno'],
    highlight: ['highlight', 'highlighttext', 'tap', 'taptheword', 'select', 'pasuk', 'posuk'],
    gap: ['gap', 'fillinthegap', 'fillintheblank', 'fillinblank', 'fillin', 'fillgap', 'blank', 'blanks', 'cloze', 'missingword'],
    sorter: ['sorter', 'sort', 'order', 'ordering', 'sequence', 'sequencing', 'arrange', 'reorder'],
    categorizer: ['categorizer', 'categorize', 'categorise', 'categories', 'category', 'group', 'grouping', 'match', 'sortintogroups'],
    freetext: ['freetext', 'free', 'written', 'writtenanswer', 'openended', 'open', 'essay', 'shortanswer', 'typed', 'typedanswer']
  };
  function typeFromWord(w) {
    var k = str(w).toLowerCase().replace(/[^a-z]/g, '');
    if (!k) return '';
    for (var t in TYPE_WORDS) if (TYPE_WORDS[t].indexOf(k) >= 0) return t;
    return null; // present but not recognised
  }
  var HEADER_ALIAS = [
    ['type', /^(type|questiontype|kind|format)$/], ['question', /^(question|questions|prompt|q|questiontext|instruction|instructions|statement)$/],
    ['correct', /^(correct|correctanswer|correctanswers|answer|answers|key|rightanswer)$/],
    ['text', /^(text|passage|pasuk|posuk|sentence|source|gaptext|sourcetext)$/],
    ['extra', /^(extra|categories|groups|options|wordbank|distractors|wronganswers|extras)$/],
    ['hint', /^(hint|hints|clue)$/], ['explanation', /^(explanation|explain|why|feedback|rationale|notes)$/],
    ['points', /^(points|point|score|marks|weight|value)$/]
  ];
  function headerKind(h) {
    var k = str(h).toLowerCase().replace(/[^a-z0-9]/g, '');
    var m = k.match(/^(?:choice|option|answer|item)?([a-h1-8])$/) || k.match(/^(?:choice|option|answer|item)([a-h1-8])$/);
    if (m && (k.length === 1 ? /[a-h]/.test(k) : true)) {
      var d = m[1]; return { kind: 'choice', index: /\d/.test(d) ? Number(d) - 1 : d.charCodeAt(0) - 97 };
    }
    for (var i = 0; i < HEADER_ALIAS.length; i++) if (HEADER_ALIAS[i][1].test(k)) return { kind: HEADER_ALIAS[i][0] };
    return null;
  }
  function splitList(s) { return str(s).split(/[;|]|\n/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function letterIndex(tok) {
    tok = str(tok).trim();
    if (/^[A-Ha-h]$/.test(tok)) return tok.toUpperCase().charCodeAt(0) - 65;
    if (/^[1-8]$/.test(tok)) return Number(tok) - 1;
    return -1;
  }
  function matchChoice(tok, choices) {
    var li = letterIndex(tok);
    if (li >= 0 && li < choices.length) return li;
    var n = norm(tok);
    for (var i = 0; i < choices.length; i++) if (norm(choices[i]) === n) return i;
    return -1;
  }

  // rows (arrays of cells, first row usually a header) -> {questions[], problems[{row, message}], hasHeader}
  function importRows(rows, opts) {
    opts = opts || {};
    rows = arr(rows).map(function (r) { return arr(r).map(str); }).filter(function (r) { return r.some(function (c) { return c.trim(); }); });
    var skill = opts.skillType || 'general', questions = [], problems = [], warnings = [];
    if (!rows.length) return { questions: questions, problems: problems, hasHeader: false };
    var cols = {}, hasHeader = false, first = rows[0];
    var mapped = first.map(headerKind);
    if (mapped.filter(Boolean).length >= 2 && mapped.some(function (m) { return m && m.kind === 'question'; })) {
      hasHeader = true;
      mapped.forEach(function (m, ci) {
        if (!m) return;
        if (m.kind === 'choice') { cols.choices = cols.choices || {}; if (cols.choices[m.index] === undefined) cols.choices[m.index] = ci; }
        else if (cols[m.kind] === undefined) cols[m.kind] = ci;
      });
    } else {
      // No header: "Type | Question | choices… | Correct" when the first cell names a type, else the old
      // "Question | A | B | C | D | Correct" order.
      var typed = typeFromWord(first[0]) !== '' && typeFromWord(first[0]) !== null && first.length > 2;
      cols.choices = {};
      if (typed) { cols.type = 0; cols.question = 1; for (var c = 2; c < first.length - 1; c++) cols.choices[c - 2] = c; }
      else { cols.question = 0; for (var d = 1; d < first.length - 1; d++) cols.choices[d - 1] = d; }
      cols.correct = first.length - 1;
    }
    var body = hasHeader ? rows.slice(1) : rows;
    body.forEach(function (cells, bi) {
      var rowNo = bi + (hasHeader ? 2 : 1);
      function cell(name) { return cols[name] === undefined ? '' : str(cells[cols[name]]).trim(); }
      var choiceCells = [], maxC = -1, idx;
      for (idx in (cols.choices || {})) maxC = Math.max(maxC, Number(idx));
      for (var k = 0; k <= maxC; k++) choiceCells.push(cols.choices && cols.choices[k] !== undefined ? str(cells[cols.choices[k]]).trim() : '');
      var choices = choiceCells.filter(Boolean);
      var typeWord = cell('type'), type = typeFromWord(typeWord);
      var question = cell('question'), correct = cell('correct'), text = cell('text'), extra = cell('extra');
      var hintCell = cell('hint'), explainCell = cell('explanation'), pointsCell = cell('points');
      if (type === null) { problems.push({ row: rowNo, message: 'Unknown question type "' + typeWord + '".' }); return; }
      if (!type) {
        if (/\[\[[^\]]+\]\]/.test(question + text) || /_{3,}/.test(question + text)) type = 'gap';
        else if (/^(true|false|t|f)$/i.test(correct) && choices.length < 2) type = 'truefalse';
        else type = 'mc';
      }
      var row = blankRow(type, skill);
      row.q = question;
      if (!question && type !== 'gap' && type !== 'highlight' && type !== 'categorizer') { problems.push({ row: rowNo, message: 'No question text.' }); return; }
      if (type === 'mc') {
        row.choices = choices.slice(0, LIMITS.mcMax);
        var ci = correct ? matchChoice(correct, row.choices) : -1;
        if (ci < 0) { problems.push({ row: rowNo, message: 'Could not tell which choice is correct ("' + correct + '").' }); return; }
        row.correctIndex = ci;
      } else if (type === 'checkbox') {
        row.choices = choices.slice(0, LIMITS.checkboxMax);
        var keys = splitList(correct.replace(/,/g, ';')).map(function (t2) { return matchChoice(t2, row.choices); });
        if (!keys.length || keys.some(function (x) { return x < 0; })) { problems.push({ row: rowNo, message: 'Could not read the correct answers ("' + correct + '"). Use letters like A; C.' }); return; }
        row.correctIndexes = keys;
      } else if (type === 'truefalse') {
        if (!question && text) row.q = text;
        var tv = norm(correct);
        if (/^(t|true|yes|1)$/.test(tv)) row.correctIndex = 0;
        else if (/^(f|false|no|0)$/.test(tv)) row.correctIndex = 1;
        else { problems.push({ row: rowNo, message: 'Correct answer must be True or False.' }); return; }
        if (!row.q) { problems.push({ row: rowNo, message: 'No statement.' }); return; }
      } else if (type === 'highlight') {
        row.text = text || extra || '';
        if (!row.text && /\s/.test(question) && !correct) { problems.push({ row: rowNo, message: 'No pasuk text.' }); return; }
        var toks = tokenize(row.text), used = {}, picks = [], miss = [];
        splitList(correct.replace(/,/g, ';')).forEach(function (w) {
          var want = norm(w), hit = -1;
          for (var z = 0; z < toks.length; z++) if (!used[z] && norm(toks[z]) === want) { hit = z; break; }
          if (hit < 0) miss.push(w); else { used[hit] = 1; picks.push(hit); }
        });
        if (miss.length) { problems.push({ row: rowNo, message: 'Word not found in the text: ' + miss.join(', ') }); return; }
        row.correctWords = picks;
        if (!question) row.q = '';
      } else if (type === 'gap') {
        var sentence = text || question;
        if (text && question && !/\[\[|_{3,}/.test(question)) row.q = question; else if (!text) row.q = '';
        var parsed = parseGapMarkup(sentence);
        if (parsed.answers.length) row.markup = sentence;
        else {
          var answerList = splitList(correct), n = gapCount(sentence), pieces = gapParts(sentence), m = pieces[0];
          for (var g = 1; g < pieces.length; g++) m += '[[' + (answerList[g - 1] || '').replace(/\//g, '|') + ']]' + pieces[g];
          if (!n) { problems.push({ row: rowNo, message: 'No blank found. Use ___ or [[word]] in the sentence.' }); return; }
          row.markup = m;
        }
        var wordBank = choices.length ? choices : splitList(extra);
        if (wordBank.length) { row.gapMode = 'dropdown'; row.options = wordBank; }
      } else if (type === 'freetext') {
        if (!question && text) row.q = text;
        row.modelAnswer = correct;   // optional: the teacher's own model answer, only for marking help
        if (!row.q) { problems.push({ row: rowNo, message: 'No question.' }); return; }
      } else if (type === 'sorter') {
        row.items = choices.slice(0, LIMITS.sorterMax + 2);
      } else if (type === 'categorizer') {
        row.categories = splitList(extra);
        var assigns = splitList(correct.replace(/,/g, ';'));
        row.items = choices.map(function (t3, ii) {
          var a = assigns[ii], ca = a === undefined ? -1 : (function () { var li = letterIndex(a); if (li >= 0 && li < row.categories.length && /^[A-Ha-h1-8]$/.test(a.trim())) return li; return row.categories.map(norm).indexOf(norm(a)); })();
          return { t: t3, c: ca };
        });
        if (row.items.some(function (it) { return it.c < 0; })) { problems.push({ row: rowNo, message: 'Each item needs a group in the Correct column (1, 2, … or the group name).' }); return; }
      }
      row.hint = hintCell; row.explanation = explainCell; row.points = pointsCell;
      var res = cleanQuestion(row, skill);
      if (!res.question && pointsCell && res.problems.length === 1 && /^Points must/.test(res.problems[0])) {
        // a bad Points value never costs the teacher the question: import it and say so
        warnings.push({ row: rowNo, message: 'Points "' + pointsCell + '" is not a number above 0, so it was left out.' });
        row.points = ''; res = cleanQuestion(row, skill);
      }
      if (!res.question) { problems.push({ row: rowNo, message: res.problems[0] }); return; }
      res.question.skillType = skill;
      questions.push({ question: res.question, row: rowNo });
    });
    return { questions: questions, problems: problems, warnings: warnings, hasHeader: hasHeader };
  }

  var SAMPLE_PASUK = 'וַיֵּרָא אֵלָיו ה\' בְּאֵלֹנֵי מַמְרֵא וְהוּא יֹשֵׁב פֶּתַח הָאֹהֶל.';
  // Columns: Type, Question, Choice A–F, Correct answer, Text, Extra, Hint, Explanation, Points (the last three are optional).
  var SAMPLE_ROWS = [
    ['Type', 'Question', 'Choice A', 'Choice B', 'Choice C', 'Choice D', 'Choice E', 'Choice F', 'Correct answer', 'Text', 'Extra', 'Hint', 'Explanation', 'Points'],
    ['Multiple choice', 'Where was Avraham sitting?', 'At the opening of the tent', 'Under a palm tree', 'On a camel', '', '', '', 'A', '', '', 'Think about the heat of the day.', 'The posuk says he sat at the opening of the tent (Bereishis 18:1).', '1'],
    ['Checkboxes', 'Which of these did Avraham give the guests? (pick all that apply)', 'Water', 'Bread', 'Gold', 'Calf', '', '', 'A; B; D', '', '', 'There are three right answers.', 'He gave them water, bread and a calf.', '2'],
    ['True/False', 'Avraham ran to greet the three men.', '', '', '', '', '', '', 'True', '', '', '', 'The posuk says he ran to meet them.', ''],
    ['Highlight', 'Tap the word that means "the tent".', '', '', '', '', '', '', 'הָאֹהֶל', SAMPLE_PASUK, '', 'It is the last word.', '', ''],
    ['Fill in the gap', 'Type the missing word.', '', '', '', '', '', '', 'tent', 'Avraham sat at the opening of the ___.', '', '', '', ''],
    ['Fill in the gap', 'Choose the missing word.', 'tent', 'house', 'cave', '', '', '', 'tent', 'Avraham sat at the opening of the ___.', '', '', '', ''],
    ['Fill in the gap', 'Fill in both gaps.', '', '', '', '', '', '', 'tent; heat', 'Avraham sat at the opening of the ___ in the ___ of the day.', '', 'Two words, one for each gap.', '', '2'],
    ['Sorter', 'Put these in the order they happened.', 'Avraham saw three men', 'He ran to greet them', 'He brought them water', 'They ate under the tree', '', '', '', '', '', 'List them in the CORRECT order; students see them mixed up.', '', ''],
    ['Categorizer', 'Sort each item into the right group.', 'Water', 'Bread', 'Camel', 'Lion', '', '', '1; 1; 2; 2', '', 'Food and drink; Animals', '', '', ''],
    ['Free text', 'Why did Avraham run to greet the guests?', '', '', '', '', '', '', 'He loved doing chesed for guests.', '', '', 'Think about hachnasas orchim.', '', '']
  ];
  function sampleRows() { return SAMPLE_ROWS.map(function (r) { return r.slice(); }); }
  function sampleCSV() { return toCSV(SAMPLE_ROWS); }
  // The second sheet of the Excel sample, and the text of the help panel.
  var TYPE_HELP = [
    ['Multiple choice', 'Fill Choice A–D, then write the letter of the right one in Correct answer (A, B, C or D).'],
    ['Checkboxes', 'Fill Choice A–F, then put every right letter in Correct answer, separated by ";" — for example A; C; D.'],
    ['True/False', 'Write the statement in Question, and True or False in Correct answer.'],
    ['Highlight', 'Put the pasuk in Text, and the word(s) students must tap in Correct answer (separate several with ";").'],
    ['Fill in the gap', 'Put the sentence in Text with ___ for each gap, and the answers in Correct answer separated by ";" (one per gap; use "|" for another accepted answer). Fill Choice A–F too and students pick from a drop-down.'],
    ['Free text', 'Write the question in Question. Students type their own answer and you mark it. Correct answer is optional: your model answer, only shown to you while marking.'],
    ['Sorter', 'List the items in Choice A–F in the CORRECT order. Students see them mixed up and drag them into order.'],
    ['Categorizer', 'Put the group names in Extra separated by ";". List the items in Choice A–F. In Correct answer give each item’s group number, in the same order — for example 1; 1; 2; 2.']
  ];
  var COLUMN_HELP = [
    ['Type', 'The kind of question (see the list below). If you leave it empty, a question with choices is multiple choice.'],
    ['Question', 'The question or instruction students read. For True/False it is the statement.'],
    ['Choice A – Choice F', 'Answer choices, or the items for Sorter and Categorizer. Leave unused ones empty.'],
    ['Correct answer', 'What is right — see each type below.'],
    ['Text', 'The pasuk (Highlight) or the sentence with gaps (Fill in the gap).'],
    ['Extra', 'The group names for Categorizer, separated by ";".'],
    ['Hint (optional)', 'A short hint students can open before they answer.'],
    ['Explanation (optional)', 'Shown to students after the answer is revealed, and in their review.'],
    ['Points (optional)', 'How much the question is worth. It is saved with the question for your reference; for now every question still counts equally in the score.']
  ];
  function helpRows() {
    var rows = [['How to fill this in', ''], ['', ''], ['Columns', ''], ['Column', 'What to write']];
    COLUMN_HELP.forEach(function (r) { rows.push(r.slice()); });
    rows.push(['', ''], ['Question types', ''], ['Type', 'What to fill in']);
    TYPE_HELP.forEach(function (r) { rows.push(r.slice()); });
    rows.push(['', ''], ['Tips', '']);
    rows.push(['', 'Keep the first row (the headings). Delete the example rows and type your own.']);
    rows.push(['', 'You can also copy rows from Google Sheets and paste them into the Import box.']);
    rows.push(['', 'Hebrew without nekudos is fine; the audio is prepared for you when the quiz is saved.']);
    return rows;
  }

  return {
    TYPE_IDS: TYPE_IDS, LABELS: LABELS, HINTS: HINTS, ICONS: ICONS, PARTIAL: PARTIAL, LIMITS: LIMITS,
    arr: arr, typeOf: typeOf, norm: norm, sameTyped: sameTyped, meaningScore: meaningScore, tokenize: tokenize, gapCount: gapCount, gapParts: gapParts,
    permutation: permutation, publicQuestion: publicQuestion, grade: grade,
    pointsOf: pointsOf, answerOf: answerOf, status: status, fmtPoints: fmtPoints,
    keyText: keyText, answerText: answerText, questionLine: questionLine,
    parseGapMarkup: parseGapMarkup, gapMarkup: gapMarkup, blankRow: blankRow, toEditor: toEditor,
    cleanQuestion: cleanQuestion, clean: clean, label: describeBlank,
    parseCSV: parseCSV, toCSV: toCSV, importRows: importRows, sampleCSV: sampleCSV, sampleRows: sampleRows, helpRows: helpRows, TYPE_HELP: TYPE_HELP, COLUMN_HELP: COLUMN_HELP, typeFromWord: typeFromWord
  };
});
