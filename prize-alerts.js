/*
 * Prize Store purchase alerts for teachers.
 * Shows a red count on any link to the Prize Store (Teacher Home, Teacher Tools, ...)
 * and a pop-up when a boy buys one of this teacher's prizes while the teacher is on the site.
 * Reads only a small "pending purchases" list from the studentRewardsTeacher function.
 */
(function () {
  'use strict';
  if (window.self !== window.top || window.__b3PrizeAlerts) return;
  window.__b3PrizeAlerts = true;
  var API = 'https://us-central1-b3-games.cloudfunctions.net/studentRewardsTeacher';
  var STORE_URL = new URL('student-rewards/teacher.html?tab=Prize%20Store', new URL('./', (document.currentScript && document.currentScript.src) || location.href)).href;
  var POLL_MS = 60000, stopped = false, timer = null, busy = false, last = { count: 0, items: [], loaded: false };

  function auth() { try { return window.firebase && firebase.apps.length && firebase.auth(); } catch (e) { return null; } }
  function lsGet(k, session) { try { return (session ? sessionStorage : localStorage).getItem(k) || ''; } catch (e) { return ''; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function css() {
    if (document.getElementById('b3PrizeAlertCss')) return;
    var s = document.createElement('style'); s.id = 'b3PrizeAlertCss';
    s.textContent = '.b3-prize-badge{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 6px;margin-left:8px;border-radius:999px;background:#dc2626;color:#fff;font:800 12px/1 Arial,sans-serif;vertical-align:middle}' +
      '.b3-prize-badge[hidden]{display:none!important}' +
      '#b3PrizePop{position:fixed;left:16px;bottom:16px;z-index:100600;display:flex;flex-direction:column;gap:8px;max-width:min(360px,calc(100vw - 32px))}' +
      '#b3PrizePop .b3-prize-card{background:#fff;color:#1e293b;border-left:6px solid #dc2626;border-radius:12px;box-shadow:0 10px 30px #0f172a40;padding:12px 14px;font:600 14px Arial,sans-serif;display:grid;gap:6px}' +
      '#b3PrizePop .b3-prize-card b{font-size:15px}#b3PrizePop .b3-prize-row{display:flex;gap:8px;justify-content:flex-end}' +
      '#b3PrizePop a,#b3PrizePop button{border-radius:8px;padding:7px 12px;font:700 13px Arial,sans-serif;cursor:pointer;text-decoration:none;border:1px solid #cbd5e1;background:#fff;color:#1e293b}' +
      '#b3PrizePop a.go{background:#1d4ed8;border-color:#1d4ed8;color:#fff}';
    document.head.appendChild(s);
  }

  // A badge on every link that opens the Prize Store.
  function paintBadges(count) {
    // Teacher Home counts per class (shared/teacher-home-waiting.js): no second badge with every class added together.
    if (window.B3TeacherHomeWaiting) return;
    css();
    var links = document.querySelectorAll('a[href*="student-rewards/teacher.html"],[data-prize-badge-host]');
    // The Prize Store page has its own count in its menu; the pop-up's Review button never gets one, and neither does the
    // Teacher Home Approvals list, which shows its own "· n" count.
    var onStorePage = /student-rewards\/teacher\.html/.test(location.pathname);
    Array.prototype.forEach.call(links, function (a) {
      if (a.closest('#b3PrizePop') || a.closest('#approvalsModal') || (onStorePage && !a.hasAttribute('data-prize-badge-host'))) return;
      var b = a.querySelector(':scope > .b3-prize-badge');
      if (!b) { b = document.createElement('span'); b.className = 'b3-prize-badge'; b.setAttribute('role', 'status'); a.appendChild(b); }
      // Write only when a value really changed: every write is a page change that wakes the observer below,
      // so rewriting the same text made this badge repaint itself over and over (about 30 times a second).
      var text = count > 99 ? '99+' : String(count), label = count + ' prize' + (count === 1 ? '' : 's') + ' waiting for you';
      var hide = !count;
      if (b.hidden !== hide) b.hidden = hide;
      if (b.textContent !== text) b.textContent = text;
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
    });
  }

  function pop(items) {
    css();
    var box = document.getElementById('b3PrizePop');
    if (!box) { box = document.createElement('div'); box.id = 'b3PrizePop'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    items.slice(0, 3).forEach(function (it) {
      var card = document.createElement('div'); card.className = 'b3-prize-card';
      var t = document.createElement('b'); t.textContent = '🎁 New prize purchase';
      var p = document.createElement('span'); p.textContent = (it.studentName || 'A student') + ' bought ' + it.rewardName + ' (' + it.cost + ' ★). Approve or decline it.';
      var row = document.createElement('div'); row.className = 'b3-prize-row';
      var close = document.createElement('button'); close.type = 'button'; close.textContent = 'Later';
      var go = document.createElement('a'); go.className = 'go'; go.href = STORE_URL; go.textContent = 'Review';
      close.onclick = function () { card.remove(); };
      row.append(close, go); card.append(t, p, row); box.appendChild(card);
    });
    if (items.length > 3) { var more = document.createElement('div'); more.className = 'b3-prize-card'; more.textContent = '+' + (items.length - 3) + ' more waiting.'; box.appendChild(more); }
  }

  async function check() {
    var a = auth(), u = a && a.currentUser;
    if (stopped || busy || !u || document.hidden) return;
    // A teacher without Student Rewards was already told no this session: do not ask again on every page.
    if (lsGet('b3PrizeAlertsOff:' + u.uid, true)) { stopped = true; return; }
    busy = true;
    try {
      var token = await u.getIdToken();
      var res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'pending' }) });
      if (res.status === 401 || res.status === 403) { stopped = true; try { sessionStorage.setItem('b3PrizeAlertsOff:' + u.uid, '1'); } catch (e) {} return; } // not a Student Rewards teacher: stay quiet
      if (!res.ok) return;
      var data = await res.json();
      last = { count: Number(data.count) || 0, items: data.items || [], loaded: true };
      paintBadges(last.count);
      window.dispatchEvent(new CustomEvent('b3-prize-pending', { detail: last }));
      var key = 'b3PrizeSeen:' + u.uid, seen = Number(lsGet(key)) || 0;
      if (!seen) { lsSet(key, String(Date.now())); seen = Date.now(); }
      var fresh = last.items.filter(function (it) { return it.at > seen; });
      if (fresh.length) {
        // Another tab may have shown these already: claim them first.
        lsSet(key, String(Math.max.apply(null, fresh.map(function (it) { return it.at; }))));
        pop(fresh);
      }
    } catch (e) { /* offline or signed out: try again next time */ }
    finally { busy = false; }
  }

  // Pages build their tool links after load: paint the badge again when links appear.
  var paintQueued = false;
  if (window.MutationObserver) new MutationObserver(function () {
    if (paintQueued || !last.count) return; paintQueued = true;
    setTimeout(function () { paintQueued = false; paintBadges(last.count); }, 150);
  }).observe(document.documentElement, { childList: true, subtree: true });

  function start() {
    if (timer) return;
    check();
    timer = setInterval(check, POLL_MS);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
    window.addEventListener('b3-prize-refresh', check);
  }
  var tries = 0, wait = setInterval(function () {
    var a = auth();
    if (a) { clearInterval(wait); a.onAuthStateChanged(function (u) { if (u) { stopped = false; start(); setTimeout(check, 500); } }); }
    else if (++tries > 100) clearInterval(wait);
  }, 200);
  window.B3PrizeAlerts = { refresh: check, last: function () { return last; } };
})();
