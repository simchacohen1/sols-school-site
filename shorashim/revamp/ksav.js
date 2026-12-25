/* Shorashim: the script (ksav) letters for tracing, drawn from their strokes the way the Aleph Bet script board shows them.

   The letter IS its strokes: we draw each stroke as a thick grey line, so the guide always matches the letter (no font).
   Every stroke is the centre-line of the pen in the order and direction the board shows (stroke 1, then 2 ...).
   Units: y 0 = the top line, y 10 = the base line (the board's ruled lines); ascenders go above 0 (ל), descenders
   below 10 (ך ן ף ץ ק). x is in the same units, measured off the board; each letter is placed by its own width.

   Pure maths, no DOM, so it can be tested: layout(), guide(), follow(). ----- */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimKsav = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /* Measured off the board, letter by letter (see tests/shorashim-revamp-ksav.test.cjs for the checks). */
  const LETTERS = {
    'א': [[[8.5, 2.3], [7.2, 1.5], [5.5, 1.4], [4.0, 2.2], [3.1, 3.8], [3.0, 5.3], [3.3, 6.9], [4.3, 8.3], [5.8, 9.0], [7.3, 8.9], [8.5, 8.6]],   // 1 the C, from its top
          [[1.4, 0.2], [1.4, 9.9]]],                                                                                                        // 2 the line, down
    'ב': [[[0.5, 2.1], [1.9, 0.6], [4.2, 0.2], [6.2, 0.9], [7.4, 3.0], [7.7, 5.6], [7.2, 8.1], [5.8, 9.0], [4.4, 8.2], [3.1, 7.1], [1.9, 7.6], [1.1, 8.9], [0.8, 9.9]]],
    'ג': [[[6.2, 0.2], [6.1, 2.9], [4.2, 3.6], [2.5, 5.0], [1.9, 7.0], [2.9, 8.7], [4.6, 9.4], [6.4, 9.6]]],
    'ד': [[[0.5, 2.0], [2.2, 0.6], [4.8, 0.3], [6.9, 1.5], [7.3, 3.2], [6.5, 4.7], [5.3, 5.5], [4.6, 6.5], [5.1, 7.5], [6.1, 7.4], [6.5, 6.5], [6.0, 5.7], [5.6, 6.7], [6.0, 8.3], [6.5, 9.9]]],
    'ה': [[[0.1, 2.0], [1.8, 0.6], [4.7, 0.25], [6.8, 1.3], [7.8, 3.4], [7.8, 6.3], [6.8, 8.6], [6.1, 9.9]],
          [[0.9, 4.5], [2.4, 4.3], [3.3, 6.3], [3.2, 8.2], [2.8, 9.8]]],
    'ו': [[[1.2, 0.1], [1.2, 9.6]]],
    'ז': [[[0.5, 0.0], [0.5, 2.2], [2.2, 2.0], [3.9, 2.5], [4.9, 4.5], [5.0, 6.7], [4.2, 8.4], [2.5, 9.3], [0.5, 9.4]]],
    'ח': [[[2.3, 0.3], [4.3, 0.25], [6.8, 1.1], [8.4, 3.0], [8.9, 5.5], [8.5, 7.7], [7.3, 9.4]],
          [[2.3, 0.3], [2.3, 9.6]]],
    'ט': [[[7.2, 5.2], [7.9, 5.9], [7.9, 7.6], [6.9, 9.3], [5.2, 9.8], [3.8, 9.5], [2.3, 8.3], [1.6, 5.9], [1.8, 3.5], [3.0, 1.3], [5.0, -0.4]]],
    'י': [[[0.8, 0.6], [0.8, 4.6]]],
    'כ': [[[0.0, 2.2], [1.5, 0.7], [3.9, 0.25], [6.3, 1.1], [7.6, 3.0], [7.8, 5.2], [7.3, 7.4], [5.6, 9.4], [3.4, 9.75], [1.5, 9.1], [0.0, 8.0]]],
    'ך': [[[0.4, 2.1], [1.9, 0.5], [4.3, 0.25], [6.5, 0.85], [7.8, 2.8], [8.1, 6.0], [7.8, 8.6], [6.5, 9.6], [5.3, 9.0], [4.3, 7.7], [2.9, 6.9], [1.8, 7.9], [1.3, 10.1], [1.05, 12.5], [1.05, 14.8]]],
    'ל': [[[5.6, 4.8], [4.3, 5.6], [3.0, 7.0], [2.2, 8.5], [2.4, 9.7], [3.5, 9.9], [4.3, 8.9], [4.5, 7.3], [4.2, 5.4], [3.8, 3.4], [3.7, 1.4], [3.9, -0.6], [4.6, -2.0], [5.7, -2.6], [6.9, -2.1], [7.6, -0.8]]],
    'מ': [[[8.6, 0.6], [7.7, 5.2], [6.7, 9.8], [4.9, 5.4], [3.1, 1.0], [2.3, 5.4], [1.6, 9.8]]],
    'ם': [[[6.0, 0.0], [7.9, 0.7], [8.9, 2.8], [9.0, 4.6], [8.8, 6.6], [7.8, 8.4], [6.0, 9.1], [4.2, 8.4], [3.2, 6.6], [3.0, 4.6], [3.2, 2.5], [4.2, 0.7], [6.0, 0.0]],
          [[2.1, 0.35], [1.4, 9.3]]],
    'נ': [[[3.6, 0.0], [3.6, 4.0], [3.5, 8.0], [2.8, 9.1], [1.6, 9.2], [0.2, 8.4]]],
    'ן': [[[1.0, 0.0], [1.0, 6.0], [1.0, 12.7]]],
    'ס': [[[0.9, 5.3], [1.4, 2.6], [2.8, 0.7], [4.7, 0.05], [6.6, 0.7], [8.0, 2.6], [8.5, 5.0], [8.0, 7.4], [6.6, 9.3], [4.7, 9.9], [2.8, 9.3], [1.4, 7.6], [0.9, 5.3]]],
    'ע': [[[7.9, 0.4], [5.5, 1.9], [3.9, 3.4], [2.5, 5.2], [1.9, 7.1], [2.4, 9.2], [4.2, 9.9], [5.8, 9.0], [6.1, 7.0], [5.4, 5.0], [3.9, 3.0], [2.2, 1.4], [0.4, 0.4]]],
    'פ': [[[0.3, 1.9], [1.95, 0.4], [4.1, 0.13], [6.2, 0.95], [7.6, 3.1], [8.0, 5.8], [7.3, 7.9], [5.4, 9.5], [3.0, 9.8], [0.9, 9.0], [0.05, 6.6], [0.3, 4.7], [1.7, 3.6], [3.6, 3.6], [4.6, 4.7], [4.5, 5.4]]],
    'ף': [[[6.2, 5.0], [4.8, 4.4], [3.9, 3.0], [4.0, 0.5], [4.8, -1.6], [6.0, -2.6], [7.1, -1.8], [6.9, 0.2], [5.6, 2.2], [4.4, 4.0], [3.6, 5.6], [3.0, 7.4], [2.6, 9.0], [2.9, 10.1], [4.0, 10.5]]],
    'צ': [[[1.6, 0.7], [3.8, -0.1], [5.9, 0.4], [7.0, 2.3], [6.5, 3.9], [5.2, 5.0], [3.3, 5.2], [5.4, 5.5], [6.5, 6.9], [6.5, 8.5], [5.4, 9.7], [3.3, 10.1], [1.1, 9.8], [0.0, 9.0]]],
    'ץ': [[[5.6, 4.6], [3.9, 5.2], [2.0, 3.8], [1.2, 1.0], [1.6, -1.3], [3.6, -2.3], [5.0, -2.0], [5.6, -0.6], [5.2, 1.6], [3.9, 4.6], [3.2, 7.0], [2.2, 9.4], [2.7, 10.3], [4.2, 10.7]]],
    'ק': [[[0.0, 1.75], [1.9, 0.4], [4.3, 0.13], [6.2, 1.2], [7.0, 3.6], [6.8, 6.3], [5.9, 8.5], [5.2, 9.4]],
          [[1.9, 4.2], [1.9, 8.5], [1.9, 12.9]]],
    'ר': [[[0.5, 1.55], [2.4, 0.33], [4.6, 0.0], [6.4, 0.8], [7.7, 3.0], [7.9, 5.2], [7.3, 7.4], [6.0, 9.3]]],
    'ש': [[[9.5, 6.6], [7.9, 8.3], [5.0, 9.6], [1.9, 9.3], [0.5, 6.6], [0.6, 3.4], [2.4, 0.8], [4.6, 0.1], [6.4, 1.0], [6.6, 2.6], [5.5, 4.3], [3.5, 5.2], [1.5, 5.7]]],
    'ת': [[[2.7, 0.7], [4.8, 0.55], [7.3, 1.0], [9.0, 2.3], [9.9, 5.0], [9.5, 7.4], [8.4, 9.7]],
          [[2.8, 0.8], [2.8, 8.3], [2.5, 9.4], [1.0, 9.8]]],
  };
  /* The dots, as on the board (shown with the letter, not numbered, not traced): the dagesh in בּ כּ פּ תּ, and the shin / sin dot. Same units as the letter. */
  const DAGESH = { 'ב': [4.2, 5.2], 'כ': [4.0, 5.2], 'פ': [2.6, 6.6], 'ת': [5.6, 5.1] };
  const SHIN_DOT = [8.6, -0.9], SIN_DOT = [0.2, -0.9];
  const PEN = 1.0;        // stroke thickness, in units
  const GAP = 3.8;        // room between two letters (their arrows and numbers sit in it)
  const ROOM = 2.2;       // room around the word for arrows and numbers

  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  function marksOf(word) {   // [{ l, marks }] for every letter, the dagesh / shin dot / sin dot kept with it
    const parts = [];
    Array.from(String(word || '').split('/')[0].normalize('NFC')).forEach(ch => {
      if (/[א-ת]/.test(ch)) parts.push({ l: ch, marks: '' });
      else if (parts.length && /[ּׁׂ]/.test(ch)) parts[parts.length - 1].marks += ch;
    });
    return parts;
  }
  function dotsOf(l, marks) {
    const m = String(marks || ''), out = [];
    if (m.includes('ּ') && DAGESH[l]) out.push(DAGESH[l]);
    if (l === 'ש' && m.includes('ׁ')) out.push(SHIN_DOT);
    if (l === 'ש' && m.includes('ׂ')) out.push(SIN_DOT);
    return out;
  }
  function extent(l, marks) {
    const pts = (LETTERS[l] || []).flat().concat(dotsOf(l, marks));
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return { minX: Math.min(...xs) - PEN / 2, maxX: Math.max(...xs) + PEN / 2, minY: Math.min(...ys) - PEN / 2, maxY: Math.max(...ys) + PEN / 2 };
  }
  /* Catmull-Rom through the points, about `step` apart (canvas pixels). */
  function smooth(p, step) {
    const out = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const p0 = p[Math.max(0, i - 1)], p1 = p[i], p2 = p[i + 1], p3 = p[Math.min(p.length - 1, i + 2)];
      const n = Math.max(2, Math.ceil(dist(p1, p2) / step));
      for (let k = 1; k <= n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        out.push({
          x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
        });
      }
    }
    return out;
  }

  /* Place a word on a W x H canvas: right to left, every letter in its own space with a gap between, as big as fits.
     Returns { u: pixels per unit, pen, letters: [{ l, marks, box, strokes: [[{x,y}...]], dots: [{x,y,r}] }] } in reading order. */
  function layout(word, W, H, opts) {
    const o = opts || {}, parts = Array.isArray(word) ? word : marksOf(word);
    const ex = parts.map(p => extent(p.l, p.marks)).map((e, i) => LETTERS[parts[i].l] ? e : { minX: 0, maxX: 4, minY: 0, maxY: 10 });
    const minY = Math.min(0, ...ex.map(e => e.minY)), maxY = Math.max(10, ...ex.map(e => e.maxY));
    const widthU = ex.reduce((t, e) => t + (e.maxX - e.minX), 0) + GAP * Math.max(0, parts.length - 1) + 2 * ROOM;
    const heightU = (maxY - minY) + 2 * ROOM;
    const u = Math.min(W / widthU, H / heightU, o.maxU || H / 13);
    const top = (H - heightU * u) / 2 + ROOM * u - minY * u;   // canvas y of the top line (y 0)
    let x = (W + (widthU - 2 * ROOM) * u) / 2;                   // right edge of the first letter
    const letters = parts.map((p, i) => {
      const e = ex[i], w = (e.maxX - e.minX) * u, left = x - w; x = left - GAP * u;
      const at = ([a, b]) => ({ x: left + (a - e.minX) * u, y: top + b * u });
      return {
        l: p.l, marks: p.marks, box: { left, right: left + w, top: top + e.minY * u, bottom: top + e.maxY * u },
        strokes: (LETTERS[p.l] || []).map(s => smooth(s.map(at), Math.max(2, u * 0.25))),
        dots: dotsOf(p.l, p.marks).map(d => Object.assign(at(d), { r: u * 0.62 })),
      };
    });
    return { u, pen: PEN * u, top, base: top + 10 * u, letters };
  }

  /* The guide for one placed letter: an arrow that runs right along every stroke (on its centre-line, so it always
     follows the letter), and a number right on each stroke's start, so a boy who starts on the number is on the line
     (it used to sit beside the line, where starting on it was refused: owner 2026-12-23). Two strokes that start together: the second number moves along its own line. The dots (dagesh, shin / sin dot) are shown
     but are not strokes: no number, nothing to trace. `off`: how far the numbers sit from the line. */
  function guide(letter, off) {
    const b = letter.box, cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2, badges = [];
    const free = (p, near) => badges.every(q => dist(q, p) >= near);
    const place = path => { const q = path.slice(0, Math.max(1, Math.ceil(path.length * 0.4))).find(p => free(p, off * 1.5)) || path[0]; badges.push(q); return { x: q.x, y: q.y }; };
    const strokes = letter.strokes.map((path, i) => {
      const lens = [0]; for (let k = 1; k < path.length; k++) lens.push(lens[k - 1] + dist(path[k - 1], path[k]));
      const total = lens[lens.length - 1] || 1;
      const norm = k => { const a = path[Math.max(0, k - 2)], c = path[Math.min(path.length - 1, k + 2)], dx = c.x - a.x, dy = c.y - a.y, L = Math.hypot(dx, dy) || 1; return { x: -dy / L, y: dx / L }; };
      let side = 0; path.forEach((q, k) => { const n = norm(k); side += dist({ x: q.x + n.x * off, y: q.y + n.y * off }, { x: cx, y: cy }) - dist({ x: q.x - n.x * off, y: q.y - n.y * off }, { x: cx, y: cy }); });
      const sg = side >= 0 ? 1 : -1, a0 = 0.04, a1 = 0.9;
      const arrow = path.filter((q, k) => { const t = lens[k] / total; return t >= a0 && t <= a1; }).map(q => ({ x: q.x, y: q.y }));   // on the line itself
      if (arrow.length < 2) arrow.splice(0, arrow.length, { x: path[0].x, y: path[0].y }, { x: path[path.length - 1].x, y: path[path.length - 1].y });
      const tip = arrow[arrow.length - 1], back = arrow[Math.max(0, arrow.length - 4)], L = dist(back, tip) || 1;
      return { n: i + 1, path, arrow, head: { x: tip.x, y: tip.y, ux: (tip.x - back.x) / L, uy: (tip.y - back.y) / L }, badge: place(path) };
    });
    const dots = letter.dots.map(d => ({ x: d.x, y: d.y, r: d.r }));   // shown, never numbered or traced
    return { strokes, dots };
  }

  /* Did this pen stroke follow the guide stroke closely, from its start, in its direction, staying on it?
     path: the guide's points; pen: his points (in order); tol: how far off he may be (pixels).
     Returns { ok, start, reach (0..1 of the stroke followed in order), near (share of his points on the stroke) }. */
  function follow(path, pen, tol) {
    if (!path.length || !pen.length) return { ok: false, start: false, reach: 0, near: 0 };
    const pts = []; for (let i = 0; i < pen.length; i++) {   // fill in gaps between his points
      const a = pen[i]; pts.push(a); const b = pen[i + 1]; if (!b) break;
      const n = Math.floor(dist(a, b) / (tol / 3)); for (let k = 1; k < n; k++) pts.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n });
    }
    // he may start a little before or beside the number, or a little way along the line (its first fifth)
    const start = dist(pts[0], path[0]) <= tol * 2 || path.slice(0, Math.ceil(path.length * 0.2)).some(q => dist(pts[0], q) <= tol * 1.4);
    let step = 1; if (path.length > 1) { let t = 0; for (let k = 1; k < path.length; k++) t += dist(path[k - 1], path[k]); step = t / (path.length - 1) || 1; }
    const jump = Math.max(3, Math.ceil((tol * 2.2) / step));
    let k = 0, near = 0;
    pts.forEach(p => {
      let onIt = false;
      for (let j = Math.max(0, k - 2); j < path.length; j++) { if (dist(p, path[j]) <= tol * 1.25) { onIt = true; break; } if (j > k + 4 * jump) break; }
      if (!onIt) onIt = path.some(q => dist(p, q) <= tol * 1.25);
      if (onIt) near++;
      for (let j = Math.min(path.length - 1, k + jump); j >= k; j--) if (dist(p, path[j]) <= tol) { k = j; break; }   // only forward along the stroke
    });
    const reach = (k + 1) / path.length, nearShare = near / pts.length;
    return { ok: start && reach >= 0.85 && nearShare >= 0.8, start, reach, near: nearShare };
  }
  /* A tap on a dot: some point of his pen close to it. */
  const tapped = (dot, pen, tol) => pen.some(p => dist(p, dot) <= dot.r + tol * 0.6) && pen.length > 0;

  return { LETTERS, DAGESH, SHIN_DOT, SIN_DOT, PEN, GAP, marksOf, dotsOf, extent, layout, guide, follow, tapped, smooth };
});
