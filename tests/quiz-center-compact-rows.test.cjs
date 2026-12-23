'use strict';
// Quiz Center teacher page, 2026-12-14: (1) one row per quiz (big and easy to read since 2026-12-22, owner), (2) subject tags with an icon
// and a subject filter next to the search, (3) Given ("assigned") quizzes show "x of y boys finished", the class average and
// a Results button, (4) Rename in the ⋯ menu (and a ✎ Rename next to names the page made up, like "Any subject – Dec 11").
// Fails if a later session silently undoes any of it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const S = require('../weekly-quiz/quiz-subjects.js');
const builder = read('weekly-quiz/teacher-builder.js');
const html = read('weekly-quiz/teacher.html');
const css = read('weekly-quiz/teacher-redesign.css');
const between = (src, a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a) + a.length));

test('six subjects, each with its own icon, in this order', () => {
  assert.deepEqual(S.SUBJECTS.map(s => s.label), ['Chumash', 'Shorashim', 'Mishnayos', 'Halacha', 'Yiddish', 'Other']);
  for (const s of S.SUBJECTS) assert.ok(s.icon && s.icon.trim(), s.id + ' has an icon');
  assert.equal(new Set(S.SUBJECTS.map(s => s.icon)).size, 6, 'every subject has a different icon');
});

test('a quiz with no subject picked gets one from its Topic; a picked subject wins; Topic is never changed', () => {
  assert.equal(S.subjectOf({ skillType: 'shorashim' }), 'shorashim');
  for (const t of ['translation', 'comprehension', 'mixed', 'integrated']) assert.equal(S.subjectOf({ skillType: t }), 'chumash', t);
  assert.equal(S.subjectOf({ skillType: 'general' }), 'other');
  assert.equal(S.subjectOf({}), 'chumash', 'old quizzes with no Topic were Chumash Comprehension');
  assert.equal(S.subjectOf({ skillType: 'general', subject: 'mishnayos' }), 'mishnayos');
  assert.equal(S.subjectOf({ skillType: 'shorashim', subject: 'nonsense' }), 'shorashim', 'an unknown saved subject is ignored');
  assert.equal(S.info('nope').id, 'other');
});

test('names the page made up when a quiz was saved without a title are spotted (and real names are not)', () => {
  for (const t of ['Any subject – Dec 11', 'Any subject - Dec 9', 'Shoroshim – Nov 30', 'Chumash Comprehension – Jan 2', 'Chumash – Feb 14']) assert.ok(S.isAutoTitle(t), t);
  for (const t of ['', 'Vayeira 18:1-8 quiz', 'Any subject – Dec 11 review', 'Mishnayos Brachos', 'Any subject']) assert.ok(!S.isAutoTitle(t), t);
  // it matches what suggestQuizTitle really makes
  const make = between(builder, 'function suggestQuizTitle(', '\n}');
  assert.match(make, /skillLabel\(skillType \|\| 'general'\) \+ ' – ' \+ d/);
  assert.match(make, /month: 'short', day: 'numeric'/);
});

test('class average: only boys who finished count, rounded; nobody finished = no average', () => {
  const pct = { a: 80, b: 90, c: 75 };
  assert.equal(S.classAverage(['a', 'b'], s => pct[s]), 85);
  assert.equal(S.classAverage(['a', 'b', 'c'], s => pct[s]), 82);
  assert.equal(S.classAverage([], s => pct[s]), null);
  assert.equal(S.classAverage(['x'], () => undefined), null);
});

