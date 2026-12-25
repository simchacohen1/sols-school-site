'use strict';
// Live competitions (shared/live-scores.js + the helper inside activities): Start / Stop / Reset, once-a-second sending, ranking, wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const L = require('../shared/live-scores.js');
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

// A clock with timers, and a pretend database board shared by the teacher and the boys.
function world() {
  let time = 1e6, seq = 0; const timers = new Map();
  const clock = {
    now: () => time, setTimeout: (f, ms) => { timers.set(++seq, { f, at: time + ms }); return seq; }, clearTimeout: id => timers.delete(id),
    async pass(ms) {
      const end = time + ms;
      for (;;) {
        await settle();
        const next = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]); time = Math.max(time, next[1].at); next[1].f();
      }
      time = end; await settle();
    }
  };
  const db = { state: null, scores: {}, names: {}, writes: [], boardReaders: 0, refuse: 0 };
  const stateFns = new Set(), boardFns = new Set();
  const tellBoard = () => boardFns.forEach(f => f({ scores: { ...db.scores }, names: { ...db.names } }));
  const setState = s => { db.state = s; stateFns.forEach(f => f(s && { ...s })); };
  const store = me => ({
    watchState: cb => { stateFns.add(cb); cb(db.state && { ...db.state }); return () => stateFns.delete(cb); },
    watchBoard: cb => { db.boardReaders++; boardFns.add(cb); cb({ scores: { ...db.scores }, names: { ...db.names } }); return () => { db.boardReaders--; boardFns.delete(cb); }; },
    readMine: async () => { if (db.unread > 0) { db.unread--; throw new Error('offline'); } return db.scores[me] || null; },
    writeMine: async (s, r) => { if (db.refuse > 0) { db.refuse--; throw new Error('refused'); } db.writes.push({ me, s, r, at: time }); db.scores[me] = { s, r, at: time }; tellBoard(); },
    roster: async () => ({ a: 'Avi', b: 'Berel', c: 'Chaim' }),
    write: async (s, x) => { if (db.refuse > 0) { db.refuse--; throw new Error('refused'); } if (x.clear) db.scores = {}; if (x.names !== undefined) db.names = x.names || {}; setState({ ...s, endedAt: s.endedAt === 'now' ? time : s.endedAt }); tellBoard(); }
  });
  const make = (kind, me) => { const views = []; const g = L[kind]({ ...clock, me, store: store(me), onView: v => views.push(v) }); return { ...g, views }; };
  return { clock, db, setState, make };
}

test('scores count only between Start and Stop, and everyone starts at the same moment', async () => {
  const w = world(), t = w.make('teacher'), a = w.make('student', 'a'), b = w.make('student', 'b');
  assert.equal(a.view().phase, 'off'); assert.equal(a.score('add', 10), false, 'no competition');
  await t.open(); await w.clock.pass(0);
  assert.equal(a.view().phase, 'ready'); assert.equal(a.score('add', 10), false, 'before Start');
  assert.deepEqual(t.view().rows.map(r => [r.name, r.score]), [['Avi', 0], ['Berel', 0]], 'the teacher sees who is ready');
  await t.start();
  assert.equal(a.view().phase, 'countdown'); assert.equal(a.score('add', 10), false, 'during 3-2-1');
  await w.clock.pass(L.COUNTDOWN_MS - 1);
  assert.equal(a.view().phase, 'countdown'); assert.equal(b.view().phase, 'countdown');
  await w.clock.pass(1);
  assert.equal(a.view().phase, 'running'); assert.equal(b.view().phase, 'running');
  assert.equal(a.score('add', 10), true); assert.equal(a.score('add', 5), true);
  await w.clock.pass(1000);
  assert.deepEqual(t.view().rows.map(r => [r.name, r.score, r.medal]), [['Avi', 15, '🥇'], ['Berel', 0, '']]);
  await t.stop();
  assert.equal(a.view().phase, 'ended'); assert.equal(a.score('add', 10), false, 'after Stop');
  await w.clock.pass(3000); assert.equal(w.db.scores.a.s, 15);
});

