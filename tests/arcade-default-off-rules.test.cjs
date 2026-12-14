'use strict';
// HIGH RISK piece of "every student tool and arcade game is closed by default": the itemAccess database rules, the server copy
// of the shared policy, and the server check.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const policy = require('../backend/functions/arcade-open-policy.cjs');
const switches = require('../backend/functions/multiplayer-game-switches-core.cjs');

const rules = JSON.parse(fs.readFileSync('firebase-rules.json', 'utf8'));
const classNode = rules.rules.multiplayerCenter.workspaces.$workspaceId.classes.$classId;
// These checks read the arcade nodes in firebase-rules.json. The rules were deployed from the combined rules PR (#1264); until that
// PR is merged into main this file has no itemAccess, so the rules checks wait for it instead of failing.
const RULES_HAVE_ARCADE = JSON.stringify(rules).includes('itemAccess');
const RULE_TEST = { skip: RULES_HAVE_ARCADE ? false : 'firebase-rules.json on main has no arcade nodes until #1264 merges' };
const NOW = Date.parse('2026-12-08T17:00:00Z');

test('rules: the old three leaves are gone and itemAccess is teacher-only (no multiplayer grant needed)', RULE_TEST, () => {
  for (const leaf of ['gamesOpenUntil', 'gamesClosedUntil', 'gamesDefaultOn']) assert.equal(classNode[leaf], undefined, leaf + ' removed');
  const write = classNode.itemAccess['.write'];
  assert.ok(write.includes("'/teachers/' + auth.uid + '/active').val() == true"), 'active teacher/owner check');
  assert.ok(write.includes("'/classIds/' + $classId).val() == true"), 'teacher of this class');
  assert.ok(write.includes("'/active').val() != false"), 'class active');
  assert.ok(write.includes("'/teacherIds/' + auth.uid).val() == true"), 'teacherIds check');
  assert.ok(!write.includes('toolGrants'), 'no multiplayer grant clause');
  assert.ok(!write.includes('multiplayer-center'), 'no multiplayer-center clause');
  assert.ok(!/b3StudentId/.test(write), 'no student branch: a boy can never write it');
  assert.match(classNode.gamesLocked['.validate'], /isBoolean/, 'gamesLocked unchanged');
  assert.ok(classNode.gamesLocked['.write'].includes('toolGrants'), 'gamesLocked write rule untouched');
});

test('rules: the four children validate item ids and values, and refuse anything else', RULE_TEST, () => {
  const node = classNode.itemAccess;
  for (const [leaf, valueCheck] of [['openUntil', /isNumber\(\) && newData\.val\(\) >= 0/], ['allowUntil', /isNumber\(\) && newData\.val\(\) >= 0/], ['closedUntil', /isNumber\(\) && newData\.val\(\) >= 0/], ['defaultOn', /newData\.isBoolean\(\)/], ['preset', /newData\.val\(\) == true/]]) {
    assert.match(node[leaf].$item['.validate'], /\$item\.matches\(\/\^\[a-z0-9-\]\{1,40\}\$\/\)/, leaf + ' item id');
    assert.match(node[leaf].$item['.validate'], valueCheck, leaf + ' value');
    assert.equal(node[leaf].$other, undefined, leaf + ' has no sibling wildcard (Firebase allows one per node)');
  }
  assert.equal(node.$other['.validate'], false);
  assert.deepEqual(Object.keys(node).filter(k => !k.startsWith('.') && !k.startsWith('$')).sort(), ['allowUntil', 'closedUntil', 'dailyMinutes', 'defaultOn', 'extraMinutes', 'group', 'openUntil', 'preset']);
});

test('server copies of the policy are identical, and equal to the page copy when present', () => {
  const a = fs.readFileSync('backend/functions/arcade-open-policy.cjs', 'utf8');
  assert.equal(fs.readFileSync('backend/functions-staging/arcade-open-policy.cjs', 'utf8'), a);
  if (fs.existsSync('arcade-open-policy.js')) assert.equal(fs.readFileSync('arcade-open-policy.js', 'utf8'), a);
});

