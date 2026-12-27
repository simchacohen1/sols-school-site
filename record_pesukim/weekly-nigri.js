/* Sync to Nigri → Weekly marks (sync-to-nigri/weekly-marks.html; it used to be a button on the Posuk Practice teacher page).
   For one class (East or West Track) and one week the teacher previews, per boy:
     - Posuk Practice Scroll average   (teacher grades, x10 = %)   -> Nigri topic Chumash Translation
     - Chumash chidon average                                      -> Nigri topic Chumash Comprehension
     - Rashi reading average                                       -> Nigri topic Chumash-Rashi
   The teacher sees exactly what will be created on Nigri (class, topic, type, name, date) and can edit each field;
   the last choices are remembered per teacher, class and tool. Clicking a score shows the results behind it.
   then sends each mark with the same NigriConnect path the Weekly Quiz uses (each teacher's own Nigri login).
   A week is locked only when every boy saved. If some boys failed, the week shows who and offers "Retry failed".
   Only the owner can unlock a week (to send it again).
   Calculations live in ../shared/weekly-practice-marks-core.js. The page that loads this file provides db, studentsMap, loadStudents,
   scopedStudentData and effComprehensionScore as top-level names, and sets window.WEEKLY_NIGRI_INLINE = true so the card shows on the page itself. */
