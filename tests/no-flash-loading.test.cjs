const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loading = require('../b3-loading.js');
const { judgeFlash } = require('../e2e-staging/flash-judge.cjs');
const status = require('../boys-panel-status.js');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

// Rule: a page never flashes an old, default or "still deciding" screen first ("Checking your sign-in…", "No games are on
// right now", the old arcade in the 🔒 pop-up, "All closed" before the real count). It shows one small neutral loading
// state until it knows who you are and what to show.

test('b3-loading: the cover stays until the last hold is released', () => {
  const h = loading.createHolds();
  assert.equal(h.count(), 0);
  h.hold('page'); h.hold('panel');
  assert.equal(h.count(), 2);
  h.release('page');
  assert.equal(h.count(), 1);
  h.release('panel'); h.release('never-held');
  assert.equal(h.count(), 0);
});

test('b3-loading: the cover is a plain screen with a spinner and no words', () => {
  assert.match(loading.CSS, /html\.b3-loading::before/);
  assert.match(loading.CSS, /html\.b3-loading::after/);
  assert.match(loading.CSS, /b3-spin/);
  assert.doesNotMatch(loading.CSS, /content:"[^"]+"/);   // no text inside the cover
  assert.match(loading.spinnerHTML(), /b3-spinner/);
});

test('b3-loading: knows the "still deciding" wording and not real content', () => {
  for (const t of ['Checking your sign-in…', 'Checking your teacher account…', 'Checking your account…', 'Checking teacher access…', 'Checking your signed-in Google account…',
    'Loading class…', 'Loading your classes…', 'Opening Fun Torah Tools…']) assert.ok(loading.isDeciding(t), t);
  for (const t of ['All 12 games, ready to play', 'No games are on right now', 'Choose a class', 'Teacher Home', '46 open', 'Sign in with Google', 'Loading…', 'Loading weather…', 'Loading student Halacha books…']) assert.ok(!loading.isDeciding(t), t);
});

test('flash judge: catches a wrong screen that was really shown before the real one', () => {
  const frames = [{ top: true, url: '/', states: [{ t: 90, text: 'Fun Torah Tools ⏳ Checking your sign-in…', cover: false }, { t: 400, text: 'Fun Torah Tools Student Sign In', cover: false }] }];
  assert.ok(judgeFlash(frames).some(m => /Checking your sign-in/.test(m)));
  const inFrame = [{ top: false, url: '/admin.html?panel=1', states: [{ t: 1187, text: 'Checking your sign-in…', cover: false }, { t: 1382, text: 'B3 ET B3 WT', cover: false }] }];
  assert.ok(judgeFlash(inFrame).some(m => /frame \/admin\.html/.test(m)));
  const arcade = [{ top: true, url: '/multiplayer/index.html', states: [{ t: 300, text: 'Multiplayer Arcade No games are on right now', cover: false }, { t: 900, text: 'All 12 games', cover: false }] }];
  assert.ok(judgeFlash(arcade).some(m => /No games are on right now/.test(m)));
  const gate = [{ top: true, url: '/x', states: [{ t: 90, text: 'Checking your teacher account…', cover: false }, { t: 500, text: 'Teacher Home', cover: false }] }];
  assert.ok(judgeFlash(gate).length);
});

test('flash judge: text that was only under the loading cover is not a flash; a clean page passes', () => {
  const covered = [{ top: true, url: '/', states: [
    { t: 60, text: '', cover: true }, { t: 90, text: 'Checking your sign-in…', cover: true }, { t: 420, text: 'Student Sign In', cover: false }] }];
  assert.deepEqual(judgeFlash(covered), []);
  assert.deepEqual(judgeFlash([{ top: true, url: '/', states: [{ t: 100, text: 'Home', cover: false }] }]), []);
  // A genuine final screen with the same words is fine (a closed class really has no games on).
  assert.deepEqual(judgeFlash([{ top: true, url: '/', states: [{ t: 100, text: 'No games are on right now', cover: false }, { t: 200, text: 'No games are on right now Ask your teacher', cover: false }] }]), []);
});

test('flash judge: the spinner must come off', () => {
  assert.ok(judgeFlash([{ top: true, url: '/', states: [{ t: 50, text: '', cover: true }] }]).some(m => /still showed the loading spinner/.test(m)));
  assert.ok(judgeFlash([{ top: true, url: '/', states: [{ t: 50, text: '', cover: true }, { t: 9000, text: 'Home', cover: false }] }], { settleMs: 20000 }).some(m => /spinner for 8950ms/.test(m)));
  assert.deepEqual(judgeFlash([{ top: true, url: '/', states: [{ t: 50, text: '', cover: true }, { t: 600, text: 'Home', cover: false }] }]), []);
});

