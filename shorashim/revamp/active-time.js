/* Shorashim (new page): how long a boy really practised. Time counts only while the tab is in front of him AND he touched the page
   (mouse, keys, finger, pen) in the last 30 seconds, the same rule the older Shorashim page uses. A tab left open adds nothing.
   No timer: the time is worked out from the touches themselves, so a slowed-down background tab cannot change it. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimActive = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const IDLE_MS = 30000;

  function create(now) {
    now = now || (() => Date.now());
    let last = now(), mark = last, ms = 0, visible = true;   // last touch, counted up to, counted and not yet taken
    function settle() {
      const t = now(), end = visible ? Math.min(t, last + IDLE_MS) : mark;
      if (end > mark) ms += end - mark;
      mark = t;
    }
    return {
      touch() { settle(); last = now(); },
      setVisible(v) { settle(); visible = !!v; if (visible) last = now(); },
      /* whole seconds practised since the last take; the part of a second left over is kept for the next one */
      take() { settle(); const s = Math.floor(ms / 1000); ms -= s * 1000; return s; },
      reset() { settle(); ms = 0; last = now(); },
    };
  }

  function watch(clock, doc) {
    ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'touchmove', 'wheel'].forEach(ev => doc.addEventListener(ev, () => clock.touch(), { passive: true, capture: true }));
    doc.addEventListener('visibilitychange', () => clock.setVisible(!doc.hidden));
    clock.setVisible(!doc.hidden);
    return clock;
  }
  return { IDLE_MS, create, watch };
});
