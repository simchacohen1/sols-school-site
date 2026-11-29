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

test('arrows: short, start at the stroke start, numbered only for letters with several strokes', () => {
  const box = { left: 100, top: 60, right: 300, bottom: 300 };
  const one = T.arrowsFor('ו', box, 44), three = T.arrowsFor('ה', box, 44);
  assert.equal(one.length, 1); assert.equal(one[0].numbered, false);
  assert.equal(three.length, 3); assert.deepEqual(three.map(a => a.n), [1, 2, 3]); assert.ok(three.every(a => a.numbered));
  [...one, ...three].forEach(a => assert.ok(Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y) <= 44 + 0.001));
  // first stroke of ה starts at the top right and heads left; vav heads down
  assert.ok(three[0].to.x < three[0].from.x && three[0].from.x > 250);
  assert.ok(one[0].to.y > one[0].from.y);
  assert.deepEqual(T.arrowsFor('x', box), []);
});

test('the tracing activity uses the fit and arrows, and credits only right answers', () => {
  assert.match(pa, /TS\.fitWord\(/); assert.match(pa, /TS\.arrowsFor\(/);
  assert.match(pa, /if \(st\.firstTry\) recordPractice\(w\.key, 'mc'\)/);
  assert.match(pa, /if \(clean\) recordPractice\(key, 'match'\)/);
});
