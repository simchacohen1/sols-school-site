'use strict';
// Interactive "who really sees it" (2026-12-14). On that morning B3 ET's boys were listed in the teacher's bar as joined, but they
// saw nothing, and nothing recorded why. Now each boy's page reports whether the activity is really on his screen (ia-shown, one
// code), the bar shows "x / y see it" and names the rest with the reason, Send again goes to just them, and the live log gets
// codes and counts only (no names, no student ids). These tests keep that from being undone.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Core = require('../class-pointer-prototype/interactive-core.js');
const read = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const view = read('class-pointer-prototype/interactive-view.js');
const mode = read('class-pointer-prototype/interactive-mode.js');
const classroom = read('class-pointer-prototype/classroom.js');
const source = read('backend/functions/class-pointer-share-auth.js');

// ---------- the rules ----------
const boys = [{ key: 'id:a1', name: 'Avi' }, { key: 'id:a2', name: 'Beni' }, { key: 'id:a3', name: 'Chaim' }];

test('a boy counts as seeing it only by his own page’s recent report', () => {
  const now = 100000;
  const sum = Core.seeSummary(boys, { 'id:a1': { why: 'shown', at: now - 2000 }, 'id:a2': { why: 'tab-hidden', at: now - 1000 } }, { 'id:a3': now - 60000 }, now);
  assert.equal(sum.total, 3); assert.equal(sum.seeing, 1);
  assert.deepEqual(sum.notYet.map(b => [b.name, b.why]), [['Beni', 'tab-hidden'], ['Chaim', 'no-answer']]);
  assert.equal(Core.seeText(sum), '1 of 3 see it · Not yet: Beni (he is on another tab or window), Chaim (no answer from his page)');
});

test('an old "shown" report does not count: a page that went quiet is "no answer"', () => {
  const now = 100000;
  const sum = Core.seeSummary(boys.slice(0, 1), { 'id:a1': { why: 'shown', at: now - Core.REPORT_STALE_MS - 1 } }, {}, now);
  assert.deepEqual(sum.notYet.map(b => b.why), ['no-answer']);
});

test('just sent: "sending…" for a few seconds, then "no answer" if his page never says anything', () => {
  const now = 100000;
  assert.equal(Core.seeSummary(boys.slice(0, 1), {}, { 'id:a1': now - 2000 }, now).notYet[0].why, 'sending');
  assert.equal(Core.seeSummary(boys.slice(0, 1), {}, { 'id:a1': now - Core.ANSWER_WAIT_MS - 1 }, now).notYet[0].why, 'no-answer');
});

test('everyone sees it: "✓ All N boys see it"', () => {
  const now = 5000, r = {}; for (const b of boys) r[b.key] = { why: 'shown', at: now };
  assert.equal(Core.seeText(Core.seeSummary(boys, r, {}, now)), '✓ All 3 boys see it');
  assert.equal(Core.seeText(Core.seeSummary([], {}, {}, now)), '');
});

test('only known codes, for this activity, are accepted from a boy', () => {
  const state = { active: true, id: 'act1' };
  assert.equal(Core.cleanShowReport(state, { type: 'ia-shown', id: 'act1', why: 'covered' }), 'covered');
  assert.equal(Core.cleanShowReport(state, { type: 'ia-shown', id: 'other', why: 'shown' }), null);
  assert.equal(Core.cleanShowReport(state, { type: 'ia-shown', id: 'act1', why: '<b>hi</b>' }), null);
  assert.equal(Core.cleanShowReport({ active: false, id: 'act1' }, { type: 'ia-shown', id: 'act1', why: 'shown' }), null);
  for (const code of Core.SHOW_CODES) assert.ok(Core.WHY_TEXT[code], 'every code has plain words for the teacher: ' + code);
});