test('policy: closed by default, timer opens then expires, closed-today beats default-on, default-on opens', () => {
  assert.equal(policy.evaluate({}, 'checkers', NOW).open, false);
  assert.equal(policy.evaluate({}, 'halacha', NOW).open, false);
  assert.equal(policy.evaluate({ itemAccess: { openUntil: { checkers: NOW + 60000 } } }, 'checkers', NOW).open, true);
  assert.equal(policy.evaluate({ itemAccess: { openUntil: { checkers: NOW + 60000 } } }, 'bingo', NOW).open, false, 'only that item');
  assert.equal(policy.evaluate({ itemAccess: { openUntil: { checkers: NOW - 1 } } }, 'checkers', NOW).open, false, 'expired');
  const both = { itemAccess: { defaultOn: { checkers: true }, closedUntil: { checkers: NOW + 60000 } } };
  assert.equal(policy.evaluate(both, 'checkers', NOW).reason, 'closed-today');
  assert.equal(policy.evaluate({ itemAccess: { defaultOn: { checkers: true } } }, 'checkers', NOW).reason, 'default-on');
  assert.equal(policy.evaluate({ itemAccess: { defaultOn: { 'not-a-game': true } } }, 'not-a-game', NOW).open, false, 'unknown item');
});

test('policy: gamesLocked closes games only, Class Activities is a tool (closed by default), any-game check', () => {
  const state = { gamesLocked: true, itemAccess: { defaultOn: { checkers: true, halacha: true } } };
  assert.equal(policy.evaluate(state, 'checkers', NOW).reason, 'locked');
  assert.equal(policy.evaluate(state, 'halacha', NOW).open, true, 'tools are not games');
  assert.equal(policy.evaluate(state, 'class-activities', NOW).open, false);
  assert.equal(policy.evaluate({}, 'class-activities', NOW).reason, 'default-off');
  assert.equal(policy.anyGameOpen({}, NOW), false);
  assert.equal(policy.anyGameOpen({ itemAccess: { defaultOn: { halacha: true } } }, NOW), false, 'a tool is not a game');
  assert.equal(policy.anyGameOpen({ itemAccess: { openUntil: { bingo: NOW + 1000 } } }, NOW), true);
  assert.equal(policy.anyGameOpen({ gamesLocked: true, itemAccess: { defaultOn: { bingo: true } } }, NOW), false);
});

test('policy: write helpers (open, close, open only selected, defaults, presets)', () => {
  const day = policy.endOfNewYorkDay(NOW);
  assert.ok(day > NOW && day - NOW <= 25 * 3600000);
  const open = policy.openWrites(['checkers', 'halacha', 'class-activities', 'checkers'], NOW, 10);
  assert.equal(open['itemAccess/openUntil/checkers'], NOW + 600000);
  assert.equal(open['itemAccess/closedUntil/checkers'], null);
  assert.equal(open.gamesLocked, false, 'opening a game clears the old lock');
  assert.equal(open['itemAccess/openUntil/halacha'], NOW + 600000);
  assert.equal(open['itemAccess/openUntil/class-activities'], NOW + 600000, 'Class Activities opens like any other tool');
  assert.equal(policy.openWrites(['bingo'], NOW, 0)['itemAccess/openUntil/bingo'], day, 'no timer: until end of day');
  assert.equal(policy.openWrites(['bingo'], NOW, 100000)['itemAccess/openUntil/bingo'], day, 'never beyond the end of the day');
  assert.equal(policy.openWrites(['halacha'], NOW, 10).gamesLocked, undefined, 'opening a tool leaves the games lock');
  const close = policy.closeWrites(['bingo'], NOW);
  assert.deepEqual(close, { 'itemAccess/openUntil/bingo': null, 'itemAccess/closedUntil/bingo': day });
  const only = policy.openOnlyWrites(['bingo'], NOW, 10);
  assert.equal(only['itemAccess/openUntil/bingo'], NOW + 600000);
  assert.equal(only['itemAccess/closedUntil/checkers'], day);
  assert.equal(only['itemAccess/closedUntil/bingo'], null);
  assert.equal(only['itemAccess/closedUntil/class-activities'], day, 'Class Activities is closed like every other tool that is not picked');
  assert.deepEqual(policy.defaultWrites('bingo', true), { 'itemAccess/defaultOn/bingo': true });
  assert.deepEqual(policy.defaultWrites('bingo', false), { 'itemAccess/defaultOn/bingo': null });
  assert.deepEqual(policy.defaultWrites('nope', true), {});
  const preset = policy.presetWrites(['bingo']);
  assert.equal(preset['itemAccess/preset/bingo'], true);
  assert.equal(preset['itemAccess/preset/checkers'], null);
  // every written key and value must pass the rules above
  for (const [key, value] of Object.entries({ ...open, ...only, ...preset })) {
    if (key === 'gamesLocked') continue;
    assert.ok(/^itemAccess\/(openUntil|closedUntil|defaultOn|preset)\/[a-z0-9-]{1,40}$/.test(key), 'valid path ' + key);
    assert.ok(value === null || value === true || (typeof value === 'number' && value >= 0), 'valid value for ' + key);
  }
});

