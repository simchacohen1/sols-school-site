// Chazara boy page under a bottom strip (29 Dec 2026). A site line that takes a strip along the bottom edge gives <body> a fixed
// height that scrolls by itself ("your teacher can see your screen" 20px, "You are showing the class" 26px, the planned permanent
// notice of #1590 26px). fitScreen() used to measure the room with document.body.offsetHeight / window.scrollY, which is then
// always the fixed height, so every list stayed at its smallest size on any screen. These checks keep the fix from being undone.
// The browser proof is e2e-staging/chazara-fit-strip.spec.ts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'chazara-cycle/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'chazara-cycle/chazara-cycle.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'chazara-cycle/index.html'), 'utf8');
const fn = name => { const i = app.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists'); let d = 0, j = app.indexOf('{', i); for (let k = j; k < app.length; k++) { if (app[k] === '{') d++; else if (app[k] === '}' && --d === 0) return app.slice(i, k + 1); } };

test('fitScreen measures against the box that really scrolls the page, not document.body.offsetHeight alone', () => {
  const fit = fn('fitScreen');
  assert.match(fit, /const view = pageView\(\)/);
  assert.match(fit, /top = r\.top - view\.top, below = view\.end\(\) - r\.bottom/);
  assert.match(fit, /view\.height - top - below - 2/);
  assert.doesNotMatch(fit, /window\.innerHeight - top/, 'the room is no longer always the window height');
  // every box is still fitted; the live boxes may go down to 120px so a strip fits at 1366x768
  for (const [id, min] of [['reviewList', 110], ['liveMany', 120], ['liveRead', 120], ['finishGrid', 110]]) assert.match(fit, new RegExp("fit\\(\\$\\('" + id + "'\\), " + min + ", 'maxHeight'\\)"));
  assert.match(fit, /fit\(card, 380, 'height'\)/);
});

test('pageView: window when the body does not scroll by itself (same numbers as before), body when a strip makes it scroll', () => {
  const pv = fn('pageView');
  assert.match(pv, /overflowY === 'hidden' && \/\(auto\|scroll\)\/\.test\(getComputedStyle\(b\)\.overflowY\)/);
  assert.match(pv, /key: 'w' \+ window\.innerHeight, top: -window\.scrollY, height: window\.innerHeight, end: \(\) => b\.offsetHeight - window\.scrollY/);
  assert.match(pv, /height: b\.clientHeight/);
  assert.match(pv, /b\.scrollTop/);
  assert.doesNotMatch(pv, /scrollHeight/, 'body.scrollHeight is never smaller than the body, so it cannot say where a short page ends');
  assert.match(pv, /pos === 'fixed' \|\| pos === 'absolute'/, 'floating things do not count as the end of the page');
});

// The same numbers in a tiny fake page: a 768px window, a card from 100px, 40px of page below it.
function runFit(strip, scrolled = 0) {
  const src = fn('pageView') + '\n' + 'let fittedFor = "";\n' + fn('fitScreen');
  const W = 768, cardTop = 100, belowCard = 40;
  const bodyH = strip ? W - strip : null;   // a strip gives the body a fixed height that scrolls
  const card = { offsetParent: {}, style: {}, getClientRects: () => [1], getBoundingClientRect() { const h = parseFloat(this.style.height); return { top: cardTop - scrolled, bottom: cardTop - scrolled + h }; } };
  const footer = { getClientRects: () => [1], getBoundingClientRect: () => { const b = card.getBoundingClientRect().bottom; return { bottom: b + belowCard }; } };
  const body = {
    children: [card, footer, { fixed: true, getClientRects: () => [1], getBoundingClientRect: () => ({ bottom: 5000 }) }],
    clientTop: 0, scrollTop: scrolled, clientHeight: bodyH || 0,
    get offsetHeight() { return bodyH || (cardTop + parseFloat(card.style.height) + belowCard); },
    getBoundingClientRect: () => ({ top: 0 }),
  };
  const ctx = {
    window: { innerHeight: W, scrollY: strip ? 0 : scrolled }, document: { body, documentElement: { strip }, querySelectorAll: () => [card] },
    getComputedStyle: el => el === ctx.document.documentElement ? { overflowY: strip ? 'hidden' : 'visible' } : el === body ? { overflowY: strip ? 'auto' : 'visible', paddingTop: '0', paddingBottom: '0' } : { position: el.fixed ? 'fixed' : 'static', marginBottom: '0' },
    $: () => null,
  };
  vm.runInNewContext(src + '\nfitScreen();', ctx);
  return parseFloat(card.style.height);
}
test('in numbers: the card takes the room left, with no strip, a 20px strip, a 26px strip, and with the body already scrolled', () => {
  assert.equal(runFit(0), 768 - 100 - 40 - 2);
  assert.equal(runFit(20), 748 - 100 - 40 - 2, 'a 20px strip: the card loses exactly 20px, not everything above its smallest size');
  assert.equal(runFit(26), 742 - 100 - 40 - 2);
  assert.equal(runFit(26, 60), 742 - 100 - 40 - 2, 'already scrolled inside the body: same room');
});

test('a strip coming or going (no window resize) fits again, only when the room changed, so it never loops', () => {
  assert.match(app, /new ResizeObserver\(\(\) => \{\s*if \(queued \|\| pageView\(\)\.key === fittedFor\) return;/);
  assert.match(app, /requestAnimationFrame\(\(\) => \{ queued = false; fitScreen\(\); \}\)/);
  assert.match(app, /\.observe\(document\.body\)/);
  assert.match(fn('fitScreen'), /fittedFor = view\.key/);
});

test('the body has no min-height of its own, so the shorter body a strip asks for wins (only html is at least the window)', () => {
  assert.doesNotMatch(css, /html,\s*body\s*\{[^}]*min-height/);
  assert.doesNotMatch(css, /(^|[}\s,])body\s*\{[^}]*min-height/);
  assert.match(css, /html\{min-height:100%\}/);
});

test('the page loads the new files', () => {
  assert.match(html, /chazara-cycle\.css\?v=20261229-fitstrip1/);
  assert.match(html, /app\.js\?v=20261229-fitstrip1/);
});
