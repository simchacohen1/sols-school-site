/* Shorashim tracing helpers: pure maths (no DOM) so they can be tested.

   1. fitWord():  size and place a word so every letter fits fully inside the canvas, with room above and below.
   2. STROKES / arrowsFor(): the writing direction and order of each letter, shown as short numbered arrows.

   STROKES are in a unit box around each letter's real ink: x 0 = left edge, 1 = right edge; y 0 = top, 1 = bottom.
   Each stroke is a list of points in the order it is written, smoothed into a curve (see strokePath). They are guides
   only, so to correct one letter just edit its line here. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimTraceStrokes = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /* Script (Ktav Yad) letters, matching the "Gveret Levin" handwriting font used for tracing. Written in tenths of the
     letter's ink box (x 0 = left, 10 = right; y 0 = top, 10 = bottom) so a stroke can be read straight off the glyph.
     Each stroke is the centre-line of the pen, in the order the pen moves; the pen starts at the blob end of the letter.
     Many script letters start at the top left and sweep right before turning down, so arrows do not always point left. */
  const T = strokes => strokes.map(st => st.map(([x, y]) => [x / 10, y / 10]));
  const STROKES = {
    'א': T([[[8.8,3.3],[7.6,3.8],[5.7,4.8],[4.7,6.5],[5.3,8],[6.2,8.4],[6.8,8.5]],[[4.5,1],[3.4,3.2],[2,6.4],[0.9,9.2]]]),   // board: 1 the curve, 2 the line, top to bottom
    'ב': T([[[1.8,1.9],[3.9,1.3],[7.2,1.2],[8.8,2.8],[8.7,4.6],[7.3,6],[5.6,6.8],[3.6,6.1],[2.9,5.9],[1.4,8],[0.8,9]]]),
    'ג': T([[[4.4,0.9],[5.2,2.1],[4.2,3.9],[1.9,5.3],[1.2,7.2],[1.9,8.3],[3,9.1]],[[8.7,3.1],[7.5,3.2],[4.6,3.8]]]),   // board: 1 from the top, down the left and round to the bottom
    'ד': T([[[1.7,1.6],[4,1.1],[7.5,1],[8.9,2.6],[7.7,3.9],[4.7,5.4],[2.4,5.4],[1.1,5.6]],[[4.7,5.4],[5.7,7.6],[4.9,9]]]),
    'ה': T([[[1.7,2.1],[4.1,1.2],[7.5,1.4],[8.9,2.9],[8.7,5.3],[6.8,7.8],[5.3,9]],[[2.9,5.4],[2.4,6.9],[1,8.9]]]),
    'ו': T([[[7.8,1.1],[5.1,5],[1.5,9.2]]]),
    'ז': T([[[7.6,1],[5.6,2.5],[3.7,4.4]],[[4.7,3.9],[8.4,4.1],[8.9,5.8],[7.4,7.2],[5.1,8.4],[2.8,9.1],[0.7,9.2]]]),
    'ח': T([[[4.8,0.9],[5.4,2.7],[7.7,2.7],[8.7,3.8],[8.2,6],[6.6,8.3],[5.7,9.1]],[[3.1,3.7],[2,6.5],[0.8,8.6]]]),
    'ט': T([[[6.2,6.2],[6,6.9],[5,8.4],[3.8,9],[2.1,8.9],[1,5.9],[3.1,2.9],[6.6,1.2],[9.2,0.8]]]),   // board: from the inner end, round the bottom, up the tall side
    'י': T([[[6.8,1.6],[5,5],[2.6,8.3]]]),
    'כ': T([[[3.4,1.2],[6.1,1.3],[8.1,2.4],[8.8,4.4],[7.8,7],[5.1,8.8],[2.1,8.7],[1,8.1]]]),
    'ך': T([[[3.2,0.7],[5.6,0.7],[8.3,1.8],[8,3.8],[5.8,5.9],[3.2,8],[1.1,9.5]]]),
    'ל': T([[[9.2,1.2],[7.6,0.6],[5.4,1.3],[3.8,3.4],[2.8,6.4],[1.7,8.4],[1.2,9]]]),
    'מ': T([[[8.9,1.1],[6.9,5],[5,8.6],[4.7,6.4],[4.3,3.8],[3.8,3.2],[3.2,4.6],[2.2,6.8],[0.9,9.1]]]),
    'ם': T([[[3.4,3],[4.6,1.8],[6.6,1.1],[8.5,2.2],[9,4],[8.2,6],[6.5,6.7],[4.8,5.8],[3,4.1]],[[3,4.1],[1.8,6.7],[0.9,9.1]]]),   // board: 1 the round part clockwise, 2 the leg down
    'נ': T([[[9.2,0.8],[8.5,3],[7.1,6.3],[4.7,8.6],[2.1,9.2],[0.4,9]]]),
    'ן': T([[[8.8,0.6],[5.3,5],[1,9.5]]]),
    'ס': T([[[6.3,1.1],[8.2,1.8],[8.7,4],[7.7,6.5],[6,8.4],[4,8.9],[1.5,7.5],[1.5,4.3],[3.7,2.3],[6.4,1.1]]]),   // board: clockwise, down the right side
    'ע': T([[[3.9,0.9],[4.7,2.5],[3.1,4.4],[1.3,6.2],[1.5,8.6],[3.4,9.3],[5.5,8.1],[5.8,5.6],[5.3,3.6],[7.6,3],[9,3]]]),   // board: one stroke, down the left arm, round, up and out to the right
    'פ': T([[[2.1,2],[3.8,1.1],[7.5,1.1],[9,3.5],[8.4,5.9],[6.5,7.9],[4.4,8.9],[2,8.8],[0.9,6.8],[2,5.2],[3.6,4.4],[4.9,5.2],[5,5.7],[5.9,8.3],[4.4,8.8],[3.7,6.9],[4.3,6.4],[4.4,6.3]]]),
    'ף': T([[[0.8,5.5],[1.2,5],[2.6,4.1],[4.5,3.5],[5.1,3],[6.2,1.2],[7.6,0.7],[9,0.9],[9,2.1]],[[4.2,4.4],[3.6,6.5],[2.5,8.6],[2.3,9]]]),   // board: over the top clockwise, then the stem down
    'צ': T([[[3.1,1.4],[6.8,1],[8.9,2.5],[7.9,3.7],[5.8,4.8],[4.4,4.9],[7.1,5.3],[7.9,7],[7,8.1],[5.3,8.8],[2.5,9.1],[0.9,8.8]]]),
    'ץ': T([[[1.4,0.6],[1.9,2.6],[3.1,3.2]],[[9.1,1.7],[8.6,0.6],[6.4,0.8],[4.4,3],[3.8,3.6],[3.2,5.5],[2.6,7.5],[1.4,8.9],[1.3,9.1]]]),   // like tzadi: start at the top left, then the long stroke down
    'ק': T([[[4,1.1],[6.5,0.7],[8.7,1.6],[8.8,3.4],[7.6,4.9],[6.5,5.6]],[[4.2,3.4],[2.6,6.4],[0.9,9.1]]]),
    'ר': T([[[1.5,1.6],[4,1.1],[6.8,1.5],[8.4,3.5],[7.8,6.2],[5.9,8.3],[4.3,9.2]]]),
    'ש': T([[[8.8,2.7],[8.1,6.1],[7.3,7.4],[5.6,8.9],[3.8,9.1],[2.3,8.3],[1.7,7.3],[2,5.3],[2.9,3.5],[4.5,2.1],[6.5,1.1],[8.5,0.9],[8.9,2.3],[7.5,4],[5.3,5.5],[3.1,6.5],[1.9,6.8]]]),   // board: one stroke like a written e, then the dot
    'ת': T([[[7.4,0.9],[8.6,1.5],[9.2,3.3],[9.2,5]],[[6.9,1.6],[6.8,2.9],[6.1,5.5],[4.9,7.9],[2.5,9.2],[0.9,9.3]]]),
  };

  /* Size and place a word. ref = what measureText said at refSize for the whole word:
     { width, ascent, descent } (width includes the gaps between letters).
     Returns { size, baseline }: the word is centred, the tallest letter's top and the lowest letter's bottom
     both stay at least marginY from the canvas edge, and the sides at least marginX. */
  function fitWord(ref, refSize, W, H, marginX, marginY) {
    const availW = Math.max(1, W - 2 * marginX), availH = Math.max(1, H - 2 * marginY);
    const height = Math.max(1, ref.ascent + ref.descent);
    const ratio = Math.min(availW / Math.max(1, ref.width), availH / height);
    const size = Math.max(10, Math.floor(refSize * Math.min(1, ratio)));
    const k = size / refSize, asc = ref.ascent * k, desc = ref.descent * k;
    const top = (H - (asc + desc)) / 2;
    return { size, baseline: Math.round(top + asc), width: ref.width * k, ascent: asc, descent: desc };
  }

  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

  /* Smooth a stroke's points into an even curve (Catmull-Rom through every point). Returns canvas-pixel points about
     `step` apart; with maxLen, stops once that much length has been drawn. */
  function smoothPath(p, step, maxLen) {
    const out = [p[0]]; let acc = 0;
    for (let i = 0; i < p.length - 1; i++) {
      const p0 = p[Math.max(0, i - 1)], p1 = p[i], p2 = p[i + 1], p3 = p[Math.min(p.length - 1, i + 2)];
      const n = Math.max(2, Math.ceil(dist(p1, p2) / step));
      for (let k = 1; k <= n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        const q = {
          x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
        };
        acc += dist(out[out.length - 1], q); out.push(q);
        if (maxLen && acc >= maxLen) return out;
      }
    }
    return out;
  }
  const toPixels = (pts, box) => { const w = box.right - box.left, h = box.bottom - box.top; return pts.map(([x, y]) => ({ x: box.left + x * w, y: box.top + y * h })); };

  /* The whole smoothed path of every stroke of a letter, in canvas pixels (used by the tests and the check page). */
  function strokePath(letter, box) {
    const strokes = STROKES[letter]; if (!strokes) return [];
    return strokes.map(pts => smoothPath(toPixels(pts, box), 3));
  }

  /* Short numbered arrows for one letter. box = { left, top, right, bottom } in canvas pixels (the letter's ink).
     Returns [{ n, numbered, from:{x,y}, to:{x,y}, path:[{x,y}...], badge:{x,y} }] - the arrow starts where the stroke
     starts and follows the curve of the first part of the stroke (never longer than maxLen along it); the head sits at
     `to`, pointing along the last bit of the path. Numbers only when the letter has more than one stroke. */
  function arrowsFor(letter, box, maxLen) {
    const strokes = STROKES[letter]; if (!strokes) return [];
    const cap = maxLen || 44;
    const list = strokes.map((pts, i) => {
      const p = toPixels(pts, box), whole = smoothPath(p, 2);
      const total = whole.reduce((a, q, k) => k ? a + dist(whole[k - 1], q) : 0, 0);
      const path = smoothPath(p, 2, Math.min(cap, total * 0.55));
      const from = path[0], to = path[path.length - 1];
      // Direction at the start: the number badge sits just behind the first point.
      const ref = path[Math.min(path.length - 1, 4)], d = dist(from, ref) || 1;
      return { n: i + 1, numbered: strokes.length > 1, from, to, path, dir: { x: (ref.x - from.x) / d, y: (ref.y - from.y) / d }, badge: null };
    });
    // Put each badge behind its arrow's start, but swing it aside when another arrow or badge is in the way
    // (the strokes of a letter often start close together).
    const placed = [];
    list.forEach(a => {
      let best = null, bestScore = -1;
      for (const deg of [0, 55, -55, 110, -110, 160, -160, 180]) {
        const r = deg * Math.PI / 180, bx = -a.dir.x, by = -a.dir.y;
        const pos = { x: a.from.x + (bx * Math.cos(r) - by * Math.sin(r)) * 20, y: a.from.y + (bx * Math.sin(r) + by * Math.cos(r)) * 20 };
        let score = 99;
        list.forEach(o => { if (o !== a) { score = Math.min(score, dist(pos, o.from) * 0.8); o.path.forEach(q => { score = Math.min(score, dist(pos, q) + 6); }); } });
        placed.forEach(q => { score = Math.min(score, dist(pos, q) * 0.8); });
        if (score >= 26) { best = pos; break; }
        if (score > bestScore) { best = pos; bestScore = score; }
      }
      a.badge = best; placed.push(best); delete a.dir;
    });
    return list;
  }

  /* The dots that are written last, as on the board: the dagesh in בּ כּ פּ תּ and the shin / sin dot. In the same tenths of the
     letter box as STROKES (a shin / sin dot sits above the letter). */
  const DAGESH = { 'ב': [5.4, 4.0], 'כ': [5.0, 5.0], 'פ': [5.4, 3.2], 'ת': [7.9, 3.6] };
  function dotsFor(letter, marks, box) {
    const m = String(marks || ''), out = [], w = box.right - box.left, h = box.bottom - box.top;
    const at = ([x, y]) => ({ x: box.left + x / 10 * w, y: box.top + y / 10 * h, r: Math.max(7, h * 0.07) });
    if (m.includes('\u05BC') && DAGESH[letter]) out.push(at(DAGESH[letter]));
    if (letter === 'ש' && m.includes('\u05C1')) out.push(at([9.3, -1.1]));   // shin dot, over the right
    if (letter === 'ש' && m.includes('\u05C2')) out.push(at([1.0, -1.1]));   // sin dot, over the left
    return out;
  }

  /* The full stroke guide for one letter, drawn like the board: every stroke gets a curved arrow running beside it (on the
     outside of the letter) in the writing direction, and a small number at its start. Dots come last with their own number.
     Returns { strokes: [{ n, path, arrow, head:{x,y,ux,uy}, badge }], dots: [{ n, x, y, r, badge }] }. */
  function guideFor(letter, box, opts) {
    const o = opts || {}, off = o.offset || 16, strokes = STROKES[letter] || [];
    const cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2, badges = [];
    const free = (p, near) => badges.every(b => dist(b, p) >= near);
    const place = (p, dx, dy, near) => { let q = p; for (let k = 0; k < 6 && !free(q, near); k++) q = { x: q.x + dx * 12, y: q.y + dy * 12 }; badges.push(q); return q; };
    const list = strokes.map((pts, i) => {
      const path = smoothPath(toPixels(pts, box), 3);
      const lens = [0]; for (let k = 1; k < path.length; k++) lens.push(lens[k - 1] + dist(path[k - 1], path[k]));
      const total = lens[lens.length - 1] || 1;
      const norm = k => { const a = path[Math.max(0, k - 2)], b = path[Math.min(path.length - 1, k + 2)], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1; return { x: -dy / L, y: dx / L }; };
      // which side is the outside of the letter: the side farther from the letter's middle
      let side = 0; path.forEach((q, k) => { const n = norm(k); side += dist({ x: q.x + n.x * off, y: q.y + n.y * off }, { x: cx, y: cy }) - dist({ x: q.x - n.x * off, y: q.y - n.y * off }, { x: cx, y: cy }); });
      const sgn = side >= 0 ? 1 : -1, a0 = total < 60 ? 0 : 0.1, a1 = total < 60 ? 1 : 0.9;
      const arrow = []; path.forEach((q, k) => { const t = lens[k] / total; if (t >= a0 && t <= a1) { const n = norm(k); arrow.push({ x: q.x + n.x * off * sgn, y: q.y + n.y * off * sgn }); } });
      if (arrow.length < 2) { const n = norm(0); arrow.splice(0, arrow.length, { x: path[0].x + n.x * off * sgn, y: path[0].y + n.y * off * sgn }, { x: path[path.length - 1].x + n.x * off * sgn, y: path[path.length - 1].y + n.y * off * sgn }); }
      const tip = arrow[arrow.length - 1], back = arrow[Math.max(0, arrow.length - 4)], L = dist(back, tip) || 1;
      const n0 = norm(0), d0 = (() => { const b = path[Math.min(path.length - 1, 3)], L0 = dist(path[0], b) || 1; return { x: (b.x - path[0].x) / L0, y: (b.y - path[0].y) / L0 }; })();
      const start = { x: path[0].x + n0.x * (off + 13) * sgn - d0.x * 10, y: path[0].y + n0.y * (off + 13) * sgn - d0.y * 10 };
      return { n: i + 1, path, arrow, head: { x: tip.x, y: tip.y, ux: (tip.x - back.x) / L, uy: (tip.y - back.y) / L }, badge: place(start, n0.x * sgn, n0.y * sgn, 22) };
    });
    const dots = dotsFor(letter, o.marks, box).map((d, j) => ({ n: list.length + j + 1, x: d.x, y: d.y, r: d.r, badge: place({ x: d.x + d.r + 12, y: d.y - d.r - 6 }, 1, -0.3, 22) }));
    return { strokes: list, dots };
  }

  return { STROKES, DAGESH, fitWord, arrowsFor, strokePath, smoothPath, dotsFor, guideFor };
});
