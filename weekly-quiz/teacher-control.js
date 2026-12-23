/* Weekly Quiz — teacher: give a quiz (one link) and the control panel while it is out.
 * Loaded after teacher-builder.js; uses the main page script's globals (db, QROOT, quizzes, allLaunches, roster …). */

const TS = () => firebase.database.ServerValue.TIMESTAMP;
function quizRootFor(classId) { return ['et', 'wt'].includes(classId) ? 'b3Quiz' : 'b3Quiz/classes/' + classId; }
function pageClassId() { return CLASS_SPACE ? WQ_CLASS : (['et', 'wt'].includes(WQ_CLASS) ? WQ_CLASS : 'et'); }
function openAllStates(n) { const out = {}; for (let i = 0; i < n; i++) out[i] = { open: true, reveal: false }; return out; }
// Teacher-paced: only question 1 is open, and its timer starts now. Self-paced: every question is open (as before).
function startStates(n, settings) {
  if (!settings || settings.pacing !== 'teacher') return openAllStates(n);
  const out = {}; for (let i = 0; i < n; i++) out[i] = i === 0 ? { open: true, reveal: false, openedAt: TS() } : { open: false, reveal: false };
  return out;
}
function nameOf(id) { return (roster[id] && roster[id].name) || id; }

/* =====================  GIVE THE QUIZ  ===================== */
let giveClasses = [], giveClassId = '', giveRosterCache = {}, lastGive = null;

// The classes this teacher can give a quiz to: only real classes, with their real names.
// The "*" wildcard is an access marker, never a class. The owner's pickers list B3 ET and B3 WT
// (any other class opens through its own ?class= link); a teacher sees the classes assigned to them.
// The current page class is always included and preselected.
async function loadGiveClasses() {
  const acc = window.wqAccess || {}, SAFE = /^[A-Za-z0-9_-]{1,100}$/, page = pageClassId();
  const real = id => id && id !== '*' && id !== 'all' && SAFE.test(id);
  const ids = [];
  const add = id => { if (real(id) && !ids.includes(id)) ids.push(id); };
  add(page);
  if (acc.role === 'admin') { add('et'); add('wt'); }
  (acc.classIds || []).forEach(add);
  const out = [];
  for (const id of ids) {
    let label = window.B3ClassGate && (id === 'et' || id === 'wt') ? B3ClassGate.label(id) : '';
    if (!label) {
      try { label = (await db.ref('b3Games/workspaces/b3-2026/classes/' + id + '/name').once('value')).val() || ''; } catch (e) { label = ''; }
    }
    if (!label) label = (CLASS_ROSTERS[id] && CLASS_ROSTERS[id].label) || id;
    out.push({ id, label });
  }
  return out;
}
// Why the quiz cannot be given yet ('' when it can).
function giveBlocker() {
  const quiz = currentQuizId && quizzes[currentQuizId];
  if (!quiz) return 'Add questions first';
  if (!asArray(quiz.questions).length) return 'Add questions first';
  return '';
}
async function rosterForClass(classId) {
  if (giveRosterCache[classId] && classId !== pageClassId()) return giveRosterCache[classId];
  let rows;
  if (CLASS_ROSTERS[classId] && (CLASS_ROSTERS[classId].students || []).length) {
    rows = CLASS_ROSTERS[classId].students.map(id => ({ id, name: nameOf(id) }));
  } else {
    let members = {};
    try { members = (await db.ref('b3Games/workspaces/b3-2026/classes/' + classId + '/members').once('value')).val() || {}; } catch (e) { members = {}; }
    rows = Object.keys(members).filter(id => members[id] && members[id].active !== false).map(id => ({ id, name: members[id].name || id }));
  }
  markTestOnlyClass(classId, rows);
  rows = rows.filter(x => !isHiddenStudent(x.id, classId, x.name)).sort((a, b) => a.name.localeCompare(b.name));
  giveRosterCache[classId] = rows; return rows;
}
async function renderGiveStep() {
  const picker = byId('giveClassPicker'); if (!picker) return;
  const gs = byId('giveSettings'); if (gs && !gs.dataset.ready) { gs.innerHTML = qsetFormHtml('give'); gs.dataset.ready = '1'; }
  if (!giveClasses.length) giveClasses = await loadGiveClasses();
  if (!giveClassId || !giveClasses.some(c => c.id === giveClassId)) giveClassId = pageClassId();
  picker.innerHTML = '';
  giveClasses.forEach(c => picker.appendChild(h('button', { type: 'button', class: 'class-choice' + (c.id === giveClassId ? ' active' : ''), text: c.label, 'aria-pressed': c.id === giveClassId ? 'true' : 'false', onclick: () => { giveClassId = c.id; renderGiveStep(); } })));
  picker.style.gridTemplateColumns = giveClasses.length > 1 ? '' : '1fr';
  const rows = await rosterForClass(giveClassId), box = byId('giveStudents');
  const keep = new Set([...box.querySelectorAll('input:checked')].map(x => x.value));
  box.innerHTML = '';
  rows.forEach(x => box.appendChild(h('label', null, h('input', { type: 'checkbox', value: x.id, checked: keep.has(x.id) }), ' ' + x.name)));
  if (!rows.length) box.appendChild(h('div', { class: 'small', text: 'No students are in this class yet.' }));
  byId('giveResult').classList.add('hidden');
  const block = giveBlocker(); byId('giveMsg').textContent = block; byId('giveBtn').disabled = !!block;
}
// "Only some students": the third button beside the classes opens the tick list under them (ticking nobody = the whole class).
function toggleGiveSome(force) {
  const wrap = byId('giveSomeWrap'), btn = byId('giveSomeBtn'); if (!wrap) return;
  const open = typeof force === 'boolean' ? force : wrap.classList.contains('hidden');
  wrap.classList.toggle('hidden', !open);
  if (btn) { btn.setAttribute('aria-expanded', open ? 'true' : 'false'); btn.classList.toggle('active', open); }
}
function giveTickAll(on) { document.querySelectorAll('#giveStudents input').forEach(x => { x.checked = !!on; }); }
function newLaunchBase(snapshot, classId, quizId, extra) {
  const n = asArray(snapshot.questions).length, id = extra.id;
  return Object.assign({
    quizId: quizId || '', quizSnapshot: snapshot, classId, targetStudents: null, note: '', deliveryType: 'link', strictLocks: true, showScore: false,
    createdAt: TS(), started: true, startedAt: TS(), mode: 'paced', activeQuestion: 0, questionStates: startStates(n, extra.settings),
    attemptGroupId: id, attemptNumber: 1, retakeOf: ''
  }, extra.settings ? { settings: extra.settings } : {}, extra.fields || {});
}
async function giveQuiz() {
  const block = giveBlocker(); if (block) { byId('giveMsg').textContent = block; byId('giveBtn').disabled = true; return; }
  const quiz = quizzes[currentQuizId], questions = asArray(quiz.questions);
  const classId = giveClassId; if (!classId) { alert('Pick a class.'); return; }
  const all = await rosterForClass(classId), ticked = [...document.querySelectorAll('#giveStudents input:checked')].map(x => x.value);
  const subset = ticked.length > 0 && ticked.length < all.length, studentIds = subset ? ticked : all.map(x => x.id);
  if (!studentIds.length) { alert('No students are in this class yet.'); return; }
  const btn = byId('giveBtn'); btn.disabled = true; byId('giveMsg').textContent = 'Giving the quiz…';
  try {
    const root = quizRootFor(classId), snapshot = { title: quiz.title || 'Untitled', skillType: quiz.skillType || 'comprehension', sourceLabel: quiz.sourceLabel || '', questions };
    const id = Date.now() + '_link_' + slugTitle(snapshot.title);
    const settings = qsetRead('give');
    const launch = newLaunchBase(snapshot, classId, currentQuizId, { id, settings, fields: { targetStudents: subset ? Object.fromEntries(studentIds.map(s => [s, true])) : null } });
    await db.ref(root + '/launches/' + id).set(launch);
    if (!subset) await db.ref(root + '/settings/activeLaunchByClass/' + classId).set(id);
    await db.ref().update(WeeklyQuizAssignments.assignUpdates(root, studentIds, id, { kind: 'anytime', classId, assignedAt: TS() }));
    lastGive = { id, classId, count: studentIds.length, subset };
    selectedRunId = classId === liveClassId ? id : selectedRunId;
    const link = getLaunchLink(id);
    byId('giveLinkBox').value = link; byId('giveResult').classList.remove('hidden');
    byId('giveMsg').textContent = subset ? 'Given to ' + studentIds.length + ' student' + (studentIds.length === 1 ? '' : 's') + '.' : 'Given to the whole class (' + studentIds.length + ' students).';
    byId('giveOpenPanelBtn').textContent = classId === pageClassId() ? 'Open the control panel →' : 'Open the control panel for that class →';
    try { await navigator.clipboard.writeText(link); byId('giveCopyBtn').textContent = 'Copied ✓'; } catch (e) { byId('giveCopyBtn').textContent = 'Copy link'; }
  } catch (e) { console.error(e); byId('giveMsg').textContent = ''; alert('Could not give the quiz. Check your connection and try again.'); }
  finally { btn.disabled = false; }
}
async function copyGiveLink() {
  const box = byId('giveLinkBox'); box.select();
  try { await navigator.clipboard.writeText(box.value); byId('giveCopyBtn').textContent = 'Copied ✓'; } catch (e) { document.execCommand && document.execCommand('copy'); }
}
function openControlPanel() {
  if (lastGive && lastGive.classId !== pageClassId()) { window.open(location.pathname + '?class=' + encodeURIComponent(lastGive.classId), '_blank'); return; }
  if (lastGive) { selectedRunId = lastGive.id; }
  showTab('live'); syncLive();
}

