'use strict';
// Issue 1640: a finished part stays on the computer until it is saved online. Browser proof: e2e-staging/posuk-parts-interrupted.spec.ts.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const Keep = require('../record_pesukim/posuk-parts-keep.js');
const page = fs.readFileSync(path.join(__dirname, '../record_pesukim/student.html'), 'utf8').replace(/\r\n/g, '\n');
const cut = (from, to) => { const i = page.indexOf(from), j = page.indexOf(to, i); assert.ok(i >= 0 && j > i, from); return page.slice(i, j); };

// Just enough of a browser's IndexedDB: one store, every change done when the transaction completes.
function fakeIdb() {
  const rows = new Map(), later = fn => setImmediate(fn);
  const ask = value => { const q = {}; later(() => { q.result = value(); q.onsuccess && q.onsuccess(); }); return q; };
  const store = {
    put: v => ask(() => { rows.set(v.id, v); }), get: id => ask(() => rows.get(id)), delete: id => { rows.delete(id); },
    openCursor() { const all = [...rows.values()]; let n = 0; const q = {}; const step = () => { const v = all[n++]; q.result = v ? { value: v, delete: () => rows.delete(v.id), continue: () => later(step) } : null; q.onsuccess(); }; later(step); return q; },
  };
  const db = { createObjectStore() {}, transaction() { const tx = { objectStore: () => store }; setTimeout(() => tx.oncomplete(), 30); return tx; } };
  return { rows, open() { const q = {}; later(() => { q.result = db; q.onupgradeneeded && q.onupgradeneeded(); q.onsuccess(); }); return q; } };
}
const blob = t => ({ arrayBuffer: async () => Buffer.from(t) });
const part = (studentId, n, at, more = {}) => ({ studentId, key: 'K', level: 'small', part: n, texts: ['a', 'b', 'c'], mime: 'audio/webm', durationMs: 900, at, blob: blob(studentId + n + '@' + at), ...more });

test('kept parts come back only to the same boy and the same posuk', async () => {
  const k = Keep.create(fakeIdb(), () => 1000);
  assert.equal(await k.keep(part('boy1', 0, 1)), true); await k.keep(part('boy1', 1, 2)); await k.keep(part('boy1', 0, 3, { key: 'other' }));
  assert.deepEqual((await k.list('boy1', 'K')).map(v => v.part), [1, 0]);
  assert.deepEqual(await k.list('boy2', 'K'), []);
});
test('saved online = removed here; a newer recording of the same part is never removed with it', async () => {
  const k = Keep.create(fakeIdb(), () => 1000);
  await k.keep(part('boy1', 0, 1)); k.keep(part('boy1', 0, 5));
  await k.remove(part('boy1', 0), 1);
  assert.equal((await k.list('boy1', 'K'))[0].at, 5);
  await k.remove(part('boy1', 0), 5);
  assert.deepEqual(await k.list('boy1', 'K'), []);
});
test('going back to the whole posuk clears that level only; sending clears all; after 7 days nothing is left of anybody', async () => {
  const idb = fakeIdb(); let time = 1000; const k = Keep.create(idb, () => time);
  await k.keep(part('boy1', 0, 1)); await k.keep(part('boy1', 0, 1, { level: '' })); await k.keep(part('boy2', 0, 1));
  await k.clear('boy1', 'K', 'small'); assert.deepEqual((await k.list('boy1', 'K')).map(v => v.level), ['']);
  await k.clear('boy1', 'K'); assert.deepEqual(await k.list('boy1', 'K'), []); assert.equal(idb.rows.size, 1);
  time = Keep.MAX_AGE + 5; await k.list('boy1', 'K'); assert.equal(idb.rows.size, 0);
});
test('a computer that cannot keep anything: recording goes on, it only says not kept', async () => {
  const k = Keep.create(null), warn = console.warn; console.warn = () => {};
  try { assert.equal(await k.keep(part('boy1', 0, 1)), false); assert.deepEqual(await k.list('boy1', 'K'), []); await k.remove(part('boy1', 0), 1); } finally { console.warn = warn; }
});
test('which kept parts are used: newer than what is saved online, same text, not from before he sent it', () => {
  const k = (n, at, more) => ({ part: n, at, level: 'small', texts: ['a', 'b', 'c'], ...more }), used = r => r && Object.keys(r.parts).map(Number);
  assert.deepEqual(used(Keep.choose([k(1, 9), k(0, 5)], 'a b c', null, 0)), [0, 1]);
  const open = { level: 'small', texts: ['a', 'b', 'c'], recs: [{ at: 7, saved: true }, { at: 3, saved: true }, { blob: {}, at: 1 }] };
  assert.deepEqual(used(Keep.choose([k(0, 5), k(1, 5), k(2, 5)], 'a b c', open, 0)), [1], 'part 1 was saved later elsewhere, part 3 was just recorded');
  assert.equal(Keep.choose([k(0, 5)], 'a b c', null, 6), null, 'he already sent this posuk');
  assert.equal(Keep.choose([k(0, 5)], 'x y z', null, 0), null);
  assert.equal(Keep.choose([k(0, 5, { level: '' })], 'a b c', open, 0), null, 'another level never mixes in');
});

