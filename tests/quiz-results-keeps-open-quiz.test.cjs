// Quiz Center Results: the quiz the teacher opened stays open. "Quiz history" starts on "This Week", and an older quiz was replaced by the
// newest quiz of this week as soon as it was opened. Runs the real functions of teacher.html with fake page parts; fictional quizzes only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const html = fs.readFileSync(__dirname + '/../weekly-quiz/teacher.html', 'utf8').replace(/\r\n/g, '\n');
const from = a => { const i = html.indexOf('\n' + a); assert.ok(i >= 0, a); return i + 1; };
const history = html.slice(from('function renderLaunchHistory('), from("// ---------- One student's marks on every quiz"));
const oneLine = a => html.slice(from(a)).split('\n')[0];
const DAY = 864e5, now = Date.now();
function page({ date = 'week', cls = 'all', search = '', launches } = {}) {
  const items = [], opened = [];
  const box = { _h: '', get innerHTML() { return this._h; }, set innerHTML(v) { this._h = v; items.length = 0; }, appendChild(e) { items.push(e); } };
  const els = { launchHistory: box, resultsClassFilter: { value: cls }, resultsDateFilter: { value: date }, resultsQuizSearch: { value: search }, resultsStudentFilter: { value: 'x' } };
  const quiz = (title, ago, classId = 'c1') => ({ classId, createdAt: now - ago * DAY, quizSnapshot: { title } });
  const ctx = { document: { getElementById: id => els[id] || null, createElement: () => ({}) }, allLaunches: launches || { old: quiz('Older quiz', 20), new1: quiz('Newest quiz', 0), new2: quiz('Other class quiz', 0.0001, 'c2') },
    resultsLaunchId: '', renderPendingAssignments() {}, renderResults() { opened.push(ctx.resultsLaunchId); }, esc: String, classLabel: String, fmtDate: t => new Date(t).toDateString(), roster: {}, console, Date, Object, Number, String };
  vm.createContext(ctx); vm.runInContext(history + '\n' + oneLine('function openResultsLaunch(') + '\n' + oneLine('function setTableClass('), ctx);
  return { ctx, els, opened, list: () => items.map(e => (/<span>([^<]*)<\/span>/.exec(e.innerHTML) || [])[1]), active: () => items.filter(e => /active/.test(e.className)).map(e => (/<span>([^<]*)<\/span>/.exec(e.innerHTML) || [])[1]),
    change: id => vm.runInContext(new RegExp('id="' + id + '"[^>]*on(?:change|input)="([^"]*)"').exec(html)[1], ctx) };
}

test('an older quiz opened with "This Week" chosen is the quiz shown, and is marked in the list', () => {
  const p = page(); p.ctx.openResultsLaunch('old');
  assert.equal(p.ctx.resultsLaunchId, 'old'); assert.deepEqual(p.opened, ['old'], 'no other quiz is drawn, not even for a moment');
  assert.deepEqual(p.active(), ['Older quiz']); assert.equal(p.list()[0], 'Older quiz'); assert.equal(p.list().length, 3, 'the quizzes of this week are listed too, once each');
});
test('new answers, or a new quiz, do not move him to another quiz', () => {
  const p = page(); p.ctx.openResultsLaunch('old');
  p.ctx.allLaunches.brandNew = { classId: 'c1', createdAt: now + 1, quizSnapshot: { title: 'Brand new' } };
  p.ctx.renderLaunchHistory(); p.ctx.renderLaunchHistory(); assert.equal(p.ctx.resultsLaunchId, 'old');
});
test('it also stays when no quiz at all matches the filters', () => {
  const p = page({ date: 'today', search: 'nothing' }); p.ctx.openResultsLaunch('old');
  assert.equal(p.ctx.resultsLaunchId, 'old'); assert.deepEqual(p.list(), ['Older quiz']);
});
test('as before: with none open, or the open one deleted, the newest listed quiz opens', () => {
  const p = page(); p.ctx.renderLaunchHistory(); assert.equal(p.ctx.resultsLaunchId, 'new1');
  p.ctx.openResultsLaunch('old'); delete p.ctx.allLaunches.old; p.ctx.renderLaunchHistory(); assert.equal(p.ctx.resultsLaunchId, 'new1');
  assert.deepEqual(page({ launches: {} }).list(), []);
});
test('as before: when he changes a filter, the first quiz of that list opens', () => {
  for (const id of ['resultsDateFilter', 'resultsQuizSearch']) {
    const p = page({ date: 'all' }); p.ctx.openResultsLaunch('old');
    if (id === 'resultsDateFilter') p.els[id].value = 'week'; else p.els[id].value = 'newest';
    p.change(id); assert.equal(p.ctx.resultsLaunchId, 'new1', id); assert.ok(!p.list().includes('Older quiz'), id);
  }
  const p = page(); p.ctx.openResultsLaunch('old'); p.ctx.setTableClass('c2'); assert.equal(p.ctx.resultsLaunchId, 'new2');
  const q = page(); q.ctx.openResultsLaunch('old'); q.els.resultsClassFilter.value = 'c2'; q.change('resultsClassFilter'); assert.equal(q.ctx.resultsLaunchId, 'new2');
});