test('low cost: at most one score record a second per boy, none while nobody scores, and the last points before Stop still arrive', async () => {
  const w = world(), t = w.make('teacher'), a = w.make('student', 'a');
  await t.open(); await t.start(); await w.clock.pass(L.COUNTDOWN_MS + 2000);
  w.db.writes.length = 0;
  for (let i = 0; i < 50; i++) { a.score('add', 1); await w.clock.pass(100); }
  assert.ok(w.db.writes.length <= 6, 'five seconds of tapping sent ' + w.db.writes.length);
  for (let i = 1; i < w.db.writes.length; i++) assert.ok(w.db.writes[i].at - w.db.writes[i - 1].at >= L.SEND_GAP_MS);
  await w.clock.pass(2000);
  const sent = w.db.writes.length; assert.equal(w.db.scores.a.s, 50);
  await w.clock.pass(600000); assert.equal(w.db.writes.length, sent, 'silence costs nothing');
  a.score('add', 1); a.score('add', 1); await t.stop(); await settle();
  assert.equal(w.db.scores.a.s, 52);
});

test('Reset starts a new round from 0; Start after Stop goes on with the same scores', async () => {
  const w = world(), t = w.make('teacher'), a = w.make('student', 'a');
  await t.open(); await t.start(); await w.clock.pass(L.COUNTDOWN_MS); a.score('add', 30); await w.clock.pass(1000);
  await t.stop(); await t.start(); await w.clock.pass(L.COUNTDOWN_MS); a.score('add', 5); await w.clock.pass(1000);
  assert.equal(t.view().rows[0].score, 35);
  const round = t.view().round;
  await t.reset(); await w.clock.pass(0);
  assert.equal(t.view().phase, 'ready'); assert.equal(t.view().round, round + 1); assert.equal(a.view().score, 0);
  assert.deepEqual(t.view().rows.map(r => r.score), [0]);
});

test('a boy who refreshes keeps his score; setScore sets the total; silly points are held in', async () => {
  const w = world(), t = w.make('teacher'), a = w.make('student', 'a');
  await t.open(); await t.start(); await w.clock.pass(L.COUNTDOWN_MS); a.score('add', 40); await w.clock.pass(1000); a.stop();
  const again = w.make('student', 'a'); assert.equal(again.score('add', 1), true, 'points while his old score loads are not lost');
  await w.clock.pass(1000);
  assert.equal(again.view().score, 41);
  again.score('set', 7); assert.equal(again.view().score, 7);
  again.score('add', -50); assert.equal(again.view().score, 0);
  again.score('add', 1e9); assert.equal(again.view().score, 1000);
  assert.equal(again.score('add', NaN), false);
});

test('weak internet: a saved score that cannot be read is asked for again, never replaced by 0', async () => {
  const w = world(), t = w.make('teacher'), a = w.make('student', 'a');
  await t.open(); await t.start(); await w.clock.pass(L.COUNTDOWN_MS); a.score('add', 40); await w.clock.pass(1000); a.stop();
  w.db.unread = 2; const before = w.db.writes.length;
  const again = w.make('student', 'a'); again.score('add', 5);
  await w.clock.pass(1500);
  assert.equal(w.db.writes.length, before, 'nothing is sent while his saved score is unknown'); assert.equal(w.db.scores.a.s, 40);
  await w.clock.pass(6000);
  assert.equal(again.view().score, 45); assert.equal(w.db.scores.a.s, 45);
});

test('boys read the other scores only while the teacher shows the board', async () => {
  const w = world(), t = w.make('teacher'), a = w.make('student', 'a');
  await t.open(); await w.clock.pass(0);
  assert.equal(w.db.boardReaders, 1, 'the teacher only'); assert.equal(a.view().show, false);
  await t.show(true); assert.equal(w.db.boardReaders, 2); assert.equal(a.view().show, true); assert.equal(a.view().rows[0].name, 'Avi');
  await t.show(false); assert.equal(w.db.boardReaders, 1); assert.equal(a.view().rows.length, 0);
  await t.close(); assert.equal(w.db.boardReaders, 0); assert.equal(a.view().phase, 'off');
});

