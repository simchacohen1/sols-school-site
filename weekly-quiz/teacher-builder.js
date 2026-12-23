/* Weekly Quiz — teacher home, quiz editor, import and generator (all question types).
 * Loaded by teacher.html AFTER its main script, so it can use that script's globals
 * (db, QROOT, quizzes, currentQuizId, editorQuestions, esc, asArray, skillLabel, …).
 * Question logic (shapes, checking, CSV import) lives in question-types.js (WQTypes). */
const WQT = window.WQTypes;
const byId = id => document.getElementById(id);
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const k in (props || {})) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  kids.flat().forEach(c => { if (c == null || c === false) return; el.append(c.nodeType ? c : document.createTextNode(String(c))); });
  return el;
}
const TYPE_ORDER = WQT.TYPE_IDS;
function typeLabel(t) { return WQT.LABELS[t] || WQT.LABELS.mc; }
function typeOptionsHtml(selected) { return TYPE_ORDER.map(t => '<option value="' + t + '"' + (t === selected ? ' selected' : '') + '>' + esc(typeLabel(t)) + '</option>').join(''); }

/* A small message on the page (used instead of browser pop-up alerts). Shown on whichever step is open. */
function pageNote(text, kind) {
  const step = typeof currentSetupStep === 'function' ? currentSetupStep() : 'library';
  const el = byId({ import: 'importMsg', generate: 'generatorStatus', edit: 'setupMsg' }[step] || 'libraryMsg'); if (!el) return;
  el.textContent = text || ''; el.setAttribute('role', 'status');
  el.style.color = kind === 'error' ? 'var(--bad)' : '';
  // a done-note on My quizzes (Renamed ✓, Subject set ✓, …) closes by itself after a few seconds; errors stay until the next note
  if (el.id === 'libraryMsg' && text && kind !== 'error') { clearTimeout(pageNote._t); pageNote._t = setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, 5000); }
  if (text && kind === 'error') { try { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
}

/* =====================  HOME: my quizzes  ===================== */
let quizTab = 'current';
function setQuizTab(tab) { quizTab = ['past', 'drafts', 'given', 'library'].includes(tab) ? tab : 'current'; renderQuizList(); if (quizTab === 'given') ensureGivenData(); if (quizTab === 'library' && window.WQLibrary) window.WQLibrary.ensure(); }
function quizTypeSummary(q) {
  const types = [...new Set(asArray(q.questions).map(x => WQT.typeOf(x)))];
  return types.length > 1 ? types.length + ' question types' : (types[0] ? typeLabel(types[0]) : '');
}
// A picture for each subject, from the site's own icons (kept for other screens; the list rows use the subject tags below).
const QUIZ_SUBJECT_ICON = { shorashim: 'shorashim', translation: 'posuk-practice-scroll', comprehension: 'chavrusa', mixed: 'posuk-practice-scroll', general: 'weekly-quiz' };
function quizIconEl(skillType) {
  const name = QUIZ_SUBJECT_ICON[skillType] || 'weekly-quiz';
  return h('img', { class: 'quiz-item-ico subj-' + (QUIZ_SUBJECT_ICON[skillType] ? skillType : 'general'), src: '../assets/teacher-icons-bold/' + name + '.webp', alt: '', width: 72, height: 72, loading: 'lazy' });
}
/* ---- subject tags (Chumash, Shorashim, Mishnayos, Halacha, Yiddish, Other) ---- */
const WQS = window.WQSubjects;
function quizSubject(q) { return WQS.subjectOf(q); }
// The subject tag: a small icon and the subject's name. iconOnly = just the icon (the name is in its tooltip).
function subjectTagEl(subject, iconOnly) {
  const s = WQS.info(subject);
  return h('span', { class: 'qrow-subj subj-' + s.id + (iconOnly ? ' icon-only' : ''), title: s.label, 'data-subject': s.id },
    h('span', { class: 'qrow-subj-ico', 'aria-hidden': 'true', text: s.icon }), iconOnly ? h('span', { class: 'sr-only', text: s.label }) : h('span', { class: 'qrow-subj-name', text: s.label }));
}
function subjectFilterValue() { const f = byId('quizSubjectFilter'); return f ? f.value : ''; }
async function setQuizSubject(id, subject) {
  if (!quizzes[id]) return; const old = quizzes[id].subject;
  quizzes[id].subject = subject; renderQuizList();
  try { await db.ref(QROOT + '/quizzes/' + id + '/subject').set(subject); pageNote('Subject set to ' + WQS.info(subject).label + ' ✓'); }
  catch (e) { console.warn(e); quizzes[id].subject = old; renderQuizList(); pageNote('Could not change the subject. Please try again.', 'error'); }
}
/* ---- rename (from the ⋯ menu, or the ✎ next to a name the page made up, like “Any subject – Dec 11”) ---- */
async function renameQuiz(id, title) {
  if (!quizzes[id]) return; const old = quizzes[id].title;
  quizzes[id].title = title; renderQuizList();
  if (id === currentQuizId && byId('editorTitle')) { byId('editorTitle').value = title; if (typeof updateCurrentQuizBar === 'function') updateCurrentQuizBar(); }
  try { await db.ref(QROOT + '/quizzes/' + id + '/title').set(title); pageNote('Renamed to “' + title + '” ✓'); }
  catch (e) { console.warn(e); quizzes[id].title = old; renderQuizList(); pageNote('Could not rename the quiz. Please try again.', 'error'); }
}
function startRenameQuiz(id) {
  const row = document.querySelector('#quizList .quiz-item[data-quiz-id="' + CSS.escape(id) + '"]'), t = row && row.querySelector('.quiz-item-title');
  if (!t || !quizzes[id]) return;
  const old = quizzes[id].title || '';
  const inp = h('input', { type: 'text', class: 'qrow-rename', value: old, maxlength: '120', 'aria-label': 'New name for the quiz', placeholder: 'Type a name, then press Enter' });
  const auto = row.querySelector('.qrow-autoname'); if (auto) auto.remove();
  t.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const finish = save => { if (done) return; done = true; const v = inp.value.trim(); if (save && v && v !== old) renameQuiz(id, v); else renderQuizList(); };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } });
  inp.addEventListener('blur', () => finish(true));
}
/* ---- the ⋯ menu on each row. It opens below (or above) its button with a fixed position, so the list box never cuts it off. ---- */
function closeRowMenus(except) { document.querySelectorAll('details.qrow-more[open]').forEach(d => { if (d !== except) d.open = false; }); }
function placeRowMenu(wrap) {
  const btn = wrap.querySelector('summary'), m = wrap.querySelector('.qrow-menu'); if (!btn || !m) return;
  const r = btn.getBoundingClientRect(), mh = m.offsetHeight, mw = m.offsetWidth;
  let top = r.bottom + 4; if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4);
  m.style.top = top + 'px'; m.style.left = Math.max(8, Math.min(r.right - mw, window.innerWidth - mw - 8)) + 'px';
}
function menuItem(props) { const fn = props.onclick; return h('button', Object.assign({}, props, { type: 'button', class: 'qrow-mi' + (props.class ? ' ' + props.class : ''), onclick: () => { closeRowMenus(); fn(); } })); }
function rowMenu(name, items) {
  const wrap = h('details', { class: 'qrow-more' },
    h('summary', { class: 'qrow-more-btn', 'aria-label': 'More for ' + name, title: 'More: rename, subject, move…', text: '⋯' }),
    h('div', { class: 'qrow-menu', 'data-overlap-ok': 'menu opened by the teacher, closes on any click outside' }, items));
  wrap.addEventListener('toggle', () => { if (wrap.open) { closeRowMenus(wrap); placeRowMenu(wrap); } });
  return wrap;
}
document.addEventListener('click', e => { if (!e.target.closest || !e.target.closest('details.qrow-more')) closeRowMenus(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeRowMenus(); });
window.addEventListener('resize', () => closeRowMenus());
// when the list scrolls (also when the browser scrolls a half-hidden row into view to open its menu) the open menu follows its row
document.addEventListener('scroll', e => { if (e.target && e.target.id === 'quizList') document.querySelectorAll('details.qrow-more[open]').forEach(placeRowMenu); }, true);
function subjectMenuEl(id, current) {
  return h('div', { class: 'qrow-mi-group', role: 'group', 'aria-label': 'Subject' },
    h('div', { class: 'qrow-mi-head', text: 'Subject' }),
    h('div', { class: 'qrow-mi-subjects' }, WQS.SUBJECTS.map(s => menuItem({ class: 'qrow-mi-subj subj-' + s.id + (s.id === current ? ' on' : ''), 'aria-pressed': s.id === current ? 'true' : 'false', text: s.icon + ' ' + s.label, onclick: () => { if (s.id !== current) setQuizSubject(id, s.id); } }))));
}
function renderQuizList() {
  const box = byId('quizList'); if (!box) return;
  const search = ((byId('quizSearch') || {}).value || '').trim().toLowerCase(), subj = subjectFilterValue();
  const everything = Object.keys(quizzes).map(id => ({ id, q: quizzes[id] || {} }));
  const all = everything.filter(x => x.q.draft !== true && x.q.libraryHidden !== true), drafts = everything.filter(x => myDraft(x.q));
  const isPast = x => x.q.archived === true;
  const given = givenLaunchRows();
  const counts = { current: all.filter(x => !isPast(x)).length, past: all.filter(isPast).length, drafts: drafts.length, given: given.filter(x => x.l.hiddenFromList !== true).length, library: window.WQLibrary ? window.WQLibrary.count() : 0 };
  ['current', 'given', 'past', 'drafts', 'library'].forEach(k => {
    const tab = byId('quizTab' + k[0].toUpperCase() + k.slice(1)), n = byId('quizCount' + k[0].toUpperCase() + k.slice(1));
    if (n) n.textContent = counts[k];
    if (tab) { tab.classList.toggle('active', quizTab === k); tab.setAttribute('aria-selected', quizTab === k ? 'true' : 'false'); }
  });
  const qs = byId('quizSearch'); if (qs && quizTab !== 'library') qs.placeholder = 'Search my quizzes…';
  // the subject filter works on Current, Given and Past (Drafts have no subject yet; the School Library has its own filters)
  const sf = byId('quizSubjectFilter'); if (sf) sf.classList.toggle('hidden', quizTab === 'library' || quizTab === 'drafts');
  if (quizTab !== 'library' && window.WQLibrary) window.WQLibrary.hideFilters();
  const homeTitle = byId('homeQuizzesTitle'); if (homeTitle) homeTitle.textContent = quizTab === 'library' ? 'School Library' : 'My quizzes';
  if (quizTab === 'library' && window.WQLibrary) { box.innerHTML = ''; window.WQLibrary.render(box, search); return; }
  if (quizTab === 'drafts') { box.innerHTML = ''; renderDraftList(box, drafts, search); return; }
  if (quizTab === 'given') { box.innerHTML = ''; renderGivenList(box, given, search, subj); return; }
  const subjName = subj ? WQS.info(subj).label : '';
  const rows = all.filter(x => isPast(x) === (quizTab === 'past'))
    .filter(x => !subj || quizSubject(x.q) === subj)
    .filter(x => !search || (String(x.q.title || '') + ' ' + skillLabel(x.q.skillType || 'comprehension') + ' ' + WQS.info(quizSubject(x.q)).label).toLowerCase().includes(search))
    .sort((a, b) => Number(b.q.updatedAt || b.q.createdAt || 0) - Number(a.q.updatedAt || a.q.createdAt || 0));
  box.innerHTML = '';
  if (!rows.length) {
    const empty = all.length === 0
      ? 'You have no quizzes yet. Pick one of the three ways to start on the left.'
      : (search ? 'No quizzes match “' + search + '”' + (subj ? ' in ' + subjName : '') + '.' : subj ? 'No ' + (quizTab === 'past' ? 'archived ' : '') + subjName + ' quizzes' + (quizTab === 'past' ? '' : ' ready to give') + '. Pick “All subjects” to see every quiz.' : (quizTab === 'past' ? 'No archived quizzes yet. When you are done with a quiz, use “Archive” in its ⋯ menu.' : 'No quizzes ready to give. Create one, or bring one back from Archived.'));
    box.appendChild(h('div', { class: 'empty', text: empty }));
    return;
  }
  rows.forEach(({ id, q }) => {
    const n = asArray(q.questions).length, types = quizTypeSummary(q), name = q.title || 'Untitled', subject = quizSubject(q), miss = quizMissingAnswers(q), auto = WQS.isAutoTitle(q.title);
    const card = h('div', { class: 'quiz-item qrow subj-' + subject + (id === currentQuizId ? ' active' : ''), 'data-quiz-id': id },
      subjectTagEl(subject),
      h('div', { class: 'qrow-name' },
        h('span', { class: 'quiz-item-title', title: name + ' · ' + skillLabel(q.skillType || 'comprehension') + (types ? ' · ' + types : ''), text: name }),
        auto ? h('button', { type: 'button', class: 'link-btn qrow-autoname', title: 'This name was made up when the quiz was saved. Give it a real name.', 'aria-label': 'Rename: ' + name, text: '✎ Rename', onclick: () => startRenameQuiz(id) }) : null),
      h('div', { class: 'quiz-item-meta' },
        h('span', { class: 'chip', title: n + ' question' + (n === 1 ? '' : 's') + (types ? ' · ' + types : ''), text: n + ' q' }),
        miss ? h('span', { class: 'chip lib-warn', title: 'Open it and fill in the missing answers before giving it.', text: '⚠ ' + miss + ' need' + (miss === 1 ? 's' : '') + ' an answer' }) : null),
      h('div', { class: 'quiz-item-actions' },
        h('button', { type: 'button', class: 'primary', text: 'Give to class', 'aria-label': 'Give to class: ' + name, onclick: () => giveQuizToClass(id) }),
        h('button', { type: 'button', class: 'secondary quiz-view-btn', text: 'View', 'aria-label': 'View: ' + name, title: 'Look through every question without changing anything.', onclick: () => openQuizView(id, 'mine') }),
        h('button', { type: 'button', class: 'secondary', text: 'Edit', 'aria-label': 'Edit: ' + name, onclick: () => loadQuizEditor(id) }),
        rowMenu(name, [
          menuItem({ class: 'qrow-mi-rename', text: '✎ Rename…', onclick: () => startRenameQuiz(id) }),
          subjectMenuEl(id, subject),
          menuItem({ class: 'quiz-archive', text: isPast({ q }) ? 'Back to Ready to Give' : 'Archive', title: isPast({ q }) ? 'Put this quiz back in Ready to Give.' : 'Put this quiz away in Archived. Nothing is deleted.', onclick: () => setQuizArchived(id, !isPast({ q })) }),
          window.WQLibrary ? menuItem({ class: 'lib-add', text: 'Add to school library', title: 'Share this quiz with every teacher at the school.', onclick: () => window.WQLibrary.addMine(id) }) : null,
          window.WQLibrary && q.copiedFromLibrary && window.WQLibrary.isAdmin() ? menuItem({ text: 'Update the library version', title: 'Replace the School Library questions with this edited copy.', onclick: () => window.WQLibrary.updateFromMine(id) }) : null])));
    box.appendChild(card);
  });
}
/* =====================  VIEW a quiz (read only)  =====================
 * Opens every question of a quiz as the teacher sees it (with the answer key). Nothing here changes the quiz.
 * Give to class / Edit / Add to library are right inside, so a teacher can look first and then act. */
function closeQuizView() { const m = byId('quizViewModal'); if (m) m.classList.add('hidden'); }
function openQuizView(id, source) {
  const lib = source === 'library', libItems = lib && window.WQLibrary && window.WQLibrary._items ? window.WQLibrary._items() : {};
  const q = lib ? libItems[id] : quizzes[id], modal = byId('quizViewModal'); if (!q || !modal) return;
  const qs = asArray(q.questions), title = q.title || 'Untitled';
  byId('quizViewTitle').textContent = title;
  byId('quizViewMeta').textContent = skillLabel(q.skillType || 'comprehension') + ' • ' + qs.length + ' question' + (qs.length === 1 ? '' : 's') + (lib ? ' • School Library' : '') + ' • read only';
  const body = byId('quizViewBody'); body.innerHTML = '';
  if (!qs.length) body.appendChild(h('div', { class: 'empty', text: 'This quiz has no questions yet.' }));
  qs.forEach((x, i) => {
    const t = WQT.typeOf(x), head = String(x.q || '').trim() || typeLabel(t);
    const card = h('div', { class: 'qv-q' },
      h('div', { class: 'qv-qhead' }, h('b', { text: (i + 1) + '.' }), h('span', { class: 'chip', text: typeLabel(t) }), h('span', { class: 'qv-qtext', dir: 'auto', text: head })),
      h('div', { class: 'qv-detail', html: questionDetailHtml(x, '') }));
    body.appendChild(card);
  });
  const act = byId('quizViewActions'); act.innerHTML = '';
  const go = fn => () => { closeQuizView(); fn(); };
  if (lib) {
    act.appendChild(h('button', { type: 'button', class: 'primary', text: 'Give to class', onclick: go(() => window.WQLibrary.give(id)) }));
    act.appendChild(h('button', { type: 'button', class: 'secondary', text: 'Copy to my quizzes', onclick: go(() => window.WQLibrary.copyToMine(id)) }));
  } else {
    act.appendChild(h('button', { type: 'button', class: 'primary', text: 'Give to class', onclick: go(() => giveQuizToClass(id)) }));
    act.appendChild(h('button', { type: 'button', class: 'secondary', text: 'Edit', onclick: go(() => loadQuizEditor(id)) }));
    if (window.WQLibrary) act.appendChild(h('button', { type: 'button', class: 'secondary', text: 'Add to library', title: 'Share this quiz with every teacher at the school.', onclick: go(() => window.WQLibrary.addMine(id)) }));
  }
  act.appendChild(h('button', { type: 'button', class: 'secondary', text: 'Close', onclick: closeQuizView }));
  modal.classList.remove('hidden');
  const first = act.querySelector('button'); if (first) first.focus();
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const m = byId('quizViewModal'); if (m && !m.classList.contains('hidden')) closeQuizView(); } });
function applyQuizFilters() { renderQuizList(); }
function filterQuizList() { renderQuizList(); }
// Questions with no saved answer (flagged by an import) must be completed before a quiz can be given.
function quizMissingAnswers(q) { return asArray(q && q.questions).filter(x => x && x.needsAnswer === true).length; }
function giveQuizToClass(id) {
  const miss = quizMissingAnswers(quizzes[id]);
  if (miss) { pageNote('This quiz has ' + miss + ' question' + (miss === 1 ? '' : 's') + ' with no saved answer. Open it with Edit and fill in the answers before giving it.', 'error'); return; }
  loadQuizEditor(id, true);
  showSetupStep('assign');
}
async function setQuizArchived(id, archived) {
  if (!quizzes[id] || (quizzes[id].archived === true) === archived) return;
  quizzes[id].archived = archived; quizTab = archived ? 'current' : 'past'; renderQuizList();
  try { await db.ref(QROOT + '/quizzes/' + id + '/archived').set(archived); }
  catch (e) { console.warn(e); quizzes[id].archived = !archived; renderQuizList(); pageNote('Could not move the quiz. Please try again.', 'error'); }
}

