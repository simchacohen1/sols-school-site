'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pages = [
  "index.html",
  "chavrusa/index.html",
  "chazara/index.html",
  "class-gallery/index.html",
  "davening_student_app_et/index.html",
  "davening_student_app_wt/index.html",
  "game-show/player.html",
  "gematria/index.html",
  "rashi-letters/student.html",
  "record_pesukim/student.html",
  "sefer-hamitzvos/index.html",
  "shorashim/index.html",
  "student-rewards/student.html",
  "weekly-quiz/index.html",
  "yiddish/index.html"
];
const root = path.join(__dirname, '..');

test('all student tools load the corrected activity screen-sharing script without stale caches', () => {
  for (const page of pages) {
    const html = fs.readFileSync(path.join(root, page), 'utf8');
    const refs = html.match(/activity-share[.]js[?]v=[^"']+/g) || [];
    assert.equal(refs.length, 1, page + ' must include exactly one activity-share script');
    assert.match(refs[0], /^activity-share[.]js[?]v=\d{8}-\w+$/, page + ' must use a dated release version');
  }
});

test('the classroom loads the updated PeerJS reconnection handling', () => {
  const html = fs.readFileSync(path.join(root, 'class-pointer-prototype/classroom.html'), 'utf8');
  assert.match(html, /classroom[.]js[?]v=\d{8}-\w+/);
  // The teacher's screen tiles and the "student stopped" message changed with the sharing tab (#700).
  assert.match(html, /activity-screen-teacher[.]js[?]v=20261120-sharetab3/);
  assert.match(html, /student-boards[.]js[?]v=\d{8}-\w+/);
});
test('student pages refresh the shared gate for locked-classroom presentation controls',()=>{
  for(const page of [...pages,'halacha/index.html','class-pointer-prototype/student-view.html']) {
    const html=fs.readFileSync(path.join(root,page),'utf8');
    if(html.includes('game-gate.js'))assert.match(html,/game-gate\.js\?v=20261126-gate-streams1/,page);
  }
});

test('the scripts students load through activity-share.js carry the same version as the teacher classroom, so they change together', () => {
  const share = fs.readFileSync(path.join(root, 'class-pointer-prototype/activity-share.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'class-pointer-prototype/classroom.html'), 'utf8');
  for (const name of ['annotation-toolbar.js', 'student-boards.js', 'student-boards.css', 'saved-work.js']) {
    const pattern = name.replace('.', '[.]') + '[?]v=([\\w-]+)';
    const inShare = new Set([...share.matchAll(new RegExp(pattern, 'g'))].map(m => m[1]));
    assert.deepEqual([...inShare], [html.match(new RegExp(pattern))[1]], name);
  }
  const loaders = new Set(pages.map(page => fs.readFileSync(path.join(root, page), 'utf8').match(/activity-share[.]js[?]v=([\w-]+)/)[1]));
  assert.equal(loaders.size, 1, 'every student page loads the same activity-share.js');
});
