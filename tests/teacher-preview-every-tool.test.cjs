// Regression: "Invalid teacher preview link." appeared for Multiplayer Center (and Class Activities, Mishnayos Practice)
// because the owner's view-as page did not know those tool ids. Every link Teacher Home can build must be known there.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
global.window = {};
require('../shared/home-tool-registry.js');
const R = global.window.B3HomeToolRegistry;
const html = fs.readFileSync('teacher-preview-tool.html', 'utf8');
const known = new Set([...html.matchAll(/"([a-z0-9-]+)":\["/g)].map(m => m[1]));

test('every tool tile and preview-able Teacher Tools card opens in teacher preview', () => {
  const ids = [];
  R.groups.forEach(g => g.tiles.forEach(t => ids.push(t.id)));
  R.teacherTools.forEach(t => { if (t.previewTool && !t.noPreview) ids.push(t.previewTool); });
  const missing = ids.filter(id => !known.has(id));
  assert.deepEqual(missing, [], 'tools Teacher Home links to but the preview rejects as "Invalid teacher preview link"');
});

test('Multiplayer Center preview follows the arcade rule and is read-only', () => {
  assert.match(html, /"multiplayer-center":\["Multiplayer Center",null\]/);
  assert.match(html, /\["et", "wt"\]\.includes\(classId\)/, 'ET/WT default on unless site settings turn it off');
  assert.match(html, /cls\.toolGrants\?\.\["multiplayer-center"\] === true/, 'other classes need the Class Access grant');
  assert.match(html, /showArcadeSummary\(teacher, cls\)/);
  const fn = html.slice(html.indexOf('function showArcadeSummary'), html.indexOf('async function openToolPage'));
  assert.doesNotMatch(fn, /\.(set|update|remove|push|transaction)\(/, 'the summary never writes');
});
