'use strict';
// Attendance (sync-to-nigri/index.html) uses the shared Nigri list, not a list of its own. Only boys whose Nigri number was checked in the
// sync service are sent; anyone else is marked and left out (the service stops the whole class at a name it has no number for).
// Nothing here calls Nigri: the send is caught by a stand-in.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const html = read('sync-to-nigri/index.html'), NM = require('../sync-to-nigri/nigri-name-match.js');
const shared = () => { const w = {}; vm.runInNewContext(read('record_pesukim/weekly-nigri-roster.js'), { window: w }); return JSON.parse(JSON.stringify(w.WEEKLY_NIGRI_ROSTER)); };
const cut = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return html.slice(a, b); };

// The page's own code for the lists, the rows and the send, with stand-ins for the screen and for Nigri.
function page({ W = shared(), value = 'B3 ET', classes = [], draft = null, fields = ['davening', 'class1'], store = {}, again = false, during = null } = {}) {
  const sent = [], el = () => ({ textContent: '', className: '', disabled: false, on: {}, addEventListener(t, f) { this.on[t] = f; } });
  const box = { sent, classSelect: { value }, dateInput: { value: '2026-12-24' }, statusEl: el(), syncBtn: el(), attendanceAllowed: true, attendanceOwner: true, API_KEY: 'test-key',
    PERIOD_KEYS: ['davening', 'class1', 'class2', 'class3'], STATUS_OPTIONS: ['present', 'absent', 'excused', 'late'].map(v => ({ value: v })),
    dp: { teacherClasses: classes, ready: false }, getSelectedSyncFields: () => fields, updateButtons() {}, drawRows() {}, asked: [], confirm: q => { box.asked.push(q); return again; },
    localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    window: { WEEKLY_NIGRI_ROSTER: W, NigriAuth: { nigriClass: n => { const m = /b3[_ ](et|wt)/i.exec(n) || /^(et|wt)$/i.exec(n); return m ? 'B3 ' + m[1].toUpperCase() : n; },
      request: async (p, o) => { sent.push({ path: p, body: JSON.parse(o.body) }); if (during) during(box); return { response: { ok: true, json: async () => ({ status: 'success', detail: ['ok'] }) } }; } } } };
  vm.createContext(box);
  vm.runInContext(cut('const NIGRI_LIST =', 'const classSelect =') + 'let rows = [];' + cut('const DRAFTS_KEY =', 'function todayStr()') + cut('function nigriRoster()', "// A teacher's own Student Rewards classes") + cut('function makeRows(', 'function getSelectedSyncFields')
    + cut('syncBtn.addEventListener("click"', '// --- Daily Points (Student Rewards)'), box);
  box.draft = draft || JSON.parse(store.syncToNigriDrafts || '{}')[value + '__2026-12-24'] || null; vm.runInContext('rows = makeRows(nigriRoster() || [], draft)', box);
  const j = x => JSON.parse(JSON.stringify(x));
  return { names: () => j(vm.runInContext('rows.map(r => r.name)', box)), rows: () => j(vm.runInContext('rows', box)), send: () => box.syncBtn.on.click(), sent, status: box.statusEl, box, left: () => vm.runInContext('notSentText()', box), set: (i, k, v) => vm.runInContext('rows[' + i + '].att.' + k + ' = "' + v + '"; rows[' + i + '].changedAt = Date.now(); saveCurrentDraft()', box) };
}
const pm = id => ({ value: 'x', classes: [{ id: 'x', b3ClassId: id, name: id }] });

test('the page has no names of its own; morning ET / WT are the shared lists, in the same order', () => {
  const W = shared(), block = cut('const ROSTERS = {', 'const classSelect =');
  for (const n of Object.values(W.names)) assert.ok(!html.includes(n), 'no typed-in name in the page');
  assert.match(block, /NIGRI_LIST\.rosters\.wt/); assert.match(block, /NIGRI_LIST\.rosters\.et/);
  assert.deepEqual(page().names(), W.rosters.et.map(i => W.names[i]));
  assert.deepEqual(page({ value: 'B3 WT' }).names(), W.rosters.wt.map(i => W.names[i]));
  assert.equal(page().names().length, 12); assert.equal(page({ value: 'B3 WT' }).names().length, 6);
});

test('the boy on both lists is in ET morning and afternoon; the afternoon-only boy is never in the morning', () => {
  const W = shared(), both = W.names.sholom_levertov, only = W.names.nissan_eber;
  assert.ok(page().names().includes(both)); assert.ok(!page().names().includes(only));
  const after = page(pm('b3_et_afternoon')).names();
  assert.ok(after.includes(both)); assert.ok(after.includes(only)); assert.equal(after.length, 13);
  assert.deepEqual(page(pm('b3_wt_afternoon')).names(), page({ value: 'B3 WT' }).names());
});

