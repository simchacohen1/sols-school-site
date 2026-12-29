'use strict';
// Automatic ticks for homework parts that a tool can see being finished (#1574). Pure: no database access.
// The server reads the boy's own saved work and the assignment's own settings (never the address the page was opened
// with), so work done straight from the tool's normal page counts, just as work opened from the homework link does.
// Posuk Practice for now; Mishnayos, Rashi Letters, Shoroshim, Quiz Center and Chazara follow the same pattern later.
// This file is copied unchanged into homework-staging/ (a test keeps them equal).

const SKILL_NAMES = { reading: 'Reading', translate: 'Translate', understand: 'Understand (Chumash Chidon)' };
const filled = v => !!(v && typeof v === 'object' && Object.keys(v).length);
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Which skills of a saved Posuk Practice try (posukPractice/attempts) count. Tries are written by the boy's own browser, so they
// are trusted no further than the old homework link was (it ticked on the page's word), and only for what the page itself treats
// as finished. Reading never counts from a try: only from a recording the server saw sent (below), so a draft, a failed send
// or a hand-made try can never give Reading. Translate counts from a try only when every chunk was graded (the page writes
// translationChunkResults only then), not from a score alone. Understand counts only when every question was answered.
const answered = a => (filled(a.questionResults) ? Object.keys(a.questionResults).length : 0);
const TRY_COUNTS = {
  translate: a => filled(a.translationChunkResults),
  understand: a => num(a.questionTotal) > 0 && answered(a) >= num(a.questionTotal)
};

// Can this part be ticked by the site from saved work?
const tracked = item => !!item && item.type === 'posuk' && !!item.details && num(item.details.perek) > 0 && num(item.details.from) > 0;

// A sent recording (posukPractice/submissions/<boy>/<id>) is written only by the server, when it is really sent.
// It covers Reading and Translate together (one recording does both since #694).
// Which class saved work belongs to: its own class, or (older work saved without one) his only class, when his membership list
// shows exactly this one class. A boy in two classes, or whose classes are unknown: work without a class is not counted, so it is
// never credited twice or guessed; the teacher can still tick it by hand.
function inClass(rec, want) {
  if (rec.classId) return rec.classId === want.classId;
  if (want.oneClass) return true;
  want.noClass = true;
  return false;
}
function submissionCovers(sub, want) {
  if (!sub || typeof sub !== 'object' || sub.unit === 'mishnah' || sub.status === 'deleted') return null;
  // Only the boy's own send counts. Anything a teacher entered or attached for him (#1589: "Heard by teacher", "Uploaded by
  // teacher") is not his submission and never ticks homework by itself.
  if (sub.source && sub.source !== 'student') return null;
  if (sub.enteredBy || sub.uploadedBy || sub.teacherEntered) return null;
  if (num(sub.submittedAt) < want.since || num(sub.submittedAt) > want.now) return null;
  if ((sub.sefer || 'Bereishis') !== want.sefer || num(sub.perek) !== want.perek) return null;
  if (!inClass(sub, want)) return null; // sent while signed in to another class
  return { start: num(sub.startPosuk), end: num(sub.endPosuk || sub.startPosuk) };
}
function tryCovers(a, want) {
  if (!a || typeof a !== 'object' || a.combinedDiscarded === true) return null;
  if (num(a.timestamp) < want.since || num(a.timestamp) > want.now) return null; // a date in the future was not made by the page
  if ((a.sefer || 'Bereishis') !== want.sefer || num(a.perek) !== want.perek) return null;
  if (!inClass(a, want)) return null;
  return { start: num(a.posukStart), end: num(a.posukEnd || a.posukStart) };
}

const skillsOf = item => (Array.isArray(item.details.skills) && item.details.skills.length ? item.details.skills : ['reading']);

// item: a posuk homework part. since: work saved before this does not count (when the homework was given, or later).
// now: the server's time. classId: the homework's class. soleClass: his only class (null when two or more, or unknown).
// submissions / attempts: the boy's own records (attempts may be null when not needed).
// Returns { complete, skills: {reading: {done, total}}, left: 'Reading 2/3 · Translate 0/3' }.
function posukProgress({ item, since, now, classId, soleClass = null, submissions, attempts }) {
  const d = item.details, from = num(d.from), to = num(d.to || d.from), total = to - from + 1;
  const skills = skillsOf(item);
  const want = { since: num(since), now: Number.isFinite(Number(now)) ? Number(now) : Infinity, classId, oneClass: !!classId && soleClass === classId,
    sefer: d.sefer || 'Bereishis', perek: num(d.perek), noClass: false };
  const covered = {};
  skills.forEach(k => { covered[k] = new Set(); });
  const add = (k, span) => { if (!span || !covered[k]) return; for (let v = Math.max(span.start, from); v <= Math.min(span.end, to); v++) covered[k].add(v); };
  Object.values(submissions || {}).forEach(sub => { const span = submissionCovers(sub, want); add('reading', span); add('translate', span); });
  Object.values(attempts || {}).forEach(tries => Object.values(tries || {}).forEach(a => {
    const span = tryCovers(a, want);
    if (span) skills.forEach(k => { if (TRY_COUNTS[k] && TRY_COUNTS[k](a)) add(k, span); });
  }));
  const out = {};
  skills.forEach(k => { out[k] = { done: covered[k].size, total }; });
  const complete = total > 0 && skills.every(k => out[k].done >= total);
  const left = complete ? '' : skills.map(k => (SKILL_NAMES[k] || k) + ' ' + out[k].done + '/' + total).join(' · ') +
    (want.noClass ? ' · some older work has no class, so it is not counted by itself (your teacher can tick it)' : '');
  return { complete, skills: out, left };
}

module.exports = { tracked, posukProgress, skillsOf, SKILL_NAMES };
