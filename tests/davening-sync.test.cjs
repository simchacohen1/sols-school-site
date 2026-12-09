'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../davening-sync/sync.js');
const root = path.join(__dirname, '..');
const tracks = [{ name: 'a', file: 'audio/01.mp3' }, { name: 'b', file: 'audio/02.mp3' }, { name: 'c', file: 'audio/03.mp3' }];

test('paths are per class and per page', () => {
  assert.equal(S.playerPath('et', 'ET'), 'b3Games/workspaces/b3-2026/classes/et/access/daveningPlayer/et');
  assert.equal(S.playerPath('c9', 'wt'), 'b3Games/workspaces/b3-2026/classes/c9/access/daveningPlayer/wt');
  assert.equal(S.livePath('c9', 's1'), 'b3Games/workspaces/b3-2026/daveningLive/c9/s1');
});

test('the published player state has only the expected fields and sane ranges', () => {
  const s = S.makePlayerState({ track: 2.9, file: 'audio/03.mp3', playing: 1, pos: 12.3456, rate: 99, extra: 'x' });
  assert.deepEqual(Object.keys(s).sort(), ['file', 'playing', 'pos', 'rate', 'track']);
  assert.equal(s.track, 2); assert.equal(s.playing, true); assert.equal(s.pos, 12.35); assert.equal(s.rate, 4);
  assert.equal(S.makePlayerState({ pos: -5, rate: 0 }).pos, 0);
});

test('expected position moves with the server clock only while playing', () => {
  assert.equal(S.expectedPosition({ pos: 10, playing: false, rate: 1.5, updatedAt: 1000 }, 9000), 10);
  assert.equal(S.expectedPosition({ pos: 10, playing: true, rate: 1.5, updatedAt: 1000 }, 5000), 16);
  assert.equal(S.expectedPosition({ pos: 10, playing: true, rate: 1, updatedAt: 9000 }, 1000), 10);
});

test('a student follows the teacher: load, seek, play; and never leads', () => {
  const state = { track: 1, file: 'audio/02.mp3', playing: true, pos: 30, rate: 1.3, updatedAt: 100000 };
  const first = S.planFollow(state, { serverNow: 102000, tracks, currentTrack: 0, currentTime: 5, duration: 600 });
  assert.equal(first.load, true); assert.equal(first.track, 1); assert.equal(first.playing, true); assert.equal(first.rate, 1.3);
  assert.ok(Math.abs(first.seek - 32.6) < 1e-9);
  const close = S.planFollow(state, { serverNow: 102000, tracks, currentTrack: 1, currentTime: 32.3, duration: 600 });
  assert.equal(close.seek, undefined);
  const drifted = S.planFollow(state, { serverNow: 102000, tracks, currentTrack: 1, currentTime: 20, duration: 600 });
  assert.ok(drifted.seek > 32);
  const paused = S.planFollow(Object.assign({}, state, { playing: false }), { serverNow: 102000, tracks, currentTrack: 1, currentTime: 31, duration: 600 });
  assert.equal(paused.playing, false); assert.equal(paused.seek, 30);
});

test('no state, a stale state or an unknown track means wait quietly', () => {
  assert.equal(S.planFollow(null, { serverNow: 1, tracks }).idle, true);
  const old = { track: 0, file: 'audio/01.mp3', playing: true, pos: 1, rate: 1, updatedAt: 1000 };
  assert.equal(S.planFollow(old, { serverNow: 1000 + S.STALE_PLAYER_MS + 1, tracks }).idle, true);
  assert.equal(S.planFollow({ track: 9, file: 'nope.mp3', playing: true, pos: 0, rate: 1, updatedAt: 1000 }, { serverNow: 1001, tracks }).idle, true);
});

test('the file name wins over the number when the lists differ', () => {
  assert.equal(S.resolveTrack({ track: 0, file: 'audio/03.mp3' }, tracks), 2);
  assert.equal(S.resolveTrack({ track: 1, file: '' }, tracks), 1);
  assert.equal(S.resolveTrack({ track: 7, file: '' }, tracks), -1);
});

test('the live status shares a state word, a yes/no and a rounded steadiness, and nothing else', () => {
  assert.equal(S.makeLiveStatus({ state: 'off' }), null);
  assert.deepEqual(S.makeLiveStatus({ state: 'on', voice: 'on', steadiness: 0.731, rms: 0.4, text: 'hi' }), { s: 'on', v: true, st: 0.75 });
  assert.deepEqual(S.makeLiveStatus({ state: 'paused', voice: 'on', steadiness: 2 }), { s: 'paused', v: false, st: 1 });
});