/* =====================  CONTROL PANEL  ===================== */
let selectedRunId = '', moveChoice = {};
function runningIds() {
  return Object.keys(allLaunches).filter(id => { const l = allLaunches[id] || {}; return l.started === true && !l.endedAt && (l.classId === liveClassId || !l.classId); })
    .sort((a, b) => (Number(allLaunches[b].createdAt) || 0) - (Number(allLaunches[a].createdAt) || 0));
}
function launchWho(l) {
  const t = l.targetStudents ? Object.keys(l.targetStudents).filter(k => l.targetStudents[k]) : [];
  if (t.length) return t.length === 1 ? nameOf(t[0]) : t.length + ' students';
  return classLabel(l.classId);
}
function launchKindLabel(l) { return l.retakeOf ? 'Retake' : (l.makeupOf || l.deliveryType === 'makeup' ? 'Make-up' : ''); }
function syncLive() {
  const ids = runningIds();
  let id = selectedRunId && ids.includes(selectedRunId) ? selectedRunId : (activeLaunchByClass[liveClassId] && ids.includes(activeLaunchByClass[liveClassId]) ? activeLaunchByClass[liveClassId] : (ids[0] || ''));
  selectedRunId = id;
  const sel = byId('runSelect'); if (sel) {
    sel.innerHTML = ids.length ? ids.map(x => { const l = allLaunches[x] || {}, s = l.quizSnapshot || {}; return '<option value="' + esc(x) + '">' + esc((s.title || 'Untitled') + ' — ' + launchWho(l) + (launchKindLabel(l) ? ' (' + launchKindLabel(l) + ')' : '') + ' — ' + fmtDate(l.createdAt)) + '</option>'; }).join('') : '<option value="">No quiz is out</option>';
    sel.value = id; byId('runPickWrap').classList.toggle('hidden', ids.length < 1);
  }
  attachLiveLaunch(id);
}
function selectRunning(id) { selectedRunId = id; syncLive(); }
// The class is the shared class choice of the whole site (the Class button at the top of every teacher page); this page only shows it.
function fillLiveClassSelect() { const t = byId('liveClassTag'); if (t) t.textContent = classLabel(liveClassId); }

