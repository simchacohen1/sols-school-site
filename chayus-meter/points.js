/*
 * Chayus Meter points link. The ONLY thing this file sends anywhere is one number: the counted seconds of the
 * signed-in student's day. No sound, no samples and no transcript ever leave the computer. The server decides
 * the level and pays the points (one per level, at most 10 a day), and never trusts the number blindly.
 * Without a signed-in student (a guest, a teacher preview) it stays quiet and the meter still works on screen.
 */
(function () {
  'use strict';
  if (window.ChayusPoints) return;
  const here = document.currentScript && document.currentScript.src ? document.currentScript.src : '';
  // The site's own copy of the Firebase SDK, so this works on staging (which blocks outside scripts) and live alike.
  const SDK = here ? new URL('../vendor/firebase/12.15.0/', here).href : '../vendor/firebase/12.15.0/';
  const configUrl = here ? new URL('../firebase-config.js', here).href : '../firebase-config.js';
  let authPromise = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = src; tag.async = true;
      tag.onload = resolve; tag.onerror = () => reject(new Error('Could not load ' + src));
      document.head.append(tag);
    });
  }
  function getAuth() {
    if (!authPromise) {
      authPromise = (async () => {
        if (!window.firebase) await loadScript(SDK + 'firebase-app-compat.js');
        if (!window.firebase.auth) await loadScript(SDK + 'firebase-auth-compat.js');
        if (!window.B3_FIREBASE_CONFIG) await loadScript(configUrl);
        if (!window.firebase.apps.length) window.firebase.initializeApp(window.B3_FIREBASE_CONFIG);
        return window.firebase.auth();
      })();
      authPromise.catch(() => { authPromise = null; });
    }
    return authPromise;
  }
  async function currentUser() {
    const auth = await getAuth();
    if (auth.currentUser) return auth.currentUser;
    return new Promise(resolve => {
      let done = false;
      const finish = user => { if (!done) { done = true; resolve(user || null); } };
      const off = auth.onAuthStateChanged(user => { off(); finish(user); });
      setTimeout(() => finish(auth.currentUser), 4000);
    });
  }
  function endpoint() {
    const app = window.firebase && window.firebase.apps && window.firebase.apps[0];
    const projectId = (app && app.options && app.options.projectId) || (window.B3_FIREBASE_CONFIG && window.B3_FIREBASE_CONFIG.projectId);
    if (!projectId) throw new Error('Firebase is not configured on this page.');
    return 'https://us-central1-' + projectId + '.cloudfunctions.net/studentRewardsAutoAward';
  }
  // One report is a running TOTAL for the day, never an add-on, and the server pays each level once under a fixed
  // request id. So sending the same report again is always safe: a retry can never count time or pay a point twice.
  // That is what lets a slow or dropped connection be retried quietly instead of losing the boy's time.
  const TUNING = () => Object.assign({ attemptMs: 10000, delaysMs: [1000, 3000], attempts: 3 }, window.__CHAYUS_POINTS_TUNING || {});
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  // Gives up on a step that never answers (a stuck connection, a school filter) instead of hanging the meter.
  function withTimeout(work, ms, label) {
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error(label), { transient: true })), ms); });
    return Promise.race([work, limit]).finally(() => clearTimeout(timer));
  }
  const slowMessage = 'The connection to the server is slow right now.';
  async function sendOnce(body, user, ms) {
    const token = await withTimeout(user.getIdToken(), ms, slowMessage);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      const response = await fetch(endpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(body),
        signal: controller.signal
      });
      const data = await response.json().catch(() => ({}));
      // A 401 means the server did not accept this browser's login as a student (wrong account, or an old login).
      if (!response.ok) {
        const transient = response.status >= 500 || response.status === 408 || response.status === 429;
        return { ok: false, status: response.status, transient, needsSignIn: response.status === 401, error: data.error || ('HTTP ' + response.status) };
      }
      return data;
    } catch (error) {
      // A timeout, a dropped connection or "Failed to fetch": the request may never have arrived, so try again.
      return { ok: false, transient: true, error: controller.signal.aborted ? slowMessage : (String(error && error.message || error) || slowMessage) };
    } finally { clearTimeout(timer); }
  }
  async function call(body) {
    // A teacher showing the meter to the class: nothing is sent, so nothing can count.
    if (window.__B3_TEACHER_DEMO__ === true) return { ok: false, demo: true };
    const user = await currentUser();
    if (!user) return { ok: false, signedOut: true, error: 'Sign in from the home page to save your Chayus points.' };
    const tune = TUNING();
    let result;
    for (let attempt = 1; attempt <= tune.attempts; attempt++) {
      try { result = await sendOnce(body, user, tune.attemptMs); }
      catch (error) { result = { ok: false, transient: true, error: String(error && error.message || error) }; }
      if (result && (result.ok || !result.transient)) return result;
      if (attempt < tune.attempts) await sleep(tune.delaysMs[Math.min(attempt - 1, tune.delaysMs.length - 1)]);
    }
    return result;
  }
  // Clears whatever login this browser holds and goes to the home page, where the boy signs in with his own name and code.
  async function signInAgain() {
    try { const auth = await getAuth(); await auth.signOut(); } catch (_) { /* go to sign-in anyway */ }
    location.href = here ? new URL('../index.html', here).href : '../index.html';
  }

  window.ChayusPoints = {
    signInAgain,
    // Today's saved counted seconds, level and points for this student.
    status: () => call({ action: 'chayus-status' }).catch(error => ({ ok: false, error: String(error && error.message || error) })),
    // Reports the day's running counted-seconds total (a single number).
    report: countedSeconds => call({ action: 'chayus-report', countedSeconds: Math.max(0, Math.round(Number(countedSeconds) * 10) / 10) })
      .catch(error => ({ ok: false, transient: true, error: String(error && error.message || error) }))
  };
})();
