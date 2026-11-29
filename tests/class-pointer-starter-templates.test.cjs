'use strict';
// Starter whiteboard templates every teacher gets (class-pointer-prototype/starter-templates.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '..', 'class-pointer-prototype');
const Starter = require(path.join(dir, 'starter-templates.js'));
const Clip = require(path.join(dir, 'board-clipboard.js'));
const Core = require(path.join(dir, 'classroom-core.js'));

test('two starter templates: Chumash word boxes and Amdat', () => {
  const ids = Starter.list().map(t => t.id);
  assert.deepEqual(ids, ['chumash-word-boxes', 'amdat']);
  assert.equal(Starter.build('nope'), null);
});

test('every starter template opens through the same checks as a saved whiteboard, and no mark is dropped', () => {
  for (const { id } of Starter.list()) {
    const raw = Starter.build(id);
    const clean = Clip.cleanLessonBoard(raw, Core.cleanStroke);
    assert.ok(clean, id + ' is a valid whiteboard');
    assert.equal(clean.pages.length, 1);
    assert.equal(clean.strokes.length, raw.strokes.length, id + ': the checks keep every rectangle and word');
  }
});

test('a fresh copy each time: building never shares marks between copies', () => {
  const a = Starter.build('amdat'), b = Starter.build('amdat');
  a.strokes[0].text = 'changed';
  assert.notEqual(b.strokes[0].text, 'changed');
});

test('Amdat: five labeled boxes right to left in the order כותרת אומר מקרה דין טעם, optional ones lighter, room on top for the Mishnah', () => {
  const raw = Starter.build('amdat');
  const boxes = raw.strokes.filter(s => s.tool === 'rectangle' && s.points[0].y >= .3);
  assert.equal(boxes.length, 5);
  // Right to left: each next box is further left.
  const lefts = boxes.map(b => Math.min(b.points[0].x, b.points[1].x));
  assert.deepEqual([...lefts].sort((x, y) => y - x), lefts);
  const labels = raw.strokes.filter(s => s.tool === 'text' && ['כותרת', 'אומר', 'מקרה', 'דין', 'טעם'].includes(s.text));
  assert.deepEqual(labels.map(s => s.text), ['כותרת', 'אומר', 'מקרה', 'דין', 'טעם']);
  // Each Hebrew label starts at its right edge (right-to-left words), inside its own box.
  labels.forEach((label, i) => {
    assert.ok(label.points[0].x > label.points[1].x, 'right edge first');
    const l = Math.min(boxes[i].points[0].x, boxes[i].points[1].x), r = Math.max(boxes[i].points[0].x, boxes[i].points[1].x);
    assert.ok(label.points[1].x >= l && label.points[0].x <= r, label.text + ' sits inside its box');
  });
  // Koseres (1st) and Taam (5th) are optional: thinner, lighter outline than the required boxes.
  assert.ok(boxes[0].size < boxes[1].size && boxes[4].size < boxes[3].size);
  assert.notEqual(boxes[0].color, boxes[1].color);
  assert.equal(boxes[0].color, boxes[4].color);
  assert.equal(boxes[1].color, boxes[2].color);
  assert.ok(raw.strokes.filter(s => s.text === '(אופציונלי)').length === 2, 'both optional boxes say so');
  // Room at the top for the Mishnah: nothing but its frame and caption above the boxes.
  const aboveBoxes = raw.strokes.filter(s => s.points.every(p => p.y <= .3));
  assert.ok(aboveBoxes.length >= 2);
  assert.ok(raw.strokes.every(s => s.points.every(p => p.y >= 0 && p.y <= 1 && p.x >= 0 && p.x <= 1)));
});

test('Chumash word boxes: twelve numbered boxes right to left in two rows, with pasuk and translation areas', () => {
  const raw = Starter.build('chumash-word-boxes');
  const boxes = raw.strokes.filter(s => s.tool === 'rectangle' && s.color === Starter.COLOR.box);
  assert.equal(boxes.length, 12);
  const numbers = raw.strokes.filter(s => s.tool === 'text' && /^\d+$/.test(s.text)).map(s => s.text);
  assert.deepEqual(numbers, Array.from({ length: 12 }, (_, i) => String(i + 1)));
  const row1 = boxes.slice(0, 6), lefts = row1.map(b => Math.min(b.points[0].x, b.points[1].x));
  assert.deepEqual([...lefts].sort((x, y) => y - x), lefts, 'box 1 is on the right');
  assert.ok(raw.strokes.some(s => s.text === 'פסוק') && raw.strokes.some(s => s.text === 'תרגום'));
});

test('the classroom page loads the starter templates before the saved-work code, which lists them first', () => {
  const html = fs.readFileSync(path.join(dir, 'classroom.html'), 'utf8');
  assert.ok(html.indexOf('starter-templates.js') > 0 && html.indexOf('starter-templates.js') < html.indexOf('saved-work.js'));
  const code = fs.readFileSync(path.join(dir, 'saved-work.js'), 'utf8');
  assert.match(code, /ClassPointerStarterTemplates/);
  assert.ok(code.includes("...(file.starter?[]:[button('📤 Send to students'"), 'starter rows only get Use template');
});

test('thin outlines: the whiteboard keeps the hairline size 0.004, and the template boxes use thin lines', () => {
  const kept = Core.cleanStroke({ tool: 'rectangle', color: '#9db4d6', size: 0.004, points: [{ x: .1, y: .1 }, { x: .5, y: .5 }] });
  assert.equal(kept.size, 0.004);
  assert.equal(Core.cleanStroke({ tool: 'rectangle', color: '#9db4d6', size: 0.5, points: [{ x: .1, y: .1 }, { x: .5, y: .5 }] }).size, 0.016, 'other sizes still fall back');
  for (const { id } of Starter.list()) for (const s of Starter.build(id).strokes.filter(x => x.tool === 'rectangle')) assert.ok(s.size <= 0.008, id + ' outlines are thin');
});
