'use strict';
// Reading a school's "Syncs to Nigri" setting gives a regular teacher the Quiz Center button and nothing else. The separate Sync to Nigri
// pages stay closed to him, as they were while the setting could not be read. Runs the real gate with each page's own script tag.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const Scope = require('../school-scope.js');
const W = 'b3Games/workspaces/b3-2026/';
const DATA = { [W + 'teachers/t1']: { active: true, inviteId: 'i1' }, [W + 'teacherInvites/i1']: { email: 'fictional.teacher@example.test', active: true, schoolId: 'nigri_school', claimedUid: 't1' }, [W + 'schools/nigri_school/syncsToNigri']: true };
const PEOPLE = { teacher: { uid: 't1', email: 'fictional.teacher@example.test', emailVerified: true }, owner: { uid: 'o1', email: Scope.OWNER_EMAIL, emailVerified: true } };
const PAGES = ['sync-to-nigri/index.html', 'sync-to-nigri/weekly-marks.html', 'sync-to-nigri/chossid-lamdan.html', 'sync-to-nigri/classtime.html', 'chossid-lamdan.html', 'weekly-quiz/chossid-lamdan.html', 'weekly-quiz/B3SchoolMarksBridge.html'];

async function open(page, who) {
  const tag = read(page).match(/<script src="[^"]*nigri-school-gate\.js[^"]*"([^>]*)>/); assert.ok(tag, page);
  const dataset = { mode: /data-mode="panel"/.test(tag[1]) ? 'panel' : undefined, ownerOnly: /data-owner-only="1"/.test(tag[1]) ? '1' : undefined };
  const classes = new Set(), boxes = {}, said = [];
  const el = () => ({ dataset: {}, appendChild(c) { if (c.textContent) said.push(c.textContent); }, remove() { delete boxes.fttNigriGate; }, set id(v) { boxes[v] = this; } });
  const db = { ref: p => ({ once: async () => { if (/\/schools(\/[^/]+)?$|^b3Games\/admins/.test(p)) throw new Error('denied'); return { val: () => DATA[p] ?? null }; } }) };
  const app = { auth: () => ({ onAuthStateChanged: fn => fn(PEOPLE[who]) }), database: () => db }, firebase = { initializeApp() {}, auth() {}, database() {}, apps: [app], app: () => app };
  const document = { readyState: 'complete', currentScript: { src: 'https://sols.tools/sync-to-nigri/nigri-school-gate.js', dataset }, head: el(), body: { prepend() {} }, documentElement: { classList: { add: c => classes.add(c), remove: c => classes.delete(c) } },
    createElement: el, getElementById: id => boxes[id] || null, querySelector: () => null, addEventListener() {} };
  const window = { firebase, B3SchoolScope: Scope, B3_FIREBASE_CONFIG: {} };
  vm.runInNewContext(read('sync-to-nigri/nigri-school-gate.js'), { window, document, location: { href: 'https://sols.tools/' + page }, URL, Promise, setTimeout, console });
  const r = await window.B3NigriGate.ready;
  return { allowed: r.allowed, reason: r.reason, locked: classes.has('ftt-nigri-locked'), said: said.join(' ') };
}
test('a teacher of a Nigri school: the Quiz Center check says yes, every separate Nigri page stays closed', async () => {
  assert.deepEqual(await open('weekly-quiz/teacher.html', 'teacher'), { allowed: true, reason: 'ok', locked: false, said: '' });
  for (const page of PAGES) {
    const r = await open(page, 'teacher');
    assert.deepEqual([r.allowed, r.reason, r.locked], [false, 'owner-only', true], page);
    assert.match(r.said, /from the Quiz Center/, page);
  }
});
test('the owner still opens all of them', async () => {
  for (const page of [...PAGES, 'weekly-quiz/teacher.html']) { const r = await open(page, 'owner'); assert.deepEqual([r.allowed, r.reason, r.locked], [true, 'owner', false], page); }
});