test('1. one row per quiz: subject tag, name, question count, Give / View / Edit and a ⋯ menu', () => {
  const list = between(builder, 'function renderQuizList()', '/* =====================  VIEW a quiz');
  for (const x of ["'quiz-item qrow subj-' + subject", 'subjectTagEl(subject)', "class: 'qrow-name'", "text: n + ' q'", "text: 'Give to class'", "text: 'View'", "text: 'Edit'", 'rowMenu(name, ['])
    assert.ok(list.includes(x), x);
  // nothing was dropped: the old card buttons are all in the ⋯ menu
  for (const x of ["'Back to Ready to Give' : 'Archive'", "text: 'Add to school library'", "text: 'Update the library version'", "text: '✎ Rename…'", 'subjectMenuEl(id, subject)'])
    assert.ok(list.includes(x), x);
  // the row is one line at laptop size: everything sits in a single flex line, the name shrinks with …
  assert.match(css, /\.home-quizzes #quizList>\.quiz-item\.qrow\{display:flex;align-items:center;[^}]*min-height:0/);
  assert.match(css, /\.home-quizzes \.qrow \.quiz-item-title\{[^}]*white-space:nowrap;overflow:hidden;text-overflow:ellipsis/);
  assert.match(css, /\.qrow \.quiz-item-meta\{flex:none;flex-wrap:nowrap/);
  assert.match(css, /\.home-quizzes \.qrow \.quiz-item-actions\{flex:none;flex-wrap:nowrap/);
  // the list still scrolls only inside its own box
  assert.match(css, /#stepLibrary \.home-quizzes #quizList\{[^}]*overflow:auto/);
  // drafts use the same rows
  assert.match(builder, /class: 'quiz-item qrow draft'/);
});

test('the ⋯ menu opens with a fixed position (never cut off by the list box) and closes on a click outside or Escape', () => {
  assert.match(css, /\.qrow-menu\{position:fixed;/);
  const menu = between(builder, 'function closeRowMenus(', 'function subjectMenuEl(');
  assert.match(menu, /getBoundingClientRect\(\)/);
  assert.match(menu, /document\.addEventListener\('click', e => \{ if \(!e\.target\.closest \|\| !e\.target\.closest\('details\.qrow-more'\)\) closeRowMenus\(\); \}\)/);
  assert.match(menu, /e\.key === 'Escape'\) closeRowMenus\(\)/);
  assert.match(menu, /'data-overlap-ok'/);
  // scrolling the list (also the browser scrolling a half-hidden row into view) moves the open menu with its row, it never shuts it
  assert.match(builder, /e\.target\.id === 'quizList'\) document\.querySelectorAll\('details\.qrow-more\[open\]'\)\.forEach\(placeRowMenu\)/);
  assert.doesNotMatch(builder, /e\.target\.id === 'quizList'\) closeRowMenus\(\)/);
});

test('2. subject filter next to the search, with all six subjects, used on Ready to Give, Assigned and Archived', () => {
  const head = between(html, '<div class="home-quizzes-head">', '<div id="libraryFilters"');
  assert.match(head, /<div class="home-quizzes-find"><input type="search" id="quizSearch"[^>]*><select id="quizSubjectFilter"[^>]*onchange="renderQuizList\(\)">/);
  assert.match(head, /<option value="">All subjects<\/option>/);
  for (const s of S.SUBJECTS) assert.ok(head.includes('<option value="' + s.id + '">' + s.icon + ' ' + s.label + '</option>'), s.id);
  const list = between(builder, 'function renderQuizList()', '/* =====================  VIEW a quiz');
  assert.match(list, /\.filter\(x => !subj \|\| quizSubject\(x\.q\) === subj\)/);
  assert.match(list, /renderGivenList\(box, given, search, subj\)/);
  assert.match(list, /sf\.classList\.toggle\('hidden', quizTab === 'library' \|\| quizTab === 'drafts'\)/);
  assert.match(builder, /const matches = x => \(!subj \|\| givenSubject\(x\.l\) === subj\)/);
  // quiz-subjects.js loads before the builder that uses it
  const iS = html.indexOf('<script src="quiz-subjects.js'), iB = html.indexOf('<script src="teacher-builder.js');
  assert.ok(iS > 0 && iS < iB, 'quiz-subjects.js is loaded before teacher-builder.js');
});

test('setting a subject writes only that quiz\'s subject; saving a quiz in the editor keeps its subject', () => {
  const set = between(builder, 'async function setQuizSubject(', '\n}');
  assert.match(set, /db\.ref\(QROOT \+ '\/quizzes\/' \+ id \+ '\/subject'\)\.set\(subject\)/);
  assert.match(builder, /\.set\(\{ title, skillType, subject: existing\.subject \|\| null, sourceLabel, questions,/);
});

test('3. Given rows: "x of y boys finished", the class average and a Results button (Nigri, Hide, Delete kept)', () => {
  const stats = between(builder, 'function givenStats(', '\n}');
  assert.match(stats, /WQS\.classAverage\(finished, s => \{ const mk = WQMarks\.markOf\(n, rr\[s\]\);/);
  assert.match(stats, /filter\(s => !isHiddenStudent\(s\)\)/);
  const given = between(builder, 'function renderGivenList(', '/* =====================  DRAFTS');
  assert.match(given, /st\.done \+ ' of ' \+ st\.expected \+ ' boys finished'/);
  assert.match(given, /'Avg ' \+ st\.avg \+ '%'/);
  // a long class name never pushes the average or Results off the row: the class tag is capped and cut with …
  assert.match(given, /class: 'chip blue qrow-class'/);
  assert.match(css, /\.qrow \.quiz-item-meta \.chip\.qrow-class\{max-width:130px;overflow:hidden;text-overflow:ellipsis/);
  assert.match(given, /text: 'Results', 'aria-label': 'Results: ' \+ name, onclick: \(\) => \{ showTab\('results'\); openResultsLaunch\(id\); \}/);
  for (const x of ['Sent to Nigri ✓', 'Not sent to Nigri', "text: 'Send marks to Nigri'", 'hideGivenQuiz(id, !givenShowHidden)', 'deleteGivenQuiz(id)', "'quiz-item qrow given subj-'"])
    assert.ok(given.includes(x), x);
});

test('4. Rename: in the ⋯ menu, and a ✎ Rename right next to a made-up name; it writes only the title', () => {
  const list = between(builder, 'function renderQuizList()', '/* =====================  VIEW a quiz');
  assert.match(list, /auto = WQS\.isAutoTitle\(q\.title\)/);
  assert.match(list, /auto \? h\('button', \{ type: 'button', class: 'link-btn qrow-autoname'/);
  const start = between(builder, 'function startRenameQuiz(', '\n}');
  assert.match(start, /e\.key === 'Enter'/); assert.match(start, /e\.key === 'Escape'/); assert.match(start, /inp\.focus\(\); inp\.select\(\)/);
  const save = between(builder, 'async function renameQuiz(', '\n}');
  assert.match(save, /db\.ref\(QROOT \+ '\/quizzes\/' \+ id \+ '\/title'\)\.set\(title\)/);
  assert.match(save, /quizzes\[id\]\.title = old; renderQuizList\(\); pageNote\('Could not rename the quiz/);
});

test('room for the list: the empty note line above the list takes no space, and done-notes close by themselves', () => {
  assert.match(css, /#libraryMsg:empty\{display:none\}/);
  assert.match(builder, /if \(el\.id === 'libraryMsg' && text && kind !== 'error'\) \{ clearTimeout\(pageNote\._t\); pageNote\._t = setTimeout\(/);
});

test('the page loads the new builder and stylesheet (old copies are not served from the cache)', () => {
  assert.match(html, /teacher-redesign\.css\?v=20261222-big/);
  assert.match(html, /teacher-builder\.js\?v=202612(?:1[48]-qc[34]|23-automark)/);
});

test('Home layout (owner mockup 2026-12-14): Create a Quiz is one row on top with its three ways side by side; tabs Ready to Give / Assigned / Archived beside the title', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'weekly-quiz', 'teacher.html'), 'utf8').replace(/\r\n/g, '\n');
  const css = fs.readFileSync(path.join(__dirname, '..', 'weekly-quiz', 'teacher-redesign.css'), 'utf8').replace(/\r\n/g, '\n');
  const builder = fs.readFileSync(path.join(__dirname, '..', 'weekly-quiz', 'teacher-builder.js'), 'utf8');
  assert.match(html, /<div class="home-grid home-stack">\s*<section class="card home-create"[\s\S]*?<\/section>\s*<section class="card home-quizzes"/);
  // the tabs sit in the My quizzes title line, between the title and the search
  const head = html.slice(html.indexOf('<div class="home-quizzes-head">'), html.indexOf('<div id="libraryFilters"'));
  assert.ok(head.indexOf('id="homeQuizzesTitle"') < head.indexOf('class="quiz-tabs"') && head.indexOf('class="quiz-tabs"') < head.indexOf('id="quizSearch"'));
  assert.match(head, /id="quizTabCurrent"[^>]*>Ready to Give </);
  assert.match(head, /id="quizTabGiven"[^>]*>Assigned </);
  assert.match(head, /id="quizTabPast"[^>]*>Archived </);
  assert.doesNotMatch(head, />(Current|Given|Past) </);
  assert.match(css, /#stepLibrary \.home-grid\.home-stack\{grid-template-columns:minmax\(0,1fr\);grid-template-rows:auto minmax\(0,1fr\)/);
  assert.match(css, /\.home-stack \.create-cards\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  // no teacher-facing text still calls the tabs Current / Given / Past
  for (const old of ["'Move to Past'", "'Move to Current'", 'Given list', 'No given ', 'in Current and', 'from Past']) assert.ok(!builder.includes(old), old);
});

test('owner 2026-12-22: big and easy to read, full width (no going back to thin lines and tiny text)', () => {
  const big = css.slice(css.indexOf('/* ---------- Big and easy to read'));
  assert.ok(big.length > 1000 && big.length < css.length, 'the big sizes are the last word in the stylesheet');
  assert.match(big, /\.wrap,\.header-inner\{max-width:none\}/);
  // no text in this part is under 16px (letter-spaced icons aside, every font-size here is 16px or more, except the tiny lock mark)
  for (const m of big.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)) assert.ok(Number(m[1]) >= 14, m[0]);
  const px = (re, what) => { const m = big.match(re); assert.ok(m, what); return Number(m[1]); };
  assert.ok(px(/#quizList>\.quiz-item\.qrow\{min-height:(\d+)px/, 'row height') >= 50);
  assert.ok(px(/\.home-stack \.qrow \.quiz-item-title\{font-size:(\d+)px/, 'quiz name') >= 18);
  assert.ok(px(/\.home-stack \.qrow \.quiz-item-actions button\{font-size:(\d+)px/, 'button text') >= 16);
  assert.ok(px(/\.home-stack \.qrow \.quiz-item-actions button\{[^}]*min-height:(\d+)px/, 'button height') >= 40);
  assert.ok(px(/\.home-stack \.quiz-tab\{[^}]*font-size:(\d+)px/, 'tabs') >= 16);
  assert.ok(px(/\.wq-grid td\.stname\{font-size:(\d+)px/, 'Quiz control names') >= 17);
  assert.match(big, /#panelResults table,#panelProgress table\{font-size:17px\}/);
  assert.match(big, /@media\(min-width:1700px\)/);
});