/* =====================  GIVEN (quizzes already given to students)  =====================
 * Read-only: built from the launch records that already exist. Nothing here changes past data. */
let givenShowAll = false, givenShowHidden = false, givenDataRequest = null;
function givenLaunchRows() {
  return Object.keys(allLaunches || {}).map(id => ({ id, l: allLaunches[id] || {} })).filter(x => x.l.quizSnapshot)
    .sort((a, b) => Number(b.l.createdAt || 0) - Number(a.l.createdAt || 0));
}
// Real class name: the same names the Give step uses (B3 ET / B3 WT, or the class's own name).
function givenClassName(id) {
  const hit = (typeof giveClasses !== 'undefined' ? giveClasses : []).find(c => c.id === id);
  return hit ? hit.label : classLabel(id);
}
function ensureGivenData() {
  if (givenDataRequest) return givenDataRequest;
  givenDataRequest = Promise.all([
    (typeof giveClasses !== 'undefined' && !giveClasses.length && typeof loadGiveClasses === 'function') ? loadGiveClasses().then(r => { giveClasses = r; }).catch(() => {}) : null,
    typeof loadQuizHistoryData === 'function' ? loadQuizHistoryData().catch(() => {}) : null
  ]).then(() => { if (quizTab === 'given') renderQuizList(); }).finally(() => { givenDataRequest = null; });
  return givenDataRequest;
}
// Nigri: only East / West Track have a Nigri roster (staging shows the buttons too, switched off). A sent mark is recorded on the original launch.
function givenNigriApplies(l) { return l.classId === 'et' || l.classId === 'wt' || !!(window.B3_STAGING_FEATURES && window.B3_STAGING_FEATURES.nigriSync === false); }
function givenNigriInfo(id) {
  let cur = id;
  for (let i = 0; i < 10; i++) { const l = (allLaunches || {})[cur] || {}, p = l.retakeOf || l.makeupOf; if (!p || !(allLaunches || {})[p]) break; cur = p; }
  const l = (allLaunches || {})[cur] || {};
  // Sent either way: "Send marks to Nigri" (nigriMarksEntry) or the older Results screen (nigriSync).
  return (window.nigriQuizSentInfo && window.nigriQuizSentInfo(id)) || (l.nigriSync ? { at: l.nigriSync.at } : null);
}
async function hideGivenQuiz(id, hidden) {
  try { await db.ref(QROOT + '/launches/' + id + '/hiddenFromList').set(hidden ? true : null); } catch (e) { alert('Could not ' + (hidden ? 'hide' : 'show') + ' this quiz: ' + (e.message || e)); }
  renderQuizList();
}
async function deleteGivenQuiz(id) { await deleteLaunch(id); renderQuizList(); }
// "x of y boys finished" and the class average for one given quiz (only boys who finished count toward the average;
// typed answers not marked yet count 0 until marked, and the average says "so far").
function givenStats(id, l) {
  const n = asArray((l.quizSnapshot || {}).questions).length, expected = rosterRowsForLaunch(l).length;
  const finished = Object.keys((completions || {})[id] || {}).filter(s => !isHiddenStudent(s));
  const rr = (allResponses || {})[id] || {};
  let pending = 0;
  const avg = WQS.classAverage(finished, s => { const mk = WQMarks.markOf(n, rr[s]); pending += mk.pending; return mk.pct; });
  return { expected, done: finished.length, avg, pending };
}
function givenSubject(l) { const snap = l.quizSnapshot || {}, q = (quizzes || {})[l.quizId] || {}; return quizSubject({ subject: snap.subject || q.subject, skillType: snap.skillType || q.skillType }); }
function renderGivenList(box, rows, search, subj) {
  const matches = x => (!subj || givenSubject(x.l) === subj) && (!search || (String(x.l.quizSnapshot.title || '') + ' ' + givenClassName(x.l.classId)).toLowerCase().includes(search));
  const hiddenRows = rows.filter(x => x.l.hiddenFromList === true && matches(x));
  const shown = rows.filter(x => matches(x) && (givenShowHidden ? x.l.hiddenFromList === true : x.l.hiddenFromList !== true));
  if (!shown.length) { box.appendChild(h('div', { class: 'empty', text: givenShowHidden ? 'No hidden quizzes.' : (rows.length ? (search ? 'No assigned quizzes match “' + search + '”.' : subj ? 'No assigned ' + WQS.info(subj).label + ' quizzes. Pick “All subjects” to see every quiz.' : 'All assigned quizzes are hidden.') : 'No quizzes have been given yet. Find one in Ready to Give and click “Give to class”.') })); }
  const list = givenShowAll ? shown : shown.slice(0, 30);
  list.forEach(({ id, l }) => {
    const snap = l.quizSnapshot, n = asArray(snap.questions).length, ended = launchIsEnded(l), kind = launchKindLabel(l), name = snap.title || 'Untitled';
    const info = givenNigriApplies(l) ? givenNigriInfo(id) : null, st = givenStats(id, l);
    // Opens the quiz in Results and sends from there: only boys not in Nigri yet go, never a second mark for the same boys.
    const sendNigri = () => { showTab('results'); openResultsLaunch(id); if (window.sendQuizMarksToNigri) window.sendQuizMarksToNigri(id, 'resultsNigriStatus'); };
    box.appendChild(h('div', { class: 'quiz-item qrow given subj-' + givenSubject(l), 'data-launch-id': id },
      subjectTagEl(givenSubject(l), true),
      h('div', { class: 'qrow-name' }, h('span', { class: 'quiz-item-title', title: name + ' · ' + n + ' question' + (n === 1 ? '' : 's') + ' · given ' + fmtDate(l.createdAt), text: name })),
      h('div', { class: 'quiz-item-meta' },
        h('span', { class: 'chip blue qrow-class' + (ended ? '' : ' qrow-open'), title: givenClassName(l.classId) + ' · given ' + fmtDate(l.createdAt) + (ended ? ' · ended' : ' · still open: boys can still answer'), text: (ended ? '' : '● ') + new Date(Number(l.createdAt) || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' · ' + givenClassName(l.classId) }),
        kind ? h('span', { class: 'chip', text: kind }) : null,
        givenNigriApplies(l) ? (info
          ? h('span', { class: 'chip qrow-nigri sent', title: 'Sent to Nigri ✓ on ' + new Date(Number(info.at)).toLocaleDateString(), text: 'Nigri ✓' })
          : h('button', { type: 'button', class: 'chip qrow-nigri not-sent', title: 'Not sent to Nigri. Click to send these marks.', 'aria-label': 'Not sent to Nigri. Send: ' + name, disabled: !window.sendQuizMarksToNigri, text: 'Not sent', onclick: sendNigri })) : null,
        h('span', { class: 'qrow-finished', title: st.expected ? st.done + ' of ' + st.expected + ' boys finished' : st.done + ' finished', text: st.expected ? st.done + ' of ' + st.expected + ' boys finished' : st.done + ' boys finished' }),
        h('span', { class: 'qrow-avg' + (st.avg === null ? ' none' : ''), title: st.avg === null ? 'Nobody has finished yet.' : 'Class average of the boys who finished' + (st.pending ? ' (so far: ' + WQMarks.pendingText(st.pending) + ')' : ''), text: st.avg === null ? 'Avg –' : 'Avg ' + st.avg + '%' + (st.pending ? '*' : '') })),
      h('div', { class: 'quiz-item-actions' },
        h('button', { type: 'button', class: 'primary qrow-results', text: 'Results', 'aria-label': 'Results: ' + name, onclick: () => { showTab('results'); openResultsLaunch(id); } }),
        rowMenu(name, [
          givenNigriApplies(l) ? menuItem({ class: 'qrow-mi-nigri', text: 'Send marks to Nigri', disabled: !window.sendQuizMarksToNigri, title: window.sendQuizMarksToNigri ? (info ? 'Already in Nigri. Sends only boys who are not in Nigri yet (never a second mark for the same boys).' : 'Save these marks to the Nigri gradebook.') : 'Nigri sending is off here.', onclick: sendNigri }) : null,
          menuItem({ text: givenShowHidden ? 'Show in list' : 'Hide', title: givenShowHidden ? 'Put this quiz back in the Assigned list.' : 'Take this quiz off the list. Nothing is deleted.', onclick: () => hideGivenQuiz(id, !givenShowHidden) }),
          menuItem({ class: 'danger-text', text: 'Delete', title: 'Delete this quiz and its results. Nigri is not touched.', onclick: () => deleteGivenQuiz(id) })]))));
  });
  if (givenShowHidden || hiddenRows.length) box.appendChild(h('button', { type: 'button', class: 'secondary qrow-foot', text: givenShowHidden ? '← Back to the Assigned list' : 'Show hidden quizzes (' + hiddenRows.length + ')', onclick: () => { givenShowHidden = !givenShowHidden; givenShowAll = false; renderQuizList(); } }));
  if (!givenShowAll && shown.length > list.length) box.appendChild(h('button', { type: 'button', class: 'secondary qrow-foot', text: 'Show all ' + shown.length, onclick: () => { givenShowAll = true; renderQuizList(); } }));
}

/* =====================  DRAFTS (saved automatically)  =====================
 * A draft is a record in the quizzes list with draft:true, kept for the teacher who made it.
 * stage 'pick' = computer-made questions still being chosen (draftCandidates);
 * stage 'edit' = a quiz being written or edited, not yet saved (draftRows).
 * Saving it as a quiz writes a normal quiz and deletes the draft. */
let currentDraftId = '', currentDraftOrigin = 'hand', draftTimer = null;
function teacherUid() { try { return (firebase.auth().currentUser || {}).uid || ''; } catch (e) { return ''; } }
function myDraft(q) { return q && q.draft === true && (!q.ownerUid || q.ownerUid === teacherUid()); }
function resetDraftState() { currentDraftId = ''; currentDraftOrigin = 'hand'; clearTimeout(draftTimer); draftTimer = null; }
function scheduleDraftSave() { if (currentQuizId) return; clearTimeout(draftTimer); draftTimer = setTimeout(saveDraftNow, 700); }
function plainCopy(v) { return JSON.parse(JSON.stringify(v)); }
function editorHasContent() { return !!byId('editorTitle').value.trim() || editorQuestions.some(r => !rowIsBlank(r)); }
async function saveDraftNow() {
  clearTimeout(draftTimer); draftTimer = null;
  if (currentQuizId) return;
  const step = typeof currentSetupStep === 'function' ? currentSetupStep() : '';
  let fields;
  const reviewOpen = byId('generatorReview') && !byId('generatorReview').classList.contains('hidden');
  const label = byId('generatorSourceLabel').value.trim();
  if (step === 'generate' && reviewOpen && generatorCandidates.length) {
    fields = { stage: 'pick', title: label ? label + ' (computer draft)' : 'Computer draft', skillType: byId('generatorType').value, sourceLabel: label,
      draftCandidates: generatorCandidates.map(c => ({ selected: c.selected !== false, question: c.question, focus: c.focus || '', whySelected: c.whySelected || '', tooLong: !!c.tooLong })), draftRows: null };
  } else if (step === 'edit' && editorHasContent()) {
    fields = { stage: 'edit', title: byId('editorTitle').value.trim(), skillType: byId('editorSkillType').value, sourceLabel: byId('editorSourceLabel').value.trim(),
      draftRows: editorQuestions.map(r => { const c = Object.assign({}, r); delete c._problems; return c; }), draftCandidates: null };
  } else return;
  const first = !currentDraftId; if (first) currentDraftId = Date.now() + '_draft';
  const id = currentDraftId, ref = db.ref(QROOT + '/quizzes/' + id);
  const rec = Object.assign({ draft: true, ownerUid: teacherUid(), origin: currentDraftOrigin, updatedAt: firebase.database.ServerValue.TIMESTAMP }, plainCopy(fields));
  if (first) rec.createdAt = firebase.database.ServerValue.TIMESTAMP;
  try { await ref.update(rec); } catch (e) { console.warn('Draft not saved', e); if (first && currentDraftId === id) currentDraftId = ''; }
}
window.addEventListener('pagehide', () => { if (draftTimer) saveDraftNow(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && draftTimer) saveDraftNow(); });
async function finishDraftAfterSave() {
  clearTimeout(draftTimer); draftTimer = null;
  const id = currentDraftId; currentDraftId = ''; currentDraftOrigin = 'hand';
  if (id) { try { await db.ref(QROOT + '/quizzes/' + id).remove(); } catch (e) { console.warn(e); } }
}
function draftCount(q) {
  if (q.stage === 'pick') return asArray(q.draftCandidates).length;
  return asArray(q.draftRows).filter(r => !rowIsBlank(r)).length;
}
function draftSource(q) {
  const base = q.origin === 'computer' ? 'Made by the computer' : q.origin === 'import' ? 'From a file' : 'Written by hand';
  return base + (q.sourceLabel ? ' · ' + q.sourceLabel : '');
}
function renderDraftList(box, drafts, search) {
  const rows = drafts.filter(x => !search || (String(x.q.title || '') + ' ' + String(x.q.sourceLabel || '')).toLowerCase().includes(search))
    .sort((a, b) => Number(b.q.updatedAt || b.q.createdAt || 0) - Number(a.q.updatedAt || a.q.createdAt || 0));
  if (!rows.length) { box.appendChild(h('div', { class: 'empty', text: drafts.length ? 'No drafts match “' + search + '”.' : 'No drafts. Drafts are saved here automatically while you write a quiz or let the computer make one.' })); return; }
  rows.forEach(({ id, q }) => {
    const n = draftCount(q), name = q.title || 'Untitled draft', pick = q.stage === 'pick';
    box.appendChild(h('div', { class: 'quiz-item qrow draft', 'data-draft-id': id },
      h('div', { class: 'qrow-name' }, h('span', { class: 'quiz-item-title', title: name, text: name })),
      h('div', { class: 'quiz-item-meta' },
        h('span', { class: 'chip', text: 'Draft' }),
        h('span', { class: 'chip', text: n + ' question' + (n === 1 ? '' : 's') }),
        h('span', { class: 'quiz-item-types', text: draftSource(q) + ' · ' + fmtDate(q.updatedAt || q.createdAt) })),
      h('div', { class: 'quiz-item-actions' },
        h('button', { type: 'button', class: 'primary', text: pick ? 'Keep picking' : 'Keep editing', 'aria-label': (pick ? 'Keep picking: ' : 'Keep editing: ') + name, onclick: () => openDraft(id) }),
        h('button', { type: 'button', class: 'secondary', text: pick ? 'Turn into quiz' : 'Save as quiz', 'aria-label': 'Turn into a quiz: ' + name, onclick: () => draftToQuiz(id) }),
        h('button', { type: 'button', class: 'link-btn quiz-archive', text: 'Delete', 'aria-label': 'Delete draft: ' + name, onclick: () => deleteDraft(id) }))));
  });
}
function candidatesFromDraft(q) {
  return asArray(q.draftCandidates).map(c => { const question = c.question; return { selected: c.selected !== false, row: WQT.toEditor(question, question.skillType), question, focus: c.focus || '', whySelected: c.whySelected || '', tooLong: !!c.tooLong }; });
}
function rowsFromDraft(q) {
  return asArray(q.draftRows).map(r => {
    const row = WQT.blankRow(r.type, r.skillType || 'general');
    Object.keys(r).forEach(k => { row[k] = Array.isArray(row[k]) ? asArray(r[k]) : r[k]; });
    return row;
  });
}
function openDraft(id, thenUse) {
  const q = quizzes[id]; if (!q) return;
  newQuizDraft(); currentDraftId = id; currentDraftOrigin = q.origin || 'hand';
  byId('editorSkillType').value = q.skillType || 'general'; byId('editorSourceLabel').value = q.sourceLabel || '';
  if (q.stage === 'pick') {
    generatorCandidates = candidatesFromDraft(q);
    byId('generatorSourceLabel').value = q.sourceLabel || ''; byId('generatorType').value = q.skillType || 'general'; generatorTypeChanged();
    byId('generatorReview').classList.remove('hidden'); renderCandidates();
    byId('generatorStatus').style.color = ''; byId('generatorStatus').textContent = 'Reopened your draft with ' + generatorCandidates.length + ' question' + (generatorCandidates.length === 1 ? '' : 's') + '. Keep ticking the ones you want.';
    showSetupStep('generate');
    if (thenUse) addSelectedCandidates(true);
    return;
  }
  byId('editorTitle').value = q.title || ''; editorQuestions = rowsFromDraft(q); renderEditorRows(); showSetupStep('edit');
  setupMsg('Reopened your draft. It saves itself as you work.');
}
async function draftToQuiz(id) {
  const q = quizzes[id]; if (!q) return;
  if (q.stage === 'pick') { openDraft(id, true); return; }
  openDraft(id);
  const saved = await saveQuiz();
  if (saved) { showSetupStep('library'); setQuizTab('current'); pageNote('Saved as a quiz ✓'); }
}
async function deleteDraft(id) {
  const q = quizzes[id] || {};
  if (!confirm('Delete the draft “' + (q.title || 'Untitled draft') + '”? This cannot be undone.')) return;
  if (currentDraftId === id) resetDraftState();
  try { await db.ref(QROOT + '/quizzes/' + id).remove(); } catch (e) { console.warn(e); pageNote('Could not delete the draft. Please try again.', 'error'); }
}
// A name for a quiz saved without one: the source if there is one, otherwise the topic and today's date.
function suggestQuizTitle(sourceLabel, skillType) {
  if (sourceLabel) return sourceLabel + ' quiz';
  const d = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return skillLabel(skillType || 'general') + ' – ' + d;
}
// Typing anywhere in the editor saves the draft.
(function () {
  const step = byId('stepEdit'); if (!step) return;
  ['input', 'change'].forEach(ev => step.addEventListener(ev, scheduleDraftSave));
})();

/* =====================  EDITOR  ===================== */
let lastNewType = 'mc';
function newQuizDraft() {
  currentQuizId = ''; resetDraftState(); byId('editorTitle').value = ''; byId('editorSkillType').value = 'general'; byId('editorSourceLabel').value = '';
  editorQuestions = []; renderEditorRows(); byId('deleteQuizBtn').disabled = true; setupMsg(''); renderQuizList();
}
function loadQuizEditor(id, stay) {
  currentQuizId = id; resetDraftState(); const q = quizzes[id] || {};
  byId('editorTitle').value = q.title || ''; byId('editorSkillType').value = q.skillType || 'comprehension'; byId('editorSourceLabel').value = q.sourceLabel || '';
  editorQuestions = asArray(q.questions).map(x => WQT.toEditor(x, q.skillType || 'comprehension'));
  renderEditorRows(); byId('deleteQuizBtn').disabled = false; setupMsg('');
  renderQuizList(); if (!stay) showSetupStep('edit');
}
function defaultMcChoices() { return byId('generatorChoices') && byId('generatorChoices').value === '4' ? ['', '', '', ''] : ['', '', '']; }
function addEditorRow(type) {
  const t = TYPE_ORDER.includes(type) ? type : (byId('newQuestionType') ? byId('newQuestionType').value : lastNewType);
  lastNewType = t;
  const skill = isMultiSkill(byId('editorSkillType').value) ? 'comprehension' : byId('editorSkillType').value;
  const row = WQT.blankRow(t, skill);
  if (t === 'mc') row.choices = defaultMcChoices();
  editorQuestions.push(row); renderEditorRows();
  const rows = byId('editorRows').children; const last = rows[rows.length - 1];
  if (last) { last.scrollIntoView({ block: 'center', behavior: 'smooth' }); const f = last.querySelector('input[type=text],textarea'); if (f) setTimeout(() => f.focus(), 250); }
}
function editorSkillChanged() { const t = byId('editorSkillType').value; if (!isMultiSkill(t)) editorQuestions.forEach(x => x.skillType = t); renderEditorRows(); }
function removeEditorRow(i) { editorQuestions.splice(i, 1); renderEditorRows(); }
function moveEditorRow(i, d) { const j = i + d; if (j < 0 || j >= editorQuestions.length) return; const [r] = editorQuestions.splice(i, 1); editorQuestions.splice(j, 0, r); renderEditorRows(); }
function changeRowType(i, t) {
  const old = editorQuestions[i], row = WQT.blankRow(t, old.skillType);
  row.q = old.q;
  if ((t === 'mc' || t === 'checkbox') && (old.type === 'mc' || old.type === 'checkbox')) row.choices = old.choices.slice(0, t === 'mc' ? 4 : 6);
  if (t === 'checkbox' && old.type === 'mc') row.correctIndexes = [old.correctIndex];
  if (t === 'mc' && old.type === 'checkbox') row.correctIndex = old.correctIndexes[0] || 0;
  if (t === 'mc' && row.choices.length < 3) while (row.choices.length < 3) row.choices.push('');
  if (t === 'checkbox') while (row.choices.length < 4) row.choices.push('');
  if (t === 'highlight' && old.text) { row.text = old.text; }
  if (t === 'gap' && old.markup) { row.markup = old.markup; }
  editorQuestions[i] = row; renderEditorRows();
}
function rowIsBlank(r) {
  const empty = v => !String(v == null ? '' : v).trim();
  return empty(r.q) && (r.choices || []).every(empty) && empty(r.text) && empty(r.markup)
    && (r.items || []).every(x => empty(x && typeof x === 'object' ? x.t : x)) && (r.categories || []).every(empty);
}
function updateEditorCount() {
  const ct = byId('editorCountTitle'); if (ct) ct.textContent = 'Questions (' + editorQuestions.length + ')';
}
function textInput(value, placeholder, oninput, extra) {
  return h('input', Object.assign({ type: 'text', dir: 'auto', value: value || '', placeholder: placeholder || '', oninput: e => oninput(e.target.value) }, extra || {}));
}
function fieldLabel(text, hint) { return h('label', { class: 'ed-label' }, text, hint ? h('span', { class: 'ed-hint', text: ' ' + hint }) : null); }
function smallBtn(text, onclick, cls) { return h('button', { type: 'button', class: cls || 'secondary small-btn', text, onclick }); }

function editorRowEl(r, i, quizSkill) {
  const t = r.type, multi = isMultiSkill(quizSkill);
  const head = h('div', { class: 'editor-head' },
    h('b', { text: 'Question ' + (i + 1) }),
    h('div', { class: 'controls' },
      h('label', { class: 'ed-inline' }, 'Type ', h('select', { 'aria-label': 'Question type', html: typeOptionsHtml(t), onchange: e => changeRowType(i, e.target.value) })),
      h('select', { 'aria-label': 'Subject', disabled: !multi, html: ['general:Any subject', 'shorashim:Shoroshim', 'translation:Chumash Translation', 'comprehension:Chumash Comprehension'].map(s => { const [v, l] = s.split(':'); return '<option value="' + v + '"' + (r.skillType === v ? ' selected' : '') + '>' + l + '</option>'; }).join(''), onchange: e => { r.skillType = e.target.value; } }),
      i > 0 ? smallBtn('↑', () => moveEditorRow(i, -1), 'secondary small-btn') : null,
      i < editorQuestions.length - 1 ? smallBtn('↓', () => moveEditorRow(i, 1), 'secondary small-btn') : null,
      h('button', { type: 'button', class: 'danger', style: 'padding:5px 9px', text: 'Remove', onclick: () => removeEditorRow(i) })));
  const row = h('div', { class: 'editor-row type-' + t, 'data-row': i }, head, h('div', { class: 'ed-hint type-hint', text: WQT.HINTS[t] }));
  const body = h('div', { class: 'ed-body' });
  ({ mc: editMc, checkbox: editCheckbox, truefalse: editTf, highlight: editHighlight, gap: editGap, sorter: editSorter, categorizer: editCategorizer, freetext: editFreetext })[t](r, body, i);
  row.appendChild(body);
  row.appendChild(h('details', { class: 'ed-more', open: !!(r.hint || r.explanation || r.points) },
    h('summary', { text: 'Hint, explanation & points (optional)' }),
    h('div', { class: 'ed-field' }, fieldLabel('Hint', '(students can open it before answering)'), textInput(r.hint, 'A short clue', v => { r.hint = v; })),
    h('div', { class: 'ed-field' }, fieldLabel('Explanation', '(shown with the answer, and in the student’s review)'), textInput(r.explanation, 'Why this is the answer', v => { r.explanation = v; })),
    h('div', { class: 'ed-field ed-points' }, fieldLabel('Points', '(saved for reference; every question still counts equally for now)'), textInput(r.points, '1', v => { r.points = v; }, { inputmode: 'decimal' }))));
  if (r._problems && r._problems.length) row.appendChild(h('div', { class: 'ed-problems' }, r._problems.map(p => h('div', { text: '⚠ ' + p }))));
  return row;
}
function renderEditorRows() {
  const box = byId('editorRows'); box.innerHTML = '';
  const quizSkill = byId('editorSkillType').value;
  editorQuestions.forEach((r, i) => box.appendChild(editorRowEl(r, i, quizSkill)));
  if (!editorQuestions.length) box.appendChild(h('div', { class: 'empty', style: 'margin-top:12px', html: 'No questions yet. Choose a question type above and click <b>+ Add question</b>, or import a file.' }));
  updateEditorCount(); if (typeof updateCurrentQuizBar === 'function') updateCurrentQuizBar();
  scheduleDraftSave();
}
function questionField(r, placeholder, label) {
  return h('div', { class: 'ed-field' }, fieldLabel(label || 'Question'), textInput(r.q, placeholder, v => { r.q = v; }));
}
// ----- multiple choice
function editMc(r, body, i) {
  body.appendChild(questionField(r, 'Question'));
  const list = h('div', { class: 'choice-grid' });
  r.choices.forEach((c, ci) => {
    list.appendChild(h('div', { class: 'choice-edit' + (Number(r.correctIndex) === ci ? ' correct' : '') },
      h('label', { class: 'ed-radio', title: 'This is the correct answer' }, h('input', { type: 'radio', name: 'mc' + i, checked: Number(r.correctIndex) === ci, onchange: () => { r.correctIndex = ci; renderEditorRows(); } }), ' ' + String.fromCharCode(65 + ci) + (Number(r.correctIndex) === ci ? ' ✓ correct' : '')),
      textInput(c, 'Answer ' + String.fromCharCode(65 + ci), v => { r.choices[ci] = v; })));
  });
  body.appendChild(list);
  body.appendChild(h('div', { class: 'controls', style: 'margin-top:7px' },
    r.choices.length < 4 ? smallBtn('+ 4th choice', () => { r.choices.push(''); renderEditorRows(); }) : smallBtn('Use 3 choices', () => { r.choices = r.choices.slice(0, 3); if (r.correctIndex > 2) r.correctIndex = 0; renderEditorRows(); }),
    h('span', { class: 'ed-hint', text: 'Pick the round button next to the correct answer.' })));
}
// ----- checkboxes
function editCheckbox(r, body) {
  body.appendChild(questionField(r, 'Question — for example “Which of these did Avraham give the guests?”'));
  const list = h('div', { class: 'cb-list' });
  r.choices.forEach((c, ci) => {
    const on = r.correctIndexes.includes(ci);
    list.appendChild(h('div', { class: 'choice-edit' + (on ? ' correct' : '') },
      h('label', { class: 'ed-radio', title: 'Tick every correct answer' }, h('input', { type: 'checkbox', checked: on, onchange: e => { r.correctIndexes = e.target.checked ? [...new Set([...r.correctIndexes, ci])] : r.correctIndexes.filter(x => x !== ci); renderEditorRows(); } }), ' ' + (on ? '✓ correct' : 'correct?')),
      textInput(c, 'Choice ' + (ci + 1), v => { r.choices[ci] = v; }),
      r.choices.length > 2 ? smallBtn('×', () => { r.choices.splice(ci, 1); r.correctIndexes = r.correctIndexes.filter(x => x !== ci).map(x => x > ci ? x - 1 : x); renderEditorRows(); }, 'danger small-btn') : null));
  });
  body.appendChild(list);
  body.appendChild(h('div', { class: 'controls', style: 'margin-top:7px' },
    r.choices.length < WQT.LIMITS.checkboxMax ? smallBtn('+ Add a choice', () => { r.choices.push(''); renderEditorRows(); }) : null,
    h('span', { class: 'ed-hint', text: 'Tick every correct answer. Students get partial credit: credit for each right pick, minus wrong picks.' })));
}
// ----- true / false
function editTf(r, body, i) {
  body.appendChild(questionField(r, 'A statement, for example “Avraham ran to greet the three men.”', 'Statement'));
  body.appendChild(h('div', { class: 'tf-pick' }, h('span', { class: 'ed-label', text: 'The statement is:' }),
    [['True', 0], ['False', 1]].map(([lab, v]) => h('label', { class: 'ed-radio big' + (Number(r.correctIndex) === v ? ' correct' : '') }, h('input', { type: 'radio', name: 'tf' + i, checked: Number(r.correctIndex) === v, onchange: () => { r.correctIndex = v; renderEditorRows(); } }), ' ' + lab))));
}
// ----- highlight text
function editHighlight(r, body) {
  body.appendChild(questionField(r, 'Instruction — for example “Tap the word that means ‘tent’.”', 'Instruction'));
  const ta = h('textarea', { class: 'heb-text', dir: 'auto', rows: 2, placeholder: 'Paste the pasuk here…', value: r.text || '', oninput: e => {
    const before = WQT.tokenize(r.text), chosen = r.correctWords.map(k => before[k]); r.text = e.target.value;
    const now = WQT.tokenize(r.text), used = new Set();
    r.correctWords = chosen.map(w => { const k = now.findIndex((x, ix) => x === w && !used.has(ix)); if (k >= 0) used.add(k); return k; }).filter(k => k >= 0);
    drawChips();
  } });
  const chips = h('div', { class: 'word-chips', dir: 'rtl' });
  const sum = h('div', { class: 'ed-hint' });
  function drawChips() {
    chips.innerHTML = ''; const toks = WQT.tokenize(r.text);
    toks.forEach((w, k) => chips.appendChild(h('button', { type: 'button', class: 'word-chip' + (r.correctWords.includes(k) ? ' on' : ''), text: w, 'aria-pressed': r.correctWords.includes(k) ? 'true' : 'false', onclick: () => { r.correctWords = r.correctWords.includes(k) ? r.correctWords.filter(x => x !== k) : [...r.correctWords, k].sort((a, b) => a - b); drawChips(); } })));
    sum.textContent = toks.length ? 'Tap the word(s) students should find. Selected: ' + (r.correctWords.length ? r.correctWords.map(k => toks[k]).join(' · ') : 'none yet') : 'The words will appear here so you can tap the correct ones.';
  }
  body.appendChild(h('div', { class: 'ed-field' }, fieldLabel('The pasuk or sentence students will tap'), ta));
  body.appendChild(chips); body.appendChild(sum); drawChips();
}
// ----- fill in the gap
function editGap(r, body) {
  const gapGroup = 'gm' + Math.random().toString(36).slice(2);
  body.appendChild(questionField(r, 'Instruction (optional) — for example “Fill in the missing word.”', 'Instruction'));
  const ta = h('textarea', { dir: 'auto', rows: 2, placeholder: 'Avraham sat at the [[tent]] opening', value: r.markup || '', oninput: e => { r.markup = e.target.value; drawPreview(); } });
  const makeGap = smallBtn('[[ ]] Make the selected word a gap', () => {
    const s = ta.selectionStart, e = ta.selectionEnd; if (s === e) { pageNote('Select a word in the sentence first, then click this.', 'error'); return; }
    ta.value = ta.value.slice(0, s) + '[[' + ta.value.slice(s, e) + ']]' + ta.value.slice(e); r.markup = ta.value; drawPreview();
  });
  const preview = h('div', { class: 'gap-preview' });
  const bank = h('div', { class: 'ed-field' + (r.gapMode === 'dropdown' ? '' : ' hidden') },
    fieldLabel('Wrong words for the drop-down', '(the correct words are added automatically; separate with commas)'),
    textInput((r.options || []).filter(Boolean).join(', '), 'house, cave, field', v => { r.options = v.split(/[,;،]/).map(s => s.trim()).filter(Boolean); }));
  function drawPreview() {
    const p = WQT.parseGapMarkup(r.markup || ''); const parts = WQT.gapParts(p.text);
    preview.innerHTML = '';
    if (!p.answers.length) { preview.textContent = 'Wrap each missing word in double brackets, like [[tent]]. Add alternatives with a bar: [[tent|ohel]].'; return; }
    parts.forEach((part, k) => { preview.append(document.createTextNode(part)); if (k < p.answers.length) preview.append(h('span', { class: 'gap-blank', text: p.answers[k].join(' / ') || '?' })); });
  }
  body.appendChild(h('div', { class: 'ed-field' }, fieldLabel('The sentence — wrap each missing word in [[double brackets]]'), ta));
  body.appendChild(h('div', { class: 'controls', style: 'margin:6px 0' }, makeGap));
  body.appendChild(preview);
  body.appendChild(h('div', { class: 'tf-pick' }, h('span', { class: 'ed-label', text: 'Students:' }),
    [['typed', 'type the word'], ['dropdown', 'pick from a drop-down']].map(([v, lab]) => h('label', { class: 'ed-radio' + (r.gapMode === v ? ' correct' : '') }, h('input', { type: 'radio', name: gapGroup, checked: r.gapMode === v, onchange: () => { r.gapMode = v; renderEditorRows(); } }), ' ' + lab))));
  body.appendChild(bank); drawPreview();
}
// ----- free text
function editFreetext(r, body) {
  body.appendChild(questionField(r, 'A question students answer in their own words, for example “Why did Avraham run to greet the guests?”', 'Question'));
  body.appendChild(h('div', { class: 'ed-hint', text: 'Students type their answer (no microphone). An answer that is the same as the answer key marks itself correct; you mark the rest right or wrong, or give points. The quiz cannot be sent to Nigri until every typed answer is marked.' }));
  body.appendChild(h('div', { class: 'ed-field' }, fieldLabel('Model answer (answer key)', '(optional) the same answer marks itself correct; capitals, extra spaces and a final period do not matter'),
    h('textarea', { dir: 'auto', rows: 2, placeholder: 'What a good answer says…', value: r.modelAnswer || '', oninput: e => { r.modelAnswer = e.target.value; } })));
}
// ----- sorter
function editSorter(r, body) {
  body.appendChild(questionField(r, 'Instruction — for example “Put these in the order they happened.”', 'Instruction'));
  body.appendChild(h('div', { class: 'ed-hint', text: 'Write the items in the CORRECT order, top to bottom. Students see them mixed up and drag them into order.' }));
  const list = h('div', { class: 'item-list' });
  r.items.forEach((it, k) => list.appendChild(h('div', { class: 'item-edit' },
    h('span', { class: 'item-num', text: k + 1 }), textInput(it, 'Item ' + (k + 1), v => { r.items[k] = v; }),
    k > 0 ? smallBtn('↑', () => { [r.items[k - 1], r.items[k]] = [r.items[k], r.items[k - 1]]; renderEditorRows(); }, 'secondary small-btn') : h('span', { class: 'small-btn-gap' }),
    k < r.items.length - 1 ? smallBtn('↓', () => { [r.items[k + 1], r.items[k]] = [r.items[k], r.items[k + 1]]; renderEditorRows(); }, 'secondary small-btn') : h('span', { class: 'small-btn-gap' }),
    r.items.length > 2 ? smallBtn('×', () => { r.items.splice(k, 1); renderEditorRows(); }, 'danger small-btn') : null)));
  body.appendChild(list);
  if (r.items.length < WQT.LIMITS.sorterMax) body.appendChild(h('div', { class: 'controls', style: 'margin-top:7px' }, smallBtn('+ Add an item', () => { r.items.push(''); renderEditorRows(); })));
}
// ----- categorizer
function editCategorizer(r, body) {
  body.appendChild(questionField(r, 'Instruction — for example “Sort each item into the right group.”', 'Instruction'));
  body.appendChild(fieldLabel('Groups (2 to 4)'));
  const cats = h('div', { class: 'cat-names' });
  r.categories.forEach((c, k) => cats.appendChild(h('div', { class: 'item-edit' }, textInput(c, 'Group ' + (k + 1), v => { r.categories[k] = v; }, { oninput: e => { r.categories[k] = e.target.value; refreshSelects(); } }),
    r.categories.length > 2 ? smallBtn('×', () => { r.categories.splice(k, 1); r.items.forEach(it => { if (it.c === k) it.c = 0; else if (it.c > k) it.c--; }); renderEditorRows(); }, 'danger small-btn') : null)));
  body.appendChild(cats);
  if (r.categories.length < WQT.LIMITS.categoriesMax) body.appendChild(h('div', { class: 'controls', style: 'margin:6px 0' }, smallBtn('+ Add a group', () => { r.categories.push(''); renderEditorRows(); })));
  body.appendChild(fieldLabel('Items — pick the group each one belongs in'));
  const list = h('div', { class: 'item-list' }), selects = [];
  function opts(sel) { sel.innerHTML = r.categories.map((c, k) => '<option value="' + k + '">' + esc(c.trim() || 'Group ' + (k + 1)) + '</option>').join(''); }
  function refreshSelects() { selects.forEach(([sel, it]) => { opts(sel); sel.value = Math.min(it.c, r.categories.length - 1); }); }
  r.items.forEach((it, k) => {
    const sel = h('select', { 'aria-label': 'Group for item ' + (k + 1), onchange: e => { it.c = Number(e.target.value); } }); opts(sel); sel.value = Math.min(it.c, r.categories.length - 1); selects.push([sel, it]);
    list.appendChild(h('div', { class: 'item-edit' }, h('span', { class: 'item-num', text: k + 1 }), textInput(it.t, 'Item ' + (k + 1), v => { it.t = v; }), sel,
      r.items.length > 2 ? smallBtn('×', () => { r.items.splice(k, 1); renderEditorRows(); }, 'danger small-btn') : null));
  });
  body.appendChild(list);
  if (r.items.length < WQT.LIMITS.categorizerItemsMax) body.appendChild(h('div', { class: 'controls', style: 'margin-top:7px' }, smallBtn('+ Add an item', () => { r.items.push({ t: '', c: 0 }); renderEditorRows(); })));
}

// Rows -> questions to save. Blank rows are ignored; anything half-written is reported, not dropped.
function collectEditorQuestions() {
  const quizSkill = byId('editorSkillType').value, good = [], bad = [];
  editorQuestions.forEach((r, i) => {
    r._problems = [];
    if (rowIsBlank(r)) return;
    const res = WQT.cleanQuestion(r, isMultiSkill(quizSkill) ? (r.skillType || 'comprehension') : quizSkill);
    if (res.question) good.push(res.question); else { r._problems = res.problems; bad.push({ n: i + 1, problems: res.problems }); }
  });
  return { questions: good, problems: bad };
}
function cleanedEditorQuestions() { return collectEditorQuestions().questions; }
function reportEditorProblems(bad) {
  renderEditorRows();
  const first = byId('editorRows').querySelector('.ed-problems'); if (first) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const msg = 'Fix these before saving: ' + bad.slice(0, 3).map(b => 'Question ' + b.n + ' — ' + b.problems[0]).join(' · ') + (bad.length > 3 ? ' (and ' + (bad.length - 3) + ' more)' : '');
  setupMsg(msg); const el = byId('setupMsg'); if (el) { el.style.color = 'var(--bad)'; setTimeout(() => { el.style.color = ''; }, 6000); }
}
// Pronunciation for Hebrew typed without nekudos: stored on each question as `speech` (read-aloud only).
const nekudosCache = {};
async function askNekudos(texts) {
  const resp = await B3PaidApi.fetch(GENERATE_WEEKLY_QUIZ_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task: 'nekudos', texts }) });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.error || 'pronunciation helper error');
  return Array.isArray(data.items) ? data.items : [];
}
// Never blocks or fails a save: after 25 seconds, or on any problem, the quiz just saves without the extra pronunciation.
async function addPronunciation(questions) {
  if (!window.WQPointer || !questions.some(q => WQPointer.neededRuns(q).length)) return null;
  setupMsg('Saving… adding pronunciation for Hebrew');
  try {
    const rep = await Promise.race([
      WQPointer.addSpeech(questions, { ask: askNekudos, cache: nekudosCache, onStatus: setupMsg, torahUrl: 'torah-pointed.json?v=1' }),
      new Promise(r => setTimeout(() => r(null), 25000))
    ]);
    if (rep && window.WQHeb) WQHeb.addPairs(rep.pairs);
    return rep;
  } catch (e) { console.warn('Pronunciation helper skipped:', e); return null; }
}
async function saveQuiz() {
  const typedTitle = byId('editorTitle').value.trim(), skillType = byId('editorSkillType').value, sourceLabel = byId('editorSourceLabel').value.trim();
  const { questions, problems } = collectEditorQuestions();
  if (problems.length) { reportEditorProblems(problems); return null; }
  if (!questions.length) { pageNote('Add at least one complete question.', 'error'); return null; }
  let title = typedTitle, autoTitled = false;
  if (!title) { title = suggestQuizTitle(sourceLabel, skillType); byId('editorTitle').value = title; autoTitled = true; if (typeof updateCurrentQuizBar === 'function') updateCurrentQuizBar(); }
  const pronunciation = await addPronunciation(questions);
  let id = currentQuizId; if (!id) id = Date.now() + '_' + slugTitle(title);
  const existing = quizzes[id] || {};
  try {
    await db.ref(QROOT + '/quizzes/' + id).set({ title, skillType, subject: existing.subject || null, sourceLabel, questions, archived: existing.archived === true, createdAt: existing.createdAt || firebase.database.ServerValue.TIMESTAMP, updatedAt: firebase.database.ServerValue.TIMESTAMP });
  } catch (e) { console.error(e); pageNote('Could not save the quiz. Check your connection and try again.', 'error'); return null; }
  currentQuizId = id; byId('deleteQuizBtn').disabled = false; await finishDraftAfterSave();
  renderQuizList();
  setupMsg((autoTitled ? 'Saved ✓ — we named it “' + title + '”. You can change the title any time.' : 'Saved ✓') + (pronunciation && pronunciation.pairs.length ? ' · pronunciation added for ' + pronunciation.pairs.length + ' Hebrew word' + (pronunciation.pairs.length === 1 ? '' : 's') : '') + (pronunciation && pronunciation.unresolved ? ' · ' + pronunciation.unresolved + ' Hebrew word' + (pronunciation.unresolved === 1 ? '' : 's') + ' will be read from their letters' : ''));
  return id;
}
async function deleteCurrentQuiz() {
  if (!currentQuizId) return; const title = (quizzes[currentQuizId] && quizzes[currentQuizId].title) || 'this quiz';
  if (!confirm('Delete "' + title + '" from your quizzes? Quizzes already given to students, and their results, will NOT be deleted.')) return;
  await db.ref(QROOT + '/quizzes/' + currentQuizId).remove(); newQuizDraft(); showSetupStep('library');
}

