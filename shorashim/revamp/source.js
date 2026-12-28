/* Shorashim: the ONE learning source of a class (owner 2026-12-28). The teacher alone chooses it: the regular path (vocab1), one perek of Bereishis, or a list.
   Pure: no DOM, no Firebase.
   A perek is saved as listKey "c-perek12": the database rules accept a key of that shape already, so nothing in them changes. It is a name only, never a stored list.
   Every word keeps its own progress on every source. The saved starting level (profile.start, one for each boy) is different: it is a place in ONE list. So each
   switch is written down beside the class's lists (lists/c-sourcelog, one small "word" for each switch: en = "<from> <to> <when> <the setting's time before>"), and a
   level counts only on the list the class was on when the boy got it. On any other list his place comes from the words he mastered, and the saved level is left alone.
   Switching never asks for a word check. (Before 2026-12-28 it did, by a retake note with the same time as the setting: that note is not a request any more.) */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimSource = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const LOG_ID = 'c-sourcelog', PATH = 'vocab1', PEREK = /^c-perek([1-9]|[1-4][0-9]|50)$/, KEY = /^[a-z0-9-]{3,40}$/;
  const perekOf = key => { const m = PEREK.exec(String(key || '')); return m ? m[1] : ''; };
  const perekKey = n => { const k = 'c-perek' + n; if (!PEREK.test(k)) throw new Error('no perek ' + n); return k; };
  const kindOf = key => (key === PATH ? 'path' : perekOf(key) ? 'perek' : key === 'booklet' ? 'booklet' : 'list');

  /* one switch, as it is written: { id, word } */
  function entry(from, to, at, before) {
    if (!KEY.test(from) || !KEY.test(to)) throw new Error('bad list');
    const en = [from, to, at, Number(before) || 0].join(' '); if (en.length > 80) throw new Error('bad list');
    return { id: 's-' + at, word: { he: 'מקור', en, o: 0 } };
  }
  /* the switches, oldest first. A switch made by an older page, which writes none, is worked out from the setting itself. */
  function readLog(stored, settings) {
    const s = settings || {}, key = String(s.listKey || PATH);
    const log = Object.values((stored && stored.words) || {}).map(w => String((w && w.en) || '').split(' ')).filter(x => x.length === 4 && KEY.test(x[0]) && KEY.test(x[1]) && Number(x[2]) > 0)
      .map(x => ({ from: x[0], to: x[1], at: Number(x[2]), before: Number(x[3]) || 0 })).sort((a, b) => a.at - b.at);
    const last = log[log.length - 1];
    if (last && last.to !== key) log.push({ from: last.to, to: key, at: Math.max(last.at + 1, Number(s.updatedAt) || 0), before: last.at });
    return log;
  }
  /* the list the class was on at this time */
  function sourceAt(log, t, key) { if (!log.length) return key; let on = log[0].from; log.forEach(e => { if (e.at <= t) on = e.to; }); return on; }

  /* What counts for this boy on the class's list now.
     data = his saved record. Gives { profile, teacher, unlocked } to work out his place with; own = his saved level belongs to this list; first = he never had a level and
     the regular path still finds one for him with a word check; keep = the saved level belongs to another list: it is never written over. */
  function view(o) {
    const d = o.data || {}, p = d.profile || {}, t = d.teacher || {}, u = (d.points && d.points.unlocked) || {}, s = o.settings || {}, key = String(s.listKey || PATH), log = readLog(o.log, s);
    const placedAt = Number(p.placedAt) || 0, retakeAt = Number(t.retakeAt) || 0, had = Number(p.start) >= 1;
    const oldSwitch = new Set(log.map(e => e.at).concat(log.map(e => e.before), log.length ? [] : [Number(s.updatedAt) || 0]).filter(Boolean));
    const bySwitch = retakeAt > placedAt && oldSwitch.has(retakeAt);   // the note an old switch left, not a request by the teacher
    const own = had && !bySwitch && sourceAt(log, placedAt, key) === key;
    const teacher = {}; if (retakeAt && !bySwitch && (own || key === PATH)) teacher.retakeAt = retakeAt;
    if (Number(t.startLevel) >= 1 && (own || key === PATH) && sourceAt(log, Number(t.updatedAt) || 0, key) === key) { teacher.startLevel = t.startLevel; teacher.updatedAt = t.updatedAt; }
    const unlocked = {}; Object.keys(u).forEach(k => { if (!/^retestb?:/.test(k) || sourceAt(log, Number(u[k]) || 0, key) === key) unlocked[k] = u[k]; });
    if (own) return { profile: p, teacher, unlocked, own: true, first: false, keep: false };
    const first = key === PATH && !had, side = {}; ['theme', 'totalActiveSeconds', 'lastActive', 'audioOn', 'createdAt'].forEach(k => { if (p[k] != null) side[k] = p[k]; });
    const asked = !!teacher.startLevel || (Number(teacher.retakeAt) || 0) > placedAt;   // on the regular path the teacher may still give him a level, or ask for a check
    return { profile: first || asked ? side : Object.assign({ start: 1 }, side), teacher, unlocked, own: false, first, keep: !first && !asked };
  }
  return { LOG_ID, PATH, perekOf, perekKey, kindOf, entry, readLog, sourceAt, view };
});
