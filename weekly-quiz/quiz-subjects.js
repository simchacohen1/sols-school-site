/* Quiz Center: subject tags for the teacher's quiz list (Chumash, Shorashim, Mishnayos, Halacha, Yiddish, Other).
 * A quiz's subject is its own `subject` field when the teacher picked one; otherwise it comes from the quiz's Topic
 * (skillType), so every old quiz already has a sensible tag. The Topic itself is never changed by a subject tag
 * (it still decides how questions are checked). Also: spotting quizzes that were named automatically
 * ("Any subject – Dec 11"), and the class average of a given quiz. Works in the browser (window.WQSubjects) and in node. */
(function (root) {
  'use strict';
  const SUBJECTS = [
    { id: 'chumash', label: 'Chumash', icon: '📜' },
    { id: 'shorashim', label: 'Shorashim', icon: '🌱' },
    { id: 'mishnayos', label: 'Mishnayos', icon: '📘' },
    { id: 'halacha', label: 'Halacha', icon: '⚖️' },
    { id: 'yiddish', label: 'Yiddish', icon: '🗣️' },
    { id: 'other', label: 'Other', icon: '✏️' },
  ];
  const BY_ID = Object.fromEntries(SUBJECTS.map(s => [s.id, s]));
  const FROM_TOPIC = { shorashim: 'shorashim', translation: 'chumash', comprehension: 'chumash', integrated: 'chumash', mixed: 'chumash', general: 'other' };

  function subjectOf(q) {
    q = q || {};
    if (BY_ID[q.subject]) return q.subject;
    return FROM_TOPIC[q.skillType] || (q.skillType ? 'other' : 'chumash');
  }
  function info(id) { return BY_ID[id] || BY_ID.other; }

  // Names the page makes up when a quiz is saved without a title: "<Topic> – <Mon d>" (see suggestQuizTitle).
  const AUTO_TOPICS = ['Any subject', 'Shoroshim', 'Chumash Translation', 'Chumash Comprehension', 'Chumash'];
  const AUTO_RE = new RegExp('^(' + AUTO_TOPICS.join('|') + ') [–-] [A-Z][a-z]{2} \\d{1,2}$');
  function isAutoTitle(title) { return AUTO_RE.test(String(title || '').trim()); }

  // Class average of the boys who finished: the mean of their percentages (rounded), or null when nobody finished.
  // pctOf(studentId) gives one boy's percent; pending marks (typed answers not marked yet) are reported separately.
  function classAverage(finishedIds, pctOf) {
    const pcts = (finishedIds || []).map(pctOf).filter(p => typeof p === 'number' && isFinite(p));
    if (!pcts.length) return null;
    return Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length);
  }

  const api = { SUBJECTS, subjectOf, info, isAutoTitle, classAverage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WQSubjects = api;
})(typeof window !== 'undefined' ? window : this);