test('policy: the end of the day is the next New York midnight, also on the clock-change days', () => {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  for (const iso of ['2026-03-08T12:00:00Z', '2026-03-08T04:30:00Z', '2026-11-01T12:00:00Z', '2026-11-01T03:59:00Z', '2026-12-08T17:00:00Z', '2026-12-09T04:59:59Z', '2026-12-09T05:00:00Z']) {
    const now = Date.parse(iso), end = policy.endOfNewYorkDay(now);
    const parts = Object.fromEntries(fmt.formatToParts(new Date(end)).filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
    assert.deepEqual([parts.hour, parts.minute, parts.second], [0, 0, 0], iso + ' ends at midnight');
    assert.ok(end > now && end - now <= 25 * 3600000, iso + ' within a day');
  }
});

test('policy: every server game key is a known game item', () => {
  for (const key of switches.ALL_GAME_KEYS) {
    assert.ok(policy.isKnown(key) && policy.isGame(key), key + ' is a game item in the policy');
  }
});

test('both copies of the Arcade function read gamesLocked and itemAccess, check each game, and honour a Locks-panel unlock', () => {
  for (const f of ['backend/functions/multiplayer-games.js', 'backend/functions-staging/multiplayer-games.js']) {
    const src = fs.readFileSync(f, 'utf8');
    assert.match(src, /require\('\.\/arcade-open-policy\.cjs'\)/);
    assert.ok(src.includes('/gamesLocked') && src.includes('/itemAccess'), f);
    for (const old of ['gamesOpenUntil', 'gamesClosedUntil', 'gamesDefaultOn']) assert.ok(!src.includes(old), f + ' no ' + old);
    assert.match(src, /arcadeOpen\.anyGameOpen\(/);
    assert.match(src, /arcadeOpen\.evaluate\(state, gameKey, at\)/);
    assert.match(src, /Your teacher has not opened this game yet\./);
    assert.match(src, /lock\.state\?\.kind !== 'override-open'/);
    assert.match(src, /featureLockedForClass\(store, classId, 'multiplayer-center', Date\.now\(\), workspaceId\)/);
  }
});
test('rules: gameGroups is owner-only to write, readable by signed-in teachers and students, validates learning|recess', RULE_TEST, () => {
  const node = rules.rules.multiplayerCenter.workspaces.$workspaceId.gameGroups;
  assert.ok(node, 'gameGroups exists');
  const write = node['.write'];
  assert.ok(write.includes("'/role').val() == 'owner'"), 'owner role check');
  assert.ok(write.includes("'/teachers/' + auth.uid + '/active').val() == true"), 'active teacher record');
  assert.ok(write.includes("root.child('b3Games/admins/' + auth.uid).exists()"), 'admin record exists');
  assert.ok(write.includes("root.child('b3Games/admins/' + auth.uid + '/active').val() != false"), 'admin active');
  assert.ok(!write.includes("== 'teacher'"), 'plain teacher can not write');
  assert.ok(!/b3StudentId|b3ClassId|classIds/.test(write), 'no student or teacher-class path in write');
  const read = node['.read'];
  assert.ok(read.startsWith('auth != null'), 'read requires sign-in');
  assert.ok(read.includes("'/teachers/' + auth.uid + '/active').val() == true"), 'teacher of this workspace can read');
  assert.ok(read.includes('auth.token.b3StudentId != null') && read.includes('auth.token.b3ClassId != null'), 'student can read');
  assert.match(node.$game['.validate'], /\$game\.matches\(\/\^\[a-z0-9-\]\{1,40\}\$\/\)/);
  assert.ok(node.$game['.validate'].includes("newData.val() == 'learning'") && node.$game['.validate'].includes("newData.val() == 'recess'"));
  assert.equal(node.$other, undefined, 'no sibling wildcard');
  assert.deepEqual(Object.keys(node).filter(k => !k.startsWith('.') && !k.startsWith('$')), []);
});

test('server copies of the policy are byte-equal to the client file of the arcade-games worktree when readable', () => {
  const src = 'D:/GitHub/B3-games/.claude/worktrees/arcade-games-default-off-332706/arcade-open-policy.js';
  if (!fs.existsSync(src)) return;
  const want = fs.readFileSync(src);
  assert.ok(fs.readFileSync('backend/functions/arcade-open-policy.cjs').equals(want));
  assert.ok(fs.readFileSync('backend/functions-staging/arcade-open-policy.cjs').equals(want));
});

test('rules: no node in firebase-rules.json has more than one $-wildcard child (Firebase rejects the file)', RULE_TEST, () => {
  const bad = [];
  (function walk(o, path) {
    if (!o || typeof o !== 'object') return;
    const wild = Object.keys(o).filter(k => k.startsWith('$'));
    if (wild.length > 1) bad.push(path + ' -> ' + wild.join(', '));
    for (const k of Object.keys(o)) walk(o[k], path + '/' + k);
  })(rules, '');
  assert.deepEqual(bad, []);
});

test('rules: unknown or badly named keys under gameGroups and itemAccess are still rejected by the single wildcard validate', RULE_TEST, () => {
  const gg = rules.rules.multiplayerCenter.workspaces.$workspaceId.gameGroups;
  assert.ok(gg.$game['.validate'].includes('$game.matches(/^[a-z0-9-]{1,40}$/)'));
  for (const leaf of ['openUntil', 'closedUntil', 'defaultOn', 'preset', 'dailyMinutes', 'group']) {
    assert.ok(classNode.itemAccess[leaf].$item['.validate'].includes('$item.matches(/^[a-z0-9-]{1,40}$/)'), leaf);
  }
  assert.equal(classNode.itemAccess.$other['.validate'], false, 'unknown itemAccess children rejected');
  const re = /^[a-z0-9-]{1,40}$/;
  for (const badKey of ['Bad Key', 'UPPER', 'a.b', '', 'x'.repeat(41)]) assert.ok(!re.test(badKey), badKey);
});

// ---- Daily minutes, extra minutes, game time, school defaults ----
const ws = rules.rules.multiplayerCenter.workspaces.$workspaceId;
const ITEM_RE = '$item.matches(/^[a-z0-9-]{1,40}$/)';
const INT_0_600 = /newData\.isNumber\(\) && newData\.val\(\) % 1 == 0 && newData\.val\(\) >= 0 && newData\.val\(\) <= 600/;

test('rules: defaultOn takes true or false; dailyMinutes is an integer 0..600; group is learning|recess; extraMinutes is day/student/item', RULE_TEST, () => {
  const ia = classNode.itemAccess;
  assert.ok(ia.defaultOn.$item['.validate'].startsWith(ITEM_RE));
  assert.ok(ia.defaultOn.$item['.validate'].includes('newData.isBoolean()'));
  assert.ok(!ia.defaultOn.$item['.validate'].includes('== true'), 'false is allowed now');
  assert.ok(ia.preset.$item['.validate'].includes('== true'), 'preset unchanged');
  assert.ok(ia.dailyMinutes.$item['.validate'].startsWith(ITEM_RE));
  assert.match(ia.dailyMinutes.$item['.validate'], INT_0_600);
  assert.ok(ia.group.$item['.validate'].startsWith(ITEM_RE));
  assert.ok(ia.group.$item['.validate'].includes("newData.val() == 'learning'") && ia.group.$item['.validate'].includes("newData.val() == 'recess'"));
  const day = ia.extraMinutes.$day, student = day.$student, item = student.$item;
  assert.equal(day['.validate'], '$day.matches(/^\\d{4}-\\d{2}-\\d{2}$/)');
  assert.equal(student['.validate'], '$student.matches(/^[A-Za-z0-9_-]{1,100}$/)');
  assert.ok(item['.validate'].startsWith(ITEM_RE));
  assert.match(item['.validate'], INT_0_600);
  for (const n of [ia.dailyMinutes, ia.group, ia.extraMinutes, day, student]) assert.equal(n.$other, undefined);
  for (const n of [ia.dailyMinutes, ia.group, ia.extraMinutes, day, student, item]) assert.equal(n['.write'], undefined, 'no own write: they inherit the teacher-only itemAccess write');
  assert.equal(classNode.itemAccess['.write'].includes('b3StudentId'), false, 'students cannot write any itemAccess child');
});

test('rules: schoolDefaults is owner-only to write, same read as gameGroups, validates booleans and 0..600 minutes', RULE_TEST, () => {
  const node = ws.schoolDefaults;
  assert.ok(node, 'schoolDefaults exists');
  assert.equal(node['.write'], ws.gameGroups['.write'], 'same owner-only expression as gameGroups');
  assert.equal(node['.read'], ws.gameGroups['.read']);
  assert.ok(node['.write'].includes("'/role').val() == 'owner'") && !node['.write'].includes("== 'teacher'"));
  assert.ok(!/b3StudentId|b3ClassId|classIds/.test(node['.write']), 'a student or plain teacher can never write it');
  assert.ok(node.defaultOn.$item['.validate'].startsWith(ITEM_RE) && node.defaultOn.$item['.validate'].includes('newData.isBoolean()'));
  assert.ok(node.dailyMinutes.$item['.validate'].startsWith(ITEM_RE));
  assert.match(node.dailyMinutes.$item['.validate'], INT_0_600);
  assert.deepEqual(Object.keys(node).filter(k => !k.startsWith('.')).sort(), ['dailyMinutes', 'defaultOn']);
  assert.ok(ws.gameGroups, 'gameGroups (the school category map) is unchanged');
});

test('rules: gameTime is a sibling of itemAccess, readable through the class read, writable by the boy himself (growth-limited) or the class teacher/owner', RULE_TEST, () => {
  const gt = classNode.gameTime;
  assert.ok(gt, 'gameTime exists under the class');
  assert.equal(gt['.write'], undefined);
  // Since the hardened rules went live (#1133, 2026-12-10) a boy reads his own class's game time (like itemAccess) without the
  // multiplayer-center grant; teachers and the owner still read it through the class read.
  assert.equal(gt['.read'], classNode.itemAccess['.read'], 'boys of this class read it the same way as itemAccess');
  assert.ok(gt['.read'].includes('auth.token.b3ClassId == $classId') && gt['.read'].includes("'/members/' + auth.token.b3StudentId + '/active').val() != false"), 'only active members of this class');
  const cr = classNode['.read'];
  assert.ok(cr.includes('auth.token.b3StudentId != null') && cr.includes('auth.token.b3ClassId == $classId'), 'class read: students of this class');
  assert.ok(cr.includes("'/role').val() == 'teacher'") && cr.includes("'/role').val() == 'owner'"), 'class read: teachers and owner');
  assert.equal(gt.$day['.validate'], '$day.matches(/^\\d{4}-\\d{2}-\\d{2}$/)');
  assert.equal(gt.$day.$student['.validate'], '$student.matches(/^[A-Za-z0-9_-]{1,100}$/)');
  const item = gt.$day.$student.$item;
  const w = item['.write'];
  const cut = w.indexOf(') || (auth != null && auth.uid != null');
  const studentBranch = w.slice(0, cut), teacherBranch = w.slice(cut);
  assert.ok(cut > 0);
  assert.ok(studentBranch.includes('auth.token.b3StudentId == $student'), 'only his own record');
  assert.ok(studentBranch.includes('auth.token.b3ClassId == $classId'), 'only his own class');
  assert.ok(studentBranch.includes('newData.exists()'), 'a boy cannot delete (reset) his time');
  assert.ok(studentBranch.includes("'/members/' + $student).exists()") && studentBranch.includes("'/members/' + $student + '/active').val() != false"), 'active member');
  assert.ok(studentBranch.includes("'/classes/' + $classId + '/active').val() != false"), 'active class');
  assert.ok(studentBranch.includes('toolGrants/multiplayer-center'), 'same grant conditions as other student rules');
  const itemAccessTeacher = classNode.itemAccess['.write'];
  assert.ok(teacherBranch.includes(itemAccessTeacher.slice(1, -1)), 'teacher/owner branch is exactly the itemAccess.write condition');
  assert.ok(!/b3StudentId/.test(teacherBranch), 'teacher branch has no student claim');
});

// Light evaluation of a .validate expression (not the Firebase emulator): the expression is plain JS once the rules API is stubbed.
const evalValidate = (expr, { item = 'checkers', next, prev, studentId = 'avi' }) => {
  const mk = v => ({ val: () => v, exists: () => v !== undefined && v !== null, isNumber: () => typeof v === 'number', isBoolean: () => typeof v === 'boolean' });
  const fn = new Function('$item', 'newData', 'data', 'auth', 'return !!(' + expr.replace(/\.matches\(/g, '.match(') + ');');
  return fn(item, mk(next), mk(prev), { token: { b3StudentId: studentId } });
};

test('rules logic (evaluated lightly, not emulator-verified): a boy can only grow his game time, by at most 120 per write, up to 86400, as an integer', RULE_TEST, () => {
  const v = classNode.gameTime.$day.$student.$item['.validate'];
  const boy = (prev, next, extra = {}) => evalValidate(v, { next, prev, ...extra });
  assert.equal(boy(undefined, 30), true, 'first write');
  assert.equal(boy(undefined, 120), true);
  assert.equal(boy(undefined, 121), false, 'cannot jump past 120 at once');
  assert.equal(boy(100, 220), true);
  assert.equal(boy(100, 221), false);
  assert.equal(boy(100, 100), true, 'same value is fine');
  assert.equal(boy(100, 99), false, 'cannot go down');
  assert.equal(boy(100, 0), false, 'cannot reset');
  assert.equal(boy(86350, 86400), true);
  assert.equal(boy(86400, 86401), false, 'daily cap');
  assert.equal(boy(10, 10.5), false, 'integers only');
  assert.equal(boy(10, '20'), false, 'numbers only');
  assert.equal(boy(10, -5), false);
  assert.equal(boy(undefined, 30, { item: 'Bad Key' }), false, 'item id checked');
  const teacher = (prev, next) => evalValidate(v, { next, prev, studentId: null });
  assert.equal(teacher(500, 0), true, 'a teacher can reset a boy to 0');
  assert.equal(teacher(undefined, 3000), true, 'and set any value');
  assert.equal(teacher(100, 86401), false, 'but the daily cap and integer rules still apply');
  assert.equal(teacher(100, 1.5), false);
});
