'use strict';
// Owner, 23 Dec 2026: a shared screen popped up over the boys' games. On a game or an activity the lesson opens small in its own
// column, his choice is remembered for the lesson, and the teacher can open it large for everyone.
// The real-browser proof is e2e-staging/lesson-small-on-activities.spec.ts.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'class-pointer-prototype', f), 'utf8');
const src = read('activity-share.js'), room = read('classroom.js');
const cover = new RegExp(/const COVER_PAGES=\/(.*)\/;/.exec(src)[1]);

function view(activityPage, store, target = 'room1') {
  const code = src.slice(src.indexOf('    function savedView()'), src.indexOf('    function applyView()'));
  const sessionStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  return new Function('sessionStorage', 'VIEW_KEY', 'presentationView', 'activityPage', 'presenceTarget', code + ';return {savedView,saveView,wantedView};')(sessionStorage, 'k', false, activityPage, target);
}

test('games and activities start small; home, lists and Class Pointer pages still open large', () => {
  for (const p of ['multiplayer/playground.html', 'multiplayer/ice.html', 'multiplayer/game.html', 'class-activities/view.html', 'shorashim/revamp/', 'chazara-cycle/', 'game-show/player.html', 'labs/view.html']) assert.equal(cover.test(p), false, p);
  for (const p of ['', 'index.html', 'multiplayer/', 'multiplayer/index.html', 'class-activities/', 'student-rewards/student.html', 'class-pointer-prototype/student-view.html']) assert.equal(cover.test(p), true, p);
  assert.equal(view(true, {}).wantedView(), 'small');
  assert.equal(view(false, {}).wantedView(), 'big');
});
test('his choice is remembered on every page of this lesson, and a new lesson starts fresh', () => {
  const store = {};
  view(true, store).saveView({ view: 'hidden' });
  assert.equal(view(true, store).wantedView(), 'hidden');
  assert.equal(view(false, store).wantedView(), 'hidden');
  assert.equal(view(true, store, 'room2').wantedView(), 'small');
});
test('Show large to everyone is sent with its own number and starts again at 0 for a new share', () => {
  assert.match(room, /activityLarge\+\+;/);
  assert.match(room, /if\(stream\)\{activityPresentationId=crypto\.randomUUID\(\);activityLarge=0\}/);
  assert.match(room, /active:true,large:activityLarge\}/);
  assert.match(src, /savedView\(\)\.large!==lessonId\+':'\+message\.large/);
  assert.match(read('classroom-annotate.js'), /showLessonLarge/);
});

// Staging, 23 Dec 2026: the "Report a bug" button chose the empty part of the lesson column and sat hidden underneath it.
test('the small lesson is marked as a place the Report a bug button must keep clear of', () => {
  const js = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'class-pointer-prototype', 'activity-share.js'), 'utf8');
  assert.match(js, /lessonOverlay\.toggleAttribute\('data-bug-avoid',on\)/);
  assert.match(js, /el\.id==='b3-report-bug-root'\)continue/);
});

// 23 Dec 2026: in the top bar this button pushed "Stop sharing my screen" onto a second line at 1366 wide. It lives in the bottom bar.
test('Show large to everyone is in the bottom bar, only while a lesson reaches the boys', () => {
  const read = f => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'class-pointer-prototype', f), 'utf8');
  assert.match(read('classroom-annotate.js'), /id:'quick-large'[^\n]*hidden:!window\.ClassPointerBridge\?\.lessonReachesStudents\?\.\(\)/);
  assert.doesNotMatch(read('teacher-dashboard.js'), /Show large to everyone/);
});