/* =====================  IMPORT  ===================== */
let importPending = null;
function downloadSampleCSV() {
  const blob = new Blob(['﻿' + WQT.sampleCSV()], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'weekly-quiz-sample.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// The Excel sample has a second sheet, "How to fill this in" (built in the browser, no library needed).
function downloadSampleXLSX() {
  try {
    const help = WQT.helpRows(), titles = help.map((r, i) => (r[0] && !r[1] ? i : -1)).filter(i => i >= 0);
    const bytes = WQXlsx.build([
      { name: 'Questions', rows: WQT.sampleRows(), header: true, widths: [16, 44, 22, 22, 22, 22, 14, 14, 18, 46, 24, 34, 44, 8] },
      { name: 'How to fill this in', rows: help, widths: [26, 110], wrap: [1], titles }
    ]);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'weekly-quiz-sample.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { console.error(e); pageNote('Could not make the Excel sample. Use the CSV sample instead.', 'error'); }
}
function buildImportHelp() {
  const panel = byId('importHelpPanel');
  if (panel && !panel.dataset.built) {
    panel.dataset.built = '1';
    panel.innerHTML = '<h4>How to fill in the file — one line per question type</h4><ul>'
      + WQT.TYPE_HELP.map(r => '<li><b>' + esc(r[0]) + ':</b> ' + esc(r[1]) + '</li>').join('')
      + '</ul><div class="small" style="margin-top:8px">Optional columns: <b>Hint</b> (students can open it), <b>Explanation</b> (shown with the answer) and <b>Points</b>. The Excel sample has a second sheet that explains every column.</div>';
  }
  const el = byId('importHelp'); if (!el || el.dataset.built) return; el.dataset.built = '1';
  el.innerHTML = '<table class="import-help-table"><thead><tr><th>Type</th><th>Fill in</th></tr></thead><tbody>'
    + '<tr><td>Multiple choice</td><td><b>Question</b>, <b>Choice A–D</b>, <b>Correct answer</b> = A, B, C or D.</td></tr>'
    + '<tr><td>Checkboxes</td><td><b>Question</b>, <b>Choice A–F</b>, <b>Correct answer</b> = every right letter, like <code>A; C; D</code>.</td></tr>'
    + '<tr><td>True/False</td><td><b>Question</b> = the statement, <b>Correct answer</b> = True or False.</td></tr>'
    + '<tr><td>Highlight</td><td><b>Text</b> = the pasuk, <b>Correct answer</b> = the word(s) to tap, like <code>האהל</code>.</td></tr>'
    + '<tr><td>Fill in the gap</td><td><b>Text</b> = sentence with <code>___</code> for each blank, <b>Correct answer</b> = the word (use <code>;</code> between blanks, <code>|</code> for another accepted answer). Fill <b>Choice A–F</b> to make it a drop-down.</td></tr>'
    + '<tr><td>Sorter</td><td><b>Choice A–F</b> = the items in the CORRECT order. Students see them mixed up.</td></tr>'
    + '<tr><td>Categorizer</td><td><b>Extra</b> = the group names (<code>Food; Animals</code>), <b>Choice A–F</b> = the items, <b>Correct answer</b> = each item’s group number (<code>1; 1; 2</code>).</td></tr>'
    + '</tbody></table><div style="margin-top:8px">No heading row? Rows like <code>Question, A, B, C, D, Correct</code> still work as multiple choice.</div>';
}
function showImportStep(addToCurrent) {
  buildImportHelp(); importPending = null; importAddToCurrent = !!addToCurrent;
  byId('importPaste').value = ''; byId('importFile').value = ''; byId('importFileName').textContent = '';
  byId('importPreview').classList.add('hidden');
  const sel = byId('importSkillType'); if (!sel.options.length) sel.innerHTML = byId('editorSkillType').innerHTML;
  showSetupStep('import');
}
let importAddToCurrent = false;
function uiImportQuiz(addToCurrent) { if (!addToCurrent) newQuizDraft(); showImportStep(addToCurrent); }
function importPasteChanged() {
  const text = byId('importPaste').value; byId('importFileName').textContent = '';
  if (!text.trim()) { byId('importPreview').classList.add('hidden'); importPending = null; return; }
  runImport(WQT.parseCSV(text), 'pasted rows');
}
async function readTextFile(file) {
  const buf = await file.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('�')) { try { text = new TextDecoder('windows-1255').decode(buf); } catch (e) { /* keep utf-8 */ } }
  return text;
}
function loadSheetJs() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    s.onload = () => window.XLSX ? resolve(window.XLSX) : reject(new Error('Excel reader did not load.')); s.onerror = () => reject(new Error('Could not load the Excel reader. Save the sheet as CSV and try again.'));
    document.head.appendChild(s);
  });
}
async function importFileChosen(input) {
  const file = input.files && input.files[0]; if (!file) return;
  byId('importPaste').value = ''; byId('importFileName').textContent = 'Reading ' + file.name + '…';
  try {
    let rows;
    if (/\.(xlsx|xls)$/i.test(file.name)) {
      const X = await loadSheetJs(); const wb = X.read(await file.arrayBuffer(), { type: 'array' });
      rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    } else rows = WQT.parseCSV(await readTextFile(file));
    byId('importFileName').textContent = file.name;
    if (!byId('importTitle').value) byId('importTitle').value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    runImport(rows, file.name);
  } catch (e) { console.error(e); byId('importFileName').textContent = ''; pageNote(e.message || 'Could not read that file.', 'error'); }
}
function importRowSummary(q) {
  const v = WQT.publicQuestion(q, { reveal: true, seed: 'import' });
  return { question: WQT.questionLine(v), answer: WQT.keyText(v) };
}
// Small notes under a previewed question: its hint, explanation and points.
function importExtras(q) {
  const bits = [];
  if (q.hint) bits.push('💡 Hint: ' + esc(q.hint));
  if (q.explanation) bits.push('ℹ Explanation: ' + esc(q.explanation));
  if (q.points) bits.push(esc(q.points) + ' point' + (Number(q.points) === 1 ? '' : 's'));
  return bits.length ? '<div class="small" style="margin-top:3px">' + bits.join(' · ') + '</div>' : '';
}
function runImport(rows, label) {
  const skill = byId('editorSkillType').value;
  const res = WQT.importRows(rows, { skillType: skill === 'mixed' ? 'comprehension' : skill });
  importPending = res; byId('importPreview').classList.remove('hidden');
  const n = res.questions.length, bad = res.problems.length;
  byId('importSummary').innerHTML = '<b>' + n + ' question' + (n === 1 ? '' : 's') + ' ready</b>' + (bad ? ' · <span style="color:var(--bad)">' + bad + ' row' + (bad === 1 ? '' : 's') + ' need a fix</span>' : '') + ' <span class="muted">(from ' + esc(label) + ')</span>';
  const pb = byId('importProblems'); pb.classList.toggle('hidden', !bad);
  pb.innerHTML = bad ? '<b>These rows were skipped — fix them in your file and choose it again:</b><ul>' + res.problems.map(p => '<li>Row ' + p.row + ': ' + esc(p.message) + '</li>').join('') + '</ul>' : '';
  const table = byId('importTable');
  table.innerHTML = '<thead><tr><th>#</th><th>Type</th><th style="text-align:left">Question</th><th style="text-align:left">Correct answer</th></tr></thead><tbody>'
    + res.questions.map((x, i) => { const s = importRowSummary(x.question); return '<tr><td>' + (i + 1) + '</td><td><span class="chip blue">' + esc(typeLabel(WQT.typeOf(x.question))) + '</span></td><td style="text-align:left;white-space:normal" dir="auto">' + esc(s.question) + importExtras(x.question) + '</td><td style="text-align:left;white-space:normal" dir="auto">' + esc(s.answer) + '</td></tr>'; }).join('') + '</tbody>';
  { let w = byId('importWarnings'); if (!w) { w = document.createElement('div'); w.id = 'importWarnings'; w.className = 'import-warnings'; byId('importProblems').insertAdjacentElement('afterend', w); }
    const warns = res.warnings || []; w.classList.toggle('hidden', !warns.length);
    w.innerHTML = warns.length ? '<b>Heads up:</b><ul style="margin:4px 0 0;padding-left:18px">' + warns.map(p => '<li>Row ' + p.row + ': ' + esc(p.message) + '</li>').join('') + '</ul>' : ''; }
  byId('importSaveBtn').disabled = !n; byId('importMsg').textContent = n ? '' : 'No usable questions were found. Check the sample file for the layout.';
  byId('importSkillType').value = skill;
}
async function applyImport(saveNow) {
  if (!importPending || !importPending.questions.length) { pageNote('Nothing to import yet.', 'error'); return; }
  const title = byId('importTitle').value.trim(), skill = byId('importSkillType').value;
  const rows = importPending.questions.map(x => WQT.toEditor(x.question, skill));
  if (!importAddToCurrent) currentDraftOrigin = 'import';
  if (!importAddToCurrent) { byId('editorTitle').value = title; byId('editorSkillType').value = skill; editorQuestions = rows; }
  else { editorQuestions.push(...rows); if (!byId('editorTitle').value.trim() && title) byId('editorTitle').value = title; }
  renderEditorRows();
  if (saveNow) { const id = await saveQuiz(); if (!id) { showSetupStep('edit'); return; } showSetupStep('library'); setQuizTab('current'); return; }
  showSetupStep('edit'); setupMsg('Imported ' + rows.length + ' question' + (rows.length === 1 ? '' : 's') + '. Check them, then save.');
}