test('a teacher whose page is gone for a minute lets the boys go; a short drop does not', async () => {
  const w = world(), t = w.make('teacher'), a = w.make('student', 'a');
  await t.open(); t.end();
  w.setState({ ...w.db.state, away: w.clock.now() }); await w.clock.pass(L.AWAY_MS - 1000);
  assert.equal(a.view().phase, 'ready');
  await w.clock.pass(2000); assert.equal(a.view().phase, 'off'); assert.equal(a.views.at(-1).phase, 'off', 'the page is told by itself');
});

test('a refused score is tried again; a refused button says so', async () => {
  const w = world(), t = w.make('teacher'), a = w.make('student', 'a');
  await t.open(); await t.start(); await w.clock.pass(L.COUNTDOWN_MS + 1000);
  w.db.refuse = 1; a.score('add', 10); await w.clock.pass(2500); assert.equal(w.db.scores.a.s, 10);
  w.db.refuse = 1; assert.equal(await t.stop(), false); assert.match(t.view().error, /try again/); assert.equal(t.view().phase, 'running');
  assert.equal(await t.stop(), true); assert.equal(t.view().error, '');
});

test('ranking: highest first, equal scores share a place, medals only for a real score', () => {
  const s = (v, at, r = 1) => ({ s: v, r, at });
  const rows = L.rank({ a: s(10, 5), b: s(30, 9), c: s(30, 2), d: s(0, 1), old: s(99, 1, 0) }, { a: 'A', b: 'B', c: 'C', d: 'D' }, 1);
  assert.deepEqual(rows.map(r => [r.name, r.place, r.medal]), [['C', 1, '🥇'], ['B', 1, '🥇'], ['A', 3, '🥉'], ['D', 4, '']]);
});

// ---- the helper inside an activity ----
function helperIn(existing) {
  const sent = []; const heard = []; const parent = { postMessage: m => sent.push(m) };
  const window = { parent, SolsLab: existing, addEventListener: (_, f) => heard.push(f) };
  vm.runInNewContext(read('shared/live-scores-helper.js'), { window, setTimeout, Promise, Number, isFinite });
  return { window, sent, say: (d, source = parent) => heard.forEach(f => f({ source, data: d })) };
}
test('SolsLab.score sends only while the competition runs, and onStart runs once for each new round', async () => {
  const h = helperIn(), S = h.window.SolsLab; let starts = 0; S.onStart(() => starts++);
  assert.deepEqual(h.sent.map(m => m.type), ['sols-score-ready']);
  assert.equal(S.score(10), false);
  h.say({ type: 'sols-game', role: 'student', on: true, running: true, round: 1 }, {}); assert.equal(S.score(10), false, 'other windows are ignored');
  h.say({ type: 'sols-game', role: 'student', on: true, running: true, round: 1 });
  assert.equal(starts, 1); assert.equal(S.score(10), true); assert.equal(S.setScore(50), true); assert.equal(S.score('x'), false);
  assert.deepEqual(h.sent.slice(1).map(m => [m.op, m.points]), [['add', 10], ['set', 50]]);
  h.say({ type: 'sols-game', role: 'student', on: true, running: false, round: 1 }); assert.equal(S.score(10), false);
  h.say({ type: 'sols-game', role: 'student', on: true, running: true, round: 1 }); assert.equal(starts, 1, 'going on after Stop is not a new start');
  h.say({ type: 'sols-game', role: 'student', on: true, running: true, round: 2 }); assert.equal(starts, 2);
  assert.equal((await S.me()).role, 'student'); assert.equal(await S.load('x'), null);
});
test('the helper adds to the full SolsLab helper when that is already there (Class Pointer later)', () => {
  const me = () => 'full'; const h = helperIn({ me });
  assert.equal(h.window.SolsLab.me, me); assert.equal(typeof h.window.SolsLab.score, 'function');
});
test('addHelper: only activities that use scores are changed, once, before their own scripts', () => {
  const plain = '<!doctype html><html><head></head><body><script>if(window.SolsLab)SolsLab.me()</script></body></html>';
  assert.equal(L.addHelper(plain, 'H'), plain);
  const uses = '<!doctype html><html><head lang="x"><title>t</title></head><body><header></header><script>SolsLab.score(1)</script></body></html>';
  const one = L.addHelper(uses, 'H$&</script>');
  assert.ok(one.includes('<head lang="x"><script data-sols-score="1">H$&<\\/script></script><title>'));
  assert.equal(L.addHelper(one, 'H$&</script>'), one, 'uploading a changed file again does not add it twice');
  assert.ok(L.addHelper('<p>x</p><script>SolsLab.setScore(1)</script>', 'H').startsWith('<script data-sols-score'));
});
test('only the activity\'s own frame is heard', () => {
  const fns = [], posts = [], got = []; const contentWindow = { postMessage: m => posts.push(m) };
  const link = L.attach({ frame: { contentWindow }, win: { addEventListener: (_, f) => fns.push(f), removeEventListener() {} }, role: 'student', onScore: (o, p) => got.push([o, p]) });
  const m = { type: 'sols-score', op: 'add', points: 5 };
  fns[0]({ source: {}, data: m }); fns[0]({ source: contentWindow, data: { ...m, points: '5' } }); fns[0]({ source: contentWindow, data: { ...m, op: 'x' } }); fns[0]({ source: contentWindow, data: m });
  assert.deepEqual(got, [['add', 5]]);
  link.tell({ phase: 'running', round: 1 }); link.tell({ phase: 'running', round: 1 }); assert.equal(posts.length, 1);
});

