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
  const one = T.arrowsFor('ו', box, 44), three = T.arrowsFor('א', box, 44), two = T.arrowsFor('ה', box, 44);
  assert.equal(one.length, 1); assert.equal(one[0].numbered, false);
  assert.equal(three.length, 2); assert.deepEqual(three.map(a => a.n), [1, 2]); assert.ok(three.every(a => a.numbered));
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

/* The order and direction follow the owner's Aleph Bet script board (checked letter by letter, finals and dot versions too). */
test('stroke order and direction follow the board', () => {
  const box = { left: 0, top: 0, right: 100, bottom: 100 }, S = T.STROKES, first = l => S[l][0][0], last = l => S[l][0][S[l][0].length - 1];
  assert.ok(first('א')[0] > 0.6, 'alef: 1 is the curve on the right, 2 the line');
  assert.ok(S['א'][1][0][1] < S['א'][1][1][1], 'alef: the line goes top to bottom');
  for (const l of ['ה', 'ח', 'ק']) { assert.equal(S[l].length, 2, l); assert.ok(S[l][0][0][0] < S[l][0][2][0], l + ': 1 is the roof, left to right'); }
  for (const l of ['ב', 'כ', 'ך', 'ר', 'פ', 'צ', 'ד']) assert.ok(S[l][0][1][0] > S[l][0][0][0], l + ': starts on the left and goes right along the top');
  for (const l of ['ו', 'ן', 'י', 'נ']) assert.ok(last(l)[1] > first(l)[1], l + ': top to bottom');
  // samech and final mem: round clockwise (along the top to the right, then down the right side)
  for (const l of ['ס', 'ם']) { const p = S[l][0]; assert.ok(p[1][0] > p[0][0] && p[0][1] < 0.35, l + ' clockwise'); }
  assert.equal(S['ם'].length, 2); assert.ok(S['ם'][1][2][1] > S['ם'][1][0][1], 'final mem: 2 the leg, down');
  assert.equal(S['ע'].length, 1, 'ayin is one stroke'); assert.ok(last('ע')[0] > 0.8, 'ayin ends out on the right');
  assert.equal(S['ש'].length, 1, 'shin is one stroke, then its dot');
  assert.ok(first('ט')[1] > 0.5 && last('ט')[1] < 0.2, 'tes: from the inner end round the bottom and up');
  assert.ok(S['ץ'][0][0][0] < 0.3, 'final tzadi: starts at the top left, like tzadi');
});
test('dot versions: the dagesh in בּ כּ פּ תּ and the shin/sin dot come last, with the next number', () => {
  const box = { left: 100, top: 100, right: 300, bottom: 300 };
  for (const l of ['ב', 'כ', 'פ', 'ת']) {
    const g = T.guideFor(l, box, { marks: '\u05BC' }), n = T.STROKES[l].length;
    assert.equal(g.dots.length, 1, l); assert.equal(g.dots[0].n, n + 1, l);
    const d = g.dots[0]; assert.ok(d.x > box.left && d.x < box.right && d.y > box.top && d.y < box.bottom, l + ' dagesh inside the letter');
    assert.equal(T.guideFor(l, box, {}).dots.length, 0, l + ' without a dagesh');
  }
  assert.equal(T.guideFor('ד', box, { marks: '\u05BC' }).dots.length, 0, 'only the four letters the board shows');
  const shin = T.guideFor('ש', box, { marks: '\u05C1' }).dots[0], sin = T.guideFor('ש', box, { marks: '\u05C2' }).dots[0];
  assert.ok(shin.y < box.top && shin.x > 200, 'shin dot over the right'); assert.ok(sin.y < box.top && sin.x < 200, 'sin dot over the left');
});
test('the full guide: every stroke has a curved arrow beside it and a number at its start; numbers do not pile up', () => {
  const box = { left: 100, top: 60, right: 300, bottom: 300 };
  Array.from(LETTERS).forEach(l => {
    const g = T.guideFor(l, box, { offset: 20 });
    assert.equal(g.strokes.length, T.STROKES[l].length, l);
    g.strokes.forEach((st, i) => {
      assert.equal(st.n, i + 1); assert.ok(st.arrow.length >= 2, l); assert.ok(st.path.length >= 2, l);
      assert.ok(Math.hypot(st.badge.x - st.path[0].x, st.badge.y - st.path[0].y) < 60, l + ' number near the stroke start');
    });
    g.strokes.forEach((a, i) => g.strokes.slice(i + 1).forEach(b => assert.ok(Math.hypot(a.badge.x - b.badge.x, a.badge.y - b.badge.y) >= 20, l + ' numbers ' + a.n + '/' + b.n)));
  });
});
test('both Shorashim pages load the same (new) version of the stroke guides, so no browser keeps the old order', () => {
  const tag = f => (fs.readFileSync(path.join(__dirname, '..', 'shorashim', f), 'utf8').match(/trace-strokes\.js\?v=([\w-]+)/) || [])[1];
  assert.ok(tag('index.html')); assert.equal(tag('revamp/index.html'), tag('index.html'));
  assert.notEqual(tag('index.html'), '20261130-script1', 'bump the version when the strokes change');
});