/* =====================  GENERATOR  ===================== */
function buildGeneratorTypePicker() {
  const box = byId('generatorTypePicker'); if (!box || box.dataset.built) return; box.dataset.built = '1';
  TYPE_ORDER.forEach(t => box.appendChild(h('label', { class: 'type-chip' + (t === 'mc' ? ' on' : ''), title: WQT.HINTS[t] },
    h('input', { type: 'checkbox', value: t, checked: t === 'mc', onchange: e => { e.target.parentNode.classList.toggle('on', e.target.checked); generatorTypesChanged(); } }),
    h('span', { class: 'type-chip-ico', text: WQT.ICONS[t] }), h('span', { text: typeLabel(t) }))));
}
function selectedGeneratorTypes() { return [...document.querySelectorAll('#generatorTypePicker input:checked')].map(x => x.value); }
function generatorTypesChanged() {
  const wrap = byId('generatorChoicesWrap'); if (wrap) wrap.classList.toggle('hidden', !selectedGeneratorTypes().includes('mc'));
}
function generatorTypeChanged() {
  buildGeneratorTypePicker();
  const t = byId('generatorType').value;
  byId('mixedCounts').classList.toggle('hidden', t !== 'mixed');
  if (t !== 'mixed') byId('editorSkillType').value = t; generatorTypesChanged();
}
function uiGenerateQuiz() { newQuizDraft(); generatorTypeChanged(); byId('generatorReview').classList.add('hidden'); byId('generatorStatus').textContent = ''; showSetupStep('generate'); }

