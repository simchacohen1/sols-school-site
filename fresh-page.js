/* Keeps an open page from running an old copy of itself.
   Browsers and school networks may keep a page's HTML for several minutes (and a tab can stay open all day), so a
   student could keep seeing the previous version after a new one is published. When the page loads, when the tab comes
   back into view, and every few minutes, this asks the server for the page's current HTML (never from cache) and
   compares the versioned script and style addresses (the "?v=" parts) with the ones this page is running.
   If they differ it reloads. It never reloads while a microphone is on (the Chayus Meter): it shows a button instead.
   It sends nothing about the student: one plain request for the same page address. */
/* Why this compares as a set: other scripts add their own versioned scripts to the running page after it loads (the
   Report a bug button, the Chanukah backdrop, the teacher controls, the lock check). A freshly downloaded copy of the
   HTML never has those, so comparing the two lists whole always said "different" and the page reloaded, then showed the
   "new version" bar forever. Only an address that the NEW HTML has and this page is not running means a real update. */
function freshPageIsOutdated(running, published) {
  const have = new Set(running);
  return published.some(url => !have.has(url));
}
if (typeof module !== 'undefined' && module.exports) module.exports = { freshPageIsOutdated };
(function () {
  'use strict';
  if (typeof window === 'undefined') return;
  if (window.__freshPageStarted) return;
  window.__freshPageStarted = true;
  const EVERY_MS = 2 * 60 * 1000;      // a tab left open all day is at most this far behind
  const BUSY_RETRY_MS = 20 * 1000;
  const KEY = 'freshPageReloadedFor';
  const versionedUrls = doc => Array.from(doc.querySelectorAll('script[src], link[rel="stylesheet"][href]'))
    .map(el => el.getAttribute('src') || el.getAttribute('href'))
    .filter(url => /[?&]v=/.test(url) && !/^https?:/i.test(url));
  const mine = versionedUrls(document);
  let checking = false;
  // Game pages (data-once): look only when the page opens. A boy who already started playing is never reloaded; his browser just gets the new
  // files, so the next page he opens is up to date without Ctrl+F5.
  const me = document.currentScript;
  const once = !!(me && me.getAttribute && me.getAttribute('data-once'));
  const openedAt = Date.now(), ONCE_RELOAD_MS = 8000;
  let touched = false;
  if (once) ['pointerdown', 'keydown'].forEach(type => window.addEventListener(type, () => { touched = true; }, { capture: true, once: true }));
  // Past the browser's saved copies, also for scripts without a version number.
  const absolute = doc => Array.from(doc.querySelectorAll('script[src], link[rel="stylesheet"][href]')).map(el => new URL(el.getAttribute('src') || el.getAttribute('href'), location.href).href);

  function busy() { try { return (typeof window.__chayusMicOn === 'function' && window.__chayusMicOn()) || !!(window.B3UnsavedWork && window.B3UnsavedWork.busy()); } catch (_) { return false; } }
  function banner() {
    if (document.getElementById('freshPageBanner')) return;
    const bar = document.createElement('div');
    bar.id = 'freshPageBanner'; bar.setAttribute('role', 'status'); bar.setAttribute('data-bug-avoid', '1'); // the Report a bug button keeps clear of this bar
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap;padding:12px;background:#0b5cad;color:#fff;font:700 15px Arial,sans-serif';
    const text = document.createElement('span'); text.textContent = 'A new version of this page is ready.';
    const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Update now';
    button.style.cssText = 'padding:8px 14px;border:0;border-radius:9px;background:#fff;color:#0b5cad;font-weight:900;cursor:pointer';
    button.onclick = () => location.reload();
    bar.append(text, button); document.body.append(bar);
  }
  async function check() {
    if (checking || document.hidden || !navigator.onLine) return;
    checking = true;
    try {
      const response = await fetch(location.pathname + '?fresh=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) return;
      const page = new DOMParser().parseFromString(await response.text(), 'text/html');
      const published = versionedUrls(page);
      if (!freshPageIsOutdated(mine, published)) return;
      if (window.B3SlowLoad && window.B3SlowLoad.refreshFiles) await window.B3SlowLoad.refreshFiles(absolute(page));
      if (once && (touched || Date.now() - openedAt > ONCE_RELOAD_MS)) return;
      const fresh = published.sort().join('\n');
      if (busy()) { banner(); setTimeout(check, BUSY_RETRY_MS); return; } // mic on: wait, then update as soon as it is off (not after another 5 minutes)
      let already = null;
      try { already = sessionStorage.getItem(KEY); } catch (_) { /* optional */ }
      if (already === fresh) { if (!once) banner(); return; } // reloaded once and still different: do not loop
      try { sessionStorage.setItem(KEY, fresh); } catch (_) { /* optional */ }
      location.reload();
    } catch (_) { /* offline or blocked: try again later */ } finally { checking = false; }
  }
  setTimeout(check, once ? 300 : 1500);
  if (once) return;
  setInterval(check, EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  if (window.addEventListener) window.addEventListener('pageshow', () => check());
  if (window.addEventListener) window.addEventListener('online', () => check());
  if (window.addEventListener) window.addEventListener('focus', () => check());
})();
