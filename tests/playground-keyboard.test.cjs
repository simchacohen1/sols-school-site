'use strict';
// Regression: a hider in Manhunt (3D) could not move with the arrow keys or W A S D while the others could.
//  1. the game takes the keyboard back by itself after a click or pop-up, and a closed box or frame never keeps it;
//  2. W A S D work by key position (Hebrew keyboard);
//  3. a slow computer still runs at full speed (the 0.05 s cap used to slow him to a crawl).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const js = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'playground.js'), 'utf8');
function grab(name) {
  const m = new RegExp('function ' + name + '\\(').exec(js); assert.ok(m, name + ' exists');
  let depth = 0, j = js.indexOf('{', m.index);
  for (; j < js.length; j++) { if (js[j] === '{') depth++; else if (js[j] === '}' && !--depth) break; }
  return js.slice(m.index, j + 1);
}
function load(names, ctx, before = '') { vm.createContext(ctx); vm.runInContext(before + names.map(grab).join('\n'), ctx); return ctx; }
const maps = js.match(/var CODES = .*;\r?\n\s*var LETTERS = .*;/)[0] + '\n';

test('keys: arrows, W A S D, caps, and the same keys on a Hebrew keyboard', () => {
  const { moveKey } = load(['moveKey'], {}, maps);
  assert.equal(moveKey({ key: 'ArrowUp', code: 'ArrowUp' }), 'up');
  assert.equal(moveKey({ key: 'W', code: 'KeyW' }), 'up');
  assert.equal(moveKey({ key: 'ש', code: 'KeyA' }), 'left');
  assert.equal(moveKey({ key: 'ArrowLeft', code: 'Numpad4' }), 'left');
  assert.equal(moveKey({ key: 'd' }), 'right');
  assert.equal(moveKey({ key: 'x', code: 'KeyX' }), '');
});

function focusWorld() {
  const w = { focused: 0, top: null };
  const el = (tagName, visible, extra) => Object.assign({ tagName, isConnected: true, type: 'text', getClientRects: () => visible ? [1] : [] }, extra);
  const canvas = el('CANVAS', true, { getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }), focus: () => { w.focused++; } });
  const game = { contains: n => n === canvas || !!(n && n.inGame) };
  w.top = canvas;
  const ctx = load(['onScreen', 'typingIn', 'gameCovered', 'grabFocus'], {
    L: { over: false }, canvas, $: () => game, getComputedStyle: () => ({ visibility: 'visible' }),
    document: { body: {}, documentElement: {}, activeElement: null, elementFromPoint: () => w.top }
  });
  return { w, el, ctx, tryFrom(active) { w.focused = 0; ctx.document.activeElement = active; ctx.grabFocus(); return w.focused === 1; } };
}
test('the game takes the keyboard back, but not from something he is using', () => {
  const f = focusWorld();
  assert.equal(f.tryFrom(f.ctx.document.body), true);
  assert.equal(f.tryFrom(f.el('IFRAME', false)), true, 'a closed frame');
  assert.equal(f.tryFrom(f.el('INPUT', false)), true, 'a box in a closed pop-up');
  assert.equal(f.tryFrom(f.el('BUTTON', true, { inGame: true })), true, 'the 2D / 3D button');
  assert.equal(f.tryFrom(f.el('TEXTAREA', true)), false, 'he is typing');
  assert.equal(f.tryFrom(f.el('IFRAME', true)), false, 'a frame still on the screen');
  f.w.top = f.el('DIV', true);
  assert.equal(f.tryFrom(f.ctx.document.body), false, 'the lesson covers the game');
});
test('only a text box he can see keeps his keys', () => {
  const { el, ctx } = focusWorld();
  assert.equal(ctx.typingIn(el('INPUT', true)), true);
  assert.equal(ctx.typingIn(el('INPUT', false)), false);
  assert.equal(ctx.typingIn(el('INPUT', true, { type: 'checkbox' })), false);
  assert.equal(ctx.typingIn(el('BUTTON', true)), false);
});

test('a slow computer plays the whole gap in short steps; a huge gap is capped', () => {
  const run = fps => {
    const steps = [];
    const ctx = load(['frame'], { Math, L: {}, canvas: {}, raf: 0, lastT: 0, requestAnimationFrame: () => 1, watchSpeed() {}, render() {}, hud() {}, now: () => 0, step: d => steps.push(d) });
    for (let i = 1; i <= fps; i++) ctx.frame(i * 1000 / fps);
    return steps;
  };
  for (const fps of [60, 20, 5, 2]) {
    const s = run(fps);
    assert.ok(Math.abs(s.reduce((a, b) => a + b, 0) - 1) < 1e-6, fps + ' pictures a second still plays a full second');
    assert.ok(Math.max(...s) <= 0.05 + 1e-9, 'no step long enough to pass through a wall');
  }
  assert.ok(Math.abs(run(0.5).reduce((a, b) => a + b, 0)) <= 0.5 + 1e-9);
});

test('the key listeners run before the other scripts on the page', () => {
  const src = grab('bindInput');
  assert.match(src, /'keydown', function \(e\) \{[\s\S]*?stopPropagation\(\);\s*\}, true\);/);
  assert.match(src, /'pointerup', 'click'[\s\S]*?grabFocus/);
  assert.match(grab('hud'), /grabFocus\(\); keyHint\(\);/);
});
