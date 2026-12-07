'use strict';
// Regression (Mon Dec 7): the owner in Teacher view (and any teacher assigned B3 ET / B3 WT) opening
// weekly-quiz/teacher.html?class=et got "No class is assigned to your teacher account". The page filtered
// et/wt out of every teacher's classes. Now a teacher assigned that class opens it; others still go to theirs.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'weekly-quiz', 'teacher.html'), 'utf8');
const i = html.indexOf('let wqTeacherPicking'), j = html.indexOf('if(CLASS_SPACE){', i);
assert.ok(i > 0 && j > i);
const block = html.slice(i, j);

async function run(wqClass, access) {
  const el = () => ({ style: {}, textContent: '', classList: { remove() {}, add() {} } });
  const els = {}; const getEl = id => els[id] || (els[id] = el());
  let cb, chosen = null, replaced = null, attached = 0;
  const ctx = {
    WQ_CLASS: wqClass, CLASS_SPACE: false, window: {}, document: { getElementById: getEl },
    location: { pathname: '/weekly-quiz/teacher.html', replace: u => { replaced = u; } }, db: { ref: () => ({ once: async () => ({ val: () => 'Name' }) }) },
    attachQuizListeners: () => { attached++; }, fillLiveClassSelect() {}, encodeURIComponent,
  };
  ctx.window = ctx;
  ctx.B3SiteSettings = { signInWithGoogle: async () => {}, getActingStudent: () => null, onAuthStateChanged: f => { cb = f; } };
  ctx.B3ClassGate = { choose: async o => { chosen = o; return o.ids[0]; }, requireInUrl: async () => {} };
  vm.createContext(ctx); vm.runInContext(block, ctx);
  cb({ uid: 'u' }, true, access);
  await new Promise(r => setTimeout(r, 20));
  return { unlocked: attached > 0, overlayHidden: getEl('lockOverlay').style.display === 'none', error: getEl('lockError').textContent, chosen, replaced };
}

test('owner in Teacher view (teaches et + wt) opens ?class=et with no sign-in message', async () => {
  const r = await run('et', { role: 'teacher', ownerTeacherView: true, classIds: ['et', 'wt'] });
  assert.ok(r.unlocked && r.overlayHidden); assert.doesNotMatch(r.error, /No class is assigned/);
});
test('a B3 teacher assigned only wt opens ?class=wt, but ?class=et is not theirs', async () => {
  const a = await run('wt', { role: 'teacher', classIds: ['wt'] });
  assert.ok(a.unlocked && a.overlayHidden);
  const b = await run('et', { role: 'teacher', classIds: ['wt'] });
  assert.ok(!b.unlocked); assert.deepEqual(b.chosen.ids, ['wt']);
});
test('a B3 teacher with no class in the link is sent to their class (et/wt now count)', async () => {
  const r = await run('', { role: 'teacher', classIds: ['et'] });
  assert.ok(!r.unlocked); assert.deepEqual(r.chosen.ids, ['et']); assert.equal(r.replaced, '/weekly-quiz/teacher.html?class=et');
});
test('a non-B3 teacher never gets the shared B3 quiz, even with ?class=et', async () => {
  const r = await run('et', { role: 'teacher', classIds: ['b5_et_morning'] });
  assert.ok(!r.unlocked && !r.overlayHidden); assert.deepEqual(r.chosen.ids, ['b5_et_morning']);
  assert.equal(r.replaced, '/weekly-quiz/teacher.html?class=b5_et_morning');
});
test('the real owner (admin) still opens ?class=et', async () => {
  const r = await run('et', { role: 'admin', classIds: ['*'] });
  assert.ok(r.unlocked && r.overlayHidden);
});
