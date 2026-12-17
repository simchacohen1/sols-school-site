(function () {
  "use strict";

  // Phase 1 multi-class foundation:
  // keep the existing live settings path authoritative while mirroring the
  // same settings into this class workspace. This lets the current B3 site
  // keep working unchanged while we build the future multi-teacher structure.
  const APP_CONTEXT = window.B3_APP_CONTEXT || {};
  const WORKSPACE_ID = String(APP_CONTEXT.workspaceId || "b3-2026");
  const WORKSPACE_NAME = String(APP_CONTEXT.workspaceName || "B3 2026-27");
  const LEGACY_SETTINGS_KEY = "b3Games/siteSettings";
  const WORKSPACE_ROOT_KEY = "b3Games/workspaces/" + WORKSPACE_ID;
  const WORKSPACE_SETTINGS_KEY = WORKSPACE_ROOT_KEY + "/siteSettings";
  const SETTINGS_KEY = LEGACY_SETTINGS_KEY;
  const LOCAL_FALLBACK_KEY = "b3SiteSettingsFallback";
  // Bootstrap owner only. After sign-in, authorization is read from Firebase.
  // Keeping this one bootstrap identity prevents a rules migration from locking
  // the existing owner out before the admin record exists.
  const BOOTSTRAP_ADMIN_EMAIL = "simcha5770@gmail.com";
  const TIME_ZONE = "America/New_York";

  // ---------------------------------------------------------------------
  // No sign-in flash for teachers. Firebase takes a second or two to restore
  // a saved Google sign-in, and pages showed their sign-in screen during that
  // wait. If this browser had a teacher signed in last time, keep sign-in
  // screens hidden until the normal check finishes. This only affects what
  // is shown while waiting; access is still decided by the full check.
  // ---------------------------------------------------------------------
  const SIGNED_IN_HINT_KEY = "b3TeacherWasSignedIn";
  let authChecking = false;
  function setSignedInHint(on) {
    try { if (on) localStorage.setItem(SIGNED_IN_HINT_KEY, "1"); else localStorage.removeItem(SIGNED_IN_HINT_KEY); } catch (e) {}
  }
  function endAuthChecking() {
    if (!authChecking) return;
    authChecking = false;
    document.documentElement.classList.remove("b3-auth-checking");
  }
  try { authChecking = localStorage.getItem(SIGNED_IN_HINT_KEY) === "1"; } catch (e) {}
  if (authChecking) {
    document.documentElement.classList.add("b3-auth-checking");
    const style = document.createElement("style");
    style.textContent = "html.b3-auth-checking :is(#loginCard,#loginView,#signIn,#signInBtn,#signInButton,#lockGoogle,#googleBtn,#teacherLogin){visibility:hidden !important}";
    (document.head || document.documentElement).appendChild(style);
    setTimeout(endAuthChecking, 8000); // never hide sign-in for long
  }

  function workspacePath(relativePath) {
    const clean = String(relativePath || "").replace(/^\/+/, "");
    return clean ? WORKSPACE_ROOT_KEY + "/" + clean : WORKSPACE_ROOT_KEY;
  }

  const GAME_DEFAULTS = {
    "sefer-hamitzvos": true,
    "tzitzis-game": true,
    "tzitzis-quest-arcade": true,
    "kahoot-word-quiz": true,
    "kodesh-construct": true,
    "chumash-quiz": true,
    "posuk-practice-scroll": true,
    "rashi-letters": true,
    "shorashim": true,
    "class-gallery": true,
    "class-activities": true,
    "my-island": true,
    "game-show": true,
    "weekly-quiz": true,
    "multiplayer-center": true,
    "work-timer": true,
    "elul-yom-kippur-slides": true,
    "dvarim-game": true
  };

  const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

  function blankLockWindows() {
    const result = {};
    DAY_KEYS.forEach(function (day) { result[day] = []; });
    return result;
  }

  // Automatic access follows the B3 master schedule.
  // The site is OPEN by default; these are the periods when it is LOCKED.
  // ET gets the first 2 minutes of each 10-minute recess for non-game break time.
  // WT can open immediately when each 10-minute recess starts.
  function defaultLockWindows(classId) {
    const result = blankLockWindows();

    if (classId === "et") {
      ["mon", "tue", "wed", "thu"].forEach(function (day) {
        result[day] = [
          { start: "08:45", end: "10:17" },
          { start: "10:25", end: "11:07" },
          { start: "11:15", end: "12:00" },
          { start: "12:45", end: "13:30" },
          { start: "13:40", end: "14:25" },
          { start: "14:35", end: "15:15" }
        ];
      });
      result.fri = [
        { start: "08:45", end: "10:17" },
        { start: "10:25", end: "11:07" },
        { start: "11:15", end: "12:00" }
      ];
    } else {
      ["mon", "tue", "wed", "thu"].forEach(function (day) {
        result[day] = [
          { start: "12:20", end: "13:52" },
          { start: "14:00", end: "14:47" },
          { start: "14:55", end: "15:35" },
          { start: "16:15", end: "17:00" },
          { start: "17:10", end: "17:55" },
          { start: "18:05", end: "18:45" }
        ];
      });
      result.fri = [
        { start: "11:00", end: "12:30" },
        { start: "12:40", end: "13:25" },
        { start: "13:35", end: "14:15" }
      ];
    }
    return result;
  }

  // This is the previous automatic schedule. Detect it so an existing Firebase
  // record that was never customized automatically upgrades to the new recess
  // schedule instead of continuing to lock the entire class block.
  function previousDefaultLockWindows(classId) {
    const result = blankLockWindows();
    ["mon", "tue", "wed", "thu"].forEach(function (day) {
      result[day] = classId === "et"
        ? [{ start: "08:45", end: "12:00" }, { start: "12:45", end: "15:15" }]
        : [{ start: "12:20", end: "15:35" }, { start: "16:15", end: "18:45" }];
    });
    return result;
  }

  // Master schedule used immediately before the September 24 update.
  // If an existing Firebase day still exactly matches one of these old defaults,
  // upgrade that day to the new master schedule. Custom-edited days are preserved.
  function immediatelyPreviousDefaultLockWindows(classId) {
    const result = blankLockWindows();

    if (classId === "et") {
      ["mon", "tue", "wed", "thu"].forEach(function (day) {
        result[day] = [
          { start: "08:45", end: "10:17" },
          { start: "10:25", end: "11:07" },
          { start: "11:15", end: "12:00" },
          { start: "12:45", end: "13:32" },
          { start: "13:40", end: "14:27" },
          { start: "14:35", end: "15:15" }
        ];
      });
    } else {
      ["mon", "tue", "wed", "thu"].forEach(function (day) {
        result[day] = [
          { start: "12:20", end: "13:50" },
          { start: "14:00", end: "14:45" },
          { start: "14:55", end: "15:35" },
          { start: "16:15", end: "17:00" },
          { start: "17:10", end: "17:55" },
          { start: "18:05", end: "18:45" }
        ];
      });
    }

    return result;
  }

  function dayLockWindowsEqual(a, b) {
    const aa = Array.isArray(a) ? a : [];
    const bb = Array.isArray(b) ? b : [];
    if (aa.length !== bb.length) return false;
    return aa.every(function (r, i) {
      return r && bb[i] && r.start === bb[i].start && r.end === bb[i].end;
    });
  }

  function lockWindowsEqual(a, b) {
    return DAY_KEYS.every(function (day) {
      const aa = Array.isArray(a && a[day]) ? a[day] : [];
      const bb = Array.isArray(b && b[day]) ? b[day] : [];
      if (aa.length !== bb.length) return false;
      return aa.every(function (r, i) {
        return r && bb[i] && r.start === bb[i].start && r.end === bb[i].end;
      });
    });
  }

  const defaultSettings = {
    siteEnabled: true,
    games: GAME_DEFAULTS,
    // Per-class activity switches. Existing global game switches remain the master
    // switch, while these let ET and WT be controlled independently.
    classGames: {
      et: Object.assign({}, GAME_DEFAULTS),
      wt: Object.assign({}, GAME_DEFAULTS)
    },
    // Per-student exceptions. A true value lets that student use only that
    // activity while the master/class lock is active. Individual activity
    // switches still win, so a game explicitly turned off stays off.
    studentGameOverrides: {},
    // One class-wide exception per ET/WT class. When the site/class is locked,
    // this one activity may stay open for every student in that class.
    classLockedGameOverride: { et: "", wt: "" },
    classAccess: {
      et: { mode: "auto", lockWindows: defaultLockWindows("et") },
      wt: { mode: "auto", lockWindows: defaultLockWindows("wt") }
    }
  };

  function deepClone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function cloneDefaultSettings() {
    return deepClone(defaultSettings);
  }

  function validTime(value) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ""));
  }

  function normalizeRange(value) {
    if (!value || typeof value !== "object") return null;
    if (!validTime(value.start) || !validTime(value.end)) return null;
    return { start: value.start, end: value.end };
  }

  function normalizeDayLockWindows(value, fallback) {
    if (value === "none") return []; // a day whose times were all removed (see forDatabase)
    if (!Array.isArray(value)) return deepClone(fallback || []);
    return value.map(normalizeRange).filter(Boolean).slice(0, 6);
  }

  function legacyScheduleIsOldAllDay(schedule) {
    if (!schedule || typeof schedule !== "object") return false;
    return DAY_KEYS.every(function (day) {
      const r = schedule[day];
      return r && r.enabled !== false && r.start === "00:00" && r.end === "23:59";
    });
  }

  // Compatibility with the first ET/WT build. That version stored the times
  // when a class was OPEN. This converts a customized old open window into the
  // equivalent locked periods. The untouched old all-day default is migrated
  // to Rabbi Cohen's new default lock periods instead.
  function legacyOpenScheduleToLockWindows(schedule, fallback) {
    if (!schedule || typeof schedule !== "object") return deepClone(fallback);
    if (legacyScheduleIsOldAllDay(schedule)) return deepClone(fallback);

    const result = blankLockWindows();
    DAY_KEYS.forEach(function (day) {
      const r = schedule[day];
      if (!r || r.enabled === false) {
        result[day] = [{ start: "00:00", end: "00:00" }]; // locked all day
        return;
      }
      const start = validTime(r.start) ? r.start : "00:00";
      const end = validTime(r.end) ? r.end : "23:59";
      if (start === end || (start === "00:00" && end === "23:59")) {
        result[day] = [];
        return;
      }
      if (start < end) {
        const ranges = [];
        if (start !== "00:00") ranges.push({ start: "00:00", end: start });
        if (end !== "23:59") ranges.push({ start: end, end: "00:00" });
        result[day] = ranges;
      } else {
        // Old open period crossed midnight, so the locked gap is end -> start.
        result[day] = [{ start: end, end: start }];
      }
    });
    return result;
  }

  function normalizeClassAccess(value, fallback, classId) {
    const source = value && typeof value === "object" ? value : {};
    const mode = ["auto", "open", "locked"].includes(source.mode) ? source.mode : fallback.mode;
    let lockWindows;

    if (source.lockWindows && typeof source.lockWindows === "object") {
      lockWindows = {};
      DAY_KEYS.forEach(function (day) {
        lockWindows[day] = normalizeDayLockWindows(source.lockWindows[day], fallback.lockWindows[day]);
      });
      if (classId && lockWindowsEqual(lockWindows, previousDefaultLockWindows(classId))) {
        lockWindows = deepClone(fallback.lockWindows);
      } else if (classId) {
        // Upgrade each Mon-Thu day independently if it is still using either
        // of the two older master schedules. This preserves any day Rabbi Cohen
        // already edited manually (such as the new Monday schedule).
        const veryOldMaster = previousDefaultLockWindows(classId);
        const oldMaster = immediatelyPreviousDefaultLockWindows(classId);
        ["mon", "tue", "wed", "thu"].forEach(function (day) {
          if (
            dayLockWindowsEqual(lockWindows[day], veryOldMaster[day]) ||
            dayLockWindowsEqual(lockWindows[day], oldMaster[day])
          ) {
            lockWindows[day] = deepClone(fallback.lockWindows[day]);
          }
        });
      }
    } else if (source.schedule && typeof source.schedule === "object") {
      lockWindows = legacyOpenScheduleToLockWindows(source.schedule, fallback.lockWindows);
    } else {
      lockWindows = deepClone(fallback.lockWindows);
    }

    const result = { mode: mode, lockWindows: lockWindows };
    const openUntil = Number(source.openUntil);
    if (openUntil > 0) result.openUntil = openUntil; // a timed unlock: open until this moment (ms), whatever the mode says
    const modeUntil = Number(source.modeUntil);
    if (modeUntil > 0) result.modeUntil = modeUntil; // Locked / Open last until this moment, then the class keeps to its schedule (class-day.js)
    if (source.wholeSite === true) result.wholeSite = true; // in class the whole site closes, not only the games (class-day.js)
    return result;
  }

  function normalizeStudentGameOverrides(value) {
    const result = {};
    if (!value || typeof value !== "object") return result;

    Object.keys(value).forEach(function (studentId) {
      const raw = value[studentId];
      if (!raw || typeof raw !== "object") return;
      const clean = {};
      Object.keys(raw).forEach(function (gameId) {
        if (raw[gameId] === true) clean[gameId] = true;
      });
      if (Object.keys(clean).length) result[studentId] = clean;
    });
    return result;
  }

  function normalizeSettings(settings) {
    const source = settings && typeof settings === "object" ? deepClone(settings) : {};
    const normalized = deepClone(source);
    const sourceGames = source.games && typeof source.games === "object" ? source.games : {};
    const sourceClassGames = source.classGames && typeof source.classGames === "object" ? source.classGames : {};
    const sourceClassAccess = source.classAccess && typeof source.classAccess === "object" ? source.classAccess : {};
    const sourceClassLockedGameOverride = source.classLockedGameOverride && typeof source.classLockedGameOverride === "object"
      ? source.classLockedGameOverride
      : {};

    normalized.siteEnabled = typeof source.siteEnabled === "boolean" ? source.siteEnabled : true;

    normalized.games = Object.assign({}, GAME_DEFAULTS);
    Object.keys(sourceGames).forEach(function (gameId) {
      if (typeof sourceGames[gameId] === "boolean") normalized.games[gameId] = sourceGames[gameId];
    });

    normalized.classGames = { et: Object.assign({}, GAME_DEFAULTS), wt: Object.assign({}, GAME_DEFAULTS) };
    ["et","wt"].forEach(function(classId){
      const raw = sourceClassGames[classId] && typeof sourceClassGames[classId] === "object" ? sourceClassGames[classId] : {};
      Object.keys(raw).forEach(function(gameId){
        if (typeof raw[gameId] === "boolean") normalized.classGames[classId][gameId] = raw[gameId];
      });
    });

    normalized.studentGameOverrides = normalizeStudentGameOverrides(source.studentGameOverrides);
    normalized.classLockedGameOverride = {
      et: typeof sourceClassLockedGameOverride.et === "string" ? sourceClassLockedGameOverride.et.trim() : "",
      wt: typeof sourceClassLockedGameOverride.wt === "string" ? sourceClassLockedGameOverride.wt.trim() : ""
    };
    const sourceUntil = source.classLockedGameOverrideUntil && typeof source.classLockedGameOverrideUntil === "object"
      ? source.classLockedGameOverrideUntil
      : {};
    normalized.classLockedGameOverrideUntil = {};
    ["et", "wt"].forEach(function (classId) {
      const raw = sourceUntil[classId] && typeof sourceUntil[classId] === "object" ? sourceUntil[classId] : {};
      const clean = {};
      lockedGameList(normalized.classLockedGameOverride[classId]).forEach(function (id) {
        const ms = Number(raw[id]);
        if (ms > 0) clean[id] = ms;
      });
      normalized.classLockedGameOverrideUntil[classId] = clean;
    });

    const fallbackAccess = cloneDefaultSettings().classAccess;
    normalized.classAccess = {
      et: normalizeClassAccess(sourceClassAccess.et, fallbackAccess.et, "et"),
      wt: normalizeClassAccess(sourceClassAccess.wt, fallbackAccess.wt, "wt")
    };

    return normalized;
  }

  function getConfiguredFirebaseOptions() {
    const config = window.B3_FIREBASE_CONFIG || {};
    const requiredKeys = ["apiKey", "authDomain", "databaseURL", "projectId", "storageBucket", "messagingSenderId", "appId"];
    const isConfigured = requiredKeys.every(function (key) {
      const value = config[key];
      return typeof value === "string" && value.trim() !== "" && value !== "REPLACE_ME";
    });
    return isConfigured ? config : null;
  }

  let firebaseDb = null;
  let firebaseAuth = null;
  let activeMode = "local-preview";
  let rememberedTeacherAuth = null;
  let teacherRestore = null;
  let teacherSignOutVersion = 0;

  // A separate Firebase app remembers Google credentials. The default app
  // remains tab-scoped so a passcode login cannot replace a teacher elsewhere.
  function getRememberedTeacherAuth() {
    if (!rememberedTeacherAuth) {
      let app;
      try { app = window.firebase.app("FTTRememberedTeacher"); }
      catch (_) { app = window.firebase.initializeApp(getConfiguredFirebaseOptions(), "FTTRememberedTeacher"); }
      rememberedTeacherAuth = app.auth();
    }
    return rememberedTeacherAuth;
  }

  function isStudentTab() {
    return Boolean(sessionStorage.getItem("b3Games_studentId") || sessionStorage.getItem("b3ActingAsStudent"));
  }

  // A tab where a student pressed "Switch student" must not quietly turn into
  // the teacher's tab just because the teacher's Google login is remembered
  // on this computer. Only pressing Teacher Sign-in in this tab lifts this.
  const NO_RESTORE_KEY = "b3NoTeacherRestore";
  function teacherRestoreBlocked() {
    try { return sessionStorage.getItem(NO_RESTORE_KEY) === "1"; } catch (_) { return false; }
  }

  // Teachers sign in with Google; students sign in with a custom token and
  // have no provider. A student identity must never keep a teacher tab from
  // restoring the teacher (it can leak in via browser-wide LOCAL persistence).
  function isGoogleUser(user) {
    return Boolean(user && Array.isArray(user.providerData) &&
      user.providerData.some(function (p) { return p && p.providerId === "google.com"; }));
  }

  // The compat Firebase build used here has no authStateReady(); its first
  // observer callback fires once stored credentials have been loaded.
  function waitForAuthState(auth) {
    if (typeof auth.authStateReady === "function") return auth.authStateReady();
    return new Promise(function (resolve) {
      let off = function () {}, done = false;
      const finish = function () { if (done) return; done = true; try { off(); } catch (_) {} resolve(); };
      off = auth.onAuthStateChanged(finish, finish);
      if (done) off();
    });
  }

  function restoreTeacher(services) {
    if (isStudentTab() || teacherRestoreBlocked()) return Promise.resolve(false);
    if (!teacherRestore) teacherRestore = (async function () {
      const signOutVersion = teacherSignOutVersion;
      const savedAuth = getRememberedTeacherAuth();
      await waitForAuthState(savedAuth);
      const saved = savedAuth.currentUser;
      if (!saved || isStudentTab() || teacherRestoreBlocked() || isGoogleUser(services.auth.currentUser)) return false;
      // Restore Firebase identity before reading protected teacher records.
      // onAuthStateChanged still checks current authorization before granting UI access.
      if (isStudentTab() || isGoogleUser(services.auth.currentUser) || signOutVersion !== teacherSignOutVersion) return false;
      await services.auth.setPersistence(window.firebase.auth.Auth.Persistence.SESSION);
      if (isStudentTab() || teacherRestoreBlocked() || isGoogleUser(services.auth.currentUser) || signOutVersion !== teacherSignOutVersion) return false;
      await services.auth.updateCurrentUser(saved);
      return true;
    })().finally(function () { teacherRestore = null; });
    return teacherRestore;
  }

  // Owner Admin and several teacher tools have their own Google button, which
  // signs in on the default app only. Nothing was remembered for those logins,
  // so once the default app's login became tab-only (student view, or a
  // student identity arriving browser-wide) every new tab, such as Class
  // Pointer or Class Access, asked for Google sign-in again. Copy an
  // authorized Google login to the remembered app when it holds none. This
  // never runs in a student tab, never replaces a remembered login, and an
  // explicit sign-out still clears it.
  function rememberTeacher(user) {
    if (!isGoogleUser(user) || isStudentTab() || teacherRestoreBlocked()) return Promise.resolve(false);
    const signOutVersion = teacherSignOutVersion;
    const stillWanted = function () {
      return signOutVersion === teacherSignOutVersion && !isStudentTab() && !teacherRestoreBlocked();
    };
    let savedAuth;
    try { savedAuth = getRememberedTeacherAuth(); } catch (error) { return Promise.resolve(false); }
    return Promise.resolve(waitForAuthState(savedAuth)).then(function () {
      if (savedAuth.currentUser || !stillWanted()) return false;
      return savedAuth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL).then(function () {
        if (savedAuth.currentUser || !stillWanted()) return false;
        return savedAuth.updateCurrentUser(user).then(function () {
          if (stillWanted()) return true;
          return savedAuth.signOut().then(function () { return false; });
        });
      });
    }).catch(function (error) {
      console.warn("Could not remember teacher sign-in:", error);
      return false;
    });
  }

  function ensureFirebase() {
    const config = getConfiguredFirebaseOptions();
    if (!config || !window.firebase || !window.firebase.database) return null;

    if (!window.firebase.apps.length) window.firebase.initializeApp(config);
    if (!firebaseDb) firebaseDb = window.firebase.database();
    if (window.firebase.auth && !firebaseAuth) firebaseAuth = window.firebase.auth();
    activeMode = "firebase";
    return { db: firebaseDb, auth: firebaseAuth };
  }

  function readLocalFallback() {
    try {
      return normalizeSettings(JSON.parse(localStorage.getItem(LOCAL_FALLBACK_KEY) || "{}"));
    } catch (error) {
      return cloneDefaultSettings();
    }
  }

  function writeLocalFallback(settings) {
    localStorage.setItem(LOCAL_FALLBACK_KEY, JSON.stringify(normalizeSettings(settings)));
  }

  // One home for the owner. There is no owner/teacher switching any more: the owner always has full owner
  // access, and Teacher Home (with its Admin sidebar) is the one place that shows both their classes and the
  // admin tools. An old "Teacher view" flag left in this browser is cleared and ignored, so it can never
  // narrow the owner's access or bring back a banner or switch button.
  function clearOldTeacherViewFlag() {
    try { if (localStorage.getItem("b3OwnerViewMode") !== null) localStorage.removeItem("b3OwnerViewMode"); } catch (e) {}
  }
  function readOwnerAccess() {
    clearOldTeacherViewFlag();
    return Promise.resolve({ authorized:true, role:"admin", classIds:["*"] });
  }
  // Removes any old "Teacher view" banner or switch button. Nothing is mounted any more.
  function showOwnerTeacherView() {
    const view = window.B3OwnerTeacherView;
    if (view) { if (view.unmountBanner) view.unmountBanner(); if (view.unmountSwitch) view.unmountSwitch(); }
  }

  let currentAccess = { authorized: false, role: "", classIds: [] };
  // Popup completion and Firebase's auth-state callback can request the same
  // authorization check at the same time. Share only in-flight work for this
  // UID; once it settles, the next auth event performs fresh permission reads.
  const accessChecksInFlight = new Map();

  function isBootstrapAdmin(user) {
    return Boolean(user && user.email && user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase());
  }

  function readUserAccessFromFirebase(user) {
    const services = ensureFirebase();
    if (!services || !services.db || !user) return Promise.resolve({ authorized:false, role:"", classIds:[] });
    if (isBootstrapAdmin(user)) return readOwnerAccess(services, user);

    // Established admins/teachers are the common case. Resolve those two small
    // records first instead of always downloading the entire teacherInvites
    // collection before the Teacher Center can decide who the user is.
    return Promise.all([
      services.db.ref("b3Games/admins/" + user.uid).once("value"),
      services.db.ref(WORKSPACE_ROOT_KEY + "/teachers/" + user.uid).once("value")
    ]).then(function (snaps) {
      const admin = snaps[0].val();
      const teacher = snaps[1].val();
      if (admin && admin.active !== false) return { authorized:true, role:"admin", classIds:["*"] };
      if (teacher && teacher.active === false) return { authorized:false, role:"", classIds:[] };
      if (teacher && teacher.active !== false) {
        const classIds = teacher.classIds ? Object.keys(teacher.classIds).filter(function(k){return k !== "*" && teacher.classIds[k] === true;}) : [];
        if (classIds.length) return { authorized:true, role:"teacher", accountType:teacher.accountType==="principal"?"principal":"teacher", supervisedTeachers:teacher.accountType==="principal"?(teacher.supervisedTeachers||{}):{}, classIds:classIds };
        // An active record with no classes may be damaged. Fall through to the
        // invitation check: the server rebuilds the record only from an active,
        // assigned invitation, so unassigned or revoked teachers stay denied.
      }

      // Read only this verified user's invitation; never enumerate other teachers.
      const email = String(user.email || "").trim().toLowerCase();
      if (user.emailVerified !== true || !email) return { authorized:false, role:"", classIds:[] };
      const inviteId = email.replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"");
      if (!inviteId) return { authorized:false, role:"", classIds:[] };
      return services.db.ref(WORKSPACE_ROOT_KEY + "/teacherInvites/" + inviteId).once("value").then(function(inviteSnap){
        const invite = inviteSnap.val();
        if (!invite || invite.active === false || String(invite.email || "").trim().toLowerCase() !== email) {
          return { authorized:false, role:"", classIds:[] };
        }
        return user.getIdToken().then(function(token){
          return fetch("https://us-central1-b3-games.cloudfunctions.net/funTorahTeacherClaim",{
            method:"POST",signal:AbortSignal.timeout(10000),headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},body:"{}"
          });
        }).then(async function(response){
          if(response.status===403){
            // The server answered and refused: a real "not authorized".
            console.warn("Teacher claim refused:",await response.text().catch(function(){return "";}));
            return {authorized:false,role:"",classIds:[]};
          }
          if(!response.ok){const error=new Error("Teacher account linking failed (HTTP "+response.status+").");error.status=response.status;throw error;}
          const claimed=await response.json();
          const verifiedClassIds = Array.isArray(claimed.classIds) ? claimed.classIds.filter(id=>id!=="*" && typeof id==="string" && id.length>0) : [];
          if(claimed.authorized!==true || !verifiedClassIds.length) return {authorized:false,role:"",classIds:[]};
          return {authorized:true,role:"teacher",accountType:claimed.accountType==="principal"?"principal":"teacher",supervisedTeachers:claimed.supervisedTeachers||{},classIds:verifiedClassIds,inviteId:claimed.inviteId||inviteId};
        }).catch(function(error){
          // A failed or unavailable verifier must never authorize a new teacher.
          console.warn("Teacher verification unavailable; access denied.",error);
          return {authorized:false,role:"",classIds:[],checkFailed:true,error:String(error&&error.message||error)};
        });
      });
    }).catch(function(error){
      // Still denied, but say why: a failed read is not the same as "not a teacher".
      console.error("Teacher access check failed; access denied.",error);
      return { authorized:false, role:"", classIds:[], checkFailed:true, error:String(error&&error.message||error) };
    });
  }

  function readUserAccess(user) {
    const uid = user && String(user.uid || "");
    if (!uid) return readUserAccessFromFirebase(user);
    const pending = accessChecksInFlight.get(uid);
    if (pending) return pending;
    let request;
    request = readUserAccessFromFirebase(user).finally(function () {
      if (accessChecksInFlight.get(uid) === request) accessChecksInFlight.delete(uid);
    });
    accessChecksInFlight.set(uid, request);
    return request;
  }

  function isAuthorizedUser(user) {
    if (getActingStudent()) return false;
    return Boolean(user && (isBootstrapAdmin(user) || currentAccess.authorized));
  }

  function requireAuthorizedUser() {
    const services = ensureFirebase();
    if (!services || !services.auth) return Promise.resolve();
    const user = services.auth.currentUser;
    return readUserAccess(user).then(function(access){
      currentAccess = access;
      if (!access.authorized) throw new Error("This account is not authorized for Fun Torah Tools.");
      return user.getIdToken(true).then(function () { return undefined; });
    });
  }

  function readOnce() {
    const services = ensureFirebase();
    if (!services) return Promise.resolve(readLocalFallback());
    return services.db.ref(SETTINGS_KEY).once("value").then(function (snapshot) {
      return normalizeSettings(snapshot.val());
    });
  }

  function subscribe(callback) {
    const services = ensureFirebase();
    if (!services) {
      callback(readLocalFallback());
      return function unsubscribe() {};
    }

    const ref = services.db.ref(SETTINGS_KEY);
    const handler = function (snapshot) { callback(normalizeSettings(snapshot.val())); };
    const errorHandler = function (error) {
      console.error("Could not read B3 site settings:", error);
      callback(readLocalFallback());
    };
    ref.on("value", handler, errorHandler);
    return function unsubscribe() { ref.off("value", handler); };
  }

  function mirrorWorkspaceSettings(services, settings) {
    if (!services || !services.db) return Promise.resolve();
    const payload = {
      meta: {
        workspaceId: WORKSPACE_ID,
        name: WORKSPACE_NAME,
        migrationPhase: 2,
        legacyCompatibility: true,
        legacySettingsPath: LEGACY_SETTINGS_KEY
      },
      siteSettings: normalizeSettings(settings)
    };
    return services.db.ref(WORKSPACE_ROOT_KEY).update(payload).catch(function (error) {
      console.warn("Could not mirror B3 settings into workspace " + WORKSPACE_ID + ":", error);
    });
  }

  // One-time bridge for legacy B3 students whose allowedStudents rows predate classId.
  // This exists only to seed Firebase memberships; normal access never depends on it.
  const LEGACY_CLASS_MIGRATION = {
    et: ["chaim_chaikin","mayer_chaim_chaikin","yossi_gourarie","sholom_huebner","sholom_dovber_huebner","moshe_lapine","kehos_notik","yisroel_oirechman","moshe_raichman","moshe_tuvia_raichman","avrohom_rosenfeld","levi_rozmarin","arik_traxler","simcha_cohen"],
    wt: ["ari_greenberg","zev_rosenfeld","levi_schtroks","yisroel_aryeh_simmonds","leibel_vogel","leib_wolf"]
  };
  function legacyMigrationClass(studentId) {
    if (LEGACY_CLASS_MIGRATION.et.indexOf(studentId) !== -1) return "et";
    if (LEGACY_CLASS_MIGRATION.wt.indexOf(studentId) !== -1) return "wt";
    return "";
  }

  // Safe, repeatable migration: copy existing Firebase student/class data into
  // the new teacher -> class -> membership model. No student names or PINs are
  // embedded in source code. Legacy records remain in place until every app has
  // switched to the new paths.
  const WORKSPACE_SEED_KEY = "b3Games_workspaceSeedAt";
  function workspaceSeedDue() {
    try {
      const last = Number(localStorage.getItem(WORKSPACE_SEED_KEY) || 0);
      if (last && Date.now() - last < 24 * 60 * 60 * 1000) return false;
      localStorage.setItem(WORKSPACE_SEED_KEY, String(Date.now()));
    } catch (e) {}
    return true;
  }

  function migrateWorkspaceData(services, user) {
    if (!services || !services.db || !user || !isBootstrapAdmin(user)) return Promise.resolve();
    return Promise.all([
      services.db.ref("posukPractice/allowedStudents").once("value"),
      services.db.ref("posukPractice/settings/classPin").once("value"),
      services.db.ref("b3Games/students").once("value"),
      services.db.ref(WORKSPACE_ROOT_KEY+"/classes").once("value")
    ]).then(function (snapshots) {
      const students = snapshots[0].val() || {};
      const legacyPin = snapshots[1].val();
      const centralStudents = snapshots[2].val() || {};
      const existingClasses = snapshots[3].val() || {};
      const updates = {};
      const now = new Date().toISOString();

      // Only these fields are written, one path each. Writing a whole record here
      // erased everything else saved in it: the owner's class list (classIds) and
      // the owner's own Halacha lesson copy (b3Games/teachers/<uid>/halacha).
      const keepRecord = function (path, fields) {
        Object.keys(fields).forEach(function (field) { updates[path + "/" + field] = fields[field]; });
      };
      keepRecord("b3Games/admins/" + user.uid, {
        uid: user.uid, email: user.email || "", displayName: user.displayName || "Administrator",
        role: "admin", active: true, updatedAt: now
      });
      keepRecord("b3Games/teachers/" + user.uid, {
        uid: user.uid, email: user.email || "", displayName: user.displayName || "Teacher",
        role: "teacher", active: true, updatedAt: now
      });
      keepRecord(WORKSPACE_ROOT_KEY + "/teachers/" + user.uid, { role: "owner", active: true });

      ["et", "wt"].forEach(function (classId) {
        updates[WORKSPACE_ROOT_KEY + "/classes/" + classId + "/id"] = classId;
        if (!existingClasses[classId] || !existingClasses[classId].name) updates[WORKSPACE_ROOT_KEY + "/classes/" + classId + "/name"] = "B3 " + classId.toUpperCase();   // never put a renamed class back
        updates[WORKSPACE_ROOT_KEY + "/classes/" + classId + "/teacherIds/" + user.uid] = true;
        if (legacyPin !== null && legacyPin !== undefined && legacyPin !== "") {
          updates[WORKSPACE_ROOT_KEY + "/classes/" + classId + "/classPin"] = String(legacyPin);
        }
      });

      Object.keys(students).forEach(function (studentId) {
        const row = students[studentId] || {};
        let classId = String(row.classId || "").toLowerCase();
        if (classId !== "et" && classId !== "wt") classId = legacyMigrationClass(studentId);
        if (classId !== "et" && classId !== "wt") return;
        const membershipKey = WORKSPACE_ID + "_" + classId;
        if (centralStudents[studentId]?.memberships?.[membershipKey]?.active === false) return;
        const profile = { id: studentId, name: row.name || studentId, active: row.active !== false };
        if(!centralStudents[studentId]?.profile)updates["b3Games/students/" + studentId + "/profile"] = profile;
        // Passcodes are stored privately by the backend; never write them here.
        if(!centralStudents[studentId]?.memberships?.[membershipKey])updates["b3Games/students/" + studentId + "/memberships/" + membershipKey] = {
          workspaceId: WORKSPACE_ID, classId: classId, active: true
        };
        if(!existingClasses[classId]?.members?.[studentId])updates[WORKSPACE_ROOT_KEY + "/classes/" + classId + "/members/" + studentId] = {
          studentId: studentId, name: row.name || studentId, active: row.active !== false
        };
      });

      updates[WORKSPACE_ROOT_KEY + "/meta/membershipMigrationAt"] = now;
      return services.db.ref().update(updates);
    }).catch(function (error) {
      console.warn("Could not migrate B3 class memberships:", error);
    });
  }

  // The database does not keep an empty list, so a day with no class is saved as a word (else it came back as the standard day).
  function forDatabase(normalized) {
    const copy = deepClone(normalized);
    ["et", "wt"].forEach(function (classId) {
      const windows = copy.classAccess[classId].lockWindows;
      DAY_KEYS.forEach(function (day) { if (!windows[day].length) windows[day] = "none"; });
    });
    return copy;
  }

  function save(settings) {
    const normalized = normalizeSettings(settings);
    const services = ensureFirebase();

    if (!services) {
      writeLocalFallback(normalized);
      return Promise.resolve(normalized);
    }

    return requireAuthorizedUser()
      .then(function () {
        if(currentAccess.role !== "admin") throw new Error("Only an administrator can change global site settings.");
        return services.db.ref(SETTINGS_KEY).set(forDatabase(normalized)).then(function () {
          return mirrorWorkspaceSettings(services, normalized);
        });
      })
      .then(function () { return normalized; });
  }

  function saveTeacherClassAccess(classId, payload) {
    if (typeof classId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(classId)) return Promise.reject(new Error("Choose an assigned class."));
    const services = ensureFirebase();
    const user = services && services.auth && services.auth.currentUser;
    if (!user) return Promise.reject(new Error("Google sign-in required."));
    return user.getIdToken().then(function (token) {
      return fetch("https://us-central1-b3-games.cloudfunctions.net/funTorahClassAccess", {
        method:"POST", headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},
        body:JSON.stringify(Object.assign({classId:classId,actorMode:"teacher"},payload))
      });
    }).then(async function (response) {
      const result = await response.json().catch(function(){ return {}; });
      if (!response.ok) throw new Error(result.error || "Could not save class access.");
      return result;
    });
  }
  function manageClassAccessAction(classId, action, fields) {
    return saveTeacherClassAccess(classId,Object.assign({action:action},fields||{}));
  }
  // The per-feature locks (classes/<id>/locks) can only be written by the studentLocks function (no client write rule).
  function manageStudentLocks(classId, payload) {
    if (typeof classId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(classId)) return Promise.reject(new Error("Choose a class."));
    const services = ensureFirebase();
    const user = services && services.auth && services.auth.currentUser;
    if (!user) return Promise.reject(new Error("Google sign-in required."));
    return user.getIdToken().then(function (token) {
      return fetch("https://us-central1-b3-games.cloudfunctions.net/studentLocks", {
        method:"POST", headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},
        body:JSON.stringify(Object.assign({classId:classId},payload))
      });
    }).then(async function (response) {
      const result = await response.json().catch(function(){ return {}; });
      if (!response.ok || result.ok === false) throw new Error(result.error || "Could not change the feature locks.");
      return result;
    });
  }

  function updateSiteEnabled(enabled) {
    return readOnce().then(function (settings) {
      settings.siteEnabled = Boolean(enabled);
      return save(settings);
    });
  }

  function updateGameEnabled(gameId, enabled) {
    return readOnce().then(function (settings) {
      settings.games[gameId] = Boolean(enabled);
      return save(settings);
    });
  }

  function updateClassGameEnabled(classId, gameId, enabled) {
    if (!["et", "wt"].includes(classId)) return Promise.reject(new Error("Unknown class."));
    if (currentAccess.role === "teacher") return saveTeacherClassAccess(classId,{action:"game",gameId:gameId,enabled:Boolean(enabled)});
    return readOnce().then(function (settings) {
      settings.classGames = settings.classGames || { et: {}, wt: {} };
      settings.classGames[classId] = settings.classGames[classId] || {};
      settings.classGames[classId][gameId] = Boolean(enabled);
      return save(settings);
    });
  }

  function updateClassesGameEnabled(classIds, gameId, enabled) {
    if (!Array.isArray(classIds) || !classIds.length || classIds.some(function (id) { return !["et", "wt"].includes(id); })) {
      return Promise.reject(new Error("Unknown class."));
    }
    return readOnce().then(function (settings) {
      classIds.forEach(function (classId) {
        settings.classGames[classId][gameId] = Boolean(enabled);
      });
      // One save prevents separate read/modify/write calls overwriting each other.
      return save(settings);
    });
  }

  function isGameEnabledForClass(settings, classId, gameId) {
    const normalized = normalizeSettings(settings);
    if (normalized.games && normalized.games[gameId] === false) return false;
    if (!["et","wt"].includes(classId)) return false;
    return normalized.classGames[classId][gameId] !== false;
  }

  function studentHasGameOverride(settings, studentId, gameId) {
    if (!studentId || !gameId) return false;
    const normalized = normalizeSettings(settings);
    return Boolean(
      normalized.studentGameOverrides &&
      normalized.studentGameOverrides[studentId] &&
      normalized.studentGameOverrides[studentId][gameId] === true
    );
  }

  function updateStudentGameOverride(studentId, gameId, enabled) {
    studentId = String(studentId || "").trim();
    gameId = String(gameId || "").trim();
    if (!studentId) return Promise.reject(new Error("Student is required."));
    if (!gameId) return Promise.reject(new Error("Activity is required."));

    return readOnce().then(function (settings) {
      settings.studentGameOverrides = settings.studentGameOverrides || {};
      settings.studentGameOverrides[studentId] = settings.studentGameOverrides[studentId] || {};

      if (enabled) {
        settings.studentGameOverrides[studentId][gameId] = true;
      } else {
        delete settings.studentGameOverrides[studentId][gameId];
        if (!Object.keys(settings.studentGameOverrides[studentId]).length) {
          delete settings.studentGameOverrides[studentId];
        }
      }
      return save(settings);
    });
  }

  // Games that stay open while a class is locked. Stored as one
  // comma-separated string (e.g. "shorashim,yiddish") so older single-game
  // values keep working.
  function lockedGameList(value) {
    return String(value || "").split(",").map(function (v) { return v.trim(); }).filter(Boolean);
  }

  // Each star remembers when it should switch itself off, so a star that is
  // forgotten does not keep a game open through later locks.
  // classLockedGameOverrideUntil = { et: { gameId: epochMs }, wt: {...} }.
  // A star with no saved time (from before this change) never expires.
  function lockedGameExpiry(settings, classId, gameId) {
    const map = settings && settings.classLockedGameOverrideUntil && settings.classLockedGameOverrideUntil[classId];
    const value = map && typeof map === "object" ? Number(map[gameId]) : 0;
    return value > 0 ? value : 0;
  }

  // Locks, stars and timers use the school's clock (school-clock.js, the server's time), never this computer's own clock.
  function schoolDate() {
    const clock = typeof window !== "undefined" && window.B3SchoolClock;
    return clock ? new Date(clock.now()) : new Date();
  }

  function activeLockedGameList(settings, classId, date) {
    const nowMs = (date instanceof Date ? date : schoolDate()).getTime();
    const raw = settings && settings.classLockedGameOverride ? settings.classLockedGameOverride[classId] : "";
    return lockedGameList(raw).filter(function (id) {
      const until = lockedGameExpiry(settings, classId, id);
      return !until || until > nowMs;
    });
  }

  // When a new star should switch itself off: at the end of the lock that is
  // happening now, or of the next lock later today; otherwise at midnight.
  function lockedGameExpiryFor(settings, classId, date) {
    const d = date instanceof Date ? date : schoolDate();
    const now = getNewYorkNow(d);
    const startOfMinute = d.getTime() - (d.getTime() % 60000);
    const at = function (minutesAhead) { return startOfMinute + minutesAhead * 60000; };
    const normalized = normalizeSettings(settings);
    const access = normalized.classAccess[classId];
    // Everything left open closes when the next class time starts, a star too.
    const midnight = (access ? access.lockWindows[now.day] : []).reduce(function (first, range) {
      const start = timeToMinutes(range.start);
      return start > now.minutes && start !== timeToMinutes(range.end) ? Math.min(first, at(start - now.minutes)) : first;
    }, at(1440 - now.minutes));
    if (normalized.siteEnabled === false || !access || modeNow(access, d) === "locked") return midnight;
    const ranges = Array.isArray(access.lockWindows[now.day]) ? access.lockWindows[now.day] : [];
    let best = 0;
    ranges.forEach(function (range) {
      const start = timeToMinutes(range.start), end = timeToMinutes(range.end);
      if (start === end) return; // all-day lock: midnight
      let ahead = null;
      if (minuteIsInRange(now.minutes, range)) ahead = (end - now.minutes + 1440) % 1440;
      if (ahead !== null && ahead > 0 && (!best || ahead < best)) best = ahead;
    });
    return best ? Math.min(at(best), midnight) : midnight;
  }

  // When a star on a new class switches itself off: the next New York midnight (a manual lock has no end time).
  function newYorkMidnightMs() {
    const d = schoolDate(), now = getNewYorkNow(d);
    return d.getTime() - (d.getTime() % 60000) + (1440 - now.minutes) * 60000;
  }

  function classHasLockedGameOverride(settings, classId, gameId, date) {
    if (!["et", "wt"].includes(classId) || !gameId) return false;
    return activeLockedGameList(settings, classId, date).indexOf(String(gameId)) !== -1;
  }

  // Rewrites one class's stars: drops expired ones, then adds/removes gameId.
  function writeLockedGames(settings, classId, ids, addId) {
    const date = schoolDate();
    settings.classLockedGameOverride = settings.classLockedGameOverride || { et: "", wt: "" };
    settings.classLockedGameOverrideUntil = settings.classLockedGameOverrideUntil || {};
    const oldUntil = settings.classLockedGameOverrideUntil[classId] || {};
    const until = {};
    ids.forEach(function (id) { if (oldUntil[id]) until[id] = oldUntil[id]; });
    if (addId) until[addId] = lockedGameExpiryFor(settings, classId, date);
    settings.classLockedGameOverride[classId] = ids.join(",");
    settings.classLockedGameOverrideUntil[classId] = until;
  }

  function setClassLockedGame(classId, gameId, keepOpen) {
    if (!["et", "wt"].includes(classId)) return Promise.reject(new Error("Unknown class."));
    gameId = String(gameId || "").trim();
    if (!gameId) return Promise.reject(new Error("Activity is required."));
    if (currentAccess.role === "teacher") {
      return readOnce().then(function(settings){ return saveTeacherClassAccess(classId,{action:"star",gameId:gameId,keepOpen:Boolean(keepOpen),expiresAt:keepOpen?lockedGameExpiryFor(settings,classId):0}); });
    }
    return readOnce().then(function (settings) {
      const list = activeLockedGameList(settings, classId).filter(function (id) { return id !== gameId; });
      if (keepOpen) list.push(gameId);
      writeLockedGames(settings, classId, list, keepOpen ? gameId : "");
      return save(settings);
    });
  }

  function updateClassLockedGameOverride(classId, gameId) {
    if (!["et", "wt"].includes(classId)) return Promise.reject(new Error("Unknown class."));
    const value = String(gameId || "").trim();
    return readOnce().then(function (settings) {
      writeLockedGames(settings, classId, lockedGameList(value), value);
      return save(settings);
    });
  }

  function updateClassMode(classId, mode, until) {
    if (!["et", "wt"].includes(classId)) return Promise.reject(new Error("Unknown class."));
    if (!["auto", "open", "locked"].includes(mode)) return Promise.reject(new Error("Unknown access mode."));
    if (currentAccess.role === "teacher") return saveTeacherClassAccess(classId,{action:"mode",mode:mode,until:until});
    return Promise.all([readOnce(), classDay()]).then(function (got) {
      const settings = got[0], day = got[1], access = settings.classAccess[classId];
      access.mode = mode;
      delete access.openUntil; // choosing a mode ends any timed unlock
      delete access.modeUntil;
      // Locked and Open last until the next class time starts, then the class keeps to its schedule again.
      const next = choiceEnd(day, day.timesOf(classId, { settings: settings }), mode, until);
      if (mode !== "auto" && next) access.modeUntil = next;
      return save(settings);
    }).then(function (saved) { return mode === "locked" ? closeAllowed(classId).then(function () { return saved; }) : saved; });
  }

  // Locked "until recess" ends when the next recess starts; otherwise Locked and Open last until the next class time starts.
  function choiceEnd(day, days, mode, until) {
    return day[mode === "locked" && until === "recess" ? "nextBreak" : "nextStart"](days, schoolDate().getTime());
  }

  // The one timetable per class (class-day.js), loaded when a teacher first changes something.
  let classDayLoad = null;
  const settingsScriptSrc = typeof document !== "undefined" && document.currentScript ? document.currentScript.src : "";
  function classDay() {
    if (window.B3ClassDay) return Promise.resolve(window.B3ClassDay);
    if (!classDayLoad) classDayLoad = new Promise(function (resolve, reject) {
      const script = document.createElement("script");
      script.src = new URL("class-day.js?v=20261215-day1", settingsScriptSrc || location.href).href;
      script.onload = function () { resolve(window.B3ClassDay); };
      script.onerror = function () { classDayLoad = null; reject(new Error("The class times could not load. Please try again.")); };
      document.head.appendChild(script);
    });
    return classDayLoad;
  }

  // Choosing Locked closes what was let through a lock before ("Allow now"); the teacher can let a tool through again after it.
  function closeAllowed(classId) {
    return ensureFirebase().db.ref("multiplayerCenter/workspaces/" + WORKSPACE_ID + "/classes/" + classId + "/itemAccess/allowUntil").set(null);
  }

  // Teacher Home's three choices, for any class: "auto" = Keep to schedule, "locked", "open" (see class-day.js).
  // until = "recess" with "locked": "Close until recess".
  function setClassChoice(classId, choice, until) {
    if (typeof classId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(classId)) return Promise.reject(new Error("Choose a class."));
    if (!["auto", "open", "locked"].includes(choice)) return Promise.reject(new Error("Unknown choice."));
    let saved;
    if (["et", "wt"].includes(classId)) saved = updateClassMode(classId, choice, until);
    else if (currentAccess.role === "teacher") saved = manageClassAccessAction(classId, "platform", { mode: choice, until: until });
    else {
      const db = ensureFirebase().db, base = "b3Games/workspaces/" + WORKSPACE_ID + "/classes/" + classId;
      const schedulePath = "multiplayerCenter/workspaces/" + WORKSPACE_ID + "/classes/" + classId + "/schedule";
      saved = Promise.all([classDay(), db.ref(schedulePath).once("value")]).then(function (got) {
        const schedule = got[1].val(), next = choiceEnd(got[0], got[0].timesOf(classId, { schedule: schedule }), choice, until), updates = {};
        // Only "Keep to schedule" makes the class use its class times (class-day.js follows()).
        if (choice === "auto") updates[schedulePath + "/enabled"] = true;
        else if (!next && got[0].follows(classId, schedule)) updates[schedulePath + "/enabled"] = false;
        updates[base + "/access/mode"] = choice;
        updates[base + "/access/modeUntil"] = choice !== "auto" && next ? next : null;
        updates[base + "/access/openUntil"] = null;
        updates[base + "/siteEnabled"] = true;
        if (choice !== "locked") updates[base + "/access/stars"] = null;
        return db.ref().update(updates);
      }).then(function () { return choice === "locked" ? closeAllowed(classId) : null; });
    }
    // The older LOCK button also locked every tool one by one. Clear those, or the boys stay out while the class says it is open.
    return saved.then(function (result) {
      return choice === "locked" ? result : manageStudentLocks(classId, { action: "setAll", locked: false }).then(function () { return result; });
    });
  }

  // The class's one switch: during class close the whole site (true) or only the games (false). Saved by the class access server function.
  function setClassWholeSite(classId, on) {
    return saveTeacherClassAccess(classId, { action: "wholeSite", enabled: on === true, actorMode: currentAccess.role === "teacher" ? "teacher" : "owner" });
  }

  // Timed unlock: the class is open for `minutes` (15/30/45/60, rest of today, or any custom number up to a whole day = 1440),
  // then goes back to whatever it was (locked, or the schedule).
  // 0 ends it now. Same data for owner and teachers, so every student page reads one place.
  function updateClassTimedOpen(classId, minutes) {
    if (!["et", "wt"].includes(classId)) return Promise.reject(new Error("Unknown class."));
    minutes = Math.round(Number(minutes));
    if (!(minutes >= 0 && minutes <= 1440)) return Promise.reject(new Error("Choose up to 1440 minutes (a whole day)."));
    if (currentAccess.role === "teacher") return saveTeacherClassAccess(classId,{action:"timedOpen",minutes:minutes});
    return Promise.all([readOnce(), classDay()]).then(function (got) {
      const settings = got[0], now = schoolDate().getTime();
      // Never past the start of the next class time: everything closes again then.
      const until = minutes ? got[1].cap(now + minutes * 60000, got[1].timesOf(classId, { settings: settings }), now) : 0;
      if (until) settings.classAccess[classId].openUntil = until; else delete settings.classAccess[classId].openUntil;
      return save(settings);
    });
  }

  function updateClassLockWindows(classId, lockWindows) {
    if (!["et", "wt"].includes(classId)) return Promise.reject(new Error("Unknown class."));
    if (currentAccess.role === "teacher") return saveTeacherClassAccess(classId,{action:"lockWindows",lockWindows:lockWindows});
    return readOnce().then(function (settings) {
      const fallback = settings.classAccess[classId].lockWindows;
      const normalized = {};
      DAY_KEYS.forEach(function (day) {
        normalized[day] = normalizeDayLockWindows(lockWindows && lockWindows[day], fallback[day]);
      });
      settings.classAccess[classId].lockWindows = normalized;
      return save(settings);
    });
  }

  function timeToMinutes(value) {
    const parts = String(value || "").split(":");
    if (parts.length !== 2) return 0;
    const h = Math.max(0, Math.min(23, Number(parts[0]) || 0));
    const m = Math.max(0, Math.min(59, Number(parts[1]) || 0));
    return h * 60 + m;
  }

  function getNewYorkNow(date) {
    const d = date instanceof Date ? date : schoolDate();
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: TIME_ZONE,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    });
    const parts = {};
    formatter.formatToParts(d).forEach(function (part) {
      if (part.type !== "literal") parts[part.type] = part.value;
    });
    const dayMap = { Sun: "sun", Mon: "mon", Tue: "tue", Wed: "wed", Thu: "thu", Fri: "fri", Sat: "sat" };
    return {
      day: dayMap[parts.weekday] || "sun",
      minutes: (Number(parts.hour) || 0) * 60 + (Number(parts.minute) || 0)
    };
  }

  function minuteIsInRange(minutes, range) {
    const start = timeToMinutes(range.start);
    const end = timeToMinutes(range.end);
    if (start === end) return true; // explicit all-day lock
    if (start < end) return minutes >= start && minutes < end;
    return minutes >= start || minutes < end;
  }

  function isInLockedPeriod(lockWindows, date) {
    const now = getNewYorkNow(date);
    const ranges = lockWindows && Array.isArray(lockWindows[now.day]) ? lockWindows[now.day] : [];
    return ranges.some(function (range) { return minuteIsInRange(now.minutes, range); });
  }

  // "open" / "locked" until their end time, then "auto" (Keep to schedule). The same rule as class-day.js.
  function modeNow(access, date) {
    const now = (date instanceof Date ? date : schoolDate()).getTime();
    return access.modeUntil && access.modeUntil <= now ? "auto" : access.mode;
  }

  // game = false asks about a learning tool, which stays open in class unless the class closes the whole site.
  function isClassOpen(settings, classId, date, game) {
    const normalized = normalizeSettings(settings);
    if (normalized.siteEnabled === false) return false;
    if (!["et", "wt"].includes(classId)) return false;

    const access = normalized.classAccess[classId];
    if (access.openUntil && access.openUntil > (date instanceof Date ? date : schoolDate()).getTime()) return true;
    if (modeNow(access, date) === "open") return true;
    if (modeNow(access, date) === "locked") return false;
    return !isInLockedPeriod(access.lockWindows, date) || (game === false && access.wholeSite !== true);
  }

  function describeClassAccess(settings, classId, date) {
    const normalized = normalizeSettings(settings);
    if (normalized.siteEnabled === false) return { open: false, reason: "Emergency master lock" };
    if (!["et", "wt"].includes(classId)) return { open: false, reason: "Class not assigned" };

    const access = normalized.classAccess[classId];
    if (access.openUntil && access.openUntil > (date instanceof Date ? date : schoolDate()).getTime()) return { open: true, reason: "Timed unlock", openUntil: access.openUntil };
    if (modeNow(access, date) === "open") return { open: true, reason: "Manual override: OPEN" };
    if (modeNow(access, date) === "locked") return { open: false, reason: "Manual override: LOCKED" };
    const locked = isInLockedPeriod(access.lockWindows, date);
    return { open: !locked, reason: locked ? "Automatic schedule: LOCKED period" : "Automatic schedule: open" };
  }

  // ---------------------------------------------------------------------
  // Phones and tablets sign in by REDIRECT, not a pop-up.
  // On an iPhone (Chrome or Safari) the Google pop-up opens as a new tab; after
  // the teacher picks an account, the page that should hand the login back is
  // blocked ("Pop-ups blocked on auth.sols.tools") and sols.tools waits forever.
  // A redirect takes the whole tab to Google and back, which phones allow.
  // auth.sols.tools is the same site as sols.tools, so the returning page can
  // read the result. Computers keep the pop-up.
  // ---------------------------------------------------------------------
  const REDIRECT_PENDING_KEY = "b3GoogleRedirectSignIn";
  const SIGNIN_ERROR_KEY = "b3GoogleSignInError";
  // Waiting on Google's answer holds the whole page, so keep it short; and only
  // a trip started in the last few minutes counts as "coming back from Google".
  // (A tab opened from this one copies its sessionStorage, flag included.)
  const REDIRECT_RESULT_TIMEOUT_MS = 8000;
  const REDIRECT_PENDING_MAX_AGE_MS = 10 * 60 * 1000;
  function prefersRedirectSignIn() {
    try {
      const nav = window.navigator || {};
      const ua = String(nav.userAgent || "");
      if (/iPhone|iPad|iPod|Android/i.test(ua)) return true;
      if (/Macintosh/.test(ua) && Number(nav.maxTouchPoints) > 1) return true; // iPad asking for the desktop site
      if (nav.userAgentData && nav.userAgentData.mobile === true) return true;
    } catch (_) {}
    return false;
  }
  function redirectSignInPending() {
    try {
      const raw = sessionStorage.getItem(REDIRECT_PENDING_KEY);
      if (!raw) return false;
      const age = Date.now() - Number(raw);
      if (age >= 0 && age < REDIRECT_PENDING_MAX_AGE_MS) return true;
      sessionStorage.removeItem(REDIRECT_PENDING_KEY); // left over from an old trip: forget it
      return false;
    } catch (_) { return false; }
  }
  function markRedirectSignIn(on) {
    try {
      if (on) { sessionStorage.setItem(REDIRECT_PENDING_KEY, String(Date.now())); sessionStorage.removeItem(SIGNIN_ERROR_KEY); }
      else sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    } catch (_) {}
  }
  function saveSignInError(message) {
    try { sessionStorage.setItem(SIGNIN_ERROR_KEY, message); } catch (_) {}
    try { window.dispatchEvent(new CustomEvent("b3-google-signin-error", { detail: { message: message } })); } catch (_) {}
  }
  // Pages show this next to their Google button after a redirect sign-in failed.
  function takeGoogleSignInError() {
    try {
      const message = sessionStorage.getItem(SIGNIN_ERROR_KEY) || "";
      sessionStorage.removeItem(SIGNIN_ERROR_KEY);
      return message;
    } catch (_) { return ""; }
  }
  function startRedirectSignIn(savedAuth, provider) {
    markRedirectSignIn(true);
    return savedAuth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL)
      .then(function () { return savedAuth.signInWithRedirect(provider); })
      .then(function () { return null; }, function (error) { markRedirectSignIn(false); throw error; });
  }

  // Runs once when the tab comes back from Google. Copies the login into this
  // tab, checks it is a real teacher, and if not signs it out again and keeps
  // a plain message for the page, instead of leaving the page blank.
  let redirectFinish = null;
  function finishRedirectSignIn() {
    if (!redirectSignInPending()) return Promise.resolve(null);
    if (redirectFinish) return redirectFinish;
    redirectFinish = (async function () {
      const services = ensureFirebase();
      if (!services || !services.auth) { markRedirectSignIn(false); return null; }
      const savedAuth = getRememberedTeacherAuth();
      let result = null;
      try {
        // Firebase finishes the redirect while it loads the saved login, so a
        // login that is already there is the one Google sent back: use it at
        // once. Only ask Google (and wait) when there is none, to learn why.
        await withTimeout(Promise.resolve(waitForAuthState(savedAuth)), REDIRECT_RESULT_TIMEOUT_MS, "Google sign-in did not come back in time.");
        if (!savedAuth.currentUser) result = await withTimeout(savedAuth.getRedirectResult(), REDIRECT_RESULT_TIMEOUT_MS, "Google sign-in did not come back in time.");
      } catch (error) {
        markRedirectSignIn(false);
        console.warn("Google redirect sign-in failed:", error);
        saveSignInError("Google sign-in did not finish (" + ((error && (error.code || error.message)) || "unknown error") + "). Please try again.");
        return null;
      }
      markRedirectSignIn(false);
      const user = (result && result.user) || savedAuth.currentUser;
      if (!user) {
        saveSignInError("Google sign-in did not finish. Please tap Sign in with Google again.");
        return null;
      }
      await services.auth.setPersistence(window.firebase.auth.Auth.Persistence.SESSION);
      if (services.auth.currentUser !== user) await services.auth.updateCurrentUser(user);
      const access = await readUserAccess(user);
      currentAccess = access;
      if (!access.authorized) {
        await savedAuth.signOut().catch(function () {});
        await services.auth.signOut().catch(function () {});
        saveSignInError(access.checkFailed
          ? "We could not check your account just now. Please wait a minute and sign in again."
          : "This Google account" + (user.email ? " (" + user.email + ")" : "") + " is not set up as a Fun Torah Tools teacher. Sign in with the email your school gave you.");
        return null;
      }
      return user;
    })().finally(function () { redirectFinish = null; });
    return redirectFinish;
  }

  function signInWithGoogle() {
    const services = ensureFirebase();
    if (!services || !services.auth) return Promise.reject(new Error("Firebase Authentication is not configured."));
    const provider = new window.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    try { sessionStorage.removeItem(NO_RESTORE_KEY); } catch (_) {}
    const savedAuth = getRememberedTeacherAuth();
    if (prefersRedirectSignIn()) return startRedirectSignIn(savedAuth, provider);
    return savedAuth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL)
      .then(function () { return savedAuth.signInWithPopup(provider); }).catch(function (error) {
      const code = error && error.code ? error.code : "";
      if (code === "auth/popup-blocked" || code === "auth/cancelled-popup-request" || code === "auth/operation-not-supported-in-this-environment") {
        return startRedirectSignIn(savedAuth, provider);
      }
      throw error;
    }).then(function (result) {
      // Redirect sign-in leaves this page and returns later, so there is no
      // immediate result object in that branch. onAuthStateChanged will finish it.
      if (!result) return null;
      return services.auth.setPersistence(window.firebase.auth.Auth.Persistence.SESSION)
        .then(function () { return services.auth.updateCurrentUser(result.user); })
        .then(function () { return readUserAccess(result.user); }).then(function(access){
        currentAccess = access;
        if(document.readyState === "loading") document.addEventListener("DOMContentLoaded",()=>showToolVersions(access),{once:true});
        else showToolVersions(access);
        if (!access.authorized) {
          return savedAuth.signOut().then(function () { return services.auth.signOut(); }).then(function () {
            const error = access.checkFailed
              ? new Error("We could not check your account just now. Please wait a minute and sign in again.")
              : new Error("This Google account is not authorized for Fun Torah Tools.");
            error.code = access.checkFailed ? "b3/access-check-failed" : "b3/unauthorized-user";
            throw error;
          });
        }
        return result.user;
      });
    });
  }

  function signOut() {
    teacherSignOutVersion++;
    const services = ensureFirebase();
    if (!services || !services.auth) return Promise.resolve();
    return getRememberedTeacherAuth().signOut().then(function () { return services.auth.signOut(); });
  }


  // Ends only the STUDENT's session in this tab. The teacher's remembered
  // Google login is untouched, and this tab will not adopt it automatically.
  async function endStudentSession() {
    try { sessionStorage.setItem(NO_RESTORE_KEY, "1"); } catch (_) {}
    try { STUDENT_STORAGE_KEYS.forEach(function (k) { sessionStorage.removeItem(k); }); sessionStorage.removeItem(ACTING_KEY); } catch (_) {}
    const services = ensureFirebase();
    const user = services && services.auth && services.auth.currentUser;
    if (user && !isGoogleUser(user)) await services.auth.signOut();
  }

  // Verified teachers can switch between dashboards and student demonstrations.
  function showToolVersions(access) {
    const oldBar = document.getElementById('b3ToolVersions');
    if (oldBar) oldBar.remove();
    if (!document.body || !access || !access.authorized || getActingStudent()) return;
    const versions = {
      yiddish:['yiddish/teacher.html','yiddish/index.html'],
      record_pesukim:['record_pesukim/teacher.html','record_pesukim/student.html'],
      chazara:['chazara/teacher.html','chazara/index.html'],
      shorashim:['shorashim/teacher.html','shorashim/index.html'],
      'rashi-letters':['rashi-letters/teacher.html','rashi-letters/student.html'],
      gematria:['gematria/teacher.html','gematria/index.html'],
      'daily-checklist':['daily-checklist/teacher.html','daily-checklist/index.html'],
      halacha:['halacha/teacher.html','halacha/index.html?teacher=1'],
      'weekly-quiz':['weekly-quiz/teacher.html','weekly-quiz/index.html'],
      'game-show':['game-show/teacher.html','game-show/player.html'],
      'student-rewards':['student-rewards/teacher.html','student-rewards/student.html']
    };
    const base = new URL(SITE_BASE), current = new URL(location.href);
    if (current.origin !== base.origin || current.pathname.indexOf(base.pathname) !== 0) return;
    let path = current.pathname.slice(base.pathname.length);
    const folder = path.split('/')[0], pair = versions[folder];
    if (path === folder || path === folder + '/') path = folder + '/index.html';
    if (!pair || !pair.some(p=>p.split('?')[0]===path)) return;
    let bar = document.getElementById('b3ToolVersions');
    if (bar) bar.remove();
    bar = document.createElement('nav'); bar.id = 'b3ToolVersions';
    bar.setAttribute('aria-label','Tool version');
    bar.style.cssText='display:flex;gap:10px;flex-wrap:wrap;justify-content:center;align-items:center;padding:10px 16px;margin:64px 0 0;background:#eef4f2;font:600 15px Arial;color:#163c49;position:relative;z-index:1';
    const requested = current.searchParams.get('class');
    const validClass = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id);
    const classId = validClass(requested) ? requested : (access.classIds || []).find(validClass) || (access.role==='admin'?'et':'');
    pair.forEach((path,index)=>{
      const link = document.createElement('a'), target = new URL(path,SITE_BASE);
      if (classId) target.searchParams.set('class',classId);
      if (index===1) target.searchParams.set('demo','1');
      link.href=target.href; link.textContent=index===0?'Teacher version':'Student version';
      link.style.cssText='padding:8px 14px;border-radius:8px;background:white;color:#163c49;text-decoration:none;border:1px solid #cbd8d5';
      if (index===1) {
        // This is a teacher-authorized, read-only student preview. Do not
        // impersonate a student or switch Firebase identities from this link.
        // The separate "Sign in as a student" action remains available when
        // a teacher intentionally needs to test an actual student session.
        link.title = 'Preview the student version with your teacher login; student progress is not saved';
      }
      bar.appendChild(link);
    });
    document.body.insertBefore(bar,document.body.firstChild);
  }

  function onAuthStateChanged(callback) {
    const services = ensureFirebase();
    if (!services || !services.auth) {
      callback(null, false);
      endAuthChecking();
      return function unsubscribe() {};
    }
    return services.auth.onAuthStateChanged(async function (user) {
      // Back from Google's sign-in page (phones): finish that first. If it
      // put a new login into this tab, the next auth event handles it.
      if (redirectSignInPending()) {
        try { await finishRedirectSignIn(); }
        catch (error) { console.warn("Could not finish Google sign-in:", error); markRedirectSignIn(false); }
        if (services.auth.currentUser !== user) return;
      }
      // A student identity sitting in a non-student tab is not this tab's
      // identity: let the remembered teacher replace it.
      if (user && !isGoogleUser(user) && !isStudentTab() && !teacherRestoreBlocked()) {
        try { if (await restoreTeacher(services)) return; }
        catch (error) { console.warn("Could not restore teacher sign-in:", error); }
      }
      if (!user) {
        try { if (await restoreTeacher(services)) return; }
        catch (error) { console.warn("Could not restore teacher sign-in:", error); }
        currentAccess = { authorized:false, role:"", classIds:[] };
        if (window.B3OwnerTeacherView && window.B3OwnerTeacherView.unmountSwitch) window.B3OwnerTeacherView.unmountSwitch();
        setSignedInHint(false);
        callback(null, false, currentAccess);
        endAuthChecking();
        return;
      }
      // A teacher who chose "Sign in as a student" sees every page exactly as
      // that student does until they press Exit. This only ever removes
      // teacher access in this tab; it never grants anything.
      const acting = getActingStudent();
      if (acting) {
        currentAccess = { authorized:false, role:"", classIds:[], actingAsStudent:acting };
        callback(user, false, currentAccess);
        endAuthChecking();
        return;
      }
      readUserAccess(user).then(function(access){
        currentAccess = access;
        if(document.readyState === "loading") document.addEventListener("DOMContentLoaded",()=>showToolVersions(access),{once:true});
        else showToolVersions(access);
        showOwnerTeacherView(access, user);
        setSignedInHint(access.authorized);
        if (access.authorized) rememberTeacher(user);
        callback(user, access.authorized, access);
        endAuthChecking();
        // Issue #667: the legacy migration below downloads the whole student list
        // (several MB). It only needs to catch up occasionally, so run it at most
        // once a day per browser instead of on every owner page view.
        if (access.authorized && access.role === "admin" && workspaceSeedDue()) {
          services.db.ref(SETTINGS_KEY).once("value").then(function (snapshot) {
            return mirrorWorkspaceSettings(services, normalizeSettings(snapshot.val())).then(function () {
              return migrateWorkspaceData(services, user);
            });
          }).catch(function (error) {
            console.warn("Could not seed B3 workspace " + WORKSPACE_ID + ":", error);
          });
        }
      });
    });
  }

  // ---------------------------------------------------------------------
  // Teacher "Sign in as a student"
  // The teacher's Google sign-in stays in place. We fetch the student's
  // passcode through the existing teacher-only funTorahManageStudents "list"
  // action (which already checks the teacher owns that class), save the same
  // values a normal student sign-in saves, and mark this tab as acting.
  // ---------------------------------------------------------------------
  const ACTING_KEY = "b3ActingAsStudent";
  const ACTING_ID = /^[A-Za-z0-9_-]{1,100}$/;
  const STUDENT_STORAGE_KEYS = ["b3Games_studentId", "b3Games_studentName", "b3Games_studentClass", "b3Games_classPin",
    "posukPractice_studentId", "posukPractice_studentName", "weeklyQuiz_classId"];
  const MANAGE_STUDENTS_URL = "https://us-central1-b3-games.cloudfunctions.net/funTorahManageStudents";
  const SITE_BASE = (function () {
    try {
      const own = document.currentScript && document.currentScript.src;
      const tag = own || Array.prototype.map.call(document.getElementsByTagName("script"), function (s) { return s.src; })
        .find(function (src) { return /\/site-settings\.js(\?|$)/.test(src || ""); });
      return new URL(".", tag || location.href).href;
    } catch (e) { return ""; }
  })();

  // One named student tab per teacher browser: asking for it again returns the
  // tab that is already open instead of making a second one.
  const STUDENT_TAB_NAME = "b3StudentTab";
  const ACT_CHANNEL = "b3ActAsStudentChannel";
  const TOKEN_KEY = "b3ActAsToken";
  let teacherSessionPersistence = false;
  let lastStudentTab = null;
  let actChannel = null;

  function withTimeout(promise, ms, message) {
    let timer;
    return Promise.race([Promise.resolve(promise), new Promise(function (_, reject) {
      timer = setTimeout(function () { reject(new Error(message)); }, ms);
    })]).finally(function () { clearTimeout(timer); });
  }
  function sleepMs(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function tabIsActingStudent(tab) {
    try { return Boolean(tab && !tab.closed && tab.sessionStorage.getItem(ACTING_KEY)); } catch (e) { return false; }
  }
  // Must run synchronously inside the click so pop-up blockers allow a new tab.
  function openStudentTab() {
    let tab = null;
    try { tab = window.open("", STUDENT_TAB_NAME); } catch (e) {}
    if (!tab) return null;
    try { tab.name = STUDENT_TAB_NAME; } catch (e) {}
    try { tab.focus(); } catch (e) {}
    lastStudentTab = tab;
    return tab;
  }
  function findStudentTab() {
    if (tabIsActingStudent(lastStudentTab)) return lastStudentTab;
    let tab = null;
    try { tab = window.open("", STUDENT_TAB_NAME); } catch (e) {}
    if (tabIsActingStudent(tab)) { lastStudentTab = tab; return tab; }
    try { if (tab && tab.location.href === "about:blank") tab.close(); } catch (e) {}
    return null;
  }
  function discardStudentTab(tab) {
    // Never close a tab that still shows a student; only an empty/failed one.
    try { if (tab && !tabIsActingStudent(tab)) tab.close(); } catch (e) {}
  }
  function isSeparateStudentTab() {
    try { return Boolean(getActingStudent() && sessionStorage.getItem("b3ActAsSeparateTab") === "1"); } catch (e) { return false; }
  }

  // Fully retire whatever student a tab was showing: sign that student out,
  // wipe the tab's storage, stop the old page, and confirm it is empty
  // before anything for the next student is written.
  async function resetStudentTab(tab) {
    if (!tab || tab.closed) throw new Error("The student tab was closed. Please try again.");
    try {
      const fb = tab.firebase;
      if (fb && fb.auth) await withTimeout(fb.auth().signOut(), 3000, "sign-out timed out");
    } catch (e) {}
    try { tab.sessionStorage.clear(); } catch (e) {}
    try { tab.location.replace("about:blank"); } catch (e) {}
    let blank = false;
    for (let i = 0; i < 60 && !blank; i++) {
      if (tab.closed) throw new Error("The student tab was closed. Please try again.");
      try { blank = tab.location.href === "about:blank" && tab.document.readyState === "complete"; } catch (e) {}
      if (!blank) await sleepMs(50);
    }
    let left = -1;
    try { tab.sessionStorage.clear(); left = tab.sessionStorage.length; } catch (e) {}
    if (!blank || left !== 0) throw new Error("Could not clear the previous student's session. Close the student tab and try again.");
  }

  function newActToken() {
    try { const a = new Uint32Array(4); crypto.getRandomValues(a); return Array.prototype.join.call(a, "-"); }
    catch (e) { return String(Date.now()) + "-" + Math.random().toString(36).slice(2); }
  }

  function getActingStudent() {
    try {
      const raw = JSON.parse(sessionStorage.getItem(ACTING_KEY) || "null");
      if (!raw || !ACTING_ID.test(String(raw.id || "")) || !ACTING_ID.test(String(raw.classId || ""))) return null;
      return { id:String(raw.id), name:String(raw.name || raw.id), classId:String(raw.classId), className:String(raw.className || raw.classId), startedAt:raw.startedAt || null };
    } catch (e) { return null; }
  }

  function clearStudentStorage() {
    try { STUDENT_STORAGE_KEYS.forEach(function (k) { sessionStorage.removeItem(k); }); } catch (e) {}
    // Per-tab caches (Yiddish session, Halacha view, etc.) belong to the old identity.
    try { sessionStorage.clear(); } catch (e) {}
  }

  async function listStudentsForActing() {
    const services = ensureFirebase();
    const user = services && services.auth && services.auth.currentUser;
    if (!user) throw new Error("Sign in with your teacher Google account first.");
    const access = await readUserAccess(user);
    if (!access.authorized) throw new Error("This Google account is not a Fun Torah Tools teacher.");
    let classIds = access.classIds || [];
    if (access.role === "admin") {
      const all = (await services.db.ref(WORKSPACE_ROOT_KEY + "/classes").once("value")).val() || {};
      classIds = Object.keys(all);
    }
    const rows = await Promise.all(classIds.filter(function (id) { return ACTING_ID.test(id); }).map(function (id) {
      return services.db.ref(WORKSPACE_ROOT_KEY + "/classes/" + id).once("value").then(function (snap) {
        const cls = snap.val();
        if (!cls || cls.active === false) return null;
        const students = Object.keys(cls.members || {}).filter(function (sid) {
          const m = cls.members[sid];
          return ACTING_ID.test(sid) && m && m.active !== false;
        }).map(function (sid) {
          return { id:sid, name:String(cls.members[sid].name || sid), demo:cls.members[sid].demo === true };
        }).filter(function (s) { return !s.demo; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
        return { classId:id, className:String(cls.name || id.toUpperCase()), students:students };
      });
    }));
    return rows.filter(function (r) { return r; })
      .sort(function (a, b) { return a.className.localeCompare(b.className); });
  }

  // Only same-site tool pages may be used as the landing page after sign-in.
  const NEXT_PATH = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\.html(\?[A-Za-z0-9_=&%.-]*)?$/;
  async function startActingAsStudent(classId, studentId, studentTab, nextPath) {
    classId = String(classId || ""); studentId = String(studentId || "");
    if (!ACTING_ID.test(classId) || !ACTING_ID.test(studentId)) throw new Error("Choose a student.");
    const services = ensureFirebase();
    const user = services && services.auth && services.auth.currentUser;
    if (!user) throw new Error("Sign in with your teacher Google account first.");
    const access = await readUserAccess(user);
    if (!access.authorized) throw new Error("This Google account is not a Fun Torah Tools teacher.");
    if (access.role !== "admin" && (access.classIds || []).indexOf(classId) < 0) throw new Error("This class is not assigned to your teacher account.");
    const cls = (await services.db.ref(WORKSPACE_ROOT_KEY + "/classes/" + classId).once("value")).val();
    const member = cls && cls.members && cls.members[studentId];
    if (!cls || cls.active === false || !member || member.active === false) throw new Error("That student is not active in this class.");
    const response = await fetch(MANAGE_STUDENTS_URL, {
      method:"POST", signal:AbortSignal.timeout(15000),
      headers:{ "Content-Type":"application/json", "Authorization":"Bearer " + await user.getIdToken() },
      body:JSON.stringify({ action:"list", classId:classId })
    });
    const result = await response.json().catch(function () { return {}; });
    if (!response.ok) throw new Error(result.error || "Could not open this student's account.");
    const pin = String((result.passcodes || {})[studentId] || "").trim();
    if (!pin) throw new Error("This student doesn't have a passcode yet. Set one in Manage Class first.");
    const name = String(member.name || studentId);
    // The student opens in a different tab, with its own Firebase session.
    // Migrate the teacher's existing LOCAL login to SESSION before the child
    // signs in; otherwise Firebase would broadcast the student's identity
    // to every teacher tab using the same browser-wide auth persistence.
    if (studentTab) {
      if (studentTab.closed) throw new Error("The student tab was closed. Please try again.");
      // Only needed once per page; repeating it is what could stall a second switch.
      if (!teacherSessionPersistence) {
        await withTimeout(services.auth.setPersistence(window.firebase.auth.Auth.Persistence.SESSION), 8000,
          "Could not prepare your teacher sign-in. Reload this page and try again.");
        teacherSessionPersistence = true;
      }
      // The previous student (if this tab already shows one) is signed out and
      // wiped completely before the new student's data is written.
      await resetStudentTab(studentTab);
    }
    const studentSession = studentTab ? studentTab.sessionStorage : sessionStorage;
    if (!studentTab) clearStudentStorage();
    if (studentTab) {
      // Proves later switch requests from the student tab came from this teacher tab's own session.
      const token = newActToken();
      try { sessionStorage.setItem(TOKEN_KEY, token); } catch (e) {}
      studentSession.setItem(TOKEN_KEY, token);
      lastStudentTab = studentTab;
    }
    studentSession.setItem("b3Games_studentId", studentId);
    studentSession.setItem("b3Games_studentName", name);
    studentSession.setItem("b3Games_studentClass", classId);
    studentSession.setItem("b3Games_classPin", pin);
    studentSession.setItem("posukPractice_studentId", studentId);
    studentSession.setItem("posukPractice_studentName", name);
    studentSession.setItem("weeklyQuiz_classId", classId);
    studentSession.setItem("b3Games_workspaceId", WORKSPACE_ID);
    studentSession.removeItem("b3TeacherBypass");
    if (nextPath && NEXT_PATH.test(nextPath)) studentSession.setItem("b3ActAsNext", nextPath);
    studentSession.setItem(ACTING_KEY, JSON.stringify({ id:studentId, name:name, classId:classId, className:String(cls.name || classId.toUpperCase()), startedAt:Date.now() }));
    if (studentTab) {
      studentSession.setItem("b3ActAsSeparateTab", "1");
      // Do not leave a cross-tab opener path back into the teacher dashboard.
      studentTab.opener = null;
      studentTab.location.replace(SITE_BASE + "index.html?v=20261019-student-tab");
    } else {
      location.href = SITE_BASE + "index.html?v=20261019-student-tab";
    }
  }

  // The teacher's own demo student: created (or re-added to this class) by
  // the server, then opened exactly like "Sign in as a student".
  async function openMyDemoStudent(classId, studentTab, nextPath) {
    classId = String(classId || "");
    if (!ACTING_ID.test(classId)) throw new Error("Choose a class.");
    const services = ensureFirebase();
    const user = services && services.auth && services.auth.currentUser;
    if (!user) throw new Error("Sign in with your teacher Google account first.");
    const response = await fetch(MANAGE_STUDENTS_URL, {
      method:"POST", signal:AbortSignal.timeout(15000),
      headers:{ "Content-Type":"application/json", "Authorization":"Bearer " + await user.getIdToken() },
      body:JSON.stringify({ action:"demoStudent", classId:classId })
    });
    const result = await response.json().catch(function () { return {}; });
    if (!response.ok || !ACTING_ID.test(String(result.studentId || ""))) throw new Error(result.error || "Could not open your demo student.");
    return startActingAsStudent(classId, result.studentId, studentTab, nextPath);
  }

  function stopActingAsStudent() {
    const separateTab = sessionStorage.getItem("b3ActAsSeparateTab") === "1";
    clearStudentStorage();
    try { sessionStorage.removeItem(ACTING_KEY); } catch (e) {}
    if (separateTab) {
      // The teacher is still signed in in the original tab. Close only this
      // test-student tab; never navigate it to a teacher-only page.
      const services = ensureFirebase();
      Promise.resolve(services && services.auth ? services.auth.signOut() : null).catch(function () {}).then(function () {
        window.close();
        setTimeout(function () { if (!window.closed) location.href = SITE_BASE + "index.html"; }, 150);
      });
      return;
    }
    location.href = SITE_BASE + "teacher-home.html";
  }

  function actingEsc(s) { const d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; }

  function showActingBanner() {
    const acting = getActingStudent();
    if (!acting || window.top !== window || document.getElementById("b3ActingBanner")) return;
    const bar = document.createElement("div");
    bar.id = "b3ActingBanner";
    bar.setAttribute("role", "status");
    bar.style.cssText = "position:fixed;left:16px;right:16px;bottom:14px;margin:0 auto;width:fit-content;z-index:2147483647;display:flex;align-items:center;gap:12px;" +
      "padding:10px 12px 10px 16px;border-radius:999px;background:rgba(124,45,18,.45);color:#fff;font:600 14px/1.3 Arial,sans-serif;" +
      "text-shadow:0 1px 2px rgba(0,0,0,.6);opacity:.8;pointer-events:none";
    const btn = "border:0;border-radius:999px;padding:7px 14px;background:#fff;color:#7c2d12;font:800 13px Arial,sans-serif;cursor:pointer;white-space:nowrap;pointer-events:auto;text-shadow:none";
    bar.innerHTML = '<span>\uD83D\uDC40 Viewing as <strong>' + actingEsc(acting.name) + '</strong> \u00B7 ' + actingEsc(acting.className) + '</span>' +
      (isSeparateStudentTab() ? '<button type="button" data-act="switch" style="' + btn + '">Switch student</button>' : '') +
      '<button type="button" data-act="exit" style="' + btn + '">Exit student view</button>';
    bar.querySelector('[data-act="exit"]').onclick = stopActingAsStudent;
    const sw = bar.querySelector('[data-act="switch"]');
    if (sw) sw.onclick = openActAsStudentPicker;
    document.body.appendChild(bar);
  }

  // Asks the teacher tab (which holds the teacher login) to do something for
  // the student tab. Answers only come back for requests carrying this tab's token.
  function askTeacherTab(payload, ms) {
    return new Promise(function (resolve, reject) {
      let token = "";
      try { token = sessionStorage.getItem(TOKEN_KEY) || ""; } catch (e) {}
      if (!actChannel || !token) { reject(new Error("Please switch students from your teacher tab.")); return; }
      const reqId = String(Date.now()) + Math.random().toString(36).slice(2);
      let timer;
      const handler = function (ev) {
        const m = ev.data || {};
        if (!m.reply || m.reqId !== reqId) return;
        cleanup();
        if (m.error) reject(new Error(m.error)); else resolve(m);
      };
      const cleanup = function () { clearTimeout(timer); actChannel.removeEventListener("message", handler); };
      timer = setTimeout(function () {
        cleanup();
        reject(new Error("Couldn't reach your teacher tab. Keep the teacher tab open and try again."));
      }, ms);
      actChannel.addEventListener("message", handler);
      actChannel.postMessage(Object.assign({ reqId:reqId, token:token }, payload));
    });
  }

  // The teacher tab answers list/switch requests from its own student tab.
  (function setupActChannel() {
    if (typeof BroadcastChannel !== "function") return;
    try { actChannel = new BroadcastChannel(ACT_CHANNEL); } catch (e) { return; }
    if (getActingStudent()) return; // student tabs only ask
    actChannel.onmessage = async function (ev) {
      const m = ev.data || {};
      let mine = "";
      try { mine = sessionStorage.getItem(TOKEN_KEY) || ""; } catch (e) {}
      if (!mine || m.reply || m.token !== mine || !m.reqId) return;
      const reply = function (p) { actChannel.postMessage(Object.assign({ reqId:m.reqId, reply:true }, p)); };
      try {
        if (m.type === "list") {
          reply({ rows: await listStudentsForActing() });
        } else if (m.type === "switch") {
          const tab = findStudentTab();
          if (!tab) throw new Error("The student tab isn't open any more.");
          if (m.demo) await withTimeout(openMyDemoStudent(m.classId, tab), 30000, "Switching took too long. Please try again.");
          else await withTimeout(startActingAsStudent(m.classId, m.studentId, tab), 30000, "Switching took too long. Please try again.");
          reply({ ok:true });
        }
      } catch (e) { reply({ error:(e && e.message) || "Could not switch students." }); }
    };
  })();

  function openActAsStudentPicker() {
    const old = document.getElementById("b3ActAsPicker");
    if (old) old.remove();
    // Inside the student tab the picker asks the teacher tab to do the switch.
    const remote = isSeparateStudentTab();
    const wrap = document.createElement("div");
    wrap.id = "b3ActAsPicker";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.style.cssText = "position:fixed;inset:0;z-index:2147483646;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.55);font-family:Arial,sans-serif";
    const field = "width:100%;box-sizing:border-box;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font:15px Arial,sans-serif;margin-top:6px;background:#fff;color:#1f2937";
    const intro = remote
      ? 'This tab switches to the student you choose. The current student is signed out and cleared first, so nothing is saved to the wrong student. Your teacher tab must stay open.'
      : 'A student tab opens while this teacher tab stays signed in. If a student tab is already open, it switches to the student you choose instead of opening another. Anything you do in the student tab counts as work by that student. <strong>My demo student</strong> opens your own student account instead, which saves progress like a real student. Press <strong>Exit student view</strong> to close the student tab.';
    wrap.innerHTML = '<div style="background:#fff;color:#1f2937;border-radius:18px;padding:22px;width:100%;max-width:420px;box-shadow:0 20px 50px rgba(0,0,0,.3)">' +
      '<h2 style="margin:0 0 6px;font-size:21px">' + (remote ? 'Switch student' : 'Sign in as a student') + '</h2>' +
      '<p style="margin:0 0 16px;color:#64748b;font-size:14px;line-height:1.4">' + intro + '</p>' +
      '<label style="display:block;font-weight:700;font-size:14px">Class<select id="b3ActAsClass" style="' + field + '"><option>Loading…</option></select></label>' +
      '<label style="display:block;font-weight:700;font-size:14px;margin-top:12px">Student<select id="b3ActAsStudent" style="' + field + '"></select></label>' +
      '<p id="b3ActAsMsg" style="min-height:20px;margin:12px 0 0;color:#b91c1c;font-size:14px"></p>' +
      '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:8px">' +
      '<button type="button" id="b3ActAsDemo" style="margin-right:auto;border:0;background:#7c3aed;color:#fff;border-radius:10px;padding:10px 14px;font:800 14px Arial,sans-serif;cursor:pointer">🧪 My demo student</button>' +
      '<button type="button" id="b3ActAsCancel" style="border:1px solid #cbd5e1;background:#fff;color:#1f2937;border-radius:10px;padding:10px 14px;font:700 14px Arial,sans-serif;cursor:pointer">Cancel</button>' +
      '<button type="button" id="b3ActAsGo" disabled style="border:0;background:#15803d;color:#fff;border-radius:10px;padding:10px 14px;font:800 14px Arial,sans-serif;cursor:pointer">' + (remote ? 'Switch to this student' : 'Open as student') + '</button>' +
      '</div></div>';
    document.body.appendChild(wrap);
    const q = function (id) { return document.getElementById(id); };
    const close = function () { wrap.remove(); };
    q("b3ActAsCancel").onclick = close;
    wrap.addEventListener("click", function (e) { if (e.target === wrap) close(); });
    let classes = [];
    let busy = false;
    const setMsg = function (text, isError) { q("b3ActAsMsg").style.color = isError ? "#b91c1c" : "#475569"; q("b3ActAsMsg").textContent = text; };
    const fillStudents = function () {
      const cls = classes.find(function (c) { return c.classId === q("b3ActAsClass").value; });
      q("b3ActAsStudent").innerHTML = (cls ? cls.students : []).map(function (s) {
        return '<option value="' + actingEsc(s.id) + '">' + actingEsc(s.name) + '</option>';
      }).join("");
      q("b3ActAsGo").disabled = busy || !cls || !cls.students.length;
      q("b3ActAsDemo").disabled = busy || !cls;
    };
    // One path for both buttons: never leaves the dialog stuck, always shows an error.
    const run = function (busyText, failText, work, tabToDiscard) {
      busy = true; q("b3ActAsGo").disabled = true; q("b3ActAsDemo").disabled = true;
      setMsg(busyText, false);
      let started;
      try { started = Promise.resolve(work()); } catch (e) { started = Promise.reject(e); }
      return withTimeout(started, 35000, "This is taking too long. Please try again.").then(function () {
        close();
      }, function (e) {
        if (tabToDiscard) discardStudentTab(tabToDiscard);
        busy = false;
        if (!document.getElementById("b3ActAsPicker")) return;
        setMsg((e && e.message) || failText, true);
        fillStudents();
      });
    };
    q("b3ActAsClass").onchange = fillStudents;
    q("b3ActAsDemo").onclick = function () {
      if (remote) {
        run("Switching to your demo student…", "Could not open your demo student.",
          function () { return askTeacherTab({ type:"switch", demo:true, classId:q("b3ActAsClass").value }, 33000); });
        return;
      }
      // Open synchronously with the click so popup blockers allow the tab.
      const studentTab = openStudentTab();
      if (!studentTab) { setMsg("Please allow pop-ups for Fun Torah Tools, then try again.", true); return; }
      run("Opening your demo student…", "Could not open your demo student.",
        function () { return openMyDemoStudent(q("b3ActAsClass").value, studentTab); }, studentTab);
    };
    q("b3ActAsGo").onclick = function () {
      if (remote) {
        run("Switching…", "Could not switch students.",
          function () { return askTeacherTab({ type:"switch", classId:q("b3ActAsClass").value, studentId:q("b3ActAsStudent").value }, 33000); });
        return;
      }
      const studentTab = openStudentTab();
      if (!studentTab) { setMsg("Please allow pop-ups for Fun Torah Tools, then try again.", true); return; }
      run("Opening…", "Could not open this student.",
        function () { return startActingAsStudent(q("b3ActAsClass").value, q("b3ActAsStudent").value, studentTab); }, studentTab);
    };
    const loadRows = remote ? askTeacherTab({ type:"list" }, 10000).then(function (m) { return m.rows || []; }) : listStudentsForActing();
    loadRows.then(function (rows) {
      classes = rows;
      if (!rows.length) { q("b3ActAsClass").innerHTML = '<option value="">No classes assigned</option>'; fillStudents(); return; }
      const mine = getActingStudent();
      q("b3ActAsClass").innerHTML = rows.map(function (c) { return '<option value="' + actingEsc(c.classId) + '"' + (remote && mine && mine.classId === c.classId ? ' selected' : '') + '>' + actingEsc(c.className) + '</option>'; }).join("");
      fillStudents();
    }).catch(function (e) {
      if (!document.getElementById("b3ActAsPicker")) return;
      q("b3ActAsClass").innerHTML = '<option value="">—</option>';
      q("b3ActAsMsg").textContent = e.message || "Could not load your classes.";
    });
  }

  // ---------------------------------------------------------------------
  // "Back to Fun Torah Tools" button on every teacher page.
  // Skipped inside frames, on student pages, and on pages that already
  // show their own visible link back to the home page.
  // ---------------------------------------------------------------------
  function isTeacherPage() {
    let base, current;
    try { base = new URL(SITE_BASE); current = new URL(location.href); } catch (e) { return false; }
    if (current.origin !== base.origin || current.pathname.indexOf(base.pathname) !== 0) return false;
    const path = current.pathname.slice(base.pathname.length);
    if (/(^|\/)teacher\.html$/.test(path)) return true;
    if (path === "class-pointer-prototype/dashboard.html") return true;
    if (/^halacha\/(index\.html)?$/.test(path) && current.searchParams.has("teacher")) return true;
    return false;
  }

  function pageHasHomeLink() {
    let home;
    try { home = new URL(SITE_BASE); } catch (e) { return false; }
    return Array.prototype.some.call(document.querySelectorAll("a[href]"), function (a) {
      let u;
      if (a.id === "b3BackHome") return false; // our own fallback button never counts as the page's own link
      try { u = new URL(a.getAttribute("href"), location.href); } catch (e) { return false; }
      if (u.origin !== home.origin) return false;
      // One back link per page: a link to the home page OR to Teacher Home (the shared back button / the page's own) is enough.
      if (u.pathname !== home.pathname && u.pathname !== home.pathname + "index.html" && u.pathname !== home.pathname + "teacher-home.html") return false;
      return a.getClientRects().length > 0; // visible on the page
    });
  }

  function showBackToHome() {
    if (window.top !== window || getActingStudent() || !isTeacherPage()) return;
    if (document.getElementById("b3BackHome") || pageHasHomeLink()) return;
    const link = document.createElement("a");
    link.id = "b3BackHome";
    link.href = SITE_BASE + "index.html";
    link.textContent = "\u2190 Fun Torah Tools";
    link.style.cssText = "display:inline-block;padding:8px 14px;border-radius:999px;" +
      "background:#1f2937;color:#fff;font:700 13px/1.2 Arial,sans-serif;text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.25)";
    // Its own row at the end of the page, never floating over the content.
    const row = document.createElement("div");
    row.id = "b3BackHomeRow";
    row.style.cssText = "padding:14px;text-align:left";
    row.appendChild(link);
    document.body.appendChild(row);
    // The page's own back link may only appear after sign-in (it starts hidden): once it shows, drop this fallback so the
    // page never has two back links.
    [1500, 4000, 9000].forEach(function (ms) { setTimeout(function () { if (row.parentNode && pageHasHomeLink()) row.remove(); }, ms); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", showBackToHome, { once: true });
  else showBackToHome();

  // ---- Student class lookup (for student login pages) ---------------------
  // After a successful name+passcode login, call this to get the student's
  // assigned class IDs. Returns array of classId strings. Falls back to
  // legacyClassId if the student has no workspace record yet.
  async function getStudentAssignedClassIds(db, studentId, legacyClassId) {
    if (window.B3StudentScope && db && studentId) {
      return B3StudentScope.getStudentClassIds(db, WORKSPACE_ID, studentId, legacyClassId);
    }
    return legacyClassId ? [legacyClassId] : [];
  }

  window.B3SiteSettings = {
    defaultSettings: cloneDefaultSettings(),
    normalizeSettings: normalizeSettings,
    readOnce: readOnce,
    subscribe: subscribe,
    save: save,
    updateSiteEnabled: updateSiteEnabled,
    updateGameEnabled: updateGameEnabled,
    updateClassGameEnabled: updateClassGameEnabled,
    manageClassAccessAction: manageClassAccessAction,
    manageStudentLocks: manageStudentLocks,
    newYorkMidnightMs: newYorkMidnightMs,
    updateClassesGameEnabled: updateClassesGameEnabled,
    isGameEnabledForClass: isGameEnabledForClass,
    updateStudentGameOverride: updateStudentGameOverride,
    studentHasGameOverride: studentHasGameOverride,
    updateClassLockedGameOverride: updateClassLockedGameOverride,
    classHasLockedGameOverride: classHasLockedGameOverride,
    activeLockedGameList: activeLockedGameList,
    lockedGameExpiry: lockedGameExpiry,
    setClassLockedGame: setClassLockedGame,
    lockedGameList: lockedGameList,
    updateClassMode: updateClassMode,
    setClassChoice: setClassChoice,
    setClassWholeSite: setClassWholeSite,
    classDay: classDay,
    updateClassTimedOpen: updateClassTimedOpen,
    updateClassLockWindows: updateClassLockWindows,
    getDefaultClassLockWindows: function (classId) {
      if (!["et", "wt"].includes(classId)) return blankLockWindows();
      return deepClone(defaultLockWindows(classId));
    },
    isClassOpen: isClassOpen,
    describeClassAccess: describeClassAccess,
    signInWithGoogle: signInWithGoogle,
    takeGoogleSignInError: takeGoogleSignInError,
    prefersRedirectSignIn: prefersRedirectSignIn,
    signOut: signOut,
    onAuthStateChanged: onAuthStateChanged,
    isAuthorizedUser: isAuthorizedUser,
    getCurrentAccess: function(){ return {authorized:currentAccess.authorized,role:currentAccess.role,accountType:currentAccess.accountType||"teacher",supervisedTeachers:currentAccess.supervisedTeachers||{},classIds:currentAccess.classIds.slice()}; },
    workspaceId: WORKSPACE_ID,
    timeZone: TIME_ZONE,
    dayKeys: DAY_KEYS.slice(),
    getMode: function () { ensureFirebase(); return activeMode; },
    getActingStudent: getActingStudent,
    endStudentSession: endStudentSession,
    listStudentsForActing: listStudentsForActing,
    startActingAsStudent: startActingAsStudent,
    stopActingAsStudent: stopActingAsStudent,
    openActAsStudentPicker: openActAsStudentPicker,
    openMyDemoStudent: openMyDemoStudent,
    getStudentAssignedClassIds: getStudentAssignedClassIds
  };
  // Pages that never ask about sign-in still need their sign-in screens shown.
  if (authChecking) {
    const watch = function () { try { onAuthStateChanged(function () {}); } catch (e) { endAuthChecking(); } };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watch, { once: true });
    else setTimeout(watch, 0);
  }
  if (getActingStudent()) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", showActingBanner);
    else showActingBanner();
  }
})();