// Pesukim from Sefaria when the text box is empty. Returns {text, ref}.
function sefariaRefFromLabel(label) {
  const refs = generatorReferences(label, ''); if (!refs.length) return '';
  const byChapter = {};
  refs.forEach(r => { const m = r.match(/^(\w+) (\d+):(\d+)$/); if (m) { const k = m[1] + '.' + m[2]; (byChapter[k] = byChapter[k] || []).push(Number(m[3])); } });
  return Object.entries(byChapter).map(([k, v]) => k + '.' + Math.min(...v) + (Math.max(...v) > Math.min(...v) ? '-' + Math.max(...v) : ''));
}
async function fetchSefariaText(label) {
  const refs = sefariaRefFromLabel(label);
  if (!refs || !refs.length) throw new Error('I could not tell which pesukim “' + label + '” means. Try a form like “Vayeira 18:1-5” or “Genesis 18:1-5”, or paste the text.');
  const lines = [];
  for (const ref of refs) {
    const resp = await fetch('https://www.sefaria.org/api/texts/' + encodeURIComponent(ref).replace(/%2E/g, '.') + '?context=0&commentary=0&pad=0&wrapLinks=0&stripItags=1');
    if (!resp.ok) throw new Error('Sefaria could not find ' + ref + '.');
    const data = await resp.json(); if (data.error) throw new Error('Sefaria: ' + data.error);
    const he = asArray(data.he).flat(), en = asArray(data.text).flat(), start = Number(String(ref).split('.').pop().split('-')[0]) || 1;
    he.forEach((v, k) => {
      const clean = String(v || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/[֑-֯]/g, '').replace(/\s+/g, ' ').trim();
      if (clean) lines.push((start + k) + '. ' + clean);
    });
  }
  if (!lines.length) throw new Error('Sefaria returned no text for “' + label + '”.');
  return lines.join('\n');
}

