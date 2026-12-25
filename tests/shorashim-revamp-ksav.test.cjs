/* Shorashim tracing: the script letters are drawn from their own strokes (ksav.js), each in its own space, and a stroke counts
   only when the pen follows it from its number in its direction. */
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const K = require('../shorashim/revamp/ksav.js');
const ALL = Array.from('אבגדהוזחטיכךלמםנןסעפףצץקרשת');

test('every letter of the aleph-bet, with the finals, has its strokes', () => {
  ALL.forEach(l => { assert.ok(K.LETTERS[l] && K.LETTERS[l].length >= 1, l); K.LETTERS[l].forEach(s => assert.ok(s.length >= 2, l)); });
});
test('stroke order and direction as on the board', () => {
  const first = l => K.LETTERS[l][0], len = l => K.LETTERS[l].length;
  assert.equal(len('א'), 2); assert.ok(first('א')[0][0] > 5, 'aleph: the C first, from its top right');
  assert.ok(K.LETTERS['א'][1][0][1] < K.LETTERS['א'][1][1][1], 'aleph: then the line, downwards');
  ['ה', 'ח', 'ם', 'ק', 'ת'].forEach(l => assert.equal(len(l), 2, l));
  ['ב', 'ג', 'ד', 'ו', 'ז', 'ט', 'י', 'כ', 'ך', 'ל', 'מ', 'נ', 'ן', 'ס', 'ע', 'פ', 'ף', 'צ', 'ץ', 'ר', 'ש'].forEach(l => assert.equal(len(l), 1, l));
  assert.ok(first('ט')[0][1] > 4, 'tet starts at its inner end'); assert.ok(first('ל')[0][1] > 4, 'lamed starts at the middle, going down');
  assert.ok(first('מ')[0][0] > 7, 'mem starts on the right'); assert.ok(first('ש')[0][0] > 8 && first('ש')[0][1] > 5, 'shin starts at the bottom right');
  assert.ok(K.LETTERS['ך'][0].slice(-1)[0][1] > 12 && K.LETTERS['ן'][0].slice(-1)[0][1] > 12 && K.LETTERS['ק'][1].slice(-1)[0][1] > 12, 'the long legs go below the line');
  assert.ok(Math.min(...K.LETTERS['ל'][0].map(p => p[1])) < -2, 'the lamed rises above the line');
});
test('dots come last: dagesh in bet kaf pe tav, the shin and sin dot', () => {
  assert.equal(K.dotsOf('ב', '\u05BC').length, 1); assert.equal(K.dotsOf('ב', '').length, 0); assert.equal(K.dotsOf('ס', '\u05BC').length, 0);
  assert.ok(K.dotsOf('ש', '\u05C1')[0][0] > 5, 'shin dot on the right'); assert.ok(K.dotsOf('ש', '\u05C2')[0][0] < 5, 'sin dot on the left');
  const L = K.layout('שַׁבָּת', 900, 300); assert.deepEqual(L.letters.map(x => x.dots.length), [1, 1, 0]);
  const g = K.guide(L.letters[0], 20); assert.deepEqual(g.strokes.map(s => s.n), [1], 'shin: one stroke'); assert.equal(g.dots.length, 1, 'its dot is shown');
  assert.ok(g.dots.every(d => d.n === undefined && d.badge === undefined), 'dots are not numbered (the board does not number them)');
  const tav = K.guide(K.layout('תּ', 900, 300).letters[0], 20); assert.deepEqual(tav.strokes.map(s => s.n), [1, 2], 'tof: 2 strokes, the dagesh is not a stroke'); assert.equal(tav.dots.length, 1);
});
test('each letter in its own space, right to left, with a clear gap, and big', () => {
  ['אֶל', 'שַׁבָּת', 'מִשְׁפָּט', 'יְרוּשָׁלַיִם', 'ץ', 'לך'].forEach(w => {
    const L = K.layout(w, 900, 300), b = L.letters.map(x => x.box);
    for (let i = 0; i + 1 < b.length; i++) assert.ok(b[i].left - b[i + 1].right >= L.u * 3.5, w + ' gap ' + i);
    b.forEach(x => assert.ok(x.left >= 0 && x.right <= 900 && x.top >= 0 && x.bottom <= 300, w + ' inside the board'));
    L.letters.forEach((lt, i) => { const g = K.guide(lt, L.u * 0.95);
      g.strokes.forEach(s => s.arrow.concat([s.badge]).forEach(p => b.forEach((o, j) => { if (j !== i) assert.ok(!(p.x > o.left && p.x < o.right && p.y > o.top && p.y < o.bottom), w + ': guide of ' + lt.l + ' on letter ' + (j + 1)); }))); });
    assert.ok(L.u >= (/ל/.test(w) && /[ךןףץק]/.test(w) ? 12.5 : b.length <= 3 ? 16 : 12), w + ' letters big: ' + L.u);   // about 140px tall on a 1366x768 screen (less only when a tall lamed and a long leg share the word)
  });
});
test('a stroke counts only when the pen follows it from the start, in its direction, staying on it', () => {
  const L = K.layout('א', 900, 300), s = L.letters[0].strokes[0], tol = L.u * 1.15;
  assert.ok(K.follow(s, s, tol).ok, 'right on the stroke');
  assert.ok(K.follow(s, s.map(p => ({ x: p.x + tol * 0.6, y: p.y + tol * 0.3 })), tol).ok, 'a little off is fine');
  assert.ok(!K.follow(s, s.slice().reverse(), tol).ok, 'backwards does not count');
  assert.ok(!K.follow(s, s.slice(0, Math.floor(s.length / 2)), tol).ok, 'half the stroke does not count');
  assert.ok(!K.follow(s, [s[0], s[s.length - 1]], tol).ok, 'a straight line from start to end skips the curve');
  const b = L.letters[0].box, zig = []; for (let k = 0; k < 12; k++) zig.push({ x: k % 2 ? b.left : b.right, y: b.top + (b.bottom - b.top) * k / 11 });
  assert.ok(!K.follow(s, zig, tol).ok, 'a scribble over the letter does not count');
  assert.ok(!K.follow(s, s.map(p => ({ x: p.x + tol * 2.2, y: p.y })), tol).ok, 'a line beside the letter does not count');
});
test('the tracing game uses the stroke letters, not a font, and the page loads them', () => {
  const games = fs.readFileSync(path.join(__dirname, '..', 'shorashim', 'revamp', 'games.js'), 'utf8'), html = fs.readFileSync(path.join(__dirname, '..', 'shorashim', 'revamp', 'index.html'), 'utf8');
  assert.match(games, /ShorashimKsav/); assert.match(games, /K\.follow\(/); assert.doesNotMatch(games, /traceProgress\(letterMasks/);
  assert.ok(html.indexOf('ksav.js') > 0 && html.indexOf('ksav.js') < html.indexOf('games.js'), 'ksav.js loads before games.js');
});

test('every arrow runs right along its letter (on the stroke line itself), for every letter', () => {
  Object.keys(K.LETTERS).forEach(l => {
    const L = K.layout(l, 900, 300), lt = L.letters[0], g = K.guide(lt, L.u);
    g.strokes.forEach((st, k) => {
      const far = st.arrow.map(p => Math.min(...st.path.map(q => Math.hypot(p.x - q.x, p.y - q.y)))).reduce((a, b) => Math.max(a, b), 0);
      assert.ok(far < 1, `${l} stroke ${k + 1}: the arrow leaves the letter by ${far.toFixed(1)}px`);
      assert.ok(st.arrow.length >= 2 && Math.hypot(st.head.ux, st.head.uy) > 0.9, `${l} stroke ${k + 1}: has an arrow head`);
    });
  });
});

/* The trace that refused every boy (owner 2026-12-23): it says "start at 1", and starting on the printed 1 was refused. */
test('a boy who starts on the printed number is accepted, on every stroke of every word in the list', () => {
  const bank = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shorashim', 'revamp', 'bank.json'), 'utf8'));
  let n = 0;
  bank.entries.forEach(e => {
    const L = K.layout(e.he, 900, 300), tol = Math.max(16, L.u * 1.15), off = Math.max(12, L.u * 0.95);
    L.letters.forEach(lt => K.guide(lt, off).strokes.forEach(st => {
      n++; const f = K.follow(st.path, [st.badge].concat(st.path.slice(st.path.findIndex(p => Math.hypot(p.x - st.badge.x, p.y - st.badge.y) < 1))), tol);
      assert.ok(f.start && f.reach >= 0.85 && f.near >= 0.85, e.he + ' ' + lt.l + ' number ' + st.n + ' ' + JSON.stringify(f));
      assert.ok(st.path.some(p => Math.hypot(p.x - st.badge.x, p.y - st.badge.y) < 1), 'the number is on the line');
    }));
  });
  assert.ok(n > 2000, 'strokes checked: ' + n);
});
test('the numbers of one letter never sit on top of each other', () => {
  ALL.forEach(l => { const L = K.layout(l + 'ב', 900, 300), g = K.guide(L.letters[0], Math.max(12, L.u * 0.95)).strokes.map(s => s.badge);
    g.forEach((a, i) => g.slice(i + 1).forEach(b => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 26, l + ': ' + Math.hypot(a.x - b.x, a.y - b.y)))); });
});
test('a shaky hand is accepted, a stroke the wrong way round is still refused', () => {
  const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(7); let ok = 0, all = 0, back = 0;
  ALL.forEach(l => { const L = K.layout('ב' + l + 'ד', 900, 300), tol = L.u * 1.15;
    L.letters[1].strokes.forEach(s => { for (let r = 0; r < 20; r++) { all++; const dx = (rnd() - 0.5) * tol, dy = (rnd() - 0.5) * tol;
      const f = K.follow(s, s.filter((q, i) => i % 3 === 0 || i === s.length - 1).map(p => ({ x: p.x + dx + (rnd() - 0.5) * tol * 0.7, y: p.y + dy + (rnd() - 0.5) * tol * 0.7 })), tol); if (f.ok) ok++; }
      if (K.follow(s, s.slice().reverse(), tol).ok) back++; }); });
  assert.ok(ok / all > 0.97, 'accepted ' + ok + ' of ' + all); assert.equal(back, 0);
});
