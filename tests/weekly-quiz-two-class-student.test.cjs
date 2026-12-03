'use strict';
// A boy in two classes (B5 ET Morning and Afternoon, ET and WT) signs in to one and is given a quiz in the OTHER.
// The page names the class the quiz belongs to; the server honors it only if he really is an active member of that class.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { weeklyQuizStudentAction } = require('../backend/functions/weekly-quiz-student-core.cjs');

const student = { b3StudentRole: 'student', b3StudentId: 'student_a', b3ClassId: 'alpha' };
const quiz = (cls, title) => ({ classId: cls, started: true, mode: 'test', quizSnapshot: { title, questions: [{ q: 'Synthetic question?', choices: ['A', 'B'], correctIndex: 1 }] } });
function fixture() {
  const data = {
    'b3Games/students/student_a/profile': { name: 'Synthetic Student', classId: 'alpha' },
    'b3Games/students/student_a/memberships': { alpha: { workspaceId: 'b3-2026', classId: 'alpha', active: true }, beta: { workspaceId: 'b3-2026', classId: 'beta', active: true } },
    'b3Games/students/student_b/profile': { name: 'Other Synthetic Student', classId: 'beta' },
    'b3Games/students/student_b/memberships': { beta: { workspaceId: 'b3-2026', classId: 'beta', active: true } },
    'b3Games/workspaces/b3-2026/classes/alpha': { active: true, toolGrants: { 'weekly-quiz': true }, members: { student_a: { active: true } } },
    'b3Games/workspaces/b3-2026/classes/beta': { active: true, toolGrants: { 'weekly-quiz': true }, members: { student_a: { active: true }, student_b: { active: true } } },
    'b3Games/workspaces/b3-2026/classes/gamma': { active: true, toolGrants: { 'weekly-quiz': true }, members: { student_b: { active: true } } },
    'b3Quiz/classes/alpha/launches/quiz_alpha': quiz('alpha', 'Alpha Quiz'),
    'b3Quiz/classes/beta/launches/quiz_beta': quiz('beta', 'Beta Quiz'),
    'b3Quiz/classes/beta/settings/activeLaunchByClass/beta': 'quiz_beta',
    'b3Quiz/classes/gamma/launches/quiz_gamma': quiz('gamma', 'Gamma Quiz'),
  };
  const read = p => {
    if (Object.prototype.hasOwnProperty.call(data, p)) return structuredClone(data[p]);
    const anc = Object.keys(data).filter(k => p.startsWith(k + '/')).sort((a, b) => b.length - a.length)[0];
    if (anc) { let v = structuredClone(data[anc]); for (const part of p.slice(anc.length + 1).split('/')) v = v && v[part]; return v === undefined ? null : structuredClone(v); }
    const prefix = p + '/', hits = Object.entries(data).filter(([k]) => k.startsWith(prefix));
    if (hits.length) { const out = {}; for (const [k, v] of hits) { const rest = k.slice(prefix.length).split('/'); let n = out; while (rest.length > 1) { const part = rest.shift(); n = n[part] || (n[part] = {}); } n[rest[0]] = structuredClone(v); } return out; }
    return null;
  };
  const write = (p, v) => { data[p] = structuredClone(v); };
  return { data, get: async p => read(p), set: async (p, v) => write(p, v), tx: async (p, fn) => { const cur = read(p), next = fn(cur); if (next === undefined) return { committed: false, snapshot: { val: () => cur } }; write(p, next); return { committed: true, snapshot: { val: () => next } }; } };
}
const act = (fx, decoded, body) => weeklyQuizStudentAction({ ...fx, decoded, body, now: 1700000000000 });

test('signed in to alpha, a boy opens and answers a quiz of his other class beta when the page names beta', async () => {
  const fx = fixture();
  await assert.rejects(act(fx, student, { action: 'launch', launchId: 'quiz_beta' }), { status: 403 });        // not named: refused as before
  const opened = await act(fx, student, { action: 'launch', launchId: 'quiz_beta', classId: 'beta' });
  assert.equal(opened.launch.classId, 'beta');
  await act(fx, student, { action: 'answer', launchId: 'quiz_beta', classId: 'beta', questionIndex: 0, choiceIndex: 1 });
  assert.equal((await fx.get('b3Quiz/classes/beta/responses/quiz_beta/student_a/0')).correct, true);          // his answer goes to beta
  assert.equal(await fx.get('b3Quiz/classes/alpha/responses/quiz_beta/student_a/0'), null);
  await act(fx, student, { action: 'complete', launchId: 'quiz_beta', classId: 'beta' });
  assert.ok(await fx.get('b3Quiz/classes/beta/completions/quiz_beta/student_a'));                              // and so does his mark
  // His own class works the same with or without naming it.
  assert.equal((await act(fx, student, { action: 'launch', launchId: 'quiz_alpha' })).launch.classId, 'alpha');
  assert.equal((await act(fx, student, { action: 'launch', launchId: 'quiz_alpha', classId: 'alpha' })).launch.classId, 'alpha');
});

