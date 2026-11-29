/* Shorashim tracing helpers: pure maths (no DOM) so they can be tested.

   1. fitWord():  size and place a word so every letter fits fully inside the canvas, with room above and below.
   2. STROKES / arrowsFor(): the writing direction and order of each letter, shown as short numbered arrows.

   STROKES are in a unit box around each letter's real ink: x 0 = left edge, 1 = right edge; y 0 = top, 1 = bottom.
   Each stroke is a list of points in the order it is written (Hebrew: horizontals run right to left, verticals run
   top to bottom). They are guides only, so to correct one letter just edit its line here. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimTraceStrokes = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const STROKES = {
    'א': [[[.88, .05], [.12, .95]], [[.15, .08], [.4, .42]], [[.92, .55], [.8, .95]]],
    'ב': [[[.9, .1], [.1, .1], [.1, .9], [.95, .9]]],
    'ג': [[[.9, .1], [.3, .1], [.3, .9]]],
    'ד': [[[.92, .1], [.1, .1]], [[.75, .1], [.75, .95]]],
    'ה': [[[.92, .1], [.1, .1]], [[.75, .1], [.75, .95]], [[.1, .4], [.1, .95]]],
    'ו': [[[.5, .05], [.5, .95]]],
    'ז': [[[.9, .1], [.1, .1]], [[.5, .1], [.5, .95]]],
    'ח': [[[.92, .1], [.08, .1]], [[.85, .1], [.85, .95]], [[.15, .1], [.15, .95]]],
    'ט': [[[.15, .1], [.15, .9], [.9, .9], [.9, .35], [.55, .35]]],
    'י': [[[.8, .1], [.3, .55]]],
    'כ': [[[.9, .1], [.15, .1], [.3, .5], [.15, .9], [.9, .9]]],
    'ך': [[[.88, .1], [.2, .1], [.2, .95]]],
    'ל': [[[.3, .04], [.6, .45], [.25, .95]]],
    'מ': [[[.9, .1], [.15, .1], [.15, .95]], [[.5, .45], [.9, .45], [.9, .95]]],
    'ם': [[[.9, .1], [.1, .1], [.1, .9], [.9, .9], [.9, .1]]],
    'נ': [[[.85, .1], [.15, .1], [.15, .9], [.9, .9]]],
    'ן': [[[.5, .05], [.5, .95]]],
    'ס': [[[.8, .15], [.2, .15], [.1, .5], [.2, .85], [.85, .85], [.9, .5], [.8, .15]]],
    'ע': [[[.15, .1], [.4, .55], [.15, .95]], [[.9, .1], [.7, .5], [.15, .95]]],
    'פ': [[[.88, .1], [.15, .1], [.15, .9], [.88, .9]], [[.7, .45], [.45, .6], [.7, .7]]],
    'ף': [[[.88, .1], [.15, .1], [.15, .95]], [[.8, .1], [.8, .5]]],
    'צ': [[[.15, .1], [.45, .55], [.15, .95]], [[.9, .1], [.9, .5], [.15, .95]]],
    'ץ': [[[.15, .1], [.4, .5]], [[.88, .1], [.88, .5], [.25, .95]]],
    'ק': [[[.92, .1], [.1, .1]], [[.85, .1], [.85, .5]], [[.12, .1], [.12, .95]]],
    'ר': [[[.92, .1], [.1, .1], [.1, .95]]],
    'ש': [[[.88, .1], [.78, .9]], [[.5, .1], [.5, .9]], [[.15, .1], [.15, .9], [.85, .9]]],
    'ת': [[[.92, .1], [.08, .1]], [[.85, .1], [.85, .95]], [[.15, .1], [.15, .95]]]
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

  /* Short numbered arrows for one letter. box = { left, top, right, bottom } in canvas pixels (the letter's ink).
     Returns [{ n, numbered, from:{x,y}, to:{x,y}, badge:{x,y} }] - the arrow starts where the stroke starts and
     points the way the first part of the stroke goes; numbers only when the letter has more than one stroke. */
  function arrowsFor(letter, box, maxLen) {
    const strokes = STROKES[letter]; if (!strokes) return [];
    const w = box.right - box.left, h = box.bottom - box.top, cap = maxLen || 44;
    return strokes.map((pts, i) => {
      const p = pts.map(([x, y]) => ({ x: box.left + x * w, y: box.top + y * h }));
      // The arrow follows the first straight piece of the stroke, never longer than cap.
      const first = dist(p[0], p[1]), len = first < 1 ? 0 : Math.min(cap, first * 0.6);
      const ux = first ? (p[1].x - p[0].x) / first : 0, uy = first ? (p[1].y - p[0].y) / first : 0;
      const to = { x: p[0].x + ux * len, y: p[0].y + uy * len };
      return { n: i + 1, numbered: strokes.length > 1, from: p[0], to, badge: { x: p[0].x - ux * 16, y: p[0].y - uy * 16 } };
    });
  }

  return { STROKES, fitWord, arrowsFor };
});
