'use strict';
// New Chazara (chazara-cycle/): the cycle rules, the Hebrew text cleaning, and the page's safety promises.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const CC = require('../chazara-cycle/cycle-core.js');
const TXT = require('../chazara-cycle/pesukim-text.js');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const k = (p, v, s = 'Bereishis') => CC.keyOf(s, p, v);

function cycleOf(keys, next) {
  let c = CC.normalize(null);
  keys.forEach((key, i) => { c = CC.add(c, key, i + 1); });
  if (next) { c.next = next; c.started = true; }
  return c;
}

test('the cycle is kept in Torah order whatever order the pesukim were added in', () => {
  const c = cycleOf([k(22, 2), k(1, 3), CC.keyOf('Shemos', 1, 1), k(1, 1), k(22, 1)]);
  assert.deepEqual(CC.sortedKeys(c), [k(1, 1), k(1, 3), k(22, 1), k(22, 2), CC.keyOf('Shemos', 1, 1)]);
  // Before his first review his place is the first pasuk in Torah order, whatever he tapped first.
  assert.equal(CC.position(c).next, k(1, 1));
});

test('after he has started, adding or removing other pesukim never moves his place', () => {
  let c = CC.applyReviewed(cycleOf([k(1, 2), k(1, 3), k(1, 4)]), [k(1, 2)]).cycle;
  assert.equal(c.started, true); assert.equal(c.next, k(1, 3));
  c = CC.add(c, k(1, 1));
  assert.equal(CC.position(c).next, k(1, 3)); assert.equal(CC.position(c).done, 2);
  c = CC.remove(c, k(1, 4));
  assert.equal(CC.position(c).next, k(1, 3));
  // Saved and read back, the started flag and place survive.
  const back = CC.normalize(JSON.parse(JSON.stringify(c)));
  assert.equal(back.next, k(1, 3)); assert.equal(back.started, true);
});

test('his place reads "2 of 8" with the next pasuk', () => {
  const keys = []; for (let v = 1; v <= 8; v++) keys.push(k(1, v));
  const pos = CC.position(cycleOf(keys, k(1, 3)));
  assert.equal(pos.done, 2); assert.equal(pos.size, 8); assert.equal(pos.next, k(1, 3));
  assert.equal(CC.refLabel(pos.next), 'Perek 1 · Pasuk 3');
});

test('ticking his next pasuk moves him forward; extra practice does not move his place', () => {
  const keys = [k(1, 1), k(1, 2), k(1, 3), k(1, 4), k(1, 5)];
  let r = CC.applyReviewed(cycleOf(keys, k(1, 3)), [k(1, 3)]);
  assert.equal(r.cycle.next, k(1, 4)); assert.deepEqual(r.moved, [k(1, 3)]); assert.deepEqual(r.extra, []);
  // Next plus the one after it: he moves on through both.
  r = CC.applyReviewed(cycleOf(keys, k(1, 3)), [k(1, 4), k(1, 3)]);
  assert.equal(r.cycle.next, k(1, 5)); assert.deepEqual(r.moved, [k(1, 3), k(1, 4)]);
  // Not his next pasuk: extra practice only, his place stays.
  r = CC.applyReviewed(cycleOf(keys, k(1, 3)), [k(1, 1), k(1, 5)]);
  assert.equal(r.cycle.next, k(1, 3)); assert.deepEqual(r.moved, []); assert.deepEqual(r.extra, [k(1, 1), k(1, 5)]);
  // A gap stops the move: next ticked, the one after not, a later one ticked = extra.
  r = CC.applyReviewed(cycleOf(keys, k(1, 3)), [k(1, 3), k(1, 5)]);
  assert.equal(r.cycle.next, k(1, 4)); assert.deepEqual(r.extra, [k(1, 5)]);
  // Reviews are counted on every ticked pasuk in the cycle.
  assert.equal(r.cycle.items[k(1, 5)].reviews, 1);
});

test('at the end of the cycle it starts again (new round)', () => {
  const keys = [k(1, 1), k(1, 2), k(1, 3)];
  const r = CC.applyReviewed(cycleOf(keys, k(1, 3)), [k(1, 3)]);
  assert.equal(r.newRound, true); assert.equal(r.cycle.next, k(1, 1)); assert.equal(r.cycle.round, 2);
  assert.equal(CC.position(r.cycle).done, 0);
  // Ticking everything once never loops more than once round.
  const all = CC.applyReviewed(cycleOf(keys, k(1, 2)), keys);
  assert.deepEqual(all.moved, [k(1, 2), k(1, 3), k(1, 1)]); assert.equal(all.cycle.next, k(1, 2));
});

test('taking out his next pasuk moves his place to the one after it', () => {
  const keys = [k(1, 1), k(1, 2), k(1, 3)];
  let c = CC.remove(cycleOf(keys, k(1, 2)), k(1, 2));
  assert.equal(c.next, k(1, 3)); assert.equal(CC.position(c).size, 2);
  c = CC.remove(cycleOf(keys, k(1, 3)), k(1, 3));
  assert.equal(c.next, k(1, 1));
  c = CC.remove(cycleOf([k(1, 1)]), k(1, 1));
  assert.equal(c.next, null); assert.equal(CC.position(c).size, 0);
});

test('bad keys and bad saved data are ignored, never crash', () => {
  assert.equal(CC.parseKey('Genesis_1_1'), null);
  assert.equal(CC.parseKey('Bereishis_51_1'), null);
  assert.equal(CC.parseKey('Bereishis_1_0'), null);
  const c = CC.normalize({ items: { junk: 1, 'Bereishis_1_2': { addedAt: 5 } }, next: 'Bereishis_9_9', round: -4 });
  assert.deepEqual(Object.keys(c.items), ['Bereishis_1_2']); assert.equal(c.next, 'Bereishis_1_2'); assert.equal(c.round, 1);
  assert.throws(() => CC.add(c, 'nope'));
});

