const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const P = require('../class-pointer-prototype/pdf-core.js');
const read = f => fs.readFileSync(__dirname + '/../class-pointer-prototype/' + f, 'utf8');
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, (msg || '') + ' ' + a + ' vs ' + b);

// Live bug 3 Dec: a boy drew on the right third of his screen and it landed off the edge of the teacher's board; half of his screen
// filled the teacher's whole board. The picture a boy gets must be exactly the visible board, so his screen is the board scaled to fit
// and one point on his screen is the same point on the teacher's board.

test('a board smaller than the lesson window: the boys’ picture is exactly the board (no grey around it)', () => {
  // Window 1200x700, whiteboard 600x420 centred in it, not scrolled.
  assert.deepEqual(P.sharedSize(1200, 700, 600, 420, 0, 0), { vw: 600, vh: 420 });
  // A whiteboard that is taller than wide in a wide window.
  assert.deepEqual(P.sharedSize(1366, 600, 400, 600, 0, 0), { vw: 400, vh: 600 });
});

test('a board bigger than the window (zoomed in) still shows the window part, and the end of a document shows only what is left', () => {
  assert.deepEqual(P.sharedSize(1000, 600, 3000, 9000, 500, 2000), { vw: 1000, vh: 600 });
  assert.deepEqual(P.sharedSize(1000, 600, 3000, 9000, 2000, 8700), { vw: 1000, vh: 300 }, 'bottom of the document: only 300 px of it is left');
  assert.deepEqual(P.sharedSize(1000, 600, 3000, 9000, 2400, 0), { vw: 600, vh: 600 }, 'scrolled past the right end: only the 600 px that are left');
});

test('the regression: a point on the right third of the boy’s screen is on the board, in the same place', () => {
  const view = P.sharedSize(1200, 700, 600, 420, 0, 0);          // the board is half as wide as the window
  const onBoard = P.pictureToBoard({ x: 0.9, y: 0.5 }, view, 600, 420, 0, 0);
  near(onBoard.x, 0.9, 'x'); near(onBoard.y, 0.5, 'y');            // before: 0.9 -> 1.8 (off the board, pinned to the edge)
  const corner = P.pictureToBoard({ x: 1, y: 1 }, view, 600, 420, 0, 0);
  near(corner.x, 1, 'right edge'); near(corner.y, 1, 'bottom edge');
  const half = P.pictureToBoard({ x: 0.5, y: 0.5 }, view, 600, 420, 0, 0);
  near(half.x, 0.5, 'half the screen is half the board, not all of it');
});

test('a boy’s screen of any shape or browser zoom: the board is scaled to fit, same shape, centred; his clicks land on the same board point', () => {
  const view = P.sharedSize(1200, 700, 600, 420, 0, 0);          // picture 600x420 (aspect 1.4286)
  for (const [sw, sh] of [[1366, 768], [1024, 600], [800, 450], [683, 384] /* 200% browser zoom of 1366 */, [390, 700] /* phone */, [2560, 1080]]) {
    const fit = P.fitPicture(view.vw, view.vh, sw, sh);
    near(fit.width / fit.height, view.vw / view.vh, 'same aspect ratio at ' + sw + 'x' + sh);
    assert.ok(fit.left >= -1e-9 && fit.top >= -1e-9 && fit.left + fit.width <= sw + 1e-9 && fit.top + fit.height <= sh + 1e-9, 'fits inside his screen at ' + sw + 'x' + sh);
    assert.ok(fit.left < 1e-9 || fit.top < 1e-9, 'touches the screen edge on one side (as large as possible)');
    // He clicks the picture's top-left, centre and bottom-right.
    for (const [fx, fy] of [[0, 0], [0.5, 0.5], [1, 1], [0.9, 0.2], [0.1, 0.8]]) {
      const clickX = fit.left + fx * fit.width, clickY = fit.top + fy * fit.height;
      const fraction = { x: (clickX - fit.left) / fit.width, y: (clickY - fit.top) / fit.height };
      const board = P.pictureToBoard(fraction, view, 600, 420, 0, 0);
      near(board.x, fx); near(board.y, fy);
    }
  }
});

test('the conversion round-trips at any zoom and scroll', () => {
  for (const [vw, vh, W, H, sl, st] of [[1200, 700, 600, 420, 0, 0], [1000, 600, 3000, 9000, 500, 2000], [800, 450, 1600, 900, 300, 100], [1366, 768, 1366, 6000, 0, 4000]]) {
    const view = P.sharedSize(vw, vh, W, H, sl, st);
    for (const p of [{ x: 0, y: 0 }, { x: 0.25, y: 0.75 }, { x: 1, y: 1 }, { x: 0.6, y: 0.1 }]) {
      const back = P.boardToPicture(P.pictureToBoard(p, view, W, H, sl, st), view, W, H, sl, st);
      near(back.x, p.x); near(back.y, p.y);
    }
  }
});

test('the real teacher code uses these helpers for BOTH pictures (PDF and whiteboard) and for the conversion in both directions', () => {
  const mode = read('pdf-mode.js');
  assert.match(mode, /function sharedSize\(\)\{return P\.sharedSize\(scroller\.clientWidth,scroller\.clientHeight,W,H,scroller\.scrollLeft,scroller\.scrollTop\)\}/);
  assert.match(mode, /function paintBoardPresentation\(canvas\)\{\s*if\(!isBoardOpen\(\)\|\|!W\|\|!H\)return;\s*const view=sharedSize\(\),width=view\.vw,height=view\.vh;/);
  assert.match(mode, /function paintPdfPresentation\(canvas\)\{[\s\S]*?const view=sharedSize\(\),vw=view\.vw,vh=view\.vh;/);
  assert.match(mode, /toDocument\?P\.pictureToBoard\(point,view,W,H,scroller\.scrollLeft,scroller\.scrollTop\):P\.boardToPicture\(point,view,W,H,scroller\.scrollLeft,scroller\.scrollTop\)/);
  assert.match(mode, /function activityTextScale\(\)\{const vw=sharedSize\(\)\.vw;/);
  // The boy's page fits the picture inside his own window with the same shape (letterboxed) and re-fits when anything changes size.
  const share = read('activity-share.js');
  assert.match(share, /const scale=Math\.min\(rect\.width\/width,rect\.height\/height\),w=width\*scale,h=height\*scale;/);
  assert.match(share, /lessonVideo\.addEventListener\('resize',renderLessonMarks\)/);
});