function saver({ refuseFirst = false, failPut = 0 } = {}) {
  const log = []; let refused = !refuseFirst, fails = failPut;
  const ref = p => ({ key: 'd', push: () => ref(p + '/d'), child: c => ref(p + '/' + c), set: async v => { if (!refused) { refused = true; throw new Error('refused'); } log.push(['set', p, v]); } });
  const env = { teacherPreview: false, studentId: 'boy', db: { ref }, storage: { ref: p => ({ put: async () => { if (fails-- > 0) throw new Error('offline'); log.push(['put', p]); }, delete: async () => { log.push(['delete', p]); } }) },
    PartsKeep: { remove: (r, at) => { log.push(['unkeep', r.part, at]); } }, drawSplitRow() {}, updateCombinedUnsent() {}, console: { warn() {} } };
  const vars = 'let splitRecs=[{blob:{},ext:"webm",at:1},{blob:{},ext:"webm",at:2}],splitKey="K",splitLevel="small",splitTexts=["a","b"],splitDraft=null,splitDraftPromise=null,splitOn=true,combinedBusy=false,currentSefer="",currentParshaName="",currentPerekNum=1,currentPosukNum=1,currentPosukEndNum=0,currentIsRange=false,currentPosukText="a b";';
  const code = vars + cut('function ensureSplitDraft(', '// If that file did not load') + cut('function keptPart(', 'function keepSplitPart(') + cut('function saveSplitPart(', 'setInterval(saveWaitingParts') + ';return {save:saveSplitPart,again:saveWaitingParts,recs:()=>splitRecs,leave:()=>{splitKey="other"}};';
  return { log, ...new Function(...Object.keys(env), code)(...Object.values(env)) };
}
const settle = () => new Promise(r => setTimeout(r, 20));
test('the kept copy goes only after the part is saved online', async () => {
  const s = saver(); await s.save(0, 'K');
  assert.deepEqual(s.log.map(l => l[0]), ['set', 'put', 'set', 'unkeep']); assert.equal(s.recs()[0].saved, true);
});
test('no internet: the copy stays, and it is tried again by itself', async () => {
  const s = saver({ failPut: 1 }); await s.save(0, 'K');
  assert.equal(s.recs()[0].saveFailed, true); assert.ok(!s.log.some(l => l[0] === 'unkeep'));
  s.again(); await settle(); assert.equal(s.recs()[0].saved, true);
});
test('a first save that is refused does not stop every later part', async () => {
  const s = saver({ refuseFirst: true }); await s.save(0, 'K'); assert.equal(s.recs()[0].saveFailed, true);
  await s.save(1, 'K'); s.again(); await settle(); assert.deepEqual(s.recs().map(r => r.saved), [true, true]);
});
test('two saves of one recording at once send it once', async () => {
  const s = saver(); await Promise.all([s.save(0, 'K'), s.save(0, 'K')]); assert.equal(s.log.filter(l => l[0] === 'put').length, 1);
});
test('he left the posuk before it was saved: the copy stays for when he comes back', async () => {
  const s = saver(), p = s.save(0, 'K'); s.leave(); await p; assert.ok(!s.log.some(l => l[0] === 'unkeep'));
});
test('keeping a part never sends it: only the Send button talks to the teacher’s service', () => {
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../record_pesukim/posuk-parts-keep.js'), 'utf8'), /fetch\(|firebase|submissions/);
  assert.doesNotMatch(cut('async function restoreKeptParts(', 'async function submitSplitParts('), /submit|POSUK_SEND_URL|combinedSubmitted/);
  assert.match(page, /saved: false, at: Date\.now\(\) \};\n\s+keepSplitPart\(i, key\);/);
});