// ---------- the boy's page ----------
test('boy: reports on start, when it shows, on every keep-alive and when he switches tabs; failures say why', () => {
  assert.match(view, /type:'ia-shown',id:v\.id,why/);
  assert.match(view, /v\.shown=true;v\.failed='';report\(v,true\)/, 'watch: reported as soon as the copy is visible');
  assert.match(view, /frame\.addEventListener\('load',\(\)=>\{if\(view===v&&v\.frame===frame\)\{v\.shown=true;report\(v,true\)\}\}\)/, 'own copy: reported when his copy has loaded');
  assert.match(view, /if\(message\.type==='ia-alive'\)\{report\(view\);return true\}/);
  assert.match(view, /addEventListener\('visibilitychange'/);
  for (const code of ['load-failed', 'old-browser', 'unpack-failed', 'too-big', 'covered', 'tab-hidden', 'no-picture']) assert.ok(view.includes("'" + code + "'"), code);
  assert.match(view, /document\.elementFromPoint\(/, 'checks whether something covers the copy');
});

test('boy: sent to him but no copy open on his page -> he asks for it again (rate limited)', () => {
  assert.match(view, /if\(!view\|\|view\.id!==id\)\{if\(message\.type==='ia-alive'\|\|message\.type==='ia-follow'\|\|message\.type==='ia-data'\|\|message\.type==='ia-control'\)askAgain\(id\);return true\}/);
  assert.match(view, /function askAgain\(id\)\{const now=Date\.now\(\);if\(now-askedAt<5000\)return;/);
});

test('boy: an own copy sent again (Send again) is opened afresh, not kept broken', () => {
  assert.match(view, /if\(view&&view\.id===s\.id&&view\.own&&message\.again!==true\)/);
});

test('boy: the live log sends codes, times, the class id and a random tab id only', () => {
  const log = view.slice(view.indexOf('function log(v,why)'), view.indexOf('const cleanCls'));
  assert.match(log, /action:'iaLog',who:'boy',mode:v\.own\?'own':'watch',why,ms,cls:v\.cls,v:VERSION\+\(v\.link\?'-f':''\),anon/);
  assert.doesNotMatch(log, /name|studentId|firebase|getIdToken/);
  assert.match(log, /Object\.keys\(v\.logged\)\.length>=3/, 'a few records per activity at most');
});

// ---------- the teacher's page ----------
test('teacher: ia-shown reaches the Interactive code from boys in the lesson (both connection kinds)', () => {
  const lines = classroom.split('\n').filter(l => l.includes("message.type==='ia-shown'"));
  assert.equal(lines.length, 2);
  for (const l of lines) assert.match(l, /ClassPointerInteractive\?\.fromStudent\(member,message\)/);
  assert.match(mode, /if\(message\.type==='ia-shown'\)\{\s*const why=Core\.cleanShowReport\(state,message\),key=Core\.studentKey\(member\);/);
});

test('teacher: the bar shows x / y, the line under it names who does not see it and why, with Send again', () => {
  assert.match(mode, /seePill\.textContent=sum\.total\?\(sum\.notYet\.length\?'⚠ ':'✓ '\)\+sum\.seeing\+'\/'\+sum\.total\+' see it':''/);
  assert.match(mode, /'Not seeing it: '\+waiting\.map\(b=>b\.name\+' \('\+b\.text\+'\)'\)\.join\(' · '\)/);
  assert.match(mode, /againBtn=h\('button',null,'↻ Send again'\)/);
  assert.match(mode, /box\.append\(bar,seeNote,noteLine,body\)/, 'the names line is its own row, never over the activity');
});

test('teacher: Send again re-sends to just the boys who do not see it (own copies afresh)', () => {
  const fn = mode.slice(mode.indexOf('function sendAgain(only)'), mode.indexOf('function logSeen('));
  assert.match(fn, /const keys=new Set\(sum\.notYet\.map\(b=>b\.key\)\.filter\(k=>!Array\.isArray\(only\)\|\|only\.includes\(k\)\)\)/);
  assert.match(fn, /if\(!keys\.has\(k\)\)continue;synced\.delete\(e\.connection\)/);
  assert.match(mode, /\.\.\.\(again\?\{again:true\}:\{\}\)/);
  assert.match(mode, /synced\.delete\(member\.connection\);seen\.again\.add\(Core\.studentKey\(member\)\)/, 'a boy whose copy broke gets a fresh one');
});

test('teacher: the live log gets counts only, no names', () => {
  const fn = mode.slice(mode.indexOf('function logSeen('), mode.indexOf('function setController('));
  assert.match(fn, /total:sum\.total,seeing:sum\.seeing,codes/);
  assert.doesNotMatch(fn, /\.name|studentId|key\b/);
});

// ---------- the function ----------
function fixture() {
  const rows = new Map(); let handler;
  const ref = path => ({
    push: async value => { rows.set(path + '/' + (rows.size + 1), JSON.parse(JSON.stringify(value))); },
    transaction: async cb => { const after = cb(rows.get(path) ?? null); if (after !== undefined) rows.set(path, after); return { committed: after !== undefined }; }
  });
  const database = () => ({ ref }); database.ServerValue = { TIMESTAMP: 'NOW' };
  const sandbox = { module: { exports: {} }, exports: {}, require: name => {
    if (name === 'firebase-functions/v2/https') return { onRequest: (_o, fn) => { handler = fn; return fn; } };
    if (name === 'firebase-admin') return { apps: [{}], database };
    if (name === 'node:crypto') return require('node:crypto');
    if (name === './student-locks-core.cjs') return { featureLockedForClass: async () => ({ locked: false }) };
    if (name === './student-passcodes.cjs') return { readPasscode: async () => ({}), key: () => true, equal: () => false };
    throw Error(name);
  }, Buffer, Date, console };
  vm.runInNewContext(source, sandbox);
  async function post(body) {
    const result = { statusCode: 200, body: null };
    const response = { set() { return this; }, status(c) { result.statusCode = c; return this; }, json(v) { result.body = v; return this; } };
    await handler({ method: 'POST', body, ip: '10.0.0.1', headers: {} }, response);
    return result;
  }
  return { rows, post };
}
const stored = f => [...f.rows.entries()].filter(([k]) => k.startsWith('b3Private/classPointerIaLog/'));

test('function: a boy record is kept under b3Private/classPointerIaLog/<day> with only the known fields', async () => {
  const f = fixture();
  const r = await f.post({ action: 'iaLog', who: 'boy', mode: 'own', why: 'covered', ms: 5300, cls: 'et', v: '20261214-seen1', anon: 'abc123abc123', name: 'Avi Synthetic', studentId: 'avi', pin: '1111' });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  const rows = stored(f); assert.equal(rows.length, 1);
  assert.match(rows[0][0], /^b3Private\/classPointerIaLog\/\d{8}\//);
  assert.deepEqual(Object.keys(rows[0][1]).sort(), ['anon', 'at', 'cls', 'mode', 'ms', 'v', 'who', 'why']);
  assert.equal(JSON.stringify(rows).match(/Avi|(?<!\d)1111(?!\d)/), null);   // a whole number: the day in the path is 20271111 on 11 November
  assert.equal([...f.rows.keys()].some(k => k.startsWith('b3Private/classPointerLinkLog/')), false, 'not mixed into the joining log');
});

test('function: a teacher record keeps counts only; junk and unknown codes are refused or dropped', async () => {
  const f = fixture();
  assert.equal((await f.post({ action: 'iaLog', who: 'teacher', mode: 'watch', when: 'start', cls: 'et', total: 22, seeing: 18, codes: { 'tab-hidden': 3, 'no-answer': 1, 'x<y': 5 }, names: ['Avi'] })).statusCode, 200);
  const row = stored(f)[0][1];
  assert.deepEqual(row.codes, { 'tab-hidden': 3, 'no-answer': 1 });
  assert.equal(row.total, 22); assert.equal(row.seeing, 18); assert.equal(row.names, undefined);
  assert.equal((await f.post({ action: 'iaLog', who: 'teacher', mode: 'watch', total: 2, seeing: 5 })).statusCode, 400);
  assert.equal((await f.post({ action: 'iaLog', who: 'boy', mode: 'watch', why: 'made-up', ms: 1 })).statusCode, 400);
  assert.equal((await f.post({ action: 'iaLog', who: 'someone', mode: 'watch', why: 'shown', ms: 1 })).statusCode, 400);
});

test('every boy code is accepted by the function (page and server lists match)', async () => {
  for (const why of Core.SHOW_CODES) {
    const f = fixture();
    assert.equal((await f.post({ action: 'iaLog', who: 'boy', mode: 'watch', why, ms: 10 })).statusCode, 200, why);
  }
});

// Each boy's name in the bar (owner, 14 Dec 2026): green with ✓ when he really sees it, red when not (hover: the reason), a small
// count at the end, and tapping a red name sends it again to just him. Names wrap, never scroll sideways or get cut off.
test('teacher: every name is green ✓ or red with the reason; tapping a red name resends to just him (and gives him control); count at the end', () => {
  assert.match(mode, /b\.classList\.toggle\('cpia-nosee',no\);b\.classList\.toggle\('cpia-sees',!no\)/);
  assert.match(mode, /\.cpia-bar \.cpia-names button\.cpia-sees\{background:#15803d/);
  assert.match(mode, /\.cpia-bar \.cpia-names button\.cpia-sees::before\{content:'✓ '\}/);
  assert.match(mode, /\.cpia-bar \.cpia-names button\.cpia-nosee\{background:#b91c1c/);
  // A red name sends it again to just him AND gives him control (B3 WT, 17 Dec 2026: see class-pointer-give-control.test.cjs).
  assert.match(mode, /if\(nosee&&p\.key!==state\.controller\)sendAgain\(\[p\.key\]\);/);
  assert.match(mode, /bar\.append\(title,names,seePill,/, 'the count comes after the names');
  assert.match(mode, /\.cpia-names\{[^}]*flex-wrap:wrap[^}]*overflow:visible/, 'names wrap: none hidden behind a sideways scroll');
  // the hover text
  const start = mode.indexOf('function nameTitle(b,why)'), body = mode.slice(start, mode.indexOf('\n  }', start) + 4);
  const nameTitle = new Function('state', body + ';return nameTitle');
  const b = { dataset: { name: 'Avi', key: 'k1' } };
  assert.equal(nameTitle({ shared: true, mode: 'watch', controller: '' })(b, 'on another tab or window'), 'Avi does not see it: on another tab or window. Tap to send it again to just him and give him control.');
  assert.equal(nameTitle({ shared: true, mode: 'own', controller: '' })(b, 'on another tab or window'), 'Avi does not see it: on another tab or window. Tap to send it again to just him.');
  assert.match(nameTitle({ shared: true, mode: 'watch', controller: '' })(b, null), /^Avi sees it\. Tap to give him control/);
  assert.equal(nameTitle({ shared: true, mode: 'own', controller: '' })(b, null), 'Avi sees it.');
});
test('teacher: Send again with a list sends only to those boys', () => {
  const start = mode.indexOf('function sendAgain(only)'), fn = mode.slice(start, mode.indexOf('function share('));
  const keysLine = fn.match(/const keys=new Set\(([^;]+)\);/)[1];
  const sum = { notYet: [{ key: 'a' }, { key: 'b' }] };
  const keys = only => new Set(new Function('sum', 'only', 'return ' + keysLine)(sum, only));
  assert.deepEqual([...keys(['b'])], ['b']);
  assert.deepEqual([...keys(undefined)], ['a', 'b']);
  assert.deepEqual([...keys(['z'])], [], 'a boy who already sees it is not sent anything');
});

test('the bar wraps and the names take their own line, so 12 boys are not squeezed into one name per line under the count', () => {
  // Staging 2026-12-15: in the tabs row the names box got ~40px, every name sat on its own line (bar 377px tall with 12 boys)
  // and "✓ 12/12 see it" lay on top of them.
  const mode = read('class-pointer-prototype/interactive-mode.js');
  assert.match(mode, /\.cpia-bar\{flex-wrap:wrap;row-gap:4px\}/);
  assert.match(mode, /\.cpia-names\{order:8;flex:1 1 260px;min-width:0;display:flex;flex-wrap:wrap/);
  assert.match(mode, /\.cpia-bar>\.cpia-see\{order:9\}/);
});
