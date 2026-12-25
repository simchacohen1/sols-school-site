/*
 * Student lock check. Every student page loads this one file, with the feature it is:
 *     <script defer src="../student-lock.js?v=20261220-ol6" data-feature="gematria"></script>
 * (data-feature="home" is the student home page: it never covers itself, it puts a lock on the locked tiles.)
 *
 * It follows the locks of ALL the student's classes (so of all his teachers) live, but only ONE class decides: the class
 * that is meeting now by its class times (class-meeting.js), else the class of the live lesson he is in, else the class he is signed in to,
 * else the class meeting now by its lock schedule. A lock in his other classes does
 * not cover him, and the cover names the class that locked it. The moment a feature is locked, even
 * for a student already inside the page, the page is covered by "Locked by your teacher" (within about a second of the
 * change reaching the browser); when it opens again the cover goes away. The rules are in student-lock-core.js.
 *
 * If the lock data cannot be read (no internet) the last known state is kept; with none, the page stays open (the server
 * refuses the actions that matter, for example in the Arcade).
 */
(function () {
  'use strict';
  if (window.__b3StudentLockLoaded) return;
  window.__b3StudentLockLoaded = true;
  var script = document.currentScript;
  var feature = script && script.getAttribute('data-feature') || '';
  // A page that serves two tiles (practice and ?mode=quiz) names the quiz tile's feature in data-feature-quiz.
  var featureQuiz = script && script.getAttribute('data-feature-quiz') || '';
  if (featureQuiz) { try { var qp = new URLSearchParams(location.search); if (qp.get('mode') === 'quiz' || qp.get('tool') === 'test-me') feature = featureQuiz; } catch (e) { /* practice tile */ } }
  var base = new URL('./', script && script.src || location.href);
  var WS = 'b3-2026', FB = 'https://www.gstatic.com/firebasejs/12.15.0/';
  // Our own identical copy first (school and home filters block gstatic.com, 21 Dec 2026); Firebase's own copy only if ours fails.
  function loadFb(file) { return load(new URL('vendor/firebase/12.15.0/' + file, base).href).catch(function () { return load(FB + file); }); }
  // The cache only covers the moment between two pages (the cover shows at once, before the network answers). It is short on purpose:
  // a locked picture that lives for half an hour keeps the whole site shut after the teacher has unlocked it.
  var CACHE_KEY = 'b3StudentLockCache', CACHE_MS = 90 * 1000;
  var listeners = [], locksByClass = {}, studentId = '', states = {}, core = null, started = false, readFailed = false, overrideSignature = '', classPointerLocked = false, lockReady = false, locksRead = false, followDb = null, myClassIds = null;

  function load(url) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script'); s.src = url; s.onload = resolve; s.onerror = reject; document.head.appendChild(s);
    });
  }
  // The school's clock (school-clock.js): locks, stars and timed openings follow the server's time, never this computer's own clock.
  if (!window.B3SchoolClock && !document.querySelector('script[src*="school-clock.js"]')) load(new URL('school-clock.js?v=20261215-1', base).href).catch(function () { /* own clock */ });
  function schoolNow() { return window.B3SchoolClock ? window.B3SchoolClock.now() : Date.now(); }
  window.addEventListener('b3:school-clock', function () { if (core && lockReady) evaluate(); });
  // My files opens in a new tab, where no lesson is running, so that tab does not know which class the boy is in right now. The page
  // that opens it adds ?liveClass=<class> (saved-work.js) and the lock check uses that class, as the lesson page does. Without it a
  // boy in several classes was covered by "Locked by your teacher" when ANY other class had Class Pointer locked.
  function openerClass() {
    if (feature !== 'class-pointer') return '';
    try { var id = new URLSearchParams(location.search).get('liveClass') || ''; return /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : ''; } catch (e) { return ''; }
  }
  // The class he is signed in to in this tab (the same one the page gate and the server go by).
  function signedInClass() {
    try { var id = String(sessionStorage.getItem('b3Games_studentClass') || '').trim(); return /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : ''; } catch (e) { return ''; }
  }
  // The name of the class that locked the page, for the cover. The rules let a boy read the name of the class he is signed in to; for
  // any other class (or until the name arrives) it is made from the id: b5_wt_afternoon -> "B5 WT Afternoon".
  var classNames = {}, nameAsked = {};
  function classLabel(cid) {
    if (classNames[cid]) return classNames[cid];
    if (cid === 'et' || cid === 'wt') return 'B3 ' + cid.toUpperCase();
    if (followDb && !nameAsked[cid]) {
      nameAsked[cid] = true;
      followDb.ref('b3Games/workspaces/' + WS + '/classes/' + cid + '/name').once('value').then(function (s) { if (s.val()) { classNames[cid] = String(s.val()); evaluate(); } }, function () { /* the id's words stay */ });
    }
    return cid.replace(/[_-]+/g, ' ').replace(/[A-Za-z0-9]+/g, function (w) { return /^(et|wt|b?\d+|et\d+|wt\d+)$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1); });
  }
  function emit() { listeners.slice().forEach(function (fn) { try { fn(states); } catch (e) { /* a listener must not stop the others */ } }); }

  // ---------- the cover ----------
  var cover = null, wasInert = false;
  function showCover(lockedBy) {
    if (!cover) {
      cover = document.createElement('div'); cover.id = 'b3StudentLockCover';
      cover.setAttribute('role', 'alertdialog'); cover.setAttribute('aria-live', 'assertive'); var lockedText = feature === 'multiplayer-center' ? 'Games are locked right now' : 'Locked by your teacher';
      cover.setAttribute('aria-label', lockedText);
      cover.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;' +
        'background:linear-gradient(160deg,#1e3a8a,#0f172a);color:#fff;text-align:center;font-family:system-ui,Segoe UI,Arial,sans-serif;padding:24px';
      var lock = document.createElement('div'); lock.textContent = '🔒'; lock.style.cssText = 'font-size:96px;line-height:1';
      var title = document.createElement('div'); title.textContent = lockedText; title.style.cssText = 'font-size:clamp(28px,6vw,52px);font-weight:800';
      var by = document.createElement('div'); by.id = 'b3StudentLockClass'; by.style.cssText = 'font-size:clamp(18px,3vw,26px);font-weight:700';
      var hint = document.createElement('div'); hint.id = 'b3StudentLockHint'; hint.style.cssText = 'font-size:18px;max-width:34em';
      cover.append(lock, title, by, hint);
      if (feature !== 'home') {
        var back = document.createElement('a'); back.href = new URL('index.html', base).href; back.textContent = 'Back to home';
        back.style.cssText = 'margin-top:10px;padding:14px 26px;border-radius:14px;background:#fff;color:#1e3a8a;font-weight:800;font-size:20px;text-decoration:none';
        cover.append(back);
      }
      document.documentElement.appendChild(cover);
    }
    var byText = lockedBy ? 'Locked for class: ' + classLabel(lockedBy) : '', hintText = lockedBy && lockedBy === meetingClass() ? 'This class is meeting now.' : lockedBy && Object.keys(locksByClass).length > 1 ? 'In a different class now? Go back to home and press “Change class”.' : '';
    var byEl = cover.querySelector('#b3StudentLockClass'), hintEl = cover.querySelector('#b3StudentLockHint');
    if (byEl && byEl.textContent !== byText) byEl.textContent = byText;
    if (hintEl && hintEl.textContent !== hintText) hintEl.textContent = hintText;
    // showCover runs every second while locked: a cover that was deleted or hidden from the browser's tools is put straight back.
    if (!cover.isConnected) document.documentElement.appendChild(cover);
    cover.hidden = false; cover.style.display = 'flex'; cover.style.visibility = 'visible'; cover.style.opacity = '1'; cover.style.pointerEvents = 'auto';   // the inline display would otherwise beat the hidden attribute
    if (document.body) {
      if (!document.body.hasAttribute('data-b3-lock-inert')) { wasInert = document.body.inert === true; document.body.setAttribute('data-b3-lock-inert', '1'); }
      document.body.inert = true;
    }
    document.documentElement.style.overflow = 'hidden';
    // Anything playing stops while the page is locked.
    Array.prototype.forEach.call(document.querySelectorAll('audio,video'), function (m) { try { m.pause(); } catch (e) { /* ignore */ } });
  }
  function hideCover() {
    if (cover) { cover.hidden = true; cover.style.display = 'none'; }
    if (document.body && document.body.hasAttribute('data-b3-lock-inert')) { document.body.removeAttribute('data-b3-lock-inert'); document.body.inert = wasInert; }
    document.documentElement.style.overflow = '';
  }

  // ---------- locked tiles on the student home page ----------
  var TILE_ALIAS = { 'gallery': 'class-gallery', 'tag': 'class-gallery', 'rashi': 'rashi-letters', 'shakla-vtarya': 'class-activities' };
  function decorateTiles() {
    Array.prototype.forEach.call(document.querySelectorAll('.game-card[data-game-id]'), function (card) {
      var id = card.getAttribute('data-tile-key') || card.getAttribute('data-game-id'), f = TILE_ALIAS[id] || id, st = states[f];
      var locked = !!(st && st.locked);
      card.toggleAttribute('data-teacher-locked', locked);
      if (locked) card.setAttribute('aria-disabled', 'true'); else card.removeAttribute('aria-disabled');
      var badge = card.querySelector('.b3-lock-badge');
      if (locked && !badge) {
        badge = document.createElement('span'); badge.className = 'b3-lock-badge'; badge.textContent = '🔒'; badge.setAttribute('aria-label', 'Locked by your teacher');
        badge.style.cssText = 'position:absolute;left:8px;top:8px;font-size:30px;z-index:3;filter:drop-shadow(0 1px 2px #0008)';
        if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
        card.appendChild(badge);
      } else if (!locked && badge) badge.remove();
      card.style.opacity = locked ? '0.55' : '';
    });
  }
  function toast(text) {
    var t = document.getElementById('b3StudentLockToast');
    if (!t) { t = document.createElement('div'); t.id = 'b3StudentLockToast'; t.setAttribute('role', 'status');
      t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483646;background:#0f172a;color:#fff;padding:14px 22px;border-radius:14px;font:700 18px system-ui,sans-serif;box-shadow:0 8px 30px #0006';
      document.documentElement.appendChild(t); }
    t.textContent = text; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(function () { t.hidden = true; }, 2500);
  }
  // ---------- "can't check locks" notice ----------
  // If the lock check cannot start (slow sign-in, no internet) it keeps trying every few seconds. After a few failed tries this small
  // bar appears in its OWN row at the top of the page (it pushes the page down, it never covers anything) and has a clear close button.
  // It goes away by itself the moment the check works.
  var noticeEl = null, noticeClosed = false;
  function showCheckNotice() {
    if (noticeClosed || !document.body || window.__B3_TEACHER_DEMO__ === true) return; // a teacher has no "your teacher's locks"
    if (!noticeEl) {
      noticeEl = document.createElement('div'); noticeEl.id = 'b3LockCheckNotice'; noticeEl.setAttribute('role', 'status');
      noticeEl.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:10px;box-sizing:border-box;width:100%;padding:4px 12px;background:#fef3c7;color:#78350f;border-bottom:1px solid #fcd34d;font:600 13px/1.3 system-ui,Segoe UI,Arial,sans-serif';
      var msg = document.createElement('span'); msg.textContent = "Can't check your teacher's locks right now. Trying again…";
      var x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Close this message');
      x.style.cssText = 'border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:0 4px';
      x.addEventListener('click', function () { noticeClosed = true; noticeEl.hidden = true; noticeEl.style.display = 'none'; });
      noticeEl.append(msg, x);
      document.body.insertBefore(noticeEl, document.body.firstChild);
    }
    noticeEl.hidden = false; noticeEl.style.display = 'flex';
  }
  function hideCheckNotice() {
    noticeClosed = false;
    if (noticeEl) { noticeEl.hidden = true; noticeEl.style.display = 'none'; }
  }
  window.addEventListener('b3-teacher-demo', hideCheckNotice);
  if (feature === 'home') {
    // A locked tile does not open (capture phase: before the tile's own click handling).
    document.addEventListener('click', function (e) {
      var card = e.target.closest && e.target.closest('.game-card[data-teacher-locked]');
      if (card) { e.preventDefault(); e.stopPropagation(); toast('🔒 Locked by your teacher'); }
    }, true);
    try { new MutationObserver(function () { decorateTiles(); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) { /* tiles are still decorated on every check */ }
  }

  // ---------- the class that is meeting now (class-meeting.js) ----------
  function meetingClass() { return meetingOn && window.B3ClassMeeting ? window.B3ClassMeeting.known(myClassIds, signedInClass()) : ''; }
  var meetingOn = false, meetingBusy = false;
  async function checkMeeting() {
    if (meetingBusy || !myClassIds || myClassIds.length < 2) return;
    meetingBusy = true;
    try {
      if (!window.B3ClassDay) await load(new URL('class-day.js?v=20261215-day1', base).href);
      if (!window.B3ClassMeeting) await load(new URL('class-meeting.js?v=20261224-hold1', base).href);
      meetingOn = await window.B3ClassMeeting.isBoy(studentId);
      if (meetingOn) { await window.B3ClassMeeting.refresh(myClassIds); evaluate(); }
    } catch (e) { /* no answer: what is known stays, and it is asked again */ }
    meetingBusy = false;
  }

  // ---------- deciding ----------
  // "Allow now": while the class is LOCKED the teacher let a tool through for a while. The big LOCK button locks the class AND every
  // tool here, so the allowance has to open this lock too, or the boy stays under the dark blue cover. The page gate (game-gate.js; on
  // the home page index.html) works out what is allowed, only while the class is locked and never in the emergency lock: B3LockAllow.
  // One allowed item can be several features here; a game without a page of its own is played in the Arcade.
  var ALLOW_OPENS = { 'posuk-practice-scroll': ['posuk-practice-scroll', 'chumash-quiz', 'record-mishnayos', 'record-mishnayos-quiz'], 'davening': ['chayus-meter'] };
  function allowedFeatures() {
    var a = window.B3LockAllow, out = {}, policy = window.B3ArcadeOpen;
    if (!a || a.locked !== true || !Array.isArray(a.ids)) return out;
    a.ids.forEach(function (id) {
      if (Object.prototype.hasOwnProperty.call(ALLOW_OPENS, id)) ALLOW_OPENS[id].forEach(function (f) { out[f] = true; });
      else if (core.FEATURES.some(function (f) { return f.id === id; })) out[id] = true;
      else if (policy && policy.isGame && policy.isGame(id)) out['multiplayer-center'] = true;
    });
    return out;
  }
  window.addEventListener('b3lock:allow', function () { evaluate(); });

  function evaluate() {
    if (!core) return;
    // A class of his that is meeting now by its class times decides, whatever class he picked. Otherwise the
    // locks come from the class the student is in right now: the live lesson's class, else the class he is signed in to, else the
    // class in session by its schedule. A lock in his OTHER classes does not count (most boys are in two or more classes, so one
    // locked class used to cover them in all of them). Only when none of these is known is a tool locked because ANY class locks it.
    var has = function (cid) { return !!cid && Object.prototype.hasOwnProperty.call(locksByClass, cid); };
    var now = schoolNow(), live = String(window.ClassPointerLiveClass || openerClass()), signedIn = signedInClass();
    // His own class's locks are still on the way: wait for them (they are read again by themselves), never judge by another class.
    if (!has(live) && signedIn && !has(signedIn) && (!myClassIds || myClassIds.indexOf(signedIn) >= 0)) return;
    var meeting = typeof core.contextClass === 'function' ? core.contextClass(locksByClass, live, now) : null,
      classNow = meetingClass(), current = has(classNow) ? classNow : !has(live) && has(signedIn) ? signedIn : meeting,
      list = current ? [locksByClass[current]] : Object.keys(locksByClass).map(function (k) { return locksByClass[k]; });
    states = core.evaluateStudent(list, now);
    // THE ONE LOCK (docs/ONE-LOCK-PLAN.md, step 6): once the owner's switch is on, the server's answer decides every feature, for all
    // his classes together (each class in its own time). The old class locks, stars and "Allow now" below no longer count.
    if (oneLockOn()) {
      var client = window.B3OneLockClient, one = {};
      core.FEATURES.forEach(function (f) { one[f.id] = { locked: !client.isOpen(oneLockState, f.id), kind: 'one-lock' }; });
      (core.GROUPS || []).forEach(function (g) {
        var open = core.FEATURES.some(function (f) { return f.group === g.id && !one[f.id].locked; });
        one[g.id] = { locked: !open, kind: 'one-lock' };
      });
      states = one;
    }
    // A live lesson opens Class Pointer for the class's boys by itself, through every lock (owner, 14 Dec 2026), like "Allow now"
    // for Class Pointer only: the rest stays locked. ClassPointerLiveClass is set by the lesson follower (activity-share.js) only
    // while his class has a live lesson, so when the lesson ends the lock is back as it was. The server checks the same.
    if (window.ClassPointerLiveClass && states['class-pointer'] && states['class-pointer'].locked) {
      states['class-pointer'] = Object.assign({}, states['class-pointer'], { locked: false, kind: 'lesson-live' });
    }
    // The allowance belongs to the class he is signed in to, so it counts only when that class decides.
    if (!oneLockOn() && current && current === signedIn) {
      Object.keys(allowedFeatures()).forEach(function (f) { if (states[f] && states[f].locked) states[f] = Object.assign({}, states[f], { locked: false, kind: 'allowed-now' }); });
    }
    // Tell the home page which class is teaching right now (live lesson or schedule, not just the one he is signed in to), so it can
    // sign him in to that class (see index.html).
    var nowClass = classNow || meeting || '';
    if ((window.B3CurrentClassId || '') !== nowClass) {
      window.B3CurrentClassId = nowClass;
      try { window.dispatchEvent(new Event('b3:current-class')); } catch (e) { /* ignore */ }
    }
    // Any page but home: go into the meeting class now (the home page does it by itself, see index.html).
    if (classNow && feature !== 'home' && signedIn && classNow !== signedIn) void window.B3ClassMeeting.move(classNow);
    var mine = states[feature];
    if (feature && feature !== 'home' && mine && mine.locked) {
      var lockFeature = core.FEATURES.filter(function (x) { return x.id === feature; })[0];
      showCover(oneLockOn() ? '' : current || Object.keys(locksByClass).filter(function (cid) { return lockFeature && core.featureState(locksByClass[cid], lockFeature, now).locked; })[0] || '');
    } else hideCover();
    // Class Pointer is spread over many pages (lesson overlay, whiteboard, share button), not one page of its own: while it
    // is locked those pieces are hidden everywhere, and the sharing code is told to leave the lesson and stop sharing.
    var pointerLocked = !!(states['class-pointer'] && states['class-pointer'].locked);
    if (pointerLocked !== classPointerLocked) {
      classPointerLocked = pointerLocked;
      var css = document.getElementById('b3ClassPointerLockStyle');
      if (pointerLocked && !css) {
        css = document.createElement('style'); css.id = 'b3ClassPointerLockStyle';
        css.textContent = '#fttActivityScreenShare,#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell{display:none!important}';
        (document.head || document.documentElement).appendChild(css);
      } else if (!pointerLocked && css) css.remove();
      try { window.dispatchEvent(new CustomEvent('b3lock:class-pointer', { detail: { locked: pointerLocked } })); } catch (e) { /* ignore */ }
    }
    // The older page gate (game-gate.js) honours a teacher's temporary unlock; tell it when one starts or ends.
    var sig = Object.keys(states).filter(function (k) { return states[k].kind === 'override-open'; }).join(',');
    if (sig !== overrideSignature) { overrideSignature = sig; try { window.dispatchEvent(new Event('b3lock:override')); } catch (e) { /* ignore */ } }
    if (feature === 'home') decorateTiles();
    emit();
  }
  function remember() {
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), id: studentId, locks: locksByClass })); } catch (e) { /* private mode */ }
  }

  // ---------- the one lock (shared/one-lock-client.js) ----------
  var oneLockState = null, oneLockWatch = null;
  function oneLockOn() { return !!(oneLockState && oneLockState.ready && oneLockState.on === true && window.B3OneLockClient); }
  function startOneLock(db) {
    if (oneLockWatch) return;
    var auth = window.firebase && window.firebase.auth && window.firebase.auth();
    if (!auth || !auth.currentUser) return;
    oneLockWatch = true;
    (window.B3OneLockClient ? Promise.resolve() : load(new URL('shared/one-lock-client.js?v=20261220-ol6', base).href)).then(function () {
      oneLockWatch = window.B3OneLockClient.watch({
        token: function () { var u = auth.currentUser; return u ? u.getIdToken() : Promise.resolve(''); },
        items: feature && feature !== 'home' ? [feature] : [],
        listen: function (path, cb) { var ref = db.ref(path), h = ref.on('value', cb, function () {}); return function () { ref.off('value', h); }; },
        onChange: function (state) { oneLockState = state; evaluate(); try { window.dispatchEvent(new Event('b3:one-lock')); } catch (e) { /* ignore */ } }
      });
    }).catch(function () { oneLockWatch = null; /* the old locks decide */ });
  }

  // ---------- Firebase ----------
  function firebaseLoading() { return !!document.querySelector('script[src*="firebasejs"],script[src*="firebase-"]'); }
  async function ensureFirebase() {
    // Other scripts on the page may be loading Firebase right now: wait for them instead of loading a second copy.
    for (var i = 0; i < 30 && !(window.firebase && window.firebase.database) && firebaseLoading(); i++) await new Promise(function (r) { setTimeout(r, 200); });
    if (window.B3GameGateAuthReady) { try { await window.B3GameGateAuthReady; } catch (e) { /* carry on */ } }
    var own = false;
    if (!window.firebase) await loadFb('firebase-app-compat.js');
    if (!window.firebase.database) await loadFb('firebase-database-compat.js');
    if (!window.firebase.auth) { await loadFb('firebase-auth-compat.js'); own = true; }
    if (!window.B3_FIREBASE_CONFIG) await load(new URL('firebase-config.js', base).href);
    if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
    if (own) {
      // The saved student sign-in comes back a moment after start; the database refuses reads before it does.
      var a = firebase.auth();
      await Promise.race([typeof a.authStateReady === 'function' ? a.authStateReady() : new Promise(function (r) { var off = a.onAuthStateChanged(function () { off(); r(); }); }), new Promise(function (r) { setTimeout(r, 8000); })]);
    }
    return firebase.database();
  }
  async function classIdsOf(db) {
    var snap = await db.ref('b3Games/students/' + studentId + '/memberships').once('value'), m = snap.val() || {}, ids = [];
    Object.keys(m).forEach(function (k) { var r = m[k]; if (r && r.active !== false && r.workspaceId === WS && /^[A-Za-z0-9_-]{1,100}$/.test(String(r.classId || '')) && ids.indexOf(r.classId) < 0) ids.push(r.classId); });
    if (!ids.length) {
      // Students from before classes (ET/WT) are found the way the rest of the site finds them.
      try {
        if (!window.FunTorahStudentClass) await load(new URL('student-class.js', base).href);
        var scope = await window.FunTorahStudentClass.resolve(db, studentId);
        if (scope && scope.workspaceId === WS && /^[A-Za-z0-9_-]{1,100}$/.test(scope.classId || '')) ids.push(scope.classId);
      } catch (e) { /* no class found: nothing to lock */ }
    }
    return ids;
  }
  // The locks of each class are followed live. A live read that fails (a sign-in that was not ready yet, a dropped connection, a
  // token refresh) used to end for good, leaving the last picture on screen: a class unlocked by the teacher stayed covered
  // until the student reloaded. Now a failed read is attached again after a few seconds, and every class is also read fresh
  // every 15 seconds, when the tab comes back, and when the network returns, so an unlock reaches every open tab by itself.
  var attached = {};
  function lockPath(cid) { return 'b3Games/workspaces/' + WS + '/classes/' + cid + '/locks'; }
  function applyLocks(cid, snap) {
    readFailed = false; lockReady = true; locksRead = true;
    locksByClass[cid] = core && core.withDefaults ? core.withDefaults(snap.val() || {}, cid) : (snap.val() || {});
    remember(); evaluate();
  }
  function attachLive(cid) {
    if (!followDb || attached[cid]) return;
    var ref = followDb.ref(lockPath(cid)), entry = { ref: ref, cb: null };
    entry.cb = ref.on('value', function (snap) { applyLocks(cid, snap); }, function () {
      readFailed = true; lockReady = true;   /* keep the last known state, and try again */
      try { ref.off('value', entry.cb); } catch (e) { /* already detached */ }
      delete attached[cid];
      setTimeout(function () { attachLive(cid); }, 3000);
    });
    attached[cid] = entry;
  }
  function refreshLocks() {
    if (!followDb) return;
    Object.keys(attached).forEach(function (cid) {
      followDb.ref(lockPath(cid)).once('value').then(function (snap) { applyLocks(cid, snap); }, function () { readFailed = true; });
    });
    Object.keys(locksByClass).forEach(function (cid) { if (!attached[cid]) attachLive(cid); });
  }
  var wired = false, checkFails = 0, RETRY_MS = Number(window.B3LockRetryMs) || 3000, NOTICE_AFTER_FAILS = 3;   // B3LockRetryMs: tests only
  async function follow() {
    var db = await ensureFirebase(), ids = await classIdsOf(db);
    followDb = db; myClassIds = ids;
    startOneLock(db);
    startClassTimer(db);
    Object.keys(locksByClass).forEach(function (k) { if (ids.indexOf(k) < 0) delete locksByClass[k]; });
    ids.forEach(attachLive);
    void checkMeeting();
    if (!ids.length) { lockReady = true; locksRead = true; }
    evaluate();
    if (wired) return;   // a retry must not stack a second set of timers and listeners
    wired = true;
    setInterval(function () { if (document.visibilityState !== 'hidden') void checkMeeting(); }, 15000);
    setInterval(function () { if (document.visibilityState !== 'hidden') refreshLocks(); }, 5000);   // a visible tab reads every 5 s on top of the live stream
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') refreshLocks(); });
    window.addEventListener('focus', refreshLocks);
    // Back / Forward can show this page again from the browser's back/forward cache exactly as it was left: read the locks again at once.
    window.addEventListener('pageshow', function (e) { if (e && e.persisted) { refreshLocks(); evaluate(); } });
    window.addEventListener('online', refreshLocks);
  }
  // The check used to give up for good if it failed to start (a sign-in that was slow to come back, a dropped connection while the
  // page loaded): the tool then stayed open with no lock check until a reload. Now it tries again every few seconds until it works.
  async function followUntilItWorks() {
    for (;;) {
      try {
        if (!core) {
          await load(new URL('student-lock-core.js', base).href + (script && /[?]/.test(script.src) ? '?' + script.src.split('?')[1] : ''));
          core = window.B3StudentLockCore;
          if (!core) throw new Error('lock rules did not load');
        }
        await follow();
        checkFails = 0; hideCheckNotice();
        return;
      } catch (error) {
        checkFails++; readFailed = true;
        console.warn('Student lock check could not start (try ' + checkFails + '); trying again.', error);
        if (checkFails >= NOTICE_AFTER_FAILS) showCheckNotice();
        await new Promise(function (r) { setTimeout(r, RETRY_MS); });
      }
    }
  }

  async function start() {
    if (started) return; started = true;
    try {
      if (!window.B3StudentLockCore) await load(new URL('student-lock-core.js', base).href + (script && /[?]/.test(script.src) ? '?' + script.src.split('?')[1] : ''));
      core = window.B3StudentLockCore;
      // What was known on the previous page: covers at once, before the network answers.
      try {
        var c = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
        if (core && c && c.id === studentId && Date.now() - c.at < CACHE_MS && c.locks) { locksByClass = c.locks; lockReady = true; locksRead = true; evaluate(); }
      } catch (e) { /* no cache */ }
    } catch (error) { console.warn('Student lock rules did not load yet; trying again.', error); }
    setInterval(evaluate, 1000);   // schedules and overrides start and end by the clock
    followUntilItWorks();           // not awaited: it keeps trying in the background
    startArcadeInvites();
  }

  // The teacher's class timer: a countdown strip at the top of every student page (class-timer-student.js). Not inside frames.
  var timerStarted = false;
  function startClassTimer(db) {
    if (timerStarted || window.top !== window) return;
    timerStarted = true;
    (window.B3ClassTimerStudent ? Promise.resolve() : load(new URL('class-timer-student.js?v=20261215-timer2', base).href))
      .then(function () { if (window.B3ClassTimerStudent) window.B3ClassTimerStudent.start(db, { base: base }); })
      .catch(function () { timerStarted = false; /* tried again on the next start */ });
  }

  // Game invitations and "who is online" for the Arcade: a pop-up on any student page (multiplayer/invites.js).
  // It stays quiet while the Arcade is locked for this student, and until his locks are known (no pop-up flash before the check).
  async function startArcadeInvites() {
    try {
      if (window.top !== window) return;
      if (!window.FTTArcadeInvites) await load(new URL('multiplayer/invites.js?v=20261201-invites2', base).href);
      window.FTTArcadeInvites.start({ base: base.href, isLocked: function () { return !lockReady || !!(states['multiplayer-center'] && states['multiplayer-center'].locked); } });
    } catch (e) { /* invitations are optional */ }
  }

  // The sharing code tells us which class's lesson the student is following; his locks then come from that class.
  window.addEventListener('b3:live-class', function () { evaluate(); });

  // ---------- who is the student ----------
  function whoIsHere() { try { return sessionStorage.getItem('b3Games_studentId') || ''; } catch (e) { return ''; } }
  function waitForStudent() {
    studentId = whoIsHere();
    if (studentId) return start();
    // Not signed in yet (the sign-in screen): keep checking, never cover a page with no student on it.
    var timer = setInterval(function () { studentId = whoIsHere(); if (studentId) { clearInterval(timer); start(); } }, 500);
    window.addEventListener('fttStudentSignedIn', function () { studentId = whoIsHere(); if (studentId) { clearInterval(timer); start(); } }, { once: true });
  }

  window.B3StudentLock = {
    feature: feature,
    isLocked: function (id) { return !!(states[id] && states[id].locked); },
    // The one lock's answer while the owner's switch is on (else null): the home page shows only what is open (index.html).
    oneLock: function () { return oneLockOn() ? oneLockState : null; },
    state: function (id) { return states[id] || null; },
    states: function () { return states; },
    // A teacher's temporary unlock is honoured by the older page gate too.
    overrideOpen: function (id) { return !!(states[id] && states[id].kind === 'override-open'); },
    // A tool inside its own weekly open window (e.g. Chayus Meter during davening). It stays open while the class is locked.
    // With a class id: asks that one class (a student in several classes works in the one he picked).
    scheduledOpen: function (id, classId) {
      if (classId && core && locksByClass[classId] && core.FEATURES) {
        var f = core.FEATURES.filter(function (x) { return x.id === id; })[0];
        return !!f && core.featureState(locksByClass[classId], f, schoolNow()).kind === 'scheduled-open';
      }
      return !!(states[id] && states[id].kind === 'scheduled-open');
    },
    onChange: function (fn) { listeners.push(fn); },
    get readFailed() { return readFailed; },
    // False until his teacher's locks were really read once: a page can keep its own loading screen up until then. A read that was
    // refused is not an answer (a page that signs him in again cuts off the first read; it is tried again 3 seconds later).
    get ready() { return locksRead; },
    // For tests and support: how many tries in a row failed to start the check (0 = working).
    checkFailures: function () { return checkFails; }
  };
  if (!feature) { console.warn('student-lock.js needs data-feature on its script tag.'); return; }
  waitForStudent();
})();