// How many of each type to ask for.
function allocateTypes(types, total) {
  const out = {}; types.forEach(t => out[t] = 0);
  for (let i = 0; i < total; i++) out[types[i % types.length]]++;
  return out;
}
async function generateQuizDraft() {
  buildGeneratorTypePicker();
  const status = byId('generatorStatus'), btn = byId('generateBtn');
  let rawSource = byId('generatorSource').value.trim();
  const sourceLabel = byId('generatorSourceLabel').value.trim(), quizType = byId('generatorType').value;
  const types = selectedGeneratorTypes();
  if (!types.length) { pageNote('Pick at least one question type.', 'error'); return; }
  const choiceCount = Number(byId('generatorChoices').value) || 3;
  const mixedCounts = { shorashim: Number(byId('mixedShoreshim').value) || 0, translation: Number(byId('mixedTranslation').value) || 0, comprehension: Number(byId('mixedComprehension').value) || 0 };
  const count = quizType === 'mixed' ? (mixedCounts.shorashim + mixedCounts.translation + mixedCounts.comprehension) : Math.max(1, Math.min(40, Number(byId('generatorCount').value) || 10));
  btn.disabled = true; byId('generatorReview').classList.add('hidden');
  const notes = []; byId('generatorStatus').style.color = '';
  try {
    if (!rawSource) {
      if (!sourceLabel) { pageNote('Paste some text, or type a source like “Vayeira 18:1-5”.', 'error'); return; }
      status.textContent = 'Fetching ' + sourceLabel + ' from Sefaria…';
      rawSource = await fetchSefariaText(sourceLabel);
      byId('generatorSource').value = rawSource; notes.push('Fetched the pesukim from Sefaria (shown above).');
    }
    status.textContent = 'Making your draft…';
    const alloc = allocateTypes(types, count);
    const references = quizType === 'general' ? [] : generatorReferences(sourceLabel, rawSource);
    const items = await requestDraftFromServer({ rawSource, quizType, types, alloc, count, choiceCount, mixedCounts, references }).catch(err => { notes.push('The question writer could not be reached (' + err.message + '), so these were built from your text.'); return []; });
    const result = assembleCandidates(items, types, alloc, rawSource, quizType, notes);
    if (!result.length) throw new Error('No usable questions came back. Try different question types or more text.');
    generatorCandidates = result; resetDraftState(); currentDraftOrigin = 'computer';
    byId('generatorReview').classList.remove('hidden'); renderCandidates();
    if (sourceLabel) byId('editorSourceLabel').value = sourceLabel;
    byId('editorSkillType').value = quizType === 'mixed' ? 'mixed' : quizType;
    status.textContent = 'Made ' + result.length + ' draft question' + (result.length === 1 ? '' : 's') + '. ' + notes.join(' ');
    byId('generatorReview').scrollIntoView({ behavior: 'smooth', block: 'start' });
    saveDraftNow(); // every generated draft is kept in Drafts right away
  } catch (e) {
    console.error(e); status.textContent = e.message || 'Something went wrong. Please try again.';
  } finally { btn.disabled = false; }
}
async function requestDraftFromServer({ rawSource, quizType, types, alloc, count, choiceCount, mixedCounts, references }) {
  const sourceText = skillsSource(rawSource, quizType, count);
  const payload = { sourceText, quizType, choiceCount, count, mixedCounts, questionTypes: types };
  if (references && references.length) payload.references = references;
  const resp = await B3PaidApi.fetch(GENERATE_WEEKLY_QUIZ_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.error || 'generator service error');
  return asArray(data.items);
}
// Server items -> candidate rows (editor rows plus review fields).
function candidateFromItem(x, quizType) {
  const stored = Object.assign({}, x, { q: x.q || x.question || '' });
  stored.skillType = x.skillType || (quizType === 'mixed' ? 'comprehension' : quizType);
  if (stored.type && !WQT.TYPE_IDS.includes(stored.type)) delete stored.type;
  if (!stored.type || stored.type === 'mc') {
    stored.choices = asArray(x.choices); stored.correctIndex = Number(x.correctIndex) || 0; delete stored.type;
  }
  const row = WQT.toEditor(stored, stored.skillType);
  const c = WQT.cleanQuestion(row, stored.skillType);
  if (!c.question) return null;
  return { selected: true, row, question: c.question, focus: x.focus || '', whySelected: x.whySelected || '' };
}
function assembleCandidates(items, types, alloc, rawSource, quizType, notes) {
  const out = [], words = t => String(t || '').trim().split(/\s+/).filter(Boolean).length;
  const got = {}; types.forEach(t => got[t] = 0);
  items.map(x => candidateFromItem(x, quizType)).filter(Boolean).forEach(c => {
    const t = WQT.typeOf(c.question);
    if (!types.includes(t) || got[t] >= alloc[t]) return;
    got[t]++;
    if (t === 'mc' && (words(c.question.q) > 12 || c.question.choices.some(ch => words(ch) > 6))) { c.selected = false; c.tooLong = true; }
    out.push(c);
  });
  const mcDraftsForTf = out.filter(c => WQT.typeOf(c.question) === 'mc').map(c => c.question);
  const missing = [];
  types.forEach(t => {
    const need = alloc[t] - got[t]; if (need <= 0) return;
    const made = (window.WQDraft ? window.WQDraft.build(t, need, rawSource, { mcQuestions: mcDraftsForTf, skillType: quizType === 'mixed' ? 'comprehension' : quizType }) : []);
    made.forEach(question => out.push({ selected: true, row: WQT.toEditor(question, question.skillType), question, focus: '', whySelected: 'Built from your text — please check it.' }));
    if (made.length < need) missing.push(typeLabel(t));
  });
  if (missing.length) notes.push(missing.join(' and ') + ' could not be made from this text' + (missing.some(m => m === 'Checkboxes' || m === 'Categorizer') ? ' (those two need the updated question writer — add them by hand for now)' : '') + '.');
  return out.sort((a, b) => TYPE_ORDER.indexOf(WQT.typeOf(a.question)) - TYPE_ORDER.indexOf(WQT.typeOf(b.question)));
}
function renderCandidates() {
  const box = byId('candidateList'); box.innerHTML = '';
  generatorCandidates.forEach((c, i) => {
    const t = WQT.typeOf(c.question), v = WQT.publicQuestion(c.question, { reveal: true, seed: 'draft' });
    box.appendChild(h('div', { class: 'candidate' },
      h('input', { type: 'checkbox', checked: c.selected, 'aria-label': 'Include question ' + (i + 1), onchange: e => { c.selected = e.target.checked; scheduleDraftSave(); } }),
      h('div', null,
        h('div', { class: 'focus' }, c.focus || '', h('span', { class: 'skill-tag', text: typeLabel(t) }), h('span', { class: 'skill-tag', style: 'background:var(--gray);color:#4b5d70', text: skillLabel(c.question.skillType) }), c.tooLong ? h('span', { class: 'skill-tag', style: 'background:#fff6e0;color:#7a5200', text: 'Too long' }) : null),
        h('div', { dir: 'auto', text: WQT.questionLine(v) }),
        t === 'mc' || t === 'truefalse' || t === 'checkbox' ? h('div', { class: 'ed-hint', dir: 'auto', text: 'Choices: ' + v.choices.join('  ·  ') }) : null,
        t === 'sorter' || t === 'categorizer' ? h('div', { class: 'ed-hint', dir: 'auto', text: 'Items: ' + (t === 'sorter' ? v.items.join('  ·  ') : v.items.map(x => x.t).join('  ·  ')) }) : null,
        h('div', { class: 'answer', dir: 'auto', text: 'Correct: ' + WQT.keyText(v) }),
        c.whySelected ? h('div', { class: 'reason', text: c.whySelected }) : null)));
  });
}
function setAllCandidates(v) { generatorCandidates.forEach(x => x.selected = !!v); renderCandidates(); scheduleDraftSave(); }
function addSelectedCandidates(replace) {
  const chosen = generatorCandidates.filter(x => x.selected).map(x => WQT.toEditor(x.question, x.question.skillType));
  if (!chosen.length) { pageNote('Nothing is selected. Tick at least one question.', 'error'); return; }
  if (replace) editorQuestions = [];
  editorQuestions.push(...chosen); renderEditorRows();
  showSetupStep('edit'); setupMsg((replace ? 'Started the quiz with ' : 'Added ') + chosen.length + ' draft question' + (chosen.length === 1 ? '' : 's') + '. Review them, give the quiz a title, then save.');
  if (!byId('editorTitle').value.trim()) { const l = byId('generatorSourceLabel').value.trim(); if (l) byId('editorTitle').value = l + ' quiz'; }
}

