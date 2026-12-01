const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const C = require('../shorashim/class-metrics-core.js');
const M = require('../shorashim/mastery-core.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'shorashim', f), 'utf8');

const NOW = new Date(2026, 10, 25, 14, 0, 0).getTime(); // Wed 25 Nov 2026 (the week started Sunday 22 Nov)
const DAY = 86400000;
const items = {};
for (let i = 1; i <= 6; i++) items['shorashim:w' + i] = { id: 'w' + i, front: 'א'.repeat(i), english: 'meaning ' + i };
const resolve = k => items[k] || null;
const learn = (rec, k) => { rec.cards = rec.cards || {}; rec.cards[k] = { itemKey: k, itemType: 'shorashim', learnedAt: NOW - 9 * DAY }; };
const boy = (name, keys) => { const r = { name, lastActive: NOW - 3600000 }; keys.forEach(k => learn(r, k)); return r; };
const row = (id, rec, period) => { const b = C.boyMetrics(id, rec, resolve, NOW); b.period = C.periodMetrics(rec, b.groups, period, NOW); return b; };

test('test and demo accounts are recognised by name or id, real boys are not', () => {
  ['moshe', 'Moshe', 'Simcha Cohen', 'simcha  cohen', 'Simcha Cohen demo', 'Shazak', 'SHAZAK'].forEach(n => assert.equal(C.isTestAccount('x1', { name: n }), true, n));
  assert.equal(C.isTestAccount('shazak', {}), true);
  ['Moshe Levy', 'Simcha', 'Dovid', 'Shimon Cohen', ''].forEach(n => assert.equal(C.isTestAccount('x1', { name: n }), false, n));
});

test('recordActivity logs the activity and the word per day, and learning a card is not "practising" a word', () => {
  const rec = {};
  C.recordActivity(rec, 'shorashim:w1', 'g_shoot', NOW); C.recordActivity(rec, 'shorashim:w1', 'g_shoot', NOW + 5); C.recordActivity(rec, 'shorashim:w2', 'mc', NOW);
  C.recordActivity(rec, 'shorashim:w3', 'learned', NOW);
  const d = rec.stats.daily[C.dayKey(NOW)];
  assert.deepEqual(d.st, { g_shoot: 2, mc: 1, learned: 1 });
  assert.deepEqual(d.w, ['shorashim:w1', 'shorashim:w2']);
  // per-day word lists are only kept for about a week
  C.recordActivity(rec, 'shorashim:w4', 'mc', NOW - 30 * DAY); C.recordActivity(rec, 'shorashim:w4', 'mc', NOW);
  assert.equal(rec.stats.daily[C.dayKey(NOW - 30 * DAY)].w, undefined);
  assert.equal(rec.stats.daily[C.dayKey(NOW - 30 * DAY)].st.mc, 1);
});

test('Today, This week and All time give different numbers for the same boy', () => {
  const keys = ['shorashim:w1', 'shorashim:w2', 'shorashim:w3', 'shorashim:w4'], rec = boy('Dovid', keys);
  rec.totalActiveSeconds = 5000;
  const day = (ts, a, r, s, st, w) => { rec.stats = rec.stats || { daily: {}, tries: {}, miss: {} }; rec.stats.daily[C.dayKey(ts)] = { a, r, s, st, w }; };
  day(NOW, 10, 8, 600, { mc: 4, g_race: 6 }, ['shorashim:w1', 'shorashim:w2']);
  day(NOW - DAY, 20, 10, 900, { trace: 5, mc: 5 }, ['shorashim:w3']); // Tuesday: same week
  day(NOW - 5 * DAY, 30, 30, 1200, { match: 30 }, ['shorashim:w4']); // last week
  rec.stats.tries = { 'shorashim:w1': 60 }; rec.stats.miss = { 'shorashim:w1': 12 };
  rec.practice = { 'shorashim:w1': { mc: 4, g_race: 6, last: NOW }, 'shorashim:w2': { mc: 1, last: NOW }, 'shorashim:w3': { trace: 5, mc: 5, last: NOW - DAY }, 'shorashim:w4': { match: 30, last: NOW - 5 * DAY } };
  const g = C.groupsOf(rec, resolve);
  const today = C.periodMetrics(rec, g, 'today', NOW), week = C.periodMetrics(rec, g, 'week', NOW), all = C.periodMetrics(rec, g, 'all', NOW);
  assert.deepEqual(today.activities, { mc: 4, g_race: 6 });
  assert.deepEqual([today.activityTotal, today.words, today.seconds, today.answers, today.accuracy], [10, 2, 600, 10, 80]);
  assert.deepEqual([week.activityTotal, week.words, week.seconds, week.answers, week.accuracy], [20, 3, 1500, 30, 60]);
  assert.deepEqual(week.activities, { mc: 9, g_race: 6, trace: 5 });
  assert.equal(all.words, 4); assert.equal(all.seconds, 5000);
  assert.equal(all.activities.match, 30); assert.equal(all.accuracy, 80); // 48 right of 60 recorded answers
  assert.ok(today.active && week.active && all.active);
});

test('a boy who did nothing today shows as not practised today, and an old record still shows words by last practised', () => {
  const rec = boy('Binyomin', ['shorashim:w1', 'shorashim:w2']);
  rec.practice = { 'shorashim:w1': { mc: 1, last: NOW - 2 * 3600000 }, 'shorashim:w2': { mc: 1, last: NOW - 3 * DAY } };
  const g = C.groupsOf(rec, resolve);
  assert.equal(C.periodMetrics(rec, g, 'today', NOW).words, 1); // no per-day data: falls back to "last practised"
  assert.equal(C.periodMetrics(rec, g, 'week', NOW).words, 2); // Sunday is 3 days before Wednesday, so w2 (Sun) is in the week
  const idle = boy('Idle', ['shorashim:w1']); idle.practice = { 'shorashim:w1': { mc: 1, last: NOW - 8 * DAY } };
  assert.equal(C.periodMetrics(idle, C.groupsOf(idle, resolve), 'today', NOW).active, false);
});

test('newly mastered follows the period and the new 5-activity rule, not the old date', () => {
  const rec = boy('Aryeh', ['shorashim:w1', 'shorashim:w2', 'shorashim:w3']);
  ['shorashim:w1', 'shorashim:w2', 'shorashim:w3'].forEach(k => { rec.practice = rec.practice || {}; rec.practice[k] = { match: 1, mc: 1, trace: 1, g_match: 1, g_shoot: 1, last: NOW }; });
  rec.stats = { masteredV2: { 'shorashim:w1': NOW - 1000, 'shorashim:w2': NOW - 2 * DAY }, masteredAt: { 'shorashim:w3': NOW } };
  const g = C.groupsOf(rec, resolve);
  assert.equal(C.periodMetrics(rec, g, 'today', NOW).newlyMastered, 1);
  assert.equal(C.periodMetrics(rec, g, 'week', NOW).newlyMastered, 2);
  assert.equal(C.periodMetrics(rec, g, 'all', NOW).newlyMastered, 3);
  const g1 = g[0];
  assert.equal(C.markMastered({ ...rec, stats: {} }, g1, NOW), true);
});

test('class totals add up the boys for the period', () => {
  const a = boy('A', ['shorashim:w1']), b = boy('B', ['shorashim:w1']), c = boy('C', ['shorashim:w1']);
  a.stats = { daily: { [C.dayKey(NOW)]: { a: 10, r: 9, s: 300, st: { mc: 10 }, w: ['shorashim:w1'] } } };
  b.stats = { daily: { [C.dayKey(NOW)]: { a: 10, r: 5, s: 120, st: { g_race: 4, trace: 1 }, w: ['shorashim:w1'] } } };
  const rows = [['a', a], ['b', b], ['c', c]].map(([id, r]) => row(id, r, 'today'));
  const t = C.periodTotals(rows);
  assert.deepEqual([t.boys, t.practised, t.activities, t.seconds, t.accuracy, t.words], [3, 2, 15, 420, 70, 2]);
});

test('"Right now" lists boys seen in the last 3 minutes, newest first, with their activity', () => {
  const a = boy('A', []), b = boy('B', []), c = boy('C', []), d = boy('D', []);
  a.presence = { at: NOW - 30000, act: 'g_shoot' }; b.presence = { at: NOW - 5000, act: 'learn' }; c.presence = { at: NOW - 10 * 60000, act: 'mc' };
  const boys = [['a', a], ['b', b], ['c', c], ['d', d]].map(([id, r]) => C.boyMetrics(id, r, resolve, NOW));
  assert.deepEqual(C.whoIsHere(boys, NOW).map(h => [h.name, h.act]), [['B', 'learn'], ['A', 'g_shoot']]);
  const rec = {}; C.setPresence(rec, 'mc', NOW); assert.deepEqual(rec.presence, { at: NOW, act: 'mc' });
});

test('"Review complete today" counts a word as reviewed if he practised it in ANY of the seven activities', () => {
  const keys = ['shorashim:w1', 'shorashim:w2', 'shorashim:w3'], rec = boy('Dovid', keys);
  rec.practice = { 'shorashim:w1': { g_whack: 1, last: NOW - 3600000 }, 'shorashim:w2': { trace: 1, last: NOW - 7200000 }, 'shorashim:w3': { mc: 1, last: NOW - 2 * DAY } };
  const g = C.groupsOf(rec, resolve);
  let r = C.reviewToday(rec, g, NOW);
  assert.deepEqual([r.total, r.seen, r.complete], [3, 2, false]);
  rec.dailyReview = { date: C.dayKey(NOW), seen: { 'shorashim:w3': NOW } }; // the third one in flashcard review
  r = C.reviewToday(rec, g, NOW);
  assert.deepEqual([r.seen, r.complete], [3, true]);
  rec.dailyReview = { date: C.dayKey(NOW - DAY), seen: { 'shorashim:w3': NOW } }; // yesterday's flashcards do not count
  assert.equal(C.reviewToday(rec, g, NOW).complete, false);
  // only learning the card is not a review
  const fresh = boy('Fresh', ['shorashim:w1']); fresh.practice = { 'shorashim:w1': { learned: 1, last: NOW } };
  assert.equal(C.reviewToday(fresh, C.groupsOf(fresh, resolve), NOW).seen, 0);
  assert.equal(C.reviewToday({}, [], NOW).complete, false);
});

test('the Class tab has the filter, Right now, totals and the mastery rule, and hides test accounts', () => {
  const tc = read('teacher-class.js');
  ['Today', 'This week', 'All time'].forEach(l => assert.ok(read('class-metrics-core.js').includes("'" + l + "'"), l));
  assert.match(tc, /data-period/); assert.match(tc, /Right now/); assert.match(tc, /isTestAccount/);
  assert.match(tc, /Mastery rule/); assert.match(tc, /Boys who practised/); assert.match(tc, /Review complete today/);
  assert.match(tc, /5 different activities|MASTERY_NEEDED/);
  assert.match(tc, /period = 'today'/); // Today is the default
  assert.doesNotMatch(tc, /'Learned words'/);
});

test('the student page keeps what the dashboard needs: every activity, presence and credited-only games', () => {
  const app = read('app.js'), as = read('activity-stats.js'), pa = read('practice-activities.js');
  ['g_match', 'g_shoot', 'g_whack', 'g_race'].forEach(g => { assert.ok(app.includes(`emitAnswer(`) && app.includes(`'${g}'`), g); assert.ok(app.includes(`presenceNow('${g}')`), g); });
  assert.match(as, /recordActivity/); assert.match(as, /B3Presence/); assert.match(as, /\/presence/);
  ['mc', 'match', 'trace'].forEach(s => assert.ok(pa.includes(`presence('${s}')`), s));
  assert.match(app, /pathGameOpts/);
  const gp = read('guided-path.js');
  ['startMatchGame', 'startShootGame', 'startWhackGame', 'startRaceGame'].forEach(f => assert.ok(gp.includes(f), f));
  assert.match(gp, /finishStage/);
  assert.doesNotMatch(gp, /startFind|startSpot/);
});

test('mastery constants agree between the pages', () => {
  assert.equal(M.MASTERY_NEEDED, 5);
  assert.deepEqual(M.MASTERY_ACTIVITIES, ['match', 'mc', 'trace', 'g_match', 'g_shoot', 'g_whack', 'g_race']);
});
