'use strict';
// Weekly Quiz settings: change answers, show-if-right, pacing, timer, presence (server rules).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { weeklyQuizStudentAction, settingsOf } = require('../backend/functions/weekly-quiz-student-core.cjs');

const student = { b3StudentRole: 'student', b3StudentId: 'student_a', b3ClassId: 'alpha' };
const T0 = 1700000000000;
function fixture(launchExtra) {
  const data = {
    'b3Quiz/classes/alpha/settings/studentAssignments/student_a/q1': { kind: 'anytime', classId: 'alpha', assignedAt: 1 },
    'b3Games/students/student_a/profile': { name: 'Synthetic Student', classId: 'alpha' },
    'b3Games/students/student_a/memberships': { alpha: { workspaceId: 'b3-2026', classId: 'alpha', active: true } },
    'b3Games/workspaces/b3-2026/classes/alpha': { active: true, toolGrants: { 'weekly-quiz': true }, members: { student_a: { active: true } } },
    'b3Quiz/classes/alpha/launches/q1': Object.assign({
      classId: 'alpha', started: true, mode: 'paced', strictLocks: true, activeQuestion: 0,
      questionStates: { 0: { open: true, openedAt: T0 }, 1: { open: true, openedAt: T0 } },
      quizSnapshot: { title: 'Q', questions: [
        { q: 'One?', choices: ['A', 'B', 'C'], correctIndex: 0 },
        { q: 'Two?', choices: ['A', 'B', 'C'], correctIndex: 1 }
      ] }
    }, launchExtra || {})
  };
  const walk = path => path.split('/');
  const read = path => { let v = data; for (const p of walk(path)) { v = v && v[p]; } if (v === undefined) { const k = Object.keys(data).filter(x => path.startsWith(x + '/')).sort((a, b) => b.length - a.length)[0]; if (k) { v = data[k]; for (const p of path.slice(k.length + 1).split('/')) v = v && v[p]; } } return v === undefined ? null : structuredClone(v); };
  const write = (path, value) => { const parts = walk(path), key = parts.pop(); let parent = data; for (const p of parts) parent = parent[p] || (parent[p] = {}); if (parent === data) { data[key] = structuredClone(value); return; } parent[key] = structuredClone(value); };
  // The flat keys above hold nested data; keep reads/writes simple by addressing launch fields through the launch object.
  const launchPath = 'b3Quiz/classes/alpha/launches/q1';
  const entryPath = 'b3Quiz/classes/alpha/settings/studentAssignments/student_a/q1';
  const get = async path => {
    if (path.startsWith(entryPath + '/')) { let v = data[entryPath]; for (const p of path.slice(entryPath.length + 1).split('/')) v = v && v[p]; return v === undefined ? null : structuredClone(v); } if (path.startsWith(launchPath + '/')) { let v = data[launchPath]; for (const p of path.slice(launchPath.length + 1).split('/')) v = v && v[p]; return v === undefined ? null : structuredClone(v); } if (Object.prototype.hasOwnProperty.call(data, path)) return structuredClone(data[path]);
    const prefix = path + '/', kids = Object.entries(data).filter(([k]) => k.startsWith(prefix));
    if (kids.length) { const out = {}; for (const [k, v] of kids) { const rest = k.slice(prefix.length).split('/'); let n = out; while (rest.length > 1) { const part = rest.shift(); n = n[part] || (n[part] = {}); } n[rest[0]] = structuredClone(v); } return out; }
    return read(path); };
  const set = async (path, value) => {
    if (path.startsWith(entryPath + '/')) { const parts = path.slice(entryPath.length + 1).split('/'), key = parts.pop(); let n = data[entryPath]; for (const p of parts) n = n[p] || (n[p] = {}); n[key] = structuredClone(value); return; } if (path.startsWith(launchPath + '/')) { const parts = path.slice(launchPath.length + 1).split('/'), key = parts.pop(); let n = data[launchPath]; for (const p of parts) n = n[p] || (n[p] = {}); n[key] = structuredClone(value); } else data[path] = structuredClone(value); };
  const tx = async (path, update) => { const cur = await get(path), next = update(cur); if (next === undefined) return { committed: false }; await set(path, next); return { committed: true }; };
  return { data, get, set, tx };
}
const entryOf = fx => fx.data['b3Quiz/classes/alpha/settings/studentAssignments/student_a/q1'];
const act = (fx, body, now = T0 + 1000) => weeklyQuizStudentAction({ ...fx, decoded: student, body, now });

