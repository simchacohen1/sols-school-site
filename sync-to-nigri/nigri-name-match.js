/* Nigri name matching, shared by Attendance and the Student Rewards Settings page.
 *
 * Nigri spells names its own way ("Wolf Yisroel Arye Leib"); Student Rewards may say "Wolf Leib".
 * Instead of skipping a boy whose names differ, the page asks once, preselects the best guess, and saves the answer
 * by Student Rewards student id. A saved answer is used every time after that, for every teacher on the same class.
 *
 * Saved matches live at studentRewards/nigriNameMatches/<classId>/<nigriNameKey> = { studentId, nigriName, savedAt }.
 * The owner account writes there directly (dbStore); every teacher goes through the studentRewardsTeacher function
 * (apiStore), which only lets him use his own classes. localStore (this browser only) is a last-resort fallback.
 */
(function (root) {
  'use strict';

  function tokens(s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  }
  // Same name in any word order gives the same key ("Wolf Leib" = "Leib Wolf").
  function nameKey(s) { return tokens(s).sort().join(' '); }
  // Safe as a Firebase key (no . $ # [ ] /).
  function storeKey(s) { return nameKey(s).replace(/\s+/g, '_') || 'student'; }

  function lev(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  // How alike two single words are, 0..1 ("Arye"/"Aryeh" and "Yisroel"/"Yisrael" count; "Moshe"/"Levi" do not).
  function wordSim(a, b) {
    if (a === b) return 1;
    if (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a))) return 0.85;
    const r = 1 - lev(a, b) / Math.max(a.length, b.length);
    return r >= 0.7 ? r * 0.9 : 0;
  }
  // How well two full names fit, 0..1. Every word of the shorter name must be found in the longer one, so
  // "Wolf Leib" fits "Wolf Yisroel Arye Leib" almost perfectly but "Wolf Moshe" does not.
  function score(a, b) {
    let ta = tokens(a), tb = tokens(b);
    if (!ta.length || !tb.length) return 0;
    if (ta.length > tb.length) { const t = ta; ta = tb; tb = t; }
    const used = new Set();
    let sum = 0, hits = 0;
    for (const w of ta) {
      let best = 0, at = -1;
      tb.forEach((x, i) => { if (used.has(i)) return; const s = wordSim(w, x); if (s > best) { best = s; at = i; } });
      if (at >= 0) { used.add(at); sum += best; hits++; }
    }
    const base = (sum / ta.length) * 0.9 + 0.1 * (hits / tb.length);
    // A word of the shorter name that is nowhere in the longer one ("Browser Test Student" vs "Test Student A4 Yossi")
    // is a different person, even when the other words are shared.
    return hits < ta.length ? base * 0.6 : base;
  }

  // Best Student Rewards student for one Nigri name, or null when nothing is close. `skip` = ids already taken.
  function guess(name, students, skip) {
    let best = null;
    for (const s of students || []) {
      if (skip && skip.has(s.id)) continue;
      const sc = score(name, s.name);
      if (sc >= 0.55 && (!best || sc > best.score)) best = { id: s.id, name: s.name, score: sc };
    }
    return best;
  }

  /* roster: Nigri names. students: [{id, name}] of the class. saved: { nigriNameKey: studentId } (storeKey keys).
   * Returns one row per Nigri name, in order: { name, key, studentId, how: 'saved' | 'exact' | '', guess }.
   * A saved match whose student is no longer in the class is ignored, so the boy is asked about again. */
  function resolve(roster, students, saved) {
    const byId = new Map((students || []).map(s => [s.id, s]));
    const byKey = new Map();
    (students || []).forEach(s => { const k = nameKey(s.name); if (!byKey.has(k)) byKey.set(k, s); });
    const taken = new Set();
    const rows = (roster || []).map(name => {
      const key = storeKey(name);
      const savedId = saved && saved[key] && (saved[key].studentId || saved[key]);
      let studentId = '', how = '';
      if (savedId && byId.has(savedId) && !taken.has(savedId)) { studentId = savedId; how = 'saved'; }
      else if (byKey.has(nameKey(name)) && !taken.has(byKey.get(nameKey(name)).id)) { studentId = byKey.get(nameKey(name)).id; how = 'exact'; }
      if (studentId) taken.add(studentId);
      return { name, key, studentId, how, guess: null };
    });
    rows.forEach(r => { if (!r.studentId) r.guess = guess(r.name, students, taken); });
    return rows;
  }

  // Where the answers are kept. Both stores have load(classId) -> {key: {studentId}}, save(classId, key, studentId, nigriName), remove(classId, key).
  function dbStore(db, rootPath) {
    const base = classId => `${rootPath || 'studentRewards'}/nigriNameMatches/${classId}`;
    return {
      kind: 'db',
      load: async classId => (await db.ref(base(classId)).once('value')).val() || {},
      loadAll: async () => (await db.ref(`${rootPath || 'studentRewards'}/nigriNameMatches`).once('value')).val() || {},
      save: (classId, key, studentId, nigriName) => db.ref(`${base(classId)}/${key}`).set({ studentId, nigriName: String(nigriName || ''), savedAt: new Date().toISOString() }),
      remove: (classId, key) => db.ref(`${base(classId)}/${key}`).remove()
    };
  }
  // A teacher account: the studentRewardsTeacher function reads and writes the same records, for his own classes only.
  // call(action, extra) -> Promise of the function's JSON answer.
  function apiStore(call) {
    return {
      kind: 'api',
      load: async classId => (await call('getNigriMatches', { classId })).matches || {},
      loadAll: async () => ({}),
      save: (classId, key, studentId, nigriName) => call('saveNigriMatch', { classId, key, studentId, nigriName: String(nigriName || '') }),
      remove: (classId, key) => call('removeNigriMatch', { classId, key })
    };
  }
  function localStore(storage, owner) {
    const KEY = 'nigriNameMatches:' + (owner || 'local');
    const read = () => { try { return JSON.parse(storage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
    const write = v => { try { storage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } };
    return {
      kind: 'local',
      load: async classId => read()[classId] || {},
      loadAll: async () => read(),
      save: async (classId, key, studentId, nigriName) => { const all = read(); (all[classId] = all[classId] || {})[key] = { studentId, nigriName: String(nigriName || ''), savedAt: new Date().toISOString() }; write(all); },
      remove: async (classId, key) => { const all = read(); if (all[classId]) delete all[classId][key]; write(all); }
    };
  }

  const api = { tokens, nameKey, storeKey, wordSim, score, guess, resolve, dbStore, apiStore, localStore };
  root.NigriNameMatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
