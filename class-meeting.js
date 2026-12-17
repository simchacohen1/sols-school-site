/*
 * The class that is meeting NOW decides a boy's locks, whatever class he picked (owner, 15 Dec 2026). Most boys are in a morning and an
 * afternoon class, and "Change class" used to get them around a lock.
 *
 * Meeting = inside a class time of the timetable the class keeps to (class-day.js; saved times nobody switched on do not count): B3's own times for ET and WT, the Class times page for
 * every other class. Outside every class time nothing here applies: the class he is signed in to decides, as before.
 *
 * On a boy's page the answer is carried out by signing him in to the meeting class (the same sign-in "Change class" does) and loading the
 * page again, so the page gate, the server and the saved work all see that one class. Used by game-gate.js, student-lock.js and the home page.
 *
 * A boy may read the times of his other classes only once the database rule for it is live. Until then the read is refused and
 * nothing changes for him.
 */
(function (root) {
  'use strict';
  var WS = 'b3-2026', FRESH_MS = 60 * 1000, REFUSED_MS = 5 * 60 * 1000;
  var day = function () { return root.B3ClassDay || (typeof require === 'function' ? require('./class-day.js') : null); };
  // The school's clock when the page has it (school-clock.js), so a boy's own computer clock cannot hide a meeting.
  function now() { return root.B3SchoolClock && typeof root.B3SchoolClock.now === 'function' ? root.B3SchoolClock.now() : Date.now(); }

  // ---------- the rule (no page, no network) ----------
  function meetingOf(schedule, at) {
    return day() && schedule && typeof schedule === 'object' && schedule.enabled === true && schedule.days ? day().running(schedule.days, at) : null;
  }
  // Which class is meeting now: '' when none. Two at once: the one he is signed in to if it is one of them, else the one that began last.
  function pick(byClass, signedIn, at) {
    var meeting = Object.keys(byClass || {}).map(function (id) { var m = meetingOf(byClass[id], at); return m ? { id: id, start: m.start } : null; }).filter(Boolean);
    if (meeting.some(function (m) { return m.id === signedIn; })) return signedIn;
    meeting.sort(function (a, b) { return a.start < b.start ? 1 : a.start > b.start ? -1 : a.id < b.id ? -1 : 1; });
    return meeting.length ? meeting[0].id : '';
  }

  // ---------- reading the times ----------
  var saved = {};   // classId -> { at, schedule, refused }
  function refusedBy(error) { return /HTTP 40[13]\b|permission.denied/i.test(String(error && (error.code || error.message) || error)); }
  // Where a class's times are, and the same { days } shape from both places.
  function pathOf(classId) { return day().isB3(classId) ? 'b3Games/siteSettings/classAccess/' + classId : 'multiplayerCenter/workspaces/' + WS + '/classes/' + encodeURIComponent(classId) + '/schedule'; }
  function timesFrom(classId, value) {
    if (!day().isB3(classId)) return value;
    var access = {}; access[classId] = value;
    return { enabled: true, days: day().timesOf(classId, { settings: { classAccess: access } }) };
  }
  async function read(classId, path) {
    var app = root.firebase.app(), user = root.firebase.auth().currentUser, url = new URL(app.options.databaseURL), ns = url.searchParams.get('ns');
    var r = await fetch(url.origin + '/' + path + '.json?auth=' + encodeURIComponent(await user.getIdToken()) + (ns ? '&ns=' + encodeURIComponent(ns) : ''), { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  // Reads what is missing or old. Throws when a class's times were never read and there is no answer now (no answer is not "no meeting").
  async function refresh(classIds, reader) {
    var failed = null;
    await Promise.all(classIds.map(async function (id) {
      var have = saved[id];
      if (have && Date.now() - have.at < (have.refused ? REFUSED_MS : FRESH_MS)) return;
      try { saved[id] = { at: Date.now(), schedule: timesFrom(id, await (reader || read)(id, pathOf(id))) }; }
      catch (error) {
        if (refusedBy(error)) saved[id] = { at: Date.now(), schedule: null, refused: true };
        else if (!have) failed = error;
      }
    }));
    if (failed) throw failed;
  }
  // What is known right now, without reading.
  function known(classIds, signedIn) {
    if (!classIds || classIds.length < 2) return '';
    var mine = {};
    classIds.forEach(function (id) { if (saved[id]) mine[id] = saved[id].schedule; });
    return pick(mine, signedIn, now());
  }

  // ---------- only a boy's own sign-in ----------
  // A teacher who signed in as a student chose the class; a teacher's own sign-in is never replaced.
  function store(key) { try { return String(sessionStorage.getItem(key) || ''); } catch (e) { return ''; } }
  async function isBoy(studentId) {
    if (store('b3ActingAsStudent')) return false;
    var auth = root.firebase && root.firebase.auth && root.firebase.auth(), user = auth && auth.currentUser;
    if (!user) return false;
    var claims = (await user.getIdTokenResult()).claims || {};
    return claims.b3StudentRole === 'student' && claims.b3StudentId === studentId;
  }
  async function current(o) {
    if (!o.classIds || o.classIds.length < 2 || !(await isBoy(o.studentId))) return '';
    await refresh(o.classIds, o.read);
    return known(o.classIds, o.signedIn);
  }

  // ---------- into the meeting class ----------
  function authUrl() {
    var project = root.firebase.app().options.projectId;
    return 'https://us-central1-' + project + '.cloudfunctions.net/funTorahStudentAuth';
  }
  // The same page, with the class in its address changed too.
  function address(href, from, to) {
    var url = new URL(href), changed = false;
    ['class', 'classId', 'liveClass'].forEach(function (k) { if (from && url.searchParams.get(k) === from) { url.searchParams.set(k, to); changed = true; } });
    return changed ? url.href : '';
  }
  var moving = null;
  // -> 'moved' (the page is loading again), 'signin' (he has to sign in again) or 'failed' (tried again later)
  function move(classId) {
    if (moving) return moving;
    moving = (async function () {
      var from = store('b3Games_studentClass'), pin = store('b3Games_classPin').trim(), name = store('b3Games_studentName');
      if (!pin || !name) return 'signin';
      // Never a page that keeps loading again and again.
      var recent = (JSON.parse(store('b3MeetingMoves') || '[]')).filter(function (t) { return Date.now() - t < 60000; });
      if (recent.length >= 3) return 'failed';
      var r = await fetch(authUrl(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'login', name: name, pin: pin, classId: classId }), signal: AbortSignal.timeout(30000) });
      if (r.status === 401 || r.status === 403) return 'signin';
      var data = r.ok ? await r.json() : null;
      if (!data || !data.customToken || data.classId !== classId) return 'failed';
      var auth = root.firebase.auth();
      await auth.setPersistence(root.firebase.auth.Auth.Persistence.SESSION);
      await auth.signInWithCustomToken(data.customToken);
      sessionStorage.setItem('b3Games_studentClass', classId);
      sessionStorage.setItem('weeklyQuiz_classId', classId);
      sessionStorage.setItem('b3MeetingMoves', JSON.stringify(recent.concat(Date.now())));
      var next = address(location.href, from, classId);
      if (next) location.replace(next); else location.reload();
      return 'moved';
    })().catch(function (error) { console.warn('Could not go into the class that is meeting now', error); return 'failed'; })
      .then(function (result) { if (result !== 'moved') setTimeout(function () { moving = null; }, 15000); return result; });
    return moving;
  }

  var api = { meetingOf: meetingOf, pick: pick, refresh: refresh, known: known, current: current, isBoy: isBoy, move: move, address: address,
    reset: function () { saved = {}; moving = null; } };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3ClassMeeting = api;
})(typeof window !== 'undefined' ? window : globalThis);
