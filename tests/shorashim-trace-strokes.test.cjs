const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const T = require('../shorashim/trace-strokes.js');
const pa = fs.readFileSync(path.join(__dirname, '..', 'shorashim', 'practice-activities.js'), 'utf8');

const LETTERS = 'אבגדהוזחטיכךלמםנןסעפףצץקרשת';

test('every Hebrew letter (including finals) has strokes inside the unit box', () => {
  Array.from(LETTERS).forEach(l => {
    const st = T.STROKES[l];
    assert.ok(st && st.length >= 1, l);
    st.forEach(pts => { assert.ok(pts.length >= 2, l); pts.forEach(([x, y]) => assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1, l)); });
  });
});

test('a tall letter fits fully with room above and below, however tall it is', () => {
  const W = 900, H = 360, my = 56;
  // lamed-like: very tall ink (ascent 270 at size 300), plus a word wide enough to need shrinking
  [{ width: 400, ascent: 270, descent: 10 }, { width: 1800, ascent: 250, descent: 80 }, { width: 300, ascent: 230, descent: 120 }].forEach(ref => {
    const f = T.fitWord(ref, 300, W, H, 40, my);
    assert.ok(f.baseline - f.ascent >= my - 1, 'top room ' + JSON.stringify(ref));
    assert.ok(f.baseline + f.descent <= H - my + 1, 'bottom room ' + JSON.stringify(ref));
    assert.ok(f.width <= W - 80 + 1, 'width');
    assert.ok(f.size <= 300);
  });
});

test('arrows: short, start at the stroke start, follow the curve, numbered only for letters with several strokes', () => {
  const box = { left: 100, top: 60, right: 300, bottom: 300 };
  const one = T.arrowsFor('ו', box, 44), three = T.arrowsFor('ש', box, 44), two = T.arrowsFor('ה', box, 44);
  assert.equal(one.length, 1); assert.equal(one[0].numbered, false);
  assert.equal(three.length, 3); assert.deepEqual(three.map(a => a.n), [1, 2, 3]); assert.ok(three.every(a => a.numbered));
  assert.equal(two.length, 2);
  [...one, ...two, ...three].forEach(a => {
    assert.ok(a.path.length >= 2);
    assert.deepEqual(a.from, a.path[0]); assert.deepEqual(a.to, a.path[a.path.length - 1]);
    // never longer than the cap along the curve
    const len = a.path.reduce((t, q, i) => i ? t + Math.hypot(q.x - a.path[i - 1].x, q.y - a.path[i - 1].y) : 0, 0);
    assert.ok(len <= 44 + 3, 'arrow length ' + len);
  });
  // script vav is a single downward stroke; the first stroke of script he sweeps rightward along the top
  assert.ok(one[0].to.y > one[0].from.y);
  assert.ok(two[0].to.x > two[0].from.x);
  assert.deepEqual(T.arrowsFor('x', box), []);
});

test('every letter has numbered arrows that start inside the letter box, with badges that do not pile up', () => {
  const box = { left: 100, top: 60, right: 300, bottom: 300 };
  Array.from(LETTERS).forEach(l => {
    const ar = T.arrowsFor(l, box, 44);
    assert.equal(ar.length, T.STROKES[l].length, l);
    ar.forEach(a => { assert.ok(a.from.x >= box.left && a.from.x <= box.right && a.from.y >= box.top && a.from.y <= box.bottom, l); });
    ar.forEach((a, i) => ar.slice(i + 1).forEach(b => assert.ok(Math.hypot(a.badge.x - b.badge.x, a.badge.y - b.badge.y) >= 20, l + ' badges ' + a.n + '/' + b.n)));
    assert.ok(T.strokePath(l, box).every(p => p.length >= 2), l);
  });
});

test('tracing uses the Gveret Levin script font, and the page loads it', () => {
  assert.match(pa, /const TRACE_FONT = '"Gveret Levin"/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'shorashim', 'index.html'), 'utf8');
  assert.match(html, /family=Gveret\+Levin/);
});

test('the tracing activity uses the fit and arrows, and credits only right answers', () => {
  assert.match(pa, /TS\.fitWord\(/); assert.match(pa, /TS\.arrowsFor\(/);
  assert.match(pa, /if \(st\.firstTry\) recordPractice\(w\.key, 'mc'\)/);
  assert.match(pa, /if \(clean\) recordPractice\(key, 'match'\)/);
});