test('the teacher sees a stale or missing meter as off', () => {
  assert.equal(S.describeLive(null, 5).kind, 'off');
  assert.equal(S.describeLive({ s: 'on', v: true, st: 0.5, at: 1000 }, 1000 + S.STALE_LIVE_MS + 1).kind, 'off');
  assert.equal(S.describeLive({ s: 'on', v: true, st: 0.5, at: 1000 }, 2000).kind, 'voice');
  assert.equal(S.describeLive({ s: 'on', v: false, st: 0.2, at: 1000 }, 2000).kind, 'quiet');
  assert.equal(S.describeLive({ s: 'paused', v: false, st: 0, at: 1000 }, 2000).kind, 'paused');
});

test('both pages load the sync file, mount the meter in the player card, and hide player controls from students', () => {
  for (const kind of ['et', 'wt']) {
    const html = fs.readFileSync(path.join(root, `davening_student_app_${kind}`, 'index.html'), 'utf8');
    assert.ok(html.includes('../davening-sync/sync.js'));
    assert.ok(html.includes('id="chayusMount"'));
    assert.ok(html.includes(`kind:'${kind}'`));
    for (const id of ['prevBtn', 'playBtn', 'seek', 'speed', 'autoNext', 'back10Btn']) assert.ok(html.includes(`id="${id}"`), id);
    // every control that changes the player sits inside a teacher-only block
    assert.ok(/class="controls teacher-only">\s*<button class="btn side" id="prevBtn"/.test(html));
    assert.ok(/class="controls teacher-only">\s*<button class="btn" id="back10Btn"/.test(html));
    assert.ok(/setting teacher-only"><input type="checkbox" id="autoNext"/.test(html));
    assert.ok(/setting teacher-only">Speed/.test(html));
    assert.ok(html.includes('class="list teacher-only"'));
    assert.ok(html.includes("classList.contains('role-student'))return;"), 'keyboard shortcuts off for students');
    assert.ok(html.includes('id="muteBtn"') && html.includes('id="volume"'));
  }
});

test('the sync module only reads and writes its two paths and never touches audio data', () => {
  const src = fs.readFileSync(path.join(root, 'davening-sync', 'sync.js'), 'utf8');
  assert.ok(!/getUserMedia|MediaRecorder|RTCPeerConnection|WebSocket|fetch\(/.test(src));
  const rules = JSON.parse(fs.readFileSync(path.join(root, 'firebase-rules.hardened.json'), 'utf8')).rules.b3Games.workspaces.$workspaceId.daveningLive;
  assert.ok(rules.$classId.$studentId['.write'].includes('auth.token.b3StudentId == $studentId'));
  assert.ok(rules.$classId.$studentId['.write'].includes('auth.token.b3ClassId == $classId'));
  assert.equal(rules.$classId.$studentId.$other['.validate'], false);
  assert.ok(!('.read' in rules.$classId.$studentId), 'a student cannot read classmates');
});

test('a boy is told plainly whenever his teacher cannot see his meter', () => {
  const base = { role: 'student', meterOn: true, now: 100000, meterSince: 90000, lastOkAt: 99000, lastError: '', connected: true };
  // all fine: the teacher sees him, so no notice
  assert.equal(S.shareNotice(base), null);
  // meter off, or a teacher, or still checking who he is: nothing to say
  assert.equal(S.shareNotice(Object.assign({}, base, { meterOn: false, role: 'guest' })), null);
  assert.equal(S.shareNotice(Object.assign({}, base, { role: 'teacher', lastError: 'permission' })), null);
  assert.equal(S.shareNotice(Object.assign({}, base, { role: 'pending' })), null);
  // not signed in as a student (the Kehos case): meter works on screen only
  assert.equal(S.shareNotice(Object.assign({}, base, { role: 'guest' })).kind, 'signin');
  // signed in but the server refuses him
  assert.equal(S.shareNotice(Object.assign({}, base, { lastError: 'permission' })).kind, 'signin');
  // no internet
  assert.equal(S.shareNotice(Object.assign({}, base, { connected: false })).kind, 'offline');
  // another failure
  assert.equal(S.shareNotice(Object.assign({}, base, { lastError: 'other' })).kind, 'stuck');
  // nothing confirmed yet: quiet during the short grace, a notice after it
  const fresh = Object.assign({}, base, { lastOkAt: 0, meterSince: 95000 });
  assert.equal(S.shareNotice(fresh), null);
  assert.equal(S.shareNotice(Object.assign({}, fresh, { meterSince: 100000 - S.STALE_LIVE_MS })).kind, 'stuck');
  // was working, then silent for longer than the teacher's own fade-out time
  assert.equal(S.shareNotice(Object.assign({}, base, { lastOkAt: 100000 - S.STALE_LIVE_MS - 1 })).kind, 'stuck');
  // every notice is a plain sentence the boy can act on
  ['guest', 'student'].forEach(role => assert.match(S.shareNotice(Object.assign({}, base, { role, lastError: 'permission' })).text, /sign/i));
});

test('the teacher label for a boy who is not reporting says it may not be reaching them', () => {
  assert.match(S.describeLive(null, 5).label, /not reaching you/);
});

test('both Davening pages load the version with the notice', () => {
  ['davening_student_app_et', 'davening_student_app_wt'].forEach(dir => {
    const html = fs.readFileSync(path.join(root, dir, 'index.html'), 'utf8');
    assert.match(html, /davening-sync\/sync\.js\?v=20261209-fastshare/);
  });
});

test('the student side never plays davening audio (teacher plays it on Zoom); the teacher side is unchanged', () => {
  const src = fs.readFileSync(path.join(root, 'davening-sync', 'sync.js'), 'utf8');
  const student = src.slice(src.indexOf('function startStudent'), src.indexOf('async function startTeacher'));
  assert.ok(student.length > 200);
  assert.ok(!/\.play\(/.test(student), 'the student code must never call play()');
  assert.ok(/audio\.muted = true/.test(student) && /audio\.preload = 'none'/.test(student));
  assert.ok(/addEventListener\('play'/.test(student), 'a play event is paused straight away as a backstop');
  assert.ok(/chayus-live/.test(student), 'the meter live sharing stays');
  const teacher = src.slice(src.indexOf('async function startTeacher'));
  assert.ok(/audio\.currentTime/.test(teacher) && /audio\.paused/.test(teacher));
});

test('every page that runs the Chayus Meter also shares it live with the teacher (the stand-alone page used to be missed)', () => {
  const pages = ['chayus-meter/index.html', 'davening_student_app_et/index.html', 'davening_student_app_wt/index.html'];
  pages.forEach(p => {
    const html = fs.readFileSync(path.join(root, p), 'utf8');
    assert.match(html, /chayus-meter\/panel\.js/, p + ' runs the meter');
    assert.match(html, /davening-sync\/sync\.js/, p + ' must load the live sync');
  });
  // the stand-alone page has no player, so it asks for meter-only mode
  const standalone = fs.readFileSync(path.join(root, 'chayus-meter/index.html'), 'utf8');
  assert.match(standalone, /window\.__chayusLiveOnly\s*=\s*true/);
  assert.ok(standalone.indexOf('__chayusLiveOnly') < standalone.indexOf('davening-sync/sync.js'), 'the flag is set before the sync loads');
  // and no other page in the site loads the meter panel without the sync
  const { execSync } = require('node:child_process');
  const all = execSync('git grep -l "chayus-meter/panel.js" -- "*.html"', { cwd: root }).toString().split(/\r?\n/).filter(Boolean);
  all.forEach(p => assert.ok(pages.includes(p), p + ' loads the meter panel but is not covered by this test: add it to the list and give it the live sync'));
});

test('the live sharing is one function used by both the Davening page and the meter-only page', () => {
  const src = fs.readFileSync(path.join(root, 'davening-sync', 'sync.js'), 'utf8');
  assert.match(src, /function shareLive\(who, db\)/);
  const student = src.slice(src.indexOf('function startStudent'), src.indexOf('function shareLive'));
  assert.match(student, /shareLive\(who, db\)/);
  assert.match(src, /if \(liveOnly\) shareLive\(who, db\); else startStudent\(page, who, db\)/);
  assert.match(src, /else if \(!liveOnly\) await startTeacher/);
});

test('teacher note: a boy whose mic hears no voice, or hardly any, is flagged; a boy who davens is not', () => {
  const on = { kind: 'quiet' }, voice = { kind: 'voice' };
  function run(sequence, stepMs = 5000) {
    let state = null, note = null, t = 1000000;
    for (const d of sequence) { const r = S.micWatch(state, d, t); state = r.state; note = r.note; t += stepMs; }
    return note;
  }
  const repeat = (d, n) => Array.from({ length: n }, () => d);
  // meter on for 2 minutes and never a voice: "may be too quiet or not working"
  const never = run(repeat(on, 25));
  assert.equal(never.kind, 'never');
  assert.ok(/too quiet or not working/.test(never.text));
  // not flagged too early
  assert.equal(run(repeat(on, 8)), null);
  // davening (voice most of the time): no note
  assert.equal(run(Array.from({ length: 80 }, (_, i) => (i % 4 === 0 ? on : voice))), null);
  // on for over 5 minutes, voice only a sliver of it
  const rare = run(Array.from({ length: 80 }, (_, i) => (i === 3 ? voice : on)));
  assert.equal(rare.kind, 'rare');
  // meter off or paused resets everything
  assert.equal(S.micWatch({ onMs: 999999, voiceMs: 0, last: 1 }, { kind: 'off' }, 5).note, null);
  assert.equal(S.micWatch({ onMs: 999999, voiceMs: 0, last: 1 }, { kind: 'paused' }, 5).state, null);
  // a long gap (tab asleep) cannot add more than one tick of time
  const r = S.micWatch({ onMs: 0, voiceMs: 0, last: 0 }, on, 3600000);
  assert.equal(r.state.onMs, 10000);
});

// ---- "We are up to" must be the same on every boy's screen (regression: boys kept an older place) ----
test('the place follows the teacher even when his state is old (paused or briefly offline)', () => {
  const old = { track: 2, file: 'audio/03.mp3', playing: false, pos: 5, rate: 1, updatedAt: 1000 };
  assert.equal(S.isStale(old.updatedAt, 500000, S.STALE_PLAYER_MS), true);
  assert.equal(S.placeToShow(old, tracks), 2);
  assert.equal(S.placeToShow(null, tracks), -1);
  assert.equal(S.placeToShow({ track: 99, file: 'nope.mp3' }, tracks), -1);
});

test('the boy re-reads the place from the server on tab return, page restore, network back, focus and reconnect', () => {
  ['visibilitychange', 'pageshow', 'online', 'focus'].forEach(ev => assert.ok(S.RESYNC_EVENTS.includes(ev), ev));
  assert.ok(S.RESYNC_EVERY_MS <= 10000);
  const src = fs.readFileSync(path.join(root, 'davening-sync/sync.js'), 'utf8');
  const student = src.slice(src.indexOf('function startStudent'), src.indexOf('function shareLive'));
  assert.match(student, /once\('value'\)/, 'a fresh server read on resync');
  assert.match(student, /\.info\/connected/, 'resync when the connection reopens');
  assert.match(student, /RESYNC_EVENTS\.forEach/);
  assert.match(student, /goOnline/);
});

test('a cancelled live listener is attached again, never left dead', () => {
  const src = fs.readFileSync(path.join(root, 'davening-sync/sync.js'), 'utf8');
  const student = src.slice(src.indexOf('function startStudent'), src.indexOf('function shareLive'));
  assert.match(student, /listening = false;[\s\S]*setTimeout\(\(\) => \{ refreshToken\(\)\.then\(attach, attach\)/);
});

test('the teacher keeps publishing while paused, so a long pause never makes the place go stale', () => {
  const src = fs.readFileSync(path.join(root, 'davening-sync/sync.js'), 'utf8');
  assert.match(src, /setInterval\(\(\) => \{ if \(share\.checked\) publishNow\(\); \}, HEARTBEAT_MS\)/);
  assert.doesNotMatch(src, /share\.checked && !audio\.paused\) publishNow/);
});

test('teacher page starts sharing from the shared class at once and never waits for the big class list (live bug 2026-12-09)', () => {
  assert.equal(S.startClassId('b8_wt_morning', 'wt', null), 'b8_wt_morning');          // owner: shared class
  assert.equal(S.startClassId('', 'wt', null), 'wt');                                   // owner, nothing shared: this page's class
  assert.equal(S.startClassId('other', 'wt', ['b7_wt', 'wt']), 'wt');                   // teacher may not use the shared class
  assert.equal(S.startClassId('b7_wt', 'wt', ['b7_wt']), 'b7_wt');
  assert.equal(S.startClassId('', 'wt', ['b7_wt']), 'b7_wt');                           // first of his own classes
  assert.equal(S.startClassId('bad id!', 'et', null), 'et');
  const src = fs.readFileSync(path.join(root, 'davening-sync', 'sync.js'), 'utf8');
  const teacher = src.slice(src.indexOf('async function startTeacher'));
  assert.ok(teacher.indexOf('await select(sel.value)') > 0 && teacher.indexOf('retryList();') > teacher.indexOf('await select(sel.value)'), 'select first, class list after');
  assert.ok(!/await \(await db\.ref\(base\)\.once|=\s*\(await db\.ref\(base\)\.once\('value'\)\)\.val\(\) \|\| \{\};\s*\n\s*classes\s*=/.test(teacher.slice(0, teacher.indexOf('await select(sel.value)'))) || teacher.includes('async function loadClassList'), 'full tree read lives in loadClassList');
  assert.ok(/NOT sharing with/.test(teacher), 'a failed share is shown loudly');
  assert.ok(/timer = setTimeout\(publishNow, 3000\)/.test(teacher), 'a failed share is retried');
});
