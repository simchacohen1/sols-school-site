const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../shared/teacher-home-layout.js');
const ALL = L.TILES.map(t => t.id);
const ids = r => r.sections.map(s => s.id + ':' + s.tools.join(','));

test('default layout has Teach Live, Learning, Class, Reports and the four pinned sidebar items', () => {
  const d = L.defaultLayout();
  assert.deepEqual(d.sections.map(s => s.title), ['Teach Live', 'Learning', 'Class', 'Reports']);
  assert.deepEqual(d.pinned, ['manage-class', 'homework', 'approvals', 'follow-teacher', 'class-times']);
  assert.deepEqual(d.sections[0].tools, ['class-pointer', 'game-show', 'name-picker', 'chavrusa']);
});
test('every tool appears once on the whole page', () => {
  const r = L.resolve(null, ALL), seen = r.sections.flatMap(s => s.tools);
  assert.equal(new Set(seen).size, seen.length);
  for (const h of r.drawer) assert.ok(!seen.includes(h));
  assert.equal(r.sections.filter(s => s.tools.includes('activity-history')).length, 1);
});
test('only tools the class has are shown', () => {
  const r = L.resolve(null, ['class-pointer', 'chazara']);
  assert.deepEqual(r.sections.find(s => s.id === 'live').tools, ['class-pointer']);
  assert.deepEqual(r.sections.find(s => s.id === 'learning').tools, ['chazara']);
  assert.deepEqual(r.sections.find(s => s.id === 'class').tools, []);
});
test('a duplicate tool in a saved layout is shown once', () => {
  const n = L.normalize({ sections: [{ id: 'a', title: 'A', tools: ['x', 'y'] }, { id: 'b', title: 'B', tools: ['y', 'z', 'x'] }], hidden: ['z', 'q'] });
  assert.deepEqual(n.sections.map(s => s.tools), [['x', 'y'], ['z']]);
  assert.deepEqual(n.hidden, ['q']);
});
test('firebase object-style arrays are read', () => {
  const n = L.normalize({ sections: { 0: { id: 'a', title: 'A', tools: { 0: 'x', 2: 'y' } } }, pinned: { 0: 'homework' } });
  assert.deepEqual(n.sections[0].tools, ['x', 'y']); assert.deepEqual(n.pinned, ['homework']);
});
test('rename, add, delete and reorder sections', () => {
  let l = L.resolve(null, ALL).layout;
  l = L.renameSection(l, 'live', 'Lesson time'); assert.equal(l.sections[0].title, 'Lesson time');
  l = L.addSection(l, 'Chumash'); assert.equal(l.sections[l.sections.length - 1].title, 'Chumash');
  for (let i = 0; i < 9; i++) l = L.addSection(l, 'More ' + i);
  assert.equal(l.sections.length, 14, 'as many sections as he wants');
  assert.equal(new Set(l.sections.map(s => s.id)).size, 14, 'section ids stay unique');
  l = L.moveSection(l, 'reports', -1); assert.deepEqual(l.sections.slice(0, 4).map(s => s.id), ['live', 'learning', 'reports', 'class']);
  l = L.moveSection(l, 'live', -1); assert.equal(l.sections[0].id, 'live', 'cannot move past the start');
  const before = l.sections.find(s => s.id === 'class').tools.slice();
  l = L.deleteSection(l, 'class');
  assert.ok(!l.sections.some(s => s.id === 'class'));
  for (const t of before) assert.ok(l.hidden.includes(t), 'deleting a section keeps its tools in the All tools drawer: ' + t);
  const r = L.resolve(l, ALL); for (const t of before) assert.ok(r.drawer.includes(t));
});
test('move a tile between sections, before another tile, and nudge it', () => {
  let l = L.resolve(null, ALL).layout;
  l = L.placeTool(l, 'halacha', 'live', 'game-show');
  assert.deepEqual(l.sections[0].tools.slice(0, 3), ['class-pointer', 'halacha', 'game-show']);
  assert.ok(!l.sections[1].tools.includes('halacha'));
  l = L.nudgeTool(l, 'halacha', 1); assert.deepEqual(l.sections[0].tools.slice(0, 3), ['class-pointer', 'game-show', 'halacha']);
  l = L.placeTool(l, 'halacha', 'live', null); assert.equal(l.sections[0].tools.at(-1), 'halacha');
});
test('hide a tile, then add it back from the All tools drawer', () => {
  let l = L.resolve(null, ALL).layout;
  l = L.hideTool(l, 'gematria');
  let r = L.resolve(l, ALL);
  assert.ok(!r.sections.some(s => s.tools.includes('gematria'))); assert.ok(r.drawer.includes('gematria'));
  l = L.showTool(l, 'gematria'); r = L.resolve(l, ALL);
  assert.ok(r.sections.find(s => s.id === 'learning').tools.includes('gematria')); assert.ok(!r.drawer.includes('gematria'));
  l = L.hideTool(L.deleteSection(l, 'learning'), 'gematria'); l = L.showTool(l, 'gematria');
  assert.ok(L.resolve(l, ALL).sections[0].tools.includes('gematria'), 'section gone: goes to the first section');
});
test('hiding a tile never touches the class: the layout holds only ids, never grants', () => {
  const l = L.hideTool(L.defaultLayout(), 'chazara');
  assert.deepEqual(Object.keys(l).sort(), ['hidden', 'pinned', 'sections', 'v']);
});
test('a new tool the layout has never seen goes to its default section; unknown tools wait in the drawer', () => {
  const saved = { sections: [{ id: 'live', title: 'Teach Live', tools: ['class-pointer'] }, { id: 'learning', title: 'Learning', tools: [] }], hidden: [], pinned: ['homework'] };
  const r = L.resolve(saved, ['class-pointer', 'chazara', 'daily-checklist', 'brand-new-tool']);
  assert.deepEqual(r.sections[1].tools, ['chazara']);
  assert.ok(r.drawer.includes('daily-checklist'), 'no Class section any more: waits in the drawer');
  assert.ok(r.drawer.includes('brand-new-tool'));
});
test('student-mode and duplicate tiles start hidden but stay reachable', () => {
  const r = L.resolve(null, ['chumash-quiz', 'posuk-practice-scroll', 'mishnayos-practice']);
  assert.ok(r.drawer.includes('chumash-quiz') && r.drawer.includes('mishnayos-practice'));
  assert.ok(r.sections[1].tools.includes('posuk-practice-scroll'));
});
test('sidebar: five pinned items on top, the rest under More, pin and unpin', () => {
  const avail = L.SIDE.filter(x => x !== 'nigri-sync');
  let s = L.sidebarSplit(null, avail);
  assert.deepEqual(s.top, ['manage-class', 'homework', 'approvals', 'follow-teacher', 'class-times']);
  assert.ok(s.more.includes('act-as-student') && s.more.includes('bug-reports'));
  let l = L.setPinned(L.defaultLayout(), 'bug-reports', true); l = L.setPinned(l, 'homework', false);
  s = L.sidebarSplit(l, avail);
  assert.deepEqual(s.top, ['manage-class', 'approvals', 'follow-teacher', 'class-times', 'bug-reports']); assert.ok(s.more.includes('homework'));
  assert.deepEqual(L.sidebarSplit(null, ['manage-class', 'bug-reports']).top, ['manage-class']);
});
test('rows fill the width like the mockup: 4 tiles, 7 tiles, then 4 + 2', () => {
  const rows = L.packRows([{ id: 'live', count: 4 }, { id: 'learning', count: 7 }, { id: 'class', count: 4 }, { id: 'reports', count: 2 }]);
  assert.deepEqual(rows.map(r => r.map(c => c.span)), [[12], [12], [8, 4]]);
  for (const r of L.packRows([{ id: 'a', count: 1 }, { id: 'b', count: 20 }, { id: 'c', count: 3 }, { id: 'd', count: 0 }])) assert.equal(r.reduce((a, c) => a + c.span, 0), 12);
  assert.ok(L.packRows([{ id: 'x', count: 7 }])[0][0].perRow >= 7);
  const mixed = L.packRows([{ id: 'live', count: 4 }, { id: 'learning', count: 11 }, { id: 'class', count: 6 }, { id: 'reports', count: 1 }]);
  assert.deepEqual(mixed.map(r => r.map(c => c.id)), [['live'], ['learning'], ['class', 'reports']], 'a one-tile section shares a row instead of stretching across the whole width');
});
test('titles are trimmed and limited; reset is just the default layout', () => {
  const l = L.renameSection(L.defaultLayout(), 'live', '  ' + 'x'.repeat(80)); assert.equal(l.sections[0].title.length, 40);
  assert.equal(L.renameSection(L.defaultLayout(), 'live', '   ').sections[0].title, 'Teach Live');
  assert.deepEqual(ids(L.resolve(null, ALL)), ids(L.resolve(L.defaultLayout(), ALL)));
});

// Owner, 20 Dec 2026: "What's open, when" is at the top of the sidebar for every teacher, also in an old saved layout and in
// "view as teacher" (it was left out there, so the owner viewing Rabbi Kosofsky's home did not see it).
test('"What\'s open, when" is always first in the sidebar, whatever the saved layout, and also in view-as', () => {
  const side = ['manage-class', 'approvals', 'student-report', 'whats-open'];
  assert.equal(L.sidebarSplit(null, side).top[0], 'whats-open');
  const old = { sections: [], hidden: [], pinned: ['manage-class', 'approvals'] };
  assert.equal(L.sidebarSplit(old, side).top[0], 'whats-open', 'a layout saved before the link existed');
  const unpinned = L.setPinned(L.defaultLayout(), 'whats-open', false);
  assert.equal(L.sidebarSplit(unpinned, side).top[0], 'whats-open');
  const home = require('fs').readFileSync(require('path').join(__dirname, '..', 'teacher-home.html'), 'utf8');
  assert.match(home, /\n side\['whats-open'\]=\{title:"What's open, when"/, 'no "if(!previewActive)" in front of it');
});