test('minutes: 1, 2, 5, 10 or custom 1 to 20; the next point is at the next whole spoken minute', () => {
  assert.deepEqual([...CC.PRESET_MINUTES], [1, 2, 5, 10]);
  assert.equal(CC.validMinutes(0), null); assert.equal(CC.validMinutes(21), null); assert.equal(CC.validMinutes('7'), 7);
  assert.equal(CC.clock(134), '02:14');
  assert.equal(CC.nextPointAt(134, 120), 194);
});

test('Hebrew: nekudos stay, trop goes, the Name is shown as ה׳, the Bereishis 18:1 vowel fix applies', () => {
  const withTrop = 'בְּרֵאשִׁ֖ית בָּרָ֣א אֱלֹהִ֑ים';
  assert.equal(TXT.cleanPasuk(withTrop, 'Bereishis', 1, 1), 'בְּרֵאשִׁית בָּרָא אֱלֹהִים');
  assert.equal(TXT.cleanPasuk('וַיֵּרָ֤א אֵלָיו֙ יְהוָ֔ה', 'Bereishis', 18, 1).includes('ה׳'), true);
  assert.equal(TXT.cleanPasuk('<b>פֶּ֣תַח</b> {ס}', 'Bereishis', 18, 1), 'פֶּתַח');
  assert.equal(TXT.cleanPasuk('פָּתַח', 'Bereishis', 18, 1), 'פֶּתַח');
});

test('the vowel-fix table matches Posuk Practice (record_pesukim/student.html)', () => {
  const html = read('record_pesukim/student.html');
  const block = /const MANUAL_CORRECTIONS = (\{[\s\S]*?\n\});/.exec(html);
  assert.ok(block, 'MANUAL_CORRECTIONS table found in Posuk Practice');
  // eslint-disable-next-line no-new-func
  const theirs = Function('return ' + block[1])();
  assert.deepEqual(TXT.MANUAL_CORRECTIONS, theirs);
});

test('the perek loader uses the cache and cleans what Sefaria sends', async () => {
  const store = new Map();
  const storage = { getItem: x => store.get(x) || null, setItem: (x, v) => store.set(x, v) };
  let calls = 0;
  const fetchImpl = async url => { calls++; assert.match(url, /Genesis\.3\?/); return { ok: true, json: async () => ({ he: ['אַ֣ף', 'בְּ'] }) }; };
  const a = await TXT.loadPerek('Bereishis', 3, { fetchImpl, storage, sefariaName: 'Genesis' });
  assert.deepEqual(a, ['אַף', 'בְּ']);
  await TXT.loadPerek('Bereishis', 3, { fetchImpl, storage, sefariaName: 'Genesis' });
  assert.equal(calls, 1);
});

