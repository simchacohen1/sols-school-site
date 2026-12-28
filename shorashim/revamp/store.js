/* Shorashim revamp: saving and loading (Firebase Realtime Database, compat SDK). Everything lives under its OWN node:
     shorashimPath/<workspace>/<classId>/settings                       (teacher switch + the list the class uses: listKey, listName)
     shorashimPath/<workspace>/<classId>/lists/<listId>                 (the teacher's own word lists)
     shorashimPath/<workspace>/<classId>/students/<studentId>/...       (profile, words/<id>, daily/<day>, points, summary)
   The old Shorashim node (posukPractice/shorashimLearning) is never read or written here.
   Saves are per field, so two tabs or a quick refresh cannot wipe a boy's progress. */
(function (root) {
  'use strict';
  const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
  const clean = v => JSON.parse(JSON.stringify(v));

  /* The school day in New York, 'YYYY-MM-DD' (a boy working at 11 pm counts for that day, not tomorrow in UTC). */
  function schoolDay(date) {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date || new Date());
    const v = t => (p.find(x => x.type === t) || {}).value;
    return `${v('year')}-${v('month')}-${v('day')}`;
  }

  function paths(ws, classId, studentId) {
    if (![ws, classId].every(x => ID_RE.test(String(x || '')))) throw new Error('bad class');
    const cls = `shorashimPath/${ws}/${classId}`;
    return { settings: cls + '/settings', lists: cls + '/lists', students: cls + '/students', student: studentId ? `${cls}/students/${studentId}` : null };
  }

  /* The class a signed-in boy is in: the one he came from, else B3's own classes, else the first active one. */
  async function resolveClass(db, ws, studentId) {
    const m = (await db.ref('b3Games/students/' + studentId + '/memberships').once('value')).val() || {};
    const valid = Object.values(m).filter(x => x && x.active !== false && x.workspaceId === ws && ID_RE.test(String(x.classId || '')));
    let stored = '';
    try { stored = sessionStorage.getItem('b3Games_studentClass') || ''; } catch (e) { /* no storage */ }
    const hit = valid.find(x => x.classId === stored) || valid.find(x => ['wt', 'et'].includes(x.classId)) || valid[0];
    return hit ? String(hit.classId) : '';
  }

  /* ---------- stars. Only added to, never written as this page's own total (2026-12-28: a tab left open wrote its old total and took away what the boy earned elsewhere).
     Two kinds of small numbers sit next to his best times (the live rules allow them, and pages from before this fix never write a "best:" key back):
       best:stars               the highest total saved. An old page can still write a lower total; the stars are never less than this.
       best:s<yyyymmdd>-<id>    how much of what one open page earned is already in the total (kept 30 days). */
  const TOP = 'best:stars', MARK_RE = /^best:s(\d{8})-[a-z0-9]{4,16}$/, MAX_STARS = 99999999, num = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
  const newMark = day => 'best:s' + String(day || schoolDay()).replace(/-/g, '') + '-' + (Math.random().toString(36).slice(2, 10) + '0000').slice(0, 8);
  const markDay = m => { const d = (MARK_RE.exec(m) || [])[1]; return d ? Date.UTC(d.slice(0, 4), d.slice(4, 6) - 1, d.slice(6)) : 0; };
  const markAge = m => (markDay(newMark()) - markDay(m)) / 86400000;   // in days
  const starsOf = p => { const o = p || {}; return Math.max(num(o.total), num((o.unlocked || {})[TOP])); };
  /* The saved record after this page's save; undefined = nothing to change. */
  function starsAfter(was, p) {
    const o = clean(was || {}), u = o.unlocked = o.unlocked || {}, sent = num(p.sent), had = num(u[p.mark]), today = markDay(newMark()); let changed = false;
    if (sent > had) { o.total = u[TOP] = Math.min(MAX_STARS, starsOf(o) + sent - had); u[p.mark] = sent; changed = true; }
    // rewards: only added, the newest date stays. Best times are left out: this tab may hold an older, slower one (saveBest)
    Object.keys(p.unlocked || {}).filter(k => !/^best:/.test(k) && num(p.unlocked[k]) > num(u[k])).forEach(k => { u[k] = p.unlocked[k]; changed = true; });
    if (!changed) return undefined;
    Object.keys(u).forEach(k => { if (k !== p.mark && MARK_RE.test(k) && today - markDay(k) > 30 * 86400000) delete u[k]; });
    return o;
  }

  /* What this computer has earned but not yet seen saved. A tab closed or refreshed right after an answer leaves its number here, and the next time he opens Shorashim on this
     computer it is sent again under the same mark, so it still counts exactly once. Older than 20 days: dropped, before its mark is cleared from the saved record. */
  function unsaved(box, who) {
    const pre = 'shorashimStars:' + who + ':', safe = f => { try { return f(); } catch (e) { return undefined; } };   // no storage: only the closed-tab help is missing
    return {
      keep: (mark, sent) => safe(() => box.setItem(pre + mark, String(num(sent)))),
      done: (mark, sent) => safe(() => { if (num(box.getItem(pre + mark)) <= num(sent)) box.removeItem(pre + mark); }),   // a newer award stays until its own save
      list: () => safe(() => {
        const keys = []; for (let i = 0; i < box.length; i++) { const k = box.key(i); if (k && k.indexOf(pre) === 0) keys.push(k); }
        return keys.map(k => ({ mark: k.slice(pre.length), sent: num(box.getItem(k)) })).filter(x => { const ok = MARK_RE.test(x.mark) && x.sent > 0 && markAge(x.mark) <= 20; if (!ok) box.removeItem(pre + x.mark); return ok; });
      }) || []
    };
  }

  function forStudent(db, ws, classId, studentId) {
    let box = null; try { box = root.localStorage; } catch (e) { /* no storage */ }
    const left = unsaved(box, [ws, classId, studentId].join('/'));
    const P = paths(ws, classId, studentId);
    const ref = p => db.ref(P.student + (p ? '/' + p : ''));
    return {
      paths: P,
      async load() { return (await ref('').once('value')).val() || {}; },
      saveWord: (id, w) => ref('words/' + id).set(clean(w)),
      removeWord: id => ref('words/' + id).remove(),   // Words I know: unpicking a word he never answered
      saveWords: map => ref('words').update(clean(map)),   // several words at once (the placement test)
      saveProfile: p => ref('profile').set(clean(p)),
      saveSummary: s => ref('summary').set(clean(s)),
      saveDaily: (day, d) => ref('daily/' + day).set(clean(d)),
      /* Stars and rewards. Each open page saves how much it earned ALL TOGETHER (p.sent) under its own mark (p.mark), in the same step as the total. So a save that is sent
         twice (Wi-Fi dropped before the answer came back), refused and tried again, or passed by a newer one never counts twice and never gets lost. See starsAfter. */
      savePoints: async p => { if (num(p.sent)) left.keep(p.mark, p.sent); const res = await ref('points').transaction(was => starsAfter(was, p), undefined, false); left.done(p.mark, p.sent); return res.snapshot.val() || {}; },
      /* before his stars are read: what an earlier tab on this computer could not finish saving. Never holds up the page for more than 4 seconds. */
      finishPoints() { const all = left.list().map(x => this.savePoints(x).catch(() => {})); return all.length ? Promise.race([Promise.all(all), new Promise(r => setTimeout(r, 4000))]) : Promise.resolve(); },
      readPoints: async () => (await ref('points').once('value')).val() || {},
      readUnlocked: async () => (await ref('points/unlocked').once('value')).val() || {},
      saveRetest: (key, at) => ref('points/unlocked/' + key).set(at),   // "Test my level again": see engine.js retests()
      /* A best time (tenths of a second), written only when it is faster than the one saved, whichever tab or computer that came from. Returns the best one. */
      saveBest: async (key, time) => { const res = await ref('points/unlocked/' + key).transaction(was => (Number(was) > 0 && Number(was) <= time ? undefined : time)); return Number(res.snapshot.val()) || time; },
      /* one more "Skip this activity" for a game style: skips/<style> is a plain count, added to atomically (two tabs cannot lose one) */
      addSkip: style => { if (!/^[a-z0-9]{2,12}$/.test(String(style))) return Promise.resolve(); return ref('skips/' + style).transaction(n => Math.min(100000, (Number(n) || 0) + 1)); },
    };
  }
  /* A teacher showing Shorashim to the class: the same calls as forStudent, but nothing is ever read from or written to any boy. */
  function forDemo() {
    const none = () => Promise.resolve();
    return { paths: {}, load: async () => ({ profile: { start: 1, startBy: 'teacher', placedAt: Date.now() } }), saveWord: none, removeWord: none, saveWords: none, saveProfile: none,
      saveSummary: none, saveDaily: none, savePoints: async () => ({}), finishPoints: none, readPoints: async () => null, readUnlocked: async () => ({}), saveRetest: none, saveBest: none, addSkip: none };
  }
  const readSettings = async (db, ws, classId) => (await db.ref(paths(ws, classId).settings).once('value')).val() || {};
  const writeSettings = (db, ws, classId, s) => db.ref(paths(ws, classId).settings).set(clean(s));
  const updateSettings = (db, ws, classId, patch) => db.ref(paths(ws, classId).settings).update(clean(patch));   // changes only the named fields
  /* The teacher chooses another source for the class: the setting and its line in the log (source.js) are written together, so there is never one without the other.
     Only the class changes: nothing of any boy is touched. */
  const switchSource = (db, ws, classId, o) => { const P = paths(ws, classId), log = P.lists + '/' + o.logId; if (!LIST_ID.test(o.logId)) throw new Error('bad list');
    return db.ref().update({ [P.settings + '/listKey']: o.key, [P.settings + '/listName']: o.name, [P.settings + '/updatedAt']: o.at, [log + '/name']: 'Source log', [log + '/updatedAt']: o.at, [log + '/words/' + o.entry.id]: o.entry.word }); };
  const LIST_ID = /^c-[a-z0-9]{3,38}$/;
  const listRef = (db, ws, classId, id) => { if (!LIST_ID.test(String(id || ''))) throw new Error('bad list'); return db.ref(paths(ws, classId).lists + '/' + id); };
  const readList = async (db, ws, classId, id) => (await listRef(db, ws, classId, id).once('value')).val();
  const readAllLists = async (db, ws, classId) => (await db.ref(paths(ws, classId).lists).once('value')).val() || {};
  const writeList = (db, ws, classId, id, stored) => listRef(db, ws, classId, id).set(clean(stored));
  const deleteList = (db, ws, classId, id) => listRef(db, ws, classId, id).remove();
  /* The teacher's note on one boy: { startLevel, retakeAt, updatedAt }. Only the teacher writes it; the boy reads it when he opens the page. */
  const writeTeacherNote = (db, ws, classId, studentId, note) => db.ref(paths(ws, classId, studentId).student + '/teacher').set(clean(note));

  /* Word pictures. Only pictures the OWNER has approved are ever shown to a boy: shorashimPictures/approved/<wordId> = { url, at }.
     Proposed pictures (shorashimPictures/proposed/<wordId>) are seen and decided only on the owner page. Rules: boys read approved only; only the owner writes. */
  const PIC_ID = /^[a-z0-9-]{3,40}$/;
  const picRef = (db, kind, id) => { if (!PIC_ID.test(String(id || '')) || !['approved', 'proposed'].includes(kind)) throw new Error('bad picture'); return db.ref('shorashimPictures/' + kind + '/' + id); };
  const readPictures = async db => (await db.ref('shorashimPictures/approved').once('value')).val() || {};
  const readProposed = async db => (await db.ref('shorashimPictures/proposed').once('value')).val() || {};
  const proposePicture = (db, id, url) => picRef(db, 'proposed', id).set({ url: String(url), at: Date.now() });
  const approvePicture = async (db, id) => { const p = (await picRef(db, 'proposed', id).once('value')).val(); if (!p || !p.url) throw new Error('nothing to approve'); await picRef(db, 'approved', id).set({ url: p.url, at: Date.now() }); await picRef(db, 'proposed', id).remove(); };
  const rejectPicture = (db, id) => picRef(db, 'proposed', id).remove();
  const removeApproved = (db, id) => picRef(db, 'approved', id).remove();
  /* approve a picture straight from the owner page (a suggestion or one he picked): approved = { url, at }, and any proposal for it is cleared */
  const approveUrl = async (db, id, url) => { if (!/^https:\/\/[^ "'<>]{4,290}$/.test(String(url || ''))) throw new Error('bad picture'); await picRef(db, 'approved', id).set({ url: String(url), at: Date.now() }); await picRef(db, 'proposed', id).remove(); };

  root.ShorashimStore = { readPictures, readProposed, proposePicture, approvePicture, approveUrl, rejectPicture, removeApproved, schoolDay, paths, resolveClass, forStudent, forDemo, starsOf, starsAfter, unsaved, newMark, markAge, readSettings, writeSettings, updateSettings, switchSource, readList, readAllLists, writeList, deleteList, writeTeacherNote };
})(typeof window !== 'undefined' ? window : globalThis);
