/*
 * Grade alerts for students (home page).
 * When a teacher grades a Posuk Practice recording or a Rashi reading, the student sees a red badge on that tool's tile and a
 * pop-up the next time he is on the site: the grade, the points, and the words marked wrong. Tapping a graded piece opens it
 * with the marks highlighted.
 *
 * Read-only on grades: Posuk and Mishnayos grades come from posukPractice/submissions/<id> (the student can already read these) and Rashi
 * grades from the existing rashi-student-status call. The only thing written is which alerts this student has seen, under
 * posukPractice/students/<id>/gradeAlerts (a place the student already writes), with this device as a fallback.
 * Logic that decides what is new lives in shared/grade-alerts-core.js (tested).
 */
(function () {
  'use strict';
  if (window.self !== window.top || window.__b3GradeAlerts) return;
  window.__b3GradeAlerts = true;
  var Core = window.B3GradeAlerts;
  if (!Core) return;
  var API = 'https://us-central1-b3-games.cloudfunctions.net/studentRewardsAutoAward';
  var ROOT = new URL('./', (document.currentScript && document.currentScript.src) || location.href).href;
  var TILES = { posuk: 'a.game-card[data-game-id="posuk-practice-scroll"]:not([data-tile-key])', mishnayos: 'a.game-card[data-tile-key="record-mishnayos"]', rashi: 'a.game-card[data-game-id="rashi-letters"]' };
  var NAMES = { posuk: 'Posuk Practice', mishnayos: 'Mishnayos Practice', rashi: 'Rashi Letters' };
  var MIN_GAP_MS = 20000;
  var state = { studentId: '', items: [], store: {}, since: 0, popupItems: [], busy: false, lastRun: 0 };

  function db() { try { return window.firebase && firebase.apps.length ? firebase.database() : null; } catch (e) { return null; } }
  function localKey() { return 'b3GradeAlerts:' + state.studentId; }
  function localRead() { try { return JSON.parse(localStorage.getItem(localKey()) || '{}') || {}; } catch (e) { return {}; } }
  function localWrite(obj) { try { localStorage.setItem(localKey(), JSON.stringify(obj)); } catch (e) {} }
  function basePath() { return 'posukPractice/students/' + state.studentId + '/gradeAlerts'; }

  /* ---------- what the student has already seen ---------- */
  async function loadSeen() {
    var local = localRead(), remote = {}, d = db();
    if (d) { try { remote = (await d.ref(basePath()).once('value')).val() || {}; } catch (e) { /* read refused: use this device only */ } }
    var store = {};
    Object.keys(local).concat(Object.keys(remote)).forEach(function (k) {
      if (k === '_since') return;
      var a = local[k], b = remote[k];
      store[k] = !a ? b : !b ? a : (Number(b.at) || 0) >= (Number(a.at) || 0) ? b : a;   // the newest note wins
    });
    var since = Number(remote._since) || Number(local._since) || 0;
    if (!since) {
      since = Core.firstRunSince(Date.now());
      saveSeen('_since', since);
    }
    return { store: store, since: since };
  }
  function saveSeen(key, value) {
    var local = localRead(); local[key] = value; localWrite(local);
    var d = db();
    if (d) d.ref(basePath() + '/' + key).set(value).catch(function () { /* the device copy still works */ });
  }
  function mark(item, patch) {
    var cur = state.store[item.key], base = cur && cur.sig === item.sig ? cur : { sig: item.sig, shown: false, viewed: false };
    var next = { sig: item.sig, shown: !!(patch.shown || base.shown), viewed: !!(patch.viewed || base.viewed), at: Date.now() };
    state.store[item.key] = next;
    saveSeen(item.key, next);
  }

  /* ---------- reading the grades ---------- */
  async function postukItems() {
    var d = db(); if (!d) return [];
    var snap = await d.ref('posukPractice/submissions/' + state.studentId).once('value');
    return Core.fromPosuk(snap.val() || {}, window.B3PosukWordMarks);
  }
  async function rashiItems() {
    var u = firebase.auth().currentUser; if (!u) return [];
    var res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await u.getIdToken() }, body: JSON.stringify({ action: 'rashi-student-status' }) });
    if (!res.ok) return [];
    var data = await res.json();
    return Core.fromRashi(data.sections || {}, window.B3RashiLetterMarks);
  }

  // Rashi grades are fetched only when the class has a usable Rashi tile. A class without Rashi enabled gets a 403 from the
  // server for this call (harmless, but it showed up as a failed request in boys' bug reports).
  async function addRashi() {
    if (!tileUsable('rashi')) { state.rashiSkipped = true; return; }
    state.rashiSkipped = false;
    var r = await rashiItems().catch(function (e) { console.warn('Rashi grades unavailable', e); return []; });
    state.items = state.items.filter(function (i) { return i.kind !== 'rashi'; }).concat(r);
  }

  /* ---------- only for tools this class can open ---------- */
  // A tool the teacher turned off for the class has a hidden or closed tile: no badge and no pop-up for it.
  function tileUsable(kind) {
    return Array.prototype.some.call(document.querySelectorAll(TILES[kind]), function (c) {
      return !c.classList.contains('hidden') && !c.classList.contains('activity-closed');
    });
  }
  function currentPlan() {
    var p = Core.plan(state.items, state.store, state.since);
    var ok = function (it) { return tileUsable(it.kind); };
    return { badge: p.badge.filter(ok), popup: p.popup.filter(ok) };
  }
  // The home page shows or hides tiles once it has read the class settings: wait for that before deciding.
  function homeReady() {
    return new Promise(function (resolve) {
      var t0 = Date.now();
      (function check() {
        if (!document.documentElement.classList.contains('b3-home-auth-pending') && document.querySelector('a.game-card') || Date.now() - t0 > 8000) setTimeout(resolve, 900);
        else setTimeout(check, 250);
      })();
    });
  }

  /* ---------- the badges on the tool tiles ---------- */
  function css() {
    if (document.getElementById('b3GradeAlertCss')) return;
    var s = document.createElement('style'); s.id = 'b3GradeAlertCss';
    s.textContent = '.b3-grade-badge{position:absolute;top:6px;right:6px;z-index:3;display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:24px;padding:0 7px;border-radius:999px;background:#dc2626;color:#fff;border:2px solid #fff;box-shadow:0 2px 6px #0f172a59;font:800 13px/1 Arial,sans-serif;cursor:pointer}' +
      '.b3-grade-badge[hidden]{display:none!important}' +
      '#b3GradeOverlay{position:fixed;inset:0;z-index:100700;background:#0f172a99;display:flex;align-items:center;justify-content:center;padding:16px}' +
      '#b3GradeDialog{background:#fff;color:#1e293b;border-radius:18px;box-shadow:0 20px 50px #0f172a66;width:min(520px,100%);max-height:calc(100vh - 32px);display:flex;flex-direction:column;font:600 15px/1.4 Arial,sans-serif}' +
      '#b3GradeDialog header{padding:16px 18px 8px}#b3GradeDialog h2{margin:0;font-size:20px}#b3GradeDialog header p{margin:4px 0 0;color:#475569;font-weight:600}' +
      '#b3GradeDialog .gl{overflow:auto;padding:4px 18px;display:grid;gap:10px}' +
      '#b3GradeDialog .gc{border:2px solid #fecaca;border-left:6px solid #dc2626;border-radius:12px;padding:10px 12px;display:grid;gap:6px;background:#fff7f7}' +
      '#b3GradeDialog .gt{font-size:12px;font-weight:800;color:#b91c1c;text-transform:uppercase;letter-spacing:.04em}#b3GradeDialog .gn{font-size:17px;font-weight:800}' +
      '#b3GradeDialog .gg{display:flex;flex-wrap:wrap;gap:8px;align-items:center}#b3GradeDialog .gg b{font-size:22px;color:#14532d}#b3GradeDialog .gp{background:#dcfce7;color:#166534;border-radius:999px;padding:2px 10px;font-weight:800}' +
      '#b3GradeDialog .gw{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:13px}#b3GradeDialog .gw span.k{font-weight:800;color:#475569}' +
      '#b3GradeDialog .wc{font:700 20px/1.3 serif;padding:1px 8px;border-radius:8px}#b3GradeDialog .wr{background:#ffd0d0;color:#b00020}#b3GradeDialog .wt{background:#ffe2b8;color:#8a4b00}' +
      '#b3GradeDialog .ok{color:#166534;font-weight:800}#b3GradeDialog .note{color:#334155;font-style:italic}' +
      '#b3GradeDialog a.see{justify-self:start;background:#1d4ed8;color:#fff;border-radius:10px;padding:9px 14px;font-weight:800;text-decoration:none}' +
      '#b3GradeDialog .gs{gap:6px}#b3GradeDialog a.gr{display:flex;gap:8px;align-items:center;border:2px solid #fecaca;border-left:6px solid #dc2626;border-radius:10px;padding:8px 10px;background:#fff7f7;color:#1e293b;text-decoration:none}' +
      '#b3GradeDialog a.gr .gt2{font-size:11px;font-weight:800;color:#b91c1c;text-transform:uppercase;min-width:44px}#b3GradeDialog a.gr .gn2{flex:1}#b3GradeDialog a.gr b{color:#14532d}' +
      '#b3GradesBanner{display:block;box-sizing:border-box;width:min(560px,100%);margin:10px auto;padding:14px 18px;border-radius:16px;background:#16a34a;color:#fff;border:3px solid #fde047;box-shadow:0 4px 12px #0f172a40;font:800 20px/1.3 Arial,sans-serif;text-align:center;text-decoration:none;cursor:pointer}' +
      '#b3GradesBanner small{display:block;font-size:14px;font-weight:700;margin-top:2px;opacity:.95}#b3GradesBanner:hover{background:#15803d}' +
      '#b3GradeDialog footer{padding:12px 18px 16px;display:flex;justify-content:flex-end}' +
      '#b3GradeDialog footer button{border-radius:10px;padding:10px 18px;border:1px solid #cbd5e1;background:#fff;font:800 14px Arial,sans-serif;cursor:pointer;color:#1e293b}';
    document.head.appendChild(s);
  }
  function paintBadges() {
    css();
    var unopened = state.items.length ? currentPlan().badge : [];
    Object.keys(TILES).forEach(function (kind) {
      var count = Core.countFor(unopened, kind);
      Array.prototype.forEach.call(document.querySelectorAll(TILES[kind]), function (card) {
        var b = card.querySelector(':scope > .b3-grade-badge');
        if (!count) { if (b) b.remove(); return; }
        if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
        if (!b) {
          b = document.createElement('span'); b.className = 'b3-grade-badge'; b.setAttribute('role', 'button'); b.tabIndex = 0;
          var open = function (e) { e.preventDefault(); e.stopPropagation(); showPopup(currentPlan().badge, false); };
          b.addEventListener('click', open);
          b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') open(e); });
          card.appendChild(b);
        }
        // Write only when a value really changed: each write wakes the observer below, which used to repaint forever.
        // A posuk your teacher asked you to record again shows a red "redo" badge until you send it again.
        var redoN = Core.countRedo(unopened, kind);
        var text = redoN ? 'redo' + (redoN > 1 ? ' ' + redoN : '') : count > 99 ? '99+' : String(count);
        var label = redoN ? 'Your teacher asked you to record ' + (redoN === 1 ? 'one ' + NAMES[kind] + ' recording' : redoN + ' ' + NAMES[kind] + ' recordings') + ' again. Tap to see.'
          : count + ' graded ' + NAMES[kind] + (count === 1 ? ' recording' : ' recordings') + ' from your teacher. Tap to see.';
        if (b.textContent !== text) b.textContent = text;
        if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
      });
    });
  }

  /* ---------- the banner: new Posuk Practice grades he has not looked at yet ---------- */
  // Gone as soon as he has opened them (Posuk Practice marks them as seen) until the teacher grades something new.
  function paintBanner() {
    css();
    var items = state.items.length ? Core.unseen(state.items.filter(function (i) { return i.kind === 'posuk'; }), state.store, state.since).filter(function (i) { return tileUsable(i.kind); }) : [];
    var b = document.getElementById('b3GradesBanner');
    if (!items.length) { if (b) b.remove(); return; }
    var redoN = items.filter(function (i) { return i.redo; }).length;
    var sub = redoN ? 'Tap to see your marks' + (redoN === 1 ? ' and 1 posuk to try again' : ' and ' + redoN + ' posuk to try again') : 'Tap to see your marks';
    if (!b) {
      b = document.createElement('a'); b.id = 'b3GradesBanner'; b.setAttribute('role', 'status');
      b.href = ROOT + 'record_pesukim/student.html';
      var bar = document.getElementById('studentBar');
      if (bar && bar.parentNode) bar.parentNode.insertBefore(b, bar.nextSibling); else document.body.insertBefore(b, document.body.firstChild);
    }
    if (b.dataset.n !== String(items.length) + '|' + redoN) {
      b.dataset.n = String(items.length) + '|' + redoN;
      b.replaceChildren(document.createTextNode('🎉 Your grades are in!'));
      var sm = document.createElement('small'); sm.textContent = sub; b.appendChild(sm);
    }
  }

  /* ---------- the pop-up ---------- */
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function wordRow(label, words, cls) {
    var row = el('div', 'gw'); row.appendChild(el('span', 'k', label));
    words.slice(0, 12).forEach(function (w) { var c = el('span', 'wc ' + cls, w); c.setAttribute('lang', 'he'); c.setAttribute('dir', 'rtl'); row.appendChild(c); });
    if (words.length > 12) row.appendChild(el('span', null, '+' + (words.length - 12) + ' more'));
    return row;
  }
  function closePopup() {
    var o = document.getElementById('b3GradeOverlay'); if (o) o.remove();
    document.removeEventListener('keydown', onKey, true);
    if (state.opener && state.opener.focus) { try { state.opener.focus(); } catch (e) {} }
    state.opener = null;
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closePopup(); } }
  function showPopup(items, markShown) {
    if (!items.length || document.getElementById('b3GradeOverlay')) return;
    css();
    state.opener = document.activeElement;
    var overlay = el('div'); overlay.id = 'b3GradeOverlay';
    var dlg = el('div'); dlg.id = 'b3GradeDialog'; dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-labelledby', 'b3GradeTitle');
    // More than a few new grades: one short summary with a compact list instead of a card for each.
    var summary = items.length > Core.SUMMARY_OVER;
    var anyRedo = items.some(function (i) { return i.redo; });
    var head = el('header'), h = el('h2', null, anyRedo && !summary ? '↩ Your teacher asked you to record again' : summary ? '📬 You got ' + items.length + ' grades' + (items.every(function (i) { return Date.now() - i.at < 7 * Core.DAY; }) ? ' this week' : '') + '!' : '📬 Your teacher graded your work!'); h.id = 'b3GradeTitle';
    var posukN = Core.countFor(items, 'posuk'), mishnayosN = Core.countFor(items, 'mishnayos'), rashiN = Core.countFor(items, 'rashi');
    head.append(h, el('p', null, summary ? [posukN ? posukN + ' Posuk Practice' : '', mishnayosN ? mishnayosN + ' Mishnayos Practice' : '', rashiN ? rashiN + ' Rashi Letters' : ''].filter(Boolean).join(' · ') + '. Tap one to see your marks.' : items.length === 1 ? 'Tap the button to see your marks.' : items.length + ' recordings were graded. Tap one to see your marks.'));
    var list = el('div', 'gl');
    if (summary) {
      list.className = 'gl gs';
      items.slice(0, 40).forEach(function (it) {
        var row = el('a', 'gr'); row.href = ROOT + it.href; row.setAttribute('data-grade-key', it.key);
        row.append(el('span', 'gt2', it.tool === 'Rashi Letters' ? 'Rashi' : it.tool === 'Mishnayos Practice' ? 'Mishnah' : 'Posuk'), el('span', 'gn2', it.title), el('b', null, it.gradeText));
        row.addEventListener('click', function () { mark(it, { shown: true, viewed: true }); });
        list.appendChild(row);
      });
      if (items.length > 40) list.appendChild(el('div', null, '+' + (items.length - 40) + ' more. Open the tool to see them.'));
    }
    if (!summary) items.slice(0, 20).forEach(function (it) {
      var card = el('div', 'gc'); card.setAttribute('data-grade-key', it.key);
      var g = el('div', 'gg'); g.appendChild(el('b', null, it.gradeText));
      if (it.pointsText) g.appendChild(el('span', 'gp', it.pointsText));
      card.append(el('div', 'gt', it.redo ? '↩ Redo · ' + it.tool : it.tool), el('div', 'gn', it.title), g);
      if (it.redo) card.appendChild(el('div', 'ok', 'Your teacher asked you to record this again.'));
      if (it.hasMarks) {
        var nothing = !it.readWrong.length && !it.translationWrong.length && !it.missedWords.length;
        if (nothing) card.appendChild(el('div', 'ok', 'Every word was right. Great job!'));
        if (it.readWrong.length) card.appendChild(wordRow('Read wrong:', it.readWrong, 'wr'));
        if (it.translationWrong.length) card.appendChild(wordRow('Translated wrong:', it.translationWrong, 'wt'));
        if (it.missedWords.length) card.appendChild(wordRow('Not read right:', it.missedWords, 'wr'));
      }
      if (it.note) card.appendChild(el('div', 'note', '💬 ' + it.note));
      var see = el('a', 'see', it.redo ? '🎙 Record it again' : it.hasMarks ? '🔍 See my marks' : 'Open'); see.href = ROOT + it.href;
      see.addEventListener('click', function () { mark(it, { shown: true, viewed: true }); });
      card.appendChild(see); list.appendChild(card);
    });
    if (items.length > 20) list.appendChild(el('div', null, '+' + (items.length - 20) + ' more waiting. Open the tool to see them.'));
    var foot = el('footer'), later = el('button', null, 'Close'); later.type = 'button'; later.addEventListener('click', closePopup);
    foot.appendChild(later);
    dlg.append(head, list, foot); overlay.appendChild(dlg);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closePopup(); });
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey, true);
    var first = dlg.querySelector('a.see, a.gr') || later; first.focus();
    // The pop-up has now been shown: it will not pop up again by itself, but the badge stays until he opens the piece.
    if (markShown) items.forEach(function (it) { mark(it, { shown: true }); });
    paintBadges();
    paintBanner();
  }

  /* ---------- a redo arriving while he is on the home page ---------- */
  // shared/redo-notice.js watches his review rows: when the teacher asks for a redo it shows a small notice at once,
  // and the badge and pop-up are refreshed here.
  function startRedoWatch() {
    if (state.redoWatching === state.studentId || !window.B3RedoNotice || !db()) return;
    state.redoWatching = state.studentId;
    ['posuk', 'mishnah'].forEach(function (kind) {
      B3RedoNotice.watch({
        db: db(), studentId: state.studentId, kind: kind,
        onChange: function (rows, fresh) { if (fresh.length) { setTimeout(function () { run(true); }, 400); setTimeout(function () { run(true); }, 4000); } },
        onTap: function () { showPopup(currentPlan().badge, false); }
      });
    });
  }

  /* ---------- run ---------- */
  function isStudentSession(u, claims) {
    if (!claims || !claims.b3StudentId) return false;
    var p = new URLSearchParams(location.search);
    if (p.get('preview') === '1') return false;
    try { if (window.B3SiteSettings && B3SiteSettings.getActingStudent && B3SiteSettings.getActingStudent()) return false; } catch (e) {}
    try { if (window.B3Guest && B3Guest.isGuest && B3Guest.isGuest()) return false; } catch (e) {}
    return true;
  }
  async function run(force) {
    if (state.busy || document.hidden) return;
    if (!force && Date.now() - state.lastRun < MIN_GAP_MS) return;
    var a = window.firebase && firebase.apps.length && firebase.auth(), u = a && a.currentUser;
    if (!u) return;
    state.busy = true;
    try {
      var claims = (await u.getIdTokenResult()).claims;
      if (!isStudentSession(u, claims)) return;
      if (state.studentId !== claims.b3StudentId) { state.studentId = claims.b3StudentId; state.store = {}; state.items = []; }
      var seen = await loadSeen(); state.store = seen.store; state.since = seen.since;
      startRedoWatch();
      state.items = await postukItems().catch(function (e) { console.warn('Posuk grades unavailable', e); return []; });
      state.lastRun = Date.now();
      await homeReady();
      await addRashi();   // only asks the server when this class really has a usable Rashi tile (no pointless 403 for other classes)
      var plan = currentPlan();
      paintBadges(); paintBanner();
      setTimeout(async function () {   // tiles can still change once class settings finish loading
        try { if (state.rashiSkipped) await addRashi(); } catch (e) {}
        paintBadges(); paintBanner();
      }, 2500);
      window.dispatchEvent(new CustomEvent('b3-grade-alerts', { detail: { badge: plan.badge.length, popup: plan.popup.length } }));
      if (plan.popup.length) showPopup(plan.popup, true);
    } catch (e) { console.warn('Grade alerts unavailable', e); }
    finally { state.busy = false; }
  }

  // Tiles are built after load: paint the badge again when they appear.
  var queued = false;
  if (window.MutationObserver) new MutationObserver(function () {
    if (queued || !state.items.length) return; queued = true;
    setTimeout(function () { queued = false; paintBadges(); paintBanner(); }, 150);
  }).observe(document.documentElement, { childList: true, subtree: true });

  var tries = 0, wait = setInterval(function () {
    var a = window.firebase && firebase.apps.length && firebase.auth();
    if (a) { clearInterval(wait); a.onAuthStateChanged(function (u) { if (u) setTimeout(function () { run(true); }, 600); }); }
    else if (++tries > 150) clearInterval(wait);
  }, 200);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) run(false); });
  window.addEventListener('fttStudentSignedIn', function () { setTimeout(function () { run(true); }, 800); });
  window.B3GradeAlertsPage = { refresh: function () { return run(true); }, items: function () { return state.items.slice(); } };
})();