/* =====================  TRY IT OUT (teacher preview)  ===================== */
let previewAnswer = null, previewMount = null;
function openQuizPreview() {
  const { questions, problems } = collectEditorQuestions();
  if (problems.length) { reportEditorProblems(problems); return; }
  if (!questions.length) { pageNote('Add at least one complete question before previewing.', 'error'); return; }
  previewQuestions = questions; previewIndex = 0; previewAnswer = null; previewChecked = false;
  byId('previewTitle').textContent = byId('editorTitle').value.trim() || 'Quiz Preview';
  byId('previewMeta').textContent = skillLabel(byId('editorSkillType').value) + ' • ' + questions.length + ' question' + (questions.length === 1 ? '' : 's');
  byId('quizPreviewOverlay').classList.remove('hidden'); renderQuizPreview();
}
function closeQuizPreview() { stopPreviewReading(); byId('quizPreviewOverlay').classList.add('hidden'); if (previewMount) { previewMount.destroy(); previewMount = null; } }
function previewSeed(i) { return 'preview' + i; }
function renderQuizPreview() {
  if (!previewQuestions.length) return;
  previewIndex = Math.max(0, Math.min(previewQuestions.length - 1, previewIndex));
  const q = previewQuestions[previewIndex], t = WQT.typeOf(q);
  byId('previewQMeta').textContent = 'Question ' + (previewIndex + 1) + ' of ' + previewQuestions.length + ' • ' + typeLabel(t) + (q.skillType ? ' • ' + skillLabel(q.skillType) : '');
  const qEl = byId('previewQuestion'); renderPreviewQuestion(qEl, q.q || '');
  stopPreviewReading();
  const oldAudio = byId('previewQuestionAudio'); if (oldAudio) oldAudio.remove();
  const qAudio = h('div', { id: 'previewQuestionAudio', class: 'question-audio', style: 'text-align:center;margin:-6px 0 12px' });
  const qReadAll = h('button', { type: 'button', class: 'secondary', id: 'previewReadAllBtn', text: '🔊', title: 'Hear the question and the choices', 'aria-label': 'Hear the question and the choices', style: 'margin:4px;padding:7px 11px' });
  qReadAll.onclick = e => { e.stopPropagation(); readPreviewQuestionAloud(q, qEl); };
  qAudio.appendChild(qReadAll); qEl.insertAdjacentElement('afterend', qAudio);
  const box = byId('previewChoices'); box.innerHTML = '';
  if (previewMount) { previewMount.destroy(); previewMount = null; }
  const view = WQT.publicQuestion(q, { reveal: previewChecked, seed: previewSeed(previewIndex) });
  if (window.WQUI) {
    previewMount = window.WQUI.mount(box, view, {
      locked: previewChecked, reveal: previewChecked, response: previewChecked ? { answer: previewAnswer, points: previewGrade.points, correct: previewGrade.correct } : null,
      onChange: a => { previewAnswer = a; byId('previewCheckBtn').disabled = previewChecked || !a; },
      speak: (text, el) => playPreviewAudio(text, null, el),
      renderText: (el, text, prefix) => renderPreviewAudioAwareText(el, text, prefix)
    });
  } else box.textContent = 'Preview is not available.';
  previewReadList = () => (previewMount && previewMount.getReadList ? previewMount.getReadList() : []);
  const status = byId('previewStatus'); status.className = 'preview-status';
  if (!previewChecked) status.textContent = 'Answer it like a student, then click Check Answer.';
  else {
    const p = previewGrade.points;
    if (previewGrade.pending) { status.classList.add('good'); status.textContent = 'Sent. In a real quiz this answer waits for you to mark it.' + (WQT.keyText(view) ? ' Model answer: ' + WQT.keyText(view) : ''); }
    else if (p >= 1) status.classList.add('good'); else if (p <= 0) status.classList.add('bad');
    if (!previewGrade.pending) status.textContent = p >= 1 ? 'Correct!' : (p > 0 ? 'Partly correct — ' + WQT.fmtPoints(p) + ' of 1 point.' : 'Not correct.') + (p >= 1 ? '' : ' Correct answer: ' + WQT.keyText(view));
  }
  byId('previewCheckBtn').disabled = previewChecked || !previewAnswer;
  const nav = byId('previewNav'); nav.innerHTML = '';
  previewQuestions.forEach((_, i) => { const b = h('button', { text: i + 1, onclick: () => { previewIndex = i; previewAnswer = null; previewChecked = false; renderQuizPreview(); } }); if (i === previewIndex) b.classList.add('active'); nav.appendChild(b); });
}
let previewGrade = { points: 0, correct: false };
// "Read question aloud" in the preview: the question first, then every choice / item, same as the student page.
let previewReadList = () => [], previewReadToken = 0, previewReadingNow = false;
function setPreviewReading(on) { previewReadingNow = on; const b = byId('previewReadAllBtn'); if (!b) return; b.textContent = on ? '■' : '🔊'; b.title = on ? 'Stop reading' : 'Hear the question and the choices'; }
function stopPreviewReading() {
  previewReadToken++;
  try { if (typeof previewAudio !== 'undefined' && previewAudio) { previewAudio.pause(); if (typeof previewAudio.onended === 'function') previewAudio.onended(); } } catch (e) { /* ignore */ }
  setPreviewReading(false);
}
async function readPreviewQuestionAloud(q, qEl) {
  if (previewReadingNow) { stopPreviewReading(); return; }
  const token = ++previewReadToken; setPreviewReading(true);
  const qText = previewExtractQuestionType(q.q || '').text, items = [qText].concat(previewReadList());
  try {
    for (const it of items) { if (token !== previewReadToken) return; await playPreviewAudio(it, null, it === qText ? qEl : null); }
  } finally { if (token === previewReadToken) setPreviewReading(false); }
}
function checkPreviewAnswer() {
  if (!previewAnswer) return;
  const q = previewQuestions[previewIndex], t = WQT.typeOf(q);
  const answer = t === 'mc' || t === 'truefalse' ? { choiceIndex: previewAnswer.choiceIndex } : previewAnswer;
  previewGrade = WQT.grade(q, answer, { seed: previewSeed(previewIndex) }); previewChecked = true; renderQuizPreview();
}
function previewNext() { if (previewIndex < previewQuestions.length - 1) previewIndex++; previewAnswer = null; previewChecked = false; renderQuizPreview(); }
function previewPrevious() { if (previewIndex > 0) previewIndex--; previewAnswer = null; previewChecked = false; renderQuizPreview(); }

