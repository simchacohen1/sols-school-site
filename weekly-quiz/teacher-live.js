/* Weekly Quiz — teacher: quiz settings, teacher-paced "Next", per-question results and the "Show on Zoom" view.
 * Loaded after teacher-control.js; uses the page's globals (db, QROOT, liveLaunch, liveResponses, completions, qState, rosterRowsForLaunch …). */

/* =====================  QUIZ SETTINGS  ===================== */
const QSET_DEFAULT = { changeAnswers: 'no', showCorrect: 'reveal', pacing: 'self', timerSec: 0 };
const QSET_CHANGE = [['no', 'No'], ['finish', 'Until he presses Finish'], ['lock', 'Until the teacher locks the question']];
const QSET_SHOW = [['now', 'Right away (green ✓ / red ✗)'], ['end', 'At the end'], ['reveal', 'When the teacher reveals']];
const QSET_PACING = [['teacher', 'Teacher-paced (everyone moves on my Next)'], ['self', 'Self-paced (each boy at his own speed)']];
const QSET_TIMER = [[0, 'No timer'], [15, '15 seconds'], [30, '30 seconds'], [45, '45 seconds'], [60, '1 minute'], [90, '1½ minutes'], [120, '2 minutes'], [180, '3 minutes'], [300, '5 minutes']];

