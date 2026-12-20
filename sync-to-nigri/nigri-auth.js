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

  // Calls the server. Returns { response, via } where via is 'signin', 'key' or 'none' (response is null for 'none').
  async function request(path, options, fallbackKey, onConnecting) {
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

  window.NigriAuth = { BASE, getToken, request, wake: ensureAwake, fetchWhenAwake };
})();
