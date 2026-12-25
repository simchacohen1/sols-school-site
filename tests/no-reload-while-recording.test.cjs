'use strict';
// 24 Dec 2026: a boy's page loaded again while he was recording a posuk in parts. Nothing of ours may load a page again, or move a boy to
// another page by itself, while he is recording or has unsaved work. One shared answer: B3UnsavedWork in domain-redirect.js.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const all = read('domain-redirect.js');
const block = all.slice(all.indexOf('/*\n * "Is he in the middle'), all.indexOf('/*\n * Slow internet'));

// The real helper in a small pretend browser with its own clock.
function helper() {
  let time = 1e6; const handlers = {}, timers = [], state = { marked: false };
  class Clock extends Date { static now() { return time; } }
  class MediaRecorder { constructor() { this.state = 'inactive'; this.on = {}; } start() { this.state = 'recording'; } addEventListener(t, f) { this.on[t] = f; } stop() { this.state = 'inactive'; this.on.stop?.(); } }
  class CustomEvent { constructor(type, o) { this.type = type; this.cancelable = o.cancelable; this.defaultPrevented = false; } preventDefault() { this.defaultPrevented = true; } }
  const w = { Date: Clock, MediaRecorder, CustomEvent, document: { querySelector: () => (state.marked ? {} : null) },
    addEventListener: (t, f) => { (handlers[t] ||= []).push(f); }, dispatchEvent: e => { (handlers[e.type] || []).forEach(f => f(e)); return !e.defaultPrevented; },
    setInterval: f => { timers.push(f); return timers.length; }, clearInterval: i => { timers[i - 1] = null; } };
  w.window = w;
  vm.runInNewContext(block, w);
  return { w, state, api: w.B3UnsavedWork, pass: ms => { time += ms; timers.forEach(f => f && f()); }, on: (t, f) => w.addEventListener(t, f), leave: () => { const e = new CustomEvent('beforeunload', {}); handlers.beforeunload.forEach(f => f(e)); return e.defaultPrevented; } };
}

test('busy while the microphone records, and a moment after (the upload starts); free again later', () => {
  const p = helper(); assert.equal(p.api.busy(), false);
  const rec = new p.w.MediaRecorder(); rec.start();
  assert.equal(p.api.busy(), true); assert.equal(p.api.recording(), true); assert.equal(p.leave(), true, 'a refresh from outside the site asks him first');
  rec.stop(); assert.equal(p.api.recording(), false); assert.equal(p.leave(), false);
  assert.equal(p.api.busy(), true); p.pass(6000); assert.equal(p.api.busy(), false);
});
test('busy while something is marked unsaved, or the page itself says no', () => {
  const p = helper(); p.state.marked = true; assert.equal(p.api.busy(), true); p.state.marked = false; assert.equal(p.api.busy(), false);
  let unsaved = true; p.on('ftt:before-follow-navigation', e => { if (unsaved) e.preventDefault(); });
  assert.equal(p.api.busy(), true); unsaved = false; assert.equal(p.api.busy(), false);
});
test('whenFree waits for him, then runs once', () => {
  const p = helper(), rec = new p.w.MediaRecorder(); let n = 0;
  rec.start(); p.api.whenFree(() => n++); p.pass(60000); assert.equal(n, 0);
  rec.stop(); p.pass(6000); assert.equal(n, 1); p.pass(6000); assert.equal(n, 1);
  p.api.whenFree(() => n++); assert.equal(n, 2);
});

