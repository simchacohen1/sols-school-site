/* Shorashim guided path (page side): the big "Continue my path" button on the student home.
   The rules live in path-core.js (tested). This file builds the word list in study order, shows where
   the student is, and starts the right step: learn the next word of the batch, or a short practice
   session on the batch's words in a randomly picked activity (Matching, Multiple Choice, Tracing, or the games Match,
   Target Shoot, Whack-a-Word, Word Race; never the same one twice in a row) with missed words and a couple of earlier
   words mixed in. The separate activity buttons stay for free choice.
   Loaded after practice-activities.js, shoresh-activities.js, shorashim-words.js, path-core.js. */
(function () {
  'use strict';
  const C = window.ShorashimPathCore, B = window.ShorashimBank, M = window.ShorashimMastery, P = window.ShorashimPractice;
  if (!C || !B || !M || !P || !window.B3Words) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const STEP_ICON = { match: '🔗', mc: '🅰️', trace: '✍️', g_match: '🧩', g_shoot: '🎯', g_whack: '🔨', g_race: '🏎️' };
  const GAME_START = { g_match: () => startMatchGame, g_shoot: () => startShootGame, g_whack: () => startWhackGame, g_race: () => startRaceGame };
  let cache = { sig: '', words: [], byKey: new Map() }, pathRun = false, celebrate = '', saveTimer = null, grandfathered = null;

  const rec = () => { try { return student(); } catch (e) { return null; } };
    const opts = () => ({ countFor: M.countFor, isLegacy: (r, w) => M.isLegacyMastered(r, { keys: w.keys }), batchSize: C.batchSizeOf(db.settings), games: typeof gamesUnlocked !== 'function' || gamesUnlocked() });
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { saveDB(); } catch (e) { /* offline */ } }, 1200); }

  /* ---------- the student's words, in study order ---------- */
  function preferredUnit() { try { return localStorage.getItem(lastListKey()) || ''; } catch (e) { return ''; } }
  function pathWords() {
    const all = visibleCatalog('shorashim').concat(chumashExtra()).filter(i => !i.bookletWeek);
    const units = studentUnits().map(u => u.key), first = preferredUnit();
    if (first && units.includes(first)) units.splice(0, units.length, first, ...units.filter(u => u !== first));
    const ordered = [];
    units.forEach(u => all.forEach(i => { if (unitKeyOf(i) === u) ordered.push(i); }));
    if (typeof bookletAllowed === 'function' && bookletAllowed()) bookletCatalog().forEach(i => { if (isStudentAvailable(i)) ordered.push(i); });
    const roots = window.B3Shoresh ? window.B3Shoresh.learnedRoots() : new Map(), learnedRootKeys = new Set();
    roots.forEach(e => e.keys.forEach(k => learnedRootKeys.add(k)));
    const s = rec(), sig = [ordered.length, ordered[0] && ordered[0].id, ordered[ordered.length - 1] && ordered[ordered.length - 1].id, learnedRootKeys.size, s ? Object.keys(s.cards || {}).length : 0].join('|');
    if (sig === cache.sig) return cache;
    const items = ordered.map(i => ({ key: keyFor('shorashim', i.id), track: 'shorashim', front: i.front, english: i.english }));
    const words = M.groupWords(items).map(g => {
      const learned = g.keys.some(k => s && s.cards && s.cards[k] && s.cards[k].learnedAt);
      const rootable = learned ? g.keys.some(k => learnedRootKeys.has(k)) : g.keys.some(k => { const it = getItem(k); return !!(it && B.rootOfItem(it)); });
      return { id: g.keys[0], keys: g.keys, rootable, traceable: P.traceLetters(g.front).length > 0, front: g.front, english: g.english };
    });
    const byKey = new Map(); words.forEach(w => w.keys.forEach(k => byKey.set(k, w)));
    cache = { sig, words, byKey };
    return cache;
  }
  const wordOfKey = key => pathWords().byKey.get(key) || null;

  /* ---------- state ---------- */
  function snapshot() {
    const s = rec(); if (!s) return null;
    if (grandfathered !== s) { grandfathered = s; if (M.grandfather(s)) saveSoon(); } // words mastered under the old rule stay mastered
    const pw = pathWords(), o = opts();
    const mark = () => JSON.stringify([s.path && s.path.keys, s.path && s.path.batch, s.path && s.path.doneBatches, s.path && s.path.pending, s.path && s.path.lastStage]);
    const before = mark();
    const step = C.nextStep(s, pw.words, o);
    if (step.justFinished) celebrate = `🎉 Batch ${step.batch - 1} mastered! Batch ${step.batch} is unlocked.`;
    const sum = C.summaryFor(s, pw.words, o);
    const old = s.path.summary || {}, same = ['batch', 'size', 'wordsDone', 'learned', 'percent', 'batchesDone', 'step', 'weak'].every(k => old[k] === sum[k]);
    if (!same || before !== mark()) { s.path.summary = sum; saveSoon(); }
    return step;
  }

  /* ---------- the card on the home screen ---------- */
  function stepText(step) {
    if (!step) return '';
    if (step.type === 'learn') return `Next: learn “${esc(step.word.front)}” (${step.learnedCount} of ${step.total} new words learned)`;
    if (step.type === 'practice') { const st = C.STEPS.find(x => x.id === step.stage); return `Next: ${STEP_ICON[step.stage]} ${esc(st.label)} — ${step.focus.length} word${step.focus.length === 1 ? '' : 's'}${step.review.length ? ` + ${step.review.length} to review` : ''}`; }
    return 'You mastered every word in your lists. Amazing!';
  }
  function renderCard() {
    const home = $('studentHome'); if (!home) return;
    let card = $('pathCard');
    if (!card) {
      card = document.createElement('div'); card.id = 'pathCard'; card.className = 'path-card';
      const grid = home.querySelector('.hub-grid'); home.insertBefore(card, grid || home.firstChild);
    }
    const step = snapshot();
    if (!step) { card.classList.add('hidden'); return; }
    card.classList.remove('hidden');
    const pr = step.progress, chips = pr.stages.map(x => `<span class="path-chip ${x.done ? 'done' : x.count ? 'some' : ''}" title="${esc(x.label)}: ${x.count} of ${x.of} words done">${x.done ? '✓' : STEP_ICON[x.id]} ${esc(x.label)}${x.of ? ` <small>${x.count}/${x.of}</small>` : ''}</span>`).join('');
    card.innerHTML = `<div class="path-top"><div class="path-title">🧭 My Path</div><div class="path-batch">${step.type === 'allDone' ? 'All done' : `Batch ${pr.batch} · ${pr.wordsDone} of ${pr.total} words mastered`}</div></div>
      ${step.type === 'allDone' ? '' : `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pr.percent}" aria-label="Batch ${pr.batch}: ${pr.percent} percent of the way to mastered"><span style="width:${pr.percent}%"></span></div><div class="path-pct">${pr.percent}% of the way to mastered${pr.doneBatches ? ` · ${pr.doneBatches} batch${pr.doneBatches === 1 ? '' : 'es'} done` : ''}</div><div class="path-rule">A word is mastered when it is right in <b>${pr.needed} different activities</b> (any ${pr.needed} of these ${pr.stages.length}).</div><div class="path-chips">${step.type === 'learn' ? '<span class="path-chip now">🌱 Learn the new words</span>' : ''}${chips}</div>`}
      ${celebrate ? `<div class="path-cele" role="status">${esc(celebrate)}</div>` : ''}
      <div class="path-next">${stepText(step)}</div>
      <button type="button" id="pathContinue" class="primary big path-go">${step.type === 'allDone' ? 'Pick a list to learn more ▶' : 'Continue my path ▶'}</button>
      <div class="path-more"><button type="button" class="ghost" id="pathMyWords">📚 My Words</button><button type="button" class="ghost" id="pathFree">🧩 Practice on my own</button></div>`;
    $('pathContinue').onclick = () => cont();
    $('pathMyWords').onclick = () => window.B3MyWords && window.B3MyWords.open('learned');
    $('pathFree').onclick = () => { pathRun = false; goScreen('practiceScreen'); };
  }

  /* ---------- doing the next step ---------- */
  function goLearn(step) {
    const it = getItem(step.key); if (!it) return;
    currentTrack = 'shorashim';
    learningPerek = it.bookletWeek ? 'booklet' : unitKeyOf(it);
    bookletWeek = 'all';
    try { localStorage.setItem(lastListKey(), learningPerek); } catch (e) { /* private mode */ }
    selectedItemKey = null; pathRun = false;
    goScreen('learnScreen'); loadEditorItem(step.key);
    renderLearnBanner(step);
  }
  function renderLearnBanner(step) {
    const sec = $('learnScreen'); if (!sec) return;
    let bar = $('pathLearnBar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'pathLearnBar'; bar.className = 'path-learnbar'; const head = sec.querySelector('.section-head'); head ? head.after(bar) : sec.prepend(bar); }
    bar.classList.remove('hidden');
    bar.innerHTML = `<span>🧭 <b>My Path · Batch ${step.batch}</b> — learn new word ${step.learnedCount + 1} of ${step.total}. Make your card and save it, then:</span><button type="button" class="primary" id="pathLearnNext">Next step ▶</button>`;
    $('pathLearnNext').onclick = () => cont();
  }

  function sessionWords(step) {
    const learned = P.words(), byKey = new Map(learned.map(w => [w.key, w]));
    const pick = w => { const k = w.keys.find(x => byKey.has(x)); return k ? byKey.get(k) : null; };
    const focus = step.focus.map(pick).filter(Boolean), review = step.review.map(pick).filter(Boolean);
    return { focus, review, list: focus.concat(review) };
  }
  const isGame = stage => C.GAME_IDS.includes(stage);
  function pathBar(step) {
    const sec = $(isGame(step.stage) ? 'gamesScreen' : 'practiceScreen'); if (!sec) return;
    const id = sec.id === 'gamesScreen' ? 'pathGameBar' : 'pathRunBar';
    let bar = $(id);
    if (!bar) { bar = document.createElement('div'); bar.id = id; bar.className = 'path-learnbar'; const head = sec.querySelector('.section-head'); head ? head.after(bar) : sec.prepend(bar); }
    const st = C.STEPS.find(x => x.id === step.stage);
    bar.innerHTML = `<span>🧭 <b>My Path · Batch ${step.batch}</b> — ${STEP_ICON[step.stage]} ${esc(st.label)}${step.review.length && step.stage !== 'match' ? ' (with a few earlier words to review)' : ''}</span>`;
    bar.classList.remove('hidden'); sec.classList.add('path-running');
  }
  function clearRun() { pathRun = false; ['practiceScreen', 'gamesScreen'].forEach(id => $(id)?.classList.remove('path-running')); $('pathRunBar')?.classList.add('hidden'); $('pathGameBar')?.classList.add('hidden'); }

  function cont() {
    const step = snapshot(); if (!step) return;
    $('pathLearnBar')?.classList.add('hidden');
    if (step.type === 'learn') { goLearn(step); return; }
    if (step.type === 'allDone') { clearRun(); goScreen('shorashimPerekScreen'); return; }
    runStep(step);
  }

  function runStep(step) {
    const sw = sessionWords(step);
    if (!sw.focus.length) { alert('Your teacher or class lists changed. Open the home screen and press Continue my path again.'); return; }
    celebrate = ''; pathRun = true;
    goScreen(isGame(step.stage) ? 'gamesScreen' : 'practiceScreen'); pathBar(step);
    const onDone = info => finishStep(step, info);
    const base = { onDone, count: step.count, focusKeys: sw.focus.map(w => w.key), reviewKeys: sw.review.map(w => w.key) };
    if (isGame(step.stage)) { $('gameStage')?.classList.remove('hidden'); GAME_START[step.stage]()({ ...base, words: sw.list }); }
    else if (step.stage === 'match') P.startMatching({ ...base, words: sw.list });
    else if (step.stage === 'mc') P.startMultipleChoice({ ...base, words: sw.list });
    else if (step.stage === 'trace') P.startTracing({ ...base, words: sw.list });
  }

  function finishStep(step, info) {
    const s = rec(); if (s) { C.ensurePath(s).sessions = (s.path.sessions || 0) + 1; C.finishStage(s, step.stage); }
    // The game screens show their own result; the path's own "done" card lives on the practice screen.
    if (isGame(step.stage)) { goScreen('practiceScreen'); pathBar(step); pathRun = true; }
    const next = snapshot(), st = C.STEPS.find(x => x.id === step.stage);
    const score = info && !info.none && info.total ? `<p><b>${info.right} of ${info.total}</b> right${info.points != null ? ` · ⭐ ${info.points} of ${info.possible} points` : ''}.</p>` : '<p>Nothing to do here this time.</p>';
    const batchLine = next && next.type !== 'allDone' ? `<p class="path-pct">Batch ${next.progress.batch}: ${next.progress.wordsDone} of ${next.progress.total} words mastered · ${next.progress.percent}% of the way</p><div class="path-bar"><span style="width:${next.progress.percent}%"></span></div>` : '';
    const cele = celebrate ? `<p class="path-cele">${esc(celebrate)}</p>` : '';
    P.open(`<div class="game-finish"><div class="finish-icon">${STEP_ICON[step.stage]}</div><h3>${esc(st.label)} done!</h3>${score}${cele}${batchLine}<div class="path-after"><button id="pathAfterGo" class="primary big">${next && next.type === 'allDone' ? 'Pick a list to learn more ▶' : 'Continue my path ▶'}</button><button id="pathAfterHome" class="ghost">🏠 Home</button></div></div>`);
    $('pathAfterGo').onclick = () => { celebrate = ''; cont(); };
    $('pathAfterHome').onclick = () => { clearRun(); goScreen('studentHome'); };
    saveSoon();
  }

  /* ---------- missed words come back more often ---------- */
  window.addEventListener('shorashim-answer', e => {
    const s = rec(), d = e.detail || {}; if (!s || !d.key) return;
    const w = wordOfKey(d.key); if (!w) return;
    C.applyAnswer(s, w, d.ok); saveSoon();
  });
  window.B3Path = {
    weight(key) { const s = rec(), w = wordOfKey(key); return s && w ? C.weightOf(s, w) : 1; },
    continue: cont, snapshot, pathWords
  };

  /* ---------- keep the card fresh, leave path mode when the student wanders off ---------- */
  const origGo = goScreen;
  goScreen = function pathAwareGo(id) {
    if (id !== 'practiceScreen' && id !== 'learnScreen' && id !== 'gamesScreen') clearRun();
    if (id !== 'learnScreen') $('pathLearnBar')?.classList.add('hidden');
    const r = origGo.apply(this, arguments);
    if (id === 'studentHome') renderCard();
    return r;
  };
  const origRenderAll = typeof renderAll === 'function' ? renderAll : null;
  if (origRenderAll) renderAll = function pathAwareRenderAll() { const r = origRenderAll.apply(this, arguments); try { if (activeScreenId === 'studentHome') renderCard(); } catch (e) { /* still loading */ } return r; };
  // Picking a free-choice activity ends path mode.
  document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('[data-practice],[data-more-practice],.game-choice'); if (t) clearRun(); }, true);

  const style = document.createElement('style');
  style.textContent = `
  .path-card{margin:0 0 18px;padding:16px 18px;border:3px solid #a5b4fc;border-radius:22px;background:linear-gradient(135deg,#eef2ff,#f0fdf4);text-align:center;box-shadow:0 6px 18px rgba(79,70,229,.12)}
  .path-card.hidden,.path-learnbar.hidden{display:none}
  .path-top{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:6px 14px;margin-bottom:8px}
  .path-title{font-size:1.5rem;font-weight:900;color:#3730a3}.path-batch{font-size:1.1rem;font-weight:800;color:#166534}
  .path-bar{height:16px;border-radius:999px;background:#e2e8f0;overflow:hidden;margin:6px 0}.path-bar span{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#6366f1,#16a34a);transition:width .4s}
  .path-pct{font-size:.95rem;color:#475569;font-weight:700}
  .path-chips{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:8px 0}
  .path-chip{padding:3px 10px;border-radius:999px;border:2px solid #cbd5e1;background:#fff;font-size:.85rem;font-weight:700;color:#475569}.path-chip.done{background:#dcfce7;border-color:#16a34a;color:#14532d}.path-chip.now{background:#fef9c3;border-color:#eab308;color:#713f12}.path-chip.some{border-color:#86efac}.path-chip small{opacity:.75;font-weight:800}
  .path-rule{font-size:.9rem;color:#475569;margin:2px 0 4px}
  .path-cele{margin:8px 0;padding:8px 12px;border-radius:14px;background:#fef3c7;border:2px solid #f59e0b;font-weight:900;color:#92400e}
  .path-next{margin:8px 0 12px;font-size:1.1rem;font-weight:800}
  .path-go{display:block;width:100%;max-width:520px;margin:0 auto;min-height:72px;font-size:1.6rem;font-weight:900;border-radius:20px}
  .path-more{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:12px}
  .path-learnbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin:0 0 12px;padding:10px 14px;border:2px solid #a5b4fc;border-radius:16px;background:#eef2ff;font-size:1rem}
  .path-after{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:14px}
  #practiceScreen.path-running .game-menu-grid,#gamesScreen.path-running .game-menu-grid{display:none}`;
  document.head.appendChild(style);

  const init = () => { try { if (activeScreenId === 'studentHome' && rec()) renderCard(); } catch (e) { /* signed out */ } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
