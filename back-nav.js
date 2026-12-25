/* The one shared pair of buttons on every page: "← Back" and "🏠 Home".
 *   Back = the page before this one. With nothing to go back to on this site (a page opened from a link or in a new tab): Home.
 *          It never lands on a page this tab last saw locked, and never bounces: a page that sends him straight on again = Home.
 *   Home = Teacher Home for a teacher, the boys' home for a boy.
 * Loaded by game-gate.js (boys' pages), teacher-global-controls.js (teacher pages) or a plain <script src="../back-nav.js">.
 * Where it sits: Class Pointer's own top bar, else the teacher buttons strip, else the page's own spot (<span data-b3-nav></span>
 * in its header), else a slim row of its own at the very top. It never floats over a page.
 * Not shown: on the two home pages themselves, inside frames (the panel around it has its own way back), in homework mode
 * (its bar has "Back to my homework") and in print. Buttons that step back INSIDE a tool are the tool's own and stay. */
(function () {
  'use strict';
  if (window.B3BackNav) return;
  try { if (window.self !== window.top) return; } catch (e) { return; }
  var script = document.currentScript;
  var base = new URL('./', script && script.src || location.href);
  var LOCKED_KEY = 'b3NavLocked', BACK_KEY = 'b3NavLastBack', TRAIL_KEY = 'b3NavTrail', LOCKED_MS = 10 * 60 * 1000, BOUNCE_MS = 5000;
  var TEACHER_PAGES = [
    /^(admin|owner-admin|one-lock|games-tools-settings|class-schedule|all-pages|teacher-[a-z-]+)\.html$/, /(^|\/)teacher(-[a-z]+)?\.html$/,
    /^(activity-history|bug-reports|chavrusa|class-dashboard|class-reports|comment-log|follow-teacher|hebrew-reading-validation|name-picker|principal-watch|school-usage-report|student-report|sync-to-nigri|whats-new)\//,
    /^class-activities\/report\.html$/, /^labs\/(manage|guide)\.html$/, /^my-island\/add-item\.html$/, /^shorashim\/revamp\/pictures\.html$/,
    /^class-pointer-prototype\/dashboard\.html$/, /^yiddish\/sync\.html$/, /^chossid-lamdan\.html$/
  ];
  var teacher = false, box = null, homeLink = null, row = null;

  function store(key, value) {
    try { if (value === undefined) return JSON.parse(sessionStorage.getItem(key) || 'null'); sessionStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private window: no memory */ }
    return null;
  }
  // "/multiplayer/index.html" and "/multiplayer/" are the same page.
  function pathOf(url) { try { return new URL(url, location.href).pathname.replace(/\/index\.html$/, '/'); } catch (e) { return ''; } }
  function rel(url) { var p = pathOf(url); return p.indexOf(base.pathname) === 0 ? p.slice(base.pathname.length) : p; }
  function isHome(url) { var r = rel(url); return r === '' || r === 'teacher-home.html'; }
  function boySignedIn() { try { return !!sessionStorage.getItem('b3Games_studentId'); } catch (e) { return false; } }
  function forTeacher() {
    if (teacher || window.__B3_TEACHER_DEMO__ === true) return true;
    if (boySignedIn()) return false;
    var r = rel(location.href);
    return TEACHER_PAGES.some(function (re) { return re.test(r); });
  }
  function homeHref() { return new URL(forTeacher() ? 'teacher-home.html' : 'index.html', base).href; }

  // ---------- pages this tab saw locked ----------
  function lockedNow() {
    return ['b3StudentLockCover', 'b3-gate-overlay'].some(function (id) {
      var n = document.getElementById(id);
      return !!n && !n.hidden && n.style.display !== 'none' && (id !== 'b3-gate-overlay' || gateLocked);
    });
  }
  var gateLocked = false, marked = null;
  function markLocked() {
    var on = lockedNow();
    if (on === marked) return;
    marked = on;
    var all = store(LOCKED_KEY) || {}, p = pathOf(location.href);
    if (on) all[p] = Date.now(); else if (all[p]) delete all[p]; else return;
    store(LOCKED_KEY, all);
  }
  function wasLocked(url) { var t = (store(LOCKED_KEY) || {})[pathOf(url)]; return !!t && Date.now() - t < LOCKED_MS; }
  window.addEventListener('b3gate:state', function (e) { gateLocked = !!(e.detail && e.detail.locked); setTimeout(markLocked, 0); });

  // ---------- the pages this tab has been on ----------
  // A page with "no-referrer" (Class Pointer, an open activity, all of staging) hides its address from the pages after it: the
  // browser's own list then has a page without an address. So every page writes down its own place in that list.
  var noted = '';
  function noteHere() {
    var now = window.navigation && window.navigation.currentEntry, key = now && now.key;
    if (!key || key === noted) return;
    noted = key;
    var trail = (store(TRAIL_KEY) || []).filter(function (t) { return t[0] !== key; });
    trail.push([key, pathOf(location.href)]);
    store(TRAIL_KEY, trail.slice(-60));
  }
  // The address of a page in the list; '' = a page that wrote nothing down (a home page): it is still a page to go back to.
  function addressOf(entry) {
    if (entry.url) return entry.url;
    var found = (store(TRAIL_KEY) || []).filter(function (t) { return t[0] === entry.key; })[0];
    return found ? found[1] : '';
  }

  // ---------- where Back goes ----------
  // Returns a function that goes there, or null when there is no page to go back to.
  var triedKey = '', triedAt = 0;
  window.addEventListener('pageshow', function (e) { if (e.persisted) triedKey = ''; });   // this page again, kept by the browser
  function previousPage() {
    var here = pathOf(location.href), nav = window.navigation;
    if (nav && nav.entries && nav.currentEntry && nav.traverseTo) {
      var list = nav.entries();
      for (var i = nav.currentEntry.index - 1; i >= 0; i--) {
        var url = addressOf(list[i]);
        // The same page with another class or tab is not "the page before".
        if (url && (pathOf(url) === here || wasLocked(url))) continue;
        return (function (key, address, steps) { return function () {
          // He tapped Back before and stayed (the browser asked first): the browser ignores the same step a second time, so go another way.
          if (triedKey === key && Date.now() - triedAt < 1000) return;   // a double tap is one tap
          if (triedKey === key) { if (address) location.href = address; else history.go(steps); return; }
          triedKey = key; triedAt = Date.now();
          var r = nav.traverseTo(key); if (r && r.finished) { r.committed.catch(stayed); r.finished.catch(function () {}); }
        }; })(list[i].key, url, i - nav.currentEntry.index);
      }
      return null;
    }
    var from = document.referrer;
    if (history.length > 1 && from && new URL(from).origin === location.origin && pathOf(from) !== here && !wasLocked(from)) return function () { history.back(); };
    return null;
  }
  // window.B3BeforeLeave: what a page must finish first (save the last answer, close its own sign-in). Waits at most 1.5 seconds.
  function leave(go) {
    var beforeLeave = window.B3BeforeLeave;
    if (!beforeLeave) { go(); return; }
    var done = false, once = function () { if (!done) { done = true; go(); } };
    setTimeout(once, 1500);
    Promise.resolve().then(beforeLeave).then(once, once);
  }
  // The browser asked "Leave?" (he is recording) and he chose to stay: stay. Anything else that stops Back: Home.
  function stayed(error) { if (!error || error.name !== 'AbortError') goHome(); }
  function goHome() { location.href = homeHref(); }
  function goBack() {
    var here = pathOf(location.href), last = store(BACK_KEY);
    var bounced = !!last && last.from === here && Date.now() - last.at < BOUNCE_MS;
    var go = bounced ? null : previousPage();
    // Written down only when the page really goes away: a boy who chose to stay has not been back yet.
    window.addEventListener('pagehide', function () { store(BACK_KEY, { from: here, at: Date.now() }); }, { once: true });
    leave(go || goHome);
  }

  // ---------- the buttons ----------
  function build() {
    var style = document.createElement('style');
    var btn = '#b3BackNav .b3-nav-btn';
    style.textContent =
      '#b3BackNav{display:inline-flex!important;align-items:center;gap:6px;flex:none;margin:0;padding:0;width:auto;background:none;border:0;box-shadow:none;position:static;text-align:left;direction:ltr}' +
      btn + '{all:unset;box-sizing:border-box!important;display:inline-flex!important;align-items:center;justify-content:center;gap:4px;height:34px;padding:0 12px!important;border-radius:999px!important;' +
      'background:#fff!important;color:#1e3a8a!important;font:700 14px/1 system-ui,-apple-system,"Segoe UI",sans-serif!important;white-space:nowrap;cursor:pointer;border:1px solid #1e3a8a55!important;box-shadow:0 1px 4px #0002}' +
      btn + ':hover,' + btn + ':focus-visible{background:#1e3a8a!important;color:#fff!important}' +
      btn + ':focus-visible{outline:3px solid #60a5fa!important;outline-offset:2px}' +
      '#b3BackNavBar{display:block;box-sizing:border-box;width:100%;flex:none;padding:6px 10px;margin:0;background:transparent;text-align:left}' +
      '#b3BackNavBar:empty,[data-b3-nav]:empty{display:none!important}' +
      '.cp-topbar #b3BackNav{gap:4px}.cp-topbar ' + btn + '{height:30px;padding:0 9px!important;font-size:13px!important}' +
      // The old automatic button some pages added for themselves: this pair replaces it.
      '#b3BackHome{display:none!important}' +
      '@media(pointer:coarse){' + btn + '{height:40px;padding:0 14px!important}.cp-topbar ' + btn + '{height:34px;padding:0 9px!important}}' +
      'html.b3-homework-mode #b3BackNavBar,html.b3-homework-mode #b3BackNav{display:none!important}' +
      '@media print{#b3BackNavBar,#b3BackNav{display:none!important}}';
    document.head.appendChild(style);
    box = document.createElement('nav'); box.id = 'b3BackNav'; box.setAttribute('aria-label', 'Back and Home');
    var back = document.createElement('button'); back.type = 'button'; back.className = 'b3-nav-btn'; back.id = 'b3NavBack';
    back.textContent = '← Back'; back.title = 'Back to the page before';
    back.addEventListener('click', function (e) { e.stopPropagation(); goBack(); });
    homeLink = document.createElement('a'); homeLink.className = 'b3-nav-btn'; homeLink.id = 'b3NavHome'; homeLink.setAttribute('data-b3-home', '');
    homeLink.textContent = '🏠 Home';
    homeLink.addEventListener('click', function (e) {
      e.stopPropagation(); syncHome();
      if (!window.B3BeforeLeave || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault(); leave(goHome);
    });
    box.append(back, homeLink);
    row = document.createElement('div'); row.id = 'b3BackNavBar';
  }
  function syncHome() {
    var href = homeHref();
    if (homeLink.href !== href) { homeLink.href = href; homeLink.title = forTeacher() ? 'Teacher Home' : 'Home'; }
  }
  function shown(n) { return !!n && n.isConnected && n.getClientRects().length > 0; }
  function place() {
    var spot = null;
    var bar = document.querySelector('.cp-topbar'), strip = document.getElementById('fttTeacherQuickStrip');
    if (shown(bar)) spot = bar;
    else if (shown(strip)) spot = strip;
    // An empty spot takes no room, so it is its parent that tells whether that part of the page is on the screen.
    else spot = Array.prototype.find.call(document.querySelectorAll('[data-b3-nav]'), function (n) { return shown(n.parentElement); }) || null;
    if (!spot) {
      spot = row;
      if (!row.isConnected) {
        // A page whose body lays its parts side by side gets the row above the body, so its layout does not change.
        var cs = getComputedStyle(document.body), beside = /grid/.test(cs.display) || (/flex/.test(cs.display) && !/column/.test(cs.flexDirection));
        if (beside) document.documentElement.insertBefore(row, document.body); else document.body.insertBefore(row, document.body.firstChild);
      }
    }
    if (box.parentNode !== spot) spot.insertBefore(box, spot.firstChild);
    if (spot !== row && row.isConnected) row.remove();
  }
  function tick() { noteHere(); syncHome(); place(); markLocked(); }
  window.B3BackNav = {
    // teacher-global-controls.js: a verified teacher is signed in (true) or not (false).
    setTeacher: function (on) { teacher = !!on; if (box) tick(); },
    homeHref: homeHref, back: goBack, place: function () { if (box) tick(); }
  };
  if (isHome(location.href)) return;
  window.addEventListener('b3-teacher-demo', function () { if (box) tick(); });
  function start() { build(); tick(); setInterval(tick, 700); }
  // The whole page first: game pages load this near the top of <body>.
  if (document.readyState !== 'loading') start(); else document.addEventListener('DOMContentLoaded', start);
})();
