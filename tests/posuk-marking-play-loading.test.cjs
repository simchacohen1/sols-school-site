// Teacher report, 28 Dec 2026: Posuk Practice > Marking > Play stayed on "Loading…". The server refused every recording of a boy whose
// class is not on his profile (boys added by a teacher or by the import), and the page hid the refusal.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { manageStudents } = require('../backend/functions/student-management-core.cjs');
const FILES = ['../backend/functions/private-media-teacher.cjs', '../backend/functions-staging/private-media-teacher.cjs'];

const W = 'b3Games/workspaces/b3-2026', S = 'b3Games/students/boy';
const at = (tree, p) => p.split('/').filter(Boolean).reduce((v, k) => (v == null ? undefined : v[k]), tree);
const put = (tree, p, v) => { const k = p.split('/'), last = k.pop(); k.reduce((o, x) => (o[x] = o[x] || {}), tree)[last] = v; };
const db = tree => ({ ref: p => ({ get: async () => { const snap = v => ({ val: () => (v === undefined ? null : v), exists: () => v != null, child: k => snap(at(v, k)) }); return snap(at(tree, p)); } }) });
function world(){
  const t = {};
  put(t, S + '/profile', { id:'boy', name:'Fictional', active:true });   // exactly what "create" saves: no class
  put(t, S + '/memberships/b3-2026_A', { workspaceId:'b3-2026', classId:'A', active:true });
  for(const c of ['A', 'B']) put(t, W + '/classes/' + c, { active:true, members:{} });
  put(t, W + '/classes/A/members/boy', { active:true });
  put(t, W + '/teachers/tA', { active:true, classIds:{ A:true } });
  put(t, W + '/teachers/tB', { active:true, classIds:{ B:true } });
  return t;
}
const SUB = '-O' + 'x'.repeat(18), DIR = 'posukPractice/boy/Bereishis_23_3', WHOLE = `${DIR}_combined_${SUB}.webm`, PART = `${DIR}_part2_${SUB}_1798500000000.webm`, LINE = `${DIR}_line1_${SUB}_1798500000000.webm`;
const SAVED = 'posukPractice/submissions/boy/' + SUB;
test('live and staging use the same check', () => {
  const [a, b] = FILES.map(f => fs.readFileSync(require.resolve(f), 'utf8').replace(/\r\n/g, '\n')); assert.equal(a, b);
  for(const d of ['functions', 'functions-staging']) assert.match(fs.readFileSync('backend/' + d + '/private-media-url.js', 'utf8'), /return teacherMayRead\(db,identity\.uid,ownerId,classId,(trace|undefined),path\)/);
});
test('a boy a teacher adds really has no class on his profile, only a membership', async () => {
  const saved = {};
  const get = async p => p === W + '/teachers/tA' ? { active:true, classIds:{ A:true } } : p === W + '/classes/A' ? { active:true, members:{} } : null;
  await manageStudents({ get, update: async u => Object.assign(saved, u) }, { uid:'tA', email_verified:true, email:'t@example.test', firebase:{ sign_in_provider:'google.com' }, b3StagingAccount:true }, { action:'create', classId:'A', name:'Fictional', passcode:'x1' });
  const profile = Object.entries(saved).find(([k]) => /\/profile$/.test(k));
  assert.ok(profile); assert.equal(profile[1].classId, undefined);
  assert.ok(Object.keys(saved).some(k => /\/memberships\/b3-2026_A$/.test(k)));
});
for(const f of FILES){
  const { teacherMayRead } = require(f), who = f.includes('staging') ? 'staging: ' : 'live: ';
  const ask = async (t, uid = 'tA', cls = '', path = WHOLE) => { const trace = {}; const ok = await teacherMayRead(db(t), uid, 'boy', cls, trace, path); return ok === true ? [true] : [ok, trace.reason]; };
  test(who + 'his own teacher may listen; another class\'s teacher, a stranger and a switched-off teacher may not', async () => {
    assert.equal((await ask(world()))[0], true);
    assert.deepEqual(await ask(world(), 'tB'), [false, 'teacher-not-assigned-to-class']);
    assert.deepEqual(await ask(world(), 'nobody'), [false, 'teacher-not-active']);
    const off = world(); put(off, W + '/teachers/tA/active', false); assert.deepEqual(await ask(off), [false, 'teacher-not-active']);
  });
  test(who + 'a membership alone is not enough: he must be active in the class, and the class active', async () => {
    let t = world(); put(t, W + '/classes/A/members/boy', undefined); assert.deepEqual(await ask(t), [false, 'student-not-active-member-of-class']);
    t = world(); put(t, W + '/classes/A/members/boy/active', false); assert.deepEqual(await ask(t), [false, 'student-not-active-member-of-class']);
    t = world(); put(t, W + '/classes/A/active', false); assert.deepEqual(await ask(t), [false, 'class-inactive']);
    t = world(); put(t, S + '/memberships/b3-2026_A/active', false); assert.deepEqual(await ask(t), [false, 'student-profile-has-no-class']);
    t = world(); put(t, S + '/memberships/b3-2026_A/workspaceId', 'other'); assert.deepEqual(await ask(t), [false, 'student-profile-has-no-class']);
    t = world(); put(t, S, undefined); assert.deepEqual(await ask(t), [false, 'student-profile-has-no-class']);
  });
  test(who + 'unchanged: a class on his profile still decides alone, and so does the class in a gallery path', async () => {
    const t = world(); put(t, S + '/profile/classId', 'B'); put(t, W + '/classes/B/members/boy', { active:true });
    assert.deepEqual(await ask(t, 'tA'), [false, 'teacher-not-assigned-to-class']);
    assert.equal((await ask(t, 'tB'))[0], true);
    assert.equal((await ask(world(), 'tA', 'A'))[0], true);
    assert.deepEqual(await ask(world(), 'tB', 'A'), [false, 'teacher-not-assigned-to-class']);
  });
  const both = cls => { const t = world(); put(t, S + '/memberships/b3-2026_B', { workspaceId:'b3-2026', classId:'B', active:true }); put(t, W + '/classes/B/members/boy', { active:true });
    put(t, SAVED, { classId:cls, audioStoragePath:WHOLE, partAudio:[null, { part:2, path:PART }], lineAudio:[{ line:1, path:LINE }] }); return t; };
  test(who + 'a boy in two classes: only the teacher of the class saved on the recording, whole, in parts or by lines', async () => {
    for(const file of [WHOLE, PART, LINE]){
      assert.deepEqual(await ask(both('A'), 'tA', '', file), [true]); assert.deepEqual(await ask(both('A'), 'tB', '', file), [false, 'teacher-not-assigned-to-class']);
      assert.deepEqual(await ask(both('B'), 'tB', '', file), [true]); assert.deepEqual(await ask(both('B'), 'tA', '', file), [false, 'teacher-not-assigned-to-class']);
    }
  });
  test(who + 'a boy in two classes and no class saved: closed to both, and a look-alike file name does not borrow a class', async () => {
    const why = [false, 'recording-has-no-class-and-student-is-in-several'];
    for(const u of ['tA', 'tB']){
      assert.deepEqual(await ask(both(null), u), why);
      assert.deepEqual(await ask(both('A'), u, '', 'posukPractice/boy/chazara_23_3_x.webm'), why);
      assert.deepEqual(await ask(both('A'), u, '', `posukPractice/boy/Other_1_1_combined_${SUB}.webm`), why);
    }
  });
  test(who + 'the saved class is out of date (he left it, it closed, or its teacher was removed): closed, with no falling back to his other class', async () => {
    let t = both('B'); put(t, W + '/classes/B/members/boy/active', false); put(t, S + '/memberships/b3-2026_B/active', false);
    assert.deepEqual(await ask(t, 'tB'), [false, 'student-not-active-member-of-class']); assert.deepEqual(await ask(t, 'tA'), [false, 'teacher-not-assigned-to-class']);
    t = both('B'); put(t, W + '/classes/B/active', false); assert.deepEqual(await ask(t, 'tB'), [false, 'class-inactive']);
    t = both('B'); put(t, W + '/teachers/tB/classIds', { A:true }); assert.deepEqual(await ask(t, 'tB'), [false, 'teacher-not-assigned-to-class']);
    t = both('B'); put(t, W + '/teachers/tB/active', false); assert.deepEqual(await ask(t, 'tB'), [false, 'teacher-not-active']);
  });
  test(who + 'a class on his profile keeps the access it always gave; the recording may add only its own saved class', async () => {
    const t = both('B'); put(t, S + '/profile/classId', 'A'); put(t, W + '/classes/C', { active:true, members:{ boy:{ active:true } } });
    put(t, S + '/memberships/b3-2026_C', { workspaceId:'b3-2026', classId:'C', active:true }); put(t, W + '/teachers/tC', { active:true, classIds:{ C:true } });
    assert.deepEqual(await ask(t, 'tA'), [true]); assert.deepEqual(await ask(t, 'tB'), [true]); assert.deepEqual(await ask(t, 'tC'), [false, 'teacher-not-assigned-to-class']);
    assert.deepEqual(await ask(t, 'tB', '', 'posukPractice/boy/Bereishis_23_3_hebrew_x.webm'), [false, 'teacher-not-assigned-to-class']);
  });
}

