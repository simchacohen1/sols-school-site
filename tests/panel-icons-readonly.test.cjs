'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const policy = require('../arcade-open-policy.js');
const status = require('../boys-panel-status.js');

test('the seven remaining tools have real icons (WebP, small) and every list that draws icons knows them', () => {
  const ids = ['chayus-meter', 'davening', 'homework', 'chavrusa', 'word-bank', 'work-timer', 'class-activities'];
  for (const id of ids) {
    const f = path.join(__dirname, '..', 'assets/item-icons', id + '.webp');
    assert.ok(fs.existsSync(f), id);
    assert.ok(fs.statSync(f).size < 20000, id + ' is small');
    for (const file of ['multiplayer/center.js', 'games-tools-settings.js', 'boys-panel-view.js']) assert.ok(read(file).includes(id), id + ' in ' + file);
  }
});

test('Class Activities is a plain Student tool, never in Learning Games', () => {
  const item = policy.ITEMS.find(i => i.id === 'class-activities');
  assert.ok(item.group === 'tool' && !item.category);
  assert.ok(!policy.idsInGroup('learning', {}, {}).includes('class-activities'));
  const sections = status.describe(policy, {}, Date.now());
  assert.equal(sections.find(i => i.id === 'class-activities').section, 'tool');
  assert.equal(sections.find(i => i.id === 'chazara').section, 'tool');
  assert.equal(sections.find(i => i.id === 'shorashim').section, 'learning');
  assert.equal(sections.find(i => i.id === 'tag').section, 'recess');
  assert.equal(status.describe(policy, { groups: { tag: 'learning' } }, Date.now()).find(i => i.id === 'tag').section, 'learning', 'the school\'s category is honoured');
});

test('View as teacher shows the real-looking panel, read-only', () => {
  const v = read('boys-panel-view.js'), g = read('teacher-global-controls.js');
  for (const t of ['Student tools', 'Learning Games', 'Recess Games', 'Read-only preview', 'sw.disabled = true', 'aria-disabled', '#16a34a', '#8b95a5', 'assets/item-icons/', 'classLockBar']) assert.ok(v.includes(t), t);
  assert.doesNotMatch(v, /\.(set|update|remove)\(|addEventListener\('click'/, 'the preview writes nothing and has no click handlers');
  assert.match(g, /B3BoysPanelView\.render\(view, boysItems/);
  assert.match(g, /\['B3BoysPanelView','boys-panel-view\.js'\]/);
  assert.doesNotMatch(g.slice(g.indexOf('function renderPreviewBoys'), g.indexOf('function openPreviewBoys')), /createElement\('ul'\)|el\('ul'\)/, 'no plain text list any more');
});
