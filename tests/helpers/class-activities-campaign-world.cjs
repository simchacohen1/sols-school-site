'use strict';
// The pretend school of the owner tests, plus all 23 B2-B6 sections (issue #1683). Fictional boys only. Unit and browser test.
const { world, teacher, boy, core } = require('./class-activities-owner-world.cjs');
const WS = 'b3Games/workspaces/b3-2026/', OWNER_UID = 'camp', me = teacher(OWNER_UID);
const NAMES = ['B2 ET · Afternoon', 'B2 ET · Morning', 'B2 WT · Afternoon', 'B2 WT · Morning', 'B3 ET', 'B3 ET · Afternoon', 'B3 WT', 'B3 WT · Afternoon', 'B4 ET 1 · Morning', 'B4 ET 1+2 · Afternoon', 'B4 ET 2 · Morning', 'B4 WT · Afternoon', 'B4 WT · Morning',
  'B5 ET · Afternoon', 'B5 ET · Morning', 'B5 WT · Afternoon', 'B5 WT · Morning', 'B6 ET 1 · Afternoon', 'B6 ET 1 · Morning', 'B6 ET 2 · Afternoon', 'B6 ET 2 · Morning', 'B6 WT · Afternoon', 'B6 WT · Morning'];
const SECTIONS = NAMES.map((name, i) => ({ id: 'sec' + String(i + 1).padStart(2, '0'), name }));
const FILE = '<!doctype html><html><body><h1>Kind acts</h1><script>/* sols-approval-submit */</script></body></html>';
// The same file with its own list of acts (issue #1683): the same act once a day, and the boys' two totals.
const ACTS = ['Helped a neighbor', 'Welcomed a guest', 'Delivered food'], ACTS_FILE = FILE.replace('<h1>', '<script type="application/json" id="mivtza-acts">' + JSON.stringify(ACTS) + '</script><h1>');
const hash = t => require('node:crypto').createHash('sha256').update(t, 'utf8').digest('hex');
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

// Each section has two boys of its own and its own rebbi; boy "both" is in sec01 and sec02.
async function school({ on = true, file = FILE } = {}) {
  const w = world('');
  for (const [i, s] of SECTIONS.entries()) {
    const members = { ['a' + i]: { active: true, name: 'Ari ' + i }, ['b' + i]: { active: true, name: 'Ben ' + i } };
    if (i < 2) members.both = { active: true, name: 'Both Classes' };
    await w.set(`${WS}classes/${s.id}`, { name: s.name, active: true, schoolId: 'main', members, ...(on ? { toolGrants: { 'class-activities': true } } : {}) });
    await w.set(`${WS}teachers/r${i}`, { active: true, classIds: { [s.id]: true } });
  }
  const ids = SECTIONS.map(s => s.id), grant = { uid: OWNER_UID, schoolId: 'main', classes: Object.fromEntries(ids.map(c => [c, true])), sha256: hash(file) };
  await w.set('teacherAddons/campaign', grant);
  const give = async (html = file, who = me) => (await w.run(who, { action: 'campaignCreate', name: 'Kind acts', html })).id;
  const send = (id, who, classId, entryId, text, date = day()) => w.run(boy(who, classId), { action: 'approvalSubmit', id, entry: { id: entryId, date, category: 'Helped', text } });
  const decide = (id, classId, studentId, entryId, decision, rebbi = 'r' + ids.indexOf(classId), rev = 1, note) => w.run(teacher(rebbi), { action: 'approvalDecide', id, classId, studentId, entryId, rev, decision, note });
  const report = (detail, who = me) => w.run(who, { action: 'campaignReport', ...(detail ? { detail } : {}) });
  // One class whose record cannot be read.
  const breakClass = classId => { const real = w.store.get; w.store.get = p => p.includes(`classActivityApprovals/b3-2026/${classId}/`) ? Promise.reject(new Error('down')) : real(p); return () => { w.store.get = real; }; };
  return { w, ids, me, grant, give, send, decide, report, breakClass };
}
module.exports = { school, SECTIONS, FILE, ACTS, ACTS_FILE, WS, OWNER_UID, me, teacher, boy, core };
