'use strict';
// The function reads small class fields (class-light-read.cjs): answer a sub-path from the stored parent row.
const nestedData=(data,p)=>{if(data[p]!==undefined)return data[p];const k=String(p).split('/');for(let i=k.length-1;i>0;i--){const q=k.slice(0,i).join('/');if(data[q]!==undefined&&data[q]!==null)return k.slice(i).reduce((o,x)=>o==null?undefined:o[x],data[q]);}return undefined;};
// Regression: the two original classes are shown as "B3 ET" / "B3 WT", but their ids et / wt never change,
// so sign-ins, saved results, URLs, Nigri links and Nigri student ids keep working.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const C = 'b3Games/workspaces/b3-2026/classes/';

function load(file, data, coreResult) {
  const tokens = [];
  const admin = { apps: [{}], initializeApp() {}, app: () => ({ options: { projectId: 'test' } }), database: () => ({ ref: (p) => ({ once: async () => ({ val: () => nestedData(data, p) ?? null }), transaction: async () => ({ committed: true }) }) }), auth: () => ({ createCustomToken: async (uid, claims) => { tokens.push(claims); return 'token'; } }) };
  const ctx = { exports: {}, process: { env: {} }, Buffer, console, require: (n) => {
    if (n === 'firebase-functions/v2/https') return { onRequest: (o, fn) => fn };
    if (n === 'firebase-admin') return admin;
    if (n === './student-auth-core.cjs') return { studentAuth: async () => ({ ...coreResult }), studentClassBootstrap: (cls) => (cls ? { name: cls.name } : null) };
    if (n.startsWith('./')) return require(path.resolve(path.dirname(file), n));
    return require(n);
  } };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctx);
  return { tokens, run: async (body) => { const res = { set() {}, status(c) { this.code = c; return this; }, json(v) { this.body = v; return this; } }; await ctx.exports.funTorahStudentAuth({ method: 'POST', body, ip: '1.1.1.1' }, res); return res; } };
}
const renamed = () => ({
  'b3Games/students/s1/profile': { name: 'Sam', active: true },
  'b3Games/students/s1/memberships': { 'b3-2026_et': { workspaceId: 'b3-2026', classId: 'et', active: true }, 'b3-2026_wt': { workspaceId: 'b3-2026', classId: 'wt', active: true } },
  [C + 'et']: { active: true, name: 'B3 ET', members: { s1: { active: true } } },
  [C + 'wt']: { active: true, name: 'B3 WT', members: { s1: { active: true } } },
});

for (const file of ['backend/functions/student-auth.js', 'backend/functions-staging/student-auth.js']) {
  test(file + ': sign-in with the renamed classes still starts in et / wt', async () => {
    const x = load(path.join(root, file), renamed(), { ok: true, id: 's1', name: 'Sam', classId: 'et' });
    const r = await x.run({ action: 'login', name: 'Sam', pin: '1234' });
    assert.equal(r.code, undefined, JSON.stringify(r.body));
    assert.equal(r.body.classId, 'et');
    assert.equal(x.tokens[0].b3ClassId, 'et');
    assert.equal(JSON.stringify(r.body.classChoices.map((c) => c.id).sort()), '["et","wt"]');
    const w = load(path.join(root, file), renamed(), { ok: true, id: 's1', name: 'Sam', classId: 'wt' });
    assert.equal((await w.run({ action: 'login', name: 'Sam', pin: '1234', classId: 'wt' })).body.classId, 'wt');
  });
}

test('the passcode sign-in core does not look at the class name', async () => {
  const { studentAuth } = require('../backend/functions/student-auth-core.cjs');
  const parts = (p) => p.split('/').filter(Boolean);
  for (const nm of ['ET', 'B3 ET']) {
    const tree = { b3Games: { students: { moshe: { profile: { name: 'Moshe Levi', passcode: '1111', active: true } } }, workspaces: { 'b3-2026': { classes: { et: { name: nm, active: true, members: { moshe: { active: true } } } } } } } };
    const d = { tree, get: async (p) => parts(p).reduce((o, k) => o?.[k], tree) ?? null,
      update: async (u) => { for (const [p, v] of Object.entries(u)) { const k = parts(p), l = k.pop(); let o = tree; for (const x of k) o = o[x] ??= {}; if (v === null) delete o[l]; else o[l] = structuredClone(v); } },
      tx: async (p, f) => { const k = parts(p), l = k.pop(); let o = tree; for (const x of k) o = o[x] ??= {}; const v = f(structuredClone(o[l] ?? null)); if (v !== undefined) o[l] = v; } };
    assert.equal((await studentAuth(d, { action: 'login', name: 'moshe levi', pin: '1111' }, '1.2.3.4', 1000)).id, 'moshe');
  }
});

test('usage report groups B3 ET / B3 WT under grade 3', () => {
  const U = require('../school-usage-report/core.js');
  assert.equal(U.gradeOf({ name: 'B3 ET' }), 'Grade 3');
  assert.equal(U.gradeOf({ name: 'B3 WT' }), 'Grade 3');
});

