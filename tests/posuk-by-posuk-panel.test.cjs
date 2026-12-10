const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('record_pesukim/teacher.html', 'utf8').replace(/\r\n/g, '\n');

// Posuk Practice teacher page, By Posuk tab (owner request 2026-12-10): small tiles, colour by how many boys recorded
// the pasuk (not by scores), and the tapped pasuk opens in a side panel (not below the tiles).
function shadeFn() {
  const a = html.indexOf('function classTileShade');
  const b = html.indexOf('\n}\n', a) + 3;
  assert.ok(a > 0, 'classTileShade is present');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(a, b), ctx);
  return ctx.classTileShade;
}
const light = sh => Number(/(\d+)%\)$/.exec(sh.bg)[1]);

test('tile colour: none = white dashed, all = full green, fewer = paler', () => {
  const shade = shadeFn();
  assert.equal(shade(0, 6), null, 'nobody recorded: no colour (white with dashes)');
  assert.equal(shade(6, 6).cls, 'tile-all');
  assert.equal(shade(5, 6).cls, 'tile-some');
  const all = light(shade(6, 6));
  let prev = all;
  for (let n = 5; n >= 1; n--) {
    const l = light(shade(n, 6));
    assert.ok(l > prev, `${n}/6 is paler than ${n + 1}/6`);
    prev = l;
  }
  assert.ok(light(shade(1, 6)) <= 92);
});

test('the tile colour no longer comes from scores, and the count stays on the tile', () => {
  const grid = html.slice(html.indexOf('async function renderClassPosukGrid'), html.indexOf('function renderClassPosukDetail'));
  assert.ok(!/majorityTier\(/.test(grid), 'By Posuk tiles are not coloured by the majority score');
  assert.match(grid, /classTileShade\(doneList\.length, totalStudents\)/);
  assert.match(grid, /\$\{doneList\.length\}\/\$\{totalStudents\}/);
  assert.match(grid, /how many boys recorded that pasuk/);
  assert.match(grid, /all boys/);
  assert.match(grid, /none yet/);
});

test('details open in the side panel: pasuk text, rows of name + grade + play, not-yet chips', () => {
  assert.ok(!html.includes('class-posuk-detail-inline'), 'no detail box below the tiles any more');
  assert.match(html, /<aside class="bp-panel" id="classPosukPanel"/);
  const detail = html.slice(html.indexOf('function renderClassPosukDetail'), html.indexOf('function stripTags'));
  assert.match(detail, /bp-p-text/);
  assert.match(detail, /class="bp-name">.*\$\{badge\}/s, 'the grade badge sits right after the name');
  assert.match(detail, /data-bpplay/);
  assert.match(detail, /Not yet recorded/);
  assert.match(detail, /bp-chip/);
  assert.match(html, /\.bp-body\{[^}]*grid-template-columns:minmax\(0,1fr\) 340px/);
});

test('small tiles, many per row; the tab is a fixed frame (no cut-off top, no page scroll)', () => {
  assert.match(html, /\.bp \.posuk-grid\{grid-template-columns:repeat\(auto-fill,minmax\(56px,1fr\)\)/);
  assert.match(html, /\.bp \.posuk-tile\{[^}]*height:54px/);
  assert.match(html, /body\.pp-bp #dashboard #mainContent\{overflow:hidden/);
  assert.match(html, /classList\.toggle\('pp-bp', tab === 'summary'\)/);
});