test('the other class\'s assignments and history are listed when that class is named', async () => {
  const fx = fixture();
  const mine = await act(fx, student, { action: 'assignments' });
  assert.ok(!mine.assignments.some(r => r.id === 'quiz_beta'));
  const theirs = await act(fx, student, { action: 'assignments', classId: 'beta' });
  assert.ok(theirs.assignments.some(r => r.id === 'quiz_beta' && r.launch.classId === 'beta'));
});

test('a class he is not really in is still refused, however the page names it', async () => {
  const fx = fixture();
  await assert.rejects(act(fx, student, { action: 'launch', launchId: 'quiz_gamma', classId: 'gamma' }), { status: 403 });   // never a member
  fx.data['b3Games/students/student_a/memberships'].beta.active = false;                                                       // membership switched off
  await assert.rejects(act(fx, student, { action: 'launch', launchId: 'quiz_beta', classId: 'beta' }), { status: 403 });
  fx.data['b3Games/students/student_a/memberships'].beta.active = true;
  fx.data['b3Games/workspaces/b3-2026/classes/beta'].members.student_a.active = false;                                         // switched off on beta's roster
  await assert.rejects(act(fx, student, { action: 'launch', launchId: 'quiz_beta', classId: 'beta' }), { status: 403 });
  fx.data['b3Games/workspaces/b3-2026/classes/beta'].members.student_a.active = true;
  fx.data['b3Games/workspaces/b3-2026/classes/beta'].toolGrants = {};                                                          // beta has no Weekly Quiz
  await assert.rejects(act(fx, student, { action: 'launch', launchId: 'quiz_beta', classId: 'beta' }), { status: 403 });
  fx.data['b3Games/workspaces/b3-2026/classes/beta'].toolGrants = { 'weekly-quiz': true };
  fx.data['b3Games/workspaces/b3-2026/classes/beta'].members.student_a.toolAccess = { 'weekly-quiz': false };                 // Weekly Quiz off for him in beta
  await assert.rejects(act(fx, student, { action: 'launch', launchId: 'quiz_beta', classId: 'beta' }), { status: 403 });
  delete fx.data['b3Games/workspaces/b3-2026/classes/beta'].members.student_a.toolAccess;
  await assert.rejects(act(fx, student, { action: 'launch', launchId: 'quiz_beta', classId: '../x' }), { status: 403 });       // a badly formed name is not trusted
  // A boy in only one class is not helped by naming another, and a teacher token is still refused.
  await assert.rejects(act(fx, { ...student, b3StudentId: 'student_b', b3ClassId: 'beta' }, { action: 'launch', launchId: 'quiz_alpha', classId: 'alpha' }), { status: 403 });
  await assert.rejects(act(fx, { ...student, b3StudentRole: 'teacher' }, { action: 'launch', launchId: 'quiz_beta', classId: 'beta' }), { status: 401 });
  // A quiz targeted at other boys only is still refused, even in his own other class.
  fx.data['b3Quiz/classes/beta/launches/quiz_beta'].targetStudents = { student_b: true };
  await assert.rejects(act(fx, student, { action: 'launch', launchId: 'quiz_beta', classId: 'beta' }), { status: 403 });
});

test('the staging copy of the quiz function has the same class rule as the live one', () => {
  for (const rel of ['backend/functions/weekly-quiz-student-core.cjs', 'backend/functions-staging/weekly-quiz-student-core.cjs']) {
    const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.match(src, /async function authorizeStudent\(\{decoded,get,requestedClassId\}\)/, rel);
    assert.match(src, /const classId=wanted&&wanted!==tokenClassId&&validKey\(wanted\)\?wanted:tokenClassId;/, rel);
    assert.match(src, /authorizeStudent\(\{decoded,get,requestedClassId:body\.classId\}\)/, rel);
  }
});
