/* Shared helper: sends the owner's Google sign-in proof (a Firebase ID token) to the Nigri sync server.
   Sign-in is tried first. A caller may pass the old shared key as a fallback; it is used only when there is
   no sign-in or the server answers 401 (refused before doing anything), so a failed sign-in never stops work.
   Nothing here stores or logs the token or the key. */
(function () {
  'use strict';
  const BASE = 'https://nigrisync.onrender.com';

  // The sync service sleeps when idle and needs up to a minute to wake (first open of the day). Ask it to wake as
  // soon as the page loads, and make every call wait for it, instead of failing and needing a refresh.
  const WAKE_LIMIT_MS = 120000;
  // A wake from earlier in the day says nothing about now: the service sleeps again after ~15 idle minutes.
  const AWAKE_TRUST_MS = 4 * 60 * 1000;
  let wakePromise = null, awakeAt = 0;
  function wake() {
    if (wakePromise && awakeAt && Date.now() - awakeAt > AWAKE_TRUST_MS) { wakePromise = null; awakeAt = 0; }
    if (wakePromise) return wakePromise;
    wakePromise = (async () => {
      if (typeof fetch !== 'function') return false;
      const stop = Date.now() + WAKE_LIMIT_MS;
      while (Date.now() < stop) {
        const ctl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctl ? setTimeout(() => ctl.abort(), 20000) : null;
        try {
          const res = await fetch(BASE + '/health', { cache: 'no-store', credentials: 'omit', signal: ctl ? ctl.signal : undefined });
          if (res.status < 500) return true;          // any real answer from the app (not the host's "waking" page)
        } catch (error) { /* still waking or offline: try again */ }
        finally { if (timer) clearTimeout(timer); }
        await new Promise(r => setTimeout(r, 2000));
      }
      return false;
    })();
    const mine = wakePromise;
    mine.then(ok => { if (ok) awakeAt = Date.now(); else if (wakePromise === mine) wakePromise = null; });   // a failed wake may be tried again later
    return wakePromise;
  }
  // Waits until the service is awake. onConnecting() is called once if that takes more than a moment, so the page can say "Connecting…".
  async function ensureAwake(onConnecting) {
    const p = wake();
    const timer = onConnecting ? setTimeout(() => { try { onConnecting(); } catch (e) {} }, 1200) : null;
    try { return await p; } finally { if (timer) clearTimeout(timer); }
  }
  function resetWake() { wakePromise = null; awakeAt = 0; }
  wake();

  // One quick look: is the service answering right now? (no waiting for it to wake)
  async function answersNow() {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), 15000) : null;
    try { const res = await fetch(BASE + '/health', { cache: 'no-store', credentials: 'omit', signal: ctl ? ctl.signal : undefined }); return res.status < 500; }
    catch (error) { return false; }
    finally { if (timer) clearTimeout(timer); }
  }
  // Plain errors instead of the browser's "Failed to fetch". Nothing reached Nigri when these are thrown.
  function notAnswering() {
    const e = new Error('The Nigri sync service is not answering. It sleeps when not in use, and it did not wake up after 2 minutes of trying. Nothing was sent to Nigri. Try again in a few minutes; if it still does not work, tell the owner (the service on Render needs a restart).');
    e.code = 'nigri-asleep'; return e;
  }
  function brokeMidway() {
    const e = new Error('The connection to the Nigri sync service broke while sending, so the marks may or may not have reached Nigri. Look in Nigri before pressing Send again, so no boy gets a mark twice.');
    e.code = 'nigri-unclear'; return e;
  }
  // fetch() for a write to the sync service. Waits for it to wake (onWaiting() is called once if that takes a moment),
  // then sends. It is sent a second time only when it surely never arrived: the host's "still starting" answer
  // (502/503), or a network failure while the service is not answering at all.
  async function fetchWhenAwake(url, init, onWaiting) {
    if (!await ensureAwake(onWaiting)) throw notAnswering();
    let res;
    try { res = await fetch(url, init); }
    catch (error) {
      if (await answersNow()) throw brokeMidway();     // it is up, so the write may have arrived: never resend blindly
      resetWake();
      if (!await ensureAwake(onWaiting)) throw notAnswering();
      try { res = await fetch(url, init); } catch (again) { throw (await answersNow()) ? brokeMidway() : notAnswering(); }
    }
    if (res.status === 502 || res.status === 503) {
      resetWake();
      if (!await ensureAwake(onWaiting)) throw notAnswering();
      try { res = await fetch(url, init); } catch (again) { throw (await answersNow()) ? brokeMidway() : notAnswering(); }
    }
    return res;
  }

  function firebaseAuth() {
    try {
      if (!window.firebase || !window.firebase.auth) return null;
      const app = window.firebase.apps.length ? window.firebase.app() : window.firebase.initializeApp(window.B3_FIREBASE_CONFIG);
      return app.auth();
    } catch (error) { return null; }
  }

  // Returns the current ID token, or null if nobody is signed in (or Firebase is unavailable).
  async function getToken() {
    const auth = firebaseAuth();
    if (!auth) return null;
    try {
      let user = auth.currentUser;
      if (!user) {
        user = await new Promise(resolve => {
          let off = null;
          const timer = setTimeout(() => { if (off) off(); resolve(null); }, 10000);
          off = auth.onAuthStateChanged(current => { clearTimeout(timer); if (off) off(); resolve(current); });
        });
      }
      return user ? await user.getIdToken() : null;
    } catch (error) { return null; }
  }

  // ---------- the class name Nigri knows ----------
  // Nigri has ONE class for the morning and the afternoon: "B3 ET · Afternoon" is "B3 ET" there. Every send passes through here, so no page
  // can send a name Nigri does not have. Takes a class name or a site class id ("b3_et_afternoon", "et"); anything else stays as it is.
  function nigriClass(label) {
    const s = String(label == null ? '' : label).trim();
    if (/^(et|wt)$/i.test(s)) return 'B3 ' + s.toUpperCase();
    const m = /^b(\d)[ _]+(et|wt)(?:[ _]+([12]))?[\s\u00b7\u2022_,|(\u2013\u2014-]*(?:morning|afternoon)\)?$/i.exec(s);
    return m ? 'B' + m[1] + ' ' + m[2].toUpperCase() + (m[3] ? ' ' + m[3] : '') : s;
  }

  // ---------- sends that did not go through ----------
  // Every send that Nigri refused, saved only partly or never answered is kept, so it can be looked up later (Sync to Nigri, "Sends that did
  // not go through"): b3Quiz/nigriFailedSends/<teacher>/<id>, and in this browser when that save is not possible.
  // PRIVACY (owner, 25 Dec 2026): a record holds ONLY codes and numbers: when, what kind, Nigri's class, the date, how many boys, how many of
  // them were not saved, the mark number and a reason CODE. Never a boy's name, Nigri's own error text, a mark, a comment, the mark's name or
  // topic (a teacher types those) or the teacher's name. The database rules refuse anything else. Nigri's own words are shown once, on the page
  // that sent, and are not kept.
  const FAILED_ROOT = 'b3Quiz/nigriFailedSends', FAILED_LOCAL = 'nigriFailedSends-v1', LOCAL_MAX = 40, MAX_BOYS = 200;
  const KIND = path => path === '/sync-marks' ? 'marks' : path === '/sync-points' ? 'attendance' : path === '/attach-reports' ? 'reports'
    : /^\/classtime\/reviews\/[^/]+\/sync-save$/.test(path) ? 'classtime' : '';
  const REASONS = ['signed-out', 'asleep', 'no-answer', 'not-allowed', 'nigri-login', 'class', 'topic', 'period', 'form', 'some-boys', 'not-finished', 'server', 'rejected', 'other'];
  const RESULTS = ['refused', 'partial', 'unknown'], ACTION = /^(marks|attendance|reports|classtime)(-check)?$/;
  // Nigri's own error text is only LOOKED AT here, to choose the code. It is never kept.
  function reasonCode(text, status) {
    const t = String(text == null ? '' : typeof text === 'object' ? JSON.stringify(text) : text);
    if (status === 401 || status === 403) return 'not-allowed';
    if (/log ?in|password|credential/i.test(t)) return 'nigri-login';
    if (/select grade|unknown class|class_section/i.test(t)) return 'class';
    if (/\btopic\b/i.test(t)) return 'topic';
    if (/\bperiod\b/i.test(t)) return 'period';
    if (/could not (open|select|fill|submit|set|locate)|no real testID/i.test(t)) return 'form';
    return status >= 500 ? 'server' : status >= 400 ? 'rejected' : 'other';
  }
  const whole = (v, max) => { const n = Math.floor(Number(v)); return n > 0 ? Math.min(n, max) : 0; };
  // The only shape that is ever saved or shown. Records kept before 25 Dec 2026 (free text, sometimes with a boy's name) come out as codes too.
  function cleanRecord(x) {
    const e = x && typeof x === 'object' ? x : {}, old = !REASONS.includes(e.reason), boys = whole(e.boys, MAX_BOYS), status = whole(e.status, 599);
    const was = { 'Marks': 'marks', 'Attendance': 'attendance', 'PDF reports': 'reports', 'Classtime marks': 'classtime' }[String(e.action || '').replace(' (check only)', '')];
    const out = { at: Number(e.at) || 0, action: ACTION.test(e.action) ? e.action : (was || 'marks') + (/check only/.test(e.action || '') ? '-check' : ''),
      result: RESULTS.includes(e.result) ? e.result : 'refused', reason: old ? (e.result === 'partial' && /FAILED/.test(e.reason || '') ? 'some-boys' : e.result === 'unknown' ? 'no-answer' : reasonCode(e.reason, status)) : e.reason, boys, status };
    if (Number.isFinite(e.failed) && boys) out.failed = whole(e.failed, boys);
    if (/^B[2-8] (ET|WT)( [12])?$/.test(e.section || '')) out.section = e.section;
    if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(e.date || '')) out.date = e.date;
    if (/^[0-9]{1,12}$/.test(String(e.testId == null ? '' : e.testId))) out.testId = String(e.testId);
    return out;
  }
  function parseBody(init) { try { return typeof (init && init.body) === 'string' ? JSON.parse(init.body) || {} : {}; } catch (e) { return {}; } }
  // The same request with the class name Nigri knows. The body is only rewritten when the name changes.
  function withNigriClass(init) {
    const body = parseBody(init), fixed = nigriClass(body.class_section);
    return body.class_section && fixed !== body.class_section ? { ...init, body: JSON.stringify({ ...body, class_section: fixed }) } : init;
  }
  // null = it went through. Otherwise { result: 'refused' | 'partial', reason: a code, failed: how many boys (when known), testId }.
  function failureOf(path, response, data) {
    const lines = list => (Array.isArray(list) ? list : []).map(String), boysIn = list => list.filter(x => /: (POINTS )?FAILED\b/.test(x)).length;
    if (KIND(path) === 'classtime') {
      if (response.ok && data.saved !== false) return null;
      return { result: data.partial_mark_may_exist ? 'partial' : 'refused', reason: reasonCode(data.message || data.error || data.detail, response.status), testId: data.test_id };
    }
    if (response.ok && data.status === 'success') {
      const rows = lines(data.results).filter(x => /FAILED|Could not/.test(x)), failed = boysIn(rows);
      return rows.length ? { result: 'partial', reason: failed ? 'some-boys' : 'not-finished', failed, testId: data.test_id } : null;
    }
    const before = lines(data.completed_before_failure), made = /testID=(\d+)/.exec(before.join(' ')), failed = boysIn(before);
    return { result: before.length ? 'partial' : 'refused', reason: reasonCode(data.detail || data.error, response.status), failed: failed || undefined, testId: made && made[1] };
  }
  function readLocalFailed() { try { const v = JSON.parse(localStorage.getItem(FAILED_LOCAL) || '[]'); return Array.isArray(v) ? v.filter(Boolean).map(x => ({ ...cleanRecord(x), id: x.id, uid: x.uid })) : []; } catch (e) { return []; } }
  function writeLocalFailed(list) { try { localStorage.setItem(FAILED_LOCAL, JSON.stringify(list.slice(-LOCAL_MAX))); } catch (e) { /* no storage */ } }
  // What this browser kept before 25 Dec 2026 loses its names and free text as soon as any page that sends to Nigri is opened.
  try { if (localStorage.getItem(FAILED_LOCAL)) writeLocalFailed(readLocalFailed()); } catch (e) { /* no storage */ }
  function failedRef(uid) {
    if (!uid || !window.firebase || !window.firebase.database || !firebaseAuth()) return null;
    return window.firebase.app().database().ref(FAILED_ROOT + '/' + uid);
  }
  // Kept in this browser first; taken out again once the shared copy is saved. Never throws and never holds up the page.
  async function recordFailure(path, body, failure, status) {
    try {
      const auth = firebaseAuth(), user = auth && auth.currentUser;
      const boys = Array.isArray(body.students) ? body.students.length : 0;
      const entry = cleanRecord({ at: Date.now(), action: KIND(path) + (body.dry_run ? '-check' : ''), result: failure.result, reason: failure.reason, status,
        boys, failed: failure.result === 'refused' ? boys : failure.failed, section: body.class_section, date: body.date, testId: failure.testId });
      const local = { ...entry, id: 'l' + entry.at + '-' + Math.random().toString(36).slice(2, 8), uid: (user && user.uid) || '' };
      writeLocalFailed(readLocalFailed().concat(local));
      const ref = failedRef(local.uid); if (!ref) return;
      await ref.push(entry);
      writeLocalFailed(readLocalFailed().filter(x => x.id !== local.id));
    } catch (e) { /* still in this browser */ }
  }
  // Runs one send and keeps a record when it did not go through. The answer is handed back at once and untouched.
  async function track(path, init, run) {
    if (!KIND(path)) return run();
    const body = parseBody(init);
    let out;
    try { out = await run(); }
    catch (error) {
      recordFailure(path, body, { result: error && error.code === 'nigri-asleep' ? 'refused' : 'unknown', reason: error && error.code === 'nigri-asleep' ? 'asleep' : 'no-answer' }, 0);
      throw error;
    }
    const res = out && 'response' in out && !('status' in out) ? out.response : out;
    if (!res) recordFailure(path, body, { result: 'refused', reason: 'signed-out' }, 0);
    else if (typeof res.clone === 'function') {
      const copy = res.clone();
      copy.json().catch(() => ({})).then(data => { const f = failureOf(path, res, data || {}); if (f) return recordFailure(path, body, f, res.status); }).catch(() => {});
    }
    return out;
  }
  // The owner's list says whose send it was. The name is looked up when the list is opened; it is not in the record.
  async function teacherNames(uids) {
    const out = {};
    await Promise.all(uids.map(async uid => { try { const t = (await window.firebase.app().database().ref('b3Games/workspaces/b3-2026/teachers/' + uid).once('value')).val() || {}; out[uid] = String(t.displayName || t.name || t.email || ''); } catch (e) { /* shown without a name */ } }));
    return out;
  }
  // The saved records, newest first: { list, error }. all = every teacher's (the owner). Records still only in this browser are saved now if possible.
  async function failedSends(all) {
    const auth = firebaseAuth(), user = auth && auth.currentUser, uid = (user && user.uid) || '';
    const ref = failedRef(uid);
    if (ref) for (const e of readLocalFailed().filter(x => x.uid === uid)) {
      try { await ref.push(cleanRecord(e)); writeLocalFailed(readLocalFailed().filter(x => x.id !== e.id)); } catch (error) { break; }
    }
    const list = readLocalFailed().filter(x => !x.uid || x.uid === uid).map(x => ({ ...x, onlyHere: true })); let error = '';
    if (ref) {
      try {
        const val = (await (all ? window.firebase.app().database().ref(FAILED_ROOT) : ref.limitToLast(200)).once('value')).val() || {};
        const names = all ? await teacherNames(Object.keys(val)) : {};
        Object.entries(all ? val : { [uid]: val }).forEach(([who, mine]) => Object.values(mine || {}).forEach(x => { if (x && x.at) list.push({ ...cleanRecord(x), ...(names[who] ? { who: names[who] } : {}) }); }));
      } catch (e) { error = (e && e.message) || String(e); }
    }
    return { list: list.sort((a, b) => b.at - a.at), error };
  }

  // Calls the server. Returns { response, via } where via is 'signin', 'key' or 'none' (response is null for 'none').
  function request(path, options, fallbackKey, onConnecting) {
    const init = KIND(path) ? withNigriClass(options || {}) : options || {};
    return track(path, init, () => requestNow(path, init, fallbackKey, onConnecting));
  }
  async function requestNow(path, options, fallbackKey, onConnecting) {
    const base = options || {};
    const headers = base.headers || {};
    const token = await getToken();
    let first = null;
    if (token) {
      // Waits for the service to wake; a 502/503 from the host (still starting, nothing processed) is retried once.
      first = await fetchWhenAwake(BASE + path, { ...base, headers: { ...headers, Authorization: 'Bearer ' + token } }, onConnecting);
      if (first.status !== 401) return { response: first, via: 'signin' };
    }
    if (fallbackKey) {
      const second = await fetchWhenAwake(BASE + path, { ...base, headers: { ...headers, 'X-Sync-Key': fallbackKey } }, onConnecting);
      return { response: second, via: 'key' };
    }
    return first ? { response: first, via: 'signin' } : { response: null, via: 'none' };
  }

  window.NigriAuth = { BASE, getToken, request, wake: ensureAwake, fetchWhenAwake, nigriClass, withNigriClass, track, failedSends };
})();