test('every teacher / admin / student page that waits for sign-in loads the loading state first thing in <head>', () => {
  const pages = ['index.html', 'teacher-home.html', 'admin.html', 'owner-admin.html', 'multiplayer/index.html', 'weekly-quiz/index.html', 'weekly-quiz/teacher.html', 'game-show/teacher.html',
    'class-dashboard/index.html', 'class-pointer-prototype/dashboard.html', 'class-pointer-prototype/classroom.html', 'class-activities/teacher.html', 'student-rewards/teacher.html',
    'chazara/teacher.html', 'gematria/teacher.html', 'halacha/teacher.html', 'record_pesukim/teacher.html', 'record_pesukim/progress.html', 'rashi-letters/teacher.html',
    'shorashim/teacher.html', 'word-bank/teacher.html', 'yiddish/teacher.html', 'follow-teacher/teacher.html', 'student-report/index.html', 'school-usage-report/index.html', 'principal-watch/index.html',
    'bug-reports/index.html', 'student-ideas/index.html', 'teacher-student-split.html', 'teacher-preview-tool.html', 'whats-new/index.html', 'name-picker/index.html', 'work-timer/index.html',
    'davening_student_app_et/index.html', 'davening_student_app_wt/index.html', 'assignment-center/teacher.html', 'sync-to-nigri/index.html', 'class-gallery/index.html',
    'activity-history/index.html', 'class-reports/index.html', 'daily-checklist/index.html', 'chavrusa/index.html', 'chayus-meter/index.html', 'kriah-assessment/index.html', 'sefer-hamitzvos/index.html',
    'hebrew-reading-validation/index.html'];
  const missing = [];
  for (const p of pages) {
    const html = read(p);
    const head = html.slice(0, html.search(/<\/head>/i) < 0 ? html.length : html.search(/<\/head>/i));
    const at = head.indexOf('/b3-loading.js');
    if (at < 0) { missing.push(p + ' (not included)'); continue; }
    // It is the LAST thing in <head> (after the page's own sign-in guard / gate scripts, whose order other tests pin), so it is
    // still running before <body> is drawn.
    if (head.slice(at).split('<script').length > 3 && !/^yiddish/.test(p) && p !== 'multiplayer/index.html') missing.push(p + ' (not at the end of the head)');
    if (!/data-hold=|B3Loading\.hold\(/.test(head)) missing.push(p + ' (never holds the cover)');
  }
  assert.deepEqual(missing, []);
});

test('home page: no "Checking your sign-in" wording, a neutral spinner and the cover until the sign-in check is done', () => {
  const html = read('index.html');
  assert.doesNotMatch(html.replace(/<!--[\s\S]*?-->/g, ''), /Checking your sign-in/);
  // 2026-12-13: the owner asked for a short "Loading…" under the spinner on the two sign-in pages.
  assert.match(html, /id="homeAuthLoading"[^>]*><span class="b3-spinner"[^>]*><\/span> Loading…<\/div>/);
  assert.match(html, /<script src="\/b3-loading\.js[^"]*"( data-label="Loading…")? data-hold="page" data-until='html:not\(\.b3-home-auth-pending\)'><\/script>/);
});

test('Teacher Home: its gate is a spinner (no "Checking your teacher account"), the old header is covered until the gate has an answer', () => {
  const html = read('teacher-home.html');
  assert.match(html, /<div id="gate" class="gate gate-loading"><span class="b3-spinner"[^>]*><\/span><span role="status">Loading…<\/span><\/div>/);
  assert.doesNotMatch(html, /Checking your teacher account/);
  // The redesigned Teacher Home shows its shell (#thShell) once the account answer is in; #app is only the principal/pending view.
  assert.match(html, /data-hold="page" data-until='#thShell:not\(\.hidden\), #gate:not\(:has\(\.b3-spinner\)\)'/);
});

test('Admin panels and Owner Admin: spinners instead of "Checking your sign-in…" / "Loading your classes…" / owner account wording', () => {
  const admin = read('admin.html');
  for (const t of ['Checking your sign-in…', 'Loading your classes…', 'Loading teacher sign-in…']) assert.ok(!admin.includes(t), t);
  assert.match(admin, /B3Loading\.spinnerHTML\(\)/);
  const owner = read('owner-admin.html');
  assert.doesNotMatch(owner, /Checking your signed-in Google account…/);
  assert.match(owner, /<p id="gateMsg"><\/p>/);
});

test('Multiplayer Center: the 🔒 pop-up is marked before the first paint, so the old arcade page is never drawn inside it', () => {
  const html = read('multiplayer/index.html');
  const mark = html.indexOf('boys-panel-embed');
  assert.ok(mark > 0, 'pre-paint embed marker');
  assert.ok(mark < html.indexOf('center.js'), 'marker runs before the page script');
  assert.match(html, /embed"\)==="boys-panel"/);
  assert.match(html, /B3Loading\.hold\(e\|\|v\?"panel":"page"/);
});

test('Multiplayer Center: games list and panel wait for all the answers before drawing (no "No games are on right now" / "Everything is closed" first)', () => {
  const js = read('multiplayer/center.js');
  // the games list: a spinner until the catalog is ready, ready only when who+what is known
  assert.match(js, /function drawCategoryHome\(\) \{\n    if \(!catalogReady\) \{/);
  assert.match(js, /function maybeCatalogReady\(\) \{ if \(!catalogReady && readyToPlay && \(isTeacherView\(\) \|\| itemStateLoaded\)\) markCatalogReady\(\); \}/);
  assert.match(js, /itemAnswered\.gamesLocked && itemAnswered\.itemAccess && itemAnswered\.school/);
  assert.doesNotMatch(js, /snap.val\(\); itemStateLoaded = true;/);   // the old "first answer is enough"
  // every error path still shows the real message
  assert.ok((js.match(/markCatalogReady\(\);/g) || []).length >= 5);
  // the teacher panel and its status text wait for all the answers
  assert.match(js, /var panelDataReady = function \(\) \{ return !!\(panelAnswered\.gamesLocked && panelAnswered\.itemAccess && panelAnswered\.school && panelAnswered\.schoolTools\); \};/);
  assert.match(js, /if \(!panelDataReady\(\)\) \{ lockStatus\.textContent = ""; return; \}/);
  assert.match(js, /B3Loading\.release\("panel"\)/);
});

test('🔒 status ("46 open" / "All closed"): nothing is reported until every place has answered', () => {
  const calls = [], handlers = {};
  const db = { ref: p => ({ on: (ev, ok, err) => { handlers[p] = { ok, err }; return ok; }, off: () => {} }) };
  const policy = { ITEMS: [{ id: 'a' }, { id: 'b' }], evaluate: (st, id) => ({ open: !!(st.itemAccess && st.itemAccess[id] === 'open') }) };
  const stop = status.watch(db, policy, 'w', 'c', s => calls.push(s.text));
  const paths = Object.keys(handlers);
  assert.equal(paths.length, 8);                         // 4 for what is switched on, 4 for the class's own lock and times
  handlers[paths[0]].ok({ val: () => false });          // gamesLocked answers first: still nothing to say
  assert.deepEqual(calls, []);
  handlers[paths[1]].ok({ val: () => ({ a: 'open', b: 'open' }) });   // itemAccess answers: still waiting for the rest
  assert.deepEqual(calls, []);
  handlers[paths[2]].ok({ val: () => null });
  assert.deepEqual(calls, []);
  for (const p of paths.slice(3, 7)) handlers[p].ok({ val: () => null });
  assert.deepEqual(calls, []);
  handlers[paths[7]].err();                              // a failed read counts as answered
  assert.deepEqual(calls, ['2 open']);                   // never "All closed" first
  stop();
});

test('flash judge: the old arcade page is never drawn inside the 🔒 pop-up', () => {
  const frames = [{ top: false, url: '/multiplayer/index.html?class=X&embed=boys-panel', states: [
    { t: 458, text: '🎲 Fun Torah Tools ← Back to Fun Torah Tools 🎮 Multiplayer Arcade', cover: false }, { t: 828, text: 'Student tools Open all Close all Chazara Open', cover: false }] }];
  assert.ok(judgeFlash(frames).some(m => /old arcade page inside the lock panel/.test(m)));
  // Under the cover, or as the panel's own final screen, it is fine.
  frames[0].states[0].cover = true;
  assert.deepEqual(judgeFlash(frames), []);
});
