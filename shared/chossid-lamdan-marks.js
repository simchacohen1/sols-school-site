/* A Chossid is a Lamdan: weekly draft helpers (pure functions, no Firebase, no page).
   Used by sync-to-nigri/chossid-lamdan.html and tests/chossid-lamdan-marks.test.cjs.

   A week is Sunday to Saturday; the mark is dated that week's Friday and named after that Shabbos's parsha.
   The suggested mark comes from the boy's Student Rewards Daily Points ratings for Learning and Participation that week
   (Excellent 4, Good 3, Fair 2, Needs Improvement 1), put on the principal's scale and leaning generous:
     100 = Outstanding, 90-99 = Very Good to Excellent, 80-89 = Satisfactory to Good, below 80 = Needs Improvement.
   The teacher can change every mark and comment before it is sent. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ChossidLamdanMarks = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  function parse(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); if (!m) return null;
    const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return t.getUTCMonth() === +m[2] - 1 ? t : null;
  }
  const fmt = t => t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
  function addDays(iso, n) { const t = parse(iso); if (!t) return null; t.setUTCDate(t.getUTCDate() + n); return fmt(t); }
  // Sunday that starts the week holding this day.
  function sundayOf(iso) { const t = parse(iso); return t ? addDays(iso, -t.getUTCDay()) : null; }
  // The Friday of the week holding this day (a Saturday belongs to the week that just ended).
  function fridayOf(iso) { const s = sundayOf(iso); return s ? addDays(s, 5) : null; }
  // Every day of that week, Sunday to Friday (the days Daily Points can be saved).
  function weekDates(fridayIso) { const s = sundayOf(fridayIso); return s ? [0, 1, 2, 3, 4, 5].map(i => addDays(s, i)) : []; }
  function nyToday(now) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now ? new Date(now) : new Date());
  }

  const RATING_POINTS = { Excellent: 4, Good: 3, Fair: 2, 'Needs Improvement': 1, Average: 2, Poor: 1 };
  // Average rating points (1-4) -> mark. Good all week = 95, Excellent all week = 100, Fair = 86, Needs Improvement = 78.
  const CURVE = [[1, 78], [2, 86], [3, 95], [4, 100]];
  function markFromPoints(p) {
    if (p == null || !isFinite(p)) return null;
    p = Math.max(1, Math.min(4, p));
    for (let i = 1; i < CURVE.length; i++) {
      if (p <= CURVE[i][0]) { const a = CURVE[i - 1], b = CURVE[i]; return Math.round(a[1] + (b[1] - a[1]) * (p - a[0]) / (b[0] - a[0])); }
    }
    return 100;
  }
  const isLearning = n => /learn/i.test(String(n || ''));
  const isParticipation = n => /particip/i.test(String(n || ''));
  const avg = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

  // ratingsByDate: { 'YYYY-MM-DD': { <categoryKey>: { category, rating } } } (Student Rewards dailyRatings for one boy and class).
  // absentByDate: { 'YYYY-MM-DD': true } for days he was marked absent. Only the Learning and Participation ratings count.
  function summarize(ratingsByDate, dates, absentByDate) {
    const learn = [], part = [];
    (dates || []).forEach(d => {
      if (absentByDate && absentByDate[d]) return;
      Object.values((ratingsByDate && ratingsByDate[d]) || {}).forEach(r => {
        if (!r) return;
        const pts = RATING_POINTS[r.rating];
        if (pts == null) return;
        if (isLearning(r.category)) learn.push(pts); else if (isParticipation(r.category)) part.push(pts);
      });
    });
    const l = avg(learn), p = avg(part), all = avg(learn.concat(part));
    return { learning: l, participation: p, points: all, days: Math.max(learn.length, part.length), mark: markFromPoints(all) };
  }

  const DEFAULT_MARK = 95; // no Learning or Participation ratings that week: "Good", for the teacher to confirm
  function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  const pick = (arr, seed) => arr[hash(String(seed)) % arr.length];

  const COMMENTS = {
    top: [
      'Outstanding week! Excellent learning and participation, and a real example for the class.',
      'Wonderful week — excellent focus in learning and active, thoughtful participation.',
      'Excellent effort and class involvement this week. Keep it up!'
    ],
    high: [
      'Very good week! Nice participation and sincere effort in learning.',
      'Great effort this week — a pleasure to have in class. Well done!',
      'Very nice learning and participation this week. Proud of the effort!'
    ],
    mid: [
      'A good week with nice effort. Looking forward to even more participation next week!',
      'Good effort this week. Growing nicely in learning and participation.',
      'Nice work this week. Every step forward counts — keep going!'
    ],
    low: [
      'A step forward this week. We are working together on focus and participation, and I know there is real potential to shine.',
      'Making an effort this week. With continued encouragement I see real growth ahead!'
    ]
  };
  // One short positive comment. learning / participation are average rating points (or null); seed keeps each student's wording steady.
  function commentFor(points, learning, participation, seed) {
    if (points == null) return pick(COMMENTS.high, seed);
    const tier = points >= 3.6 ? 'top' : points >= 2.8 ? 'high' : points >= 2 ? 'mid' : 'low';
    let c = pick(COMMENTS[tier], seed);
    if (tier === 'mid' || tier === 'high') {
      if (learning != null && participation != null && Math.abs(learning - participation) >= 0.75) {
        c += learning > participation ? ' Learning was especially strong.' : ' Participation was especially strong.';
      }
    }
    return c;
  }

  // A draft that was not sent yet, brought up to date with this week's ratings (they keep coming in after the draft was first made).
  // fresh = the same week built again now: { key: row }. unread = keys whose ratings could not be read just now: those rows stay as they are.
  // A boy the teacher changed keeps the teacher's mark and comment; only his ratings columns move. A boy new on the class list is added.
  // Nobody is taken out. Returns { students, changed: [names whose mark or comment is new], touched: true when anything differs }.
  function refreshStudents(students, fresh, unread) {
    const out = Object.assign({}, students), changed = [], skip = new Set(unread || []); let touched = false;
    const same = (a, b) => (a == null ? null : a) === (b == null ? null : b);
    Object.keys(fresh || {}).forEach(k => {
      if (skip.has(k) && out[k]) return;
      const old = out[k], now = fresh[k];
      if (!old) { out[k] = now; changed.push(now.name); touched = true; return; }
      const next = Object.assign({}, old, { learning: now.learning, participation: now.participation, noRatings: now.noRatings });
      if (!old.edited) { next.mark = now.mark; next.comment = now.comment; }
      const newMark = String(next.mark) !== String(old.mark) || next.comment !== old.comment;
      if (newMark) changed.push(old.name);
      if (newMark || !same(old.learning, next.learning) || !same(old.participation, next.participation) || !!old.noRatings !== !!next.noRatings) { out[k] = next; touched = true; }
    });
    return { students: out, changed, touched };
  }

  // Hebcal titles ("Parshas Vayeshev") for the Shabbos after the Friday; the page fetches it, this only tidies the text.
  function parshaName(title) {
    const t = String(title || '').replace(/^\s*(Parashat|Parshas|Parashah|Parsha)\s+/i, '').trim();
    return t ? 'Parshas ' + t : '';
  }
  function weekLabel(fridayIso) { return fridayIso; }
  function draftId(fridayIso) { return String(fridayIso); }
  function keyOfName(name) { return String(name || '').replace(/[.#$\/\[\]]/g, '_').trim(); }

  return { addDays, sundayOf, fridayOf, weekDates, nyToday, markFromPoints, summarize, commentFor, refreshStudents, parshaName, weekLabel, draftId, keyOfName, DEFAULT_MARK, RATING_POINTS };
});