test('the pages, the ChatGPT text and the sample are wired', () => {
  const view = read('class-activities/view.html'), teacher = read('class-activities/teacher.html'), sample = read('class-activities/samples/live-competition-sample.html');
  for (const f of ['shared/live-scores.js', 'shared/live-leaderboard.js', 'shared/live-leaderboard.css']) assert.ok(view.includes('../' + f + '?v='), f);
  assert.match(view, /startLive\(frame\)/); assert.match(view, /id="compete"/);
  const how = teacher.slice(teacher.indexOf('id="howText"'), teacher.indexOf('</pre>'));
  for (const must of ['SolsLab.score(points)', 'SolsLab.setScore(total)', 'SolsLab.onStart(', 'window.SolsLab &amp;&amp; SolsLab.score', 'sols-ready', 'sols-save']) assert.ok(how.includes(must), must);
  assert.match(teacher, /\.then\(withScores\)/); assert.match(teacher, /samples\/live-competition-sample\.html/);
  assert.match(sample, /SolsLab\.score\(10\)/); assert.match(sample, /SolsLab\.onStart\(begin\)/); assert.doesNotMatch(sample, /https?:\/\//);
  for (const f of ['shared/live-leaderboard.js', 'shared/live-scores.js']) assert.doesNotMatch(read(f), /innerHTML/, f + ' shows names as text');
});
test('scores are kept before a board is cleared, once, and a failure never blocks the teacher', async () => {
  const states = [], log = []; let cb, fail = false;
  const store = { watchState: f => { cb = f; f(null); return () => {}; }, watchBoard: () => () => {}, roster: async () => ({}),
    keep: async () => { log.push('keep'); if (fail) throw new Error('offline'); }, write: async (s, x) => { log.push(x.clear ? 'clear' : 'write'); cb({ ...s, endedAt: s.endedAt === 'now' ? 5 : s.endedAt }); } };
  const t = L.teacher({ store, now: () => 1000, setTimeout: () => 1, clearTimeout() {}, onView: v => states.push(v) });
  const warn = console.warn; console.warn = () => {};
  try {
    await t.open(); await t.start(); await t.stop(); await t.reset(); await t.start(); fail = true; assert.equal(await t.close(), true); await t.open();
  } finally { console.warn = warn; }
  assert.deepEqual(log, ['clear', 'write', 'write', 'keep', 'clear', 'write', 'keep', 'clear', 'clear']);
});

/* Owner 2026-12-23: in a race, questions moved on by themselves, the answer boxes needed scrolling, and boys thought they had lost the points from before. */
test('the ChatGPT text asks for a Next button and one screen, and a waiting boy is told that everyone begins at 0', () => {
  const teacher = read('class-activities/teacher.html'), how = teacher.slice(teacher.indexOf('id="howText"'), teacher.indexOf('</pre>'));
  assert.match(how, /Never move to the next question by itself, not even in a competition/); assert.match(how, /fit on one screen without scrolling/); assert.match(how, /Never take points away/);
  assert.match(read('shared/live-leaderboard.js'), /Everyone begins at question 1 with 0 points/);
});
