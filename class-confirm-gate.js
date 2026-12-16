/*
 * Shared "confirm your class" screen for teacher pages.
 * A page never starts on a class by itself. It calls
 *   B3ClassGate.choose({ids, names, requested, reload})
 * after sign-in and waits for the answer before loading anything.
 *  - A class named in the link (?class=, e.g. from a Teacher Center card) is an
 *    explicit choice for THAT PAGE, so it is accepted without asking. It never
 *    changes the shared class (a stale or hard-coded ?class=et link must not
 *    move the teacher off the class they chose).
 *  - Otherwise a full-screen box covers the page and everything behind it is
 *    inert (cannot be clicked or tabbed to) until the teacher confirms.
 *  - The class is chosen ONCE for the whole teacher site (Teacher Home, or the
 *    first teacher page opened) and remembered for that teacher's account on
 *    this browser. Every later page opens on it with no question. The class
 *    button on the teacher toolbar switches it everywhere.
 *  - A teacher with exactly one class is never asked.
 *  - "All classes" is a valid site choice. A page that can only work on one
 *    class uses the teacher's most recent single class instead.
 */
(function (root) {
  'use strict';
  var KEY = 'b3LastConfirmedClass';      // legacy, still written for older readers
  var SITE = 'b3TeacherClass:';          // + account id -> the site-wide class ('all' allowed)
  var LAST = 'b3TeacherClassLast:';      // + account id -> most recent single class
  var ANY = '*';                         // newest signed-in teacher on this browser (used before sign-in settles)
  var SAFE = /^[A-Za-z0-9_-]{1,100}$/;
  var ALL = 'all';

  function uid() {
    try { var u = root.firebase && root.firebase.auth && root.firebase.auth().currentUser; return u && u.uid || ''; }
    catch (e) { return ''; }
  }
  function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  // Names a page already knows (the Prize Store's own classes are not in the workspace class list),
  // so a class is never shown by its raw id.
  var known = {};
  function setNames(map) {
    var changed = false;
    Object.keys(map || {}).forEach(function (id) {
      var n = map[id] == null ? '' : String(map[id]).trim();
      if (n && n !== id && known[id] !== n) { known[id] = n; changed = true; }
    });
    if (changed) { try { root.dispatchEvent(new root.CustomEvent('b3-class-names')); } catch (e) {} }
  }
  // One naming rule everywhere: B3 ET, B3 WT; any other class keeps its own name.
  function label(id, name) {
    if (id === ALL) return 'All classes';
    if (id === 'et' || id === 'wt') return 'B3 ' + id.toUpperCase();
    return name || known[id] || String(id);
  }
  // The account's saved class. Before sign-in settles (no account id yet) the
  // newest teacher's choice on this browser is used; once the account is known
  // only that account's own choice counts.
  function sharedSite() { var u = uid(); return lsGet(SITE + (u || ANY)); }
  function readSite() { return peekId() ? (ssGet(PEEK_ALL) ? ALL : peekId()) : sharedSite(); }
  function readLast() { var u = uid(); return peekId() || lsGet(LAST + (u || ANY)) || lsGet(KEY); }
  // PEEK: a class for THIS TAB only. It is kept in sessionStorage, which the browser keeps per tab and drops when the tab
  // closes, so no other tab can see it. While a tab peeks, every page in it reads the peeked class as "the site class",
  // a class picked inside a page moves only the peek, and switches made in other tabs are ignored here.
  // site-class.js, multiplayer/identity.js, class-schedule-editor.js, davening-sync/sync.js and admin.html read the same key.
  var PEEK = 'b3PeekClass', PEEK_UID = 'b3PeekUid', PEEK_ALL = 'b3PeekAll';
  function ssGet(k) { try { return root.sessionStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function ssSet(k, v) { try { if (v) root.sessionStorage.setItem(k, v); else root.sessionStorage.removeItem(k); } catch (e) {} }
  function peekId() {
    var id = ssGet(PEEK), u, owner;
    if (!id) return '';
    u = uid(); owner = ssGet(PEEK_UID);
    if (!SAFE.test(id) || (u && owner && u !== owner)) { clearPeek(); return ''; }   // another account signed in on this tab
    return id;
  }
  function clearPeek() { ssSet(PEEK, ''); ssSet(PEEK_UID, ''); ssSet(PEEK_ALL, ''); }
  function announce(id) { try { root.dispatchEvent(new root.CustomEvent('b3-class-changed', { detail: { id: id } })); } catch (e) {} }
  // Returns true only when the peek was really saved (a browser that blocks storage cannot peek).
  function startPeek(id) {
    if (id === ALL || !SAFE.test(id || '')) return false;
    ssSet(PEEK, id); ssSet(PEEK_UID, uid()); ssSet(PEEK_ALL, '');
    if (ssGet(PEEK) !== id) return false;
    announce(id);
    return true;
  }
  // Back to the class every other tab is on. silent: the caller is about to choose a class for all tabs.
  function endPeek(silent) {
    if (!peekId()) return;
    clearPeek();
    remoteSeen = '';
    if (!silent && sharedSite()) announce(sharedSite());
  }
  function writeLast(id) { lsSet(KEY, id); }
  function setSite(id) {
    if (id !== ALL && !SAFE.test(id || '')) return;
    // A panel embedded in a page (Follow, Class Access) never changes the class for the whole site; only a page of its own does.
    try { if (root.self && root.top && root.self !== root.top) return; } catch (e) { return; }
    if (peekId()) {   // this tab is peeking: the pick stays in this tab (picking the shared class ends the peek)
      if (id === sharedSite()) clearPeek();
      else if (id === ALL) ssSet(PEEK_ALL, '1');
      else { ssSet(PEEK, id); ssSet(PEEK_ALL, ''); }
      announce(id);
      return;
    }
    var u = uid();
    remoteSeen = '';   // a choice made here: the next change from another tab is news again
    if (u) lsSet(SITE + u, id);
    lsSet(SITE + ANY, id);
    if (id !== ALL) { if (u) lsSet(LAST + u, id); lsSet(LAST + ANY, id); writeLast(id); lsSet('b3ControlClass', id); }
    announce(id);
  }
  // Another tab of this browser switched the class: tell this page too, right away.
  // (The browser fires "storage" only in the OTHER tabs, never in the tab that wrote.)
  // setSite writes the account's key and the "newest teacher" key, so the first one seen
  // is acted on and the twin write is ignored (same value).
  var remoteSeen = '';
  function watchOtherTabs() {
    if (!root.addEventListener || root.__b3ClassStorageWatch) return;
    root.__b3ClassStorageWatch = true;
    root.addEventListener('storage', function (e) {
      if (!e || !e.key || e.key.indexOf(SITE) !== 0 || !e.newValue) return;
      var u = uid(), mine = SITE + (u || ANY);
      if (e.key !== mine && e.key !== SITE + ANY) return;   // another account's choice is not ours
      if (e.newValue !== ALL && !SAFE.test(e.newValue)) return;
      if (peekId()) return;   // this tab is peeking: it stays where it is
      if (e.newValue === remoteSeen) return;
      remoteSeen = e.newValue;
      try { root.dispatchEvent(new root.CustomEvent('b3-class-changed', { detail: { id: e.newValue, remote: true } })); } catch (err) {}
    });
  }
  // The owner's class pickers list only B3 ET and B3 WT; every other class is
  // reached through Teacher Tools (a ?class= link still opens any class).
  function isOwner() {
    try { var a = root.B3SiteSettings && root.B3SiteSettings.getCurrentAccess && root.B3SiteSettings.getCurrentAccess(); return !!a && a.role === 'admin'; }
    catch (e) { return false; }
  }
  // "My classes" for the owner = the classes on the owner's own teacher record
  // (teachers/<uid>/classIds). Until that is read (or if there is none) B3 ET and B3 WT stand in.
  // The owner can still reach every class with the "All school classes" choice.
  var SCHOOL = '__school__';
  var taught = null, taughtFor = '', taughtBusy = false;
  function showAllSchool() { try { return root.sessionStorage.getItem('b3ShowAllSchoolClasses') === '1'; } catch (e) { return false; } }
  function setShowAllSchool(on) {
    try { if (on) root.sessionStorage.setItem('b3ShowAllSchoolClasses', '1'); else root.sessionStorage.removeItem('b3ShowAllSchoolClasses'); } catch (e) {}
    try { root.dispatchEvent(new root.CustomEvent('b3-school-classes', { detail: { all: !!on } })); } catch (e) {}
  }
  function loadTaught() {
    var u = uid();
    if (!u || taughtBusy || taughtFor === u) return;
    try {
      var db = root.firebase && root.firebase.database && root.firebase.database();
      if (!db) return;
      var ws = (root.B3SiteSettings && root.B3SiteSettings.workspaceId) || 'b3-2026';
      taughtBusy = true;
      // Two places record the owner's classes: the teacher record and the owner's own teacher invitation. Use both.
      var email = '';
      try { email = String(root.firebase.auth().currentUser.email || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); } catch (e) {}
      var base = 'b3Games/workspaces/' + ws;
      var rec = db.ref(base + '/teachers/' + u + '/classIds').once('value').then(function (s) { return s.val() || {}; }, function () { return {}; });
      var inv = email ? db.ref(base + '/teacherInvites/' + email).once('value').then(function (s) {
        var i = s.val() || {};
        return i.active === false || i.accountType === 'principal' || i.role === 'principal' ? {} : (i.classIds || {});
      }, function () { return {}; }) : Promise.resolve({});
      Promise.all([rec, inv]).then(function (both) {
        var seen = {};
        both.forEach(function (v) { Object.keys(v).forEach(function (k) { if (v[k] === true && SAFE.test(k)) seen[k] = 1; }); });
        taught = Object.keys(seen);
        taughtFor = u; taughtBusy = false;
        try { root.dispatchEvent(new root.CustomEvent('b3-class-names')); } catch (e) {}
      }, function () { taughtBusy = false; taughtFor = u; });
    } catch (e) { taughtBusy = false; }
  }
  // Resolves once the owner's own classes are known (at once for everyone else), so a page can filter its lists.
  function ready() {
    if (!isOwner()) return Promise.resolve();
    return new Promise(function (resolve) {
      var n = 0;
      (function look() {
        loadTaught();
        if ((uid() && taughtFor === uid()) || ++n > 40) resolve(); else root.setTimeout(look, 100);
      })();
    });
  }
  function mineOf(ids) {
    ids = ids || [];
    var mine = ids.filter(function (id) { return taught && taught.indexOf(id) >= 0; });
    if (!mine.length) mine = ids.filter(function (id) { return id === 'et' || id === 'wt'; });
    return mine;
  }
  // A page may reload or redirect itself for the class gate at most once every 15 seconds, so a bug can never loop.
  function navAllowed() {
    try {
      var last = Number(root.sessionStorage.getItem('b3GateNavAt') || 0), now = Date.now();
      if (last && now - last < 15000) return false;
      root.sessionStorage.setItem('b3GateNavAt', String(now));
    } catch (e) {}
    return true;
  }
  function pickable(ids) {
    ids = ids || [];
    if (!isOwner()) return ids;
    loadTaught();
    if (showAllSchool()) return ids;
    var mine = mineOf(ids);
    return mine.length ? mine : ids;
  }
  function labelOf(id, names) { return label(id, names && names[id]); }

  // Pure decision, unit-tested: what should the screen show?
  // allowAll adds an "All classes" choice (id 'all') on pages that can use it.
  // saved is the account's site-wide class; lastSingle its latest single class.
  function plan(ids, requested, saved, allowAll, lastSingle) {
    ids = (ids || []).filter(function (id) { return SAFE.test(id); });
    if (!ids.length) return { mode: 'none' };
    if (allowAll && requested === ALL) return { mode: 'explicit', id: ALL };
    if (requested && ids.indexOf(requested) >= 0) return { mode: 'explicit', id: requested };
    if (saved === ALL && allowAll) return { mode: 'saved', id: ALL };
    if (saved && saved !== ALL && ids.indexOf(saved) >= 0) return { mode: 'saved', id: saved };
    // "All classes" on a one-class page: use the latest single class instead.
    if (saved === ALL && lastSingle && ids.indexOf(lastSingle) >= 0) return { mode: 'saved', id: lastSingle };
    if (ids.length === 1) return { mode: 'only', id: ids[0] };
    return { mode: 'choose' };
  }

  var memo = null;
  function choose(opts) {
    // Ask once per page load; later sign-in refreshes reuse the answer.
    if (memo) return memo.then(function (id) {
      if ((opts && opts.ids || []).indexOf(id) >= 0 || (opts && opts.allowAll && id === ALL)) return id;
      memo = null; return choose(opts);
    });
    memo = choose1(opts);
    memo.catch(function () { memo = null; });
    return memo;
  }
  function choose1(opts) {
    opts = opts || {};
    var ids = opts.ids || [], names = opts.names || {};
    setNames(names);
    var requested = opts.requested === undefined
      ? (new URLSearchParams(root.location.search).get('class') || '').trim() : opts.requested;
    api.allowAll = !!opts.allowAll;
    var p = plan(ids, requested, readSite(), opts.allowAll, readLast());
    if (p.mode !== 'choose' && p.mode !== 'none') {
      // A class named in the link opens THIS page on that class only. It never changes the
      // shared class: only the teacher switching classes (class button, a picker, the confirm
      // screen) does. A saved class is used as it is; the first-ever class is saved once.
      if (p.mode !== 'explicit' && !readSite()) setSite(p.id);
      api.effective = p.id;
      if (opts.reload) {
        var cur = new URL(root.location.href);
        if (!(cur.searchParams.get('class') || '').trim()) {
          cur.searchParams.set('class', p.id);
          if (navAllowed()) root.location.replace(cur.href);
          return new Promise(function () {}); // the page reloads with the class in the link
        }
      }
      return Promise.resolve(p.id);
    }
    return new Promise(function (resolve, reject) {
      if (p.mode === 'none') { reject(new Error('No classes are assigned to this account.')); return; }
      var doc = root.document, body = doc.body;
      var held = [];
      Array.prototype.forEach.call(body.children, function (n) {
        if (n.tagName === 'SCRIPT' || n.tagName === 'STYLE') return;
        held.push([n, n.hasAttribute('inert')]);
        n.setAttribute('inert', '');
        n.setAttribute('aria-hidden', 'true');
      });
      var wrap = doc.createElement('div');
      wrap.id = 'b3ClassGate';
      wrap.setAttribute('role', 'dialog');
      wrap.setAttribute('aria-modal', 'true');
      wrap.setAttribute('aria-label', 'Confirm your class');
      wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483600;background:#f1f5f9;display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,Segoe UI,Arial,sans-serif;color:#0f172a';
      var card = doc.createElement('div');
      card.style.cssText = 'background:#fff;border:1px solid #cbd5e1;border-radius:16px;padding:28px;max-width:420px;width:100%;box-shadow:0 10px 30px rgba(15,23,42,.15);text-align:center';
      wrap.appendChild(card);

      function btn(text, primary) {
        var b = doc.createElement('button');
        b.type = 'button'; b.textContent = text;
        b.style.cssText = 'display:block;width:100%;margin-top:12px;padding:14px;font-size:17px;font-weight:700;border-radius:12px;cursor:pointer;border:2px solid #1d4ed8;' +
          (primary ? 'background:#1d4ed8;color:#fff' : 'background:#fff;color:#1d4ed8');
        return b;
      }
      function finish(id) {
        setSite(id);
        api.effective = id;
        held.forEach(function (h) {
          if (!h[1]) h[0].removeAttribute('inert');
          h[0].removeAttribute('aria-hidden');
        });
        wrap.remove();
        if (opts.reload) {
          var u = new URL(root.location.href);
          u.searchParams.set('class', id);
          if (navAllowed()) root.location.replace(u.href);
          return; // stay pending: the page reloads with the class in the link
        }
        resolve(id);
      }
      function showPicker() {
        card.textContent = '';
        var h = doc.createElement('h1');
        h.textContent = 'Which class?';
        h.style.cssText = 'margin:0 0 6px;font-size:22px';
        var sub = doc.createElement('p');
        sub.textContent = 'You pick once. Every teacher page then uses it until you change it.';
        sub.style.cssText = 'margin:0 0 14px;color:#475569';
        var sel = doc.createElement('select');
        sel.setAttribute('aria-label', 'Choose a class');
        sel.style.cssText = 'width:100%;padding:12px;font-size:17px;border-radius:10px;border:2px solid #94a3b8';
        var ph = doc.createElement('option'); ph.value = ''; ph.textContent = 'Choose a class\u2026'; sel.appendChild(ph);
        if (opts.allowAll) { var oa = doc.createElement('option'); oa.value = ALL; oa.textContent = 'All classes'; sel.appendChild(oa); }
        var shown = pickable(ids);
        shown.forEach(function (id) {
          if (!SAFE.test(id)) return;
          var o = doc.createElement('option'); o.value = id; o.textContent = labelOf(id, names); sel.appendChild(o);
        });
        // Owner view only: reach every class in the school on request.
        var hidden = isOwner() && (showAllSchool() || shown.length < ids.length);
        if (hidden) { var os = doc.createElement('option'); os.value = SCHOOL; os.textContent = showAllSchool() ? 'Only my classes' : 'All school classes'; sel.appendChild(os); }
        var go = btn('Open this class', true);
        go.disabled = true; go.style.opacity = '.5';
        sel.onchange = function () {
          if (sel.value === SCHOOL) { setShowAllSchool(!showAllSchool()); if (navAllowed()) root.location.reload(); return; }
          go.disabled = !sel.value; go.style.opacity = sel.value ? '1' : '.5';
        };
        go.onclick = function () { if (sel.value) finish(sel.value); };
        card.append(h, sub, sel, go);
        sel.focus();
      }
      body.appendChild(wrap);
      showPicker();
    });
  }

  // For pages that read the class from the link (?class=) before anything else:
  // with no class in the link, ask first, then reload the page with the choice.
  // get(path) must return the value at a database path. Never resolves when it
  // asks (the page reloads); resolves when the link already names a class.
  function requireInUrl(get, access, workspace, allowAll) {
    var q = (new URLSearchParams(root.location.search).get('class') || '').trim();
    if (q) {
      // A class named in the link is this page's class only (if it is theirs). It never writes the shared class.
      var mine = access && (access.role === 'admin' || (access.classIds || []).indexOf(q) >= 0);
      if (mine && (SAFE.test(q) || (allowAll && q === ALL))) api.effective = q;
      return Promise.resolve(q);
    }
    var base = 'b3Games/workspaces/' + (workspace || 'b3-2026') + '/classes';
    var idsP = access && access.role === 'admin'
      ? get(base).then(function (all) {
          all = all || {};
          return Object.keys(all).filter(function (id) { return all[id] && all[id].active !== false; }).sort();
        })
      : Promise.resolve((access && access.classIds || []).filter(function (id) { return SAFE.test(id) && id !== '*'; }));
    return idsP.then(function (ids) {
      return Promise.all(ids.map(function (id) { return get(base + '/' + id + '/name').catch(function () { return null; }); }))
        .then(function (list) {
          var names = {}; ids.forEach(function (id, i) { names[id] = list[i] || String(id).toUpperCase(); });
          return choose({ ids: ids, names: names, requested: '-', reload: true, allowAll: !!allowAll });
        });
    });
  }

  // Pages with their own class dropdown: a teacher's pick there is the site-wide
  // class too, and the two classes are always spelled B3 ET / B3 WT.
  var SELECT_IDS = { classSelect: 1, classSel: 1, cls: 1, fClass: 1 };
  // More teacher-page class pickers the owner sees limited (they do not change the site-wide class).
  var LIMIT_IDS = { classSelect: 1, classSel: 1, cls: 1, fClass: 1, pointerClassChoice: 1, classChoice: 1, homeClassPick: 1, homeClassSelect: 1, fttTeacherQuickClass: 1, fttTeacherModalClass: 1, liveClassSelect: 1, launchClass: 1, progressClass: 1, wpnClass: 1 };
  function relabelOptions(scope) {
    try {
      Array.prototype.forEach.call(scope.querySelectorAll('select option[value="et"],select option[value="wt"]'), function (o) {
        var want = label(o.value);
        if (o.textContent !== want) o.textContent = want;
      });
    } catch (e) {}
  }
  // The owner's class dropdowns inside tools list only B3 ET and B3 WT (admin pages keep every class).
  // The option the page has selected is never removed, so a link to another class still shows it.
  // The owner sees only the classes they teach, plus an "All school classes" choice that reveals the rest.
  function limitOwnerDropdowns(scope) {
    try {
      if (/(?:^|\/)(?:admin|owner-admin)\.html$/.test(root.location.pathname) || !isOwner()) return;
      loadTaught();
      var expanded = showAllSchool();
      Object.keys(LIMIT_IDS).forEach(function (id) {
        var sel = scope.getElementById(id);
        if (!sel || sel.tagName !== 'SELECT') return;
        var stash = sel.__b3Stash || (sel.__b3Stash = []);
        var school = null;
        Array.prototype.forEach.call(sel.options, function (o) { if (o.value === SCHOOL) school = o; });
        var classOpts = Array.prototype.filter.call(sel.options, function (o) { return SAFE.test(o.value) && o.value !== ALL && o.value !== SCHOOL; });
        if (expanded) {
          while (stash.length) { var back = stash.shift(); if (!Array.prototype.some.call(sel.options, function (o) { return o.value === back.value; })) sel.insertBefore(back, school); }
        } else {
          var keep = mineOf(classOpts.map(function (o) { return o.value; }));
          if (keep.length) classOpts.forEach(function (o) {
            if (keep.indexOf(o.value) < 0 && o !== sel.options[sel.selectedIndex]) { stash.push(o); o.remove(); }
          });
        }
        var want = expanded ? 'Only my classes' : 'All school classes';
        if (stash.length || expanded) {
          if (!school) { school = scope.createElement('option'); school.value = SCHOOL; sel.appendChild(school); }
          if (school.textContent !== want) school.textContent = want;
        } else if (school) school.remove();
        if (sel.value !== SCHOOL) sel.__b3Prev = sel.value;
      });
    } catch (e) {}
  }
  function watchPage() {
    var doc = root.document;
    if (!doc || !doc.addEventListener || root.__b3ClassWatch) return;
    root.__b3ClassWatch = true;
    doc.addEventListener('change', function (e) {
      var t = e.target;
      if (t && t.tagName === 'SELECT' && t.value === SCHOOL) {
        // Not a class: flips between "my classes" and every class in the school, and keeps the current class.
        e.stopImmediatePropagation(); e.preventDefault();
        t.value = t.__b3Prev || ''; setShowAllSchool(!showAllSchool()); limitOwnerDropdowns(doc);
        return;
      }
      if (!e.isTrusted || !t || t.tagName !== 'SELECT' || !SELECT_IDS[t.id]) return;
      var v = t.value;
      if (SAFE.test(v || '') && t.selectedOptions && t.selectedOptions[0]) { var m = {}; m[v] = t.selectedOptions[0].textContent; setNames(m); }
      if (v === '' && t.id === 'fClass') v = ALL; // Activity History: "All classes"
      if (v === ALL || SAFE.test(v || '')) { if (v !== readSite()) setSite(v); api.effective = v; }
    }, true);
    var queued = false;
    // Safety net: if the page ever redraws these lists nonstop, stop trimming them instead of flickering forever.
    var runs = [], broken = false;
    function schedule() {
      if (queued || broken) return; queued = true;
      (root.requestAnimationFrame || root.setTimeout)(function () {
        queued = false;
        var now = Date.now(); runs.push(now);
        while (runs.length && now - runs[0] > 2000) runs.shift();
        if (runs.length > 40) { broken = true; try { console.warn('Class lists changed too often; the owner filter is switched off for this page.'); } catch (e) {} return; }
        relabelOptions(doc); limitOwnerDropdowns(doc);
      });
    }
    function start() {
      relabelOptions(doc); limitOwnerDropdowns(doc);
      root.addEventListener('b3-class-names', schedule);
      // Owner sign-in settles after the page loads: look again for a few seconds.
      var n = 0, t = root.setInterval(function () { limitOwnerDropdowns(doc); if (++n > 12) root.clearInterval(t); }, 1000);
      if (root.MutationObserver) new root.MutationObserver(schedule).observe(doc.body, { childList: true, subtree: true });
    }
    if (doc.body) start(); else doc.addEventListener('DOMContentLoaded', start, { once: true });
  }
  if (typeof document !== 'undefined') { watchPage(); watchOtherTabs(); }

  var api = {
    choose: choose, plan: plan, requireInUrl: requireInUrl, KEY: KEY,
    watchOtherTabs: watchOtherTabs,
    current: function () { var s = readSite(); return s === ALL ? readLast() : s; },
    label: label, setNames: setNames, pickable: pickable, isOwner: isOwner, getSite: readSite, getLast: readLast, setSite: setSite,
    startPeek: startPeek, endPeek: endPeek, peeking: function () { return !!peekId(); }, getShared: sharedSite,
    navAllowed: navAllowed, ready: ready, mineOf: mineOf, showAllSchool: showAllSchool, setShowAllSchool: setShowAllSchool, SCHOOL: SCHOOL,
    effective: '', allowAll: false
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.B3ClassGate = api;
})(typeof window === 'undefined' ? globalThis : window);
