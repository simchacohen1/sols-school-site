/*
 * Davening sync: one shared davening screen for the ET and WT pages.
 *
 *  - Teacher: the player has full controls. What it is doing (track, play/pause, position, speed) is published to the
 *    teacher's class at  classes/<class>/access/daveningPlayer/<et|wt>  (teacher-write, class-read, as Follow the Teacher; no new rule).
 *  - Student: the same page shows what the teacher is playing and plays it in step. The student can change only his
 *    own volume and mute. His Chayus Meter works as before (microphone off until he turns it on).
 *  - Live meters: while a student's meter is on, a tiny status (on / voice heard / steadiness) is written to
 *    daveningLive/<class>/<student> so his teacher sees it live. No sound, no samples, no text. It is removed the moment
 *    the meter goes off or the page closes. This one path has its own database rule (see firebase-rules*.json).
 *  - Anyone else (no sign-in, a guest) keeps the old stand-alone page: full local controls, local meter.
 */
(function (root) {
  'use strict';

  const WS = 'b3-2026';
  const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/;
  const STALE_PLAYER_MS = 40 * 1000;   // the teacher republishes at least every 15 s while sharing
  const STALE_LIVE_MS = 20 * 1000;     // a student's meter republishes at least every 8 s while on
  const HEARTBEAT_MS = 15 * 1000;

  // ---------- pure helpers (unit tested) ----------
  function cleanKind(kind) { return String(kind || '').toLowerCase() === 'wt' ? 'wt' : 'et'; }

  // Where the teacher's player state lives for one class and page.
  function playerPath(classId, kind) { return 'b3Games/workspaces/' + WS + '/classes/' + classId + '/access/daveningPlayer/' + cleanKind(kind); }
  function livePath(classId, studentId) { return 'b3Games/workspaces/' + WS + '/daveningLive/' + classId + (studentId ? '/' + studentId : ''); }

  // What the teacher publishes. Only these fields, only these types.
  function makePlayerState(input) {
    const i = input || {};
    const track = Math.max(0, Math.floor(Number(i.track) || 0));
    const rate = Math.min(4, Math.max(0.25, Number(i.rate) || 1));
    const pos = Math.max(0, Math.round((Number(i.pos) || 0) * 100) / 100);
    return { track, file: String(i.file || ''), playing: Boolean(i.playing), pos, rate };
  }

  // Where the student's audio should be right now, from the teacher's state and the server clock.
  function expectedPosition(state, serverNowMs) {
    if (!state) return 0;
    const base = Math.max(0, Number(state.pos) || 0);
    if (!state.playing) return base;
    const at = Number(state.updatedAt);
    if (!Number.isFinite(at)) return base;
    const elapsed = Math.max(0, (serverNowMs - at) / 1000);
    return base + elapsed * (Number(state.rate) || 1);
  }

  function isStale(updatedAt, serverNowMs, limitMs) {
    const at = Number(updatedAt);
    return !Number.isFinite(at) || serverNowMs - at > limitMs;
  }

  // Which of the student's own tracks the teacher means: the file name wins, the number is the fallback.
  function resolveTrack(state, tracks) {
    if (!state || !Array.isArray(tracks) || !tracks.length) return -1;
    if (state.file) {
      const byFile = tracks.findIndex(t => t.file === state.file);
      if (byFile >= 0) return byFile;
    }
    const n = Number(state.track);
    return Number.isInteger(n) && n >= 0 && n < tracks.length ? n : -1;
  }

  // The place ("We are up to") a student's page shows. It follows the teacher's last published track even when the
  // teacher is paused or briefly offline (the old code kept the previous place then, so boys disagreed). -1 = no place yet.
  function placeToShow(state, tracks) { return resolveTrack(state, tracks); }

  // Which class a teacher page starts sharing with before the class list has loaded: the class shared by every teacher page
  // when this account may use it, else this page's own class, else the first of the teacher's classes. mine = null for an admin.
  function startClassId(shared, kind, mine) {
    const ok = id => SAFE_ID.test(String(id || '')) && (!mine || mine.includes(id));
    if (ok(shared)) return shared;
    const own = cleanKind(kind);
    if (ok(own)) return own;
    return mine && mine.length ? mine[0] : own;
  }

  // Re-read the teacher's player straight from the server on any of these: tab back in view, page restored from the
  // back/forward cache, network back, window focus, the database connection (re)opening, and a steady 10 s safety net.
  const RESYNC_EVENTS = ['visibilitychange', 'pageshow', 'online', 'focus'];
  const RESYNC_EVERY_MS = 10 * 1000;

  // Decide what a student's page should do next. Pure: returns actions, the page performs them.
  function planFollow(state, ctx) {
    const c = ctx || {};
    if (!state || isStale(state.updatedAt, c.serverNow, STALE_PLAYER_MS)) return { idle: true, pause: true, wait: true };
    const track = resolveTrack(state, c.tracks);
    if (track < 0) return { idle: true, pause: true, wait: true };
    const want = expectedPosition(state, c.serverNow);
    const duration = Number(c.duration);
    const target = Number.isFinite(duration) && duration > 0 ? Math.min(want, Math.max(0, duration - 0.05)) : want;
    const plan = { idle: false, track, rate: Number(state.rate) || 1, playing: Boolean(state.playing) };
    if (c.currentTrack !== track) { plan.load = true; plan.seek = target; return plan; }
    const drift = Math.abs((Number(c.currentTime) || 0) - target);
    if (state.playing ? drift > 1.2 : drift > 0.4) plan.seek = target;
    return plan;
  }

  // The status a student's meter shares, clamped. null means "remove it".
  function makeLiveStatus(detail) {
    const d = detail || {};
    if (d.state !== 'on' && d.state !== 'paused' && d.state !== 'calibrating') return null;
    const st = Math.min(1, Math.max(0, Number(d.steadiness) || 0));
    return { s: d.state, v: d.state === 'on' && d.voice === 'on', st: Math.round(st * 20) / 20 };
  }

  // What the boy is told when his teacher cannot see his meter, so the teacher's panel and the boy's screen always agree:
  // either the teacher sees him, or he is told plainly why not. Pure: returns null (all fine) or {kind, text}.
  //   i = { role, meterOn, now, meterSince, lastOkAt, lastError ('permission' | 'other' | ''), connected }
  const NOTICE_GRACE_MS = 12 * 1000;   // a send normally lands within a second or two
  function shareNotice(input) {
    const i = input || {};
    if (!i.meterOn) return null;
    if (i.role === 'guest') {
      return { kind: 'signin', text: 'Your teacher cannot see your meter, because you are not signed in. Go to the home page, sign in with your name and code, then open Davening again.' };
    }
    if (i.role !== 'student') return null; // a teacher, or still checking who this is
    if (i.connected === false) return { kind: 'offline', text: 'Your teacher cannot see your meter right now: no internet connection. It will reconnect by itself.' };
    if (i.lastError === 'permission') {
      return { kind: 'signin', text: 'Your teacher cannot see your meter: your sign-in is not working for this class. Go to the home page and sign in again with your name and code.' };
    }
    const now = Number(i.now) || 0;
    const sinceOk = Number(i.lastOkAt) > 0 ? now - Number(i.lastOkAt) : now - (Number(i.meterSince) || now);
    if (i.lastError === 'other' || sinceOk > (Number(i.lastOkAt) > 0 ? STALE_LIVE_MS : NOTICE_GRACE_MS)) {
      return { kind: 'stuck', text: 'Your teacher cannot see your meter right now. Trying again… If this stays, check your internet or sign in again from the home page.' };
    }
    return null;
  }

  // What the teacher sees for one boy.
  function describeLive(entry, serverNowMs) {
    if (!entry || isStale(entry.at, serverNowMs, STALE_LIVE_MS)) return { kind: 'off', label: 'Meter off or not reaching you' };
    if (entry.s === 'paused') return { kind: 'paused', label: 'Paused' };
    if (entry.s === 'calibrating') return { kind: 'calibrating', label: 'Starting up…' };
    if (entry.v) return { kind: 'voice', label: 'Voice heard', steadiness: Number(entry.st) || 0 };
    return { kind: 'quiet', label: 'Listening quietly', steadiness: Number(entry.st) || 0 };
  }

  // A small note for the teacher when one boy's microphone seems too quiet or not working. Built only from what the teacher
  // already sees (meter on, voice heard yes/no), so it needs no new data from the student. 'state' is kept per boy by the
  // teacher's page: pass the previous result back in. Returns { state, note } where note is null or { kind, text }.
  const MIC_NEVER_MS = 90 * 1000, MIC_RARE_MS = 5 * 60 * 1000, MIC_RARE_FRACTION = 0.1, MIC_TICK_MAX_MS = 10 * 1000, MIC_WINDOW_MS = 10 * 60 * 1000;
  function micWatch(prev, described, nowMs) {
    const kind = described && described.kind;
    if (kind === 'off' || kind === 'paused' || !kind) return { state: null, note: null };
    const st = prev && typeof prev === 'object' ? { onMs: prev.onMs, voiceMs: prev.voiceMs, last: prev.last } : { onMs: 0, voiceMs: 0, last: nowMs };
    if (kind === 'voice' || kind === 'quiet') {
      const dt = Math.min(MIC_TICK_MAX_MS, Math.max(0, nowMs - st.last));
      st.onMs += dt;
      if (kind === 'voice') st.voiceMs += dt;
      if (st.onMs > MIC_WINDOW_MS) { st.onMs /= 2; st.voiceMs /= 2; } // judge the last several minutes, not the whole day
    }
    st.last = nowMs;
    let note = null;
    if (st.voiceMs === 0 && st.onMs >= MIC_NEVER_MS) {
      note = { kind: 'never', text: '🎤 No voice heard for ' + Math.max(1, Math.round(st.onMs / 60000)) + ' min. The mic may be too quiet or not working.' };
    } else if (st.onMs >= MIC_RARE_MS && st.voiceMs / st.onMs < MIC_RARE_FRACTION) {
      note = { kind: 'rare', text: '🎤 Voice rarely heard. The mic may be too quiet.' };
    }
    return { state: st, note };
  }

  const pure = { startClassId, micWatch, cleanKind, playerPath, livePath, makePlayerState, expectedPosition, isStale, resolveTrack, planFollow, placeToShow, RESYNC_EVENTS, RESYNC_EVERY_MS, makeLiveStatus, describeLive, shareNotice,
    STALE_PLAYER_MS, STALE_LIVE_MS, HEARTBEAT_MS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = pure; }
  if (typeof document === 'undefined') return;

  // ---------- browser part ----------
  if (root.DaveningSync) return;
  const script = document.currentScript;
  const here = script && script.src ? script.src : '';
  const abs = p => (here ? new URL(p, here).href : p);
  const $ = id => document.getElementById(id);
  const V = '../vendor/firebase/12.15.0/';

  function load(src, ready) {
    if (ready && ready()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t = document.createElement('script');
      t.src = src; t.onload = resolve; t.onerror = () => reject(new Error('load ' + src));
      document.head.appendChild(t);
    });
  }
  async function firebaseReady() {
    await load(abs(V + 'firebase-app-compat.js'), () => root.firebase && root.firebase.initializeApp);
    await load(abs(V + 'firebase-auth-compat.js'), () => root.firebase.auth);
    await load(abs(V + 'firebase-database-compat.js'), () => root.firebase.database);
    await load(abs('../firebase-config.js'), () => root.B3_FIREBASE_CONFIG);
    if (!root.firebase.apps.length) root.firebase.initializeApp(root.B3_FIREBASE_CONFIG);
    return root.firebase;
  }

  function setRole(role) {
    const b = document.body;
    b.classList.remove('role-pending', 'role-student', 'role-teacher', 'role-guest');
    b.classList.add('role-' + role);
  }

  // ----- "can my teacher see my meter?" -----
  // The meter itself runs on the boy's own screen whatever happens, so it can look fine while nothing reaches the teacher.
  // This keeps a plain notice in step with what the teacher's panel can actually see.
  const share = { role: 'pending', detail: null, meterSince: 0, lastOkAt: 0, lastError: '', connected: true };
  let noticeEl = null;
  const meterIsOn = d => !!(d && makeLiveStatus(d));
  function refreshNotice() {
    const n = shareNotice({ role: share.role, meterOn: meterIsOn(share.detail), now: Date.now(), meterSince: share.meterSince,
      lastOkAt: share.lastOkAt, lastError: share.lastError, connected: share.connected });
    if (!noticeEl) {
      if (!n) return;
      noticeEl = document.createElement('p');
      noticeEl.id = 'liveShareNotice';
      noticeEl.setAttribute('role', 'alert');
      noticeEl.style.cssText = 'margin:14px 0 0;padding:12px 14px;border-radius:12px;border:2px solid #d98c00;background:#fff4d6;color:#5a3b00;font-weight:800;font-size:16px;line-height:1.4;text-align:left';
      const mount = $('chayusMount') || document.querySelector('.chayus-panel');
      if (mount && mount.parentNode) mount.parentNode.insertBefore(noticeEl, mount); else document.body.appendChild(noticeEl);
    }
    noticeEl.hidden = !n;
    if (n) { noticeEl.textContent = '⚠️ ' + n.text; noticeEl.dataset.kind = n.kind; } else { noticeEl.textContent = ''; delete noticeEl.dataset.kind; }
  }
  root.addEventListener('chayus-live', e => {
    const was = meterIsOn(share.detail);
    share.detail = e.detail;
    if (meterIsOn(e.detail) && !was) { share.meterSince = Date.now(); share.lastOkAt = 0; share.lastError = ''; }
    refreshNotice();
  });
  setInterval(refreshNotice, 2000);

  // Resolves to {role:'student', classId, studentId} | {role:'teacher', access} | {role:'guest'}.
  async function detectRole() {
    const fb = await firebaseReady();
    const auth = fb.auth();
    const user = await new Promise(resolve => {
      if (auth.currentUser) return resolve(auth.currentUser);
      const off = auth.onAuthStateChanged(u => { off(); resolve(u); });
      setTimeout(() => resolve(auth.currentUser), 5000);
    });
    if (!user) return { role: 'guest' };
    let claims = {};
    try { claims = (await user.getIdTokenResult()).claims || {}; } catch (_) { /* fall through */ }
    if (claims.b3StudentId && claims.b3ClassId && SAFE_ID.test(claims.b3StudentId) && SAFE_ID.test(claims.b3ClassId)) {
      return { role: 'student', classId: claims.b3ClassId, studentId: claims.b3StudentId };
    }
    // A teacher or admin signs in with Google; the site's own settings say what the account may do.
    try {
      await load(abs('../site-settings.js?v=20261020-demo-student'), () => root.B3SiteSettings);
      const result = await new Promise(resolve => {
        let done = false;
        const finish = v => { if (!done) { done = true; resolve(v); } };
        root.B3SiteSettings.onAuthStateChanged((u, authorized, access) => {
          if (u && authorized && access && (access.role === 'teacher' || access.role === 'admin')) finish({ role: 'teacher', access });
          else finish({ role: 'guest' });
        });
        setTimeout(() => finish({ role: 'guest' }), 6000);
      });
      return result;
    } catch (_) { return { role: 'guest' }; }
  }

  function serverClock(db) {
    let offset = 0;
    try { db.ref('.info/serverTimeOffset').on('value', s => { offset = Number(s.val()) || 0; }); } catch (_) { /* local clock */ }
    return () => Date.now() + offset;
  }

  // ---------- student ----------
  function startStudent(page, who, db) {
    const audio = page.audio, tracks = page.tracks;
    const now = serverClock(db);
    const status = $('liveStatus'), speedReadout = $('speedReadout');
    let state = null;
    page.setAutoNext(false);
    // Boys never hear the davening audio from this page: the teacher plays it through Zoom, so playing it here
    // too made it sound twice. The audio element is silenced and locked; the status line, meter, microphone
    // and live sharing below keep working. (Teacher side is untouched.)
    audio.loop = false; audio.preload = 'none'; audio.muted = true; audio.volume = 0; audio.autoplay = false;
    audio.addEventListener('play', () => { try { audio.pause(); } catch (_) { /* already stopped */ } }, true);
    // Also drop the sound file itself, so nothing is fetched or buffered here (the page's own start-up may have set it).
    const silence = () => { try { if (!audio.paused) audio.pause(); audio.muted = true; audio.volume = 0; if (audio.getAttribute('src')) { audio.removeAttribute('src'); audio.load(); } } catch (_) { /* best effort */ } };
    ['volumechange', 'playing', 'loadedmetadata', 'loadstart'].forEach(ev => audio.addEventListener(ev, silence));
    ['volume', 'volLabel', 'muteBtn', 'tapAudio'].forEach(id => { const el = $(id); if (el) { const box = el.closest('label.setting') || el; box.hidden = true; box.style.display = 'none'; } });

    function say(text) { if (status) status.textContent = text; }

    function follow() {
      silence();
      // The place always follows the teacher's last published track, even while he is paused or offline.
      const place = placeToShow(state, tracks);
      if (place >= 0 && place !== page.getIndex()) { page.load(place, false); silence(); }
      const plan = planFollow(state, { serverNow: now(), tracks, currentTrack: page.getIndex(), currentTime: 0, duration: 0 });
      if (plan.idle) {
        say(state ? 'Your teacher is not connected right now.' : 'Waiting for your teacher to start davening…');
        return;
      }
      if (plan.load) { page.load(plan.track, false); silence(); }
      if (speedReadout) speedReadout.textContent = plan.rate + '×';
      page.showSpeed(plan.rate);
      say(plan.playing ? 'Your teacher is davening ' + tracks[plan.track].name + ' (listen on Zoom)' : 'Paused by your teacher · ' + tracks[plan.track].name);
    }

    // Live listener that never stays dead: if the database cancels it (sign-in token expired, permission dropped) it is attached again.
    const ref = db.ref(playerPath(who.classId, page.kind));
    let listening = false, retryTimer = null;
    const onValue = snap => { state = snap.val(); follow(); };
    function refreshToken() { try { const u = root.firebase.auth().currentUser; return u ? u.getIdToken(true) : Promise.resolve(); } catch (_) { return Promise.resolve(); } }
    function attach() {
      if (listening) return;
      listening = true;
      ref.on('value', onValue, () => {
        listening = false; say('Cannot reach your teacher’s player right now. Trying again…');
        clearTimeout(retryTimer); retryTimer = setTimeout(() => { refreshToken().then(attach, attach); }, 3000);
      });
    }
    // Ask the server for the current place right now (not a cached one) and apply it.
    function resync() {
      try { db.goOnline(); } catch (_) { /* optional */ }
      attach();
      ref.once('value').then(snap => { state = snap.val(); follow(); }, () => {});
    }
    attach();
    try { db.ref('.info/connected').on('value', s => { if (s.val() === true) resync(); }); } catch (_) { /* optional */ }
    RESYNC_EVENTS.forEach(ev => (ev === 'visibilitychange' ? document : root).addEventListener(ev, () => { if (!document.hidden) resync(); }));
    setInterval(follow, 2000);
    setInterval(() => { if (!document.hidden) resync(); }, RESYNC_EVERY_MS);
    // A student can never drive the player: block the keys and the position slider even if a control is revealed.
    document.addEventListener('keydown', e => { if (e.key === ' ' || e.key.startsWith('Arrow')) e.preventDefault(); }, true);
    const seek = $('seek'); if (seek) seek.disabled = true;

    shareLive(who, db);
  }

  // ----- his own meter, shared live with his teacher -----
  // Used by the Davening page (startStudent) and by the stand-alone Chayus Meter page, which has the meter and saves
  // his minutes but has no player: without this, a boy there had a working meter that his teacher saw as "off".
  function shareLive(who, db) {
    const liveRef = db.ref(livePath(who.classId, who.studentId));
    let lastSent = '', lastAt = 0, sentOnce = false;
    let lastDetail = null;
    // One send, confirmed by the server. A refused or failed send is never silent: it is remembered so the boy is told,
    // and it is retried by the 4-second timer below. A refusal first gets one fresh sign-in token, in case it had expired.
    function send(status, retried) {
      const data = Object.assign({}, status, { at: root.firebase.database.ServerValue.TIMESTAMP });
      return liveRef.set(data).then(() => {
        share.lastOkAt = Date.now(); share.lastError = ''; refreshNotice();
      }).catch(err => {
        lastSent = ''; // so the next tick tries again straight away
        const permission = /permission|PERMISSION/.test(String((err && (err.code || err.message)) || ''));
        if (permission && !retried) {
          const user = root.firebase.auth().currentUser;
          if (user) return user.getIdToken(true).then(() => send(status, true), () => { share.lastError = 'permission'; refreshNotice(); });
        }
        share.lastError = permission ? 'permission' : 'other'; refreshNotice();
      });
    }
    function publishLive(detail) {
      lastDetail = detail;
      const status = makeLiveStatus(detail);
      if (!status) {
        if (sentOnce) { liveRef.remove().catch(() => {}); sentOnce = false; lastSent = ''; }
        return;
      }
      const key = JSON.stringify(status);
      const t = Date.now();
      if (key === lastSent && t - lastAt < 8000) return;
      if (key !== lastSent && t - lastAt < 1500) return; // never faster than about every 1.5 s
      lastSent = key; lastAt = t;
      if (!sentOnce) { try { liveRef.onDisconnect().remove(); } catch (_) { /* best effort */ } sentOnce = true; }
      send(status, false);
    }
    try { db.ref('.info/connected').on('value', s => { share.connected = s.val() !== false; refreshNotice(); }); } catch (_) { /* optional */ }
    share.role = 'student'; refreshNotice();
    root.addEventListener('chayus-live', e => publishLive(e.detail));
    setInterval(() => { if (lastDetail && makeLiveStatus(lastDetail)) publishLive(lastDetail); }, 4000); // keeps a paused meter from fading
    root.addEventListener('pagehide', () => { try { liveRef.remove(); } catch (_) { /* gone anyway via onDisconnect */ } });
  }

  // ---------- teacher ----------
  async function startTeacher(page, who, db) {
    const audio = page.audio, tracks = page.tracks;
    const now = serverClock(db);
    const panel = $('teacherPanel');
    if (!panel) return;
    const sel = $('syncClass'), share = $('syncShare'), note = $('syncNote'), grid = $('liveGrid'), count = $('liveCount');
    const base = 'b3Games/workspaces/' + WS + '/classes';
    // Start sharing at once, from what is already known (the shared class, else this page's own class). The full class list
    // is loaded in the background: for the owner it is the whole classes tree (about 1 MB), and sharing must never wait for it.
    let shared = ''; try { shared = sessionStorage.getItem('b3PeekClass') || (window.B3ClassGate && window.B3ClassGate.current && window.B3ClassGate.current()) || localStorage.getItem('b3TeacherClass:*') || localStorage.getItem('b3ControlClass') || ''; if (shared === 'all') shared = localStorage.getItem('b3TeacherClassLast:*') || ''; } catch (_) { /* optional */ }
    const isAdmin = who.access.role === 'admin';
    const myIds = [...new Set(who.access.classIds || [])].filter(id => SAFE_ID.test(id));
    if (!isAdmin && !myIds.length) { note.textContent = 'No classes are assigned to this teacher, so nothing is shared.'; return; }
    const startId = startClassId(shared, page.kind, isAdmin ? null : myIds);
    let classes = [{ id: startId, name: startId.toUpperCase() }];
    const paintOptions = () => {
      const keep = sel.value || startId;
      sel.replaceChildren(...classes.map(c => { const o = document.createElement('option'); o.value = c.id; o.textContent = c.name; return o; }));
      sel.value = classes.some(c => c.id === keep) ? keep : classes[0].id;
    };
    paintOptions();
    async function loadClassList() {
      let list = [];
      if (isAdmin) {
        const all = (await db.ref(base).once('value')).val() || {};
        list = Object.keys(all).filter(id => SAFE_ID.test(id) && all[id] && all[id].active !== false).map(id => ({ id, name: String(all[id].name || id.toUpperCase()) }));
      } else {
        const rows = await Promise.all(myIds.map(async id => { try { return [id, (await db.ref(base + '/' + id).once('value')).val()]; } catch (_) { return [id, null]; } }));
        list = rows.filter(([, v]) => v && v.active !== false).map(([id, v]) => ({ id, name: String(v.name || id.toUpperCase()) }));
      }
      if (!list.length) return;
      list.sort((a, b) => a.name.localeCompare(b.name));
      classes = list;
      const before = sel.value;
      paintOptions();
      if (sel.value !== before) select(sel.value);
    }
    const retryList = () => loadClassList().catch(() => { setTimeout(retryList, 10000); });

    let pubRef = null, seq = 0, timer = null, liveOff = null, roster = {};

    function snapshot() {
      const file = (audio.getAttribute('src') || '').replace(/^.*\//, '');
      const idx = tracks.findIndex(t => t.file.replace(/^.*\//, '') === file);
      const t = idx >= 0 ? idx : page.getIndex();
      return makePlayerState({ track: t, file: tracks[t] ? tracks[t].file : '', playing: !audio.paused && !audio.ended, pos: audio.currentTime, rate: audio.playbackRate });
    }
    function publishNow() {
      if (!pubRef || !share.checked) return;
      seq += 1;
      pubRef.set(Object.assign(snapshot(), { seq, updatedAt: root.firebase.database.ServerValue.TIMESTAMP }))
        .then(() => { note.style.color = ''; note.textContent = 'Sharing with ' + classLabel() + ': students see and hear this player.'; })
        .catch(err => {
          note.style.color = '#b00020';
          note.textContent = '⚠️ NOT sharing with ' + classLabel() + ' (' + String((err && (err.code || err.message)) || 'error').slice(0, 60) + '). Trying again…';
          clearTimeout(timer); timer = setTimeout(publishNow, 3000);
        });
    }
    function schedule() { clearTimeout(timer); timer = setTimeout(publishNow, 250); }
    function classLabel() { const c = classes.find(x => x.id === sel.value); return c ? c.name : sel.value; }

    ['play', 'pause', 'seeked', 'ratechange', 'loadedmetadata', 'ended', 'emptied'].forEach(ev => audio.addEventListener(ev, schedule));
    // Heartbeat also while paused: boys must still see the place (and that the teacher is connected) after a long pause.
    setInterval(() => { if (share.checked) publishNow(); }, HEARTBEAT_MS);

    async function loadRoster(classId) {
      roster = {};
      try {
        const members = (await db.ref(base + '/' + classId + '/members').once('value')).val() || {};
        await Promise.all(Object.keys(members).filter(id => SAFE_ID.test(id) && members[id] && members[id].active !== false).map(async id => {
          let name = String(members[id].name || '');
          try { const p = (await db.ref('b3Games/students/' + id + '/profile').once('value')).val(); if (p && p.name) name = String(p.name); } catch (_) { /* keep member name */ }
          roster[id] = name.trim() || id;
        }));
      } catch (_) { /* live list shows ids only */ }
    }

    let liveData = {};
    const micState = {};
    function paintLive() {
      const ids = Object.keys(roster).sort((a, b) => roster[a].localeCompare(roster[b]));
      Object.keys(liveData).forEach(id => { if (!ids.includes(id) && SAFE_ID.test(id)) ids.push(id); });
      let on = 0;
      grid.replaceChildren(...ids.map(id => {
        const d = describeLive(liveData[id], now());
        const watched = micWatch(micState[id], d, Date.now());
        if (watched.state) micState[id] = watched.state; else delete micState[id];
        if (d.kind === 'voice' || d.kind === 'quiet' || d.kind === 'calibrating') on += 1;
        const row = document.createElement('div'); row.className = 'live-row live-' + d.kind; row.dataset.student = id;
        const name = document.createElement('span'); name.className = 'live-name'; name.textContent = roster[id] || id;
        const bar = document.createElement('span'); bar.className = 'live-bar'; const fill = document.createElement('i'); fill.style.width = Math.round((d.steadiness || 0) * 100) + '%'; bar.append(fill);
        const label = document.createElement('span'); label.className = 'live-label'; label.textContent = (d.kind === 'voice' ? '🔥 ' : '') + d.label;
        row.append(name, bar, label);
        if (watched.note) { const note = document.createElement('span'); note.className = 'live-note'; note.dataset.note = watched.note.kind; note.textContent = watched.note.text; row.append(note); }
        return row;
      }));
      count.textContent = ids.length ? on + ' of ' + ids.length + ' have their meter on and listening' : 'No students in this class yet';
    }

    async function select(classId, fromUser) {
      // Only the teacher picking a class here changes the shared class; opening the page never does.
      if (fromUser) { try { if (window.B3ClassGate && window.B3ClassGate.getSite() !== classId) window.B3ClassGate.setSite(classId); } catch (_) { /* optional */ } }
      if (pubRef) { try { await pubRef.onDisconnect().cancel(); await pubRef.remove(); } catch (_) { /* ignore */ } }
      if (liveOff) { liveOff(); liveOff = null; }
      pubRef = db.ref(playerPath(classId, page.kind));
      try { pubRef.onDisconnect().remove(); } catch (_) { /* best effort */ }
      liveData = {}; await loadRoster(classId); paintLive();
      const lref = db.ref(livePath(classId));
      const cb = lref.on('value', s => { liveData = s.val() || {}; paintLive(); }, () => { count.textContent = 'Live meters are not available to this account.'; });
      liveOff = () => lref.off('value', cb);
      publishNow();
    }
    sel.onchange = () => select(sel.value, true);
    share.onchange = () => {
      if (share.checked) { publishNow(); }
      else if (pubRef) { pubRef.remove().catch(() => {}); note.textContent = 'Not sharing: students see "waiting for your teacher".'; }
    };
    setInterval(paintLive, 5000); // so a meter that stopped reporting fades to "off"
    root.addEventListener('pagehide', () => { if (pubRef) { try { pubRef.remove(); } catch (_) { /* onDisconnect covers it */ } } });
    await select(sel.value);
    retryList();
  }

  // ---------- start ----------
  let started = false, running = false, tries = 0;
  async function init() {
    const liveOnly = !root.__daveningPage && !!root.__chayusLiveOnly; // the stand-alone Chayus Meter page: share the meter, nothing else
    const page = root.__daveningPage || (liveOnly ? {} : null);
    if (!page || started || running) return;
    running = true;
    if (!tries && !liveOnly) setRole('pending'); // later looks do not hide a guest's controls again
    let who;
    try { who = await detectRole(); } catch (e) { who = { role: 'guest' }; }
    running = false;
    if (!liveOnly) setRole(who.role);
    if (who.role === 'teacher') share.role = 'teacher';
    if (who.role === 'guest') {
      // A slow sign-in restore must not leave a student with the full controls: look again a couple of times,
      // and as soon as anyone signs in.
      tries += 1;
      // After a couple of looks he really is not signed in: his meter then works on his screen only, so say so.
      if (tries >= 2) { share.role = 'guest'; refreshNotice(); }
      if (tries <= 3) setTimeout(init, 8000);
      if (tries === 1) { try { root.firebase.auth().onAuthStateChanged(u => { if (u && !started) init(); }); } catch (_) { /* optional */ } }
      return;
    }
    started = true;
    const fb = root.firebase;
    const db = fb.database();
    try {
      if (who.role === 'student') { if (liveOnly) shareLive(who, db); else startStudent(page, who, db); }
      else if (!liveOnly) await startTeacher(page, who, db);
    } catch (e) { console.warn('[Davening sync]', e); }
  }
  root.DaveningSync = { init, detectRole };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window === 'undefined' ? globalThis : window);
