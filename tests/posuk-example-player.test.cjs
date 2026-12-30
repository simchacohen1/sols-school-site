'use strict';
// Issue 1641: the teacher's example has a place bar and a speed. Browser proof: e2e-staging/posuk-example-player.spec.ts.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const page = fs.readFileSync(path.join(__dirname, '../record_pesukim/student.html'), 'utf8').replace(/\r\n/g, '\n');
const cut = (from, to) => { const i = page.indexOf(from), j = page.indexOf(to, i); assert.ok(i >= 0 && j > i, from); return page.slice(i, j); };

function setup({ duration = 60, playError = null } = {}) {
  const audios = [], wraps = []; let cancelled = 0;
  class Audio {
    constructor() { this.currentTime = 0; this.paused = true; this.duration = duration; this.playbackRate = 1; this.preservesPitch = false; this.plays = 0; audios.push(this); }
    play() { this.plays++; if (playError) return Promise.reject(playError); this.paused = false; if (this.onplay) this.onplay(); return Promise.resolve(); }
    pause() { if (this.paused) return; this.paused = true; if (this.onpause) this.onpause(); }
    load() {}
  }
  const el = tag => ({ tag, kids: [], style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.kids.push(c); }, append(...c) { this.kids.push(...c); } });
  const document = { createElement: el, addEventListener() {}, querySelectorAll: s => (s === '.teacher-help-wrap' ? wraps : []) };
  const env = { Audio, document, discardActiveRecordings: () => { cancelled++; }, watchTeacherAudioLock() {}, applyTeacherAudioLock() {}, setTimeout: () => 0, clearTimeout() {} };
  const code = 'let teacherHelpAudio=null,teacherHelpState="idle";' + cut('function stopTeacherHelpAudio(){', 'function clearTeacherHelp(){') + cut('const TEACHER_HELP_RATES', 'async function loadTeacherTranslationHelp(){') + ';return {add:addTeacherHelpButton,state:()=>teacherHelpState,clock:teacherHelpClock};';
  const api = new Function(...Object.keys(env), code)(...Object.values(env));
  const add = () => {
    const host = el('div'), from = audios.length; api.add(host, 'data:audio/x'); const w = host.kids[0], [play, stop, seek, time, rate, problem] = w.kids; wraps.push(w);
    const [audio, probe] = audios.slice(from); if (audio.onloadedmetadata) audio.onloadedmetadata();
    return { w, play, stop, seek, time, rate, problem, audio, probe, key: k => seek.onkeydown({ key: k, preventDefault() {}, stopPropagation() {} }), to: v => { seek.value = String(v); seek.oninput(); }, speed: v => { rate.value = String(v); rate.onchange(); } };
  };
  return { add, state: api.state, clock: api.clock, cancelled: () => cancelled };
}
test('choosing a place or a speed never starts the audio, never locks and never touches a recording', () => {
  const s = setup(), p = s.add();
  p.to(30); p.speed(0.5); for (const k of ['ArrowRight', 'PageUp', 'Home', 'End']) p.key(k);
  assert.equal(p.audio.plays, 0); assert.equal(s.state(), 'idle'); assert.equal(s.cancelled(), 0);
  assert.equal(p.audio.playbackRate, 0.5); assert.equal(p.audio.preservesPitch, true); assert.ok(p.audio.currentTime > 59 && p.audio.currentTime < 60);
});
test('Play goes on from the chosen place; Pause keeps it; Stop goes back to the start', () => {
  const s = setup(), p = s.add();
  p.to(30); p.play.onclick(); assert.equal(s.state(), 'playing'); assert.equal(p.audio.currentTime, 30);
  p.play.onclick(); assert.equal(s.state(), 'paused'); p.key('ArrowRight'); assert.equal(p.audio.currentTime, 35); assert.equal(s.state(), 'paused'); assert.equal(p.audio.paused, true);
  p.play.onclick(); assert.equal(p.audio.currentTime, 35);
  p.stop.onclick(); assert.equal(s.state(), 'idle'); assert.equal(p.audio.currentTime, 0); assert.equal(p.time.textContent, '0:00 / 1:00');
});
test('several pesukim: only one plays, one speed for all', () => {
  const s = setup(), a = s.add(), b = s.add();
  a.play.onclick(); b.play.onclick();
  assert.equal(a.audio.paused, true); assert.equal(b.audio.paused, false); a.speed(1.25); assert.equal(b.audio.playbackRate, 1.25); assert.equal(b.audio.paused, false);
});
test('a length that is not known yet: the bar waits, Play works; the silent copy finds it and is never heard', () => {
  const s = setup({ duration: Infinity }), p = s.add();
  assert.equal(p.seek.disabled, true); assert.match(p.time.textContent, /^0:00 \/ –/); p.play.onclick(); assert.equal(s.state(), 'playing');
  assert.equal(p.probe.muted, true); p.probe.onloadedmetadata(); p.probe.duration = 20; p.probe.ondurationchange();
  assert.equal(p.seek.disabled, false); assert.equal(p.time.textContent, '0:00 / 0:20'); assert.equal(p.probe.plays, 0); assert.equal(p.audio.currentTime, 0);
});
test('started or paused by a headset button: the lock follows what is heard', () => {
  const s = setup(), p = s.add(); p.play.onclick(); p.audio.pause(); assert.equal(s.state(), 'paused');
  p.audio.play(); assert.equal(p.audio.paused, true); assert.equal(s.state(), 'paused');
});
test('a recording that cannot play says so and unlocks; a quick Pause is not an error', async () => {
  const bad = setup({ playError: Object.assign(new Error('x'), { name: 'NotSupportedError' }) }), p = bad.add(); p.play.onclick(); await null; await null;
  assert.equal(bad.state(), 'idle'); assert.equal(p.problem.hidden, false);
  const quick = setup({ playError: Object.assign(new Error('x'), { name: 'AbortError' }) }), q = quick.add(); q.play.onclick(); await null; await null; assert.equal(q.problem.hidden, true);
});
test('the speeds and the time', () => {
  const s = setup(), p = s.add();
  assert.deepEqual(p.rate.kids.map(o => o.textContent), ['0.5×', '0.75×', '1×', '1.25×', '1.5×']); assert.equal(p.rate.value, '1'); assert.equal(s.clock(65.9), '1:05');
});
