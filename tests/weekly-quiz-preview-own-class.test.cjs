// Regression: the Weekly Quiz "Student version" preview must use the teacher's own class
// (the ?class= / the class the quiz was given to) and list the teacher's other classes,
// never a hard-coded B3 ET / B3 WT (bug reported Mon Dec 7 by a B5 teacher).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const html = fs.readFileSync('weekly-quiz/index.html', 'utf8');
const cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i > 0 && j > i, a); return html.slice(i, j); };
const helpers = cut('// ---- Teacher preview', 'async function restoreLogin');

function harness(launches = {}, names = {}) {
  const barEl = { innerHTML: '', classList: { remove() {} } };
  const db = { ref: p => ({ once: async () => {
    const m = p.match(/^(.*)\/launches\/([^/]+)\/classId$/);
    if (m) { const v = (launches[m[1]] || {})[m[2]]; return { exists: () => v !== undefined, val: () => v }; }
    const n = p.match(/classes\/([^/]+)\/name$/); const v = n && names[n[1]];
    return { exists: () => !!v, val: () => v };
  } }) };
  const ctx = { db, URLSearchParams, location: { search: '?class=b5x&launch=zz' }, teacherPreview: true,
    CLASS_ROSTERS: { et: { label: 'B3 ET' }, wt: { label: 'B3 WT' } },
    document: { getElementById: () => barEl }, esc: s => String(s), myClassId: '', QROOT: 'b3Quiz' };
  vm.createContext(ctx);
  vm.runInContext(helpers + '\nfunction classLabel(id){return (CLASS_ROSTERS[id]||{}).label||id||"";}\n' +
    'function renderPreviewBar(){const bar=document.getElementById("previewBar");const link=c=>{const p=new URLSearchParams(location.search);p.set("class",c);p.delete("launch");return "?"+p.toString();};' +
    'bar.innerHTML=classLabel(myClassId)+previewClassIds.filter(c=>c!==myClassId).map(c=>"<a href=\\""+link(c)+"\\">Preview "+classLabel(c)+"</a>").join("");}', ctx);
  return { ctx, barEl };
}

test('a B5 teacher gets only their own classes, not ET/WT', () => {
  const { ctx } = harness();
  assert.deepEqual([...ctx.teacherPreviewClassIds({ role: 'teacher', classIds: ['b5_et_morning', 'b5_wt'] })], ['b5_et_morning', 'b5_wt']);
  assert.deepEqual([...ctx.teacherPreviewClassIds({ role: 'teacher', classIds: ['*', 'b5_wt'] })], ['b5_wt']);
  assert.deepEqual([...ctx.teacherPreviewClassIds({ role: 'admin', classIds: ['*', 'b4x'] })], ['et', 'wt', 'b4x']);
});

test('a non-B3 class reads from its own quiz space, B3 stays on b3Quiz', () => {
  const { ctx } = harness();
  ctx.setPreviewClass('b5_et_morning');
  assert.equal(ctx.QROOT, 'b3Quiz/classes/b5_et_morning'); assert.equal(ctx.myClassId, 'b5_et_morning');
  ctx.setPreviewClass('et'); assert.equal(ctx.QROOT, 'b3Quiz');
});

test('the class the quiz was given to is found from the ?launch= link', async () => {
  const { ctx } = harness({ 'b3Quiz/classes/b5_wt': { L1: 'b5_wt' } });
  assert.equal(await ctx.classOfForcedLaunch('L1', ['b5_et_morning', 'b5_wt']), 'b5_wt');
  assert.equal(await ctx.classOfForcedLaunch('nope', ['b5_et_morning', 'b5_wt']), '');
});

test('preview bar offers the teacher\'s other classes by name and never B3 ET/WT', async () => {
  const { ctx, barEl } = harness({}, { b5_et_morning: 'B5 ET Morning', b5_wt: 'B5 WT' });
  vm.runInContext("previewClassIds=['b5_et_morning','b5_wt'];setPreviewClass('b5_et_morning')", ctx);
  await ctx.loadPreviewClassNames(['b5_et_morning', 'b5_wt']);
  assert.match(barEl.innerHTML, /B5 ET Morning/); assert.match(barEl.innerHTML, /Preview B5 WT/);
  assert.match(barEl.innerHTML, /class=b5_wt/);
  assert.doesNotMatch(barEl.innerHTML, /B3 ET|B3 WT/);
});

test('restoreLogin has no hard-coded ET fallback for a teacher with classes', () => {
  const r = cut('async function restoreLogin', 'const id=sessionStorage.getItem');
  assert.doesNotMatch(r, /CLASS_ROSTERS\[wanted\]\?wanted:'et'/);
  assert.match(r, /teacherPreviewClassIds\(account\.access\)/);
});
