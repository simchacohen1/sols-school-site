'use strict';
// Tool access (owner only): two tabs, a switch per tool, Undo, confirm for "Give to all" / "Remove from all", CSV kept.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'owner-admin.html'), 'utf8');
const block = html.slice(html.indexOf('// ---- Editing (owner only) ----'), html.indexOf('for(const id of ["toolAccessSearch"'));

test('the page has the two tabs, a search box on each, a school filter and Download CSV; the old table is gone', () => {
  for (const id of ['taTabTeacher', 'taTabTool', 'toolAccessSearch', 'toolAccessSchool', 'taToolSearch', 'taToolTeacherSearch', 'toolAccessUndoBar', 'toolAccessUndo', 'toolAccessDownload'])
    assert.ok(html.includes('id="' + id + '"'), id);
  assert.match(html, />By teacher</);
  assert.match(html, />By tool</);
  assert.doesNotMatch(html, /Tool access overview<\/h2>|access-overview-table|toolAccessBulk|Give to selected/);
});

test('the lists are sorted alphabetically and the switches are grouped Learning tools / Games / Class tools', () => {
  assert.match(html, /\}\)\.sort\(\(a,b\)=>byName\(a\.name,b\.name\)\|\|byName\(a\.school,b\.school\)\)/, 'teachers by name');
  assert.match(html, /const toolAccessToolsSorted=\(\)=>.*\.sort\(\(a,b\)=>byName\(a\[1\],b\[1\]\)\)/, 'tools by name');
  assert.match(html, /\["Learning tools",\[/);
  assert.match(html, /\["Games",\[/);
  assert.match(html, /\["Class tools",\[\]\]/);
  assert.match(html, /\|\|TOOL_ACCESS_GROUPS\[2\]\)\[0\]/, 'an unlisted tool falls into Class tools');
});

test('every tool in PLATFORM_TOOLS gets a switch (grouped tools exist in the list)', () => {
  const tools = [...html.slice(html.indexOf('const PLATFORM_TOOLS=['), html.indexOf('const TOOL_GROUPS')).matchAll(/\["([a-z-]+)","/g)].map(m => m[1]);
  const groups = html.slice(html.indexOf('const TOOL_ACCESS_GROUPS='), html.indexOf('const toolAccessGroupOf'));
  for (const id of [...groups.matchAll(/"([a-z-]+)"(?=[,\]])/g)].map(m => m[1]).filter(x => !/tools|games/.test(x)))
    if (!/^[A-Z]/.test(id)) assert.ok(tools.includes(id), 'unknown tool in a group: ' + id);
});

test('a switch applies to ALL of the teacher\'s active classes and warns about classes shared with other teachers', () => {
  assert.match(block, /const activeClassIds=id=>\{const t=teacherData\[id\];if\(!t\|\|t\.active===false\)return \[\];/);
  assert.match(block, /classData\[c\]\.active!==false/);
  assert.match(block, /Those classes are also used by /);
  assert.match(block, /if\(now===give\)continue;/, 'classes that already have the wanted value are not touched');
});

test('one switch saves at once; only Give to all / Remove from all ask first', () => {
  assert.match(block, /if\(opts\.confirm&&!confirm\(message\)\)return;/);
  assert.match(block, /apply\(\[sw\.dataset\.teacher\],\[sw\.dataset\.tool\],sw\.getAttribute\("aria-checked"\)!=="true"\)/, 'a switch does not pass confirm');
  assert.match(block, /apply\(ids,\[toolAccess\.tool\],all\.id==="taGiveAll",\{confirm:true\}\)/);
  assert.match(block, /say\("Saved ✓ "/);
  assert.match(block, /await db\.ref\(\)\.update\(updates\)/);
  assert.match(block, /updates\["b3Games\/workspaces\/"\+WS\+"\/classes\/"\+i\.classId\+"\/toolGrants\/"\+i\.tool\]=i\.next/);
});

test('Give to all / Remove from all use the teachers listed with the current filters', () => {
  assert.match(block, /toolAccessTeachers\(q\("taToolSchool"\)\.value,q\("taToolTeacherSearch"\)\.value\.trim\(\)\.toLowerCase\(\)\)\.map\(t=>t\.id\)/);
  assert.match(block, /"all "\+teacherIds\.length\+" teachers listed"/);
});

test('Undo puts back exactly what was there (removing a value that did not exist before)', () => {
  assert.match(block, /prev:classData\[c\]\.toolGrants&&Object\.hasOwn\(classData\[c\]\.toolGrants,tool\)\?classData\[c\]\.toolGrants\[tool\]:null/);
  assert.match(block, /\]=i\.prev;\s*\/\/ null removes a value that did not exist before/);
  assert.match(block, /toolAccessLastChange=null;say\("Undone ✓"\)/);
});

test('only the verified owner can change anything, and a failed save changes nothing on screen', () => {
  assert.match(block, /if\(!isOwner\(auth\.currentUser\)\)\{say\("Only the owner can change tool access\.",\{error:true\}\);return\}/);
  assert.match(block, /catch\(error\)\{console\.error\(error\);say\("Could not save\. Nothing was changed\.",\{error:true\}\);return\}/);
  assert.ok(block.indexOf('await db.ref().update(updates)') < block.indexOf('classData[i.classId].toolGrants=Object.assign'), 'the screen changes only after the save worked');
});

test('the page says in one short line that tools are granted per class', () => {
  assert.match(html, /Tools are granted per class, so a switch applies to all of that teacher’s active classes\./);
});

test('the CSV export is kept (same headers and file name)', () => {
  assert.match(html, /const toolAccessHeaders=\["Name","School","Classes",\.\.\.PLATFORM_TOOLS\.map\(\(\[,name\]\)=>name\)\];/);
  assert.match(html, /downloadFile\("tool-access-overview\.csv",FTTOwnerExport\.toCsv\(\[toolAccessHeaders,\.\.\.rows\]\)\)/);
});

test('one screen at 1366x768: the card is as tall as the window and only the lists scroll', () => {
  assert.match(html, /#toolAccessCard\{display:flex;flex-direction:column;height:calc\(100vh - 66px\);[^}]*overflow:hidden/);
  assert.match(html, /\.ta-scroll\{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;/);
  assert.match(html, /\.ta-msg\{[^}]*min-height:38px/, 'the Saved / Undo message has reserved space, nothing floats over the work area');
});

test('signing out clears the new lists and never touches an element that no longer exists', () => {
  const ids = [...html.matchAll(/\bq\("([A-Za-z]+)"\)/g)].map(m => m[1]);
  for (const id of new Set(ids).values()) if (/^(toolAccess|ta[A-Z])/.test(id)) assert.ok(html.includes('id="' + id + '"'), 'q("' + id + '") has no element');
});

test('By teacher shows his classes, a main switch for all of them and a small switch per class, and says when classes differ', () => {
  assert.match(html, /class="ta-cls" role="switch"/);
  assert.match(html, /His classes differ in /);
  assert.match(html, /All his classes have the same tools\./);
  assert.match(html, /aria-checked="mixed"|aria-checked","mixed"|\?"mixed":"false"/);
  assert.match(block, /\{classIds:\[cls\.dataset\.class\]\}/, 'a class switch writes that class only');
  assert.match(block, /\.filter\(x=>!onlyClasses\|\|onlyClasses\.includes\(x\)\)/);
  assert.match(html, /sw\.getAttribute\("aria-checked"\)!=="true"/, 'a mixed switch gives the tool to all classes');
});

test('"Student tool access" is now "Students & passcodes" in the sidebar, the page and the home registry', () => {
  const root = path.join(__dirname, '..');
  const read = f => fs.readFileSync(path.join(root, f), 'utf8');
  assert.match(read('owner-sidebar.js'), /title: 'Students & passcodes', href: 'admin\.html\?tab=students&panel=1'/);
  assert.match(read('shared/home-tool-registry.js'), /title:"Students & passcodes",teacherTitle:"Manage Class"/);
  const admin = read('admin.html');
  assert.match(admin, /students:\["Students & passcodes",/);
  assert.match(admin, /data-tab="students">👥 Students &amp; passcodes</);
  for (const f of ['owner-sidebar.js', 'shared/home-tool-registry.js', 'admin.html']) assert.doesNotMatch(read(f), /Student tool access/, f);
});

// Regression: Rabbi Prus showed every tool ticked, yet Teacher Home (which reads each class's own toolGrants) showed different tiles per class.
test('a main switch is ON only when EVERY active class has the tool; some classes is "mixed" and a click gives the tool to all', () => {
  assert.doesNotMatch(html, /activeClasses\.some\(cls=>cls\.toolGrants/, 'a single class must not turn on the whole teacher');
  assert.match(html, /all:n>0&&n===teacher\.active\.length,mixed:n>0&&n<teacher\.active\.length/);
  assert.match(html, /st\.all\?"✓":"Partial \("\+st\.n\+" of "\+st\.of\+"\)"/, 'CSV: tick only for every class');
  assert.match(html, /const state=st\.all\?"true":st\.mixed\?"mixed":"false"/);
  assert.match(block, /sw\.getAttribute\("aria-checked"\)!=="true"/, 'mixed counts as not on, so a click gives');
  assert.match(block, /if\(now===give\)continue;/);
});

test('the overview logic gives the same answer Teacher Home would per class (simulated)', () => {
  const state = (classes, tool) => { const n = classes.filter(c => c.toolGrants?.[tool] === true).length; return !n ? '' : n === classes.length ? '✓' : 'Partial (' + n + ' of ' + classes.length + ')'; };
  const all = { toolGrants: { 'class-pointer': true } };
  const none = { toolGrants: {} };
  assert.equal(state([all, all, all], 'class-pointer'), '✓');
  assert.equal(state([all, none, none], 'class-pointer'), 'Partial (1 of 3)');
  assert.equal(state([none, none], 'class-pointer'), '');
});

test('Bulk tab: tick teachers and tools (search, school filter, Select all), Turn on / Turn off, always confirmed first', () => {
  for (const id of ['taTabBulk', 'taPaneBulk', 'taBulkSearch', 'taBulkSchool', 'taBulkTeachersAll', 'taBulkTeachersNone', 'taBulkToolSearch', 'taBulkToolsAll', 'taBulkToolsNone', 'taBulkOn', 'taBulkOff', 'taBulkTeachers', 'taBulkTools'])
    assert.ok(html.includes('id="' + id + '"'), id);
  assert.match(html, />Bulk<\/button>/);
  assert.match(html, />Turn on<\/button>/);
  assert.match(html, />Turn off<\/button>/);
  assert.match(block, /apply\(\[\.\.\.toolAccess\.bulkTeachers\],\[\.\.\.toolAccess\.bulkTools\],give,\{confirm:true,bulk:true\}\)/, 'bulk always confirms');
  // "Give 3 tools to 5 teachers?"
  assert.match(block, /teacherIds\.length\+\(teacherIds\.length===1\?" teacher":" teachers"\)/);
  assert.match(block, /tools\.length\+" tools"/);
  assert.match(block, /Saved ✓ /);
});

test('Bulk: Turn on / Turn off stay disabled until at least one teacher and one tool are ticked; Select all takes what is listed', () => {
  assert.match(html, /q\("taBulkOn"\)\.disabled=q\("taBulkOff"\)\.disabled=!\(nt&&nl\)/);
  assert.match(block, /bulkVisibleTeachers\(\)\.forEach\(id=>toolAccess\.bulkTeachers\.add\(id\)\)/);
  assert.match(block, /bulkVisibleTools\(\)\.forEach\(id=>toolAccess\.bulkTools\.add\(id\)\)/);
});

test('Bulk applies to all of each teacher\'s active classes through the same plan as the other tabs (Undo included)', () => {
  assert.match(block, /async function apply\(teacherIds,tool,give,opts\)/);
  assert.match(block, /activeClassIds\(id\)\.filter\(x=>!onlyClasses\|\|onlyClasses\.includes\(x\)\)/);
  assert.match(html, /\.ta-bulkpane\{grid-template-rows:minmax\(0,1fr\) auto\}/, 'the lists fill the screen, the action bar has its own row');
  assert.match(html, /\.ta-bulkbar\{grid-column:1\/-1;/);
});

test('the card leaves room at the bottom for the floating "Report a bug" pill', () => {
  assert.match(html, /-\(c\.getBoundingClientRect\(\)\.top\+window\.scrollY\)-56\)/);
});

test('the Students tab keeps the word "Roster" in its sub-label (e2e/teacher-center-layout.spec.ts finds the button by /Students.*Roster/)', () => {
  const admin = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
  assert.match(admin, /data-tab="students">👥 Students &amp; passcodes<small>Roster · passcodes/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'e2e', 'teacher-center-layout.spec.ts'), 'utf8'), /Students\.\*Roster/);
});
