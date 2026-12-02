/*
 * Class link failure log (student side).
 *
 * When a boy cannot connect to his teacher's class, this notes WHICH reason he hit and for HOW LONG, so we can see
 * what really causes "Connecting…" problems. It sends one small record per problem to the class-pointer function.
 *
 * What is sent: a reason code, how long (milliseconds), how it ended, the class id, a random id made fresh on every
 * page load, the page version, and the browser family. Nothing that names the boy is sent, and no message text.
 *
 * Pure logic (reason codes and the episode tracker) lives here so it can be unit tested; the page wires it up.
 */
(function (root) {
  'use strict';

  // Reasons a connection can be stuck. Anything else is "other".
  const CODES = [
    'no-internet', 'sign-in-rejected', 'not-in-class', 'lesson-list-blocked', 'lesson-list-error', 'relay-unreachable',
    'teacher-unreachable', 'peer-error', 'ticket-401', 'ticket-403', 'ticket-429', 'ticket-5xx', 'ticket-other',
    'removed', 'elsewhere', 'full', 'teacher-refused', 'dropped', 'lesson-moved', 'joining', 'other',
    // Not problems by themselves: there is simply no lesson right now.
    'waiting-for-teacher', 'class-pointer-off', 'lesson-ended'
  ];
  const BENIGN = ['waiting-for-teacher', 'class-pointer-off', 'lesson-ended'];
  const OUTCOMES = ['connected', 'page-closed', 'still-trying', 'lesson-over'];
  const MIN_MS = 8000;        // shorter than this is just normal start-up, not a problem
  const LONG_MS = 90000;      // a problem this long is reported even if the page is later killed without warning
  const MAX_MS = 3600000;

  // Turns the page's own status text into a reason code. The text is never sent, only the code.
  function codeFor(kind, text) {
    const t = String(text || '');
    if (/no internet/i.test(t)) return 'no-internet';
    if (t === 'dropped') return 'dropped';
    if (/sign-in was not accepted/i.test(t)) return 'sign-in-rejected';
    if (/not in a class/i.test(t)) return 'not-in-class';
    if (/lesson list is blocked|PERMISSION_DENIED/i.test(t)) return 'lesson-list-blocked';
    if (/lesson list could not be read/i.test(t)) return 'lesson-list-error';
    if (/connection service could not be reached/i.test(t)) return 'relay-unreachable';
    if (/not reachable yet/i.test(t)) return 'teacher-unreachable';
    if (/classroom connection problem/i.test(t)) return 'peer-error';
    if (/error 401|JOIN-401|passcode/i.test(t)) return 'ticket-401';
    if (/error 403|not allowed in this class|turned off|locked/i.test(t)) return 'ticket-403';
    if (/too many tries/i.test(t)) return 'ticket-429';
    if (/server is busy or down/i.test(t)) return 'ticket-5xx';
    if (/refused the request/i.test(t)) return 'ticket-other';
    if (/removed you/i.test(t)) return 'removed';
    if (/another window or tab/i.test(t)) return 'elsewhere';
    if (/class is full/i.test(t)) return 'full';
    if (/did not accept the connection/i.test(t)) return 'teacher-refused';
    if (/moved to a new lesson/i.test(t)) return 'lesson-moved';
    if (/ended the lesson/i.test(t)) return 'lesson-ended';
    if (/Waiting for your teacher to open|No open lesson/i.test(t)) return 'waiting-for-teacher';
    if (/not turned on for your class/i.test(t)) return 'class-pointer-off';
    if (/Connecting|Found your teacher|Joining/i.test(t)) return 'joining';
    return kind === 'bad' ? 'other' : 'joining';
  }

  const randomId = n => {
    try { const a = new Uint8Array(n); root.crypto.getRandomValues(a); return Array.from(a, b => b.toString(16).padStart(2, '0')).join('').slice(0, n * 2); }
    catch (_) { return Math.random().toString(16).slice(2, 2 + n * 2).padEnd(n * 2, '0'); }
  };

  // Follows one "problem" at a time. Injected clock and sender, so it can be tested without a browser.
  function createTracker(opts) {
    const o = opts || {};
    const now = o.now || Date.now, send = o.send || function () {}, meta = o.meta || function () { return {}; };
    let ep = null;

    function addTime(ts) { if (ep && ep.cur) ep.reasons[ep.cur] = (ep.reasons[ep.cur] || 0) + Math.max(0, ts - ep.curAt); if (ep) ep.curAt = ts; }
    function record(out, ts) {
      const reasons = {};
      Object.keys(ep.reasons).filter(c => CODES.includes(c)).sort((a, b) => ep.reasons[b] - ep.reasons[a]).slice(0, 6)
        .forEach(c => { reasons[c] = Math.min(MAX_MS, Math.round(ep.reasons[c] / 100) * 100); });
      return Object.assign({ ep: ep.id, ms: Math.min(MAX_MS, Math.max(0, ts - ep.start)), out, first: ep.first, last: ep.cur, reasons }, meta());
    }
    function finish(out) {
      if (!ep) return;
      const ts = now(); addTime(ts);
      const rec = ts - ep.start >= MIN_MS ? record(out, ts) : null;
      ep = null;
      if (rec) send(rec);
    }
    return {
      // The page reports every status change here.
      note(code) {
        const c = CODES.includes(code) ? code : 'other', ts = now();
        if (BENIGN.includes(c)) { finish('lesson-over'); return; }
        if (!ep) { ep = { id: randomId(4), start: ts, cur: c, curAt: ts, first: c, reasons: {}, sent: false }; return; }
        if (c !== ep.cur) { addTime(ts); ep.cur = c; }
      },
      connected() { finish('connected'); },
      hide() { finish('page-closed'); },
      // Called now and then: a long problem is reported once even if the page is never closed cleanly.
      tick() {
        if (!ep || ep.sent) return;
        const ts = now();
        if (ts - ep.start < LONG_MS) return;
        ep.sent = true; addTime(ts);
        send(record('still-trying', ts));
      },
      active() { return !!ep; }
    };
  }

  function browserFamily() {
    const ua = (root.navigator && root.navigator.userAgent) || '';
    const family = /Edg\//.test(ua) ? 'edge' : /Firefox\//.test(ua) ? 'firefox' : /CriOS|Chrome\//.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'other';
    return { ua: family, mobile: /Mobi|Android|iPhone|iPad/.test(ua) };
  }

  const api = { CODES, BENIGN, OUTCOMES, MIN_MS, LONG_MS, MAX_MS, codeFor, createTracker, browserFamily };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ClassPointerLinkLog = api;
})(typeof window === 'undefined' ? globalThis : window);
