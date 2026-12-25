/*
 * B3 student access gate — ET/WT aware
 *
 * Existing student pages already include this file. This version makes the
 * page use the SAME b3Games/siteSettings record as the B3 homepage, including:
 *   - Emergency master access (siteEnabled)
 *   - Individual activity switches
 *   - ET / WT Automatic, Unlock Now, Lock Now
 *   - Rabbi Cohen's New York automatic lock schedule
 *
 * It re-checks Firebase while the page remains open, so a teacher override
 * takes effect without requiring a new tab or a new login.
 */
(function () {
  "use strict";

  var databaseNamespace = "";
  function databaseUrl() {
    var stagingHost = location.hostname === "fun-torah-tools-staging.web.app" ||
      location.hostname === "fun-torah-tools-staging.firebaseapp.com";
    var stagingProject = window.B3_STAGING_FIREBASE_CONFIG?.projectId;
    if (stagingProject === "fun-torah-tools-staging" || stagingHost) {
      return String(window.B3_STAGING_FIREBASE_CONFIG?.databaseURL ||
        window.B3_FIREBASE_CONFIG?.databaseURL ||
        "https://fun-torah-tools-staging-default-rtdb.firebaseio.com").replace(/\/+$/, "");
    }
    var configured = String(window.B3_FIREBASE_CONFIG?.databaseURL ||
      "https://b3-games-default-rtdb.firebaseio.com");
    try {
      var parsed = new URL(configured);
      // Firebase's RTDB emulator accepts its namespace as a query parameter.
      // Keep the base URL path-only because callers append REST paths to it;
      // fetchJson adds the namespace alongside auth/cache-busting parameters.
      databaseNamespace = parsed.searchParams.get("ns") || "";
      parsed.search = "";
      return parsed.href.replace(/\/+$/, "");
    } catch (_) {
      databaseNamespace = "";
      return configured.replace(/\/+$/, "");
    }
  }
  var SETTINGS_PATH = "b3Games/siteSettings";
  // Phase 1: identify the whole B3 classroom without changing the live
  // settings path yet. Existing ET/WT values remain the within-class tracks.
  var WORKSPACE_ID = "b3-2026";
  try {
    WORKSPACE_ID = sessionStorage.getItem("b3Games_workspaceId") || WORKSPACE_ID;
    sessionStorage.setItem("b3Games_workspaceId", WORKSPACE_ID);
  } catch (error) {}
  window.B3_WORKSPACE_ID = WORKSPACE_ID;
  var TIME_ZONE = "America/New_York";
  var POLL_INTERVAL_MS = 10000;   // a visible tab looks again every 10 s (the live stream is the fast path); hidden tabs wait for the tab to return
  var STREAM_SILENT_MS = 45000;   // no message or keep-alive for this long: the settings stream is replaced
  var recheckPending = false;     // set when the page is shown again from the back/forward cache, until a fresh read answers
  // Bound slow Firebase reads while preserving the fail-closed decision.
  var FETCH_TIMEOUT_MS = 15000;
  var FIRST_LOAD_FAILSAFE_MS = 5500;
  var FAILED_CHECK_RETRY_MS = 4000;
  var failedCheckRetryTimer = null;
  // A slow or failed check is NOT a "closed" answer. The boy sees "Checking… (slow connection)" while the page keeps trying; after
  // this long without an answer he is told the server cannot be reached. "Closed" only ever comes from a real answer (decide()).
  var SLOW_CHECK_LIMIT_MS = 30000;
  var waitingSince = 0, waitingTimer = null, lastCheckRefused = false;
  var signInSetupFailed = false;  // Firebase's scripts did not load: the next retry loads them again
  var authReadyResolve;
  var authReadyPromise = new Promise(function (resolve) { authReadyResolve = resolve; });
  // Other student clients share this initialization instead of loading a second SDK.
  window.B3GameGateAuthReady = authReadyPromise;
  function markAuthReady() {
    if (!authReadyResolve) return;
    authReadyResolve();
    authReadyResolve = null;
  }

  // Pages only teachers may open (see decide). Must match the teacherOnly items in arcade-open-policy.js.
  var TEACHER_ONLY_PAGES = { "work-timer": true };
  // Tools the owner can hide from everyone with his ON/OFF switch (Owner Admin > Tools ON / OFF, siteSettings.games.<id> = false).
  // Boys and teachers then see "Coming soon" whatever is open for the class; the owner still gets in.
  var SCHOOL_SWITCH_PAGES = { "my-island": "My Island" };
  var scriptEl = document.currentScript;
  var gameId = scriptEl && (scriptEl.getAttribute("data-game-id") || scriptEl.getAttribute("data-b3-tool-id"));
  if (!gameId) {
    console.warn("B3 game gate: missing data-game-id; skipping access check.");
    return;
  }

  var rootBase = new URL("./", scriptEl.src);
  // Free browser speech for the Listen buttons inside activities (no site-wide Audio button, nothing spoken by itself).
  if (!document.querySelector('script[data-ftt-audio-mode]')) {
    var audioScript = document.createElement("script");
    audioScript.src = new URL("audio-mode.js?v=20261116-no-audio-button", rootBase).href;
    audioScript.defer = true;
    audioScript.setAttribute("data-ftt-audio-mode", "1");
    (document.head || document.documentElement).appendChild(audioScript);
  }

  // The school's clock (school-clock.js): every open / closed decision here uses the server's time, never this computer's own clock.
  var clockLoaded = null;
  if (!window.B3SchoolClock) {
    var clockScript = document.createElement("script");
    clockScript.src = new URL("school-clock.js?v=20261215-1", rootBase).href;
    clockLoaded = new Promise(function (resolve) { clockScript.onload = clockScript.onerror = resolve; setTimeout(resolve, 2500); });
    (document.head || document.documentElement).appendChild(clockScript);
  }
  function schoolNow() { return window.B3SchoolClock ? window.B3SchoolClock.now() : Date.now(); }
  async function schoolClockReady() { if (clockLoaded) await clockLoaded; if (window.B3SchoolClock) await window.B3SchoolClock.ready; }
  window.addEventListener("b3:school-clock", function () { if (lastSettings) checkNow(); });

  // Guest Mode (see guest-mode.js): one shared flag, loaded here so every page
  // that has this gate also gets the no-saving protection and the banner.
  function isGuestPreview() {
    try { return sessionStorage.getItem("b3Games_guest") === "1"; } catch (e) { return false; }
  }
  if (isGuestPreview() && !window.B3Guest) {
    var guestScript = document.createElement("script");
    guestScript.src = new URL("guest-mode.js?v=20261011-guest", rootBase).href;
    (document.head || document.documentElement).appendChild(guestScript);
  }
  var backHref = (scriptEl && scriptEl.getAttribute("data-back-href")) || new URL("index.html", rootBase).href;

  // Student rosters are intentionally not embedded in application code.

  // The class times and the class's lock (Keep to schedule / Locked / Open) are worked out in one file for every page: class-day.js.

  var hideStyle = document.createElement("style");
  hideStyle.id = "b3-gate-hide-style";
  hideStyle.textContent = "html{visibility:hidden !important;}";
  (document.head || document.documentElement).appendChild(hideStyle);

  var overlay = null;
  var lastSettings = null;
  var studentClassId = "";
  var classResolved = false;
  var studentActive = false;
  var assignedClass = null;
  var verifiedTeacherAccess = null;
  var teacherClassRecord = null;
  // Any teacher tool can open before Firebase restores the saved Google session.
  // Keep the page on the neutral loading state rather than flashing a false
  // student sign-in error while teacher authorization is still pending.
  var teacherCheckPending = !isGuestPreview();
  var requestInFlight = false;
  var refreshRequested = false;
  var firstDecisionMade = false;
  var firstLoadFailsafe = setTimeout(function () {
    if (firstDecisionMade) return;
    console.warn("B3 game gate: first access check is taking too long.");
    showWaiting();
  }, FIRST_LOAD_FAILSAFE_MS);
  var gateStartedAt = Date.now();

  function reveal() {
    var el = document.getElementById("b3-gate-hide-style");
    if (el && el.parentNode) el.parentNode.removeChild(el);
    document.documentElement.style.visibility = "visible";
  }

  function removeOverlay() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
  }

  function markFirstDecision() {
    firstDecisionMade = true;
    if (firstLoadFailsafe) {
      clearTimeout(firstLoadFailsafe);
      firstLoadFailsafe = null;
    }
  }

  // Pages that are live rooms (the Multiplayer Arcade) need to know the moment a lock starts so they can take the student
  // out of the room, not only cover the screen. Only a real lock counts here: not "Still checking access" or a sign-in problem.
  var gateLocked = false;
  function setGateLocked(value) {
    value = !!value;
    if (gateLocked === value) return;
    gateLocked = value;
    try { window.dispatchEvent(new CustomEvent("b3gate:state", { detail: { locked: gateLocked, gameId: gameId } })); } catch (err) {}
  }
  window.B3GameGate = { gameId: gameId, isLocked: function () { return gateLocked; }, setPlaying: setPlaying, canPlay: canPlay,
    // The one lock's answer while the owner's switch is on (else null): the Arcade lists only the games that are open.
    oneLock: function () { return oneLockOn() ? oneLockState : null; } };

  // Usage log (see usage-log.js): one tiny who/when/which-class record when a STUDENT opens a game or Class Activities.
  // Best effort: it runs after the page is already open, never waits for anything, shows nothing and swallows every error.
  var usageLogged = false;
  function recordUsage() {
    try {
      if (usageLogged || isGuestPreview() || !studentActive || !studentClassId) return;
      if (storedTeacherBypass() || (verifiedTeacherAccess && verifiedTeacherAccess.authorized)) return;
      var tool = gameId === "class-activities" ? "class-activities" : (["game-show", "multiplayer-center", "kodesh-construct", "gematria"].indexOf(gameId) !== -1 ? "game" : "");
      if (!tool) return;
      usageLogged = true;
      var classId = studentClassId, studentId = getStoredStudentId();
      setTimeout(function () {
        Promise.resolve().then(function () {
          return window.B3UsageLog ? null : loadOneScript(new URL("usage-log.js?v=20261203-usage1", rootBase).href);
        }).then(function () {
          return window.B3UsageLog && window.B3UsageLog.record({ tool: tool, classId: classId, by: studentId, game: tool === "game" ? gameId : undefined });
        }).catch(function () {});
      }, 2500);
    } catch (e) {}
  }

  function showOpen() {
    lastClosed = null;
    stopWaiting();
    setGateLocked(false);
    markFirstDecision();
    reveal();
    removeOverlay();
    showTeacherDemoTag();
    updateTimeTag();
    recordUsage();
  }

  // "Teacher demo": a small tag for a teacher (or the owner) on a boys' page. It sits inside the teacher bar at the top, which has
  // its own row; a page without that bar gets one thin row of its own, so the tag never covers anything.
  var NOT_A_DEMO = { "class-pointer": true, "work-timer": true, "chavrusa": true, "class-gallery": true, "gallery": true };
  var demoTag = null, demoTagTimer = null, demoTagTries = 0;
  function isTeacherDemo() {
    if (NOT_A_DEMO[gameId] || !(verifiedTeacherAccess && verifiedTeacherAccess.authorized) || window.self !== window.top) return false;
    try { if (window.B3SiteSettings && window.B3SiteSettings.getActingStudent && window.B3SiteSettings.getActingStudent()) return false; } catch (e) {}
    return true;
  }
  function placeTeacherDemoTag() {
    if (!isTeacherDemo() || !document.body) {
      if (demoTag) { var old = demoTag.parentNode; demoTag.remove(); if (old && old.id === "b3TeacherDemoRow") old.remove(); demoTag = null; }
      return;
    }
    if (!demoTag) {
      demoTag = document.createElement("span");
      demoTag.id = "b3TeacherDemoTag"; demoTag.textContent = "Teacher demo";
      demoTag.title = "You are playing as a teacher. Nothing you do here counts for any boy.";
      demoTag.style.cssText = "display:inline-block;flex:none;padding:4px 10px;border-radius:999px;background:#fef3c7;color:#92400e;border:1px solid #fcd34d;font:800 12px Arial,sans-serif;white-space:nowrap";
    }
    var bar = document.getElementById("fttTeacherQuickBar"), row = document.getElementById("b3TeacherDemoRow");
    if (bar && !bar.hidden) {
      if (demoTag.parentNode !== bar) bar.appendChild(demoTag);
      if (row) row.remove();
    } else if (++demoTagTries > 8) {   // no teacher bar on this page (it normally comes within a moment)
      if (!row) {
        row = document.createElement("div"); row.id = "b3TeacherDemoRow";
        row.style.cssText = "display:flex;justify-content:center;box-sizing:border-box;width:100%;padding:4px;position:relative";
        document.body.insertBefore(row, document.body.firstChild);
      }
      if (demoTag.parentNode !== row) row.appendChild(demoTag);
    }
  }
  function showTeacherDemoTag() {
    if (demoTagTimer || !isTeacherDemo()) return;
    // Pages without their own teacher check (My Homework) start their demo on this.
    window.__B3_TEACHER_DEMO__ = true;
    try { window.dispatchEvent(new Event("b3-teacher-demo")); } catch (e) {}
    placeTeacherDemoTag();
    pageTookTeacherForBoy();
    demoTagTimer = setInterval(function () { placeTeacherDemoTag(); pageTookTeacherForBoy(); }, 500);
  }
  // A tool that decided too early (before the teacher's sign-in was confirmed) goes on with the boy whose sign-in was left in this tab,
  // and would save the teacher's play to him. Such a page says so (__B3_PAGE_AS_BOY__): it is opened again, now as the teacher. The
  // second time the boy's old sign-in is also taken out of this tab. Never more than twice a minute, so it cannot go round and round.
  function pageTookTeacherForBoy() {
    if (window.__B3_PAGE_AS_BOY__ !== true || !isTeacherDemo()) return false;
    var KEY = "b3DemoOpenAgain", now = Date.now(), seen = null;
    try { seen = JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch (e) {}
    if (!seen || seen.path !== location.pathname || now - seen.at > 60000) seen = { path: location.pathname, at: now, times: 0 };
    if (seen.times >= 2) return false;
    seen.times++;
    try {
      if (seen.times === 2) ["b3Games_studentId", "b3Games_studentName", "b3Games_classPin", "posukPractice_studentId", "posukPractice_studentName"].forEach(function (k) { sessionStorage.removeItem(k); });
      sessionStorage.setItem(KEY, JSON.stringify(seen));
    } catch (e) { return false; }
    window.__B3_PAGE_AS_BOY__ = false;
    location.reload();
    return true;
  }

  // ── Time left today: a small countdown in the corner of a game with a daily limit, and a friendly warning at 1 minute left.
  // It reads the same state the gate already keeps live (the teacher's +5 minutes reaches it within a moment). The corner box has
  // its own reserved spot (bottom right) and the warning closes by itself after a few seconds, or with its ✕.
  var timeCorner = null, timeRoom = null, timeTagEl = null, timeWarnEl = null, timeTagTimer = null, timeWarned = false, timeWarnTimer = null, arcadeCountedAt = 0;
  function removeTimeTag() {
    if (timeTagTimer) { clearInterval(timeTagTimer); timeTagTimer = null; }
    clearTimeout(timeWarnTimer);
    if (timeCorner && timeCorner.parentNode) timeCorner.parentNode.removeChild(timeCorner);
    if (timeRoom && timeRoom.parentNode) timeRoom.parentNode.removeChild(timeRoom);
    timeCorner = timeRoom = timeTagEl = timeWarnEl = null;
  }
  function timeLeftText(left) {
    if (left >= 300) return Math.ceil(left / 60) + " min left today";
    var s = Math.ceil(left), m = Math.floor(s / 60);
    return m + ":" + String(s % 60).padStart(2, "0") + " left today";
  }
  function updateTimeTag() {
    var key = "";
    try { key = itemKey(); } catch (e) { key = ""; }
    if (!key || !studentActive || isGuestPreview() || !window.B3ArcadeOpen || !arcadeState || arcadeState.unreadable || !window.B3ArcadeOpen.isGame(key) || overlay) { removeTimeTag(); return; }
    var left = window.B3ArcadeOpen.timeLeftSeconds(arcadeState, key, arcadeStudentId, arcadeUsage[key] || 0, schoolNow());
    if (left === null) { removeTimeTag(); return; }
    // Between the 5-second counting steps, show the seconds that have really passed while he plays.
    if (Date.now() - arcadeCountedAt < 6000) left -= Math.min(4, (Date.now() - arcadeCountedAt) / 1000);
    left = Math.max(0, left);
    if (!timeCorner) {
      timeCorner = document.createElement("div");
      timeCorner.id = "b3-time-corner";
      timeCorner.setAttribute("data-overlap-ok", "small corner time tag with its own reserved spot");
      // A strip along the bottom edge, left of the "Share My Screen" pill (bottom right) and right of the back button (bottom left), with a
      // spacer under the page so the page's own content stays clear of it.
      timeCorner.style.cssText = "position:fixed;right:190px;bottom:6px;z-index:2147483000;display:flex;flex-direction:row;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px;font-family:Arial,sans-serif;pointer-events:none;max-width:max(220px,calc(100vw - 400px))";
      timeRoom = document.createElement("div");
      timeRoom.id = "b3-time-room"; timeRoom.setAttribute("aria-hidden", "true"); timeRoom.style.cssText = "height:48px;pointer-events:none";
      (document.body || document.documentElement).appendChild(timeRoom);
      timeTagEl = document.createElement("div");
      timeTagEl.id = "b3-time-left";
      timeTagEl.setAttribute("role", "status");
      timeTagEl.style.cssText = "background:#fff7ed;color:#9a3412;border:2px solid #fdba74;border-radius:999px;padding:5px 12px;font-weight:800;font-size:14px;box-shadow:0 2px 8px rgba(0,0,0,.15)";
      timeCorner.appendChild(timeTagEl);
      (document.body || document.documentElement).appendChild(timeCorner);
      timeTagTimer = setInterval(updateTimeTag, 1000);
    }
    timeTagEl.textContent = "⏱ " + timeLeftText(left);
    timeTagEl.style.background = left <= 60 ? "#fee2e2" : "#fff7ed";
    if (left > 60) timeWarned = false;   // more time was given: warn again when it runs low
    else if (left > 0 && !timeWarned) {
      timeWarned = true;
      var item = window.B3ArcadeOpen.ITEMS.filter(function (i) { return i.id === key; })[0];
      showTimeWarning("1 minute left of " + (item ? item.name : "this game") + " today");
    }
  }
  function showTimeWarning(text) {
    if (!timeCorner) return;
    if (timeWarnEl && timeWarnEl.parentNode) timeWarnEl.parentNode.removeChild(timeWarnEl);
    timeWarnEl = document.createElement("div");
    timeWarnEl.id = "b3-time-warning";
    timeWarnEl.setAttribute("role", "alert");
    timeWarnEl.style.cssText = "pointer-events:auto;display:flex;align-items:center;gap:8px;background:#fef3c7;color:#78350f;border:2px solid #f59e0b;border-radius:14px;padding:8px 10px 8px 14px;font-weight:800;font-size:15px;box-shadow:0 4px 14px rgba(0,0,0,.2)";
    var msg = document.createElement("span"); msg.textContent = "⏳ " + text;
    var x = document.createElement("button"); x.type = "button"; x.textContent = "✕"; x.setAttribute("aria-label", "Close");
    x.style.cssText = "border:0;background:#fff;border-radius:50%;width:24px;height:24px;cursor:pointer;font-weight:800";
    var el = timeWarnEl;
    x.addEventListener("click", function () { if (el.parentNode) el.parentNode.removeChild(el); });
    el.append(msg, x);
    timeCorner.insertBefore(el, timeTagEl);
    clearTimeout(timeWarnTimer);
    timeWarnTimer = setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 9000);
  }

  // No answer yet: cover the page (nothing opens without a real answer), but never call it "closed".
  function stopWaiting() { waitingSince = 0; clearTimeout(waitingTimer); waitingTimer = null; }
  function showWaiting() {
    if (!waitingSince) waitingSince = firstDecisionMade ? Date.now() : gateStartedAt;
    var left = waitingSince + SLOW_CHECK_LIMIT_MS - Date.now();
    clearTimeout(waitingTimer);
    if (left > 0) {
      waitingTimer = setTimeout(showWaiting, left);
      showClosed("Checking… (slow connection)", "We are still checking if this is open for you. Please wait, this page keeps trying by itself.", gateLocked, "waiting");
    } else if (lastCheckRefused) {
      // The server did answer: it does not accept this sign-in. His internet is fine, so do not send him to check it.
      showClosed("Please sign in again", "The server did not accept your sign-in. Go back to Fun Torah Tools, sign out, and sign in again.", gateLocked, "waiting");
    } else {
      showClosed("Can't reach the server", "Check your internet. This page keeps trying and opens by itself when the connection is back.", gateLocked, "waiting");
    }
  }

  // Which class closed or locked the page. Only the class he is signed in to decides, and most boys are in two or more classes, so the
  // cover names it. The name is read only when a cover needs it (never while the gate is checking); until then the id's words show.
  var classNames = {}, classNameAsked = {}, studentClassCount = 0;
  function gateClassLabel(id, noRead) {
    if (classNames[id]) return classNames[id];
    if (id === "et" || id === "wt") return "B3 " + id.toUpperCase();
    if (!noRead && !classNameAsked[id]) {
      classNameAsked[id] = true;
      fetchJson(databaseUrl() + "/b3Games/workspaces/" + encodeURIComponent(WORKSPACE_ID) + "/classes/" + encodeURIComponent(id) + "/name.json").then(function (name) {
        if (!name) return;
        classNames[id] = String(name);
        if (lastClosed && studentClassId === id) nameClosedClass(lastClosed.title, lastClosed.isLock, lastClosed.waiting);
      }).catch(function () { classNameAsked[id] = false; });
    }
    return id.replace(/[_-]+/g, " ").replace(/[A-Za-z0-9]+/g, function (w) { return /^(et|wt|b?\d+|et\d+|wt\d+)$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1); });
  }
  function nameClosedClass(title, isLock, waiting) {
    var line = overlay && overlay.querySelector("#b3GateClass");
    if (!line) return;
    // Not for "still checking", the owner's emergency lock or "Coming soon" (every class) or a boy's own used-up minutes.
    var byClass = isLock === true && !waiting && studentActive && studentClassId && !/^You.ve used your /.test(title) && title !== "Fun Torah Tools is closed" && title !== "Coming soon";
    line.style.display = byClass ? "block" : "none";
    line.textContent = byClass ? "Closed for class: " + gateClassLabel(studentClassId) + (meetingNow === studentClassId ? ". It is meeting now." : studentClassCount > 1 ? ". In a different class now? Go back and press “Change class”." : "") : "";
  }

  // The other class of his that is meeting now, while he is being moved into it; and the meeting class once he is in it.
  var meetingMove = "", meetingResult = "", meetingNow = "";
  var lastClosed = null;
  function showClosed(title, message, isLock, waiting) {
    lastClosed = { title: title, message: message, isLock: isLock, waiting: waiting };
    removeTimeTag();
    // The independently authenticated Pointer lesson remains usable above a
    // locked activity. Closing that activity must not freeze the teacher video.
    document.querySelectorAll("audio,video").forEach(function(media){
      if(media.closest('#fttTeacherLessonOverlay'))return;
      try{media.pause();}catch(error){}
    });
    markFirstDecision();
    if (!waiting) stopWaiting();
    setGateLocked(isLock === true);
    reveal();
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "b3-gate-overlay";
      overlay.style.cssText =
        "position:fixed;inset:0;z-index:2147483635;background:#f5f7fa;" +
        "display:flex;align-items:center;justify-content:center;font-family:Arial,sans-serif;" +
        "text-align:center;padding:24px;color:#1f2937;";
      overlay.innerHTML =
        '<div style="max-width:560px;background:white;border-radius:22px;padding:38px 32px;box-shadow:0 18px 45px rgba(0,0,0,.16)">' +
          '<div id="b3GateIcon" style="font-size:58px;margin-bottom:14px">🔒</div>' +
          '<h1 id="b3GateTitle" style="margin:0 0 12px;font-size:32px"></h1>' +
          '<p id="b3GateMessage" style="margin:0 0 24px;font-size:18px;line-height:1.5;color:#4b5563"></p>' +
          '<p id="b3GateClass" style="display:none;margin:-10px 0 24px;font-size:18px;line-height:1.5;font-weight:700;color:#1f2937"></p>' +
          '<a href="' + String(backHref).replace(/&/g,"&amp;").replace(/"/g,"&quot;") + '" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#1f2937;color:white;text-decoration:none;font-weight:700">Back to Fun Torah Tools</a>' +
          '<a id="b3GateHub" style="display:none;margin-left:10px;padding:12px 20px;border-radius:12px;background:#2563eb;color:white;text-decoration:none;font-weight:700">Back to the games</a>' +
        '</div>';
      (document.body || document.documentElement).appendChild(overlay);
    }
    var t = overlay.querySelector("#b3GateTitle");
    var m = overlay.querySelector("#b3GateMessage");
    var icon = overlay.querySelector("#b3GateIcon");
    if (icon) icon.textContent = waiting ? "⏳" : "🔒";
    // The Arcade says one thing whichever lock caused it (site lock, class lock, schedule, game switched off).
    if (isLock === true && !waiting && gameId === "multiplayer-center" && title !== "Games are closed right now" && !/^You.ve used your /.test(title) && !/^This class |^It’s class time/.test(title)) title = "Games are locked right now";
    // A single game's page (game.html, playground.html): the way back to the games hub stays on the screen, nothing sends him there by itself.
    var hub = overlay.querySelector("#b3GateHub");
    if (hub) {
      var onGamePage = gameId === "multiplayer-center" && !/[/]multiplayer[/](index.html)?$/.test(location.pathname);
      hub.style.display = onGamePage ? "inline-block" : "none";
      if (onGamePage) hub.href = "index.html" + location.search.replace(/([?&])(game|b3Multiplayer[A-Za-z]*|b3Computer[A-Za-z]*)=[^&]*&?/g, "$1").replace(/[?&]$/, "");
    }
    if (t) t.textContent = title || "Fun Torah Tools is locked";
    if (m) m.textContent = message || "Your class cannot use this activity right now.";
    nameClosedClass(title, isLock, waiting);
  }

  // Direct Gallery links select from verified teacher assignments, never B3 defaults.
  function galleryAssignedIds() {
    return verifiedTeacherAccess && verifiedTeacherAccess.authorized &&
      verifiedTeacherAccess.role === "teacher"
      ? (verifiedTeacherAccess.classIds || []).filter(function(id){return /^[A-Za-z0-9_-]{1,100}$/.test(id);})
      : [];
  }
  function resolveGalleryTeacherClass() {
    if(gameId!=="class-gallery" || !verifiedTeacherAccess ||
       !verifiedTeacherAccess.authorized || verifiedTeacherAccess.role!=="teacher") return false;
    var ids=galleryAssignedIds(), chosen=new URLSearchParams(location.search).get("class")||"";
    if(ids.includes(chosen))return false;
    if(ids.length===1){
      var target=new URL(location.href);
      target.searchParams.set("class",ids[0]);
      location.replace(target.href);
      return true;
    }
    return false;
  }
  // A teacher who opens any tool without a class picks one of their own classes here, then continues into the tool.
  function showTeacherClassChoices() {
    var ids=galleryAssignedIds();
    showClosed("Choose your class",ids.length?"Select one of your classes to open this tool.":"No classes are assigned to this teacher. Open this tool from your Teacher Center.");
    var panel=overlay&&overlay.querySelector("#b3GateMessage");
    if(!panel)return;
    var wrap=document.createElement("div");
    wrap.style.cssText="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:15px";
    ids.forEach(function(id){
      var btn=document.createElement("button");
      btn.type="button";
      btn.textContent=id==="et"?"B3 ET":id==="wt"?"B3 WT":id.replace(/[-_]/g," ");
      btn.style.cssText="border:0;border-radius:10px;padding:12px 18px;background:#2563eb;color:white;font:bold 16px Arial;cursor:pointer";
      btn.addEventListener("click",function(){
        var target=new URL(location.href);
        target.searchParams.set("class",id);
        location.assign(target.href);
      });
      // Show the class's real name once it loads; the code stays as the fallback if it cannot be read.
      fetchJson(databaseUrl()+"/b3Games/workspaces/"+encodeURIComponent(WORKSPACE_ID)+"/classes/"+encodeURIComponent(id)+"/name.json").then(function(name){
        if(typeof name==="string"&&name.trim())btn.textContent=name.trim().slice(0,60);
      }).catch(function(){});
      wrap.appendChild(btn);
    });
    panel.appendChild(wrap);
  }

  function hiddenByOwner(settings) {
    return !!SCHOOL_SWITCH_PAGES[gameId] && !!(settings && settings.games) && settings.games[gameId] === false;
  }
  // A page behind "Coming soon" may open its own pop-up, which would sit above the cover and block its Back button: close it.
  function closePagePopups() {
    if (!hiddenByOwner(lastSettings) || !lastClosed || lastClosed.title !== "Coming soon") return;
    document.querySelectorAll("dialog[open]").forEach(function (d) { try { d.close(); } catch (e) {} });
  }
  function storedTeacherBypass() {
    return Boolean(verifiedTeacherAccess && verifiedTeacherAccess.authorized &&
      verifiedTeacherAccess.role === "admin");
  }

  function loadOneScript(url) {
    return new Promise(function(resolve,reject){
      var script=document.createElement("script");script.src=url;
      script.onload=resolve;script.onerror=function(e){script.remove();reject(e);};document.head.appendChild(script);
    });
  }
  // If gstatic.com is blocked (some school networks), fall back to the copy hosted on this site.
  // Firebase scripts: our own identical copy (vendor/firebase/<version>/) first, because some home filters block
  // gstatic.com (21 Dec 2026); Firebase's own copy only if ours cannot load (for example a version we do not keep).
  function loadAuthScript(url) {
    var m=/gstatic\.com\/firebasejs\/([\d.]+)\/(firebase-[a-z]+(?:-compat)?\.js)$/.exec(url);
    if(!m) return loadOneScript(url);
    return loadOneScript(new URL("vendor/firebase/"+m[1]+"/"+m[2],rootBase).href).catch(function(){ return loadOneScript(url); });
  }
  function waitForFirebaseAuthState(auth) {
    if (auth && typeof auth.authStateReady === "function") return auth.authStateReady();
    if (!auth || typeof auth.onAuthStateChanged !== "function") return Promise.resolve();
    // Firebase v8 does not expose authStateReady(). Its first observer callback
    // is the signal that persisted auth has been restored (including null for a
    // signed-out browser). Do not let private REST reads race that restoration.
    return new Promise(function(resolve, reject) {
      var unsubscribe = null, finished = false;
      function finish(error) {
        if (finished) return;
        finished = true;
        if (unsubscribe) unsubscribe();
        if (error) reject(error); else resolve();
      }
      try {
        unsubscribe = auth.onAuthStateChanged(function() { finish(); }, finish);
        // Some SDK/test implementations invoke the initial callback inline.
        if (finished && unsubscribe) unsubscribe();
      } catch (error) { finish(error); }
    });
  }
  async function watchTeacherAccess() {
    signInSetupFailed = false;
    try {
      // Let the page's own Firebase scripts finish before supplying missing ones.
      if(document.readyState === "loading") await new Promise(function(resolve){document.addEventListener("DOMContentLoaded",resolve,{once:true});});
      // Add missing Firebase pieces in the SAME version the page already uses.
      // Mixing versions (for example 12.x auth on a 10.x page) silently stops
      // the page's database from connecting, so nothing loads or saves.
      if(!window.firebase) await loadAuthScript("https://www.gstatic.com/firebasejs/12.15.0/firebase-app-compat.js");
      var sdk=String(window.firebase.SDK_VERSION||"12.15.0"),major=parseInt(sdk,10)||12,suffix=major>=9?"-compat.js":".js";
      var base="https://www.gstatic.com/firebasejs/"+sdk+"/firebase-";
      if(!window.firebase.auth) await loadAuthScript(base+"auth"+suffix);
      if(!window.firebase.database) await loadAuthScript(base+"database"+suffix);
      if(!window.B3_FIREBASE_CONFIG) await loadAuthScript(new URL("firebase-config.js",rootBase).href);
      if(!window.firebase.apps.length) window.firebase.initializeApp(window.B3_FIREBASE_CONFIG);
      if(!window.B3SiteSettings) await loadAuthScript(new URL("site-settings.js?v=20261215-day1",rootBase).href);
      await waitForFirebaseAuthState(window.firebase.auth());
      markAuthReady();
      window.B3SiteSettings.onAuthStateChanged(function(user,authorized,access){
        markAuthReady();
        teacherCheckPending=false;
        verifiedTeacherAccess=authorized?access:null;
        if(resolveGalleryTeacherClass())return;
        checkNow();
      });
    } catch(error){
      markAuthReady();
      signInSetupFailed=true;
      teacherCheckPending=false;
      console.warn("Teacher access could not be verified",error);
      checkNow();
    }
  }

  // The page to return to after the home page's student sign-in, in the form the home page accepts (folder/page.html?query).
  function signInReturnPath() {
    if (location.origin !== rootBase.origin || location.pathname.indexOf(rootBase.pathname) !== 0) return "";
    var rel = location.pathname.slice(rootBase.pathname.length);
    if (/\/$/.test(rel)) rel += "index.html";
    var ok = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\.html(\?[A-Za-z0-9_=&%.-]*)?$/;
    if (ok.test(rel + location.search)) return rel + location.search;
    return ok.test(rel) ? rel : "";
  }
  // Signed-out visitor on a tool page: go to the normal student sign-in on the home page (top window only).
  var sentToSignIn = false;
  function sendToStudentSignIn() {
    var top = false; try { top = window.top === window.self; } catch (e) { top = false; }
    if (!top) return false;
    if (sentToSignIn) return true;
    sentToSignIn = true;
    var back = signInReturnPath();
    try { if (back) sessionStorage.setItem("b3StudentReturnTo", back); } catch (e) {}
    location.replace(new URL("index.html", rootBase).href);
    return true;
  }

  function getStoredStudentId() {
    return sessionStorage.getItem("b3Games_studentId") || sessionStorage.getItem("posukPractice_studentId") || "";
  }

  function getStoredClass() {
    var c = sessionStorage.getItem("b3Games_studentClass") || sessionStorage.getItem("weeklyQuiz_classId") || "";
    return String(c || "").trim();
  }

  async function fetchJson(url) {
    var params = new URLSearchParams();
    params.set("_", String(Date.now()));
    if (databaseNamespace) params.set("ns", databaseNamespace);
    // Firebase's REST API accepts Firebase ID tokens using the `auth` query
    // parameter. Use the current signed-in user's token so private rules can
    // authorize this gate's narrow reads. Public settings continue to work
    // before authentication is available.
    try {
      // Do not race this against a short timer: the protected profile and
      // membership reads below must never fall back to anonymous requests
      // just because Firebase's scripts or persisted auth state initialize
      // more slowly than the page. watchTeacherAccess resolves this promise
      // after initialization (or its catch path if initialization fails).
      await authReadyPromise;
      var auth = window.firebase && window.firebase.auth && window.firebase.auth();
      if (auth && typeof auth.authStateReady === "function") await auth.authStateReady();
      var user = auth && auth.currentUser;
      if (user && typeof user.getIdToken === "function") params.set("auth", await user.getIdToken());
    } catch (_) {
      // Firebase may not have initialized yet; public gate settings can still
      // load, and a later auth-state callback will retry protected reads.
    }
    var target = url + (url.indexOf("?") >= 0 ? "&" : "?") + params.toString();

    // Never allow a Firebase request to hang forever. A hung request used to
    // leave the entire page hidden because the gate was waiting for a decision.
    return new Promise(function (resolve, reject) {
      var settled = false;
      var controller = new AbortController();
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        controller.abort();
        reject(new Error("Access check timed out"));
      }, FETCH_TIMEOUT_MS);

      fetch(target, { cache: "no-store", signal: controller.signal }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      }).then(function (data) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(data);
      }).catch(function (err) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  let followLoader=null;
  let followActivityOpen=false;
  async function startFollowTeacherListener(classId,studentId) {
    if (!classId || !studentId || isGuestPreview() || verifiedTeacherAccess?.authorized) return;
    if (!followLoader) {
      followLoader = loadOneScript(new URL("follow-teacher/core.js?v=20261221-chazara-cycle",rootBase).href)
        .then(()=>loadOneScript(new URL("follow-teacher/student.js?v=20261206-follow-reattach1",rootBase).href))
        .catch(error=>{followLoader=null;throw error;});
    }
    return followLoader.then(()=>{
      if (studentActive && studentClassId===classId &&
          getStoredStudentId()===studentId) {
        return window.FTTFollowStudent?.start({workspaceId:WORKSPACE_ID,classId,studentId});
      }
    }).catch(error=>console.warn("Follow Teacher not available",error));
  }

  // Live push for the student's own class record (new classes keep their lock in classes/<id>/access and siteEnabled, which
  // need a signed-in read). Re-opened with a fresh sign-in token when Firebase ends the stream (tokens last an hour).
  var classWatch = { id: "", sources: [], timer: null };
  // Every tool and game (arcade-open-policy.js): each item is CLOSED unless the teacher opened it (or set it to open by default
  // for the class). arcadeState = { gamesLocked, itemAccess } read from the class's multiplayerCenter record.
  var arcadeState = null, arcadeTimer = null, arcadeWatch = { id: "", offs: [], timer: null };
  var ARCADE_LEAVES = ["gamesLocked", "itemAccess", "schedule"];
  // Daily minutes: this boy's play time today per game (seconds), counted only while he is really playing (this page open, visible,
  // and touched within the last minute). Saved in small steps at multiplayerCenter/.../classes/<c>/gameTime/<day>/<studentId>/<game>.
  var arcadeStudentId = "", arcadeDay = "", arcadeUsage = {}, arcadePending = {}, arcadeClock = null, arcadeLastActive = Date.now(), arcadeLastVerdict = null;
  // Class Pointer opens by itself while the teacher has a live lesson for the class, and closes when it ends (same "live" test as the
  // lesson page: not older than 4 hours, heartbeat within 3 minutes, teacher not offline for 2+ minutes).
  var lessonRows = null, lessonTimer = null;
  // THE ONE LOCK (docs/ONE-LOCK-PLAN.md, step 6). Once the owner's switch is on, what is open comes from the server (oneLockStatus),
  // the same answer the server checks: shared/one-lock-client.js. Switch off, or no answer yet: the old locks below decide, as before.
  var oneLockWatch = null, oneLockState = null, oneLockWarned = "";
  // Started once the boy's Firebase sign-in is ready, without holding up the gate. While the first answer is on its way the page stays
  // covered (decide() waits); a failed answer lets the old locks decide.
  function startOneLock() {
    if (oneLockWatch || isGuestPreview()) return;
    var auth = window.firebase && window.firebase.auth && window.firebase.auth();
    if (!auth || !auth.currentUser) return;
    oneLockWatch = true;
    (window.B3OneLockClient ? Promise.resolve() : loadOneScript(new URL("shared/one-lock-client.js?v=20261220-ol6", rootBase).href)).then(function () {
      if (!window.B3OneLockClient) { oneLockWatch = null; return; }
      oneLockWatch = window.B3OneLockClient.watch({
        token: function () { var u = auth.currentUser; return u ? u.getIdToken() : Promise.resolve(""); },
        items: [gameId],
        listen: function (path, cb) {
          var db = window.firebase.database && window.firebase.database(), ref = db && db.ref(path);
          if (!ref) return function () {};
          var h = ref.on("value", cb, function () {});
          return function () { ref.off("value", h); };
        },
        onChange: function (state) { oneLockState = state; if (lastSettings && !requestInFlight) decide(lastSettings); try { window.dispatchEvent(new Event("b3:one-lock")); } catch (e) {} }
      });
    }).catch(function () { oneLockWatch = null; oneLockState = { ready: false, failed: true }; if (lastSettings) redecide(); /* the old locks decide */ });
  }
  // The new lock's first answer is on its way: wait for it (the page stays as it is) instead of judging by the old locks.
  function oneLockPending() { return !!oneLockWatch && typeof oneLockWatch === "object" && (!oneLockState || (!oneLockState.ready && !oneLockState.failed)); }
  function oneLockOn() { return !!(oneLockState && oneLockState.ready && oneLockState.on === true && window.B3OneLockClient); }
  // The page under the new lock: open exactly when the server says so (daily minutes still count); closed with one plain line.
  function decideByOneLock() {
    // The item: this page's own, or in the Arcade the game being played (game.html?game=x), or the Arcade hub itself.
    var page = itemKey() || gameId, client = window.B3OneLockClient, open = client.isOpen(oneLockState, page);
    // An assigned homework task opens its own page while Homework itself is open (plan, decision 6).
    if (!open && homeworkLink() && client.isOpen(oneLockState, "homework")) open = true;
    if (!open) {
      oneLockWarned = "";
      if (oneLockState.emergency) showClosed("Everything is closed right now", "Check back soon!", true);
      else showClosed((page === "multiplayer-center" ? "Games are" : "This is") + " closed right now", "Ask your teacher.", true);
      closePagePopups();
      return;
    }
    var key = itemKey();
    if (key && arcadeState && !arcadeState.unreadable && window.B3ArcadeOpen) {
      var left = window.B3ArcadeOpen.timeLeftSeconds(arcadeState, key, arcadeStudentId, arcadeUsage[key] || 0, schoolNow());
      if (left === 0) {
        var usedItem = window.B3ArcadeOpen.ITEMS.filter(function (i) { return i.id === key; })[0], mins = window.B3ArcadeOpen.limitMinutes ? window.B3ArcadeOpen.limitMinutes(arcadeState, key) : 0;
        showClosed("You've used your " + (mins ? mins + (mins === 1 ? " minute of " : " minutes of ") : "time for ") + (usedItem ? usedItem.name : "this game") + " today", "Your time is up for today. You can play again tomorrow, or ask your teacher for a little more time.", true);
        return;
      }
    }
    // One minute before it closes by the clock: a friendly warning (plan, decision 10); the next check closes it.
    var closes = client.closesAt(oneLockState, page), mark = page + ":" + closes;
    if (closes && closes - Date.now() <= 60000 && closes > Date.now() && oneLockWarned !== mark) {
      oneLockWarned = mark;
      showTimeWarning("This closes in 1 minute. Save your work.");
    } else if (closes && closes - Date.now() > 60000) {
      clearTimeout(oneLockWarnTimer); oneLockWarnTimer = setTimeout(redecide, Math.min(closes - Date.now() - 59000, 2147000000));
    }
    showOpen();
  }
  var oneLockWarnTimer = null;
  function lessonIsLive() {
    if (!lessonRows || typeof lessonRows !== "object") return false;
    var now = schoolNow();
    return Object.keys(lessonRows).some(function (key) {
      var row = lessonRows[key];
      if (!row || typeof row !== "object" || row.roomId !== key || !isFinite(row.createdAt)) return false;
      if (now - row.createdAt >= 14400000) return false;
      if (isFinite(row.teacherOfflineAt) && now - row.teacherOfflineAt >= 120000) return false;
      if (isFinite(row.lastSeenAt) && now - row.lastSeenAt >= 180000) return false;
      return true;
    });
  }
  // The Class Pointer page itself, for a boy of a class whose teacher has a live lesson right now (see decide()).
  function lessonOpensPointer() {
    if (gameId !== "class-pointer" || !studentActive || !studentClassId || !lessonIsLive()) return false;
    if ((lastSettings || {}).siteEnabled === false) return false;   // the owner's emergency lock still wins
    if (studentClassId === "et" || studentClassId === "wt") return gameIsEnabledForClass(lastSettings || {}, studentClassId);
    return !!(assignedClass && window.B3StudentTools && window.B3StudentTools.granted(assignedClass, "class-pointer"));
  }
  function lessonPath(classId) { return "b3Games/workspaces/" + encodeURIComponent(WORKSPACE_ID) + "/classes/" + encodeURIComponent(classId) + "/classPointerSessions"; }
  function arcadeBase(classId) { return databaseUrl() + "/multiplayerCenter/workspaces/" + encodeURIComponent(WORKSPACE_ID) + "/classes/" + encodeURIComponent(classId); }
  function closeArcadeWatch() {
    arcadeWatch.offs.forEach(function (off) { try { off(); } catch (e) {} });
    arcadeWatch.offs = []; arcadeWatch.id = ""; clearTimeout(arcadeWatch.timer);
  }
  // Live push through the page's own database connection (no extra browser connections): a teacher's Open / Close reaches the
  // boys within a moment. The 10 second check above stays as the fallback.
  function watchArcadeLive(classId) {
    if (isGuestPreview() || document.visibilityState === "hidden") return;
    if (arcadeWatch.id === classId && arcadeWatch.offs.length) return;
    closeArcadeWatch();
    if (!(window.firebase && window.firebase.apps && window.firebase.apps.length && window.firebase.database)) return;
    arcadeWatch.id = classId;
    try {
      var db = window.firebase.database();
      ARCADE_LEAVES.forEach(function (leaf) {
        var ref = db.ref("multiplayerCenter/workspaces/" + WORKSPACE_ID + "/classes/" + classId + "/" + leaf), first = true;
        var cb = ref.on("value", function () {
          if (first) { first = false; return; }
          clearTimeout(arcadeWatch.timer); arcadeWatch.timer = setTimeout(checkNow, 150);
        }, function () {});
        arcadeWatch.offs.push(function () { ref.off("value", cb); });
      });
      if (gameId === "class-pointer") {
        var lessonRef = db.ref(lessonPath(classId)), lessonFirst = true;
        var lessonCb = lessonRef.on("value", function (snap) {
          var was = lessonIsLive(); lessonRows = snap.val();
          if (lessonFirst) { lessonFirst = false; if (was === lessonIsLive()) return; }
          if (was === lessonIsLive()) return;
          clearTimeout(arcadeWatch.timer); arcadeWatch.timer = setTimeout(checkNow, 150);
        }, function () {});
        arcadeWatch.offs.push(function () { lessonRef.off("value", lessonCb); });
      }
      var schoolRef = db.ref("multiplayerCenter/workspaces/" + WORKSPACE_ID + "/schoolDefaults"), schoolFirst = true;
      var schoolCb = schoolRef.on("value", function (snap) {
        if (arcadeState) arcadeState.school = snap.val();
        if (schoolFirst) { schoolFirst = false; return; }
        clearTimeout(arcadeWatch.timer); arcadeWatch.timer = setTimeout(checkNow, 150);
      }, function () {});
      arcadeWatch.offs.push(function () { schoolRef.off("value", schoolCb); });
    } catch (e) { arcadeWatch.id = ""; }
  }
  // A timer ran out or the game changed: decide again with what is known. While a check is reading (it starts by forgetting who he
  // is) nothing is decided here, that check decides when it is done: deciding in between covered an open page for a moment.
  // The same while "Checking… (slow connection)" is up (waitingSince): only a real answer may replace it.
  function redecide() { if (lastSettings && !requestInFlight && !waitingSince) decide(lastSettings); }
  // One page can hold several games (the Playground: Regular Tag, Reverse Tag, Manhunt). It says which game he is really in, and
  // when a round is going: only that game's own daily minutes run, and only during its rounds. The lobby, waiting for players and
  // the other games on the page never use up a game's minutes. Pages that never say anything count as before.
  var playingNow = null;
  function setPlaying(game, inRound) {
    var key = String(game || ""), known = !!(window.B3ArcadeOpen && window.B3ArcadeOpen.isKnown(key) && window.B3ArcadeOpen.isGame(key));
    var was = playingNow;
    playingNow = { key: key, known: known, counts: known && inRound === true };
    if ((!was || was.key !== key || was.known !== known)) redecide();
  }
  // The game he is in has closed for him (its minutes are used up, or the teacher closed it). The page takes him out of that game
  // itself and says why, instead of a cover that comes and goes; the other games on the page stay open to him. However it was
  // noticed: this page's own count, the live copy of his minutes, or the regular check. True when the page did it (it has then
  // told us through setPlaying, and that decided again).
  function endedThatGame() {
    var was = playingNow;
    if (!was || !was.known) return false;
    try { window.dispatchEvent(new CustomEvent("b3gate:time-up", { detail: canPlay(was.key) })); } catch (e) {}
    return playingNow !== was;
  }
  // May he start or join this game on this page right now? { open, message }. A game with no entry of its own is not stopped here.
  function canPlay(game) {
    var policy = window.B3ArcadeOpen, key = String(game || ""), yes = { open: true, message: "" };
    if (!studentActive || isGuestPreview() || !policy || !policy.isKnown(key) || !arcadeState || arcadeState.unreadable) return yes;
    if (oneLockOn()) {
      var gameName = policy.ITEMS.filter(function (i) { return i.id === key; })[0].name;
      if (!window.B3OneLockClient.isOpen(oneLockState, key)) return { open: false, message: gameName + " is closed right now. Pick another game." };
      if (policy.timeLeftSeconds(arcadeState, key, arcadeStudentId, arcadeUsage[key] || 0, schoolNow()) === 0) return { open: false, message: "You've used your time for " + gameName + " today. Pick another game." };
      return yes;
    }
    var r = policy.evaluateFor(listNow(), key, arcadeStudentId, arcadeUsage[key] || 0, schoolNow());
    if (r.open) return yes;
    var name = policy.ITEMS.filter(function (i) { return i.id === key; })[0].name;
    if (r.reason === "time-used") return { open: false, message: "You've used your " + r.limitMinutes + (r.limitMinutes === 1 ? " minute" : " minutes") + " of " + name + " today. Pick another game." };
    if (teacherOverrideOpen() || followActivityOpen || (window.B3LockAllow && window.B3LockAllow.ids.indexOf(key) !== -1)) return yes;
    return { open: false, message: name + " is closed right now. Pick another game." };
  }
  // The item this page is about: its gate id, or for the Games pages the game being opened (game.html?game=x), or "" for the
  // Games hub itself (it is open while at least one game is).
  function itemKey() {
    if (gameId !== "multiplayer-center") return gameId;
    if (playingNow && playingNow.known) return playingNow.key;
    var game = new URLSearchParams(location.search).get("game") || "";
    return window.B3ArcadeOpen && window.B3ArcadeOpen.isKnown(game) && window.B3ArcadeOpen.isGame(game) ? game : "";
  }
  // Homework a teacher gave stays reachable, but ONLY while that homework is really assigned to this boy. A link carrying
  // ?hw=<assignment>&hwItem=<item> is not trusted by itself: the Homework Portal is asked (verifyHomework, below) whether this boy has
  // that assignment, still open (assigned, in progress or sent back), containing that item, and that the item belongs on THIS page.
  // Any doubt (no sign-in, no answer, wrong page, finished, removed) means the page stays closed.
  var homeworkState = { key: "", ok: false };
  var HOMEWORK_PAGES = { posuk: "record_pesukim", mishnayos: "record-mishnayos", rashiLetters: "rashi-letters", chazara: "chazara", shorashim: "shorashim", weeklyQuiz: "weekly-quiz" };
  function homeworkParams() {
    var p = new URLSearchParams(location.search), ok = /^[A-Za-z0-9_-]{1,100}$/;
    return ok.test(p.get("hw") || "") && ok.test(p.get("hwItem") || "") ? { id: p.get("hw"), item: p.get("hwItem") } : null;
  }
  function homeworkLink() {
    var h = homeworkParams();
    return !!h && homeworkState.ok === true && homeworkState.key === h.id + "/" + h.item;
  }
  async function verifyHomework(studentId) {
    var h = homeworkParams();
    homeworkState = { key: h ? h.id + "/" + h.item : "", ok: false };
    if (!h) return;
    try {
      if (!window.HomeworkCommon) await loadOneScript(new URL("assignment-center/homework-common.js", rootBase).href);
      var pin = sessionStorage.getItem("b3Games_classPin") || "";
      if (!window.HomeworkCommon || !pin) return;
      var res = await window.HomeworkCommon.call({ action: "studentList", studentId: studentId, studentName: sessionStorage.getItem("b3Games_studentName") || "", pin: pin, classId: studentClassId });
      var mine = (res && res.assignments || []).filter(function (a) { return a && a.id === h.id; })[0];
      if (!mine || ["assigned", "in_progress", "returned"].indexOf(mine.status) === -1) return;
      var item = (mine.items || []).filter(function (i) { return i && i.id === h.item; })[0];
      var dir = item && HOMEWORK_PAGES[item.type];
      if (dir && location.pathname.indexOf("/" + dir + "/") !== -1) homeworkState.ok = true;
    } catch (homeworkError) { homeworkState.ok = false; }
  }
  // Open right now? Missing, unreadable or unloaded data means closed. A page whose id is not in the catalog is not gated here.
  function arcadeVerdict() {
    if (!window.B3ArcadeOpen) return { open: false, reason: "unloaded" };
    var key = itemKey();
    if (key && !window.B3ArcadeOpen.isKnown(key)) return { open: true, reason: "not-gated" };
    if (key === "class-pointer" && lessonIsLive()) { clearTimeout(lessonTimer); lessonTimer = setTimeout(redecide, 30000); return { open: true, until: 0, reason: "lesson-live", key: key }; }
    if (!arcadeState || arcadeState.unreadable) return { open: false, reason: "unreadable" };
    var r = key ? window.B3ArcadeOpen.evaluateFor(listNow(), key, arcadeStudentId, arcadeUsage[key] || 0, schoolNow()) : { open: window.B3ArcadeOpen.anyGameOpen(listNow(), schoolNow()), until: 0 };
    clearTimeout(arcadeTimer);
    // A timer ends by the clock: look again the moment it runs out.
    if (r.open && r.until > 0) arcadeTimer = setTimeout(redecide, Math.min(Math.max(r.until - schoolNow(), 0) + 300, 2147000000));
    r.key = key;
    return r;
  }
  // In class only the games close (arcade-open-policy.js closesInClass), unless the class closes the whole site (class-day.js).
  function closesInClass() { var p = window.B3ArcadeOpen; return p && p.closesInClass ? p.closesInClass(gameId) : gameId === "multiplayer-center" || gameId === "my-island"; }
  // The class's open/closed list as it counts right now: outside the school day everything is open except what the teacher closed.
  function listNow() { return Object.assign({}, arcadeState, { free: !!lastSettings && classStatus(lastSettings, studentClassId).free === true }); }
  // Is this page open for this boy's class right now (class-day.js)? ET and WT from the site settings, every other class from its own lock and times.
  function classStatus(settings, classId) {
    var day = window.B3ClassDay;
    if (!day) return { open: false, reason: "unknown", until: 0, next: 0 };
    return day.status({ classId: classId, game: closesInClass(), settings: { classAccess: settings && settings.classAccess }, access: assignedClass && assignedClass.access,
      siteEnabled: assignedClass ? assignedClass.siteEnabled : undefined, schedule: arcadeState && arcadeState.schedule }, schoolNow());
  }
  // A class time starting or ending, or a choice running out, happens by the clock: look again at that moment.
  var classTimer = null;
  function watchClassClock() {
    clearTimeout(classTimer);
    if (!window.B3ClassDay || !studentActive || !studentClassId) return;
    var s = classStatus(lastSettings, studentClassId), at = [s.until, s.next].filter(function (t) { return t > schoolNow(); }).sort(function (a, b) { return a - b; })[0];
    if (at) classTimer = setTimeout(redecide, Math.min(at - schoolNow() + 300, 2147000000));
  }
  function classClosedText(s) {
    if (s.reason === "class" && !s.wholeSite) return ["It’s class time", "Games open again at " + window.B3ClassDay.clock(s.until) + ". Your teacher can open a game for you during class."];
    if (s.reason === "class") return ["It’s class time", "Your tools open again at " + window.B3ClassDay.clock(s.until) + ". Your teacher can open a tool for you during class."];
    if (studentClassId === "et" || studentClassId === "wt") return [(studentClassId === "et" ? "B3 ET" : "B3 WT") + " is locked right now", "Your teacher can open your class. This page checks again every few seconds."];
    return ["Your class is locked", "Your teacher can reopen your class."];
  }
  // Pages with no class tool switch of their own (Chayus Meter, Davening, Homework, Chavrusa, Name Picker, Word Bank): only the teacher's open/closed counts.
  // A teacher-only page (Work Timer) needs no class tool switch either: a teacher always gets in.
  function arcadeOnlyItem() { return TEACHER_ONLY_PAGES[gameId] === true || !!(window.B3ArcadeOpen && window.B3ArcadeOpen.isArcadeOnly && window.B3ArcadeOpen.isArcadeOnly(gameId)); }
  function arcadeIsOpen() { arcadeLastVerdict = arcadeVerdict(); return arcadeLastVerdict.open; }
  // "Allow now" (lock-allow-core.js): while the class is LOCKED the teacher let this item through for a while, even if it is
  // closed in the normal list. Only while the class is locked; the emergency lock and tool switches still win (checked in decide).
  // Also tells the Games hub which games are let through (window.B3LockAllow + the "b3lock:allow" event).
  var allowTimer = null;
  function allowedDuringLock() {
    var core = window.B3LockAllowCore, now = schoolNow(), info = { locked: false, ids: [], free: false }, through = false;
    if (core && studentActive && studentClassId && arcadeState && !arcadeState.unreadable && lastSettings) {
      var emergency = lastSettings.siteEnabled === false;
      var mine = classStatus(lastSettings, studentClassId), locked = !mine.open;
      info.free = mine.free === true;   // the Games hub shows its list by this
      info.locked = locked && !emergency;
      info.ids = info.locked ? core.allowedIds(arcadeState.itemAccess, now) : [];
      through = core.letsThrough({ locked: locked, emergency: emergency, itemAccess: arcadeState.itemAccess, key: itemKey(), now: now });
      // An allowance ends by the clock: look again the moment the first one runs out.
      clearTimeout(allowTimer);
      if (info.ids.length) {
        var soonest = core.allowedUntil(arcadeState.itemAccess, info.ids[0], now);
        allowTimer = setTimeout(redecide, Math.min(Math.max(soonest - now, 0) + 300, 2147000000));
      }
    }
    var sig = JSON.stringify(info), old = window.B3LockAllow ? JSON.stringify(window.B3LockAllow) : "";
    window.B3LockAllow = info;
    if (sig !== old) { try { window.dispatchEvent(new Event("b3lock:allow")); } catch (e) {} }
    return through;
  }
  // The daily-minutes clock for a game page: counts only real play, saves small steps, and closes the game for him when time is up.
  function startArcadeClock(classId) {
    if (arcadeClock || isGuestPreview() || !window.B3ArcadeOpen) return;
    var touch = function () { arcadeLastActive = Date.now(); };
    ["pointerdown", "pointermove", "keydown", "touchstart", "wheel"].forEach(function (name) { window.addEventListener(name, touch, { passive: true }); });
    var flush = function () {
      // Every second is saved under the game it was played in, also when he has gone to another game since.
      Object.keys(arcadePending).forEach(function (game) {
        var add = arcadePending[game]; delete arcadePending[game];
        try {
          window.firebase.database().ref("multiplayerCenter/workspaces/" + WORKSPACE_ID + "/classes/" + classId + "/gameTime/" + arcadeDay + "/" + arcadeStudentId + "/" + game)
            .transaction(function (v) { return Math.min(86400, (Number(v) || 0) + add); }, function () {}, false);
        } catch (e) { arcadePending[game] = (arcadePending[game] || 0) + add; }
      });
    };
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
    window.addEventListener("pagehide", flush);
    arcadeClock = setInterval(function () {
      var today = window.B3ArcadeOpen.dayKey(schoolNow());
      if (arcadeDay && today !== arcadeDay) { flush(); arcadeDay = today; arcadeUsage = {}; redecide(); return; }
      var key = itemKey();
      if (!key || !window.B3ArcadeOpen.isGame(key) || !arcadeState || arcadeState.unreadable) return;
      if (!window.B3ArcadeOpen.limitMinutes(arcadeState, key)) return;
      var v = arcadeLastVerdict;
      if (playingNow && !playingNow.counts) return;   // the lobby, waiting for players, or a game with no minutes of its own
      if (!v || !v.open || v.key !== key || document.visibilityState !== "visible" || Date.now() - arcadeLastActive > 60000) return;
      arcadeUsage[key] = (arcadeUsage[key] || 0) + 5; arcadePending[key] = (arcadePending[key] || 0) + 5; arcadeCountedAt = Date.now();
      updateTimeTag();
      if (arcadePending[key] >= 15) flush();
      var left = window.B3ArcadeOpen.timeLeftSeconds(arcadeState, key, arcadeStudentId, arcadeUsage[key], schoolNow());
      if (left !== null && left <= 0) {
        flush();
        redecide();
      }
    }, 5000);
  }
  function watchClassLive(classId, classPath) {
    if (typeof EventSource !== "function" || isGuestPreview() || classId === "et" || classId === "wt") return;
    // A hidden tab's background checks must not reopen the streams it released (they reopen when the tab is visible).
    if (document.visibilityState === "hidden") return;
    if (classWatch.id === classId && classWatch.sources.length) return;
    classWatch.id = classId;
    classWatch.sources.forEach(function (s) { try { s.close(); } catch (e) {} });
    classWatch.sources = [];
    var auth = window.firebase && window.firebase.auth && window.firebase.auth();
    var user = auth && auth.currentUser;
    if (!user || typeof user.getIdToken !== "function") return;
    user.getIdToken().then(function (token) {
      if (classWatch.id !== classId) return;
      ["access", "siteEnabled"].forEach(function (leaf) {
        var first = true, url = classPath + "/" + leaf + ".json?auth=" + encodeURIComponent(token) + (databaseNamespace ? "&ns=" + encodeURIComponent(databaseNamespace) : "");
        var src = new EventSource(url);
        var changed = function () { if (first) { first = false; return; } clearTimeout(classWatch.timer); classWatch.timer = setTimeout(checkNow, 250); };
        src.addEventListener("put", changed); src.addEventListener("patch", changed);
        src.addEventListener("auth_revoked", function () { try { src.close(); } catch (e) {} classWatch.id = ""; setTimeout(checkNow, 1000); });
        src.addEventListener("cancel", function () { try { src.close(); } catch (e) {} classWatch.id = ""; setTimeout(checkNow, 1000); });
        src.onerror = function () { if (src.readyState === 2) { classWatch.id = ""; setTimeout(checkNow, 5000); } };
        classWatch.sources.push(src);
      });
    }).catch(function () { classWatch.id = ""; });
  }

  // Each open stream holds one of the browser's ~6 connections to the database host. Hidden tabs release theirs, so a
  // student with several tool tabs open cannot starve the access check (and freeze every page) with idle streams.
  function closeClassWatch() {
    closeArcadeWatch();
    classWatch.sources.forEach(function (s) { try { s.close(); } catch (e) {} });
    classWatch.sources = [];
    classWatch.id = "";
    clearTimeout(classWatch.timer);
  }

  async function resolveStudentClass() {
    var studentId=getStoredStudentId(), storedClass=getStoredClass();
    studentActive=false;assignedClass=null;studentClassId="";
    if(!studentId)return "";
    var rows=await Promise.all([
      fetchJson(databaseUrl()+"/b3Games/students/"+encodeURIComponent(studentId)+"/profile.json"),
      fetchJson(databaseUrl()+"/b3Games/students/"+encodeURIComponent(studentId)+"/memberships.json")
    ]);
    var profile=rows[0],memberships=rows[1]||{};
    if(profile && profile.active===false)return "";
    var valid=Object.values(memberships).filter(function(m){return m&&m.active!==false&&m.workspaceId===WORKSPACE_ID&&m.classId;});
    studentClassCount=valid.length;
    var match=valid.find(function(m){return m.classId===storedClass;})||(valid.length===1?valid[0]:null);
    if(match)studentClassId=String(match.classId);
    else if(!Object.keys(memberships).length){
      var legacy=await fetchJson(databaseUrl()+"/posukPractice/allowedStudents/"+encodeURIComponent(studentId)+".json");
      if(legacy&&legacy.active!==false&&["et","wt"].includes(legacy.classId))studentClassId=legacy.classId;
    }
    if(!studentClassId)return "";
    // The class that is meeting now decides, whatever class he picked (class-meeting.js): he is signed in to it and the page loads again.
    meetingMove="";meetingNow="";
    if(valid.length>1){
      if(!window.B3ClassDay)await loadOneScript(new URL("class-day.js?v=20261215-day1",rootBase).href);
      if(!window.B3ClassMeeting)await loadOneScript(new URL("class-meeting.js?v=20261224-hold1",rootBase).href);
      await authReadyPromise;
      var meeting=await window.B3ClassMeeting.current({studentId:studentId,signedIn:studentClassId,classIds:valid.map(function(m){return String(m.classId);}).filter(function(id,i,all){return all.indexOf(id)===i;}),
        read:function(id,path){return fetchJson(databaseUrl()+"/"+path+".json");}});
      // Recording or unsaved work: he stays in this class until he is done (asked again at the next check).
      if(meeting&&meeting!==studentClassId&&!(window.B3ClassMeeting.busy&&window.B3ClassMeeting.busy())){
        meetingMove=meeting;studentClassId="";
        void window.B3ClassMeeting.move(meeting).then(function(result){meetingResult=result;if(meetingMove&&lastSettings)decide(lastSettings);});
        return "";
      }
      meetingNow=meeting;
    }
    var classPath=databaseUrl()+"/b3Games/workspaces/"+encodeURIComponent(WORKSPACE_ID)+"/classes/"+encodeURIComponent(studentClassId);
    // The display name is not used to authorize tool access. Avoid a
    // redundant, occasionally slow Firebase read on every gate refresh.
    // Keep every permission-critical field and the student membership check.
    var classFields=await Promise.all([
      fetchJson(classPath+"/active.json"),
      fetchJson(classPath+"/siteEnabled.json"),
      fetchJson(classPath+"/access.json"),
      fetchJson(classPath+"/toolGrants.json"),
      fetchJson(classPath+"/members/"+encodeURIComponent(studentId)+".json")
    ]);
    // The live class streams open AFTER the first decision (below), so the first access check never waits behind them for a browser connection (Safari/WebKit allows ~6 per host).
    var watchedClassId=studentClassId;
    var member=classFields[4];
    assignedClass={active:classFields[0],siteEnabled:classFields[1],access:classFields[2],toolGrants:classFields[3],members:{}};
    assignedClass.members[studentId]=member;
    if(assignedClass.active===false||!member||member.active===false){watchClassLive(watchedClassId, classPath);studentClassId="";return "";}
    studentActive=true;
    {
      try{
        if(!window.B3ArcadeOpen)await loadOneScript(new URL("arcade-open-policy.js?v=20261215-day1",rootBase).href);
        if(!window.B3ClassDay)await loadOneScript(new URL("class-day.js?v=20261215-day1",rootBase).href);
        // "Allow now" rules: loaded without waiting, so a slow or failed load never holds up the gate (no allowance until it is here).
        // Look again only for a signed-in boy whose class has something allowed, so pages do not redraw for nothing (the floating
        // "Report a bug" pill picks its spot once the page settles).
        if(!window.B3LockAllowCore)loadOneScript(new URL("lock-allow-core.js?v=20261215-day1",rootBase).href).then(function(){if(lastSettings&&studentActive&&arcadeState&&!arcadeState.unreadable&&window.B3LockAllowCore.allowedIds(arcadeState.itemAccess,schoolNow()).length)decide(lastSettings);},function(){});
        arcadeStudentId=studentId;
        var arcadeRows=await Promise.all(ARCADE_LEAVES.map(function(leaf){return fetchJson(arcadeBase(studentClassId)+"/"+leaf+".json");}));
        arcadeState={};ARCADE_LEAVES.forEach(function(leaf,i){arcadeState[leaf]=arcadeRows[i];});
        // The owner's school-wide defaults (open by default, daily minutes) and this boy's play time today (daily minutes).
        try{arcadeState.school=await fetchJson(databaseUrl()+"/multiplayerCenter/workspaces/"+encodeURIComponent(WORKSPACE_ID)+"/schoolDefaults.json");}catch(schoolError){arcadeState.school=null;}
        try{arcadeDay=window.B3ArcadeOpen.dayKey(schoolNow());arcadeUsage=(await fetchJson(arcadeBase(studentClassId)+"/gameTime/"+arcadeDay+"/"+encodeURIComponent(studentId)+".json"))||{};}catch(usageError){arcadeUsage={};}
        if(gameId==="class-pointer"){try{lessonRows=await fetchJson(databaseUrl()+"/"+lessonPath(studentClassId)+".json");}catch(lessonError){lessonRows=null;}}
        watchArcadeLive(studentClassId);
        startArcadeClock(studentClassId);
      }catch(arcadeError){
        // No answer about what is open is not "closed": checkNow keeps the last good answer, or shows "Checking…" and tries again.
        studentActive=false;
        throw arcadeError;
      }
      await verifyHomework(studentId);
    }
    // The boy's Firebase sign-in is needed to ask the server about the new lock: started when it is ready, never waited for here.
    authReadyPromise.then(startOneLock);
    watchClassLive(watchedClassId, classPath);
    // Follow Teacher is an optional, class-scoped navigation listener.
    // It starts only after the shared gate has resolved an active student.
    void startFollowTeacherListener(studentClassId, studentId);
    return studentClassId;
  }

  function studentHasGameOverride(settings) {
    var studentId = getStoredStudentId();
    if (!studentId || !settings || !settings.studentGameOverrides) return false;
    var studentMap = settings.studentGameOverrides[studentId];
    return Boolean(studentMap && studentMap[gameId] === true);
  }

  function classHasLockedGameOverride(settings, classId) {
    if (!settings || !classId || !settings.classLockedGameOverride) return false;
    var listed = String(settings.classLockedGameOverride[classId] || "").split(",").map(function (v) { return v.trim(); }).indexOf(String(gameId || "")) !== -1;
    if (!listed) return false;
    // Stars switch themselves off after their saved time (see site-settings.js).
    var until = settings.classLockedGameOverrideUntil && settings.classLockedGameOverrideUntil[classId];
    var ms = until && typeof until === "object" ? Number(until[gameId]) : 0;
    return !(ms > 0 && ms <= schoolNow());
  }

  // Match the B3 homepage's ET/WT activity switches.
  // A class-specific switch is authoritative when it exists. Older/global
  // settings.games values remain supported as a fallback for compatibility.
  function gameIsEnabledForClass(settings, classId) {
    if (!settings) return true;

    // The global activity switch is the master switch. If an activity is
    // globally inactive, no class override may reopen it.
    if (settings.games && Object.prototype.hasOwnProperty.call(settings.games, gameId) && settings.games[gameId] === false) {
      return false;
    }

    var classMap = settings.classGames && classId ? settings.classGames[classId] : null;
    if (classMap && Object.prototype.hasOwnProperty.call(classMap, gameId)) {
      return classMap[gameId] !== false;
    }

    return true;
  }

  // Shorashim also has its own internal master-site watcher. When this shared
  // gate grants a student-specific exception, keep that internal master check
  // open too. Its separate Shorashim-only lock still remains authoritative.
  function syncEmbeddedGameOverride(active) {
    if (gameId !== "shorashim" || !active) return;
    setTimeout(function () {
      try {
        if (typeof recomputeSiteOpen === "function") {
          masterSettingOpen = true;
          masterWatcherReady = true;
          recomputeSiteOpen();
        }
      } catch (err) {
        // The Shorashim app may not have finished loading yet; the next 5-second
        // gate refresh will try again.
      }
    }, 0);
  }

  // A teacher's temporary unlock from the Locks panel (student-lock.js). It reopens this one activity despite the class
  // lock hours or the class lock, but never the owner's emergency lock or an activity switched off for the class.
  function teacherOverrideOpen() {
    return Boolean(window.B3StudentLock && window.B3StudentLock.overrideOpen && window.B3StudentLock.overrideOpen(gameId));
  }
  window.addEventListener("b3lock:override", function () { if (lastSettings) decide(lastSettings); });

  function decide(settings) {
    lastSettings = settings || lastSettings || {};

    if (storedTeacherBypass()) {
      showOpen();
      return;
    }

    // The lock never blocks a teacher (owner, 22 Dec 2026): in his own classes he opens every tool, also one that is switched
    // off for the class or hidden for the whole school, to show it to the boys. What he plays there is a demo: nothing is saved.
    if(verifiedTeacherAccess&&verifiedTeacherAccess.authorized){
      var selected=new URLSearchParams(location.search).get("class")||getStoredClass();
      if(!(verifiedTeacherAccess.classIds||[]).includes(selected)){
        showTeacherClassChoices();return;
      }
      if(!teacherClassRecord||teacherClassRecord.active===false){showClosed("Teacher class access", "This class is not active.");return;}
      showOpen();return;
    }

    // Hidden by the owner for the whole school: beats every class setting, lesson, homework link and temporary unlock.
    if (hiddenByOwner(lastSettings)) {
      if (teacherCheckPending) return;   // it may be the owner: stay on the neutral loading state until the sign-in is known
      showClosed("Coming soon", SCHOOL_SWITCH_PAGES[gameId] + " is not open yet. Check back soon!", true);
      closePagePopups();
      return;
    }

    if(meetingMove){
      stopWaiting();
      showClosed("Your class is meeting now",meetingResult==="signin"?"Go back to Fun Torah Tools and sign in again to go into "+gateClassLabel(meetingMove,true)+".":"One moment, taking you into "+gateClassLabel(meetingMove,true)+"…",true,"waiting");
      return;
    }
    if(!studentActive){
      // A missing student session is normal for teachers. Wait for the Firebase
      // teacher check before displaying a misleading "sign in again" message.
      // The existing fail-safe shows a neutral checking message if this is slow.
      if(teacherCheckPending)return;
      // Nobody is signed in on this tab: show the normal student sign-in first (he comes straight back here after),
      // and only then check whether the tool is open. A stored student that could not be verified still gets the message.
      if(!getStoredStudentId()&&sendToStudentSignIn())return;
      showClosed("Please sign in again", "Your student access or class membership could not be verified.");
      return;
    }
    // Teacher-only pages (Work Timer, the owner's own time tracker): a boy can never open them, whatever is open for his class,
    // a lesson, homework or a temporary unlock. Kept here too, not only in arcade-open-policy.js, so a cached policy cannot open it.
    if(TEACHER_ONLY_PAGES[gameId]===true||(window.B3ArcadeOpen&&window.B3ArcadeOpen.isTeacherOnly&&window.B3ArcadeOpen.isTeacherOnly(gameId))){
      showClosed("This is a teacher tool","Boys cannot open this page.");return;
    }
    if(!window.B3StudentTools || !window.B3StudentTools.allowed(assignedClass,getStoredStudentId(),gameId)){
      showClosed("This activity is turned off for you", "Your teacher can change your tool access.");return;
    }
    if(oneLockOn()){decideByOneLock();return;}
    if(oneLockPending())return;
    // A live lesson opens Class Pointer for the class's boys by itself (owner, 14 Dec 2026), with no question to the teacher: it
    // gets through the class lock, the class's meeting times and "What can the boys use?", like "Allow now" for Class Pointer only.
    // Every other tool stays as it is. When the lesson ends Class Pointer goes back to what those settings say (nothing is written).
    // The emergency lock and the class's Class Pointer switch (tool grant) still win.
    if(lessonOpensPointer()){
      clearTimeout(lessonTimer);lessonTimer=setTimeout(redecide,30000);
      showOpen();return;
    }
    watchClassClock();
    // Everything is CLOSED until the teacher opens it (Open selected, Open all, a timer, or that item set to open by default for
    // the class). A temporary unlock from the Locks panel is the teacher opening it too, and so is homework or an activity the
    // teacher is leading right now. Every other lock below still applies.
    var allowLock=allowedDuringLock();
    if(!arcadeIsOpen()&&!allowLock&&!followActivityOpen&&!homeworkLink()&&(arcadeLastVerdict.reason==="time-used"||!teacherOverrideOpen())&&endedThatGame())return;
    if(!arcadeIsOpen()&&!allowLock&&arcadeLastVerdict&&arcadeLastVerdict.reason==="time-used"&&!followActivityOpen&&!homeworkLink()){
      var usedItem=window.B3ArcadeOpen.ITEMS.filter(function(i){return i.id===arcadeLastVerdict.key;})[0];
      showClosed("You've used your "+arcadeLastVerdict.limitMinutes+(arcadeLastVerdict.limitMinutes===1?" minute of ":" minutes of ")+(usedItem?usedItem.name:"this game")+" today","Your time is up for today. You can play again tomorrow, or ask your teacher for a little more time.",true);
      return;
    }
    if(!arcadeIsOpen()&&!allowLock&&!teacherOverrideOpen()&&!followActivityOpen&&!homeworkLink()){
      if(gameId==="multiplayer-center"||(window.B3ArcadeOpen&&window.B3ArcadeOpen.isGame(gameId)))showClosed("Games are closed right now","Your teacher can open them. Check back soon!",true);
      else showClosed("Closed right now","Your teacher can open it. Check back soon!",true);
      return;
    }
    if(studentClassId!=="et"&&studentClassId!=="wt"){
      if(lastSettings.siteEnabled===false){
        showClosed("Fun Torah Tools is closed", "The administrator has activated the emergency lock.", true);return;
      }
      var grantId=gameId==="class-gallery"?"gallery":gameId;
      if(!assignedClass||(!arcadeOnlyItem()&&!window.B3StudentTools.granted(assignedClass,grantId))){showClosed("This activity is turned off", "Your teacher has not enabled this tool for your class.");return;}
      // A starred tool stays open while the class is locked (same idea as the ET/WT star; saved in access/stars/<tool> as the
      // time it switches itself off). The emergency lock above and the tool switch just before still win.
      // The Chumash Cheder tool serves four tiles from two pages (practice and ?mode=quiz); each tile has its own star.
      var starKey=grantId;
      if(grantId==="posuk-practice-scroll"){
        var sp=new URLSearchParams(location.search),quizTile=sp.get("mode")==="quiz"||sp.get("tool")==="test-me",mishTile=location.pathname.indexOf("record-mishnayos")!==-1;
        starKey=mishTile?(quizTile?"record-mishnayos-quiz":"record-mishnayos"):(quizTile?"chumash-quiz":"posuk-practice-scroll");
      }
      var starOpen=Number(assignedClass.access&&assignedClass.access.stars&&assignedClass.access.stars[starKey])>schoolNow();
      if(!allowLock&&!starOpen&&!followActivityOpen&&!teacherOverrideOpen()){var own=classStatus(lastSettings,studentClassId);if(!own.open){var said=classClosedText(own);showClosed(said[0],said[1],true);return;}}
      showOpen();return;
    }

    // An activity switched off for this student's ET/WT class always stays
    // disabled, even if the class itself is unlocked and even if this student
    // has a special exception for the activity.
    if (studentClassId && !gameIsEnabledForClass(lastSettings, studentClassId)) {
      showClosed(
        "This activity is turned off",
        "This activity is disabled for your class in Teacher Tools. Your teacher can turn it back on from Fun Torah Tools.",
        true
      );
      return;
    }

    // Keep supporting the old/global switch too when the student's class has
    // not yet been resolved.
    if (!studentClassId && lastSettings.games && lastSettings.games[gameId] === false) {
      showClosed(
        "This activity is turned off",
        "This individual activity is disabled in Teacher Tools.",
        true
      );
      return;
    }

    // Follow grants only the authenticated, permitted destination, never other tools.
    if (followActivityOpen) { showOpen(); return; }

    // "Allow now": the teacher let this item through the class lock (see allowedDuringLock). The switches above still win.
    if (allowLock) { syncEmbeddedGameOverride(true); showOpen(); return; }

    // A class-wide exception lets exactly one selected activity stay open for
    // every student in that ET/WT class while the site/class lock is active.
    // The activity-enabled check above still wins.
    if (classHasLockedGameOverride(lastSettings, studentClassId)) {
      syncEmbeddedGameOverride(true);
      showOpen();
      return;
    }

    // Per-student/per-game exceptions bypass the emergency master lock and the
    // ET/WT class lock, but only for this one activity.
    if (studentHasGameOverride(lastSettings)) {
      syncEmbeddedGameOverride(true);
      showOpen();
      return;
    }

    if (lastSettings.siteEnabled === false && (studentClassId === "et" || studentClassId === "wt")) {
      showClosed("Fun Torah Tools is closed", "Fun Torah Tools is locked right now. Your teacher can give you access to a specific activity.", true);
      return;
    }

    if (!studentClassId) {
      showClosed("Please sign in first", "Go back to Fun Torah Tools and sign in again so the site can verify your class.");
      return;
    }

    if (studentClassId !== "et" && studentClassId !== "wt") {
      showOpen();
      return;
    }
    // The teacher unlocked this activity for a set time from the Locks panel: the class lock hours do not apply to it.
    // (The owner's emergency lock above is checked first and still wins.)
    if (teacherOverrideOpen()) { showOpen(); return; }
    var info = classStatus(lastSettings, studentClassId);
    if (info.open) {
      showOpen();
    } else {
      var words = classClosedText(info);
      showClosed(words[0], words[1], true);
    }
  }

  function checkNow() {
    // Guest Mode: a preview, no student to check. guest-mode.js blocks all saving.
    if (isGuestPreview()) { showOpen(); return; }
    if (requestInFlight) { refreshRequested = true; return; }
    requestInFlight = true;
    followActivityOpen = false;
    // What the last good check found. A refresh resets these before its reads, so a refresh that fails part way must not
    // turn a boy who was already let in into "Having trouble checking access" (a brief network blip in class).
    var lastGood = { active: studentActive, classId: studentClassId, assigned: assignedClass };

    schoolClockReady().then(async function () {
      if(!window.B3StudentTools)await loadOneScript(new URL('backend/functions/student-tool-policy.js',rootBase).href);
      if(storedTeacherBypass())return;
      if(verifiedTeacherAccess?.authorized){
        var selected=new URLSearchParams(location.search).get("class")||getStoredClass();
        var teacherClassPath=databaseUrl()+"/b3Games/workspaces/"+encodeURIComponent(WORKSPACE_ID)+"/classes/"+encodeURIComponent(selected);
        teacherClassRecord=(verifiedTeacherAccess.classIds||[]).includes(selected)?{
          active:await fetchJson(teacherClassPath+"/active.json"),
          siteEnabled:await fetchJson(teacherClassPath+"/siteEnabled.json"),
          access:await fetchJson(teacherClassPath+"/access.json"),
          toolGrants:await fetchJson(teacherClassPath+"/toolGrants.json")
        }:null;
        return;
      }
      await resolveStudentClass();
      // Optional navigation must not block verification of tool permissions.
      if (studentActive) void startFollowTeacherListener(studentClassId, getStoredStudentId());
      followActivityOpen = !!(studentActive && await window.FTTFollowStudent?.allowsLockedActivity(gameId));
    }).then(function () {
      return fetchJson(databaseUrl() + "/" + SETTINGS_PATH + ".json");
    }).then(function (settings) {
      // When teacher auth finishes during a student-first check, ignore that
      // stale decision; the queued pass will load the teacher's class record.
      if(refreshRequested && gameId==="class-gallery")return;
      recheckPending = false;
      decide(settings || {});
    }).catch(function (err) {
      console.warn("B3 game gate could not refresh settings:", err);
      // If we have already successfully read settings, keep the last known
      // decision instead of suddenly changing access on a brief network error.
      // (Not right after Back/Forward: then the last known answer is the stale page's, so the cover stays and it retries.)
      if (lastSettings && !studentActive && lastGood.active && !recheckPending) {
        studentActive = true; studentClassId = lastGood.classId; assignedClass = lastGood.assigned;
      }
      if (lastSettings && studentActive && !recheckPending) decide(lastSettings);
      else {
        // Do not leave the page blank and do not bypass the teacher's access
        // controls: stay covered, say what is really happening, and retry.
        lastCheckRefused = !signInSetupFailed && /^HTTP 40[13]$/.test(String(err && err.message));
        showWaiting();
        // The 30 second poll is too slow for this message; retry soon (checkNow ignores a call while one is in flight).
        clearTimeout(failedCheckRetryTimer);
        failedCheckRetryTimer = setTimeout(checkNow, FAILED_CHECK_RETRY_MS);
        // Without Firebase's sign-in scripts every retry would be refused: load them again too (it runs its own check when done).
        if (signInSetupFailed) { signInSetupFailed = false; setTimeout(watchTeacherAccess, FAILED_CHECK_RETRY_MS); }
      }
    }).finally(function () {
      requestInFlight = false;
      // The sign-in callback may arrive while the first student check is in
      // flight. Recheck immediately instead of waiting for the 30s poll.
      if(refreshRequested){refreshRequested=false;checkNow();}
    });
  }

  // The cover is only a picture on the student's screen: a boy can delete or hide it in the browser's tools. The server refuses
  // the actions that matter (the Arcade, class activities), and this watch puts the cover straight back, so removing it never
  // gives a working page. It also stops the page behind it from being used while the cover is gone.
  function coverIntact() {
    if (!overlay || !overlay.isConnected || overlay.hidden) return false;
    try {
      var cs = getComputedStyle(overlay), r = overlay.getBoundingClientRect();
      return cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0.9 && cs.pointerEvents !== "none" && r.width > 50 && r.height > 50;
    } catch (e) { return true; }
  }
  setInterval(function () {
    closePagePopups();
    if (lastClosed && !coverIntact()) {
      removeOverlay();
      showClosed(lastClosed.title, lastClosed.message, lastClosed.isLock, lastClosed.waiting);
    }
  }, 400);
  ["click","pointerdown","keydown","submit"].forEach(function(type){
    document.addEventListener(type,function(event){
      if(!overlay||overlay.contains(event.target))return;
      if(window.B3PointerAssignedUI?.allowsEvent(event.target))return;
      if(event.target?.closest?.('#b3ClassTimerStrip'))return; // the class timer's 🔔/🔕 still works on a closed page
      event.preventDefault();event.stopImmediatePropagation();
    },true);
  });
  if (!isGuestPreview()) watchTeacherAccess();
  checkNow();
  setInterval(function () { if (document.visibilityState !== "hidden") checkNow(); }, POLL_INTERVAL_MS);
  // While a lock cover is showing, look again every few seconds (the live stream is the fast path; this is the safety net), so an
  // unlock reaches a tab even when its stream was dropped, and a tab that was in the background shows the open page without a reload.
  setInterval(function () { if (gateLocked && document.visibilityState !== "hidden") checkNow(); }, 5000);
  window.addEventListener("online", checkNow);
  // Live push: the settings are watched with a Firebase streaming read, so a lock or unlock a teacher presses reaches a
  // student who is already inside a tool within seconds (the 30 second poll above stays as the backup).
  var settingsLive = { open: function () {}, close: function () {}, lastSeenAt: 0, isOpen: function () { return false; } };
  (function watchSettingsLive(){
    if (typeof EventSource !== "function" || isGuestPreview()) return;
    var first = true, timer = null, source = null;
    settingsLive.isOpen = function () { return !!source; };
    settingsLive.open = function () {
      if (source) return;
      first = true;
      settingsLive.lastSeenAt = Date.now();
      try {
        source = new EventSource(databaseUrl() + "/" + SETTINGS_PATH + ".json");
        var onChange = function(){
          settingsLive.lastSeenAt = Date.now();
          if (first) { first = false; return; }          // the first message is just the current state
          clearTimeout(timer); timer = setTimeout(checkNow, 250);
        };
        source.addEventListener("put", onChange);
        source.addEventListener("patch", onChange);
        // Firebase sends a keep-alive about every 30 s. A stream that has gone silent (a sleeping laptop, a dropped Wi-Fi that
        // the browser never noticed) is replaced by the watchdog below instead of staying "open" and deaf for minutes.
        source.addEventListener("keep-alive", function () { settingsLive.lastSeenAt = Date.now(); });
        var opened = source;
        source.onerror = function () {
          // The browser reconnects by itself unless the server ended the stream for good; then open a fresh one.
          if (opened.readyState === 2 && source === opened) { source = null; setTimeout(function () { if (document.visibilityState !== "hidden") settingsLive.open(); }, 5000); }
        };
      } catch (e) { source = null; /* the poll still covers it */ }
    };
    settingsLive.close = function () {
      clearTimeout(timer);
      if (source) { try { source.close(); } catch (e) {} source = null; }
    };
    if (document.visibilityState !== "hidden") settingsLive.open();
  })();
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") { settingsLive.open(); checkNow(); }
    else { settingsLive.close(); closeClassWatch(); }
  });
  window.addEventListener("focus", checkNow);
  // Back / Forward: the browser may show this page again from its back/forward cache exactly as it was left (an old UNLOCKED
  // page), with no script run at all. So the moment it is shown again it is covered "Checking access…" and nothing can be used
  // until a fresh read of the settings says it is open; if that read fails the cover stays and it retries (never the stale answer).
  function recheckAfterShow(event) {
    var restored = !!(event && event.persisted);
    try { var nav = performance.getEntriesByType && performance.getEntriesByType("navigation")[0]; if (nav && nav.type === "back_forward") restored = true; } catch (e) {}
    if (!restored || isGuestPreview() || storedTeacherBypass()) return;
    recheckPending = true;
    requestInFlight = false; refreshRequested = false;           // a read that was in flight when the page was frozen never finishes
    stopWaiting(); waitingSince = Date.now();
    waitingTimer = setTimeout(showWaiting, FIRST_LOAD_FAILSAFE_MS);
    showClosed("Checking access…", "One moment while we check that this activity is open for your class.", gateLocked, "waiting");
    settingsLive.close(); closeClassWatch();
    if (document.visibilityState !== "hidden") settingsLive.open();
    checkNow();
  }
  window.addEventListener("pageshow", recheckAfterShow);
  // Leaving the page: drop the live streams (an open stream also keeps a page out of the back/forward cache).
  window.addEventListener("pagehide", function () { settingsLive.close(); closeClassWatch(); });
  // Watchdog: a visible tab whose settings stream went quiet is reopened and re-read, so a lock reaches it within seconds.
  setInterval(function () {
    if (document.visibilityState === "hidden" || isGuestPreview()) return;
    if (!settingsLive.isOpen() || Date.now() - settingsLive.lastSeenAt > STREAM_SILENT_MS) {
      settingsLive.close(); settingsLive.open(); checkNow();
    }
  }, 10000);
  window.addEventListener("ftt:follow-policy-changed", checkNow);

  // ---- "← Fun Torah Tools" home button -------------------------------------------
  // Every student page loads this gate, so it is the one place that can make
  // sure students always have a way back to the Fun Torah Tools home page. Pages that
  // already show their own visible home link keep it, and this pill stays hidden.
  function setupHomeButton() {
    if (window.top !== window || document.getElementById("b3HomeButton")) return;
    var homePath = new URL("index.html", rootBase).pathname;
    var btn = document.createElement("a");
    btn.id = "b3HomeButton";
    btn.href = new URL("index.html", rootBase).href;
    btn.textContent = "← Fun Torah Tools";
    btn.setAttribute("aria-label", "Back to Fun Torah Tools home");
    btn.style.cssText = [
      "display:inline-block", "padding:7px 13px", "border-radius:999px", "background:rgba(31,41,55,.88)",
      "color:#fff", "font:700 13px/1.2 system-ui,-apple-system,Segoe UI,sans-serif",
      "text-decoration:none", "box-shadow:0 2px 8px rgba(0,0,0,.25)",
      "-webkit-tap-highlight-color:transparent"
    ].join(";");
    // In its own row at the end of the page (never floating over the page's content).
    var homeRow = document.createElement("div");
    homeRow.id = "b3HomeRow";
    homeRow.style.cssText = "padding:10px;text-align:left";
    homeRow.appendChild(btn);
    document.body.appendChild(homeRow);

    function pageHasOwnHomeLink() {
      var links = document.querySelectorAll("a[href],[data-b3-home]");
      for (var i = 0; i < links.length; i++) {
        var el = links[i];
        if (el === btn || !el.offsetParent) continue;
        if (el.hasAttribute("data-b3-home")) return true;
        try {
          if (new URL(el.getAttribute("href"), location.href).pathname === homePath &&
              /B3 Games|Fun Torah Tools|Home/i.test(el.textContent)) return true;
        } catch (e) {}
      }
      return false;
    }
    function refresh() { homeRow.style.display = pageHasOwnHomeLink() ? "none" : ""; }
    refresh();
    setInterval(refresh, 1500);
  }
  // Wait for the whole page, not just <body>: game pages load this file at the top of <body>, and the row belongs after everything.
  if (document.readyState !== "loading") setupHomeButton();
  else document.addEventListener("DOMContentLoaded", setupHomeButton);
})();
