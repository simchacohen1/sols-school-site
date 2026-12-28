/* Shorashim revamp: word lists (pure, no DOM, no Firebase). A class uses ONE list: a built-in one (lists.json / bank.json) or a teacher's own
   (shorashimPath/<ws>/<class>/lists/<listId>). Whatever the list, it is turned into a "bank" ({entries, levels}) of the same shape the engine and the
   quiz already use, so the path, the placement test, practice and the games all work on exactly the words of the list and nothing else. */
(function (root, factory) {
  const node = typeof require === 'function' && typeof module === 'object', api = factory(node ? require('./quiz.js') : root.ShorashimQuiz, node ? require('./source.js') : root.ShorashimSource);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimLists = api;
})(typeof window !== 'undefined' ? window : globalThis, function (Quiz, Src) {
  'use strict';
  const ID_RE = /^[a-z0-9-]{3,40}$/;
  const MIN = 6, MAX = 300, LEVEL = 10, SMALL = 5, MAX_HE = 60, MAX_EN = 80, MAX_NAME = 60;
  const HEB = /[֐-׿]/;
  const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  function hash8(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, '0'); }
  /* a typed word gets a stable id from what it says, so the same word typed twice is the same word (and keeps its progress) */
  const makeId = (he, en) => 'x-' + hash8(clean(he) + '|' + clean(en).toLowerCase());
  const newListId = () => 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* "hebrew | english" per line (also a tab, or " - "). English first is turned around. Returns the words and the lines it could not read. */
  function parseLines(text) {
    const entries = [], bad = [];
    String(text || '').split(/\r?\n/).forEach(raw => {
      const line = clean(raw); if (!line) return;
      let parts = line.includes('|') ? line.split('|') : (raw.includes('\t') ? raw.split('\t') : line.split(/\s[-–—]\s/));
      parts = parts.map(clean).filter(Boolean);
      if (parts.length < 2) { bad.push(line); return; }
      let he = parts[0], en = parts.slice(1).join(' / ');
      if (!HEB.test(he) && HEB.test(en)) { const t = he; he = en; en = t; }
      if (!HEB.test(he) || HEB.test(en) || he.length > MAX_HE || en.length > MAX_EN) { bad.push(line); return; }
      entries.push({ id: makeId(he, en), he, en });
    });
    return { entries, bad };
  }

  /* Problems that would make a list unusable. Every word needs 3 other words with a different meaning to be offered as wrong answers. */
  function validate(entries) {
    const problems = [];
    const list = entries || [];
    if (list.length < MIN) problems.push('A list needs at least ' + MIN + ' words (it has ' + list.length + ').');
    if (list.length > MAX) problems.push('A list can have at most ' + MAX + ' words (it has ' + list.length + ').');
    const ids = new Set();
    list.forEach(e => { if (!ID_RE.test(String(e.id || '')) || ids.has(e.id)) problems.push('Duplicate or bad word: ' + e.he); ids.add(e.id); });
    if (list.length >= MIN && list.length <= MAX && !problems.length) {
      const lone = list.filter(e => list.filter(o => o !== e && !Quiz.sameMeaning(o.en, e.en) && Quiz.hebKey(o.he) !== Quiz.hebKey(e.he)).length < 3);
      if (lone.length) problems.push('Too many words with the same meaning: "' + lone[0].en + '" has too few different words to choose between.');
    }
    return { ok: !problems.length, problems: Array.from(new Set(problems)) };
  }

  /* Levels of 5 (owner 2026-12-22). The words are still laid out in tens, as the boys' saved progress knows them, and every level of 8 to 10 words is cut
     in two; one of 5 to 7 stays whole. So an old level always begins at a new one: level.was = its old number (engine.js, "levels of 5"). Gives a new bank. */
  function halves(bank) {
    if (bank.levelSize === SMALL) return bank;
    const levels = [], of = new Map();
    bank.levels.forEach(l => {
      const cut = l.ids.length >= 8 ? Math.ceil(l.ids.length / 2) : l.ids.length;
      [l.ids.slice(0, cut), l.ids.slice(cut)].filter(ids => ids.length).forEach(ids => { levels.push({ n: levels.length + 1, ids, was: l.n }); ids.forEach(id => of.set(id, levels.length)); });
    });
    const out = Object.assign({}, bank, { levelSize: SMALL, levels, entries: bank.entries.map(e => Object.assign({}, e, { level: of.get(e.id) })) });
    delete out._byId; delete out._qById; return out;
  }

  /* A list of words becomes a bank: first tens in the list's own order (a last level of fewer than 5 words shares its words with the level before, so no level is tiny or over 10), then halves(). */
  function toBank(entries, meta) {
    const list = (entries || []).map(e => ({ id: String(e.id), he: String(e.he), en: String(e.en) }));
    const chunks = [];
    for (let i = 0; i < list.length; i += LEVEL) chunks.push(list.slice(i, i + LEVEL));
    if (chunks.length > 1 && chunks[chunks.length - 1].length < 5) {
      const tail = chunks.pop(), prev = chunks.pop(), all = prev.concat(tail), cut = Math.ceil(all.length / 2);
      chunks.push(all.slice(0, cut), all.slice(cut));
    }
    const out = [], levels = [];
    chunks.forEach((c, i) => { levels.push({ n: i + 1, ids: c.map(e => e.id) }); c.forEach(e => out.push(Object.assign({}, e, { level: i + 1 }))); });
    return halves({ key: meta && meta.key || '', name: meta && meta.name || '', levelSize: LEVEL, entries: out, levels });
  }

  /* what a teacher's list looks like in the database: words keyed by id, with their order */
  const toStored = (name, entries) => ({ name: clean(name).slice(0, MAX_NAME), updatedAt: Date.now(), words: entries.reduce((m, e, i) => { m[e.id] = { he: e.he, en: e.en, o: i }; return m; }, {}) });
  function fromStored(stored) {
    const w = (stored && stored.words) || {};
    return Object.keys(w).filter(id => ID_RE.test(id) && w[id] && w[id].he && w[id].en).sort((a, b) => (w[a].o || 0) - (w[b].o || 0)).map(id => ({ id, he: String(w[id].he), en: String(w[id].en) }));
  }

  /* The list a class is on: { key, name, count, bank }, built from settings (+ the stored custom list when it is one). Never throws: a list that cannot be built gives { error }. */
  function activeFor(o) {
    const settings = o.settings || {}, key = String(settings.listKey || 'vocab1');
    const meta = (o.builtin || []).find(l => l.key === key);
    if (key === 'vocab1') return { key, name: (meta && meta.name) || 'Vocab Levels 1-3', count: o.vocabBank.entries.length, bank: halves(o.vocabBank) };
    if (meta && meta.entries) return { key, name: meta.name, count: meta.entries.length, bank: toBank(meta.entries, { key, name: meta.name }) };
    const perek = Src.perekOf(key);   // one perek (source.js); perakim = perakim.json
    if (perek) { if (!o.perakim) return { key, error: 'The perek your teacher chose could not be loaded.' }; const bank = perekBank(o.perakim, perek, halves(o.vocabBank).entries); return { key, perek, name: 'Perek ' + perek, count: bank.entries.length, bank }; }
    if (/^c-[a-z0-9]{3,38}$/.test(key)) {
      const entries = fromStored(o.custom), v = validate(entries);
      if (!entries.length) return { key, error: 'The list your teacher chose could not be found.' };
      if (!v.ok) return { key, error: v.problems[0] };
      const name = clean((o.custom && o.custom.name) || settings.listName || 'My list');
      return { key, name, count: entries.length, bank: toBank(entries, { key, name }) };
    }
    return { key, error: 'The list your teacher chose could not be found.' };
  }

  /* Perakim: the words of our lists that appear in one perek (perakim.json), as a bank. A word the class list already has keeps THAT card (its id), so it is the
     same word with the same progress. `same` = the ids of its other cards (Booklet, Perek 18 / 19). */
  function perekBank(data, n, mainEntries) {
    const main = new Map((mainEntries || []).map(e => [e.id, e])), same = {}, used = new Set();
    const entries = ((data && data.perakim && data.perakim[n]) || []).map(id => {
      const w = data.words[id], all = [id].concat(w.same || []), own = all.find(x => main.has(x)), use = own || id;
      same[use] = all.filter(x => x !== use);
      return own ? main.get(own) : { id, he: w.he, en: w.en };
    }).filter(e => !used.has(e.id) && used.add(e.id));
    const bank = toBank(entries, { key: 'b' + n, name: 'Perek ' + n });
    bank.entries.forEach(e => { e.same = same[e.id] || []; });
    return bank;
  }
  /* his progress on a perek's words. A word he only did on another card shows that progress (`borrowed`), until he answers it here. rank: higher is better */
  function perekWords(bank, all, rank) {
    const words = {}, borrowed = {};
    bank.entries.forEach(e => {
      if (all[e.id]) { words[e.id] = all[e.id]; return; }
      const best = (e.same || []).map(id => all[id]).filter(Boolean).sort((a, b) => rank(b) - rank(a))[0];
      if (best) words[e.id] = borrowed[e.id] = best;
    });
    return { words, borrowed };
  }

  /* "View all words": the perek's words with a simple status (mastered, learning or new), mastered ones last, otherwise in the order of the perek */
  function perekList(bank, words, statusOf) {
    const list = bank.entries.map(e => { const s = words[e.id] ? statusOf(words[e.id]) : 'new'; return { e, status: s === 'mastered' || s === 'new' ? s : 'learning' }; });
    return list.filter(x => x.status !== 'mastered').concat(list.filter(x => x.status === 'mastered'));
  }

  /* ---------- the Booklet goes by WEEK, not by level (owner 2026-12-23) ----------
     The 3rd grade booklet is a school-wide program: 6 roots a week, and every Friday a test on all the words up to that week. The teacher sets the week his class
     is in, and it moves up by itself every Sunday unless he turns that off.
     Saved as a small record beside the teacher's own lists (lists/c-bookletweek, one "word": o = the week, en = "auto|stay <the day it was set>"), because teachers
     already write there and the class's boys already read there: the database rules accept no new class setting. It is never shown as a list. */
  const WEEK_ID = 'c-bookletweek', WEEK_WORD = 'booklet-week';
  const DAY = /^\d{4}-\d{2}-\d{2}$/, ms = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  const sundayOf = day => { const t = new Date(ms(day)); return new Date(t.getTime() - t.getUTCDay() * 864e5).toISOString().slice(0, 10); };
  const bookletWeekOf = id => { const m = /^bk-w(\d{2})-/.exec(String(id)); return m ? Number(m[1]) : 0; };
  const weekStored = (week, auto, day) => ({ name: 'Booklet week', updatedAt: Date.now(), words: { [WEEK_WORD]: { he: 'שבוע', en: (auto ? 'auto ' : 'stay ') + day, o: Number(week) } } });
  /* The week it is on this day: { set, week, auto, next }. set = the teacher has chosen one (until then: week 1). next = the Sunday the next week starts, or ''. */
  function weekNow(stored, day, last) {
    const w = ((stored && stored.words) || {})[WEEK_WORD], m = /^(auto|stay) (.+)$/.exec(String((w && w.en) || '')), from = Number(w && w.o);
    if (!m || !DAY.test(m[2]) || !(from >= 1)) return { set: false, week: 1, auto: true, next: '' };
    const auto = m[1] === 'auto', sun = sundayOf(day), moved = auto ? Math.max(0, Math.round((ms(sun) - ms(sundayOf(m[2]))) / 6048e5)) : 0, week = Math.min(last, from + moved);
    return { set: true, week, auto, next: auto && week < last ? new Date(ms(sun) + 6048e5).toISOString().slice(0, 10) : '' };
  }
  /* The booklet's words up to this week, as a bank whose "levels" are weeks in the order he works on them: this week first, then 1, 2, 3... (level.week = which week). */
  function weekBank(entries, week) {
    const of = {}; (entries || []).forEach(e => { const n = bookletWeekOf(e.id); if (n) (of[n] = of[n] || []).push(e); });
    const all = Object.keys(of).map(Number).sort((a, b) => a - b), last = all[all.length - 1], now = Math.max(1, Math.min(last, Number(week) || 1));
    const levels = [], out = [];
    [now].concat(all.filter(n => n < now)).forEach(n => { levels.push({ n: levels.length + 1, week: n, ids: of[n].map(e => e.id) }); of[n].forEach(e => out.push(Object.assign({}, e, { level: levels.length }))); });
    return { key: 'booklet', name: '3rd grade booklet', week: now, weeks: last, entries: out, levels };
  }
  /* His words as practice should see them in the booklet. Until this week's words are done, the earlier weeks' words he is still learning wait
     (mastered ones still come in between, as reviews), but not for ever: once each of this week's words was asked 10 times they join in.
     After that every earlier word comes back at least once each week, because the Friday test covers them all. Nothing here is saved. */
  function weekWords(bank, words, o) {
    const now = new Set(bank.levels[0].ids), since = sundayOf(o.day), out = {}, count = x => Object.values(x || {}).reduce((t, n) => t + (Number(n) || 0), 0);
    const open = o.done || bank.levels[0].ids.every(id => { const w = words[id]; return !!w && (w.s === 'mastered' || count(w.right) + count(w.wrong) >= 10); });
    Object.keys(words).forEach(id => {
      const w = words[id];
      if (w.s !== 'mastered') { if (open || now.has(id)) out[id] = w; return; }
      const last = w.last || '';
      out[id] = o.done && last < since && w.due > since ? Object.assign({}, w, { due: last || since }) : w;
    });
    return out;
  }

  /* ---------- "My previous booklet words" (owner 2026-12-27): the weekly booklet is in SOLS Shoroshim now, and what a boy saved here before stays his ----------
     Perakim saves these few words on their booklet card too (perakim.json; a test keeps this list right), so by themselves they do not show that he used the booklet. */
  const PEREK_CARDS = new Set('02-3 04-4 05-4 05-5 06-3 07-5 07-6 08-5 09-3 10-4 10-6 14-5 15-1 21-1 21-5 22-5 23-6 26-5 27-6 28-4 29-5'.split(' ').map(x => 'bk-w' + x));
  const hasOldBooklet = words => Object.keys(words || {}).some(id => bookletWeekOf(id) && !PEREK_CARDS.has(id));
  /* His saved booklet words, week by week. open = he may practice it now: only in the weeks the class's saved week allows (Week 1 when none is set), exactly as
     before. The later ones are only to look at. A word he never saved is never in it. */
  function oldBooklet(entries, words, week) {
    const weeks = new Map(), ids = [];
    (entries || []).forEach(e => { const n = bookletWeekOf(e.id); if (!n || !(words || {})[e.id]) return; if (!weeks.has(n)) weeks.set(n, { week: n, open: n <= week, words: [] }); weeks.get(n).words.push(e); if (n <= week) ids.push(e.id); });
    return { weeks: Array.from(weeks.values()).sort((a, b) => a.week - b.week), open: ids };
  }
  /* The bank for practicing them: its "levels" hold only words he saved, so practice never finds a new one. The other words of the open weeks are there only as
     the other answers of a question. part = he did not save the whole week, so finishing it is not a finished week. null = nothing he may practice now. */
  function oldBookletBank(entries, words, week) {
    const all = weekBank(entries, week), saved = new Set(oldBooklet(entries, words, all.week).open), levels = [];
    all.levels.slice().sort((a, b) => a.week - b.week).forEach(l => { const ids = l.ids.filter(id => saved.has(id)); if (ids.length) levels.push({ n: levels.length + 1, week: l.week, ids, part: ids.length < l.ids.length }); });
    if (!levels.length) return null;
    const at = new Map(); levels.forEach(l => l.ids.forEach(id => at.set(id, l.n)));
    return { key: 'booklet', name: 'Previous booklet words', week: all.week, weeks: all.weeks, entries: all.entries.map(e => Object.assign({}, e, { level: at.get(e.id) || 0 })), levels };
  }

  return { bookletWeekOf, PEREK_CARDS, hasOldBooklet, oldBooklet, oldBookletBank, WEEK_ID, sundayOf, weekStored, weekNow, weekBank, weekWords, perekBank, perekWords, perekList, ID_RE, MIN, MAX, LEVEL, MAX_NAME, hebKey: Quiz.hebKey, makeId, newListId, parseLines, validate, toBank, halves, toStored, fromStored, activeFor, hash8 };
});