test('settings default to today\'s behaviour and are clamped', () => {
  assert.deepEqual(settingsOf({}), { changeAnswers: 'no', showCorrect: 'reveal', pacing: 'self', timerSec: 0 });
  assert.deepEqual(settingsOf({ settings: { changeAnswers: 'bogus', showCorrect: 'now', pacing: 'teacher', timerSec: 99999 } }), { changeAnswers: 'no', showCorrect: 'now', pacing: 'teacher', timerSec: 3600 });
});

test('no settings: a second answer is refused (unchanged behaviour)', async () => {
  const fx = fixture();
  await act(fx, { action: 'answer', launchId: 'q1', questionIndex: 0, choiceIndex: 1 });
  await assert.rejects(act(fx, { action: 'answer', launchId: 'q1', questionIndex: 0, choiceIndex: 0 }), { status: 409 });
});

test('change answers allowed: the new answer replaces the old one until he finishes', async () => {
  const fx = fixture({ settings: { changeAnswers: 'finish' } });
  await act(fx, { action: 'answer', launchId: 'q1', questionIndex: 0, choiceIndex: 1 });
  const res = await act(fx, { action: 'answer', launchId: 'q1', questionIndex: 0, choiceIndex: 0 });
  assert.equal(res.changed, true);
  const saved = await fx.get('b3Quiz/classes/alpha/responses/q1/student_a/0');
  assert.equal(saved.choiceIndex, 0); assert.equal(saved.correct, true); assert.equal(saved.changes, 1);
  await act(fx, { action: 'answer', launchId: 'q1', questionIndex: 1, choiceIndex: 1 });
  await act(fx, { action: 'complete', launchId: 'q1' });
  await assert.rejects(act(fx, { action: 'answer', launchId: 'q1', questionIndex: 0, choiceIndex: 2 }), { status: 409 }); // after Finish
});

test('change until the teacher locks: a locked question cannot be changed; a teacher-adjusted answer cannot either', async () => {
  const fx = fixture({ settings: { changeAnswers: 'lock' } });
  await act(fx, { action: 'answer', launchId: 'q1', questionIndex: 0, choiceIndex: 1 });
  fx.data['b3Quiz/classes/alpha/launches/q1'].questionStates[0].open = false;
  await assert.rejects(act(fx, { action: 'answer', launchId: 'q1', questionIndex: 0, choiceIndex: 0 }), { status: 409 });
  await act(fx, { action: 'answer', launchId: 'q1', questionIndex: 1, choiceIndex: 1 });
  const r = await fx.get('b3Quiz/classes/alpha/responses/q1/student_a/1'); r.adjusted = true; await fx.set('b3Quiz/classes/alpha/responses/q1/student_a/1', r);
  await assert.rejects(act(fx, { action: 'answer', launchId: 'q1', questionIndex: 1, choiceIndex: 0 }), { status: 409 });
});

test('show right away: he sees right/wrong on his own answers but never the key; at the end only after finishing', async () => {
  const fx = fixture({ settings: { showCorrect: 'now' } });
  await act(fx, { action: 'answer', launchId: 'q1', questionIndex: 0, choiceIndex: 1 });
  const out = await act(fx, { action: 'launch', launchId: 'q1' });
  assert.equal(out.responses[0].correct, false);
  assert.equal(out.launch.quizSnapshot.questions[0].correctIndex, undefined);

  const fy = fixture({ settings: { showCorrect: 'end' } });
  await act(fy, { action: 'answer', launchId: 'q1', questionIndex: 0, choiceIndex: 0 });
  const mid = await act(fy, { action: 'launch', launchId: 'q1' });
  assert.equal(mid.responses[0].correct, undefined); assert.equal(mid.launch.quizSnapshot.questions[0].correctIndex, undefined);
  await act(fy, { action: 'answer', launchId: 'q1', questionIndex: 1, choiceIndex: 1 });
  const done = await act(fy, { action: 'complete', launchId: 'q1' });
  assert.equal(done.completion.correct, 2);
  const after = await act(fy, { action: 'launch', launchId: 'q1' });
  assert.equal(after.responses[0].correct, true); assert.equal(after.launch.quizSnapshot.questions[0].correctIndex, 0);
});