(function () {
  'use strict';
  const C = window.WeeklyPracticeMarks;
  if (!C || typeof db === 'undefined') return;
  const ROSTER = window.WEEKLY_NIGRI_ROSTER || null;             // null on staging: fictional class, sending off
  const STAGING_OFF = !ROSTER || !!(window.B3_STAGING_FEATURES && window.B3_STAGING_FEATURES.nigriSync === false);
  const INLINE = !!window.WEEKLY_NIGRI_INLINE;                   // true: the card fills the page (Sync to Nigri) instead of a popup
  const MARKS_ROOT = 'b3Quiz/weeklyPracticeNigri';
  const REWARDS_API = 'https://us-central1-b3-games.cloudfunctions.net/studentRewardsAutoAward';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let state = null; // { cls, range, rows, unmatched, ungraded, sent }

  function injectUi() {
    if ($('wpnBtn')) return;
    const style = document.createElement('style');
    style.textContent = '#wpnBtn{margin-top:8px;padding:8px 14px;border-radius:10px;border:2px solid #2d6ea3;background:#fff;color:#18324a;font-weight:800;cursor:pointer}' +
      '#wpnModal{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9000;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:16px}' +
      '#wpnModal.hidden{display:none}#wpnBox{background:#fff;border-radius:14px;max-width:880px;width:100%;padding:18px;box-sizing:border-box}' +
      '#wpnBox table{border-collapse:collapse;width:100%;margin:10px 0}#wpnBox th,#wpnBox td{border:1px solid #d5e0e9;padding:6px 8px;text-align:center}#wpnBox td:first-child,#wpnBox th:first-child{text-align:left}' +
      '#wpnBox .wpn-none{color:#8a96a3}#wpnBox .wpn-warn{background:#fff4cf;border:1px solid #d9b94a;border-radius:8px;padding:8px 10px;margin:8px 0}' +
      '#wpnBox .wpn-sent{color:#1d6b2f;font-weight:700}#wpnBox .wpn-err{color:#a12d12;font-weight:700}#wpnBox label{font-weight:700;margin-right:12px}' +
      '#wpnBox .wpn-weeks{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:8px 0 4px}#wpnBox .wpn-weeks button[aria-pressed="true"]{background:#1d4f7c;outline:3px solid #9cc7e8}#wpnBox .wpn-weektitle{font-weight:800;font-size:18px;margin:4px 0 8px}' +
      '#wpnBox .wpn-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px 12px;margin:6px 0;padding:10px;border:1px solid #d5e0e9;border-radius:10px;background:#f7fafc}#wpnBox .wpn-form label{display:block;margin:0;font-size:13px}#wpnBox .wpn-form input,#wpnBox .wpn-form select{display:block;width:100%;box-sizing:border-box;margin-top:3px;padding:7px;border:1px solid #b9cbdb;border-radius:8px;font:inherit}#wpnBox .wpn-form h4{grid-column:1/-1;margin:0}' +
      '#wpnBox button.wpn-score{background:none;color:#18324a;border:0;border-bottom:2px dotted #2d6ea3;border-radius:0;padding:0 2px;margin:0;font-weight:700;cursor:pointer}#wpnBox #wpnBreakdown{border:2px solid #2d6ea3;border-radius:10px;background:#f4faff;padding:10px 12px;margin:8px 0}#wpnBox #wpnBreakdown table{margin:6px 0}' +
      '#wpnBox button{padding:8px 14px;border-radius:9px;border:0;background:#2d6ea3;color:#fff;font-weight:700;cursor:pointer;margin:4px 6px 4px 0}#wpnBox button:disabled{opacity:.45;cursor:not-allowed}#wpnBox button.wpn-x{background:#6b7785}' +
      '#wpnBox .wpn-exc{color:#5b4a8a;font-weight:700}#wpnBox tr.wpn-excrow td{background:#f3effa;color:#4a3d72}#wpnBox button.wpn-exc-btn{padding:3px 9px;margin:1px 3px 1px 0;font-size:13px;background:#fff;color:#4a3d72;border:1.5px solid #8a78bd}#wpnBox button.wpn-exc-btn[aria-pressed="true"]{background:#5b4a8a;color:#fff}' +
      '#wpnBox .wpn-dayexc{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 0}#wpnBox .wpn-dayexc select{padding:3px 6px;border-radius:7px}';
    document.head.appendChild(style);
    const btn = document.createElement('button');
    btn.id = 'wpnBtn'; btn.type = 'button'; btn.textContent = '📤 Weekly marks to Nigri'; btn.hidden = true;
    const header = document.querySelector('header'); (header || document.body).appendChild(btn);
    const modal = document.createElement('div'); modal.id = 'wpnModal'; modal.className = 'hidden';
    modal.innerHTML = '<div id="wpnBox" role="dialog" aria-label="Weekly marks to Nigri"></div>';
    document.body.appendChild(modal);
    btn.addEventListener('click', openModal);
    if (INLINE) {
      style.textContent += '#wpnModal{position:static;background:none;padding:0;display:block}#wpnModal.hidden{display:block!important}#wpnBox{max-width:none;border:1px solid #c9dfef;box-shadow:0 5px 18px rgba(30,70,100,.06)}#wpnClose{display:none}';
      const host = $('weeklyMarksHost') || document.body; host.appendChild(modal); btn.remove();
    }
    // Only the owner and teachers whose school syncs to Nigri see the button (staging: shown, sending is off).
    if (INLINE) { /* no button on the page */ }
    else if (STAGING_OFF) btn.hidden = false;
    else if (window.B3NigriGate) window.B3NigriGate.ready.then(r => { btn.hidden = !(r && r.allowed); });
  }

  function classKeys() { return ROSTER ? Object.keys(ROSTER.rosters) : ['test']; }
  const classLabel = k => (ROSTER ? ROSTER.classSections[k] : 'Staging test class');
  // What the screen shows for a class (B5 ET Morning and B5 ET Afternoon are two classes but one Nigri class, "B5 ET"). classLabel stays
  // the Nigri class name that is sent.
  const classTitle = k => (ROSTER && ROSTER.classTitles && ROSTER.classTitles[k]) || classLabel(k);

  async function openModal() {
    const box = $('wpnBox'); $('wpnModal').classList.remove('hidden');
    const today = C.nyDateIso(Date.now());
    const lastWeek = C.addDays(C.sundayOf(today), -7);
    box.innerHTML = '<h2 style="margin-top:0">Weekly marks to Nigri</h2>' +
      '<p class="small">One average per boy for Posuk Practice, Chidon and Rashi reading. A boy who did nothing in a tool that week gets no mark for it. Weeks run Sunday to Saturday (New York time) and the mark is dated that Friday.</p>' +
      '<div><label>Class <select id="wpnClass">' + classKeys().map(k => '<option value="' + k + '">' + esc(classTitle(k)) + '</option>').join('') + '</select></label></div>' +
      '<div class="wpn-weeks" role="group" aria-label="Choose the week">' + C.weekPresets(today).map(w => '<button type="button" data-week="' + w.key + '" data-date="' + w.date + '" aria-pressed="false">' + w.label + '</button>').join('') +
      '<label>Another week <input type="date" id="wpnDate" value="' + lastWeek + '"></label><button type="button" class="wpn-x" id="wpnClose">Close</button></div>' +
      '<div id="wpnWeekTitle" class="wpn-weektitle" aria-live="polite"></div>' +
      (STAGING_OFF ? '<div class="wpn-warn">Staging: Nigri sending is switched off. You can preview and test the numbers only.</div>' : '') +
      '<div id="wpnOut" aria-live="polite"></div>';
    $('wpnClose').onclick = () => $('wpnModal').classList.add('hidden');
    box.querySelectorAll('button[data-week]').forEach(b => { b.onclick = () => { $('wpnDate').value = b.dataset.date; preview(); }; });
    $('wpnDate').onchange = () => preview();
    $('wpnClass').onchange = () => preview();
    showWeek(C.weekRange(lastWeek));
  }

  async function rashiForWeek(ids, range, cls) {
    if (STAGING_OFF && !ROSTER) { /* staging server has the same action; fall through and tolerate failure */ }
    try {
      const user = firebase.auth().currentUser; if (!user) throw new Error('not signed in');
      const token = await user.getIdToken();
      const res = await fetch(REWARDS_API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ action: 'rashi-week-grades', classId: new URLSearchParams(location.search).get('class') || '', studentIds: ids, from: range.from, to: range.to }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not load the Rashi grades.');
      return { byStudent: data.students || {}, error: '' };
    } catch (e) { return { byStudent: {}, error: e.message || String(e) }; }
  }

  // ---------- Absent / Excused (a recording, a missed pasuk, or a whole day: not counted at all) ----------
  // Saved and read through the same server as the Posuk Practice grades (posuk-excuse, posuk-excuse-missed, posuk-excusals).
  async function rewardsPost(body) {
    const user = firebase.auth().currentUser; if (!user) throw new Error('Please sign in again.');
    const token = await user.getIdToken();
    const res = await fetch(REWARDS_API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(Object.assign({ classId: new URLSearchParams(location.search).get('class') || '' }, body)) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('Could not save (' + res.status + ').'));
    return data;
  }
  async function excusalsForWeek(ids, range) {
    try { return { byStudent: (await rewardsPost({ action: 'posuk-excusals', studentIds: ids, from: range.start, to: range.end })).students || {}, error: '' }; }
    catch (e) { return { byStudent: {}, error: e.message || String(e) }; }
  }

  // ---------- matching practice students to Nigri names ----------
  // Same boy under a different spelling ("Wolf Leib" / "Wolf Yisroel Arye Leib"). The answers are the SAME ones the Attendance
  // page keeps for the class: studentRewards/nigriNameMatches/<Student Rewards class>/<Nigri name> = a Student Rewards student.
  // Posuk Practice students and Student Rewards students are different records, so a Student Rewards student is linked to a
  // Posuk Practice student by the same id, or else by the same name (words in any order). A guess is shown to the teacher; his
  // "Yes" is saved centrally, so every teacher of the class sees it and Attendance uses it too.
  const REWARDS_TEACHER_API = 'https://us-central1-b3-games.cloudfunctions.net/studentRewardsTeacher';
  const declined = new Set();       // "class|nigriSlug|studentId" guesses the teacher said no to (this visit only)
  const sessionSaved = {};          // answers given this visit, in case the central save is not possible
  const central = {};               // class -> { classId, store, students, matches } or null (loaded once per visit)
  async function rewardsCall(action, extra) {
    const token = await firebase.auth().currentUser.getIdToken();
    const res = await fetch(REWARDS_TEACHER_API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(Object.assign({ action }, extra)) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }
  // The Student Rewards class that is B3 ET / B3 WT, its students, and the saved matches. null when none can be read.
  async function loadCentral(cls) {
    if (central[cls] !== undefined) return central[cls];
    central[cls] = null;
    const NM = window.NigriNameMatch; if (!NM || !ROSTER) return null;
    try {
      const section = ROSTER.classSections[cls];
      const find = classes => Object.entries(classes || {}).map(([id, c]) => Object.assign({}, c, { id })).find(c =>
        String(c.b3ClassId || '').toLowerCase() === cls || String(c.id).toLowerCase() === cls || NM.nameKey(c.name) === NM.nameKey(section));
      const students = {}; let classId, store;
      if (isOwnerNow()) {
        const c = find((await db.ref('studentRewards/classes').once('value')).val()); if (!c) return null;
        classId = c.id;
        const enrolled = (await db.ref('studentRewards/enrollments/' + classId).once('value')).val() || {};
        await Promise.all(Object.keys(enrolled).filter(i => enrolled[i] === true).map(async sid => {
          const v = (await db.ref('studentRewards/students/' + sid).once('value')).val();
          if (v && v.active !== false) students[sid] = { id: sid, name: v.name };
        }));
        store = NM.dbStore(db, 'studentRewards');
      } else {
        const root = (await rewardsCall('load')).root || {};
        const c = find(root.classes); if (!c) return null;
        classId = c.id;
        const enrolled = (root.enrollments || {})[classId] || {};
        Object.keys(enrolled).filter(i => enrolled[i] === true).forEach(sid => {
          const v = (root.students || {})[sid]; if (v && v.active !== false) students[sid] = { id: sid, name: v.name };
        });
        store = NM.apiStore(rewardsCall);
      }
      central[cls] = { classId, store, students, matches: await store.load(classId) };
    } catch (e) { central[cls] = null; }
    return central[cls];
  }
  // ---------- the site's attendance (Student Rewards), for missed Posuk Practice recordings ----------
  // Each practice boy's Student Rewards ids: the ones his recordings carry (rewardStudentId), else the boy with the same name in
  // the class. His days come from dailyAttendance (and dailyAwards: a saved day with no attendance shows as Present).
  // Returns { presence: { practiceId: {day: 'present'|'absent'} }, error }. Nothing is written.
  let rewardsRootCache = null;
  async function teacherRewardsRoot() { if (!rewardsRootCache) rewardsRootCache = rewardsCall('load').then(d => d.root || {}).catch(e => { rewardsRootCache = null; throw e; }); return rewardsRootCache; }
  async function loadPresence(cls, people, subVal, range) {
    const key = s => (window.NigriNameMatch ? window.NigriNameMatch.nameKey(s) : String(s || '').toLowerCase().split(/\s+/).filter(Boolean).sort().join(' '));
    const pageCls = pageClassId(), section = ROSTER ? ROSTER.classSections[cls] : '';
    const isThisClass = (id, c) => !!c && (String(c.b3ClassId || '').toLowerCase() === cls || String(id).toLowerCase() === cls || (pageCls && id === pageCls) || (section && key(c.name) === key(section)));
    const owner = isOwnerNow();
    const root = owner ? null : await teacherRewardsRoot();
    const classes = owner ? ((await db.ref('studentRewards/classes').once('value')).val() || {}) : (root.classes || {});
    const classIds = Object.keys(classes).filter(id => isThisClass(id, classes[id]));
    // Students enrolled in those classes, for the name match.
    const enrolled = {};
    await Promise.all(classIds.map(async cid => {
      const e = owner ? ((await db.ref('studentRewards/enrollments/' + cid).once('value')).val() || {}) : ((root.enrollments || {})[cid] || {});
      await Promise.all(Object.keys(e).filter(i => e[i] === true).map(async sid => {
        const name = owner ? (await db.ref('studentRewards/students/' + sid + '/name').once('value')).val() : ((root.students || {})[sid] || {}).name;
        if (name) enrolled[sid] = name;
      }));
    }));
    const presence = {};
    await Promise.all(people.map(async p => {
      const rids = new Set(Object.values(subVal[p.id] || {}).map(s => s && s.rewardStudentId).filter(x => typeof x === 'string' && /^[A-Za-z0-9_-]+$/.test(x)));
      if (!rids.size) { const nk = key(studentsMap[p.id] || ''); Object.keys(enrolled).forEach(sid => { if (nk && key(enrolled[sid]) === nk) rids.add(sid); }); }
      const att = [], aw = [];
      await Promise.all([...rids].map(async rid => {
        if (owner) {
          const [a, w] = await Promise.all([db.ref('studentRewards/dailyAttendance/' + rid).once('value'), db.ref('studentRewards/dailyAwards/' + rid).once('value')]);
          att.push(a.val() || {}); aw.push(w.val() || {});
        } else { att.push((root.dailyAttendance || {})[rid] || {}); aw.push((root.dailyAwards || {})[rid] || {}); }
      }));
      presence[p.id] = C.presenceFrom(att, aw, classIds, range);
    }));
    return { presence, classIds };
  }
  async function attendanceFor(cls, people, subVal, range) {
    try { return Object.assign({ error: '' }, await loadPresence(cls, people, subVal, range)); }
    catch (e) { return { presence: {}, classIds: [], error: (e && e.message) || String(e) }; }
  }

  // Student Rewards student -> Posuk Practice student (same id, else same name), and back.
  function practiceFor(rs, list) { const NM = window.NigriNameMatch; return list.find(p => p.id === rs.id) || list.find(p => NM.nameKey(p.name) === NM.nameKey(rs.name)) || null; }
  function rewardsFor(p, students) { const NM = window.NigriNameMatch; return students[p.id] || Object.values(students).find(r => NM.nameKey(r.name) === NM.nameKey(p.name)) || null; }

  // leftover = practice students (not in either roster by id or by name words). Adds the sure ones to `people`; returns the
  // guesses to confirm (pending) and the names that fit nobody (unmatched).
  async function matchNames(cls, people, leftover) {
    const NM = window.NigriNameMatch, pending = [];
    if (!ROSTER || !NM || !leftover.length) return { pending, unmatched: leftover.map(l => l.name) };
    const taken = new Set(people.map(p => p.sid));
    const free = ROSTER.rosters[cls].filter(sid => !taken.has(sid));
    const sidOf = {}; free.forEach(sid => { sidOf[ROSTER.names[sid]] = sid; });
    const c = await loadCentral(cls), saved = {};
    if (c) Object.entries(c.matches || {}).forEach(([key, rec]) => {
      const rs = c.students[rec && rec.studentId], p = rs && practiceFor(rs, leftover);
      if (p) saved[key] = { studentId: p.id };
    });
    Object.assign(saved, sessionSaved[cls] || {});
    const used = new Set();
    NM.resolve(free.map(sid => ROSTER.names[sid]), leftover, saved).forEach(row => {
      const sid = sidOf[row.name];
      if (row.studentId) { people.push({ id: row.studentId, sid }); used.add(row.studentId); }
      else if (row.guess && !declined.has(cls + '|' + sid + '|' + row.guess.id)) { pending.push({ sid, nigriName: row.name, id: row.guess.id, name: row.guess.name }); used.add(row.guess.id); }
    });
    return { pending, unmatched: leftover.filter(l => !used.has(l.id)).map(l => l.name) };
  }
  async function answerMatch(i, yes) {
    const s = state, p = s && s.pending[i]; if (!p) return;
    if (yes) {
      const key = window.NigriNameMatch.storeKey(p.nigriName), c = central[s.cls];
      (sessionSaved[s.cls] = sessionSaved[s.cls] || {})[key] = { studentId: p.id };
      const rs = c && rewardsFor({ id: p.id, name: p.name }, c.students);
      if (rs) { try { await c.store.save(c.classId, key, rs.id, p.nigriName); c.matches[key] = { studentId: rs.id }; } catch (e) { /* kept for this visit only */ } }
    } else declined.add(s.cls + '|' + p.sid + '|' + p.id);
    preview(true);
  }

  // The week as a teacher reads it, and which quick button it matches.
  function showWeek(range) {
    const t = $('wpnWeekTitle'); if (t) t.textContent = C.weekTitle(range);
    document.querySelectorAll('#wpnBox button[data-week]').forEach(b => { b.setAttribute('aria-pressed', String(C.sundayOf(b.dataset.date) === range.start)); });
  }
  // Last choices (class, topic, type) are remembered per teacher, class and tool in this browser.
  const memKey = (cls, kind) => { let u = ''; try { u = (firebase.auth().currentUser || {}).uid || ''; } catch (e) {} return 'b3WeeklyNigriChoice:' + u + ':' + cls + ':' + kind; };
  function recalled(cls, kind) {
    try {
      const v = JSON.parse(localStorage.getItem(memKey(cls, kind)) || 'null') || {};
      const ok = {};
      ['class_section', 'topic'].forEach(k => { if (typeof v[k] === 'string' && v[k].trim()) ok[k] = v[k].trim().slice(0, 200); });
      // A type remembered before 20 Dec 2026 (v missing) was just the old Classwork default for every tool: ignore it, so Posuk
      // Practice goes as a Quiz. A type the teacher picks from now on is remembered (v: 2).
      if (v.v === 2 && typeof v.type === 'string' && C.TYPES.some(t => t[1] === v.type)) ok.type = v.type;
      return ok;
    } catch (e) { return {}; }
  }
  function remember(cls, kind, f) {
    try { localStorage.setItem(memKey(cls, kind), JSON.stringify({ v: 2, class_section: f.class_section, topic: f.topic, type: f.type })); } catch (e) { /* not remembered */ }
  }
  // The lists the fields offer. Built in until Nigri's own lists for the class are connected (window.NigriLists.forClass).
  function listsFor(classSection) {
    let own = null; try { own = window.NigriLists && window.NigriLists.forClass && window.NigriLists.forClass(classSection); } catch (e) {}
    return Object.assign({ classes: Array.from(new Set(classKeys().map(classLabel))), topics: C.TOPICS.slice(), types: C.TYPES.map(t => t.slice()) }, own || {});
  }

  // The parsha of that week's Shabbos, for the mark's name, from the same calendar site the Chossid Lamdan page uses (only the date is
  // sent). '' when it does not answer in time or that Shabbos has no parsha. An answer is remembered while the page is open.
  const parshas = {};
  async function parshaOf(range) {
    if (parshas[range.end] !== undefined) return parshas[range.end];
    try {
      const stop = new AbortController(), t = setTimeout(() => stop.abort(), 6000);
      try {
        const res = await fetch('https://www.hebcal.com/hebcal?v=1&cfg=json&s=on&i=off&lg=a&start=' + range.end + '&end=' + range.end, { signal: stop.signal });
        if (!res.ok) return '';
        return (parshas[range.end] = C.parshaFrom(await res.json(), range));
      } finally { clearTimeout(t); }
    } catch (e) { return ''; }
  }

  async function preview(again) {
    const out = $('wpnOut'), cls = $('wpnClass').value, dateVal = $('wpnDate').value, range = C.weekRange(dateVal);
    if (!range) { out.innerHTML = '<p class="wpn-err">Choose a date.</p>'; return; }
    if (again !== true && range.to > Date.now() + 1000 && C.nyDateIso(Date.now()) <= range.end && !confirm('This week is not over yet. Preview it anyway?')) { out.textContent = ''; state = null; return; }
    showWeek(range);
    out.textContent = 'Loading…';
    try {
      if (!Object.keys(studentsMap || {}).length && typeof loadStudents === 'function') await loadStudents();
      const parsha = parshaOf(range);   // asked for now, so it is usually here by the time the marks are
      // Which practice students belong to the chosen class, and their Nigri names.
      const nigriNames = ROSTER ? ROSTER.names : Object.assign({}, studentsMap);
      const people = []; const leftover = [];
      Object.entries(studentsMap || {}).forEach(([id, name]) => {
        if (!ROSTER) { people.push({ id, sid: id }); return; }
        const sid = C.matchRosterId(id, name, ROSTER.rosters[cls], ROSTER.names);
        if (sid) people.push({ id, sid }); else if (!Object.values(ROSTER.rosters).some(r => r.includes(id))) leftover.push({ id, name: name || id });
      });
      const { pending, unmatched } = await matchNames(cls, people, leftover);
      const ids = people.map(p => p.id);
      const [subs, atts, rashi, sent, excusals] = await Promise.all([
        scopedStudentData('posukPractice/submissions', ids), scopedStudentData('posukPractice/attempts', ids),
        rashiForWeek(ids, range, cls), db.ref(MARKS_ROOT + '/' + cls + '/' + range.start).once('value').catch(() => null),
        excusalsForWeek(ids, range)]);
      const subVal = subs.val() || {}, attVal = atts.val() || {};
      // Missed pesukim: a pasuk the class recorded on a day he was marked present, which he never recorded.
      const attendance = await attendanceFor(cls, people, subVal, range);
      const bySub = {}; people.forEach(p => { bySub[p.id] = subVal[p.id] || {}; });
      const missed = C.missedPesukim(bySub, attendance.presence, range, C.excusedDaysOf(excusals.byStudent));
      const rows = people.map(p => ({ sid: p.sid, id: p.id, name: nigriNames[p.sid] || studentsMap[p.id] || p.id,
        result: C.collectStudent({ submissions: subVal[p.id], attempts: attVal[p.id], rashi: (rashi.byStudent[p.id] || {}).graded,
          rashiPending: (rashi.byStudent[p.id] || {}).pending, missed: missed.byBoy[p.id] || [], excusals: excusals.byStudent[p.id] || {} }, range,
          typeof effComprehensionScore === 'function' ? { chidonScore: effComprehensionScore } : {}) }));
      range.parsha = await parsha;
      const fields = {}; C.KIND_ORDER.forEach(k => { fields[k] = Object.assign(C.defaultFields(k, range, classLabel(cls)), recalled(cls, k)); });
      const attendanceDays = new Set(); Object.values(attendance.presence).forEach(d => Object.keys(d).forEach(x => attendanceDays.add(x)));
      state = { cls, range, rows, nigriNames, pending, unmatched, sent: (sent && sent.val()) || {}, rashiError: rashi.error, excusalsError: excusals.error, fields,
        attendance: { error: attendance.error, days: attendanceDays.size, classPesukim: missed.classPesukim } };
      render();
    } catch (e) { out.innerHTML = '<p class="wpn-err">Could not build the preview: ' + esc(e.message || e) + '</p>'; }
  }

  function cell(r, i, kind) {
    // Everything he had this week was marked Absent / Excused: no mark, but the breakdown still opens (to see or undo them).
    if (r.mark === null && r.excused) return '<button type="button" class="wpn-score" data-bd="' + i + ':' + kind + '" title="Marked Absent or Excused: not counted">–</button> <span class="wpn-exc">' + r.excused + ' excused</span>';
    return r.mark === null ? '<span class="wpn-none">–</span>' : '<button type="button" class="wpn-score" data-bd="' + i + ':' + kind + '" title="How this was worked out">' + r.mark + '%</button> <span class="wpn-none">(' + r.n + ')</span>' + (r.missed ? ' <span class="wpn-err" title="Pesukim the class recorded on a day he was present, and he did not: each counts as 0">' + r.missed + ' missed</span>' : '') + (r.redoZero ? ' <span class="wpn-err" title="Sent back for a redo and not recorded again: each counts as 0">' + r.redoZero + ' redo</span>' : '') + (r.excused ? ' <span class="wpn-exc" title="Marked Absent or Excused: not counted at all">' + r.excused + ' excused</span>' : ''); }
  const nyDay = ms => new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' });
  // Small panel under the table: every result that went into one boy's average, and how many were counted.
  // The class the page itself was opened on (the teacher pages we link to need it), and a link that works from this page's folder.
  const pageClassId = () => new URLSearchParams(location.search).get('class') || '';
  const sitePath = href => { const base = location.pathname.replace(/[^/]*$/, ''); const up = /\/(sync-to-nigri|record_pesukim|weekly-quiz)\/$/.test(base) ? '../' : ''; return up + href; };
  function showBreakdown(i, kind) {
    const s = state, row = s && s.rows[i]; if (!row) return;
    const res = row.result[kind], items = ((row.result.details || {})[kind] || []).slice().sort((a, b) => a.at - b.at);
    const host = $('wpnBreakdown'); if (!host) return;
    const how = kind === 'rashi' ? 'Each reading counts by how many letters it had, so the mark is the average over all the letters read.' : 'The mark is the plain average of these scores, rounded.';
    const posuk = kind === 'posuk';
    const missedLine = posuk && (res.missed || res.redoZero || res.excused) ? '<div class="wpn-warn" style="margin:6px 0">' + esc(C.markComment('posuk', res)) + ' (Attendance from Student Rewards: only days he was marked present count.)</div>' : '';
    host.innerHTML = '<button type="button" class="wpn-x" id="wpnBdClose" style="float:right">✕ Close</button><button type="button" class="wpn-x" id="wpnBdPdf" style="float:right" title="The PDF parents will see in Nigri with this mark">📄 Parents\u2019 PDF</button><b>' + esc(row.name) + ' · ' + esc(C.KINDS[kind].label) + ': ' + (res.mark === null ? '–' : res.mark + '%') + '</b>' +
      '<div class="small">' + res.n + ' result' + (res.n === 1 ? '' : 's') + ' counted, ' + esc(C.weekTitle(s.range)) + '. ' + how + '</div>' + missedLine +
      (posuk ? excuseHelpHtml(s.range) : '') +
      '<table><thead><tr><th>Date</th><th>Item</th><th>Score</th>' + (posuk ? '<th>Not counted?</th>' : '') + '</tr></thead><tbody>' + (items.length ? items.map((d, j) => { const href = C.detailLink(kind, d.ref, row.id, pageClassId()); return '<tr' + (d.excused ? ' class="wpn-excrow"' : '') + '><td>' + esc(nyDay(d.at)) + '</td><td>' + (href ? '<a class="wpn-open" target="_blank" rel="noopener" href="' + esc(sitePath(href)) + '" title="Open this recording or result">' + esc(d.item) + ' ↗</a>' : esc(d.item)) + '</td><td>' + esc(d.scoreText || d.score + '%') + '</td>' + (posuk ? '<td>' + excuseButtons(d, j) + '</td>' : '') + '</tr>'; }).join('') : '<tr><td colspan="' + (posuk ? 4 : 3) + '">No details available.</td></tr>') +
      '</tbody></table><div id="wpnExcMsg" class="small" aria-live="polite"></div>';
    host.hidden = false;
    $('wpnBdClose').onclick = () => { host.hidden = true; host.innerHTML = ''; };
    $('wpnBdPdf').onclick = () => openReport(i, kind);
    host.querySelectorAll('button[data-exc]').forEach(b => { b.onclick = () => tapExcuse(i, items, b); });
    openBd = { i, kind, id: row.id };
    host.scrollIntoView && host.scrollIntoView({ block: 'nearest' });
  }
  // ---------- Absent / Excused taps in the breakdown (one tap per boy per item; tap the lit one again to undo) ----------
  let openBd = null; // the breakdown on screen, so it opens again on the same boy after the numbers are worked out again
  const WHY = [['absent', 'Absent'], ['excused', 'Excused']];
  const KEY_OK = k => /^[A-Za-z0-9_-]{1,120}$/.test(String(k || ''));
  // Lines the teacher can mark: a recording, a missed pasuk, a whole day. A line left out only because its whole day is marked
  // is undone on the day's own line.
  function excuseButtons(d, j) {
    const t = d.excuse; if (!t || d.byDay) return d.byDay ? '<span class="wpn-none">whole day</span>' : '';
    if (!t.sub && !t.day) return '';
    if (t.key !== undefined && !t.sub && !KEY_OK(t.key)) return '<span class="wpn-none" title="This pasuk has no saved key, so it cannot be marked here">–</span>';
    return WHY.map(([w, label]) => '<button type="button" class="wpn-exc-btn" data-exc="' + j + '" data-why="' + w + '" aria-pressed="' + (d.excused === w) + '" title="' + (d.excused === w ? 'Tap again to count it again' : label + ': not counted at all (not a 0)') + '">' + label + '</button>').join('');
  }
  // A whole day: one tap marks every 0 that day Absent / Excused (work he did that day still counts).
  function excuseHelpHtml(range) {
    const days = []; for (let k = 0; k < 6; k++) days.push(C.addDays(range.start, k));
    return '<div class="wpn-dayexc"><span class="small">Absent / Excused is not a 0: it is left out of the mark.</span> <label class="small">Whole day <select id="wpnExcDay">' + days.map(d => '<option value="' + d + '">' + esc(C.niceDate(d)) + '</option>').join('') + '</select></label>' +
      WHY.map(([w, label]) => '<button type="button" class="wpn-exc-btn" data-exc="day" data-why="' + w + '">' + label + ' all day</button>').join('') + '</div>';
  }
  async function tapExcuse(i, items, b) {
    const row = state && state.rows[i]; if (!row) return;
    const msg = $('wpnExcMsg'), why = b.dataset.why;
    let body;
    if (b.dataset.exc === 'day') {
      const day = ($('wpnExcDay') || {}).value; if (!day) return;
      body = { action: 'posuk-excuse-missed', studentId: row.id, day, why };
    } else {
      const d = items[Number(b.dataset.exc)], t = d && d.excuse; if (!t) return;
      const w = d.excused === why ? '' : why;  // tapping the lit one again undoes it
      body = t.sub ? { action: 'posuk-excuse', studentId: row.id, submissionId: t.sub, why: w }
        : { action: 'posuk-excuse-missed', studentId: row.id, day: t.day, posukKey: t.key || undefined, why: w };
    }
    b.closest('#wpnBreakdown').querySelectorAll('button[data-exc]').forEach(x => { x.disabled = true; });
    if (msg) { msg.className = 'small'; msg.textContent = 'Saving…'; }
    try { await rewardsPost(body); }
    catch (e) {
      if (msg) { msg.className = 'wpn-err'; msg.textContent = 'Could not save: ' + (e.message || e) + ' Nothing changed.'; }
      b.closest('#wpnBreakdown').querySelectorAll('button[data-exc]').forEach(x => { x.disabled = false; });
      return;
    }
    const keep = openBd; await preview(true);
    const k = keep && state ? state.rows.findIndex(r => r.id === keep.id) : -1;
    if (k >= 0) { showBreakdown(k, keep.kind); const m = $('wpnExcMsg'); if (m) m.textContent = '✔ Saved. The mark above is worked out again.'; }
  }
  const dateOf = rec => (rec && rec.at ? new Date(Number(rec.at)).toLocaleDateString() : '');

  // ---------- the parents' PDF (attached to each boy's mark in Nigri, like the Quiz Center report) ----------
  function reportOf(row, kind) {
    const s = state, res = row && row.result[kind];
    if (!res || res.mark === null) return null;
    return C.parentReport({ kind, result: res, details: (row.result.details || {})[kind] || [], range: s.range, name: row.name, classTitle: classTitle(s.cls) });
  }
  // { report_base64, report_filename } or null when the PDF cannot be made (the mark still goes; the teacher is told).
  function reportFile(row, kind) {
    try {
      const rep = reportOf(row, kind), pdf = rep && window.WeeklyMarksReportPDF && window.WeeklyMarksReportPDF.build(rep);
      return pdf ? { report_base64: pdf, report_filename: rep.filename } : null;
    } catch (e) { console.error('Weekly marks PDF failed for', row && row.name, e); return null; }
  }
  // Adds each boy's PDF to a body about to be sent. Returns the names that got no PDF.
  function attachReports(body, kind) {
    const noPdf = [];
    body.students = body.students.map(st => {
      const row = state.rows.find(r => (r.id || r.sid) === st.student_id), f = row && reportFile(row, kind);
      if (!f) noPdf.push(st.name);
      return Object.assign({}, st, f || {});
    });
    return noPdf;
  }
  function openReport(i, kind) {
    const row = state && state.rows[i], f = row && reportFile(row, kind);
    if (!f) { alert('The PDF could not be made here (the PDF tool did not load). Refresh the page and try again.'); return; }
    const bytes = Uint8Array.from(atob(f.report_base64), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // What the week's record for one kind says, and which buttons go with it.
  // States: (none) -> sending -> sent | partial | unconfirmed.  partial -> retrying -> sent | partial.
  // Exactly what will be created on Nigri for this tool, as editable fields. Text fields suggest Nigri's values but accept others.
  function formHtml(k) {
    const f = state.fields[k], L = listsFor(f.class_section), id = n => 'wpnDl_' + k + '_' + n;
    const dl = (n, list) => '<datalist id="' + id(n) + '">' + list.map(x => '<option value="' + esc(x) + '"></option>').join('') + '</datalist>';
    return '<div class="wpn-form" data-kind="' + k + '"><h4>' + esc(C.KINDS[k].label) + ': what will be created on Nigri</h4>' +
      '<label>Class / grade<input data-f="class_section" list="' + id('c') + '" value="' + esc(f.class_section) + '"></label>' +
      '<label>Topic<input data-f="topic" list="' + id('t') + '" value="' + esc(f.topic) + '"></label>' +
      '<label>Type<select data-f="type">' + L.types.map(t => '<option value="' + esc(t[1]) + '"' + (t[1] === f.type ? ' selected' : '') + '>' + esc(t[0]) + '</option>').join('') + '</select></label>' +
      '<label>Mark name <span class="wpn-none">(Nigri keeps 30 letters)</span><input data-f="test_name" maxlength="' + C.NAME_MAX + '" value="' + esc(f.test_name) + '"' + (C.markName(k, state.range) ? '' : ' placeholder="Type a name"') + '></label>' +
      '<label>Date<input type="date" data-f="date" value="' + esc(f.date) + '"></label>' +
      (C.markName(k, state.range) ? '' : '<div class="wpn-warn wpn-noname" style="grid-column:1/-1;margin:0">No parsha was found for this week. Please type a name for this mark.</div>') +
      dl('c', L.classes) + dl('t', L.topics) + '</div>';
  }
  function kindHtml(k, count) {
    const s = state, rec = s.sent[k], st = rec && rec.state, label = C.KINDS[k].label, owner = isOwnerNow();
    const mark = rec && rec.testId ? ' (mark #' + esc(rec.testId) + ')' : '';
    let html = '<div class="wpn-kind" data-state="' + esc(st || 'none') + '">';
    if (!rec) {
      html += formHtml(k);
      const disabled = STAGING_OFF || !count || (k === 'rashi' && s.rashiError) || (k === 'posuk' && s.excusalsError);
      html += '<button type="button" data-kind="' + k + '" ' + (disabled ? 'disabled' : '') + '>Send ' + esc(label) + ' (' + count + ' boy' + (count === 1 ? '' : 's') + ')</button>' +
        '<span id="wpnS_' + k + '" class="small">' + (!count ? 'Nothing to send this week.' : '') + '</span>';
    } else if (st === 'partial') {
      const failed = rec.failed || [];
      html += '<div class="wpn-warn"><b>' + esc(label) + ': saved partly' + mark + '.</b> These boys did NOT save: ' + esc(failed.join(', ') || 'unknown') + '.' +
        (rec.failedWhy && rec.failedWhy.length ? '<div class="small">' + esc(rec.failedWhy.join(' · ')) + '</div>' : '') + '</div>' +
        '<button type="button" data-retry="' + k + '" ' + (STAGING_OFF || !failed.length ? 'disabled' : '') + '>Retry failed (' + failed.length + ')</button>' +
        '<span id="wpnS_' + k + '" class="small"></span>';
    } else {
      const msg = st === 'sent' ? 'Already sent ' + dateOf(rec) + mark + (rec.retryTestId ? ' · missing boys saved in mark #' + esc(rec.retryTestId) : '')
        : st === 'unconfirmed' ? 'Could not confirm this save. Check Nigri for "' + esc(rec.name || '') + '" before anyone unlocks the week.'
        : st === 'retrying' ? 'A retry is running (or stopped before it finished).'
        : 'Being sent right now, or a send stopped before it finished.';
      html += '<button type="button" disabled>' + (st === 'sent' ? 'Already sent: ' : 'Locked: ') + esc(label) + '</button>' +
        '<span id="wpnS_' + k + '" class="' + (st === 'sent' ? 'wpn-sent' : 'small') + '">' + msg + '</span>';
    }
    if (rec && owner) html += ' <button type="button" class="wpn-x" data-unlock="' + k + '" title="Owner only">🔓 Unlock week</button>';
    return html + '</div>';
  }

  function pendingHtml() {
    const s = state; if (!s.pending || !s.pending.length) return '';
    return '<div class="wpn-warn"><b>Is this the same boy?</b> These names are spelled differently from Nigri\'s. Confirm once and it is remembered for the whole class (it is the same match the Attendance page uses).' +
      '<table><tbody>' + s.pending.map((p, i) => '<tr><td>' + esc(p.name) + '</td><td>→ Nigri: <b>' + esc(p.nigriName) + '</b></td><td>' +
        '<button type="button" data-match="' + i + '" data-yes="1">Yes, same boy</button><button type="button" class="wpn-x" data-match="' + i + '" data-yes="0">No</button></td></tr>').join('') + '</tbody></table></div>';
  }

  function render() {
    const out = $('wpnOut'), s = state, unmatched = s.unmatched, ungraded = s.rows.reduce((n, r) => n + r.result.ungraded, 0);
    let html = '<h3>' + esc(classTitle(s.cls)) + ' · week ' + esc(C.weekLabel(s.range)) + ' · dated ' + esc(s.range.friday) + '</h3>';
    if (ungraded) html += '<div class="wpn-warn">⚠️ ' + ungraded + ' recording' + (ungraded === 1 ? ' is' : 's are') + ' still waiting to be graded this week. Ungraded work is left out of the averages. Grade it first if you want it counted.</div>';
    if (s.excusalsError) html += '<div class="wpn-warn">⚠️ Absent / Excused marks could not be loaded (' + esc(s.excusalsError) + '), so they are not left out this time. Do not send Posuk Practice until this works.</div>';
    if (s.rashiError) html += '<div class="wpn-warn">⚠️ Rashi grades could not be loaded (' + esc(s.rashiError) + '). Rashi marks cannot be sent until this works.</div>';
    const A = s.attendance || {};
    if (A.error) html += '<div class="wpn-warn">⚠️ Attendance could not be read (' + esc(A.error) + '), so missed Posuk Practice recordings are not counted this time.</div>';
    else if (!A.days) html += '<div class="wpn-warn">No attendance was saved in Student Rewards for this week, so missed Posuk Practice recordings are not counted.</div>';
    else { const u = Object.entries(A.classPesukim || {}); html += '<p class="small">Missed pesukim: a pasuk the class recorded on a day a boy was marked present (Student Rewards attendance), and he did not record, counts as 0. Extra pesukim do not make up for it. A recording sent back for a redo and never recorded again also counts as 0. ' + (u.length ? 'Class recorded: ' + esc(u.map(([d, l]) => C.niceDate(d) + ' ' + l.length).join(', ')) + ' (click a boy\u2019s score to see which).' : 'No day this week had pesukim to miss.') + '</p>'; }
    html += pendingHtml();
    if (unmatched && unmatched.length) html += '<div class="wpn-warn">Not in the ' + esc(classTitle(s.cls)) + ' roster and skipped: ' + esc(unmatched.join(', ')) + '</div>';
    html += '<table><thead><tr><th>Boy</th><th>Posuk Practice</th><th>Chidon</th><th>Rashi reading</th></tr></thead><tbody>' +
      (s.rows.length ? s.rows.map((r, i) => '<tr><td>' + esc(r.name) + '</td><td>' + cell(r.result.posuk, i, 'posuk') + '</td><td>' + cell(r.result.chidon, i, 'chidon') + '</td><td>' + cell(r.result.rashi, i, 'rashi') + '</td></tr>').join('') : '<tr><td colspan="4">No students found for this class on this page.</td></tr>') +
      '</tbody></table><p class="small">Percent shown, with how many results were averaged in brackets. Click a score to see the results behind it, and click a line to open that recording or result.</p><div id="wpnBreakdown" hidden></div><div id="wpnSend">';
    C.KIND_ORDER.forEach(k => { html += kindHtml(k, s.rows.filter(r => r.result[k].mark !== null).length); });
    html += '</div>';
    out.innerHTML = html;
    out.querySelectorAll('button.wpn-score').forEach(b => { b.onclick = () => { const [i, k] = b.dataset.bd.split(':'); showBreakdown(Number(i), k); }; });
    out.querySelectorAll('.wpn-form [data-f]').forEach(inp => {
      const handler = () => { const kind = inp.closest('.wpn-form').dataset.kind; s.fields[kind][inp.dataset.f] = inp.value; remember(s.cls, kind, s.fields[kind]); };
      inp.addEventListener('input', handler); inp.addEventListener('change', handler);
    });
    out.querySelectorAll('button[data-kind]').forEach(b => { b.onclick = () => send(b.dataset.kind); });
    out.querySelectorAll('button[data-retry]').forEach(b => { b.onclick = () => retry(b.dataset.retry); });
    out.querySelectorAll('button[data-unlock]').forEach(b => { b.onclick = () => unlock(b.dataset.unlock); });
    out.querySelectorAll('button[data-match]').forEach(b => { b.onclick = () => answerMatch(Number(b.dataset.match), b.dataset.yes === '1'); });
  }


  // The owner always sends as the owner, whatever the Nigri helper thinks the role is.
  function isOwnerNow() {
    try {
      if (window.NigriConnect && window.NigriConnect.state && window.NigriConnect.state.role === 'owner') return true;
      if (window.B3NigriGate && window.B3NigriGate.result && window.B3NigriGate.result.reason === 'owner') return true;
      const u = firebase.auth().currentUser, ownerEmail = window.B3SchoolScope && window.B3SchoolScope.OWNER_EMAIL;
      return !!(u && u.emailVerified === true && ownerEmail && String(u.email || '').trim().toLowerCase() === String(ownerEmail).toLowerCase());
    } catch (e) { return false; }
  }
  const VIA = { signin: 'signed in', key: 'old key', teacher: 'teacher login', owner: 'old key' };
  const OWNER_URL = 'https://nigrisync.onrender.com/sync-marks';

  // Returns { response, via }. Owner: Google sign-in first, the old shared key only when there is no sign-in or the server
  // answers 401 (same as the Weekly Quiz). Teacher: only his own saved Nigri login, never the key.
  async function sendToNigri(b) {
    const hdr = { 'Content-Type': 'application/json' }, init = { method: 'POST', headers: hdr, body: JSON.stringify(b) };
    if (isOwnerNow()) {
      if (window.NigriAuth) return window.NigriAuth.request('/sync-marks', init, ROSTER && ROSTER.syncKey);
      if (ROSTER && ROSTER.syncKey) return { response: await fetch(OWNER_URL, { method: 'POST', headers: Object.assign({ 'X-Sync-Key': ROSTER.syncKey }, hdr), body: init.body }), via: 'key' };
      throw Object.assign(new Error('The Nigri sync helper did not load. Refresh the page.'), { preSend: true });
    }
    if (window.NigriConnect) return window.NigriConnect.sendMarks(b);
    throw Object.assign(new Error('The Nigri sync helper did not load. Refresh the page.'), { preSend: true });
  }

  // The sync service sleeps when idle. Wake it BEFORE the week is claimed, for the owner route and the teacher route alike,
  // so a slow start can never leave a half-saved mark behind a locked week. Returns false if it would not wake.
  async function wakeNigri(status) {
    if (!(window.NigriAuth && window.NigriAuth.wake)) return true;
    status.className = 'small'; status.textContent = 'Waking the Nigri service… this can take up to a minute the first time.';
    const ok = await window.NigriAuth.wake(() => { status.textContent = 'Connecting to Nigri… please wait.'; });
    return ok !== false;
  }
  const weekRef = (s, kind) => db.ref(MARKS_ROOT + '/' + s.cls + '/' + s.range.start + '/' + kind);
  const TS = () => firebase.database.ServerValue.TIMESTAMP;
  const preSend = msg => Object.assign(new Error(msg), { preSend: true });
  const clip = (arr, n) => arr.map(x => String(x).slice(0, 160)).slice(0, n);

  // Sends one body and reads the server's answer: { out, via, route }. Throws when the answer never arrived.
  async function deliver(b, status) {
    const sent = await sendToNigri(b);
    if (!sent || !sent.response) throw preSend('Please sign in with your Google account first.');
    const res = sent.response, data = await res.json().catch(() => ({}));
    const out = C.parseSendOutcome(res.ok, data, b.students.map(x => x.name));
    if (!res.ok && !out.detail) out.detail = 'Unknown error (' + res.status + ').';
    return { out, via: ' · sent via: ' + (VIA[sent.via] || sent.via), route: sent.via };
  }

  async function send(kind) {
    const s = state, status = $('wpnS_' + kind), btn = document.querySelector('button[data-kind="' + kind + '"]');
    if (STAGING_OFF) { status.textContent = 'Nigri sending is off on staging.'; return; }
    const item = C.nigriBodies(s.rows, s.range, ROSTER.classSections[s.cls], s.nigriNames, s.fields).find(b => b.kind === kind);
    if (!item) { status.textContent = 'Nothing to send.'; return; }
    const bad = checkFields(item.body);
    if (bad) { status.className = 'wpn-err'; status.textContent = bad; return; }
    remember(s.cls, kind, s.fields[kind]);
    const blocked = isOwnerNow() ? null : (window.NigriConnect ? await window.NigriConnect.cannotSync() : 'The Nigri sync helper did not load. Refresh the page.');
    if (blocked) { status.className = 'wpn-err'; status.textContent = blocked; return; }
    const b = item.body, noPdf = attachReports(b, kind);
    const typeLabel = (C.TYPES.find(t => t[1] === b.type) || [b.type])[0];
    if (!confirm('Save "' + b.test_name + '" to Nigri as ' + b.topic + ', type ' + typeLabel + ' (' + b.class_section + ', ' + b.date + ') for ' + b.students.length + ' boys?\n\n' +
      (noPdf.length ? 'No PDF could be made for: ' + noPdf.join(', ') + ' (their mark and comment still go).' : 'Each boy\u2019s PDF for parents is attached.') +
      '\n\nThe week stays locked once it is saved. If some boys fail to save you can retry just those.')) return;
    btn.disabled = true;
    if (!(await wakeNigri(status))) { status.className = 'wpn-err'; status.textContent = 'The Nigri service did not wake up. Nothing was sent. Try again in a minute.'; btn.disabled = false; return; }
    status.className = 'small'; status.textContent = 'Checking this week was not already sent…';
    const ref = weekRef(s, kind);
    // Claim the week first (only one tab / teacher can), so a double click or two teachers cannot send twice.
    let claim;
    try { claim = await ref.transaction(cur => (cur === null ? { state: 'sending', at: TS() } : undefined)); }
    catch (e) { status.className = 'wpn-err'; status.textContent = 'Could not check or reserve this week: ' + e.message; btn.disabled = false; return; }
    if (!claim.committed) { status.className = 'wpn-sent'; status.textContent = 'This week was just sent or is being sent by someone else.'; preview(true); return; }
    status.textContent = 'Saving to Nigri… this can take under a minute, please wait.';
    let via = '';
    try {
      const r = await deliver(b, status); via = r.via; const out = r.out;
      const base = { at: TS(), testId: out.testId, name: b.test_name, boys: b.students.length, via: r.route };
      if (out.complete) {
        await ref.set(Object.assign(base, { state: 'sent' }, out.warnings.length ? { warnings: clip(out.warnings, 5) } : {}));
        s.sent[kind] = { state: 'sent', at: Date.now(), testId: out.testId, name: b.test_name };
        render();
        const w = $('wpnS_' + kind); if (w) w.textContent += via + (out.warnings.length ? ' — but check: ' + out.warnings.join('; ') : '');
      } else if (out.created) {
        // The mark exists in Nigri but not every boy saved. Keep the week locked and remember who is missing.
        const failedWhy = clip(out.failed.map(n => n + ': ' + out.reasons[n]), 20);
        await ref.set(Object.assign(base, { state: 'partial', failed: out.failed, failedWhy }));
        s.sent[kind] = { state: 'partial', at: Date.now(), testId: out.testId, name: b.test_name, failed: out.failed, failedWhy };
        render();
        const w = $('wpnS_' + kind); if (w) { w.className = 'wpn-err'; w.textContent = 'Saved partly' + via; }
      } else {
        // Nothing was created in Nigri, so nothing is half-saved: free the week for another try.
        await ref.remove().catch(() => {});
        status.className = 'wpn-err'; status.textContent = 'Nigri did not save this (no mark was created): ' + out.detail + via; btn.disabled = false;
      }
    } catch (e) {
      if (e.preSend) { await ref.remove().catch(() => {}); status.className = 'wpn-err'; status.textContent = e.message; btn.disabled = false; return; }
      // The request may or may not have reached Nigri: keep the week locked and tell the teacher to check Nigri.
      await ref.set({ state: 'unconfirmed', at: TS(), name: b.test_name, boys: b.students.length }).catch(() => {});
      s.sent[kind] = { state: 'unconfirmed', at: Date.now(), name: b.test_name };
      render();
      const w = $('wpnS_' + kind); if (w) { w.className = 'wpn-err'; w.textContent = 'Could not confirm the save (' + (e.message || e) + ').' + via + ' The week stays locked. Check Nigri for "' + b.test_name + '" before the owner unlocks it.'; }
    }
  }

  // Nothing is sent with a missing or impossible field.
  function checkFields(b) {
    if (!b.class_section) return 'Choose the class / grade.';
    if (!b.topic) return 'Choose the topic.';
    if (!C.TYPES.some(t => t[1] === b.type)) return 'Choose the type (Quiz, Test / Project, Classwork or Homework).';
    if (!b.test_name) return 'Give the mark a name.';
    if (b.test_name.length > C.NAME_MAX) return 'The mark name is too long: Nigri keeps only ' + C.NAME_MAX + ' letters. Shorten it' + (C.markName('posuk', state.range) ? ' (for example "' + C.markName('posuk', state.range) + '")' : '') + '.';
    if (!C.parseIso(b.date)) return 'Choose a valid date.';
    return '';
  }

  // Retry only the boys that did not save. Nigri's sync cannot add rows to a mark that already exists, so this saves a small
  // extra mark (name + " #2", kept within Nigri's 30 letters) for them.
  async function retry(kind) {
    const s = state, prior = s.sent[kind], status = $('wpnS_' + kind);
    if (STAGING_OFF) { status.textContent = 'Nigri sending is off on staging.'; return; }
    if (!prior || prior.state !== 'partial' || !(prior.failed || []).length) return;
    const item = C.nigriBodies(s.rows, s.range, ROSTER.classSections[s.cls], s.nigriNames, Object.assign({}, s.fields, { [kind]: Object.assign({}, s.fields[kind], prior.name ? { test_name: prior.name } : {}) })).find(x => x.kind === kind);
    const b = item && C.retryBody(item.body, prior.failed);
    if (b) attachReports(b, kind);
    if (!b || !b.students.length) { status.className = 'wpn-err'; status.textContent = 'Those boys have no ' + C.KINDS[kind].label + ' mark in this preview any more.'; return; }
    const blocked = isOwnerNow() ? null : (window.NigriConnect ? await window.NigriConnect.cannotSync() : 'The Nigri sync helper did not load. Refresh the page.');
    if (blocked) { status.className = 'wpn-err'; status.textContent = blocked; return; }
    if (!confirm('Retry ' + b.students.length + ' boy' + (b.students.length === 1 ? '' : 's') + ': ' + prior.failed.join(', ') + '?\n\nNigri cannot add rows to mark #' + (prior.testId || '?') + ', so this saves one small extra mark named "' + b.test_name + '".')) return;
    const btn = document.querySelector('button[data-retry="' + kind + '"]'); btn.disabled = true;
    if (!(await wakeNigri(status))) { status.className = 'wpn-err'; status.textContent = 'The Nigri service did not wake up. Nothing was sent. Try again in a minute.'; btn.disabled = false; return; }
    const ref = weekRef(s, kind);
    let claim;
    // A transaction first runs on this browser's own copy of the record (empty if never listened to) and a callback that
    // answers "no change" to that empty guess ends it before the server is asked. Listen first so the copy is the real record.
    const warm = () => {};
    try {
      ref.on('value', warm); await ref.once('value');
      claim = await ref.transaction(cur => (cur && cur.state === 'partial' ? Object.assign({}, cur, { state: 'retrying' }) : undefined));
    }
    catch (e) { status.className = 'wpn-err'; status.textContent = 'Could not reserve the retry: ' + e.message; btn.disabled = false; return; }
    finally { ref.off('value', warm); }
    if (!claim.committed) { status.className = 'wpn-sent'; status.textContent = 'Someone else already changed this week.'; preview(true); return; }
    const keep = Object.assign({}, claim.snapshot.val(), { state: 'partial' }); // the record to put back if nothing was created
    status.className = 'small'; status.textContent = 'Saving ' + b.students.length + ' boy(s) to Nigri…';
    let via = '';
    try {
      const r = await deliver(b, status); via = r.via; const out = r.out;
      if (out.complete) {
        await ref.set(Object.assign({}, keep, { state: 'sent', at: TS(), failed: [], failedWhy: [], retryTestId: out.testId, retryName: b.test_name }));
      } else if (out.created) {
        await ref.set(Object.assign({}, keep, { at: TS(), failed: out.failed, failedWhy: clip(out.failed.map(n => n + ': ' + out.reasons[n]), 20), retryTestId: out.testId }));
      } else {
        await ref.set(Object.assign({}, keep, { at: TS() }));
        status.className = 'wpn-err'; status.textContent = 'Nigri did not save the retry (no mark was created): ' + out.detail + via; btn.disabled = false; return;
      }
    } catch (e) {
      const msg = e.preSend ? e.message : 'Could not confirm the retry (' + (e.message || e) + '). Check Nigri for "' + b.test_name + '" before retrying again.';
      await ref.set(Object.assign({}, keep, { at: TS(), state: e.preSend ? 'partial' : 'unconfirmed' })).catch(() => {});
      status.className = 'wpn-err'; status.textContent = msg; btn.disabled = !!e.preSend ? false : true; return;
    }
    await preview(true);
    const w = $('wpnS_' + kind); if (w) w.textContent += via;
  }

  // Owner only: free a week so it can be sent again (for example one that stopped halfway). Does not touch Nigri.
  async function unlock(kind) {
    const s = state, rec = s.sent[kind], status = $('wpnS_' + kind);
    if (!rec || !isOwnerNow()) return;
    if (!confirm('Unlock ' + C.KINDS[kind].label + ' for ' + classTitle(s.cls) + ', week ' + C.weekLabel(s.range) + '?\n\n' +
      (rec.testId ? 'Nigri mark #' + rec.testId + ' ("' + (rec.name || '') + '") is NOT deleted by this. Delete or fix it in Nigri first, otherwise sending again makes a second mark.'
        : 'A mark may already exist in Nigri. Check first, otherwise sending again makes a second mark.') + '\n\nThis only lets the week be sent again.')) return;
    try { await weekRef(s, kind).remove(); delete s.sent[kind]; render(); }
    catch (e) { status.className = 'wpn-err'; status.textContent = 'Could not unlock: ' + (e.message || e); }
  }

  // Teacher Home's Sunday reminder opens this page with ?weeklyMarks=last: open the dialog on last week and preview it.
  async function autoOpen() {
    let want = false; try { want = new URLSearchParams(location.search).get('weeklyMarks') === 'last'; } catch (e) { return; }
    if (!want && !INLINE) return;
    if (!STAGING_OFF && window.B3NigriGate) { const r = await window.B3NigriGate.ready; if (!(r && r.allowed)) return; }
    for (let i = 0; i < 150 && !(firebase.auth().currentUser); i++) await new Promise(r => setTimeout(r, 100)); // wait for the teacher sign-in
    await openModal();
    const wanted = new URLSearchParams(location.search).get('class'), sel = $('wpnClass');
    if (wanted && sel && [...sel.options].some(o => o.value === wanted)) sel.value = wanted;
    if (want || INLINE) preview(true); // the Sync to Nigri page opens straight on last week
  }

  if (window.__WEEKLY_NIGRI_TEST__) window.__WEEKLY_NIGRI_TEST__ = { sendToNigri, isOwnerNow, wakeNigri, matchNames, parse: C.parseSendOutcome, loadState: st => { state = st; render(); },
    reportOf: (i, k) => reportOf(state.rows[i], k), reportFile: (i, k) => reportFile(state.rows[i], k), bodies: () => C.nigriBodies(state.rows, state.range, classLabel(state.cls), state.nigriNames, state.fields).map(x => (attachReports(x.body, x.kind), x)) }; // lets tests check which route a send takes
  injectUi();
  autoOpen();
})();
