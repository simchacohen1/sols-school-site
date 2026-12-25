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
  // not go through"): b3Quiz/nigriFailedSends/<teacher>/<id>, and in this browser when that save is not possible. No marks or comments are kept.
  const FAILED_ROOT = 'b3Quiz/nigriFailedSends', FAILED_LOCAL = 'nigriFailedSends-v1', LOCAL_MAX = 40;
  const KIND = path => path === '/sync-marks' ? 'Marks' : path === '/sync-points' ? 'Attendance' : path === '/attach-reports' ? 'PDF reports'
    : /^\/classtime\/reviews\/[^/]+\/sync-save$/.test(path) ? 'Classtime marks' : '';
  const cut = (v, n) => String(v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v).slice(0, n);
  function parseBody(init) { try { return typeof (init && init.body) === 'string' ? JSON.parse(init.body) || {} : {}; } catch (e) { return {}; } }
  // The same request with the class name Nigri knows. The body is only rewritten when the name changes.
  function withNigriClass(init) {
    const body = parseBody(init), fixed = nigriClass(body.class_section);
    return body.class_section && fixed !== body.class_section ? { ...init, body: JSON.stringify({ ...body, class_section: fixed }) } : init;
  }
  // null = it went through. Otherwise { result: 'refused' | 'partial', reason, testId }.
  function failureOf(path, response, data) {
    if (KIND(path) === 'Classtime marks') {
      if (response.ok && data.saved !== false) return null;
      return { result: data.partial_mark_may_exist ? 'partial' : 'refused', reason: data.message || data.error || data.detail || 'Error ' + response.status, testId: data.test_id };
    }
    const bad = list => (Array.isArray(list) ? list : []).map(String).filter(x => /FAILED|Could not/.test(x));
    if (response.ok && data.status === 'success') {
      const rows = bad(data.results);
      return rows.length ? { result: 'partial', reason: rows.join('; '), testId: data.test_id } : null;
    }
    const before = (Array.isArray(data.completed_before_failure) ? data.completed_before_failure : []).map(String);
    const made = /testID=(\d+)/.exec(before.join(' '));
    return { result: before.length ? 'partial' : 'refused', reason: data.detail || data.error || 'Error ' + response.status, testId: made && made[1] };
  }
  function readLocalFailed() { try { const v = JSON.parse(localStorage.getItem(FAILED_LOCAL) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function writeLocalFailed(list) { try { localStorage.setItem(FAILED_LOCAL, JSON.stringify(list.slice(-LOCAL_MAX))); } catch (e) { /* no storage */ } }
  function failedRef(uid) {
    if (!uid || !window.firebase || !window.firebase.database || !firebaseAuth()) return null;
    return window.firebase.app().database().ref(FAILED_ROOT + '/' + uid);
  }
  const forCloud = e => { const { id, uid, ...rest } = e; return rest; };
  // Kept in this browser first; taken out again once the shared copy is saved. Never throws and never holds up the page.
  async function recordFailure(path, body, failure, status) {
    try {
      const auth = firebaseAuth(), user = auth && auth.currentUser;
      const entry = {
        at: Date.now(), action: KIND(path) + (body.dry_run ? ' (check only)' : ''), page: cut(window.location && window.location.pathname, 120),
        section: cut(body.class_section, 60), topic: cut(body.topic, 80), name: cut(body.test_name, 80), date: cut(body.date, 10),
        boys: Array.isArray(body.students) ? body.students.length : 0, result: failure.result, reason: cut(failure.reason, 600),
        status: Number(status) || 0, testId: cut(failure.testId, 20), who: cut(user && (user.displayName || user.email), 80)
      };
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
      recordFailure(path, body, { result: error && error.code === 'nigri-asleep' ? 'refused' : 'unknown', reason: (error && error.message) || error }, 0);
      throw error;
    }
    const res = out && 'response' in out && !('status' in out) ? out.response : out;
    if (!res) recordFailure(path, body, { result: 'refused', reason: 'Nobody was signed in, so nothing was sent.' }, 0);
    else if (typeof res.clone === 'function') {
      const copy = res.clone();
      copy.json().catch(() => ({})).then(data => { const f = failureOf(path, res, data || {}); if (f) return recordFailure(path, body, f, res.status); }).catch(() => {});
    }
    return out;
  }
  // The saved records, newest first: { list, error }. all = every teacher's (the owner). Records still only in this browser are saved now if possible.
  async function failedSends(all) {
    const auth = firebaseAuth(), user = auth && auth.currentUser, uid = (user && user.uid) || '';
    const ref = failedRef(uid);
    if (ref) for (const e of readLocalFailed().filter(x => x.uid === uid)) {
      try { await ref.push(forCloud(e)); writeLocalFailed(readLocalFailed().filter(x => x.id !== e.id)); } catch (error) { break; }
    }
    const list = readLocalFailed().filter(x => !x.uid || x.uid === uid).map(x => ({ ...x, onlyHere: true })); let error = '';
    if (ref) {
      try {
        const val = (await (all ? window.firebase.app().database().ref(FAILED_ROOT) : ref.limitToLast(200)).once('value')).val() || {};
        Object.values(all ? val : { mine: val }).forEach(mine => Object.values(mine || {}).forEach(x => { if (x && x.at) list.push(x); }));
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