/* =====================  Showing any question to the teacher (live view, answer review)  ===================== */
function launchSeedFor(launchId) { return String(launchId || ''); }
function viewOf(q, launchId, reveal) { return WQT.publicQuestion(q, { reveal: reveal !== false, seed: launchSeedFor(launchId) }); }
// The details of a question laid out for the teacher (what students are shown + the key).
function questionDetailHtml(q, launchId) {
  const v = viewOf(q, launchId, true), t = v.type, ok = x => '<span class="qd-ok">' + x + '</span>';
  if (t === 'mc' || t === 'truefalse' || t === 'checkbox') {
    const keys = t === 'checkbox' ? v.correctIndexes : [v.correctIndex];
    return '<ul class="qd-list">' + v.choices.map((c, i) => '<li class="' + (keys.includes(i) ? 'qd-key' : '') + '"><b>' + (t === 'truefalse' ? '' : (t === 'checkbox' ? '☐ ' : String.fromCharCode(65 + i) + '. ')) + '</b>' + esc(c) + (keys.includes(i) ? ' ' + ok('✓') : '') + '</li>').join('') + '</ul>';
  }
  if (t === 'highlight') return '<div class="qd-text" dir="rtl">' + v.words.map((w, i) => '<span class="qd-word' + (v.correctWords.includes(i) ? ' qd-key' : '') + '">' + esc(w) + '</span>').join(' ') + '</div>';
  if (t === 'gap') { const parts = WQT.gapParts(v.text); return '<div class="qd-text" dir="auto">' + parts.map((p, k) => esc(p) + (k < v.answers.length ? '<span class="qd-gap">' + esc(v.answers[k].join(' / ')) + '</span>' : '')).join('') + '</div>' + (v.gapMode === 'dropdown' ? '<div class="small">Drop-down: ' + esc(v.options.join(' · ')) + '</div>' : '<div class="small">Students type the word.</div>'); }
  if (t === 'freetext') return '<div class="small">Students type their own answer. The same as the model answer marks itself correct; you mark the rest.</div>' + (v.modelAnswer ? '<div class="qd-text" dir="auto"><b>Model answer:</b> ' + esc(v.modelAnswer) + '</div>' : '');
  if (t === 'sorter') return '<ol class="qd-list">' + v.solution.map(k => '<li class="qd-key">' + esc(v.items[k]) + '</li>').join('') + '</ol><div class="small">Students see these mixed up and drag them into order.</div>';
  if (t === 'categorizer') return '<div class="qd-cats">' + v.categories.map((c, ci) => '<div class="qd-cat"><b>' + esc(c) + '</b><ul>' + v.items.map((it, k) => v.solution[k] === ci ? '<li>' + esc(it.t) + '</li>' : '').join('') + '</ul></div>').join('') + '</div>';
  return '';
}
function questionKeyText(q, launchId) { return WQT.keyText(viewOf(q, launchId, true)); }
function responseText(q, r, launchId) {
  if (!r) return '(no answer submitted)'; if (r.noAnswer) return '(no answer — teacher graded)';
  const a = WQT.answerOf(r); if (!a) return '(unknown)';
  return WQT.answerText(viewOf(q, launchId, true), a) || '(unknown)';
}

/* =====================  Navigation between the steps  ===================== */
(function () {
  const STEP_IDS = { library: 'stepLibrary', import: 'stepImport', generate: 'stepGenerate', edit: 'stepEdit', assign: 'stepAssign' };
  let setupStep = 'library';
  window.showSetupStep = function (step) {
    if (!STEP_IDS[step]) step = 'library';
    setupStep = step;
    Object.entries(STEP_IDS).forEach(([k, id]) => { const el = byId(id); if (el) el.classList.toggle('hidden', k !== step); });
    const order = ['library', 'edit', 'assign'], cur = (step === 'generate' || step === 'import') ? 0 : order.indexOf(step);
    document.querySelectorAll('#setupStepper .step-btn').forEach(b => {
      const i = order.indexOf(b.dataset.step);
      b.classList.toggle('active', b.dataset.step === step || ((step === 'generate' || step === 'import') && b.dataset.step === 'library'));
      b.classList.toggle('done', i < cur);
    });
    const stepper = byId('setupStepper'); if (stepper) stepper.hidden = step === 'library';
    updateCurrentQuizBar(); if (step === 'assign' && typeof renderGiveStep === 'function') renderGiveStep();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  window.currentSetupStep = () => setupStep;
  window.updateCurrentQuizBar = function () {
    const bar = byId('currentQuizBar'); if (!bar) return;
    const title = (byId('editorTitle') && byId('editorTitle').value.trim()) || (currentQuizId && quizzes[currentQuizId] && quizzes[currentQuizId].title) || '';
    const n = editorQuestions.length, makeup = typeof makeupSourceLaunchId !== 'undefined' && makeupSourceLaunchId && allLaunches[makeupSourceLaunchId];
    if (setupStep === 'assign' && makeup) {
      byId('currentQuizName').textContent = ((makeup.quizSnapshot && makeup.quizSnapshot.title) || 'Original test') + ' (make-up)';
      byId('currentQuizType').textContent = skillLabel(makeup.quizSnapshot && makeup.quizSnapshot.skillType);
      byId('currentQuizCount').textContent = asArray(makeup.quizSnapshot && makeup.quizSnapshot.questions).length + ' questions';
    } else {
      byId('currentQuizName').textContent = title || (currentQuizId ? 'Untitled quiz' : 'New quiz (not saved yet)');
      byId('currentQuizType').textContent = skillLabel(byId('editorSkillType').value);
      byId('currentQuizCount').textContent = n + ' question' + (n === 1 ? '' : 's');
    }
    bar.classList.toggle('hidden', setupStep === 'library' || setupStep === 'generate' || setupStep === 'import' || setupStep === 'assign');
    // The Give step shows the same "Working on" facts in its own box, top right.
    [['currentQuizName', 'giveQuizName'], ['currentQuizType', 'giveQuizType'], ['currentQuizCount', 'giveQuizCount']].forEach(([a, b]) => { const to = byId(b); if (to) to.textContent = byId(a).textContent; });
  };
  window.uiNewQuiz = function () { newQuizDraft(); showSetupStep('edit'); addEditorRow('mc'); setTimeout(() => { const t = byId('editorTitle'); if (t) t.focus(); }, 300); };
  window.uiSaveAndAssign = async function () {
    const id = await saveQuiz();
    if (id) showSetupStep('assign');
  };
  const orig = window.openMakeupFromResults; if (typeof orig === 'function') window.openMakeupFromResults = function () { const r = orig.apply(this, arguments); showSetupStep('assign'); return r; };
  const origTab = window.showTab; window.showTab = function (name) { const r = origTab.apply(this, arguments); if (name === 'setup') showSetupStep(setupStep); return r; };
  const t = byId('editorTitle'); if (t) t.addEventListener('input', updateCurrentQuizBar);
  // "More" menus close after a choice or a click elsewhere.
  document.addEventListener('click', e => { document.querySelectorAll('details.menu[open]').forEach(d => { if (!d.contains(e.target) || e.target.closest('.menu-list button')) d.removeAttribute('open'); }); });
})();

// First paint.
(function () {
  const sel = byId('newQuestionType'); if (sel) sel.innerHTML = typeOptionsHtml('mc');
  buildGeneratorTypePicker(); generatorTypeChanged(); newQuizDraft(); populateProgressStudents(); if (typeof initGiveStep === 'function') initGiveStep(); showSetupStep('library');
})();

// Result cells: ✓ correct, ◐ partial credit, × incorrect.
function cellClass(r) { return WQMarks.isPending(r) ? 'pending' : WQT.status(r) === 'none' ? 'blank' : WQT.status(r); }
function cellMark(r) { if (WQMarks.isPending(r)) return '…'; const s = WQT.status(r); return s === 'correct' ? '✓' : (s === 'partial' ? '◐' : '×'); }