function meeting(busy) {
  const store = { b3Games_studentName: 'Test Boy', b3Games_classPin: '1', b3Games_studentClass: 'a' }, log = [];
  const auth = Object.assign(() => ({ setPersistence: async () => {}, signInWithCustomToken: async () => { log.push('signin'); } }), { Auth: { Persistence: { SESSION: 's' } } });
  const window = { B3UnsavedWork: { busy }, B3ClassDay: require('../class-day.js'), firebase: { auth, app: () => ({ options: { projectId: 'p' } }) } };
  vm.runInNewContext(read('class-meeting.js'), { window, sessionStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } }, URL, AbortSignal, console: { warn() {} }, setTimeout: () => 0, Date, JSON,
    location: { href: 'https://x.test/p.html', replace: () => log.push('go'), reload: () => log.push('go') },
    fetch: async () => { log.push('fetch'); return { ok: true, status: 200, json: async () => ({ customToken: 't', classId: 'b' }) }; } });
  return { move: () => window.B3ClassMeeting.move('b'), log };
}
test('class change: waits while he records, also when he starts during the lookup; then it goes', async () => {
  let on = true; const p = meeting(() => on);
  assert.equal(await p.move(), 'busy'); assert.deepEqual(p.log, []);
  on = false; assert.equal(await p.move(), 'moved'); assert.deepEqual(p.log, ['fetch', 'signin', 'go']);
  let asked = 0; const q = meeting(() => ++asked > 1);
  assert.equal(await q.move(), 'busy'); assert.deepEqual(q.log, ['fetch']);
});
test('new version: a bar instead of a reload while he records', async () => {
  const run = async busy => {
    const out = { reloads: 0, bars: 0 }, timers = [], mk = u => ({ querySelectorAll: () => [{ getAttribute: a => (a === 'src' ? u : null) }] });
    const box = { document: Object.assign(mk('a.js?v=1'), { hidden: false, body: { append: () => out.bars++ }, getElementById: () => null, createElement: () => ({ style: {}, setAttribute() {}, append() {} }), addEventListener() {} }),
      navigator: { onLine: true }, location: { pathname: '/p', reload: () => out.reloads++ }, sessionStorage: { getItem: () => null, setItem() {} }, B3UnsavedWork: { busy: () => busy },
      fetch: async () => ({ ok: true, text: async () => '' }), DOMParser: class { parseFromString() { return mk('a.js?v=2'); } }, setTimeout: f => timers.push(f), setInterval() {}, console };
    box.window = box; vm.runInNewContext(read('fresh-page.js'), box); await timers[0](); return out;
  };
  assert.deepEqual(await run(true), { reloads: 0, bars: 1 }); assert.deepEqual(await run(false), { reloads: 1, bars: 0 });
});

// Every script that loads a page again by itself asks first. A new one that does not is caught here.
test('every automatic reload asks B3UnsavedWork first', () => {
  for (const f of ['class-meeting.js', 'fresh-page.js', 'firebase-recover.js', 'sols-site/pointer-only.js', 'follow-teacher/student.js', 'class-pointer-prototype/activity-share.js']) assert.match(read(f), /B3UnsavedWork/, f);
  const p = read('sols-site/pointer-only.js'); assert.ok(p.indexOf('B3UnsavedWork.busy()') < p.lastIndexOf('root.location.reload()') && p.indexOf('B3UnsavedWork.busy()') < p.indexOf('writeFull(wantFull);'));
  assert.match(all, /!mayRetry\(saved, now\) \|\| \(root\.B3UnsavedWork && root\.B3UnsavedWork\.busy\(\)\)/);
  assert.match(read('game-gate.js'), /meeting!==studentClassId&&!\(window\.B3ClassMeeting\.busy&&window\.B3ClassMeeting\.busy\(\)\)/);
});
test('Posuk Practice: a part or whole posuk being recorded or not saved yet counts as unsaved', () => {
  const html = read('record_pesukim/student.html'), fn = /function combinedWorkUnsaved\(\)\{[\s\S]*?\n\}/.exec(html)[0];
  const ask = o => vm.runInNewContext(fn + ';combinedWorkUnsaved()', { teacherPreview: false, combinedBusy: false, combinedRecorder: null, splitRecIdx: -1, combinedBlob: null, combinedUploaded: null, splitRecs: [], ...o });
  assert.equal(ask({}), false); assert.equal(ask({ splitRecIdx: 2 }), true); assert.equal(ask({ combinedRecorder: {} }), true); assert.equal(ask({ combinedBusy: true }), true);
  assert.equal(ask({ splitRecs: [null, { blob: {}, saved: false }] }), true); assert.equal(ask({ splitRecs: [null, { blob: {}, saved: true }, { blob: null, saved: true }] }), false);
  assert.equal(ask({ combinedBlob: {} }), true); assert.equal(ask({ combinedBlob: {}, combinedUploaded: {} }), false);
  assert.equal(ask({ teacherPreview: true, splitRecIdx: 1 }), false, 'a teacher trying the page saves nothing');
  assert.match(html, /if\(combinedWorkUnsaved\(\) \|\| recorders\.some/);
});
test('keeping track of a recording can never break the recording itself', () => {   // 24 Dec 2026: e2e/rashi-recordings caught it
  const p = helper(); p.w.MediaRecorder.prototype.addEventListener = undefined;
  const rec = new p.w.MediaRecorder(); assert.doesNotThrow(() => rec.start());
  assert.equal(p.api.busy(), true); rec.stop();
  assert.equal(p.api.recording(), false); assert.equal(p.api.busy(), true); p.pass(6000); assert.equal(p.api.busy(), false);
});
