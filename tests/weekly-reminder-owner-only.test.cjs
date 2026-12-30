'use strict';
// Teacher Home's "Weekly marks ready to send" opens the separate Sync to Nigri page, so only the owner may see it (owner, 29 Dec 2026).
// Regular teachers send marks from the Quiz Center. Runs the page's own function with a school check that says yes to everyone.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../teacher-home.html'), 'utf8');
const View = require('../owner-teacher-view.js');
const part = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return html.slice(a, b); };
const CODE = part('function isOwnerUser(user)', '\n') + '\n' + part('function nyToday()', 'function showPreviewBanner(');

async function shown(user, { preview = false, staging = false, classId = 'et' } = {}) {
  const els = {}, asked = [];
  const q = id => els[id] || (els[id] = { hidden: true, textContent: '', innerHTML: '', value: classId, classList: { add() { els[id].hidden = true; }, remove() { els[id].hidden = false; } } });
  const snap = { exists: () => true, val: () => ({ active: true }) };
  const window = { B3OwnerTeacherView: View, B3SchoolScope: { checkNigri: async () => { asked.push('school'); return { allowed: true, reason: 'ok' }; } }, B3_STAGING_FEATURES: staging ? { nigriSync: false } : undefined };
  const box = { window, B3OwnerTeacherView: View, q, previewActive: preview, WS: 'b3-2026', ui: null, location: {}, localStorage: { getItem: () => null, setItem() {} },
    db: { ref: p => { asked.push(p); return { once: async () => ({ val: () => null }) }; } }, Intl, Date, Math, encodeURIComponent };
  vm.createContext(box); vm.runInContext(CODE, box);
  await box.weeklyMarksReminder(user, [classId], [snap]);
  return { visible: !q('weeklyMarksNote').hidden && /Weekly marks ready to send/.test(q('weeklyMarksNote').innerHTML), asked };
}
const owner = { uid: 'own', email: View.OWNER_EMAIL, emailVerified: true };
const teacher = { uid: 't1', email: 'fictional.teacher@example.test', emailVerified: true };

test('the owner still gets the weekly marks reminder', async () => {
  for (const classId of ['et', 'wt']) assert.equal((await shown(owner, { classId })).visible, true, classId);
});
test('a regular teacher never gets it, even when the school check says yes, and nothing is read for it', async () => {
  for (const classId of ['et', 'wt']) for (const staging of [false, true]) assert.deepEqual(await shown(teacher, { classId, staging }), { visible: false, asked: [] }, classId);
});
test('not in a read-only preview, not signed in, not with an unverified owner address', async () => {
  assert.equal((await shown(owner, { preview: true })).visible, false);
  assert.equal((await shown(null)).visible, false);
  assert.equal((await shown({ ...owner, emailVerified: false })).visible, false);
});