test('morning: every boy is sent under his exact Nigri name, once, to B3 ET / B3 WT', async () => {
  for (const [value, id] of [['B3 ET', 'et'], ['B3 WT', 'wt']]) {
    const W = shared(), p = page({ value }); await p.send();
    assert.equal(p.sent.length, 1); assert.equal(p.sent[0].path, '/sync-points'); assert.equal(p.sent[0].body.class_section, value);
    assert.deepEqual(p.sent[0].body.students.map(s => s.name), W.rosters[id].map(i => W.names[i]));
    assert.deepEqual(Object.keys(p.sent[0].body.students[0].attendance), ['davening', 'class1'], 'only the ticked periods');
    assert.doesNotMatch(p.status.textContent, /Not sent/);
  }
});

test('a boy with no confirmed number is left out and named on the screen; the rest of the class still goes', async () => {
  const W = shared(), p = page(pm('b3_et_afternoon')); await p.send();
  assert.equal(p.sent[0].body.class_section, 'B3 ET'); assert.equal(p.sent[0].body.students.length, 12);
  assert.ok(!JSON.stringify(p.sent).includes(W.names.nissan_eber));
  assert.match(p.status.textContent, new RegExp('Not sent \\(no confirmed Nigri number\\): ' + W.names.nissan_eber));
  assert.match(html, /NIGRI_READY\.has\(r\.name\) \? "" : `<small class="warn no-nigri-number">/);
});

test('adding a boy to a list does not make his number confirmed, and a class with none confirmed sends nothing', async () => {
  const W = { rosters: { et: ['a', 'b'], wt: ['b'] }, names: { a: 'One Test', b: 'Two Test' }, attendanceReady: ['a'] };
  const p = page({ W }); await p.send();
  assert.deepEqual(p.sent[0].body.students.map(s => s.name), ['One Test']); assert.match(p.status.textContent, /Two Test/);
  const none = page({ W, value: 'B3 WT' }); await none.send();
  assert.equal(none.sent.length, 0); assert.match(none.status.textContent, /Nothing was sent/);
  const missing = page({ W: null }); await missing.send();
  assert.equal(missing.sent.length, 0); assert.match(missing.status.textContent, /did not load/);
});

test('the confirmed list is exactly the 18 morning boys checked in the service; the afternoon-only boy is not on it', () => {
  const W = shared();
  assert.deepEqual(W.attendanceReady.slice().sort(), [...W.rosters.et, ...W.rosters.wt].sort());
  assert.equal(new Set(W.attendanceReady).size, 18); assert.ok(!W.attendanceReady.includes('nissan_eber'));
  const names = W.attendanceReady.map(i => W.names[i]); assert.equal(new Set(names).size, 18); assert.ok(names.every(Boolean));
});

test('a saved draft from before keeps every boy it had; the boy new to the list starts as Present', () => {
  const W = shared(), first = W.names[W.rosters.et[0]], added = W.names.sholom_levertov;
  const draft = { savedAt: 5, students: { [first]: { attendance: { davening: 'late', class1: 'absent', class2: 'excused', class3: 'present' }, lateMinutes: { davening: '7' }, ratings: { Davening: 'Fair' }, changedAt: 5 } } };
  const rows = page({ draft }).rows(), a = rows.find(r => r.name === first), b = rows.find(r => r.name === added);
  assert.deepEqual(a.att, { davening: 'late', class1: 'absent', class2: 'excused', class3: 'present' }); assert.equal(a.late.davening, '7'); assert.deepEqual(a.draftRating, { Davening: 'Fair' });
  assert.deepEqual(Object.values(b.att), ['present', 'present', 'present', 'present']);
});

test('names on the list match the right Student Rewards boy, never a different boy with the same last name', () => {
  const W = shared(), added = W.names.sholom_levertov;
  const [ok] = NM.resolve([added], [{ id: 's1', name: 'Sholom Levertov' }, { id: 's2', name: 'Levi Levertov' }], {});
  assert.equal(ok.studentId, 's1');
  const [other] = NM.resolve([added], [{ id: 's2', name: 'Levi Levertov' }], {});
  assert.notEqual(other.studentId, 's2');
});

test('staging gets fictional names for both the class list and the confirmed list', () => {
  const src = read('staging/prepare-site.cjs');
  assert.match(html, /const ROSTERS\s*=\s*\{[\s\S]*?\n\};/); assert.match(html, /const NIGRI_READY\s*=\s*new Set\([^\n]*\);/);
  assert.match(src, /const NIGRI_READY=new Set\(\["Test Student A1"/);
});

// ---- a boy left out of a send stays "not sent", and nobody else is sent twice ----
const small = ready => ({ rosters: { et: ['a', 'b', 'c'], wt: ['c'] }, names: { a: 'One Test', b: 'Two Test', c: 'Three Test' }, attendanceReady: ready });
const namesOf = body => body.students.map(s => s.name);

test('after a refresh the left-out boy is still not sent; once his number is confirmed only he goes', async () => {
  const store = {}, first = page({ W: small(['a', 'b']), store }); await first.send();
  assert.deepEqual(namesOf(first.sent[0].body), ['One Test', 'Two Test']);
  const reload = page({ W: small(['a', 'b']), store });
  assert.deepEqual(reload.rows().map(r => r.nigriLeft), [false, false, true]);
  assert.match(reload.left(), /Not sent to Nigri yet: Three Test\./); assert.doesNotMatch(reload.left(), /can be sent now/);
  const confirmed = page({ W: small(['a', 'b', 'c']), store });
  assert.match(confirmed.left(), /Three Test can be sent now/);
  await confirmed.send();
  assert.equal(confirmed.sent.length, 1); assert.deepEqual(namesOf(confirmed.sent[0].body), ['Three Test']);
  assert.match(confirmed.status.textContent, /Three Test only; the others were already sent/);
  const after = page({ W: small(['a', 'b', 'c']), store });
  assert.equal(after.left(), ''); assert.deepEqual(after.rows().map(r => r.nigriLeft), [false, false, false]);
});

test('sending again with nothing new asks first; No sends nothing, Yes sends everyone', async () => {
  const store = {}, W = small(['a', 'b']); await page({ W, store }).send();
  const no = page({ W, store }); await no.send();
  assert.equal(no.sent.length, 0); assert.equal(no.box.asked.length, 1); assert.match(no.status.textContent, /Nothing was sent again/);
  const yes = page({ W, store, again: true }); await yes.send(); assert.deepEqual(namesOf(yes.sent[0].body), ['One Test', 'Two Test']);
});

test('a changed boy goes again, and a period not sent before goes for everyone', async () => {
  const store = {}, W = small(['a', 'b']); await page({ W, store }).send();
  const p = page({ W, store }); p.set(1, 'class1', 'absent'); await p.send();
  assert.deepEqual(namesOf(p.sent[0].body), ['Two Test']); assert.deepEqual(p.sent[0].body.students[0].attendance, { davening: 'present', class1: 'absent' });
  const next = page({ W, store, fields: ['class2'] }); await next.send(); assert.deepEqual(namesOf(next.sent[0].body), ['One Test', 'Two Test']);
});

test('a send that failed marks nobody as sent, so the retry sends everyone', async () => {
  const store = {}, W = small(['a', 'b']), bad = page({ W, store });
  bad.box.window.NigriAuth.request = async () => ({ response: { ok: false, json: async () => ({ status: 'error' }) } }); await bad.send();
  assert.match(bad.status.textContent, /Sync failed/);
  const p = page({ W, store }); assert.equal(p.left(), ''); await p.send(); assert.deepEqual(namesOf(p.sent[0].body), ['One Test', 'Two Test']);
});

test('changing class, or a boy, while Nigri is saving keeps the right record', async () => {
  const store = {}, W = small(['a', 'b']);
  const moved = page({ W, store, during: box => { box.classSelect.value = 'B3 WT'; vm.runInContext("rows = makeRows(['Three Test'], null)", box); } }); await moved.send();
  const drafts = JSON.parse(store.syncToNigriDrafts);
  assert.equal(drafts['B3 WT__2026-12-24'], undefined, 'the other class is not marked');
  assert.deepEqual(Object.values(drafts['B3 ET__2026-12-24'].students).map(s => [Object.keys(s.nigriSent).length, s.nigriLeft]), [[2, false], [2, false], [0, true]]);
  const store2 = {}, edited = page({ W, store: store2, during: box => vm.runInContext("rows[0].att.class1 = 'late'", box) }); await edited.send();
  const p = page({ W, store: store2 }); await p.send(); assert.deepEqual(namesOf(p.sent[0].body), ['One Test'], 'the change made meanwhile is still unsent');
});

test('a draft from before this change has no record per boy, so the first send still sends everyone', async () => {
  const draft = { savedAt: 5, syncedAt: 9, students: { 'One Test': { attendance: { davening: 'absent' }, changedAt: 5 } } };
  const p = page({ W: small(['a', 'b']), draft }); await p.send(); assert.deepEqual(namesOf(p.sent[0].body), ['One Test', 'Two Test']);
});