function detachLive() { if (liveLaunchRef) liveLaunchRef.off(); if (liveResponseRef) liveResponseRef.off(); if (liveCompletionRef) liveCompletionRef.off(); liveLaunchRef = liveResponseRef = liveCompletionRef = null; }
function attachLiveLaunch(id) {
  if (id === activeLaunchId && liveLaunchRef) { renderLive(); return; }
  detachLive(); activeLaunchId = id; liveLaunch = null; liveResponses = {}; currentQ = 0;
  if (!id) { renderLive(); renderLiveGrid(); return; }
  liveLaunchRef = db.ref(QROOT + '/launches/' + id); liveResponseRef = db.ref(QROOT + '/responses/' + id); liveCompletionRef = db.ref(QROOT + '/completions/' + id);
  const active = idv => byId(idv) && byId(idv).classList.contains('active');
  liveLaunchRef.on('value', s => { liveLaunch = s.val(); if (liveLaunch && liveLaunch.activeQuestion !== undefined && !liveQuestionPinned) currentQ = Number(liveLaunch.activeQuestion) || 0; renderLive(); renderLiveGrid(); });
  liveResponseRef.on('value', s => { liveResponses = s.val() || {}; allResponses[id] = liveResponses; renderLiveGrid(); if (typeof renderMarkQuestion === 'function') { renderMarkQuestion(); autoMarkWaiting([id]); } if (active('panelResults')) renderResults(); if (active('panelProgress')) renderStudentProgress(); if (active('panelSetup')) renderPendingAssignments(); });
  liveCompletionRef.on('value', s => { completions[id] = s.val() || {}; if (active('panelResults')) renderResults(); if (active('panelProgress')) renderStudentProgress(); if (active('panelSetup')) renderPendingAssignments(); renderLiveGrid(); });
}
let liveQuestionPinned = false;
function setLiveQState(open) { const el = byId('liveQState'); if (!el) return; el.classList.toggle('hidden', open === null); el.classList.toggle('open', open === true); el.textContent = open ? 'OPEN' : 'LOCKED'; }
function liveQuestions() { return liveLaunch && liveLaunch.quizSnapshot ? asArray(liveLaunch.quizSnapshot.questions) : []; }
function qState(i, launch = liveLaunch) { const qs = (launch && launch.questionStates) || {}; return qs[i] || qs[String(i)] || { open: false, reveal: false }; }
function responseFor(studentId, i, responses = liveResponses) { const r = responses[studentId] || {}; return r[i] || r[String(i)] || null; }
function rosterRowsForLaunch(launch = liveLaunch) {
  if (!launch) return [];
  const targets = launch.targetStudents && Object.keys(launch.targetStudents).filter(k => launch.targetStudents[k]);
  // Quizzes ended from now on remember who the class was (expectedStudents); older ones use the class list as it is today.
  const expected = !(targets && targets.length) && launch.expectedStudents && Object.keys(launch.expectedStudents).filter(k => launch.expectedStudents[k]);
  const allowed = (targets && targets.length ? targets : expected && expected.length ? expected : ((CLASS_ROSTERS[launch.classId] || {}).students || (giveRosterCache[launch.classId] || []).map(x => x.id))).slice();
  // A boy who saved answers in this quiz is always listed, even when he is missing from the class list
  // (his answers were hidden, never lost: Berel Raichik, 18 Dec 2026). His name comes from his own answers.
  const lid = launch === liveLaunch ? activeLaunchId : Object.keys(allLaunches || {}).find(k => allLaunches[k] === launch) || '';
  // The quiz that is out uses its live answers (the freshest copy); any other quiz uses the loaded history.
  const resp = (lid && (lid === activeLaunchId ? liveResponses : allResponses[lid])) || {}, comp = (lid && completions[lid]) || {};
  const savedName = {};
  Object.keys(resp).forEach(id => { const r = resp[id]; if (!r || typeof r !== 'object' || !Object.keys(r).length) return; const first = Object.values(r).find(x => x && x.name); savedName[id] = (first && first.name) || ''; });
  Object.keys(comp).forEach(id => { if (comp[id]) savedName[id] = savedName[id] || comp[id].name || ''; });
  Object.keys(savedName).forEach(id => { if (!allowed.includes(id)) allowed.push(id); });
  return allowed.map(id => { const n = nameOf(id); return { id, name: n !== id ? n : (String(savedName[id] || '').replace(/\s+/g, ' ').trim() || id) }; })
    .filter(x => !isHiddenStudent(x.id, launch.classId, x.name)).sort((a, b) => a.name.localeCompare(b.name));
}
function questionOptions(n, selected) { let s = ''; for (let i = 0; i < n; i++) s += '<option value="' + i + '"' + (i === selected ? ' selected' : '') + '>Question ' + (i + 1) + '</option>'; return s; }
function renderLive() {
  const qs = liveQuestions(), snap = liveLaunch && liveLaunch.quizSnapshot || {}, out = !!(liveLaunch && liveLaunch.started && !liveLaunch.endedAt);
  fillLiveClassSelect();
  byId('liveQuizTitle').textContent = liveLaunch ? (snap.title || 'Untitled') : 'No quiz is out';
  byId('liveLaunchMeta').textContent = liveLaunch ? (launchWho(liveLaunch) + ' • ' + skillLabel(snap.skillType) + ' • given ' + fmtDate(liveLaunch.createdAt) + (launchKindLabel(liveLaunch) ? ' • ' + launchKindLabel(liveLaunch) : '')) : '';
  byId('liveStatus').textContent = out ? 'Out — students can answer' : (liveLaunch && liveLaunch.endedAt ? 'Ended' : 'Not out'); byId('liveStatus').classList.toggle('live', out);
  byId('liveLinkBox').value = activeLaunchId ? getLaunchLink(activeLaunchId) : '';
  // Score & review: hidden is shown in amber with a lock and says what to tap, so the teacher knows the boys cannot see their score.
  const scoreBtn = byId('scoreReleaseBtn'); if (scoreBtn) {
    const shown = !!(liveLaunch && liveLaunch.showScore === true);
    scoreBtn.disabled = !liveLaunch;
    scoreBtn.classList.toggle('score-hidden', !!liveLaunch && !shown); scoreBtn.classList.toggle('score-shown', shown);
    scoreBtn.textContent = shown ? '\u{1F441} Boys see scores \u00B7 Hide' : '\u{1F512} Scores hidden \u00B7 Show to boys';
    scoreBtn.setAttribute('aria-label', shown ? 'Score & review: shown to the boys. Tap to hide.' : 'Score & review: hidden from the boys. Tap to show them their scores.');
    scoreBtn.title = shown ? 'The boys can see their score and review their answers. Tap to hide them.' : 'The boys cannot see their score or review their answers. Tap once to show them.';
  }
  // move-to selects keep their choice across refreshes
  const all = byId('moveAllSelect'), one = byId('moveOneSelect'), who = byId('moveOneStudent');
  if (all && one && who) {
    const keepAll = Number(all.value) || 0, keepOne = Number(one.value) || 0, keepWho = who.value;
    all.innerHTML = questionOptions(qs.length, keepAll); one.innerHTML = questionOptions(qs.length, keepOne);
    who.innerHTML = rosterRowsForLaunch().map(x => '<option value="' + esc(x.id) + '"' + (x.id === keepWho ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('');
  }
  if (!qs.length) { byId('liveQnum').textContent = 'Question —'; if (byId('liveQShort')) byId('liveQShort').textContent = 'Q — of —'; setLiveQState(null); byId('liveQtext').textContent = 'No quiz is out. Go to Home, pick a quiz and use “Give to class”.'; byId('liveQDetail').innerHTML = ''; byId('liveAnswer').textContent = ''; renderGridPager(0); return; }
  currentQ = Math.max(0, Math.min(qs.length - 1, currentQ));
  const q = qs[currentQ], st = qState(currentQ), t = WQTypes.typeOf(q);
  byId('liveQnum').textContent = 'Question ' + (currentQ + 1) + ' of ' + qs.length + ' • ' + WQTypes.label(t); setLiveQState(st.open);
  const qshort = byId('liveQShort'); if (qshort) { qshort.textContent = 'Q' + (currentQ + 1) + ' of ' + qs.length; qshort.title = WQTypes.label(t); }
  byId('liveQtext').textContent = t === 'mc' || t === 'truefalse' || t === 'checkbox' ? (q.q || '') : WQTypes.questionLine(WQTypes.publicQuestion(q, { reveal: true, seed: activeLaunchId }));
  byId('liveQDetail').innerHTML = questionDetailHtml(q, activeLaunchId);
  byId('liveAnswer').textContent = 'Correct answer: ' + questionKeyText(q, activeLaunchId);
  if (typeof renderLiveExtras === 'function') renderLiveExtras();
  renderGridPager(qs.length);
}
/* ---- quick jumps, and picking several questions at once (Open selected / Lock selected / Reveal answer) ----
 * The grid is one table with EVERY question; it scrolls sideways under the fixed names and Score columns (owner, 23 Dec 2026).
 * The Q1–Q10 / Q11–Q20 buttons only scroll it: they never change the current question. Previous / Next move the current
 * question and bring its column into view. With "Select questions" off, the buttons act on the current question, as before. */
const GRID_PAGE = 10;
let gridSelect = false, gridSelected = new Set();
let gridView = 0, gridJumpLeft = -1, gridShownFor = '';   // the group of 10 in view, where the last jump landed, and the question last scrolled to
function gridPageOf(i) { return Math.floor(Math.max(0, i) / GRID_PAGE); }
function gridPageRange(p, n) { const a = p * GRID_PAGE; return [a, Math.min(n, a + GRID_PAGE)]; }
function gridPageName(p, n) { const r = gridPageRange(p, n); return r[1] - r[0] > 1 ? 'Q' + (r[0] + 1) + '\u2013Q' + r[1] : 'Q' + r[1]; }
function gridParts(i) {   // the scrolling box, the two fixed headings and one question's heading (null in a page without a real table)
  const table = byId('liveGrid'), wrap = table && table.parentElement; if (!wrap || !table.querySelectorAll) return null;
  const heads = table.querySelectorAll('thead th.qhead'), name = table.querySelector('thead th.stcol'), score = table.querySelector('thead th.scorecol');
  return heads.length && name && score ? { wrap, heads, th: heads[i], left: name.getBoundingClientRect().right + 4, right: score.getBoundingClientRect().left - 4 } : null;
}
// Bring a question's column between the fixed columns: at the start (a quick jump), or only as far as needed (Previous / Next).
function scrollGridTo(i, toStart) {
  const g = gridParts(i); if (!g || !g.th) return;
  const b = g.th.getBoundingClientRect();
  if (toStart || b.left < g.left) g.wrap.scrollLeft += b.left - g.left;
  else if (b.right > g.right) g.wrap.scrollLeft += b.right - g.right;
}
function goGridPage(p) {
  const n = liveQuestions().length; if (!n) return;
  gridView = Math.max(0, Math.min(Math.ceil(n / GRID_PAGE) - 1, p));
  scrollGridTo(gridView * GRID_PAGE, true);
  const g = gridParts(0); gridJumpLeft = g ? g.wrap.scrollLeft : -1;
  renderGridPager(n);
}
// Scrolling by hand: light the button of the group of 10 that is in view.
function onGridScroll() {
  const g = gridParts(0), n = liveQuestions().length; if (!g || !n || Math.abs(g.wrap.scrollLeft - gridJumpLeft) < 2) return;
  gridJumpLeft = -1;
  const max = g.wrap.scrollWidth - g.wrap.clientWidth;
  let first = [...g.heads].findIndex(h => { const b = h.getBoundingClientRect(); return b.left + b.width / 2 >= g.left; });
  if (first < 0 || (max > 2 && g.wrap.scrollLeft >= max - 2)) first = n - 1;
  if (gridPageOf(first) !== gridView) { gridView = gridPageOf(first); renderGridPager(n); }
}
function selectPageQuestions() { gridSelected.clear(); const r = gridPageRange(gridView, liveQuestions().length); for (let i = r[0]; i < r[1]; i++) gridSelected.add(i); }
function setGridSelect(on) { gridSelect = !!on; gridSelected.clear(); if (gridSelect) selectPageQuestions(); renderLive(); renderLiveGrid(true); }
function toggleGridQuestion(i) { if (!gridSelect) return; if (gridSelected.has(i)) gridSelected.delete(i); else gridSelected.add(i); renderLive(); renderLiveGrid(true); }
// The questions the buttons act on: the ticked ones, or the current question when nothing is ticked.
function selectedQuestions() { const n = liveQuestions().length; const list = gridSelect ? [...gridSelected].filter(i => i < n).sort((a, b) => a - b) : []; return list.length ? list : (n ? [Math.max(0, Math.min(n - 1, currentQ))] : []); }
function renderGridPager(n) {
  const strip = byId('questionStrip'); if (!strip) return; strip.innerHTML = '';
  const pages = Math.ceil(n / GRID_PAGE), cur = gridView = Math.max(0, Math.min(pages - 1, gridView));
  for (let p = 0; p < pages; p++) {
    const r = gridPageRange(p, n); let open = 0; for (let i = r[0]; i < r[1]; i++) if (qState(i).open) open++;
    const b = document.createElement('button'); b.type = 'button'; b.textContent = gridPageName(p, n);
    b.title = 'Jump to questions ' + (r[0] + 1) + ' to ' + r[1] + ' (' + open + ' of ' + (r[1] - r[0]) + ' open)';
    b.classList.toggle('active', p === cur); b.setAttribute('aria-pressed', p === cur ? 'true' : 'false');
    b.classList.toggle('open', open > 0);
    b.onclick = () => goGridPage(p); strip.appendChild(b);
  }
  const lab = byId('gridPageLabel'); if (lab) { const r = gridPageRange(cur, n); lab.textContent = n ? (r[1] - r[0] > 1 ? 'Q' + (r[0] + 1) + ' \u2013 Q' + r[1] : 'Q' + r[1]) + ' of ' + n : ''; }
  const box = byId('gridSelectBox'); if (box) box.checked = gridSelect;
  const sel = selectedQuestions(), many = gridSelect && gridSelected.size > 0, what = many ? 'selected' : (sel.length ? 'Q' + (sel[0] + 1) : '');
  const ob = byId('openBtn'), lb = byId('lockBtn'), rb = byId('revealBtn');
  if (ob) { ob.textContent = '\u25B6 Open ' + what; ob.title = many ? 'Open the ' + sel.length + ' ticked question' + (sel.length === 1 ? '' : 's') + ' to the boys' : 'Open the current question to the boys (tick "Select questions" to pick several)'; }
  if (lb) { lb.textContent = '\uD83D\uDD12 Lock ' + what; lb.title = many ? 'Lock the ' + sel.length + ' ticked question' + (sel.length === 1 ? '' : 's') : 'Lock the current question (tick "Select questions" to pick several)'; }
  if (rb) rb.textContent = sel.length && sel.every(i => qState(i).reveal) ? 'Hide answer' : 'Reveal answer';
}
function goQuestion(i) { currentQ = i; liveQuestionPinned = true; renderLive(); renderLiveGrid(); }
function prevQuestion() { const qs = liveQuestions(); if (qs.length) goQuestion(Math.max(0, currentQ - 1)); }
function nextQuestion() { const qs = liveQuestions(); if (qs.length) goQuestion(Math.min(qs.length - 1, currentQ + 1)); }
function launchRef() { return db.ref(QROOT + '/launches/' + activeLaunchId); }
// The strip's buttons: open, lock or reveal the ticked questions (or the current one when none are ticked).
async function setSelectedOpen(open) {
  if (!activeLaunchId) return; const list = selectedQuestions(); if (!list.length) return;
  if (!open && list.length > 1 && !confirm('Lock ' + list.length + ' questions? Students cannot answer them until you open them again.')) return;
  const u = {}; list.forEach(i => { u['questionStates/' + i + '/open'] = !!open; if (open && !qState(i).open) u['questionStates/' + i + '/openedAt'] = TS(); });
  await launchRef().update(u);
}
async function revealSelected() {
  if (!activeLaunchId) return; const list = selectedQuestions(); if (!list.length) return;
  const on = !list.every(i => qState(i).reveal), u = {}; list.forEach(i => { u['questionStates/' + i + '/reveal'] = on; });
  await launchRef().update(u);
}
async function setAllOpen(open) {
  if (!activeLaunchId || !liveQuestions().length) return;
  if (!open && !confirm('Lock every question? Students cannot answer any question until you open them again.')) return;
  const updates = {}; liveQuestions().forEach((_, i) => { updates['questionStates/' + i + '/open'] = !!open; if (open && !qState(i).open) updates['questionStates/' + i + '/openedAt'] = TS(); }); await launchRef().update(updates);
}
async function moveEveryone() {
  if (!activeLaunchId) return; const q = Number(byId('moveAllSelect').value) || 0;
  await launchRef().update(Object.assign({ moveTo: { q, n: Date.now() }, activeQuestion: q, ['questionStates/' + q + '/open']: true }, qState(q).open ? {} : { ['questionStates/' + q + '/openedAt']: TS() }));
  currentQ = q; liveQuestionPinned = false; renderLive();
}
async function moveStudentTo(studentId, q) {
  if (!activeLaunchId || !studentId) return;
  await launchRef().update({ ['studentMoves/' + studentId]: { q, n: Date.now() }, ['questionStates/' + q + '/open']: true });
}
async function moveOneStudent() { await moveStudentTo(byId('moveOneStudent').value, Number(byId('moveOneSelect').value) || 0); }
async function toggleScoreRelease() { if (activeLaunchId && liveLaunch) await launchRef().child('showScore').set(!(liveLaunch.showScore === true)); }
// Written when a whole-class quiz is ended, so "who never took it" stays right if the class list changes later. Never touches older quizzes.
function expectedStudentsUpdate(launch) {
  if (!launch || (launch.targetStudents && Object.keys(launch.targetStudents).length) || launch.expectedStudents) return null;
  const rows = rosterRowsForLaunch(launch); return rows.length ? Object.fromEntries(rows.map(x => [x.id, true])) : null;
}
// Has a quiz been closed? (Quizzes still open are not "missed" yet.)
function launchIsEnded(l) { return !!(l && (l.endedAt || l.started === false)); }
// Did this boy take the quiz (on the quiz itself, a retake of it, or a make-up of it)?
// state: 'taken' | 'makeup' (a make-up is given but not done) | 'not-taken'. Read-only: nothing is stored.
function studentTakeStatus(launchId, studentId) {
  const has = id => { const comp = (completions[id] || {})[studentId], r = (responsesByLaunch(id) || {})[studentId]; return !!comp || !!(r && Object.keys(r).length); };
  if (has(launchId)) return { state: 'taken' };
  const chain = typeof studentAttemptChain === 'function' ? studentAttemptChain(launchId, studentId) : [];
  if (chain.some(a => has(a.id))) return { state: 'taken' };
  const mk = Object.keys(allLaunches).filter(id => { const l = allLaunches[id] || {}; return l.makeupOf === launchId && l.targetStudents && l.targetStudents[studentId] && !WeeklyQuizAssignments.isRevoked(l, studentId); });
  if (mk.some(has)) return { state: 'taken' };
  return mk.length ? { state: 'makeup', launchId: mk[mk.length - 1] } : { state: 'not-taken' };
}
function notTakenStudents(launchId) {
  const l = allLaunches[launchId]; if (!launchIsEnded(l)) return [];
  return rosterRowsForLaunch(l).filter(st => studentTakeStatus(launchId, st.id).state === 'not-taken');
}
async function stopLaunch() {
  if (!activeLaunchId || !liveLaunch) return;
  const targets = liveLaunch.targetStudents ? Object.keys(liveLaunch.targetStudents).filter(k => liveLaunch.targetStudents[k]) : [];
  if (!confirm('End “' + ((liveLaunch.quizSnapshot && liveLaunch.quizSnapshot.title) || 'this quiz') + '” for ' + launchWho(liveLaunch) + '? Students can no longer answer. All answers stay saved.')) return;
  const id = activeLaunchId, endClassId = liveLaunch.classId, ended = { started: false, endedAt: TS(), showScore: true };
  const expected = expectedStudentsUpdate(liveLaunch); if (expected) ended.expectedStudents = expected;
  if (targets.length) await db.ref().update(WeeklyQuizAssignments.clearUpdates(QROOT, id, targets, {}));
  await db.ref(QROOT + '/launches/' + id).update(ended);
  if (targets.length) { for (const sid of targets) { const s = await db.ref(QROOT + '/settings/studentActiveLaunch/' + sid).once('value'); if (s.val() === id) await db.ref(QROOT + '/settings/studentActiveLaunch/' + sid).remove(); } }
  if (activeLaunchByClass[endClassId] === id) await db.ref(QROOT + '/settings/activeLaunchByClass/' + endClassId).remove();
  selectedRunId = ''; setTimeout(syncLive, 300);
}
async function copyStudentLink() {
  const link = activeLaunchId ? getLaunchLink(activeLaunchId) : ''; if (!link) return;
  try { await navigator.clipboard.writeText(link); alert('Student link copied.'); } catch (e) { prompt('Copy student link:', link); }
}
function retakeFor(studentId) { resultsLaunchId = activeLaunchId; launchRetake(studentId); }

// A boy is "in the quiz right now" when his page has checked in during the last 90 seconds (it checks in about once a minute).
function isHereNow(studentId) {
  // The page of each boy checks in on his own assignment note (settings/studentAssignments), a small tree, never on the launch.
  const t = Number(((studentAssignmentQueue[studentId] || {})[activeLaunchId] || {}).lastSeen) || 0;
  return !!t && (typeof serverNow === 'function' ? serverNow() : Date.now()) - t < 90000;
}
// Live Student Responses. The data comes from realtime listeners, so every answer shows within a second or two;
// "Auto-refresh" off only freezes the table (Refresh now updates it).
let liveGridPaused = false, liveGridView = 'this';
function setLiveAutoRefresh(on) {
  liveGridPaused = !on;
  const b = byId('liveRefreshNow'); if (b) b.classList.toggle('hidden', !!on);
  if (on) renderLiveGrid(true);
}
function setLiveGridView(v) {
  liveGridView = v === 'all' ? 'all' : 'this';
  const t = byId('liveViewThis'), a = byId('liveViewAll');
  if (t) t.classList.toggle('active', liveGridView === 'this'); if (a) a.classList.toggle('active', liveGridView === 'all');
  renderLiveGrid(true);
}
function liveAnswerCell(stId, i, qs, cq) {
  const r = responseFor(stId, i), locked = !qState(i).open; let cls = 'blank', txt = '\u2013';
  if (r && WQMarks.isPending(r)) { cls = 'pending'; txt = '\u2026'; }
  else if (r) { const pt = WQTypes.pointsOf(r); if (pt >= 1) { cls = 'correct'; txt = '\u2713'; } else if (pt > 0) { cls = 'partial'; txt = '~'; } else { cls = 'incorrect'; txt = '\u2717'; } if (r.adjusted) cls += ' adjusted'; }
  if (locked) cls += ' locked';
  if (i === cq) cls += ' qcur';
  return '<td class="cell ' + cls + '" title="Review or adjust this answer" onclick="openAnswerModal(\'' + esc(stId) + '\',' + i + ',\'live\')">' + txt + '</td>';
}
// One big grid: boys down the side, questions across the top, one box per answer, the score at the end of each row and
// "Correct (out of N)" along the bottom. The current question's column is highlighted. Click a box to review or adjust the answer,
// a question heading for its results, a boy's name to move him or give him a retake.
function renderLiveGrid(force) {
  if (liveGridPaused && force !== true) return;
  const table = byId('liveGrid'); if (!table) return; const qs = liveQuestions(), students = rosterRowsForLaunch();
  const stamp = byId('liveUpdated'); if (stamp) stamp.textContent = qs.length ? 'Updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '';
  if (!qs.length) { table.innerHTML = '<tr><td>No quiz is out.</td></tr>'; byId('liveSummary').innerHTML = ''; return; }
  const cq = Math.max(0, Math.min(qs.length - 1, currentQ));
  const cols = qs.map((_, i) => i);   // every question, in one table that scrolls sideways
  const pick = i => (typeof gridSelect !== 'undefined' && gridSelect) ? '<input type="checkbox" class="qsel" aria-label="Select question ' + (i + 1) + '"' + (gridSelected.has(i) ? ' checked' : '') + ' onclick="event.stopPropagation();toggleGridQuestion(' + i + ')" onkeydown="event.stopPropagation()"> ' : '';
  const headCell = i => '<th class="qhead' + (i === cq ? ' qcurrent' : '') + '" data-open="' + (qState(i).open ? '1' : '0') + '" tabindex="0" role="button" title="See question ' + (i + 1) + ' and its results' + (qState(i).open ? '' : ' (locked)') + '" onclick="openQuestionResults(' + i + ')" onkeydown="if(event.key===\'Enter\')openQuestionResults(' + i + ')">' + pick(i) + 'Q' + (i + 1) + '</th>';
  let html = '<thead><tr><th class="stcol">Student</th>' + cols.map(i => headCell(i)).join('') + '<th class="scorecol">Score</th></tr></thead><tbody>';
  let marksSent = 0;
  students.forEach(st => {
    const done = !!(completions[activeLaunchId] && completions[activeLaunchId][st.id]), mk = WQMarks.markOf(qs.length, (liveResponses || {})[st.id]);
    const final = done || !!(liveLaunch && liveLaunch.endedAt);
    const here = !done && isHereNow(st.id), sentMark = typeof nigriMarkSent === 'function' ? nigriMarkSent(st.id) : null;
    if (sentMark) marksSent++;
    html += '<tr data-sid="' + esc(st.id) + '"><td class="stname" tabindex="0" role="button" data-sid="' + esc(st.id) + '" title="Move ' + esc(st.name) + ' to a question, or give him a retake" onclick="openBoyMenu(this.dataset.sid,this)" onkeydown="if(event.key===\'Enter\')openBoyMenu(this.dataset.sid,this)"><span class="pdot' + (here ? ' on' : '') + '" title="' + (here ? 'In the quiz right now' : 'Not in the quiz right now') + '" data-here="' + (here ? '1' : '0') + '"></span> <span class="stn">' + esc(st.name) + '</span>' + (done ? ' <span class="chip" title="Finished">done</span>' : '')
      + (sentMark ? ' <span class="chip nigri-sent" title="Mark ' + esc(sentMark.mark) + '% sent to Nigri">\u2713 Nigri</span>' : '')
      + (sentMark && typeof nigriMarkChange === 'function' && nigriMarkChange(st.id) ? ' <button type="button" class="chip nigri-changed" data-sid="' + esc(st.id) + '" onclick="event.stopPropagation();nigriMarkAcknowledge(this.dataset.sid)" title="Sent as ' + esc(sentMark.mark) + '%, now ' + esc(nigriMarkChange(st.id).now) + '%">mark changed since sending \u2014 update in Nigri?</button>' : '') + '</td>';
    cols.forEach(i => { html += liveAnswerCell(st.id, i, qs, cq); });
    html += '<td class="live-mark" data-final="' + (final ? '1' : '0') + '" data-pending="' + mk.pending + '"><b>' + WQTypes.fmtPoints(mk.points) + '/' + qs.length + '</b> <span class="pct">(' + mk.pct + '%)</span>' + (mk.pending ? ' <span class="chip" title="Waiting for you to mark ' + mk.pending + ' answer' + (mk.pending === 1 ? '' : 's') + '">' + mk.pending + ' pending</span>' : '') + (final ? '' : ' <span class="small">so far</span>') + '</td></tr>';
  });
  html += '</tbody><tfoot><tr><td class="stcol">Correct (out of ' + students.length + ')</td>' + cols.map(i => '<td class="cor' + (i === cq ? ' qcur' : '') + '">' + students.filter(st => { const r = responseFor(st.id, i); return r && WQTypes.pointsOf(r) >= 1; }).length + '/' + students.length + '</td>').join('') + '<td class="scorecol"></td></tr></tfoot>';
  const wrap = table.parentElement, keep = wrap ? wrap.scrollLeft : 0;
  table.innerHTML = html;
  if (wrap && wrap.addEventListener) {
    wrap.scrollLeft = keep;   // new answers never move the table under the teacher's hand
    if (!wrap.dataset.jumps) { wrap.dataset.jumps = '1'; wrap.addEventListener('scroll', onGridScroll, { passive: true }); }
    // The current question changed (Previous / Next, or the quiz moved on): bring its column into view, once.
    const shown = activeLaunchId + ':' + cq; if (shown !== gridShownFor && wrap.clientWidth) { gridShownFor = shown; scrollGridTo(cq); }
  }
  let totalAnswered = 0, totalCorrect = 0; Object.values(liveResponses).forEach(sr => Object.values(sr || {}).forEach(r => { if (r) { totalAnswered++; totalCorrect += WQTypes.pointsOf(r); } }));
  const finished = students.filter(s => completions[activeLaunchId] && completions[activeLaunchId][s.id]).length;
  const toMark = WQMarks.pendingCount(qs.length, liveResponses);
  const tile = (label, value) => '<div class="summary"><div>' + label + '</div><b>' + value + '</b></div>';
  byId('liveSummary').innerHTML = tile('Total students', students.length) + tile('Finished', finished) + tile('Answers submitted', totalAnswered) + tile('Marks sent', marksSent) + tile('Points so far', WQTypes.fmtPoints(totalCorrect))
    + (toMark ? '<div class="summary summary-mark" id="freeTextLeft" role="status" title="Click a question (Q1, Q2 ...) and then Mark this question, or a cell marked ... for one answer. The marks cannot be sent to Nigri until none are left.">&#9998; <b>' + toMark + '</b> <div>left to mark</div></div>' : '');
}

// A boy's name opens a small menu: move him to a question (Move him) or give him a retake.
let boyMenuFor = '';
function closeBoyMenu() { const m = byId('boyMenu'); if (m) m.classList.add('hidden'); boyMenuFor = ''; }
function openBoyMenu(studentId, anchor) {
  const m = byId('boyMenu'); if (!m || !liveLaunch) return;
  if (boyMenuFor === studentId && !m.classList.contains('hidden')) { closeBoyMenu(); return; }
  const st = rosterRowsForLaunch().find(x => x.id === studentId); boyMenuFor = studentId;
  byId('boyMenuName').textContent = st ? st.name : studentId;
  byId('boyMenuQ').innerHTML = questionOptions(liveQuestions().length, moveChoice[studentId] || 0);
  m.classList.remove('hidden');
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)) + 'px';
  m.style.top = Math.max(8, Math.min(window.innerHeight - h - 8, r.bottom + 4)) + 'px';
  byId('boyMenuQ').focus();
}
async function boyMenuMove() { const id = boyMenuFor; if (!id) return; moveChoice[id] = Number(byId('boyMenuQ').value) || 0; closeBoyMenu(); await moveStudentTo(id, moveChoice[id]); }
function boyMenuRetake() { const id = boyMenuFor; if (!id) return; closeBoyMenu(); retakeFor(id); }
document.addEventListener('click', e => { const m = byId('boyMenu'); if (m && !m.classList.contains('hidden') && !m.contains(e.target) && !e.target.closest('.stname')) closeBoyMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeBoyMenu(); });