test('teacher-paced timer: answers after the time are refused; a timed-out question does not block finishing', async () => {
  const fx = fixture({ settings: { pacing: 'teacher', timerSec: 30 } });
  await act(fx, { action: 'answer', launchId: 'q1', questionIndex: 0, choiceIndex: 0 }, T0 + 20000);
  await assert.rejects(act(fx, { action: 'answer', launchId: 'q1', questionIndex: 1, choiceIndex: 1 }, T0 + 40000), { status: 409, message: /Time is up/ });
  const done = await act(fx, { action: 'complete', launchId: 'q1' }, T0 + 40000);
  assert.equal(done.ok, true); assert.equal(done.completion.completedAt, T0 + 40000);
});

test('self-paced timer starts on his first look (start) and runs per boy', async () => {
  const fx = fixture({ settings: { pacing: 'self', timerSec: 20 } });
  const s = await act(fx, { action: 'start', launchId: 'q1', questionIndex: 0 }, T0 + 1000);
  assert.equal(s.startedAt, T0 + 1000);
  assert.equal((await act(fx, { action: 'start', launchId: 'q1', questionIndex: 0 }, T0 + 9000)).startedAt, T0 + 1000); // recorded once
  await assert.rejects(act(fx, { action: 'answer', launchId: 'q1', questionIndex: 0, choiceIndex: 0 }, T0 + 30000), { status: 409 });
  await act(fx, { action: 'answer', launchId: 'q1', questionIndex: 1, choiceIndex: 1 }, T0 + 30000); // question 2's clock begins with his first answer
  const launch = await act(fx, { action: 'launch', launchId: 'q1' }, T0 + 31000);
  assert.equal(launch.launch.myTimers[0], T0 + 1000);
});

test('presence: opening the quiz leaves a note for the teacher, at most once a minute, and never after he finished', async () => {
  const fx = fixture();
  await act(fx, { action: 'launch', launchId: 'q1' }, T0 + 1000);
  assert.equal(entryOf(fx).lastSeen, T0 + 1000);
  await act(fx, { action: 'launch', launchId: 'q1' }, T0 + 5000);
  assert.equal(entryOf(fx).lastSeen, T0 + 1000); // throttled
  await act(fx, { action: 'launch', launchId: 'q1' }, T0 + 60000);
  assert.equal(entryOf(fx).lastSeen, T0 + 60000);
  assert.equal(fx.data['b3Quiz/classes/alpha/launches/q1'].presence, undefined);   // never written into the launch itself
});

test('staging copy of the student function matches the live one apart from the class lookup', () => {
  const live = fs.readFileSync(require.resolve('../backend/functions/weekly-quiz-student-core.cjs'), 'utf8');
  const stg = fs.readFileSync(require.resolve('../backend/functions-staging/weekly-quiz-student-core.cjs'), 'utf8');
  const strip = s => s.replace(/const \{readClassForStudent\}[^\n]*\n/, '').replace(/\n\s*\/\/ Active flag[\s\S]*?readClassForStudent\(get,classId,studentId\)/, '\n    CLASS').replace(/\n\s*get\(`b3Games\/workspaces\/b3-2026\/classes\/\$\{classId\}`\)/, '\n    CLASS');
  assert.equal(strip(live), strip(stg));
});

test('giving a quiz: boys can change answers until they hand in, unless the teacher says no; "Right away" turns it off', () => {
  const vm = require('node:vm'), src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'weekly-quiz', 'teacher-live.js'), 'utf8');
  const part = src.slice(src.indexOf('const QSET_DEFAULT'), src.indexOf('function liveSettings()'));
  const els = { giveShow: { value: 'reveal' }, giveChange: { value: 'finish', dataset: {} } }, ctx = { esc: s => String(s), byId: id => els[id], document: {} };
  vm.createContext(ctx); vm.runInContext(part, ctx);
  const html = ctx.qsetFormHtml('give', '');
  assert.match(html, /<option value="finish" selected>Until he presses Finish/);
  assert.match(html, /<select id="giveShow" onchange="qsetShowPicked\('give'\)">/);
  assert.equal(ctx.qsetNormalize({}).changeAnswers, 'no', 'an older quiz without settings shows what the server really does');
  ctx.qsetShowPicked('give'); assert.equal(els.giveChange.value, 'finish');
  els.giveShow.value = 'now'; ctx.qsetShowPicked('give'); assert.equal(els.giveChange.value, 'no');
  els.giveChange.value = 'finish'; els.giveChange.dataset.picked = '1'; ctx.qsetShowPicked('give'); assert.equal(els.giveChange.value, 'finish', 'his own choice stays');
});
