// Regression: if poll.js (or any Class Pointer script) fails to load on a boy's page, it is retried, and if it still fails the teacher is told which boy.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const src = fs.readFileSync(__dirname + '/../class-pointer-prototype/activity-share.js', 'utf8');
const block = src.slice(src.indexOf('// <script-retry>'), src.indexOf('// </script-retry>'));
const report = src.match(/const reportScriptFailures=[^\n]*\n/)[0];
assert.ok(block.length > 100 && report, 'loader markers present');

function harness(failuresPerUrl) {
  const tried = [], sent = [];
  const window = { ClassPointerBridge: { sendTeacher: m => { sent.push(m); return true } } };
  const load = url => { tried.push(url); const base = url.split('?')[0]; failuresPerUrl[base] = (failuresPerUrl[base] ?? 0) - 1; return failuresPerUrl[base] >= 0 ? Promise.reject(new Error('x')) : Promise.resolve() };
  const ctx = vm.createContext({ window, load, setTimeout: (f) => setImmediate(f), Promise, console });
  vm.runInContext(block + report + ';this.loadRetry=loadRetry;this.fails=classPointerScriptFailures;this.report=reportScriptFailures', ctx);
  return { ctx, tried, sent };
}

test('a script that fails once is retried and loads; nothing is reported', async () => {
  const h = harness({ 'https://x/poll.js': 1 });
  await h.ctx.loadRetry('https://x/poll.js?v=1', [0, 0]);
  assert.equal(h.tried.length, 2); assert.match(h.tried[1], /retry=1/); assert.deepEqual([...h.ctx.fails], []);
  h.ctx.report(); assert.equal(h.sent.length, 0);
});

test('a script that never loads is tried 3 times, then reported by name to the teacher', async () => {
  const h = harness({ 'https://x/class-pointer-prototype/poll.js': 99 });
  await assert.rejects(h.ctx.loadRetry('https://x/class-pointer-prototype/poll.js?v=1', [0, 0]));
  assert.equal(h.tried.length, 3); assert.deepEqual([...h.ctx.fails], ['poll.js']);
  h.ctx.report(); assert.deepEqual(JSON.parse(JSON.stringify(h.sent)), [{ type: 'scripts-failed', scripts: ['poll.js'] }]);
});

test('the page reports again on every admission (a reconnect is a new connection to the teacher)', () => {
  assert.match(src, /message\.type==='present'\)\{noteReached\(room\);admitted=true;connectingSince=0;reportScriptFailures\(\)/);
  assert.equal((src.match(/await load\(new URL\('class-pointer-prototype\//g) || []).length, 0, 'every Class Pointer script goes through loadRetry');
});

// Teacher side: noteScriptFailures keeps only safe file names and the dashboard / poll list name the boy.
test('teacher keeps only safe script names, and the dashboard and poll list show the boy', () => {
  const cls = fs.readFileSync(__dirname + '/../class-pointer-prototype/classroom.js', 'utf8');
  const fn = cls.slice(cls.indexOf('function noteScriptFailures'), cls.indexOf('function cleanActivity'));
  let rosters = 0; const ctx = vm.createContext({ roster: () => rosters++ }); vm.runInContext(fn + ';this.f=noteScriptFailures', ctx);
  const m = { admitted: true }; ctx.f(m, { scripts: ['poll.js', '<img>.js', 5, 'poll-core.js', '../x.js'] });
  assert.deepEqual([...m.scriptsFailed], ['poll.js', 'poll-core.js']); assert.equal(rosters, 1);
  ctx.f(m, { scripts: [] }); assert.equal(m.scriptsFailed, null);
  const nope = { admitted: false }; ctx.f(nope, { scripts: ['poll.js'] }); assert.equal(nope.scriptsFailed, undefined);
  assert.equal((cls.match(/scripts-failed'\)\{noteScriptFailures/g) || []).length, 2, 'both presence and classroom students are handled');
  assert.match(fs.readFileSync(__dirname + '/../class-pointer-prototype/teacher-dashboard.js', 'utf8'), /can’t get polls/);
  assert.match(fs.readFileSync(__dirname + '/../class-pointer-prototype/poll.js', 'utf8'), /can’t get polls/);
});

test('the roster list the dashboard reads carries scriptsFailed (a copy that dropped it hid the warning on staging)', () => {
  const cls = fs.readFileSync(__dirname + '/../class-pointer-prototype/classroom.js', 'utf8');
  const list = cls.slice(cls.indexOf('window.ClassPointerRoster={'), cls.indexOf('levelForName(name)'));
  assert.equal((list.match(/scriptsFailed:/g) || []).length, 2, 'members and presence entries both carry it');
});
