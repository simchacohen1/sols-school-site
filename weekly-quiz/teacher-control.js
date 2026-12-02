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
    sel.value = id; byId('runPickWrap').classList.toggle('hidden', ids.length < 2);
  }
  attachLiveLaunch(id);
}
function selectRunning(id) { selectedRunId = id; syncLive(); }
function changeLiveClass() { liveClassId = byId('liveClassSelect').value; selectedRunId = ''; syncLive(); }
function fillLiveClassSelect() {
  const sel = byId('liveClassSelect'); if (!sel) return;
  const ids = Object.keys(CLASS_ROSTERS); if (!ids.includes(liveClassId)) ids.push(liveClassId);
  sel.innerHTML = ids.map(id => '<option value="' + esc(id) + '">' + esc(classLabel(id)) + '</option>').join(''); sel.value = liveClassId;
  byId('liveClassWrap').classList.toggle('hidden', ids.length < 2);
}

function detachLive() { if (liveLaunchRef) liveLaunchRef.off(); if (liveResponseRef) liveResponseRef.off(); if (liveCompletionRef) liveCompletionRef.off(); liveLaunchRef = liveResponseRef = liveCompletionRef = null; }
function attachLiveLaunch(id) {
  if (id === activeLaunchId && liveLaunchRef) { renderLive(); return; }
  detachLive(); activeLaunchId = id; liveLaunch = null; liveResponses = {}; currentQ = 0;
  if (!id) { renderLive(); renderLiveGrid(); return; }
  liveLaunchRef = db.ref(QROOT + '/launches/' + id); liveResponseRef = db.ref(QROOT + '/responses/' + id); liveCompletionRef = db.ref(QROOT + '/completions/' + id);
  const active = idv => byId(idv) && byId(idv).classList.contains('active');
  liveLaunchRef.on('value', s => { liveLaunch = s.val(); if (liveLaunch && liveLaunch.activeQuestion !== undefined && !liveQuestionPinned) currentQ = Number(liveLaunch.activeQuestion) || 0; renderLive(); renderLiveGrid(); });
  liveResponseRef.on('value', s => { liveResponses = s.val() || {}; allResponses[id] = liveResponses; renderLiveGrid(); if (active('panelResults')) renderResults(); if (active('panelProgress')) renderStudentProgress(); if (active('panelSetup')) renderPendingAssignments(); });
  liveCompletionRef.on('value', s => { completions[id] = s.val() || {}; if (active('panelResults')) renderResults(); if (active('panelProgress')) renderStudentProgress(); if (active('panelSetup')) renderPendingAssignments(); renderLiveGrid(); });
}
let liveQuestionPinned = false;
function liveQuestions() { return liveLaunch && liveLaunch.quizSnapshot ? asArray(liveLaunch.quizSnapshot.questions) : []; }
function qState(i, launch = liveLaunch) { const qs = (launch && launch.questionStates) || {}; return qs[i] || qs[String(i)] || { open: false, reveal: false }; }
function responseFor(studentId, i, responses = liveResponses) { const r = responses[studentId] || {}; return r[i] || r[String(i)] || null; }
function rosterRowsForLaunch(launch = liveLaunch) {
  if (!launch) return [];
  const targets = launch.targetStudents && Object.keys(launch.targetStudents).filter(k => launch.targetStudents[k]);
  // Quizzes ended from now on remember who the class was (expectedStudents); older ones use the class list as it is today.
  const expected = !(targets && targets.length) && launch.expectedStudents && Object.keys(launch.expectedStudents).filter(k => launch.expectedStudents[k]);
  const allowed = targets && targets.length ? targets : expected && expected.length ? expected : ((CLASS_ROSTERS[launch.classId] || {}).students || (giveRosterCache[launch.classId] || []).map(x => x.id));
  return allowed.map(id => ({ id, name: nameOf(id) })).filter(x => !isHiddenStudent(x.id, launch.classId, x.name)).sort((a, b) => a.name.localeCompare(b.name));
}
function questionOptions(n, selected) { let s = ''; for (let i = 0; i < n; i++) s += '<option value="' + i + '"' + (i === selected ? ' selected' : '') + '>Question ' + (i + 1) + '</option>'; return s; }
function renderLive() {
  const qs = liveQuestions(), snap = liveLaunch && liveLaunch.quizSnapshot || {}, out = !!(liveLaunch && liveLaunch.started && !liveLaunch.endedAt);
  fillLiveClassSelect();
  byId('liveQuizTitle').textContent = liveLaunch ? (snap.title || 'Untitled') : 'No quiz is out';
  byId('liveLaunchMeta').textContent = liveLaunch ? (launchWho(liveLaunch) + ' • ' + skillLabel(snap.skillType) + ' • given ' + fmtDate(liveLaunch.createdAt) + (launchKindLabel(liveLaunch) ? ' • ' + launchKindLabel(liveLaunch) : '')) : '';
  byId('liveStatus').textContent = out ? 'Out — students can answer' : (liveLaunch && liveLaunch.endedAt ? 'Ended' : 'Not out'); byId('liveStatus').classList.toggle('live', out);
  byId('liveLinkBox').value = activeLaunchId ? getLaunchLink(activeLaunchId) : '';
  const scoreBtn = byId('scoreReleaseBtn'); if (scoreBtn) { scoreBtn.disabled = !liveLaunch; scoreBtn.textContent = liveLaunch && liveLaunch.showScore === true ? 'Score & review shown to students' : 'Score & review hidden from students'; }
  // move-to selects keep their choice across refreshes
  const all = byId('moveAllSelect'), one = byId('moveOneSelect'), who = byId('moveOneStudent');
  if (all && one && who) {
    const keepAll = Number(all.value) || 0, keepOne = Number(one.value) || 0, keepWho = who.value;
    all.innerHTML = questionOptions(qs.length, keepAll); one.innerHTML = questionOptions(qs.length, keepOne);
    who.innerHTML = rosterRowsForLaunch().map(x => '<option value="' + esc(x.id) + '"' + (x.id === keepWho ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('');
  }
  if (!qs.length) { byId('liveQnum').textContent = 'Question —'; byId('liveQtext').textContent = 'No quiz is out. Go to Home, pick a quiz and use “Give to class”.'; byId('liveQDetail').innerHTML = ''; byId('liveAnswer').textContent = ''; byId('questionStrip').innerHTML = ''; return; }
  currentQ = Math.max(0, Math.min(qs.length - 1, currentQ));
  const q = qs[currentQ], st = qState(currentQ), t = WQTypes.typeOf(q);
  byId('liveQnum').textContent = 'Question ' + (currentQ + 1) + ' of ' + qs.length + ' • ' + WQTypes.label(t) + (st.open ? ' • OPEN' : ' • LOCKED');
  byId('liveQtext').textContent = t === 'mc' || t === 'truefalse' || t === 'checkbox' ? (q.q || '') : WQTypes.questionLine(WQTypes.publicQuestion(q, { reveal: true, seed: activeLaunchId }));
  byId('liveQDetail').innerHTML = questionDetailHtml(q, activeLaunchId);
  byId('liveAnswer').textContent = 'Correct answer: ' + questionKeyText(q, activeLaunchId);
  byId('revealBtn').textContent = st.reveal ? 'Hide answer from students' : 'Reveal answer to students';
  if (typeof renderLiveExtras === 'function') renderLiveExtras();
  const strip = byId('questionStrip'); strip.innerHTML = '';
  qs.forEach((_, i) => { const s = qState(i), b = document.createElement('button'); b.textContent = i + 1; b.title = 'Question ' + (i + 1) + (s.open ? ' (open)' : ' (locked)'); if (i === currentQ) b.classList.add('active'); if (s.open) b.classList.add('open'); if (s.reveal) b.classList.add('reveal'); b.onclick = () => goQuestion(i); strip.appendChild(b); });
}
function goQuestion(i) { currentQ = i; liveQuestionPinned = true; renderLive(); }
function prevQuestion() { const qs = liveQuestions(); if (qs.length) goQuestion(Math.max(0, currentQ - 1)); }
function nextQuestion() { const qs = liveQuestions(); if (qs.length) goQuestion(Math.min(qs.length - 1, currentQ + 1)); }
function launchRef() { return db.ref(QROOT + '/launches/' + activeLaunchId); }
async function setCurrentOpen(open) {
  if (!activeLaunchId) return;
  const u = { ['questionStates/' + currentQ + '/open']: !!open };
  if (open && !qState(currentQ).open) u['questionStates/' + currentQ + '/openedAt'] = TS();
  await launchRef().update(u);
}
async function toggleReveal() { if (activeLaunchId) await launchRef().child('questionStates/' + currentQ + '/reveal').set(!qState(currentQ).reveal); }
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
  const id = activeLaunchId, ended = { started: false, endedAt: TS(), showScore: true };
  const expected = expectedStudentsUpdate(liveLaunch); if (expected) ended.expectedStudents = expected;
  if (targets.length) await db.ref().update(WeeklyQuizAssignments.clearUpdates(QROOT, id, targets, {}));
  await db.ref(QROOT + '/launches/' + id).update(ended);
  if (targets.length) { for (const sid of targets) { const s = await db.ref(QROOT + '/settings/studentActiveLaunch/' + sid).once('value'); if (s.val() === id) await db.ref(QROOT + '/settings/studentActiveLaunch/' + sid).remove(); } }
  if (activeLaunchByClass[liveLaunch.classId] === id) await db.ref(QROOT + '/settings/activeLaunchByClass/' + liveLaunch.classId).remove();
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
function renderLiveGrid() {
  const table = byId('liveGrid'); if (!table) return; const qs = liveQuestions(), students = rosterRowsForLaunch();
  if (!qs.length) { table.innerHTML = '<tr><td>No quiz is out.</td></tr>'; byId('liveSummary').innerHTML = ''; return; }
  let html = '<thead><tr><th>Student</th>' + qs.map((_, i) => '<th class="qhead" tabindex="0" role="button" title="See the results for question ' + (i + 1) + '" onclick="openQuestionResults(' + i + ')" onkeydown="if(event.key===\'Enter\')openQuestionResults(' + i + ')">Q' + (i + 1) + '</th>').join('') + '<th>Score</th><th>Move / retake</th></tr></thead><tbody>';
  students.forEach(st => {
    const done = !!(completions[activeLaunchId] && completions[activeLaunchId][st.id]), mk = WQMarks.markOf(qs.length, (liveResponses || {})[st.id]);
    const final = done || !!(liveLaunch && liveLaunch.endedAt);
    const here = !done && isHereNow(st.id), sentMark = typeof nigriMarkSent === 'function' ? nigriMarkSent(st.id) : null;
    html += '<tr><td><span class="pdot' + (here ? ' on' : '') + '" title="' + (here ? 'In the quiz right now' : 'Not in the quiz right now') + '" data-here="' + (here ? '1' : '0') + '"></span> ' + esc(st.name) + (done ? ' <span class="chip" title="Finished">done</span>' : '') + (sentMark ? ' <span class="chip nigri-sent" title="Mark ' + esc(sentMark.mark) + '% sent to Nigri">✓ Nigri</span>' : '') + (sentMark && typeof nigriMarkChange === 'function' && nigriMarkChange(st.id) ? ' <button type="button" class="chip nigri-changed" data-sid="' + esc(st.id) + '" onclick="nigriMarkAcknowledge(this.dataset.sid)" title="Sent as ' + esc(sentMark.mark) + '%, now ' + esc(nigriMarkChange(st.id).now) + '%">mark changed since sending — update in Nigri?</button>' : '') + '</td>';
    qs.forEach((q, i) => {
      const r = responseFor(st.id, i), locked = !qState(i).open; let cls = 'blank', txt = '—';
      if (r && WQMarks.isPending(r)) { cls = 'pending'; txt = '…'; }
      else if (r) { const pt = WQTypes.pointsOf(r); if (pt >= 1) { cls = 'correct'; txt = '✓'; } else if (pt > 0) { cls = 'partial'; txt = '◐'; } else { cls = 'incorrect'; txt = '×'; } if (r.adjusted) cls += ' adjusted'; }
      if (locked) cls += ' locked';
      html += '<td class="cell ' + cls + '" onclick="openAnswerModal(\'' + esc(st.id) + '\',' + i + ',\'live\')">' + txt + '</td>';
    });
    const mv = moveChoice[st.id] || 0;
    html += '<td class="live-mark" data-final="' + (final ? '1' : '0') + '" data-pending="' + mk.pending + '"><b>' + WQTypes.fmtPoints(mk.points) + '/' + qs.length + '</b> (' + mk.pct + '%)' + (mk.pending ? ' <span class="chip" title="Waiting for you to mark ' + mk.pending + ' answer' + (mk.pending === 1 ? '' : 's') + '">' + mk.pending + ' pending</span>' : '') + (final ? '' : ' <span class="small">so far</span>') + '</td>'
      + '<td class="move-cell"><select data-mv="' + esc(st.id) + '" aria-label="Question for ' + esc(st.name) + '" onchange="moveChoice[this.dataset.mv]=Number(this.value)">' + questionOptions(qs.length, mv) + '</select> '
      + '<button class="secondary small-btn" onclick="moveStudentTo(\'' + esc(st.id) + '\',moveChoice[\'' + esc(st.id) + '\']||0)">Go</button> '
      + '<button class="secondary small-btn" onclick="retakeFor(\'' + esc(st.id) + '\')">Retake</button></td></tr>';
  });
  table.innerHTML = html + '</tbody>';
  let totalAnswered = 0, totalCorrect = 0; Object.values(liveResponses).forEach(sr => Object.values(sr || {}).forEach(r => { if (r) { totalAnswered++; totalCorrect += WQTypes.pointsOf(r); } }));
  const finished = students.filter(s => completions[activeLaunchId] && completions[activeLaunchId][s.id]).length;
  byId('liveSummary').innerHTML = '<div class="summary"><div>Students</div><b>' + students.length + '</b></div><div class="summary"><div>Finished</div><b>' + finished + '</b></div><div class="summary"><div>Answers submitted</div><b>' + totalAnswered + '</b></div><div class="summary"><div>Points so far</div><b>' + WQTypes.fmtPoints(totalCorrect) + '</b></div>';
}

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
