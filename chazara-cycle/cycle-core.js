/*
 * Chazara cycle: the pure rules (no Firebase, no screen), unit tested in tests/chazara-cycle-core.test.cjs.
 *
 * A boy's cycle is the pesukim his class learned (the teacher's choice, taughtKeys; owner, 27 Dec 2026), always in Torah
 * order. Before that choice existed boys added pesukim themselves; those saved pesukim are kept and shown only while the
 * class has no choice. His place is the NEXT pasuk to review. In a session, reading his place aloud and pressing Next moves
 * it on (advance); past the last pasuk the cycle starts again (a new round).
 *
 * Saved at posukPractice/chazara/students/<student>/cycle:
 *   { items: { "<Sefer>_<perek>_<pasuk>": { sefer, perek, pasuk, addedAt, reviews?, lastReviewedAt? } },
 *     next: "<key>" | null, round: 1, started: true|absent, updatedAt }
 * Until he saves his first review (started), his place is simply the first pasuk of the cycle in Torah order, so
 * adding pesukim in any order sets him up at the beginning. After that, adding a pasuk never moves his place.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ChazaraCycle = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // Sefer, its Sefaria name, Hebrew name and number of perakim.
  const SEFORIM = Object.freeze([
    { id: 'Bereishis', sefaria: 'Genesis', hebrew: 'בראשית', perakim: 50 },
    { id: 'Shemos', sefaria: 'Exodus', hebrew: 'שמות', perakim: 40 },
    { id: 'Vayikra', sefaria: 'Leviticus', hebrew: 'ויקרא', perakim: 27 },
    { id: 'Bamidbar', sefaria: 'Numbers', hebrew: 'במדבר', perakim: 36 },
    { id: 'Devarim', sefaria: 'Deuteronomy', hebrew: 'דברים', perakim: 34 }
  ]);
  const SEFER_INDEX = Object.fromEntries(SEFORIM.map((s, i) => [s.id, i]));
  const MAX_ITEMS = 400;
  // Pesukim in each perek, from Sefaria (the same source as the pasuk text, so the numbers always match the text).
  const PESUKIM = Object.freeze({
    Bereishis: [31, 25, 24, 26, 32, 22, 24, 22, 29, 32, 32, 20, 18, 24, 21, 16, 27, 33, 38, 18, 34, 24, 20, 67, 34, 35, 46, 22, 35, 43, 54, 33, 20, 31, 29, 43, 36, 30, 23, 23, 57, 38, 34, 34, 28, 34, 31, 22, 33, 26],
    Shemos: [22, 25, 22, 31, 23, 30, 29, 28, 35, 29, 10, 51, 22, 31, 27, 36, 16, 27, 25, 23, 37, 30, 33, 18, 40, 37, 21, 43, 46, 38, 18, 35, 23, 35, 35, 38, 29, 31, 43, 38],
    Vayikra: [17, 16, 17, 35, 26, 23, 38, 36, 24, 20, 47, 8, 59, 57, 33, 34, 16, 30, 37, 27, 24, 33, 44, 23, 55, 46, 34],
    Bamidbar: [54, 34, 51, 49, 31, 27, 89, 26, 23, 36, 35, 16, 33, 45, 41, 35, 28, 32, 22, 29, 35, 41, 30, 25, 18, 65, 23, 31, 39, 17, 54, 42, 56, 29, 34, 13],
    Devarim: [46, 37, 29, 49, 30, 25, 26, 20, 29, 22, 32, 31, 19, 29, 23, 22, 20, 22, 21, 20, 23, 29, 26, 22, 19, 19, 26, 69, 28, 20, 30, 52, 29, 12]
  });
  function pesukimIn(sefer, perek) { return (PESUKIM[sefer] && PESUKIM[sefer][Number(perek) - 1]) || 0; }

  const seferInfo = id => SEFORIM[SEFER_INDEX[id]] || null;
  function keyOf(sefer, perek, pasuk) { return `${sefer}_${Number(perek)}_${Number(pasuk)}`; }
  function parseKey(key) {
    const m = /^([A-Za-z]+)_(\d{1,3})_(\d{1,3})$/.exec(String(key || ''));
    if (!m || !(m[1] in SEFER_INDEX)) return null;
    const perek = Number(m[2]), pasuk = Number(m[3]);
    if (perek < 1 || pasuk < 1 || perek > seferInfo(m[1]).perakim) return null;
    return { sefer: m[1], perek, pasuk, key: keyOf(m[1], perek, pasuk) };
  }
  function torahPosition(key) {
    const p = parseKey(key);
    return p ? SEFER_INDEX[p.sefer] * 1000000 + p.perek * 1000 + p.pasuk : Infinity;
  }
  const compareKeys = (a, b) => torahPosition(a) - torahPosition(b);

  function normalize(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const items = {};
    for (const [key, value] of Object.entries(src.items || {})) {
      const p = parseKey(key);
      if (!p || p.key !== key) continue;
      const v = value && typeof value === 'object' ? value : {};
      items[key] = { sefer: p.sefer, perek: p.perek, pasuk: p.pasuk, addedAt: Number(v.addedAt) || 0 };
      if (Number(v.reviews) > 0) items[key].reviews = Math.floor(Number(v.reviews));
      if (Number(v.lastReviewedAt) > 0) items[key].lastReviewedAt = Number(v.lastReviewedAt);
    }
    const keys = Object.keys(items).sort(compareKeys);
    let next = typeof src.next === 'string' && items[src.next] ? src.next : (keys[0] || null);
    const round = Math.max(1, Math.floor(Number(src.round) || 1));
    const started = src.started === true;
    if (!started) next = keys[0] || null;
    return { items, next, round, started, updatedAt: Number(src.updatedAt) || 0, log: normalizeLog(src.log, items), sessions: normalizeSessions(src.sessions) };
  }
  // ---- His sessions, for his teacher (owner, 27 Dec 2026): when, how long, and which pesukim he went through ----
  // sessions: { <sessionId>: { at, end, secs, heard, minutes, keys: [...] } }, the last MAX_SESSIONS only.
  //   secs = time on his timer; heard = the seconds his own computer's mic heard him (the points come from the server's own
  //   count, never from this); keys = the pesukim he moved on from with Next after reading them, in order.
  const MAX_SESSIONS = 40;
  const validSessionId = id => /^[A-Za-z0-9_-]{6,40}$/.test(String(id || ''));
  const tenth = v => Math.max(0, Math.round((Number(v) || 0) * 10) / 10);
  function normalizeSessions(raw) {
    const list = Object.entries(raw && typeof raw === 'object' ? raw : {})
      .filter(([id, s]) => validSessionId(id) && s && typeof s === 'object' && Number(s.at) > 0)
      .map(([id, s]) => {
        const keys = (Array.isArray(s.keys) ? s.keys : Object.values(s.keys || {})).map(k => parseKey(k)?.key).filter(Boolean).slice(0, MAX_ITEMS);
        const row = { at: Number(s.at), secs: tenth(s.secs), heard: tenth(s.heard), keys };
        if (Number(s.end) > 0) row.end = Number(s.end);
        if (Number(s.minutes) > 0) row.minutes = Math.floor(Number(s.minutes));
        // Hands-free reading (owner, 28 Dec 2026): hf = he used the Hands-free view; self = where HE SAID he finished (his own
        // tap, never checked): { to, from?, n }. Kept apart from keys (the pesukim he moved through with Next).
        if (s.hf === true) row.hf = true;
        const to = s.self && typeof s.self === 'object' ? parseKey(s.self.to)?.key : null;
        if (to) {
          row.self = { to, n: Math.min(MAX_ITEMS, Math.max(1, Math.floor(Number(s.self.n) || 1))) };
          const from = parseKey(s.self.from)?.key;
          if (from) row.self.from = from;
        }
        return [id, row];
      })
      .sort((a, b) => a[1].at - b[1].at).slice(-MAX_SESSIONS);
    return Object.fromEntries(list);
  }
  // Saves (or updates) one session in his record.
  function recordSession(cycle, id, session) {
    const c = normalize(cycle);
    if (!validSessionId(id) || !session || !(Number(session.at) > 0)) return c;
    c.sessions = normalizeSessions(Object.assign({}, c.sessions, { [id]: session }));
    return c;
  }
  // ---- How many times he reviewed each pasuk (cycle review and extra practice alike) ----
  // log.counts: per pasuk, kept even if the pasuk later leaves his cycle. log.days: pesukim ticked per New York day
  // (the last LOG_DAYS days, for "this week"). log.total: all-time.
  const LOG_DAYS = 70;
  const whole = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
  function normalizeLog(raw, items) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const counts = {}, days = {};
    for (const [key, n] of Object.entries(src.counts || {})) { const p = parseKey(key); if (p && p.key === key && whole(n)) counts[key] = whole(n); }
    // Counts saved on the pasuk itself before the log existed.
    for (const [key, item] of Object.entries(items || {})) if (whole(item.reviews) > (counts[key] || 0)) counts[key] = whole(item.reviews);
    for (const [day, n] of Object.entries(src.days || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(day) && whole(n)) days[day] = whole(n);
    const keep = Object.keys(days).sort().slice(-LOG_DAYS), trimmed = {};
    keep.forEach(d => { trimmed[d] = days[d]; });
    const counted = Object.values(counts).reduce((a, b) => a + b, 0);
    return { counts, days: trimmed, total: Math.max(whole(src.total), counted) };
  }
  // The New York calendar day (YYYY-MM-DD) and its week, Sunday to Saturday (the same week as the teacher report).
  function nyDay(ms) {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
    const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
    return p.year + '-' + p.month + '-' + p.day;
  }
  function weekDays(ms) {
    const [y, m, d] = nyDay(ms).split('-').map(Number), base = Date.UTC(y, m - 1, d), dow = new Date(base).getUTCDay();
    return Array.from({ length: 7 }, (_, i) => new Date(base + (i - dow) * 86400000).toISOString().slice(0, 10));
  }
  // { total, week } pesukim reviewed, and the count for one pasuk.
  function reviewTotals(cycle, nowMs = Date.now()) {
    const log = normalize(cycle).log;
    return { total: log.total, week: weekDays(nowMs).reduce((sum, d) => sum + (log.days[d] || 0), 0) };
  }
  function reviewCount(cycle, key) { return normalize(cycle).log.counts[key] || 0; }
  function sortedKeys(cycle) { return Object.keys(normalize(cycle).items).sort(compareKeys); }

  // Where the boy stands: "2 of 8" means two pesukim of this round are behind him and the next one is the third.
  function position(cycle) {
    const c = normalize(cycle), keys = Object.keys(c.items).sort(compareKeys);
    const index = c.next ? keys.indexOf(c.next) : -1;
    return { size: keys.length, done: Math.max(0, index), next: c.next, nextRef: c.next ? parseKey(c.next) : null, round: c.round, keys };
  }
  // The cycle's pesukim starting from his place, wrapping around once (his next pasuk first).
  function fromPlace(cycle) {
    const { keys, next } = position(cycle);
    const i = Math.max(0, keys.indexOf(next));
    return keys.slice(i).concat(keys.slice(0, i));
  }

  // Finish review (owner, 25 Dec 2026): the boy names the first and last pasuk he reviewed, not a tick per pasuk. Every
  // pasuk of his cycle from first to last counts once, in Torah order, wrapping past the end of the cycle back to its start.
  // Same first and last = one pasuk; the whole round only when he chose "All pesukim". Unknown first = nothing.
  function reviewRange(keys, first, last, wholeRound) {
    const order = [...new Set((Array.isArray(keys) ? keys : []).map(k => parseKey(k)?.key).filter(Boolean))].sort(compareKeys);
    if (!order.length) return [];
    if (wholeRound) return order;
    const i = order.indexOf(parseKey(first)?.key), j = order.indexOf(parseKey(last)?.key);
    if (i < 0) return [];
    if (j < 0) return [order[i]];
    return i <= j ? order.slice(i, j + 1) : order.slice(i).concat(order.slice(0, j + 1));
  }

  function add(cycle, key, nowMs = Date.now()) {
    const c = normalize(cycle), p = parseKey(key);
    if (!p) throw new Error('Not a pasuk: ' + key);
    if (c.items[p.key]) return c;
    if (Object.keys(c.items).length >= MAX_ITEMS) throw new Error('Your cycle is full (' + MAX_ITEMS + ' pesukim).');
    c.items[p.key] = { sefer: p.sefer, perek: p.perek, pasuk: p.pasuk, addedAt: nowMs };
    if (!c.next || !c.started) c.next = Object.keys(c.items).sort(compareKeys)[0];
    c.updatedAt = nowMs;
    return c;
  }
  function remove(cycle, key, nowMs = Date.now()) {
    const c = normalize(cycle);
    if (!c.items[key]) return c;
    const keys = Object.keys(c.items).sort(compareKeys);
    if (c.next === key) {
      // His place moves on to the pasuk after the one taken out (back to the start past the end).
      const i = keys.indexOf(key), rest = keys.filter(k => k !== key);
      c.next = rest.length ? (keys.slice(i + 1)[0] || rest[0]) : null;
      if (rest.length && !keys.slice(i + 1).length) c.round += 1;
    }
    delete c.items[key];
    if (!c.started) c.next = Object.keys(c.items).sort(compareKeys)[0] || null;
    c.updatedAt = nowMs;
    return c;
  }

  // After a session. ticked: the keys he ticked (in any order, may include pesukim not in his cycle).
  // Returns { cycle, moved, extra, newRound } where moved = cycle pesukim his place passed, extra = the rest.
  function applyReviewed(cycle, ticked, nowMs = Date.now()) {
    const c = normalize(cycle);
    const set = new Set((Array.isArray(ticked) ? ticked : []).map(k => parseKey(k)?.key).filter(Boolean));
    const keys = Object.keys(c.items).sort(compareKeys);
    const moved = [];
    let newRound = false;
    if (c.next && keys.length) {
      let i = keys.indexOf(c.next);
      // Walk forward from his place through every pasuk he ticked, at most once round the cycle.
      while (moved.length < keys.length && set.has(keys[i])) {
        moved.push(keys[i]);
        i += 1;
        if (i >= keys.length) { i = 0; c.round += 1; newRound = true; }
      }
      c.next = keys[i];
    }
    const extra = [...set].filter(k => !moved.includes(k)).sort(compareKeys);
    for (const key of set) countOnce(c, key, nowMs);
    if (set.size) c.log = normalizeLog(c.log, c.items);
    if (set.size) { c.updatedAt = nowMs; c.started = true; }
    return { cycle: c, moved, extra, newRound };
  }
  function countOnce(c, key, nowMs) {
    c.log.counts[key] = (c.log.counts[key] || 0) + 1;
    const day = nyDay(nowMs);
    c.log.days[day] = (c.log.days[day] || 0) + 1;
    c.log.total += 1;
    if (!c.items[key]) return;
    c.items[key].reviews = c.log.counts[key];
    c.items[key].lastReviewedAt = nowMs;
  }

  // Going forward (owner, 27 Dec 2026): pressing Next to move on from a pasuk is his own review of it. He makes no other
  // decision: no list to tick afterwards, no "did you finish" question. Called with the pasuk he is moving ON FROM.
  //   * It was his place (his next pasuk): his place moves to the pasuk after it, round and round (past the last pasuk the
  //     cycle starts again, a new round). Saved right away, so the next session starts there, also after a reload.
  //   * Any other pasuk of his list (he went back with Previous, or extra practice): his place stays.
  //   * count: false when this session already counted it (back and forward again never counts twice). A pasuk counted in
  //     the last REVIEW_GAP_MS is not counted again either (a reload, or two tabs).
  // Review progress is not points (owner, 27 Dec 2026): Next counts the pasuk without any mic check. Only the pasuk on the
  // screen (or the marked row in Many pesukim) is ever counted, never one he did not move through. A count says he went
  // through it, not how well, and never that he knows it. Points stay separate: only mic-heard time earns them (server).
  const REVIEW_GAP_MS = 2 * 60 * 1000;
  function advance(cycle, key, nowMs = Date.now(), opts = {}) {
    const c = normalize(cycle), p = parseKey(key);
    const out = { cycle: c, moved: false, counted: false, newRound: false };
    if (!p || !c.items[p.key]) return out;
    const keys = Object.keys(c.items).sort(compareKeys);
    if (c.next === p.key) {
      let i = keys.indexOf(p.key) + 1;
      if (i >= keys.length) { i = 0; c.round += 1; out.newRound = true; }
      c.next = keys[i]; out.moved = true;
    }
    const last = Number(c.items[p.key].lastReviewedAt) || 0;
    if (opts.count !== false && !(last && nowMs - last >= 0 && nowMs - last < REVIEW_GAP_MS)) {
      countOnce(c, p.key, nowMs); c.log = normalizeLog(c.log, c.items); out.counted = true;
    }
    if (out.moved || out.counted) { c.started = true; c.updatedAt = nowMs; }
    return out;
  }

  // Hands-free reading (owner, 28 Dec 2026): he reads from his own Chumash (or the screen) without touching anything. At the
  // end he MAY tap the last pasuk he read ("Where did you finish?"). Only that tap, confirmed by him, moves his place: the
  // next session starts at the pasuk after it, round and round (past the last pasuk his cycle starts again, a new round).
  //   fromKey: the first pasuk shown in the session (where he started), for the self-reported range only.
  //   Returns { cycle, saved, next, range, newRound }. range = the pesukim from fromKey to toKey in his cycle order (just
  //   [toKey] when fromKey is no longer in his list). Nothing is counted as reviewed (log and counts stay as they were):
  //   it is his own report, shown to his teacher as self-reported, never as pesukim moved through or as proof of reading.
  //   roundBefore: when he changes an answer already saved for this session, the round he had before the first answer, so a
  //   changed answer never adds a second new round.
  function finishAt(cycle, fromKey, toKey, nowMs = Date.now(), roundBefore = null) {
    const c = normalize(cycle), p = parseKey(toKey);
    const out = { cycle: c, saved: false, next: c.next, range: [], newRound: false };
    if (!p || !c.items[p.key]) return out;
    if (Number(roundBefore) >= 1) c.round = Math.floor(Number(roundBefore));
    const keys = Object.keys(c.items).sort(compareKeys), j = keys.indexOf(p.key), f = parseKey(fromKey)?.key, i = f ? keys.indexOf(f) : -1;
    out.range = i < 0 ? [p.key] : reviewRange(keys, keys[i], p.key);
    const n = (j + 1) % keys.length;
    // He went past the end of his cycle: the pasuk he finished on is its last, or he started after it (wrapped round).
    if (n === 0 || (i >= 0 && i > j)) { c.round += 1; out.newRound = true; }
    c.next = keys[n]; c.started = true; c.updatedAt = nowMs;
    out.saved = true; out.next = c.next;
    return out;
  }
  // Puts his self-reported finish on this session's row (the row saved when the session ended). No row = nothing.
  function noteSelfFinish(cycle, id, self) {
    const c = normalize(cycle);
    if (!c.sessions[id] || !self || !parseKey(self.to)) return c;
    c.sessions = normalizeSessions(Object.assign({}, c.sessions, { [id]: Object.assign({}, c.sessions[id], { self }) }));
    return c;
  }

  // "Perek 1 · Pasuk 3" (with the sefer when asked).
  function refLabel(key, withSefer = false) {
    const p = parseKey(key);
    if (!p) return '';
    return (withSefer ? p.sefer + ' · ' : '') + 'Perek ' + p.perek + ' · Pasuk ' + p.pasuk;
  }
  // Hebrew letters for a number, like a chumash: 1 = א׳, 15 = ט״ו, 16 = ט״ז, 22 = כ״ב, 119 = קי״ט.
  function hebNum(value) {
    const n = Math.floor(Number(value));
    if (!(n > 0 && n < 1000)) return String(value);
    const H = ['', 'ק', 'ר', 'ש', 'ת', 'תק', 'תר', 'תש', 'תת', 'תתק'], T = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'], O = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
    const r = n % 100;
    const s = H[Math.floor(n / 100)] + (r === 15 ? 'טו' : r === 16 ? 'טז' : T[Math.floor(r / 10)] + O[r % 10]);
    return s.length === 1 ? s + '׳' : s.slice(0, -1) + '״' + s.slice(-1);
  }
  // "פרק כ״ב פסוק א׳" (with the sefer's Hebrew name first when asked).
  function hebRef(key, withSefer = false) {
    const p = parseKey(key);
    if (!p) return '';
    return (withSefer ? seferInfo(p.sefer).hebrew + ' ' : '') + 'פרק ' + hebNum(p.perek) + ' פסוק ' + hebNum(p.pasuk);
  }
  // He chooses where to start: his place moves to this pasuk of his cycle (nothing else changes).
  function setPlace(cycle, key, nowMs = Date.now()) {
    const c = normalize(cycle);
    if (!c.items[key]) return c;
    c.next = key; c.started = true; c.updatedAt = nowMs;
    return c;
  }
  // ---- What the class learned: the teacher's choice for a class (access/chazaraPerakim on the class record) ----
  // Saved as { sefer: 'Bereishis', perakim: { p21: true, p22: true }, taught: { p22: '1-12,15' }, updatedAt }. The "p" keeps
  // the database from turning the perakim into an array. A perek with no "taught" line = every pasuk of it was learned; with
  // one = only those pesukim (owner, 27 Dec 2026). Every boy of the class reviews exactly these pesukim: his list fills itself,
  // he never marks pesukim himself. No choice = nothing chosen yet (his page says so; pesukim he saved earlier stay his).
  // "1-12, 15" -> [1..12, 15], kept inside 1..max. Dashes may be -, – or —.
  function parseRanges(text, max) {
    const top = Math.floor(Number(max)) || 0, out = new Set();
    String(text || '').split(/[,\s]+/).forEach(part => {
      const m = /^(\d{1,3})(?:[-–—](\d{1,3}))?$/.exec(part.trim());
      if (!m) return;
      let a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
      if (a > b) [a, b] = [b, a];
      for (let n = Math.max(1, a); n <= Math.min(top, b); n++) out.add(n);
    });
    return [...out].sort((x, y) => x - y);
  }
  // [1..12, 15] -> "1-12,15" (how it is saved). Runs of numbers joined with a dash.
  function runsOf(list) {
    const runs = [];
    [...new Set(list || [])].map(Number).filter(n => n > 0).sort((a, b) => a - b).forEach(n => {
      const last = runs[runs.length - 1];
      if (last && n === last[1] + 1) last[1] = n; else runs.push([n, n]);
    });
    return runs;
  }
  const rangesText = list => runsOf(list).map(([a, b]) => a === b ? String(a) : a + '-' + b).join(',');
  function perakimChoice(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const info = seferInfo(raw.sefer);
    if (!info || !raw.perakim || typeof raw.perakim !== 'object') return null;
    const list = [...new Set(Object.keys(raw.perakim).filter(k => raw.perakim[k] === true)
      .map(k => Number(String(k).replace(/^p/, ''))).filter(n => Number.isInteger(n) && n >= 1 && n <= info.perakim))].sort((a, b) => a - b);
    if (!list.length) return null;
    const taught = {}, src = raw.taught && typeof raw.taught === 'object' ? raw.taught : {};
    list.forEach(n => {
      const ps = typeof src['p' + n] === 'string' ? parseRanges(src['p' + n], pesukimIn(info.id, n)) : [];
      if (ps.length && ps.length < pesukimIn(info.id, n)) taught[n] = ps;
    });
    return { sefer: info.id, perakim: list, taught };
  }
  // taught: { <perek>: [pesukim] } for perakim learned only in part. A perek with an empty list is left out altogether.
  function perakimRecord(sefer, perakim, nowMs = Date.now(), taught = {}) {
    const info = seferInfo(sefer); if (!info) return null;
    const part = {};
    const keep = [...new Set((perakim || []).map(Number))].filter(n => {
      const ps = taught && Array.isArray(taught[n]) ? parseRanges(taught[n].join(','), pesukimIn(info.id, n)) : null;
      if (ps && !ps.length) return false;
      if (ps && ps.length < pesukimIn(info.id, n)) part['p' + n] = rangesText(ps);
      return true;
    });
    const choice = perakimChoice({ sefer, perakim: Object.fromEntries(keep.map(n => ['p' + n, true])), taught: part });
    if (!choice) return null;
    const record = { sefer: choice.sefer, perakim: Object.fromEntries(choice.perakim.map(n => ['p' + n, true])), updatedAt: nowMs };
    const t = Object.fromEntries(Object.entries(choice.taught).map(([n, ps]) => ['p' + n, rangesText(ps)]));
    if (Object.keys(t).length) record.taught = t;
    return record;
  }
  // The pesukim the class learned, in Torah order.
  function taughtKeys(choice) {
    if (!choice) return [];
    const keys = [];
    choice.perakim.forEach(n => {
      const ps = (choice.taught && choice.taught[n]) || Array.from({ length: pesukimIn(choice.sefer, n) }, (_, i) => i + 1);
      ps.forEach(v => keys.push(keyOf(choice.sefer, n, v)));
    });
    return keys;
  }
  const isTaught = (choice, key) => { const p = parseKey(key); if (!p || !choice || p.sefer !== choice.sefer || !choice.perakim.includes(p.perek)) return false; const t = choice.taught && choice.taught[p.perek]; return !t || t.includes(p.pasuk); };
  // "בראשית כ״א, כ״ב (א׳–י״ב, ט״ו)": the perakim, and the pesukim of a perek learned only in part.
  function taughtLabel(choice) {
    if (!choice) return '';
    const heb = list => runsOf(list).map(([a, b]) => a === b ? hebNum(a) : hebNum(a) + '–' + hebNum(b)).join(', ');
    return seferInfo(choice.sefer).hebrew + ' ' + choice.perakim.map(n => hebNum(n) + (choice.taught && choice.taught[n] ? ' (' + heb(choice.taught[n]) + ')' : '')).join(', ');
  }
  // "בראשית כ״א–כ״ג" (runs of perakim joined with a dash, the rest with commas).
  function perakimLabel(choice) {
    if (!choice) return '';
    const runs = [];
    for (const n of choice.perakim) {
      const last = runs[runs.length - 1];
      if (last && n === last[1] + 1) last[1] = n; else runs.push([n, n]);
    }
    return seferInfo(choice.sefer).hebrew + ' ' + runs.map(([a, b]) => a === b ? hebNum(a) : hebNum(a) + '–' + hebNum(b)).join(', ');
  }
  // The perek his class is learning now: the newest (highest) perek the teacher opened. No choice = null.
  function classPerek(choice) {
    return choice && choice.perakim.length ? { sefer: choice.sefer, perek: choice.perakim[choice.perakim.length - 1] } : null;
  }
  // The tap grid of pesukim (owner, 22 Dec 2026): pesukim grouped by perek in Torah order, and the perek it opens on:
  // the perek his class is learning now if it is there, else the perek of preferKey (say his place), else the first.
  function gridGroups(keys, choice, preferKey) {
    const groups = [];
    [...new Set(keys || [])].filter(k => parseKey(k)).sort(compareKeys).forEach(k => {
      const p = parseKey(k), last = groups[groups.length - 1];
      if (last && last.sefer === p.sefer && last.perek === p.perek) last.keys.push(k);
      else groups.push({ sefer: p.sefer, perek: p.perek, keys: [k] });
    });
    const at = (s, n) => groups.findIndex(g => g.sefer === s && g.perek === n);
    const now = classPerek(choice), pref = preferKey ? parseKey(preferKey) : null;
    let start = now ? at(now.sefer, now.perek) : -1;
    if (start < 0 && pref) start = at(pref.sefer, pref.perek);
    return { groups, start: Math.max(0, start) };
  }
  // The first few words of a pasuk, for its box in the grid.
  function firstWords(text, count = 3) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    return words.slice(0, count).join(' ') + (words.length > count ? '…' : '');
  }
  // Is this sefer + perek open to add from? (no choice = everything is open)
  function perekAllowed(choice, sefer, perek) {
    return !choice || (choice.sefer === sefer && choice.perakim.includes(Number(perek)));
  }
  // What the boy reviews: exactly the pesukim his class learned (taughtKeys), with what he did on each kept from his saved
  // record (times reviewed, when). Pesukim he saved earlier that are not part of what the class learned stay saved, never
  // shown, and come back if the teacher adds them. His place: his saved next pasuk if the class learned it; else the first
  // learned pasuk after it in Torah order (round and round); before his first review, the first learned pasuk.
  // No choice = his own saved list as it was (nothing chosen yet).
  function visibleCycle(cycle, choice) {
    const c = normalize(cycle);
    if (!choice) return c;
    const keys = taughtKeys(choice), items = {};
    keys.forEach(k => { const p = parseKey(k); items[k] = c.items[k] ? Object.assign({}, c.items[k]) : { sefer: p.sefer, perek: p.perek, pasuk: p.pasuk, addedAt: 0 }; });
    let next = c.started && c.next && items[c.next] ? c.next : null;
    if (!next && keys.length) {
      const at = c.started && c.next ? torahPosition(c.next) : -1;
      next = (at >= 0 && keys.find(k => torahPosition(k) > at)) || keys[0];
    }
    return Object.assign({}, c, { items, next: next || null });
  }
  // Puts a change made to what he sees (visible, from visibleCycle) back into his whole saved record (full). Everything
  // already saved stays; a learned pasuk is saved only once it carries something of his (a review) or is his place, so the
  // record never fills up with the whole list. His place, round, counts and sessions come from the change.
  // No choice = the change itself.
  function mergeVisible(full, visible, choice) {
    const v = normalize(visible);
    if (!choice) return v;
    const f = normalize(full);
    const items = Object.assign({}, f.items);
    for (const [k, item] of Object.entries(v.items)) if (f.items[k] || item.reviews || item.lastReviewedAt || k === v.next) items[k] = Object.assign({}, item, { addedAt: item.addedAt || v.updatedAt || f.updatedAt || 1 });
    return { items, next: v.next || f.next, round: v.round, started: v.started || f.started, updatedAt: v.updatedAt || f.updatedAt, log: v.log, sessions: v.sessions };
  }
  // Minutes a boy may choose. Custom is 1 to MAX_MINUTES whole minutes.
  const PRESET_MINUTES = Object.freeze([1, 2, 5, 10]);
  const MAX_MINUTES = 20;
  function validMinutes(value) {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n >= 1 && n <= MAX_MINUTES ? n : null;
  }
  function clock(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }
  // The elapsed time at which the next point is expected, if he keeps speaking from now on.
  function nextPointAt(elapsedSeconds, countedSeconds) {
    const counted = Math.max(0, Number(countedSeconds) || 0);
    const toGo = 60 - (counted % 60);
    return Math.ceil((Number(elapsedSeconds) || 0) + toGo);
  }

  // The meter for a live session. The Chayus Meter spends its first moments learning the room sound and counts none of
  // them, so a meter made at Start would lose those seconds from the session: a boy speaking for all of 2:00 would be
  // counted about 1:58 and get 1 point, not 2. The page warms a meter while the mic is on before Start; once it has
  // learned the room, the session takes it over from zero, so every second of the session can count.
  function sessionMeter(METER, warm, now) {
    let meter = warm && !warm.live().calibrating ? warm : null;
    if (meter) meter.resetDay();
    else meter = METER.createMeter({ calibrationMs: METER_CALIBRATION_MS, feedbackEveryMs: 3600000 });
    meter.start(now);
    return meter;
  }
  const METER_CALIBRATION_MS = 1500;

  // Speaking time for points. The Chayus Meter says, reading by reading, whether a voice is heard now. A boy reading
  // aloud breathes and pauses between words; those short pauses count as speaking once his voice comes back within
  // PAUSE_BRIDGE_MS. A longer silence counts nothing, and a pause he never comes back from counts nothing.
  // Like the Chayus Meter (15 Dec 2026): pauses never count for more time than he was really heard since the last ones, so
  // a cough or a noise every few seconds is not reading; and a late reading on a slow computer is a pause, not lost time.
  const PAUSE_BRIDGE_MS = 5000; // owner, 2026-12-10: a pause up to 5 seconds counts as speaking
  const MAX_READING_GAP_MS = 600;
  function speakCounter() {
    let counted = 0, last = null;
    let pending = 0; // quiet time since Start or since his voice was last heard
    let credit = PAUSE_BRIDGE_MS; // pause time his heard voice has earned (full at Start: getting ready counts)
    return {
      // A new time base (session start, resume after a pause): the time in between never counts.
      mark(now) { last = now; pending = 0; },
      sample(now, heard) {
        if (last === null || !Number.isFinite(now) || now < last) { last = now; return; }
        const gap = now - last, dt = Math.min(MAX_READING_GAP_MS, gap); last = now;
        // Getting ready at Start counts like any short pause: only once his voice is heard, and only up to 5 seconds.
        pending += heard ? gap - dt : gap;
        if (!heard) return;
        const bridged = pending <= PAUSE_BRIDGE_MS ? Math.min(pending, credit) : 0;
        counted += bridged + dt; pending = 0;
        credit = Math.min(PAUSE_BRIDGE_MS, credit - bridged + dt);
      },
      // The timer ran out (or he pressed Pause) in the middle of a breath: that short pause counts like any other. Without it
      // a boy who read for all of 2:00 was counted 1:59.8 and lost the whole second point (staging, 16 Dec 2026).
      settle() { if (pending <= PAUSE_BRIDGE_MS) { const b = Math.min(pending, credit); counted += b; credit -= b; } pending = 0; },
      seconds() { return Math.round(counted) / 1000; }
    };
  }

  return { SEFORIM, MAX_ITEMS, PRESET_MINUTES, MAX_MINUTES, PESUKIM, pesukimIn, seferInfo, keyOf, parseKey, torahPosition, compareKeys, normalize, sortedKeys, position, fromPlace, reviewRange, add, remove, applyReviewed, advance, REVIEW_GAP_MS, finishAt, noteSelfFinish, recordSession, normalizeSessions, MAX_SESSIONS, refLabel, hebNum, hebRef, setPlace, parseRanges, rangesText, perakimChoice, perakimRecord, perakimLabel, taughtKeys, isTaught, taughtLabel, perekAllowed, classPerek, gridGroups, firstWords, visibleCycle, mergeVisible, nyDay, weekDays, reviewTotals, reviewCount, LOG_DAYS, validMinutes, clock, nextPointAt, sessionMeter, METER_CALIBRATION_MS, speakCounter, PAUSE_BRIDGE_MS };
});
