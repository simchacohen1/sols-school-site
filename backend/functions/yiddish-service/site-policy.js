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

  function workspacePath(relativePath) {
    const clean = String(relativePath || "").replace(/^\/+/, "");
    return clean ? WORKSPACE_ROOT_KEY + "/" + clean : WORKSPACE_ROOT_KEY;
  }

  const GAME_DEFAULTS = {
    "tzitzis-game": true,
    "tzitzis-quest-arcade": true,
    "kahoot-word-quiz": true,
    "kodesh-construct": true,
    "chumash-quiz": true,
    "posuk-practice-scroll": true,
    "rashi-letters": true,
    "shorashim": true,
    "class-gallery": true,
    "my-island": true,
    "game-show": true,
    "weekly-quiz": true,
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
    if (openUntil > 0) result.openUntil = openUntil;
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

  let currentAccess = { authorized: false, role: "", classIds: [] };

  function isBootstrapAdmin(user) {
    return Boolean(user && user.email && user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase());
  }

  function readUserAccess(user) {
    const services = ensureFirebase();
    if (!services || !services.db || !user) return Promise.resolve({ authorized:false, role:"", classIds:[] });
    if (isBootstrapAdmin(user)) return Promise.resolve({ authorized:true, role:"admin", classIds:["*"] });
    return Promise.all([
      services.db.ref("b3Games/admins/" + user.uid).once("value"),
      services.db.ref(WORKSPACE_ROOT_KEY + "/teachers/" + user.uid).once("value"),
      services.db.ref(WORKSPACE_ROOT_KEY + "/teacherInvites").once("value")
    ]).then(function (snaps) {
      const admin = snaps[0].val();
      const teacher = snaps[1].val();
      if (admin && admin.active !== false) return { authorized:true, role:"admin", classIds:["*"] };
      if (teacher && teacher.active === false) return { authorized:false, role:"", classIds:[] };
      if (teacher && teacher.active !== false) {
        const classIds = teacher.classIds ? Object.keys(teacher.classIds).filter(function(k){return k !== "*" && teacher.classIds[k] === true;}) : [];
        return { authorized:true, role:"teacher", classIds:classIds };
      }

      // Owner-created teacher accounts begin as email invitations because the
      // teacher's Firebase UID is not known until that teacher first signs in.
      // Recognize the invitation by the verified Google-account email.
      const email = String(user.email || "").trim().toLowerCase();
      const invites = snaps[2].val() || {};
      const inviteEntry = Object.keys(invites).map(function (id) {
        return { id:id, value:invites[id] || {} };
      }).find(function (entry) {
        return entry.value.active !== false &&
          String(entry.value.email || "").trim().toLowerCase() === email;
      });
      if (inviteEntry) {
        const invite = inviteEntry.value;
        const classIds = invite.classIds ? Object.keys(invite.classIds).filter(function(k){return k !== "*" && invite.classIds[k] === true;}) : [];
        return { authorized:true, role:"teacher", classIds:classIds, inviteId:inviteEntry.id };
      }
      return { authorized:false, role:"", classIds:[] };
    }).catch(function(){ return { authorized:false, role:"", classIds:[] }; });
  }

  function isAuthorizedUser(user) {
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
  function migrateWorkspaceData(services, user) {
    if (!services || !services.db || !user || !isBootstrapAdmin(user)) return Promise.resolve();
    return Promise.all([
      services.db.ref("posukPractice/allowedStudents").once("value"),
      services.db.ref("posukPractice/settings/classPin").once("value"),
      services.db.ref("b3Games/students").once("value")
    ]).then(function (snapshots) {
      const students = snapshots[0].val() || {};
      const legacyPin = snapshots[1].val();
      const centralStudents = snapshots[2].val() || {};
      const updates = {};
      const now = new Date().toISOString();

      updates["b3Games/admins/" + user.uid] = {
        uid: user.uid, email: user.email || "", displayName: user.displayName || "Administrator",
        role: "admin", active: true, updatedAt: now
      };
      updates["b3Games/teachers/" + user.uid] = {
        uid: user.uid, email: user.email || "", displayName: user.displayName || "Teacher",
        role: "teacher", active: true, updatedAt: now
      };
      updates[WORKSPACE_ROOT_KEY + "/teachers/" + user.uid] = { role: "owner", active: true };

      ["et", "wt"].forEach(function (classId) {
        updates[WORKSPACE_ROOT_KEY + "/classes/" + classId + "/id"] = classId;
        updates[WORKSPACE_ROOT_KEY + "/classes/" + classId + "/name"] = classId.toUpperCase();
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
        updates["b3Games/students/" + studentId + "/profile"] = profile;
        updates["b3Games/students/" + studentId + "/memberships/" + membershipKey] = {
          workspaceId: WORKSPACE_ID, classId: classId, active: true
        };
        updates[WORKSPACE_ROOT_KEY + "/classes/" + classId + "/members/" + studentId] = {
          studentId: studentId, name: row.name || studentId, active: row.active !== false
        };
      });

      updates[WORKSPACE_ROOT_KEY + "/meta/membershipMigrationAt"] = now;
      return services.db.ref().update(updates);
    }).catch(function (error) {
      console.warn("Could not migrate B3 class memberships:", error);
    });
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
        return services.db.ref(SETTINGS_KEY).set(normalized).then(function () {
          return mirrorWorkspaceSettings(services, normalized);
        });
      })
      .then(function () { return normalized; });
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
    return readOnce().then(function (settings) {
      settings.classGames = settings.classGames || { et: {}, wt: {} };
      settings.classGames[classId] = settings.classGames[classId] || {};
      settings.classGames[classId][gameId] = Boolean(enabled);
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

  function updateClassMode(classId, mode) {
    if (!["et", "wt"].includes(classId)) return Promise.reject(new Error("Unknown class."));
    if (!["auto", "open", "locked"].includes(mode)) return Promise.reject(new Error("Unknown access mode."));
    return readOnce().then(function (settings) {
      settings.classAccess[classId].mode = mode;
      return save(settings);
    });
  }

  function updateClassLockWindows(classId, lockWindows) {
    if (!["et", "wt"].includes(classId)) return Promise.reject(new Error("Unknown class."));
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
    const d = date instanceof Date ? date : new Date();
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

  function isClassOpen(settings, classId, date) {
    const normalized = normalizeSettings(settings);
    if (normalized.siteEnabled === false) return false;
    if (!["et", "wt"].includes(classId)) return false;

    const access = normalized.classAccess[classId];
    if (access.openUntil && access.openUntil > (date instanceof Date ? date : new Date()).getTime()) return true;
    if (access.mode === "open") return true;
    if (access.mode === "locked") return false;
    return !isInLockedPeriod(access.lockWindows, date);
  }

  function describeClassAccess(settings, classId, date) {
    const normalized = normalizeSettings(settings);
    if (normalized.siteEnabled === false) return { open: false, reason: "Emergency master lock" };
    if (!["et", "wt"].includes(classId)) return { open: false, reason: "Class not assigned" };

    const access = normalized.classAccess[classId];
    if (access.openUntil && access.openUntil > (date instanceof Date ? date : new Date()).getTime()) return { open: true, reason: "Timed unlock" };
    if (access.mode === "open") return { open: true, reason: "Manual override: OPEN" };
    if (access.mode === "locked") return { open: false, reason: "Manual override: LOCKED" };
    const locked = isInLockedPeriod(access.lockWindows, date);
    return { open: !locked, reason: locked ? "Automatic schedule: LOCKED period" : "Automatic schedule: open" };
  }

  function signInWithGoogle() {
    const services = ensureFirebase();
    if (!services || !services.auth) return Promise.reject(new Error("Firebase Authentication is not configured."));
    const provider = new window.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    return services.auth.signInWithPopup(provider).catch(function (error) {
      const code = error && error.code ? error.code : "";
      if (code === "auth/popup-blocked" || code === "auth/cancelled-popup-request" || code === "auth/operation-not-supported-in-this-environment") {
        return services.auth.signInWithRedirect(provider).then(function () { return null; });
      }
      throw error;
    }).then(function (result) {
      // Redirect sign-in leaves this page and returns later, so there is no
      // immediate result object in that branch. onAuthStateChanged will finish it.
      if (!result) return null;
      return readUserAccess(result.user).then(function(access){
        currentAccess = access;
        if (!access.authorized) {
          return services.auth.signOut().then(function () {
            const error = new Error("This Google account is not authorized for Fun Torah Tools.");
            error.code = "b3/unauthorized-user";
            throw error;
          });
        }
        return result.user;
      });
    });
  }

  function signOut() {
    const services = ensureFirebase();
    if (!services || !services.auth) return Promise.resolve();
    return services.auth.signOut();
  }

  function onAuthStateChanged(callback) {
    const services = ensureFirebase();
    if (!services || !services.auth) {
      callback(null, false);
      return function unsubscribe() {};
    }
    return services.auth.onAuthStateChanged(function (user) {
      if (!user) {
        currentAccess = { authorized:false, role:"", classIds:[] };
        callback(null, false, currentAccess);
        return;
      }
      readUserAccess(user).then(function(access){
        currentAccess = access;
        callback(user, access.authorized, access);
        if (access.authorized && access.role === "admin") {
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

  window.B3SiteSettings = {
    defaultSettings: cloneDefaultSettings(),
    normalizeSettings: normalizeSettings,
    readOnce: readOnce,
    subscribe: subscribe,
    save: save,
    updateSiteEnabled: updateSiteEnabled,
    updateGameEnabled: updateGameEnabled,
    updateClassGameEnabled: updateClassGameEnabled,
    isGameEnabledForClass: isGameEnabledForClass,
    updateStudentGameOverride: updateStudentGameOverride,
    studentHasGameOverride: studentHasGameOverride,
    updateClassMode: updateClassMode,
    updateClassLockWindows: updateClassLockWindows,
    getDefaultClassLockWindows: function (classId) {
      if (!["et", "wt"].includes(classId)) return blankLockWindows();
      return deepClone(defaultLockWindows(classId));
    },
    isClassOpen: isClassOpen,
    describeClassAccess: describeClassAccess,
    signInWithGoogle: signInWithGoogle,
    signOut: signOut,
    onAuthStateChanged: onAuthStateChanged,
    isAuthorizedUser: isAuthorizedUser,
    getCurrentAccess: function(){ return {authorized:currentAccess.authorized,role:currentAccess.role,classIds:currentAccess.classIds.slice()}; },
    workspaceId: WORKSPACE_ID,
    timeZone: TIME_ZONE,
    dayKeys: DAY_KEYS.slice(),
    getMode: function () { ensureFirebase(); return activeMode; }
  };
})();