function qsetNormalize(s) {
  s = s && typeof s === 'object' ? s : {};
  return {
    changeAnswers: ['no', 'finish', 'lock'].includes(s.changeAnswers) ? s.changeAnswers : 'no',
    showCorrect: ['now', 'end', 'reveal'].includes(s.showCorrect) ? s.showCorrect : 'reveal',
    pacing: s.pacing === 'teacher' ? 'teacher' : 'self',
    timerSec: Math.max(0, Math.min(3600, Math.floor(Number(s.timerSec) || 0)))
  };
}
function qsetSelect(id, label, opts, value) {
  return '<label class="qset-field">' + esc(label) + '<select id="' + id + '">' + opts.map(o => '<option value="' + o[0] + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select></label>';
}
function qsetFormHtml(idp, onchange) {
  const s = QSET_DEFAULT, oc = onchange ? ' onchange="' + onchange + '"' : '';
  return '<div class="qset-grid"' + oc + '>'
    + qsetSelect(idp + 'Pacing', 'Pacing', QSET_PACING, s.pacing)
    + qsetSelect(idp + 'Change', 'Boys can change answers', QSET_CHANGE, s.changeAnswers)
    + qsetSelect(idp + 'Show', 'Show boys if they\'re right', QSET_SHOW, s.showCorrect)
    + qsetSelect(idp + 'Timer', 'Timer per question', QSET_TIMER, s.timerSec)
    + '</div>';
}
function qsetRead(idp) {
  const v = id => (byId(idp + id) || {}).value;
  return qsetNormalize({ pacing: v('Pacing'), changeAnswers: v('Change'), showCorrect: v('Show'), timerSec: v('Timer') });
}
function qsetWrite(idp, s) {
  s = qsetNormalize(s);
  const set = (id, val) => { const el = byId(idp + id); if (el && document.activeElement !== el) el.value = String(val); };
  set('Pacing', s.pacing); set('Change', s.changeAnswers); set('Show', s.showCorrect); set('Timer', s.timerSec);
}
function liveSettings() { return qsetNormalize(liveLaunch && liveLaunch.settings); }

// The teacher changed a setting while the quiz is live: it applies to the boys right away.
async function saveLiveSettings() {
  if (!activeLaunchId || !liveLaunch) return;
  const next = qsetRead('live'), old = liveSettings(), qs = liveQuestions(), u = { settings: next };
  if (old.pacing !== next.pacing) {
    const active = Math.max(0, Math.min(qs.length - 1, Number(liveLaunch.activeQuestion) || 0));
    if (next.pacing === 'teacher') {
      if (!confirm('Switch to teacher-paced? Every boy goes to question ' + (active + 1) + ' and stays there until you press Next. The other questions close.')) { qsetWrite('live', old); return; }
      qs.forEach((_, i) => { u['questionStates/' + i + '/open'] = i === active; });
      u['questionStates/' + active + '/openedAt'] = TS();
      u.moveTo = { q: active, n: Date.now() };
    } else {
      qs.forEach((_, i) => { u['questionStates/' + i + '/open'] = true; });
    }
  }
  await launchRef().update(u);
}

/* =====================  TEACHER-PACED NEXT  ===================== */
async function nextForEveryone() {
  if (!activeLaunchId || !liveLaunch) return;
  const qs = liveQuestions(), cur = Math.max(0, Math.min(qs.length - 1, Number(liveLaunch.activeQuestion) || 0));
  if (cur >= qs.length - 1) { alert('That was the last question. Press End quiz when the boys are done.'); return; }
  const q = cur + 1, u = { activeQuestion: q, moveTo: { q, n: Date.now() } };
  u['questionStates/' + q + '/open'] = true; u['questionStates/' + q + '/openedAt'] = TS(); u['questionStates/' + q + '/reveal'] = false;
  // Everyone moves on, so the question he left closes (this is what "until the teacher locks the question" means).
  if (liveSettings().pacing === 'teacher') u['questionStates/' + cur + '/open'] = false;
  await launchRef().update(u);
  currentQ = q; liveQuestionPinned = false; renderLive();
}

/* Server clock, so a timer counts the same on every screen. */
let serverOffsetMs = 0;
try { firebase.database().ref('.info/serverTimeOffset').on('value', s => { serverOffsetMs = Number(s.val()) || 0; }); } catch (e) { /* the page clock is close enough */ }
const serverNow = () => Date.now() + serverOffsetMs;

// Time left on the question the class is on (teacher-paced timer). null = no timer running.
function liveTimerLeftMs() {
  const s = liveSettings(); if (!liveLaunch || !s.timerSec || s.pacing !== 'teacher') return null;
  const i = Number(liveLaunch.activeQuestion) || 0, st = qState(i), at = Number(st.openedAt);
  if (!st.open || !at) return null;
  return at + s.timerSec * 1000 - serverNow();
}
const autoLocked = {};
function tickLiveTimer() {
  const el = byId('liveCountdown'), left = liveTimerLeftMs();
  if (el) {
    if (left === null) { el.classList.add('hidden'); }
    else { el.classList.remove('hidden'); const sec = Math.max(0, Math.ceil(left / 1000)); el.textContent = left <= 0 ? '⏱ Time is up — locked' : '⏱ ' + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
  }
  // When the time is up the question locks (the server also refuses answers after the time).
  if (left !== null && left <= 0 && activeLaunchId && liveLaunch && !liveLaunch.endedAt) {
    const i = Number(liveLaunch.activeQuestion) || 0, key = activeLaunchId + ':' + i + ':' + qState(i).openedAt;
    if (!autoLocked[key]) { autoLocked[key] = true; launchRef().child('questionStates/' + i + '/open').set(false).catch(() => { delete autoLocked[key]; }); }
  }
  if (zoomOn()) renderZoom();
}
setInterval(tickLiveTimer, 1000);
// The "in the quiz right now" dots age by the clock, so the table also redraws every 5 seconds (answers themselves arrive live).
setInterval(() => { if (byId('panelLive') && byId('panelLive').classList.contains('active') && typeof renderLiveGrid === 'function') renderLiveGrid(); }, 5000);

function renderLiveExtras() {
  const s = liveSettings(), on = !!liveLaunch;
  const box = byId('liveSettings'); if (box) { if (!box.dataset.ready) { box.innerHTML = qsetFormHtml('live', 'saveLiveSettings()'); box.dataset.ready = '1'; } qsetWrite('live', s); box.classList.toggle('disabled', !on); }
  const next = byId('nextAllBtn'); if (next) { next.disabled = !on; next.textContent = 'Next question for everyone ▶'; }
  const zb = byId('zoomBtn'); if (zb) zb.disabled = !on;
  const hint = byId('liveMoreHint'); if (hint) hint.textContent = on ? (s.pacing === 'teacher' ? 'Teacher-paced' : 'Self-paced') + ' · ' + (s.timerSec ? s.timerSec + ' s timer' : 'no timer') + ' · quiz settings, move everyone, one student' : 'Quiz settings, move everyone, one student';
  tickLiveTimer();
  if (zoomOn()) renderZoom();
}

/* =====================  RESULTS FOR ONE QUESTION (click Q1, Q2 …)  ===================== */
function questionTally(i) {
  const qs = liveQuestions(), q = qs[i]; if (!q) return null;
  const view = WQTypes.publicQuestion(q, { reveal: true, seed: activeLaunchId }), rows = rosterRowsForLaunch();
  let right = 0, partial = 0, wrong = 0, none = 0; const wrongText = {}, perChoice = {};
  const t = WQTypes.typeOf(q);
  rows.forEach(st => {
    const r = responseFor(st.id, i); if (!r) { none++; return; }
    const pt = WQTypes.pointsOf(r), a = WQTypes.answerOf(r);
    if (t === 'mc' || t === 'truefalse') { const c = Number(r.choiceIndex !== undefined ? r.choiceIndex : (a && a.choiceIndex)); if (c >= 0) perChoice[c] = (perChoice[c] || 0) + 1; }
    if (pt >= 1) right++;
    else {
      if (pt > 0) partial++; else wrong++;
      let txt = ''; try { txt = WQTypes.answerText(view, a) || ''; } catch (e) { txt = ''; }
      if (!txt && (t === 'mc' || t === 'truefalse')) txt = String((asArray(q.choices)[Number(r.choiceIndex)]) || '');
      txt = txt || '(no text)'; wrongText[txt] = (wrongText[txt] || 0) + 1;
    }
  });
  const top = Object.entries(wrongText).sort((a, b) => b[1] - a[1])[0] || null;
  return { i, q, view, type: t, total: rows.length, right, partial, wrong, none, topWrong: top ? { text: top[0], count: top[1] } : null, perChoice };
}
function openQuestionResults(i) {
  const r = questionTally(i); if (!r) return;
  const m = byId('qResultsModal'), body = byId('qResultsBody');
  const answered = r.total - r.none, pct = n => (answered ? Math.round(n / answered * 100) : 0) + '%';
  let html = '<h2 style="margin:0 0 4px">Question ' + (i + 1) + '</h2><div class="qr-q" dir="auto">' + esc(r.type === 'mc' || r.type === 'truefalse' || r.type === 'checkbox' ? (r.q.q || '') : WQTypes.questionLine(r.view)) + '</div>'
    + '<div class="qr-stats"><div class="qr-stat good"><b>' + r.right + '</b>right (' + pct(r.right) + ')</div>'
    + '<div class="qr-stat bad"><b>' + r.wrong + '</b>wrong (' + pct(r.wrong) + ')</div>'
    + (r.partial ? '<div class="qr-stat part"><b>' + r.partial + '</b>partly right</div>' : '')
    + '<div class="qr-stat"><b>' + r.none + '</b>no answer yet</div></div>';
  html += r.topWrong
    ? '<div class="qr-wrong">Most common wrong answer: <b dir="auto">' + esc(r.topWrong.text) + '</b> <span class="muted">(' + r.topWrong.count + ' boy' + (r.topWrong.count === 1 ? '' : 's') + ')</span></div>'
    : '<div class="qr-wrong muted">' + (answered ? 'Nobody got it wrong.' : 'No answers yet.') + '</div>';
  html += '<div class="qr-key small">Correct answer: <b dir="auto">' + esc(questionKeyText(r.q, activeLaunchId)) + '</b></div>';
  html += '<div class="modal-actions"><button class="secondary" onclick="byId(\'qResultsModal\').classList.add(\'hidden\')">Close</button></div>';
  body.innerHTML = html; m.classList.remove('hidden');
}

/* =====================  SHOW ON ZOOM  ===================== */
const zoomOn = () => { const z = byId('zoomOverlay'); return !!z && !z.classList.contains('hidden'); };
function openZoomView() { if (!liveLaunch) return; byId('zoomOverlay').classList.remove('hidden'); document.body.style.overflow = 'hidden'; renderZoom(); const c = byId('zoomExit'); if (c) c.focus(); }
function closeZoomView() { byId('zoomOverlay').classList.add('hidden'); document.body.style.overflow = ''; }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && zoomOn()) closeZoomView(); });
// A big, clean view for sharing the screen. It never shows a name (not even for a right answer), and it keeps the right answer
// hidden until the question is locked or revealed, so boys watching the share cannot read it early.
function renderZoom() {
  const root = byId('zoomBody'); if (!root || !liveLaunch) return;
  const qs = liveQuestions(); if (!qs.length) return;
  const i = Math.max(0, Math.min(qs.length - 1, currentQ)), st = qState(i), t = questionTally(i); if (!t) return;
  const showKey = !st.open || !!st.reveal, q = t.q, view = t.view, left = (i === (Number(liveLaunch.activeQuestion) || 0)) ? liveTimerLeftMs() : null;
  const answered = t.total - t.none, maxCount = Math.max(1, ...Object.values(t.perChoice), 1);
  const choices = (t.type === 'mc' || t.type === 'truefalse') ? asArray(q.choices) : [];
  let html = '<div class="zoom-top"><div class="zoom-title">' + esc((liveLaunch.quizSnapshot && liveLaunch.quizSnapshot.title) || 'Quiz') + '</div>'
    + '<div class="zoom-qnum">Question ' + (i + 1) + ' of ' + qs.length + '</div>'
    + (left !== null ? '<div class="zoom-timer' + (left <= 10000 ? ' low' : '') + '">⏱ ' + (left <= 0 ? '0:00' : Math.floor(Math.ceil(left / 1000) / 60) + ':' + String(Math.ceil(left / 1000) % 60).padStart(2, '0')) + '</div>' : '') + '</div>';
  html += '<div class="zoom-q" dir="auto">' + esc(t.type === 'mc' || t.type === 'truefalse' || t.type === 'checkbox' ? (q.q || '') : WQTypes.questionLine(view)) + '</div>';
  if (choices.length) {
    html += '<div class="zoom-choices">' + choices.map((c, ci) => {
      const n = t.perChoice[ci] || 0, isKey = showKey && (ci === Number(q.correctIndex));
      return '<div class="zoom-choice' + (isKey ? ' key' : '') + '"><div class="zoom-choice-row"><span class="zoom-letter">' + String.fromCharCode(65 + ci) + '</span><span class="zoom-choice-text" dir="auto">' + esc(c) + (isKey ? ' ✓' : '') + '</span><span class="zoom-count">' + n + '</span></div>'
        + '<div class="zoom-bar"><span style="width:' + Math.round(n / maxCount * 100) + '%"></span></div></div>';
    }).join('') + '</div>';
  } else if (showKey) {
    html += '<div class="zoom-keybox">Correct answer: <b dir="auto">' + esc(questionKeyText(q, activeLaunchId)) + '</b></div>';
  }
  html += '<div class="zoom-results">'
    + '<div class="zoom-stat"><b>' + answered + ' / ' + t.total + '</b>answered</div>'
    + (showKey ? '<div class="zoom-stat good"><b>' + t.right + '</b>right</div><div class="zoom-stat bad"><b>' + (t.wrong + t.partial) + '</b>not right</div>' : '')
    + '</div>';
  if (showKey && t.topWrong) html += '<div class="zoom-wrong">Most common wrong answer: <b dir="auto">' + esc(t.topWrong.text) + '</b></div>';
  if (!showKey) html += '<div class="zoom-hint">The right answer shows when the question is locked.</div>';
  html += '<div class="zoom-controls"><button class="secondary" onclick="prevQuestion();renderZoom()">← Previous</button>'
    + (st.open ? '<button class="danger" onclick="setCurrentOpen(false)">Lock</button>' : '<button class="good" onclick="setCurrentOpen(true)">Open</button>')
    + '<button class="gold" onclick="toggleReveal()">' + (st.reveal ? 'Hide answer from boys' : 'Reveal answer to boys') + '</button>'
    + '<button class="primary" onclick="nextForEveryone()">Next for everyone ▶</button>'
    + '<button class="secondary" onclick="nextQuestion();renderZoom()">Look at next →</button>'
    + '<button class="secondary" id="zoomExit" onclick="closeZoomView()">Exit (Esc)</button></div>';
  root.innerHTML = html;
}

// Quiz control fits the window: the three sections fill what is left under the page header, so the page itself never scrolls
// (only the responses table does). --wq-top is where the dashboard starts, measured from the top of the page.
(function () {
  function fit() {
    const el = document.getElementById('wqLive'); if (!el || !el.offsetParent) return;
    const top = el.getBoundingClientRect().top + (window.pageYOffset || 0);
    document.documentElement.style.setProperty('--wq-top', Math.round(top) + 'px');
  }
  window.addEventListener('resize', fit);
  if (window.ResizeObserver) { const ro = new ResizeObserver(fit); ro.observe(document.body); }
  document.addEventListener('click', e => { const d = document.getElementById('liveMore'); if (d && d.open && !d.contains(e.target)) d.open = false; });
  window.addEventListener('load', fit); setTimeout(fit, 400); setTimeout(fit, 1500);
})();