/* =====================  MAKE-UP  ===================== */
let makeupSource = '', makeupLastLink = '';
function openMakeupDialog(sourceId, onlyIds) {
  const id = sourceId || activeLaunchId, l = allLaunches[id] || (id === activeLaunchId ? liveLaunch : null);
  if (!l) { alert('Choose a quiz first.'); return; }
  makeupSource = id; makeupLastLink = '';
  const rows = rosterRowsForLaunch(l), qs = asArray(l.quizSnapshot && l.quizSnapshot.questions), resp = allResponses[id] || (id === activeLaunchId ? liveResponses : {}), comp = completions[id] || {};
  byId('makeupInfo').textContent = '“' + ((l.quizSnapshot && l.quizSnapshot.title) || 'Untitled') + '” — the same questions again, only for the students you tick. Students who did not finish are ticked.';
  byId('makeupStudents').innerHTML = rows.map(x => { const answered = Object.keys(resp[x.id] || {}).length, unfinished = onlyIds ? onlyIds.includes(x.id) : (!comp[x.id] && answered < qs.length); return '<label><input type="checkbox" value="' + esc(x.id) + '"' + (unfinished ? ' checked' : '') + '> ' + esc(x.name) + '</label>'; }).join('') || '<div class="small">No students.</div>';
  byId('makeupResult').classList.add('hidden'); byId('makeupGiveBtn').disabled = false; byId('makeupModal').classList.remove('hidden');
}
function closeMakeupDialog() { byId('makeupModal').classList.add('hidden'); }
async function giveMakeup() {
  const base = allLaunches[makeupSource] || (makeupSource === activeLaunchId ? liveLaunch : null); if (!base) return;
  const ids = [...document.querySelectorAll('#makeupStudents input:checked')].map(x => x.value); if (!ids.length) { alert('Tick at least one student.'); return; }
  const snap = JSON.parse(JSON.stringify(base.quizSnapshot || {})), id = Date.now() + '_makeup_' + slugTitle(snap.title || 'quiz');
  const launch = newLaunchBase(snap, base.classId, base.quizId, { id, settings: base.settings ? qsetNormalize(base.settings) : null, fields: { targetStudents: Object.fromEntries(ids.map(s => [s, true])), deliveryType: 'makeup', makeupOf: makeupSource, note: 'Make-up' } });
  byId('makeupGiveBtn').disabled = true;
  try {
    await db.ref(QROOT + '/launches/' + id).set(launch);
    await db.ref().update(WeeklyQuizAssignments.assignUpdates(QROOT, ids, id, { kind: 'makeup', classId: base.classId, assignedAt: TS() }));
    makeupLastLink = getLaunchLink(id); byId('makeupLinkBox').value = makeupLastLink; byId('makeupResult').classList.remove('hidden');
    try { await navigator.clipboard.writeText(makeupLastLink); } catch (e) { /* the box is there to copy from */ }
  } catch (e) { console.error(e); alert('Could not give the make-up. Please try again.'); byId('makeupGiveBtn').disabled = false; }
}
async function copyMakeupLink() { const box = byId('makeupLinkBox'); box.select(); try { await navigator.clipboard.writeText(box.value); } catch (e) { document.execCommand && document.execCommand('copy'); } }
// The Results tab's "Assign make-up" button opens the same dialog.
function openMakeupFromResults() { if (!resultsLaunchId || !allLaunches[resultsLaunchId]) { alert('Choose a quiz from Quiz history first.'); return; } openMakeupDialog(resultsLaunchId); }

function initGiveStep() { fillLiveClassSelect(); renderLive(); renderLiveGrid(); }