test('Nigri sending is keyed by class id, never by the display name', () => {
  const sync = read('sync-to-nigri/index.html');
  assert.match(sync, /const sectionOf = id => \(id === "et" \|\| id === "wt"\) \? "B3 " \+ id\.toUpperCase\(\) : ""/);
  const byId = sync.indexOf('b3ClassId || "").toLowerCase() === short'), byName = sync.indexOf('dpNameKey(c.name) === dpNameKey(section)');
  assert.ok(byId > 0 && byName > byId, 'the id link is tried before the name');
  assert.match(read('record_pesukim/weekly-nigri-roster.js'), /et: 'B3 ET', wt: 'B3 WT'/);
});

test('no page forces the bare names ET / WT on screen any more', () => {
  const must = {
    'game-gate.js': [/"B3 ET"/, /"B3 WT"/],
    'index.html': [/classLabels=\{et:"B3 ET",wt:"B3 WT"\}/, /homeClassNames=\{et:"B3 ET",wt:"B3 WT"\}/, /<option value="et">B3 ET<\/option><option value="wt">B3 WT<\/option>/],
    'admin.html': [/\{id:"et",name:"B3 ET"\},\{id:"wt",name:"B3 WT"\}/],
    'record_pesukim/grading-queue.js': [/"B3 " \+ id\.toUpperCase\(\)/],
    'teacher-global-controls.js': [/'B3 '\+id\.toUpperCase\(\)/],
  };
  for (const [f, res] of Object.entries(must)) for (const re of res) assert.match(read(f), re, f + ' ' + re);
  const bad = [/btn\.textContent=id==="et"\?"ET"/, /classLabels=\{et:"ET"/, /homeClassNames=\{et:"ET"/, /\{id:"et",name:"ET"\}/, /\?id\.toUpperCase\(\):String/, /\? id\.toUpperCase\(\) : String/];
  for (const f of ['game-gate.js', 'index.html', 'admin.html', 'record_pesukim/grading-queue.js', 'teacher-global-controls.js']) for (const re of bad) assert.doesNotMatch(read(f), re, f + ' ' + re);
});

test('the classes page offers Rename for et / wt, but still not Turn off or Delete', () => {
  const line = read('owner-admin.html').split('\n').find((l) => l.includes('data-rrename='));
  assert.ok(line.indexOf('data-rrename') < line.indexOf('(legacy?'), 'Rename is outside the legacy check');
  assert.ok(line.indexOf('(legacy?') < line.indexOf('data-rtoggle') && line.indexOf('(legacy?') < line.indexOf('data-delete-class'));
});

test('rename script: only touches name, never an id, refuses a clash, is repeatable', () => {
  const R = require('../scripts/rename-et-wt-core.cjs'), base = 'b3Games/workspaces/b3-2026/classes';
  const p = R.plan({ et: { name: 'ET', members: { a: {} } }, wt: { name: 'WT' }, other: { name: 'B5 ET' } }, base);
  assert.deepEqual(p.updates, { [base + '/et/name']: 'B3 ET', [base + '/wt/name']: 'B3 WT' });
  assert.equal(p.errors.length, 0);
  assert.deepEqual(R.plan({ et: { name: 'B3 ET' }, wt: { name: 'B3 WT' } }, base).updates, {});
  const clash = R.plan({ et: { name: 'ET' }, wt: { name: 'WT' }, x: { name: 'b3  et' } }, base);
  assert.equal(clash.errors.length, 1);
  assert.deepEqual(Object.keys(clash.updates), [base + '/wt/name']);
  assert.equal(R.inSchoolHours(new Date('2026-12-07T15:00:00Z')), true);   // Monday 10:00 NY
  assert.equal(R.inSchoolHours(new Date('2026-12-06T19:45:00Z')), false);  // Sunday
  assert.equal(R.inSchoolHours(new Date('2026-12-07T22:00:00Z')), false);  // Monday 17:00 NY
});

test('Nigri class matching: grade "B3 ET" now fits the et class by name, "ET" never did (ids are untouched)', () => {
  const NM = require('../sync-to-nigri/nigri-name-match.js'), IDS = require('../sync-to-nigri/nigri-ids-core.js');
  const m = (name) => IDS.matchClass('B3 ET', [{ id: 'et', name }, { id: 'wt', name: name.replace('ET', 'WT') }]);
  assert.equal(m('B3 ET').id, 'et');
  assert.equal(IDS.matchClass('B3 WT', [{ id: 'et', name: 'B3 ET' }, { id: 'wt', name: 'B3 WT' }]).id, 'wt');
  assert.ok(NM && IDS);
});

test('the owner sign-in migration never puts a renamed et / wt class back to its old name', () => {
  const src = read('site-settings.js');
  assert.match(src, /if \(!existingClasses\[classId\] \|\| !existingClasses\[classId\]\.name\) updates\[WORKSPACE_ROOT_KEY \+ "\/classes\/" \+ classId \+ "\/name"\] = "B3 " \+ classId\.toUpperCase\(\)/);
  assert.doesNotMatch(src, /\/name"\] = classId\.toUpperCase\(\)/);
});
