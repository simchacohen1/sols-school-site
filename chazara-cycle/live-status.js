/*
 * New Chazara: live mic status for the teacher's class roster (owner, 27 Dec 2026; staging first).
 * Like the bottom of Davening Player, but its own data: never daveningLive.
 *
 * What a boy's page writes, only while a review session is running:
 *   b3Games/workspaces/<ws>/chazaraLive/<class>/<boy>/<tab> = { s: 'on' | 'paused' | 'nomic', v: true|false, at: server time }
 *   One small entry per browser tab, so two tabs never overwrite or delete each other. No sound, no samples, no recording,
 *   nothing about how well he reads. It is removed when the session ends, when he leaves the page, and by the server
 *   (onDisconnect) if his connection drops. It changes nothing about points or progress.
 *   Class-scoped (owner approved for staging, 27 Dec 2026; docs/CHAZARA-LIVE-ROSTER-PRIVACY.md): the boy writes only under
 *   the class he signed in to, and only the teachers of THAT class (plus the owner and admins) can read it. A teacher of his
 *   other class cannot. Its own rules section, a sibling of Davening Player's daveningLive; never daveningLive itself.
 * Sending: never more often than every 1.5 s, and only when something changed; at least every 8 s while running
 * (a heartbeat), so the teacher can tell a live tab from one that stopped answering (20 s = no signal).
 * Voice: "heard" stays on for 2.5 s after the meter last heard him, so normal breaths between words do not flicker.
 */
(function (root) {
  'use strict';
  const MIN_GAP_MS = 1500, HEARTBEAT_MS = 8000, STALE_MS = 20000, VOICE_HOLD_MS = 2500;
  const STATES = ['heard', 'quiet', 'paused', 'none', 'stale'];
  const LABELS = { heard: 'Voice heard', quiet: 'Quiet', paused: 'Mic off or paused', none: 'Not reviewing', stale: 'No signal' };

  // Send now? Something changed: not sooner than MIN_GAP_MS after the last send. Nothing changed: only the heartbeat.
  function shouldSend(key, last, now) {
    if (!last) return true;
    if (key !== last.key) return now - last.at >= MIN_GAP_MS;
    return now - last.at >= HEARTBEAT_MS;
  }
  // Smooth the meter's moment-by-moment answer: heard until VOICE_HOLD_MS after it last heard him.
  function voiceHold() {
    let lastHeard = -Infinity;
    return { sample(at, heard) { if (heard) lastHeard = at; return at - lastHeard <= VOICE_HOLD_MS; }, reset() { lastHeard = -Infinity; } };
  }
  // Where a boy's tabs write: one folder per boy inside his class. '' when an id is missing or not a plain id.
  const ID = /^[A-Za-z0-9_-]{1,100}$/;
  function livePath(ws, classId, sid) {
    if (!ID.test(String(ws || '')) || !ID.test(String(classId || '')) || !ID.test(String(sid || ''))) return '';
    return 'b3Games/workspaces/' + ws + '/chazaraLive/' + classId + '/' + sid;
  }
  // A tab id the rules accept: 't' and 6–24 lowercase letters or digits.
  function newTabId() {
    let r = ''; while (r.length < 8) r += Math.random().toString(36).slice(2);
    return ('t' + r.slice(0, 8) + Date.now().toString(36)).slice(0, 25);
  }
  function clean(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const s = ['on', 'paused', 'nomic'].includes(entry.s) ? entry.s : null;
    const at = Number(entry.at);
    if (!s || !(at > 0)) return null;
    return { s, v: entry.v === true, at };
  }
  // One boy's state from all his tabs' entries (his folder in the class's chazaraLive). The class is in the path, so
  // every entry here is this class's. Any fresh tab hearing him wins; then any fresh tab running quietly; then paused/mic
  // off. No fresh tab: no signal.
  function boyState(liveValue, serverNow) {
    const entries = Object.values(liveValue && typeof liveValue === 'object' ? liveValue : {}).map(clean).filter(Boolean);
    if (!entries.length) return 'none';
    const fresh = entries.filter(e => serverNow - e.at <= STALE_MS);
    if (!fresh.length) return 'stale';
    if (fresh.some(e => e.s === 'on' && e.v)) return 'heard';
    if (fresh.some(e => e.s === 'on')) return 'quiet';
    return 'paused';
  }
  function counts(states) {
    const out = { heard: 0, quiet: 0, paused: 0, none: 0, stale: 0 };
    for (const s of states) if (s in out) out[s] += 1;
    return out;
  }

  // The boy's page. db: firebase.database(); path: livePath(...). Call update() as often as you like.
  function publisher(db, path, opts) {
    const o = Object.assign({ now: () => Date.now(), tab: null, win: root }, opts || {});
    const tab = o.tab || newTabId();
    const ref = db.ref(path + '/' + tab);
    let last = null, armed = false, cur = null, beat = 0, stopped = true, connRef = null;
    // The server's "remove when he drops" works once: after every reconnect, arm it again and send at once.
    const onConn = snap => { if (snap && snap.val() === true && !stopped) { armed = false; send(true); } };
    function send(force) {
      if (stopped || !cur) return;
      const key = cur.s + (cur.s === 'on' && cur.v ? '1' : '0');
      const now = o.now();
      if (!force && !shouldSend(key, last, now)) return;
      last = { key, at: now };
      if (!armed) { try { ref.onDisconnect().remove(); } catch (_) { /* best effort */ } armed = true; }
      try {
        const p = ref.set({ s: cur.s, v: cur.s === 'on' && !!cur.v, at: root.firebase && root.firebase.database ? root.firebase.database.ServerValue.TIMESTAMP : now });
        if (p && p.catch) p.catch(() => { /* the next heartbeat tries again */ });
      } catch (_) { /* the next heartbeat tries again */ }
    }
    const onHide = () => api.stop();
    const api = {
      tab,
      start(s) {
        stopped = false; cur = { s: s || 'on', v: false }; last = null; send(true);
        clearInterval(beat); beat = setInterval(() => send(false), 1000);
        if (o.win && o.win.addEventListener) o.win.addEventListener('pagehide', onHide);
        try { connRef = db.ref('.info/connected'); if (connRef.on) connRef.on('value', onConn); else connRef = null; } catch (_) { connRef = null; }
      },
      update(s, v) { if (stopped) return; cur = { s, v: !!v }; send(false); },
      stop() {
        if (stopped) return; stopped = true; clearInterval(beat); cur = null; last = null;
        if (connRef) { try { connRef.off('value', onConn); } catch (_) { /* ignore */ } connRef = null; }
        if (o.win && o.win.removeEventListener) o.win.removeEventListener('pagehide', onHide);
        try { const p = ref.remove(); if (p && p.catch) p.catch(() => {}); } catch (_) { /* onDisconnect covers it */ }
        try { ref.onDisconnect().cancel(); } catch (_) { /* ignore */ } armed = false;
      },
      get running() { return !stopped; }
    };
    return api;
  }

  const ChazaraLiveStatus = { MIN_GAP_MS, HEARTBEAT_MS, STALE_MS, VOICE_HOLD_MS, STATES, LABELS, shouldSend, voiceHold, boyState, counts, publisher, clean, livePath, newTabId };
  if (typeof module !== 'undefined' && module.exports) module.exports = ChazaraLiveStatus;
  root.ChazaraLiveStatus = ChazaraLiveStatus;
})(typeof window !== 'undefined' ? window : globalThis);