// ---- the page
const html = fs.readFileSync('record_pesukim/teacher.html', 'utf8').replace(/\r\n/g, '\n');
const between = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a > 0 && b > a, from); return html.slice(a, b); };
function fakeAudio(log, name){
  const on = {}, a = { name, paused:true, ended:false, readyState:0, currentTime:0, duration:3, src:'', error:null, dataset:{},
    addEventListener(e, f){ (on[e] = on[e] || []).push(f); }, removeEventListener(e, f){ on[e] = (on[e] || []).filter(x => x !== f); },
    getAttribute: k => (k === 'src' ? a.src || null : null), fire(e){ (on[e] || []).slice().forEach(f => f()); },
    play(){ a.paused = false; log.push(name); a.fire('play'); a.fire('playing'); return Promise.resolve(); }, pause(){ a.paused = true; a.fire('pause'); },
    arrive(){ a.src = 'https://x/' + name; a.readyState = 4; a.fire('canplay'); }, refuse(why){ a.dataset.privateError = why; a.fire('privatemediaerror'); } };
  return a;
}
function player(parts, marking){
  const timers = [], log = [], retried = [], audios = Array.from({ length:parts || 1 }, (_, i) => fakeAudio(log, 'p' + (i + 1)));
  const el = () => ({ hidden:true, value:'', textContent:'', dataset:{}, setAttribute(){}, addEventListener(){}, classList:{ toggle(){} }, click(){ this.onclick(); } });
  const bits = Object.fromEntries(['scrub', 'play', 'clock', 'partlabel', 'soundmsg', 'soundtext', 'soundretry'].map(k => ['[data-' + k + ']', el()]));
  const box = { dataset: parts ? { parts:String(parts) } : {}, querySelector: q => (q === 'audio' ? audios[0] : bits[q] || null), querySelectorAll: q => (q === 'audio' ? audios : []) };
  const card = { isConnected:true, querySelector: q => (q === '[data-player]' ? box : bits[q] || null) };
  const ctx = { document:{ querySelectorAll: () => [] }, formatDuration: s => '0:0' + Math.round(s), clearTimeout: t => { if(t) t.on = false; }, setTimeout: fn => { const t = { fn, on:true }; timers.push(t); return t; },
    B3PrivateMedia:{ retry: a => { retried.push(a.name); delete a.dataset.privateError; a.error = null; a.src = ''; a.readyState = 0; } } };
  vm.createContext(ctx);
  vm.runInContext(between('let gradeMarking = null;', 'function gradeDaysOf(') + between('let gradeSpeed = 1;', 'function gradePlayerHtml(') + between('function wireChainedPlayer(', 'async function flushGradeSaves('), ctx);
  if(marking) vm.runInContext('gradeMarking = {}', ctx);
  ctx.wirePlayer(card, { durationMs:3000, partAudio: audios.map(() => ({ durationMs:1000 })) });
  return { card, audios, audio:audios[0], log, retried, msg:bits['[data-soundmsg]'], text:bits['[data-soundtext]'], retry:bits['[data-soundretry]'], clock:bits['[data-clock]'], play:bits['[data-play]'], later: () => timers.filter(t => t.on).forEach(t => { t.on = false; t.fn(); }) };
}
for(const parts of [0, 2]) for(const marking of [false, true]){
  const name = (parts ? 'in parts' : 'one recording') + (marking ? ', Start marking' : '');
  test(name + ': a refused recording says so instead of staying on Loading, and Try again plays it', () => {
    const p = player(parts, marking); p.card._player.autoplay();
    assert.equal(p.clock.textContent, 'Loading…');
    p.audio.refuse('You do not have access to this recording.');
    assert.notEqual(p.clock.textContent, 'Loading…'); assert.equal(p.msg.hidden, false); assert.match(p.text.textContent, /did not open\. You do not have access/);
    p.retry.click(); assert.deepEqual(p.retried, ['p1']); assert.equal(p.msg.hidden, true);
    p.audio.arrive(); assert.deepEqual(p.log, ['p1']); assert.equal(p.msg.hidden, true);
  });
  test(name + ': a slow recording says so after a while', () => {
    const p = player(parts, marking); p.card._player.autoplay(); p.later();
    assert.equal(p.msg.hidden, false); assert.match(p.text.textContent, /taking long/);
    p.audio.arrive(); assert.deepEqual(p.log, marking ? ['p1'] : [], 'Start marking still plays it when it comes; a pressed Play does not start late');
    if(marking) assert.equal(p.msg.hidden, true);
  });
  test(name + ': a link that ran out: Play asks for a new one', () => {
    const p = player(parts, marking); p.audio.arrive(); p.audio.error = { code:4 }; p.audio.fire('error');
    assert.equal(p.msg.hidden, false); assert.deepEqual(p.log, []);
    p.play.click(); assert.deepEqual(p.retried, ['p1']); p.audio.arrive(); assert.deepEqual(p.log, ['p1']);
  });
}
test('in parts: a refused second part is told when the player reaches it, not before, and playing goes on after Try again', () => {
  const p = player(2); p.audios[1].refuse('Recording not found.'); assert.equal(p.msg.hidden, true);
  p.audio.arrive(); p.play.click(); p.audio.paused = true; p.audio.fire('ended');
  assert.deepEqual(p.retried, ['p2'], 'asked again by itself once'); p.audios[1].refuse('Recording not found.');
  assert.equal(p.msg.hidden, false); assert.match(p.text.textContent, /not found/);
  p.retry.click(); p.audios[1].arrive(); assert.deepEqual(p.log, ['p1', 'p2']);
});
test('private-media.js: a refusal is announced, and a retry ignores the answer to the older request', async () => {
  const answers = [], el = { dataset:{ privatePath:'posukPractice/x/y.webm' }, src:'', events:[], load(){}, removeAttribute(k){ if(k === 'src') el.src = ''; }, dispatchEvent(e){ el.events.push(e.type); } };
  const ctx = { Event: class { constructor(t){ this.type = t; } }, firebase:{ auth: () => ({ currentUser:{ getIdToken: async () => 't' } }) }, fetch: () => new Promise(r => answers.push(r)) };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync('private-media.js', 'utf8'), ctx);
  const tick = () => new Promise(r => setImmediate(r)), reply = (i, ok, body) => answers[i]({ ok, json: async () => body });
  ctx.B3PrivateMedia.attach({ querySelectorAll: () => [el] }); await tick(); reply(0, false, { error:'No access.' }); await tick();
  assert.equal(el.dataset.privateError, 'No access.'); assert.deepEqual(el.events, ['privatemediaerror']);
  ctx.B3PrivateMedia.retry(el); await tick(); ctx.B3PrivateMedia.retry(el); await tick();
  reply(2, true, { url:'https://new' }); await tick(); reply(1, true, { url:'https://old' }); await tick();
  assert.equal(el.src, 'https://new'); assert.equal(el.dataset.privateReady, 'true'); assert.equal(el.dataset.privateError, undefined);
});