test('the new page is closed by default like Chazara and never writes points itself', () => {
  const html = read('chazara-cycle/index.html');
  assert.match(html, /game-gate\.js[^>]*data-game-id="chazara"/);
  assert.match(html, /student-lock\.js[^>]*data-feature="chazara"/);
  const app = read('chazara-cycle/app.js');
  assert.doesNotMatch(app, /studentRewards\//, 'no client writes to Student Rewards');
  assert.doesNotMatch(app, /rewardBalance|pointRequests/);
  assert.doesNotMatch(app, /MediaRecorder|storage\(\)/, 'nothing is recorded or uploaded');
  assert.match(app, /chazara-live-start/); assert.match(app, /chazara-live-report/);
  // The only database path it writes is the boy's own cycle under his own Chazara record. It also READS his class's
  // perakim choice (the teacher's), and never writes it.
  const refs = [...app.matchAll(/\.ref\(([^)]*)\)/g)].map(m => m[1]);
  assert.deepEqual(refs, ["'posukPractice/chazara/students/' + state.sid + '/cycle'", "'b3Games/workspaces/' + ws + '/classes/' + classId + '/access/chazaraPerakim'"]);
  const choiceBlock = app.slice(app.indexOf("/access/chazaraPerakim'"), app.indexOf("/access/chazaraPerakim'") + 400);
  assert.doesNotMatch(choiceBlock, /ref\.(set|update|remove|transaction|push)\(/, 'the boys\' page only reads the teacher choice');
  // The teacher report is a teacher page (guarded).
  assert.match(read('chazara-cycle/teacher.html'), /teacher-page-guard\.js/);
});

test('the old Chazara page is untouched by this work (it stays live until the owner switches)', () => {
  const old = read('chazara/index.html');
  assert.doesNotMatch(old, /chazara-cycle/);
});

// Owner check 2026-12-10: a 2-minute session of nonstop speaking gave 1 point, not 2. The meter's first 1.5 s learn the
// room sound and count nothing, so a meter made at Start could never reach 120 counted seconds in 2:00.
const METER = require('../chayus-meter/core.js');
function speakFor(meter, from, seconds, stepMs = 200) {
  let t = from;
  for (let i = 0; t < from + seconds * 1000; i++) { t += stepMs; meter.sample(i % 2 ? 0.2 : 0.17, t); }
  return t;
}
test('nonstop speaking for a whole 2-minute session counts 2 full minutes (warm meter from the mic check)', () => {
  const warm = METER.createMeter({ calibrationMs: CC.METER_CALIBRATION_MS, feedbackEveryMs: 3600000 });
  warm.start(0);
  for (let t = 150; t <= 3000; t += 150) warm.sample(0.004, t); // quiet room before Start
  assert.equal(warm.live().calibrating, false);
  const meter = CC.sessionMeter(METER, warm, 10000);
  assert.equal(meter, warm, 'the warmed meter is used');
  assert.equal(meter.live().countedSeconds, 0, 'nothing from before Start is counted');
  speakFor(meter, 10000, 120);
  assert.ok(meter.live().countedSeconds >= 120, 'counted ' + meter.live().countedSeconds);
  assert.equal(Math.floor(meter.live().countedSeconds / 60), 2);
});
test('without a warmed meter the old way loses the learning time (why the warm meter exists)', () => {
  const meter = CC.sessionMeter(METER, null, 0);
  speakFor(meter, 0, 120);
  assert.ok(meter.live().countedSeconds < 120);
});
test('the live page warms the meter before Start, takes a last sample at the end, and cannot re-enter finishing', () => {
  const app = read('chazara-cycle/app.js');
  assert.match(app, /CC\.sessionMeter\(METER, warm, t0\)/);
  assert.match(app, /mic\.warm\.sample\(/);
  assert.match(app, /live\.ending = true;[\s\S]{0,200}sampleLive\(\);/);
  assert.match(app, /!live\.ending\) finishLive\('time'\)/);
});

// Owner check 2026-12-10 (second part): the staging fake voice goes quiet for 0.1 s every 0.5 s, like breaths between
// words. Counting only the instants a voice was heard gave 95 to 118 s for 2:00 of reading. Short pauses count.
test('reading with short pauses for 2:00 counts the full 2 minutes, whatever the reading timing', () => {
  for (const phase of [0, 37, 100, 163]) {
    const c = CC.speakCounter(); c.mark(0);
    for (let t = 200; t <= 120000; t += 200) c.sample(t, ((t + phase) % 500) < 400);
    c.sample(120000, true); // the last reading at the end
    assert.equal(Math.floor(c.seconds() / 60), 2, 'phase ' + phase + ': ' + c.seconds());
  }
});
test('a long silence, a pause he never comes back from, and paused time count nothing', () => {
  const c = CC.speakCounter(); c.mark(0);
  let t = 0;
  const run = (ms, heard) => { for (const end = t + ms; t < end;) { t += 200; c.sample(t, heard); } };
  run(10000, true);                    // 10 s reading
  run(6000, false);                    // 6 s silence: longer than 5 s, counts nothing
  run(10000, true);                    // 10 s reading
  assert.ok(Math.abs(c.seconds() - 20) < 0.3, String(c.seconds()));
  c.mark(t + 60000); t += 60000;       // paused for a minute
  run(4000, false);                    // then quiet to the end: a pause he never comes back from
  assert.ok(Math.abs(c.seconds() - 20) < 0.3, String(c.seconds()));
  const quiet = CC.speakCounter(); quiet.mark(0);
  for (let s = 200; s <= 60000; s += 200) quiet.sample(s, false);
  assert.equal(quiet.seconds(), 0, 'silence alone never counts');
});
test('the live page counts points from the pause-tolerant counter and restarts its clock after a pause', () => {
  const app = read('chazara-cycle/app.js');
  assert.match(app, /live\.speak\.sample\(at, view\.voiceHeard\)/);
  assert.match(app, /function counted\(\) \{ return state\.live \? state\.live\.speak\.seconds\(\) : 0; \}/);
  assert.match(app, /live\.speak\.mark\(t0\)/);
  assert.match(app, /live\.speak\.mark\(live\.lastTick\)/);
});

test('the short-pause limit is 5 seconds: a 5-second pause counts as speaking, 5.2 seconds counts nothing', () => {
  assert.equal(CC.PAUSE_BRIDGE_MS, 5000);
  const counted = pauseMs => {
    const c = CC.speakCounter(); c.mark(0);
    let t = 0;
    const run = (ms, heard) => { for (const end = t + ms; t < end;) { t += 200; c.sample(t, heard); } };
    run(10000, true); run(pauseMs, false); run(10000, true);
    return c.seconds();
  };
  assert.ok(Math.abs(counted(5000) - 25) < 0.3, 'a 5 s pause counts: ' + counted(5000));
  assert.ok(Math.abs(counted(3000) - 23) < 0.3, 'a 3 s pause counts: ' + counted(3000));
  assert.ok(Math.abs(counted(5200) - 20) < 0.3, 'a 5.2 s pause counts nothing: ' + counted(5200));
});

test('getting ready at Start (meter still learning the room) counts once he reads within 5 s: 2:00 pays 2 points', () => {
  const sc = CC.speakCounter(); sc.mark(0);
  for (let t = 100; t <= 120000; t += 100) sc.sample(t, t > 1600);
  assert.ok(sc.seconds() >= 120, String(sc.seconds()));
  assert.equal(Math.floor(sc.seconds() / 60), 2);
});
test('a silent start longer than 5 s does not count, and a session he never speaks in counts 0', () => {
  const sc = CC.speakCounter(); sc.mark(0);
  for (let t = 100; t <= 20000; t += 100) sc.sample(t, t > 6000);
  assert.equal(sc.seconds(), 14);
  const quiet = CC.speakCounter(); quiet.mark(0);
  for (let t = 100; t <= 4000; t += 100) quiet.sample(t, false);
  assert.equal(quiet.seconds(), 0);
});

// ---- Owner's corrections, 2026-12-10 ----
test('pasuk and perek numbers in Hebrew letters like a chumash', () => {
  const cases = { 1: 'א׳', 5: 'ה׳', 10: 'י׳', 11: 'י״א', 15: 'ט״ו', 16: 'ט״ז', 22: 'כ״ב', 30: 'ל׳', 50: 'נ׳', 100: 'ק׳', 119: 'קי״ט', 176: 'קע״ו' };
  for (const [n, h] of Object.entries(cases)) assert.equal(CC.hebNum(Number(n)), h, n);
  assert.equal(CC.hebRef('Bereishis_22_1'), 'פרק כ״ב פסוק א׳');
  assert.equal(CC.hebRef('Shemos_3_15', true), 'שמות פרק ג׳ פסוק ט״ו');
});
test('he can change where he starts: his place moves to that pasuk of his cycle, nothing else changes', () => {
  let c = CC.normalize(null);
  for (const v of [1, 2, 3, 4]) c = CC.add(c, CC.keyOf('Bereishis', 1, v), 1);
  const moved = CC.setPlace(c, 'Bereishis_1_3', 5);
  assert.equal(CC.position(moved).next, 'Bereishis_1_3');
  assert.equal(CC.position(moved).done, 2);
  assert.equal(Object.keys(moved.items).length, 4);
  // It stays there when he adds another pasuk (it does not jump back to the first).
  assert.equal(CC.position(CC.add(moved, 'Bereishis_1_9', 6)).next, 'Bereishis_1_3');
  // A pasuk that is not in his cycle changes nothing.
  assert.equal(CC.position(CC.setPlace(c, 'Bereishis_2_1', 5)).next, 'Bereishis_1_1');
});
test('the page: Hebrew pickers and numbers, empty cycle cannot start, review list never blank, no pauses text', () => {
  const app = fs.readFileSync('chazara-cycle/app.js', 'utf8'), html = fs.readFileSync('chazara-cycle/index.html', 'utf8');
  assert.match(html, /ספר: <select id="seferPick"/);
  assert.match(html, /פרק: <select id="perekPick"/);
  assert.match(app, /new Option\(s\.hebrew, s\.id\)/);
  assert.match(app, /new Option\(CC\.hebNum\(i\), String\(i\)\)/);
  assert.match(app, /row\.append\(btn, heb, num\)/, 'number column after the pasuk = on the right');
  assert.match(html, /You'll start at/);
  assert.match(html, /id="changeStart"/);
  assert.match(html, /Add pesukim to your cycle first/);
  assert.match(app, /\$\('startBtn'\)\.hidden = !pos\.size; \$\('emptyStart'\)\.hidden = !!pos\.size;/);
  assert.match(app, /There are no pesukim to choose/);
  assert.match(app, /keys: live\.keys\.slice\(\)/, 'the review list uses the pesukim shown during the session');
  assert.doesNotMatch(html + app, /Short pauses are okay/i);
});
test('time reports wait for the session start: a report that arrives first was refused and lost the points (staging run 15)', () => {
  const app = fs.readFileSync('chazara-cycle/app.js', 'utf8');
  assert.match(app, /lastReportAt: Date\.now\(\)/, 'no report fires at the very first tick');
  assert.match(app, /live\.startPromise = server\(\{ action: 'chazara-live-start'/);
  const report = app.slice(app.indexOf('  async function report() {'), app.indexOf('  function pauseLive('));
  assert.ok(report.indexOf('await live.startPromise;') > 0 && report.indexOf('await live.startPromise;') < report.indexOf("action: 'chazara-live-report'"), 'report sends only after the start finished');
});
test('the page has its own way home, so the gate\'s extra "Fun Torah Tools" pill stays hidden (it landed on "Report a bug")', () => {
  assert.match(fs.readFileSync('chazara-cycle/index.html', 'utf8'), /<span data-b3-nav><\/span>/);
});
test('teacher choice of perakim: saved per class, shown as בראשית כ״א–כ״ג, none chosen = every perek', () => {
  const rec = CC.perakimRecord('Bereishis', [23, 21, 22, 25], 7);
  assert.deepEqual(rec, { sefer: 'Bereishis', perakim: { p21: true, p22: true, p23: true, p25: true }, updatedAt: 7 });
  const c = CC.perakimChoice(rec);
  assert.deepEqual(c, { sefer: 'Bereishis', perakim: [21, 22, 23, 25] });
  assert.equal(CC.perakimLabel(c), 'בראשית כ״א–כ״ג, כ״ה');
  assert.equal(CC.perakimLabel(CC.perakimChoice(CC.perakimRecord('Bereishis', [21, 22, 23]))), 'בראשית כ״א–כ״ג');
  assert.ok(CC.perekAllowed(c, 'Bereishis', 22));
  assert.ok(!CC.perekAllowed(c, 'Bereishis', 24));
  assert.ok(!CC.perekAllowed(c, 'Shemos', 22));
  // Nothing chosen: everything is open.
  assert.equal(CC.perakimRecord('Bereishis', []), null);
  assert.equal(CC.perakimChoice(null), null);
  assert.equal(CC.perakimChoice({ sefer: 'Bereishis', perakim: {} }), null);
  assert.ok(CC.perekAllowed(null, 'Devarim', 34));
  // Bad data is ignored, never trusted.
  assert.deepEqual(CC.perakimChoice({ sefer: 'Bereishis', perakim: { p0: true, p51: true, p2: true, x: true, p3: false } }), { sefer: 'Bereishis', perakim: [2] });
  assert.equal(CC.perakimChoice({ sefer: 'Nope', perakim: { p1: true } }), null);
});
test('pickers right to left; teacher choice read from the class access record and kept live; cycle untouched', () => {
  const app = fs.readFileSync('chazara-cycle/app.js', 'utf8'), html = fs.readFileSync('chazara-cycle/index.html', 'utf8'), teacher = fs.readFileSync('chazara-cycle/teacher.html', 'utf8');
  assert.match(html, /<div class="pickers" dir="rtl">\s*<label class="pick"[^>]*>ספר:/, 'ספר first in a right-to-left row = on the right');
  assert.match(app, /\/access\/chazaraPerakim'\)/);
  assert.match(app, /ref\.on\('value', s => \{ state\.choice = CC\.perakimChoice\(s\.val\(\)\); choiceChanged\(\); \}/);
  assert.match(teacher, /\/access\/chazaraPerakim"/);
  // The choice only filters what he can add: nothing in the page removes cycle pesukim because of it.
  assert.doesNotMatch(app, /choice[^\n]*CC\.remove\(/);
});
test('review counts: every ticked pasuk counts (cycle and extra practice), per pasuk, per day, all-time; kept after removal', () => {
  const T = Date.UTC(2026, 11, 10, 18);
  let c = CC.normalize(null);
  for (const v of [1, 2, 3]) c = CC.add(c, CC.keyOf('Bereishis', 1, v), 1);
  c = CC.applyReviewed(c, ['Bereishis_1_1', 'Bereishis_1_3'], T).cycle;          // next + an extra-practice pasuk
  c = CC.applyReviewed(c, ['Bereishis_1_3'], T).cycle;                           // extra practice again
  c = CC.applyReviewed(c, ['Bereishis_1_2', 'Bereishis_1_3'], T + 7 * 86400000).cycle; // next week
  assert.equal(CC.reviewCount(c, 'Bereishis_1_3'), 3);
  assert.equal(CC.reviewCount(c, 'Bereishis_1_1'), 1);
  assert.deepEqual(CC.reviewTotals(c, T), { total: 5, week: 3 });
  assert.deepEqual(CC.reviewTotals(c, T + 7 * 86400000), { total: 5, week: 2 });
  // Taking a pasuk out of his cycle keeps its count; adding it back shows it again.
  c = CC.remove(c, 'Bereishis_1_3', T);
  assert.equal(CC.reviewCount(c, 'Bereishis_1_3'), 3);
  assert.equal(CC.reviewTotals(c, T).total, 5);
  // Survives a save/load (normalize) and older records that only had reviews on the pasuk.
  assert.equal(CC.reviewCount(CC.normalize(JSON.parse(JSON.stringify(c))), 'Bereishis_1_3'), 3);
  assert.equal(CC.reviewCount({ items: { Bereishis_1_1: { reviews: 4 } } }, 'Bereishis_1_1'), 4);
  // Only the last 70 days are kept for the weekly count.
  let big = CC.normalize(null);
  for (let d = 0; d < 90; d++) big = CC.applyReviewed(big, ['Bereishis_1_1'], T - d * 86400000).cycle;
  assert.equal(Object.keys(big.log.days).length, CC.LOG_DAYS);
  assert.equal(big.log.total, 90);
});
test('the boy sees his totals at the top and a ×N badge on each pasuk he reviewed', () => {
  const app = fs.readFileSync('chazara-cycle/app.js', 'utf8'), html = fs.readFileSync('chazara-cycle/index.html', 'utf8');
  assert.match(html, /id="reviewStats"/);
  assert.match(app, /'📖 Pesukim reviewed: ' \+ t\.week \+ ' this week · ' \+ t\.total \+ ' all-time'/);
  assert.match(app, /badge\.textContent = times \? '×' \+ times : ''/);
});
test('owner changes: big clickable mic bar, one steady voice bar with no changing words, calm small timer', () => {
  const app = fs.readFileSync('chazara-cycle/app.js', 'utf8'), html = fs.readFileSync('chazara-cycle/index.html', 'utf8'), css = fs.readFileSync('chazara-cycle/chazara-cycle.css', 'utf8');
  // 1. The whole mic bar opens the mic prompt (click or Enter/Space) until the mic is on.
  assert.match(html, /<div class="mic" id="micBox" data-state="off" role="button" tabindex="0"/);
  assert.match(app, /\$\('micBox'\)\.onclick = \(\) => \{ if \(\$\('micBox'\)\.dataset\.state !== 'on'\) micOn\(\); \};/);
  assert.match(app, /e\.key === 'Enter' \|\| e\.key === ' '/);
  assert.match(css, /\.mic\{min-height:84px/);
  // 2. No flipping label: the live screen has a level bar and fixed words only.
  assert.doesNotMatch(html, /id="listenText"/);
  assert.doesNotMatch(app, /listenText|Listening · sound detected|Listening · say it aloud/);
  assert.match(html, /<span class="listen-label">Your voice<\/span><span class="listen-bar" role="meter"/);
  assert.match(app, /\$\('listenLevel'\)\.style\.width = level \+ '%'/);
  // 3. The timer is small and calm (no big blue pill); the counting rules are untouched.
  assert.match(css, /\.timer\{gap:8px;background:#eef3fa;color:#35507a;[^}]*font-size:20px/);
  assert.equal(CC.PAUSE_BRIDGE_MS, 5000, 'pauses up to 5 seconds still count; longer silence does not');
});
test('staging runner clears only the test boys\' Chazara day counter, on staging, for specs that ask', () => {
  const runner = fs.readFileSync('scripts/staging-ci-run.cjs', 'utf8');
  const block = runner.slice(runner.indexOf('ci:reset-chazara-today'), runner.indexOf('ci:reset-chazara-today') + 1400);
  assert.match(block, /STAGING_PROJECT \+ '-default-rtdb\.firebaseio\.com'/);
  assert.match(block, /'\/studentRewards\/chazaraLive\/' \+ id \+ '\/' \+ day \+ '\.json/);
  assert.match(block, /for \(const id of resetIds\)/);
  assert.match(runner, /split\(','\)\.filter\(id => STUDENTS\.includes\(id\)\)/);
  // Test Student A1 is the owner's: never reset by this test.
  assert.match(fs.readFileSync('e2e-staging/chazara-cycle.spec.ts', 'utf8'), /ci:reset-chazara-today=test_student_alef3,test_student_alef2 /);
  assert.match(runner, /const STAGING_PROJECT = 'fun-torah-tools-staging';/);
  assert.match(fs.readFileSync('e2e-staging/chazara-cycle.spec.ts', 'utf8'), /ci:reset-chazara-today/);
  assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.UTC(2026, 11, 11, 3))), '2026-12-10');
});
test('a noise now and then is not reading: pauses never count for more time than his voice was really heard', () => {
  const c = CC.speakCounter(); c.mark(0);
  for (let t = 200; t <= 120000; t += 200) c.sample(t, t % 4000 === 0); // one short noise every 4 seconds
  assert.ok(c.seconds() < 20, 'two minutes of coughs must not pay a point: ' + c.seconds());
});
test('a slow computer: readings that come late (1.5 s apart) while he reads still count the full time', () => {
  const c = CC.speakCounter(); c.mark(0);
  for (let t = 200; t <= 30000; t += 200) c.sample(t, true);
  for (let t = 31500; t <= 36000; t += 1500) c.sample(t, true);
  for (let t = 36200; t <= 60000; t += 200) c.sample(t, true);
  assert.equal(c.seconds(), 60);
});
test('the page loads the same shared scripts as the old Chazara page (never an older lock or share script)', () => {
  const now = fs.readFileSync('chazara-cycle/index.html', 'utf8'), old = fs.readFileSync('chazara/index.html', 'utf8');
  for (const f of ['game-gate', 'student-lock', 'activity-share', 'guest-mode']) {
    const v = html => (new RegExp(f + '\\.js\\?v=([\\w-]+)').exec(html) || [])[1];
    assert.ok(v(now), f); assert.equal(v(now), v(old), f);
  }
});
test('the timer runs out while he takes a breath: 2:00 of reading still pays 2 points (staging counted 119.8 s = 1 point)', () => {
  for (const breath of [200, 1000, 3000]) {
    const c = CC.speakCounter(); c.mark(0);
    for (let t = 200; t <= 120000; t += 200) c.sample(t, t <= 120000 - breath);
    assert.ok(c.seconds() < 120, 'not counted before the timer ends');
    c.settle();
    assert.equal(Math.floor(c.seconds() / 60), 2, breath + ' ms: ' + c.seconds());
  }
  // A long silence at the end still counts nothing, and silence alone never pays.
  const s = CC.speakCounter(); s.mark(0);
  for (let t = 200; t <= 60000; t += 200) s.sample(t, t <= 50000);
  s.settle(); assert.equal(s.seconds(), 50);
  const quiet = CC.speakCounter(); quiet.mark(0);
  for (let t = 200; t <= 60000; t += 200) quiet.sample(t, false);
  quiet.settle(); assert.equal(quiet.seconds(), 0);
});
test('pausing again and again never earns silent time', () => {
  const c = CC.speakCounter(); let t = 0;
  for (let i = 0; i < 20; i++) { c.mark(t); for (let k = 0; k < 20; k++) { t += 200; c.sample(t, false); } c.settle(); }
  assert.ok(c.seconds() <= 5, String(c.seconds()));
});
test('the page settles the last breath at time up and at Pause, and sends the total again when the server is a moment behind', () => {
  const app = fs.readFileSync('chazara-cycle/app.js', 'utf8');
  assert.match(app, /if \(why === 'time'\) live\.speak\.settle\(\);/);
  assert.match(app, /live\.speak\.settle\(\);\s*live\.paused = true;/);
  assert.match(app, /Number\(r\.sessionCountedSeconds\) < finishedMinutes/);
});

// ---- Perakim the teacher turned off are hidden from the boy everywhere, but kept in his cycle (owner, 21 Dec 2026) ----
function mixedCycle() {
  let c = CC.normalize(null);
  for (const key of [k(1, 1), k(1, 2), k(2, 1), k(2, 2), k(3, 1)]) c = CC.add(c, key, 1);
  return CC.setPlace(c, k(1, 2), 2);   // his place is in perek 1
}
const onlyPerek2 = CC.perakimChoice({ sefer: 'Bereishis', perakim: { p2: true } });

test('hidden perakim: the boy sees only the chosen perakim; his place moves to the next open pasuk', () => {
  const v = CC.visibleCycle(mixedCycle(), onlyPerek2);
  assert.deepEqual(CC.sortedKeys(v), [k(2, 1), k(2, 2)]);
  assert.equal(v.next, k(2, 1), 'next pasuk after his hidden place');
  assert.equal(CC.position(v).size, 2);
  assert.deepEqual(CC.fromPlace(v), [k(2, 1), k(2, 2)]);
  // Past the end of the open pesukim: round to the first open one.
  assert.equal(CC.visibleCycle(CC.setPlace(mixedCycle(), k(3, 1), 3), onlyPerek2).next, k(2, 1));
  // No choice: the whole cycle, unchanged.
  assert.deepEqual(CC.sortedKeys(CC.visibleCycle(mixedCycle(), null)), CC.sortedKeys(mixedCycle()));
  // Every pasuk in a closed perek: nothing to see, empty cycle on his screen.
  const none = CC.perakimChoice({ sefer: 'Shemos', perakim: { p1: true } });
  assert.equal(CC.position(CC.visibleCycle(mixedCycle(), none)).size, 0);
});

test('hidden perakim: his changes keep the hidden pesukim saved, and they come back when the perek opens again', () => {
  const full = mixedCycle();
  const view = c => CC.visibleCycle(c, onlyPerek2);
  // He reviews perek 2 pasuk 1 (his visible next): his place moves to 2:2; the hidden pesukim are untouched.
  const r = CC.applyReviewed(view(full), [k(2, 1)], 10);
  assert.deepEqual(r.moved, [k(2, 1)]);
  const saved = CC.mergeVisible(full, r.cycle, onlyPerek2);
  assert.deepEqual(Object.keys(saved.items).sort(CC.compareKeys), [k(1, 1), k(1, 2), k(2, 1), k(2, 2), k(3, 1)]);
  assert.equal(saved.next, k(2, 2));
  assert.equal(view(saved).next, k(2, 2));
  // He takes 2:2 out: only that pasuk goes, hidden ones stay.
  const removed = CC.mergeVisible(saved, CC.remove(view(saved), k(2, 2), 11), onlyPerek2);
  assert.deepEqual(Object.keys(removed.items).sort(CC.compareKeys), [k(1, 1), k(1, 2), k(2, 1), k(3, 1)]);
  // The teacher shows every perek again: everything is back.
  assert.equal(CC.position(CC.visibleCycle(removed, null)).size, 4);
  // No choice: the change is saved as it is.
  assert.deepEqual(CC.mergeVisible(full, CC.remove(full, k(3, 1), 12), null).items[k(3, 1)], undefined);
});

test('hidden perakim: the boy page shows and saves only through visibleCycle / mergeVisible', () => {
  const app = read('chazara-cycle/app.js');
  assert.match(app, /state\.cycle = CC\.visibleCycle\(state\.full, state\.choice\)/);
  assert.match(app, /CC\.mergeVisible\(cur, fn\(CC\.visibleCycle\(cur, choice\)\), choice\)/);
  // Every assignment of the cycle goes through setFull, so nothing shows a hidden pasuk.
  assert.equal((app.match(/state\.cycle = /g) || []).length, 1);
  // When the teacher changes the choice, his screen is redrawn.
  assert.match(app, /function choiceChanged\(\) \{\s*setFull\(state\.full\);/);
});

test('My pesukim opens on the perek the class is learning now: the newest perek the teacher opened (owner, 22 Dec 2026)', () => {
  assert.equal(CC.classPerek(null), null);
  assert.deepEqual(CC.classPerek(CC.perakimChoice({ sefer: 'Bereishis', perakim: { p3: true, p1: true, p2: true } })), { sefer: 'Bereishis', perek: 3 });
  assert.deepEqual(CC.classPerek(CC.perakimChoice({ sefer: 'Shemos', perakim: { p12: true } })), { sefer: 'Shemos', perek: 12 });
  const app = read('chazara-cycle/app.js');
  // With a teacher choice, an old saved pick (say Perek א׳ from last week) does not win: only a perek he picks on this visit.
  assert.match(app, /const now = CC\.classPerek\(state\.choice\);\s*if \(now\) return pickThisVisit \? allowedPick\(pickThisVisit\) : now;/);
  // A closed perek falls back to the class's perek, not the first one.
  assert.match(app, /return CC\.classPerek\(c\);/);
  // Only his own picker changes are remembered for the visit.
  assert.equal((app.match(/boyPicked\(\)/g) || []).length, 3); // ספר menu, פרק menu, פרק buttons
});

test('My pesukim: the list gets the whole screen (wide page, one slim header row, compact rows), not a small box', () => {
  const css = read('chazara-cycle/chazara-cycle.css'), html = read('chazara-cycle/index.html');
  assert.match(html, /<div class="pesukim-head">\s*<h1 class="title inline">My pesukim<\/h1>[\s\S]*?id="perekPick"[\s\S]*?<\/div>\s*<\/div>/);
  assert.match(css, /#pesukim\{max-width:1320px/);
  assert.match(css, /#pesukim \.pesukim-head\{display:flex/);
  assert.match(css, /#pesukim \.prow \.hebrew\{font-size:21px;line-height:1\.45\}/);
  // The list itself still fills the tall card and is the only thing that scrolls.
  assert.match(css, /\.list\{flex:1;min-height:0;overflow-y:auto/);
  assert.match(html, /chazara-cycle\.css\?v=20261226-range2/);
  assert.match(html, /app\.js\?v=20261226-range1/);
});

test('tap grid: pesukim grouped by perek in Torah order, opening on the class perek, else his place (owner, 22 Dec 2026)', () => {
  const k = (p, s) => CC.keyOf('Bereishis', p, s);
  const keys = [k(3, 2), k(2, 5), k(3, 1), k(2, 1), k(2, 5)];
  const choice = CC.perakimChoice({ sefer: 'Bereishis', perakim: { p2: true, p3: true } });
  const g = CC.gridGroups(keys, choice, k(2, 5));
  assert.deepEqual(g.groups.map(x => [x.perek, x.keys]), [[2, [k(2, 1), k(2, 5)]], [3, [k(3, 1), k(3, 2)]]]);
  assert.equal(g.start, 1, 'class perek ג׳');
  assert.equal(CC.gridGroups(keys, null, k(2, 5)).start, 0, 'no choice: the perek of his place');
  assert.equal(CC.gridGroups(keys, null, k(3, 1)).start, 1);
  // The class perek has none of these pesukim: his place decides.
  assert.equal(CC.gridGroups([k(2, 1), k(3, 1)], CC.perakimChoice({ sefer: 'Bereishis', perakim: { p4: true } }), k(3, 1)).start, 1);
  assert.deepEqual(CC.gridGroups([], choice, null), { groups: [], start: 0 });
  assert.equal(CC.firstWords('אחת שתיים שלוש ארבע'), 'אחת שתיים שלוש…');
  assert.equal(CC.firstWords('אחת שתיים'), 'אחת שתיים');
  assert.equal(CC.firstWords(''), '');
});

test('tap grid: every place a boy picks a pasuk uses it (start, extra practice, which pesukim), no long lists of rows', () => {
  const app = read('chazara-cycle/app.js'), html = read('chazara-cycle/index.html'), css = read('chazara-cycle/chazara-cycle.css');
  assert.match(app, /function pasukGrid\(box, keys, opts\)/);
  // Which pesukim: the same grid, but he taps the first and last pasuk (no tick per pasuk any more, 25 Dec 2026).
  assert.match(app, /reviewGrid = pasukGrid\(list, keys, \{ preferKey: first, extraKey: state\.extraKey, mark: rangeMark, onPick: pickRangeEnd \}\)/);
  assert.match(app, /const ticked = rangeKeys\(\);/);
  assert.match(app, /if \(keys\.length\) pasukGrid\(list, keys, \{\s*preferKey: next, here: next,/);
  assert.ok(!/className = 'row'/.test(app), 'no more long rows to pick from');
  // My pesukim: perek buttons instead of the drop-downs when the teacher opened a few perakim.
  assert.match(html, /id="perekChips"/);
  assert.match(app, /useChips = !!c && perakim\.length <= 12/);
  assert.match(css, /\.pgrid\{display:grid;grid-template-columns:repeat\(auto-fill,minmax\(150px,1fr\)\)/);
  assert.match(html, /app\.js\?v=20261226-range1/);
});

test('Finish review: first and last pasuk, wrapping past the end, same = one, All = the whole round once (owner, 25 Dec 2026)', () => {
  const keys = [k(2, 3), k(2, 1), k(2, 2), k(3, 1), k(2, 2), 'not a key'];
  assert.deepEqual(CC.reviewRange(keys, k(2, 2), k(3, 1)), [k(2, 2), k(2, 3), k(3, 1)], 'partial range, Torah order');
  assert.deepEqual(CC.reviewRange(keys, k(3, 1), k(2, 2)), [k(3, 1), k(2, 1), k(2, 2)], 'wraps from the end back to the start');
  assert.deepEqual(CC.reviewRange(keys, k(2, 2), k(2, 2)), [k(2, 2)], 'same first and last: one pasuk');
  assert.deepEqual(CC.reviewRange(keys, k(2, 2), k(2, 2), true), [k(2, 1), k(2, 2), k(2, 3), k(3, 1)], 'All pesukim: each once');
  assert.deepEqual(CC.reviewRange(keys, k(9, 9), k(2, 2)), [], 'a first pasuk not in his cycle: nothing');
  assert.deepEqual(CC.reviewRange(keys, k(2, 1), k(9, 9)), [k(2, 1)], 'an unknown last pasuk: only the first');
  assert.deepEqual(CC.reviewRange([], k(2, 1), k(2, 2), true), []);
  // Counting: the existing save moves his place and counts each pasuk once, a whole round starts round 2.
  let c = CC.normalize(null);
  [k(2, 1), k(2, 2), k(2, 3), k(3, 1)].forEach(x => { c = CC.add(c, x, 1); });
  const all = CC.applyReviewed(c, CC.reviewRange(Object.keys(c.items), k(2, 1), k(2, 1), true), 5);
  assert.equal(all.moved.length, 4); assert.equal(all.newRound, true); assert.equal(all.cycle.next, k(2, 1)); assert.equal(all.cycle.log.total, 4);
  const part = CC.applyReviewed(c, CC.reviewRange(Object.keys(c.items), k(2, 1), k(2, 2)), 5);
  assert.deepEqual(part.moved, [k(2, 1), k(2, 2)]); assert.equal(part.cycle.next, k(2, 3)); assert.equal(part.cycle.log.total, 2);
});

test('Live session: Next and Previous go round the cycle, One pasuk / Many pesukim only change what is shown', () => {
  const app = read('chazara-cycle/app.js'), html = read('chazara-cycle/index.html');
  assert.match(app, /live\.index = \(\(Math\.trunc\(i\) % n\) \+ n\) % n;/);
  assert.match(app, /\$\('prevPasuk'\)\.disabled = n < 2;/);
  assert.match(app, /\$\('nextPasuk'\)\.disabled = n < 2;/);
  assert.ok(!/live\.index >= live\.keys\.length - 1/.test(app), 'Next is never stuck on the last pasuk');
  assert.match(html, /id="viewOne"[^>]*>One pasuk<\/button><button type="button" id="viewMany"[^>]*>Many pesukim<\/button>/);
  assert.match(html, /<div class="many-list" id="liveMany" hidden><\/div>/);
  // setView touches only what is shown: no timer, meter, points or report calls inside it.
  const setView = app.slice(app.indexOf('function setView('), app.indexOf("$('viewOne').onclick"));
  assert.ok(setView.length > 200);
  assert.ok(!/report\(|finishLive|tickLive|speak\.|meter\.|points|server\(/.test(setView), 'the view switch never touches timer, mic or points');
  // Moving between pesukim never saves anything as reviewed: only the Save button on the review screen does.
  const showPasuk = app.slice(app.indexOf('function showPasuk('), app.indexOf('function setView('));
  assert.ok(!/applyReviewed|changeCycle|server\(/.test(showPasuk));
  assert.equal((app.match(/CC\.applyReviewed\(/g) || []).length, 1);
  // The last pasuk on screen only prefills "Last pasuk"; he sees it and taps Save.
  assert.match(app, /shown: state\.view === 'one' \? live\.keys\[live\.index\] : null/);
  assert.match(html, /id="rangeFirst"[\s\S]*id="rangeLast"[\s\S]*id="rangeAll"/);
  assert.match(html, /id="noneReviewed"/);
});
