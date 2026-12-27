/*
 * Chazara cycle page (new Chazara, built beside the old one; the old page is unchanged).
 * Screens: Start, Live, "Which pesukim did you review?", My pesukim, Choose a pasuk.
 *
 * Saved data:
 *   posukPractice/chazara/students/<student>/cycle   his cycle (see cycle-core.js). Written by the boy's own page,
 *                                                     under the rule that already lets him write his own Chazara record.
 *   Points: never written here. The page reports one number per session (counted speaking seconds) to the Student
 *   Rewards server ("chazara-live-start" / "chazara-live-report"), which decides and pays the points: 3 per completed minute
 *   (owner, 27 Dec 2026). The page shows the rate the server sends (pointsPerMinute), so it always matches what is paid.
 * Sound never leaves the computer: the microphone feeds only the Chayus Meter's local sound detection.
 */
(function () {
  'use strict';
  const CC = window.ChazaraCycle, TXT = window.ChazaraPesukimText, METER = window.ChayusMeter;
  const $ = id => document.getElementById(id);
  const SCREENS = ['loading', 'signedOut', 'start', 'live', 'after', 'pesukim', 'choose'];
  const REPORT_EVERY_MS = 15000;
  const POINTS_PER_MINUTE = 3;   // until the server says otherwise (its pointsPerMinute); teacher preview uses this
  const state = {
    sid: '', name: '', preview: false, db: null, full: CC.normalize(null), cycle: CC.normalize(null), minutes: 5, extraKey: null,
    mic: null, live: null, lastSession: null, choice: null
  };

  // ---------- small helpers ----------
  function show(id) {
    SCREENS.forEach(s => { const el = $(s); if (el) el.hidden = s !== id; });
    window.scrollTo(0, 0);
    fitScreen();
    // Bars added by the site a moment later (the teacher's bar) change the room left: fit again.
    setTimeout(fitScreen, 400); setTimeout(fitScreen, 1500);
  }
  // One screen, no page scrolling: tall cards and the review list take exactly the room left below them (a teacher's
  // bar or a notice above can change it), and only their own list scrolls.
  function fitScreen() {
    // Room left = window height - where the box starts - everything the page keeps below it (its own padding and the
    // space the site reserves for its floating buttons). Measured with the box small, so the page's natural height shows.
    const fit = (el, min, prop) => {
      if (!el || el.offsetParent === null) return;
      el.style[prop] = min + 'px';
      if (prop === 'maxHeight') el.style.height = min + 'px';
      const r = el.getBoundingClientRect(), top = r.top + window.scrollY, below = document.body.offsetHeight - (r.bottom + window.scrollY);
      const room = Math.max(min, Math.floor(window.innerHeight - top - below - 2));
      el.style.height = prop === 'maxHeight' ? '' : room + 'px';
      el.style[prop] = room + 'px';
    };
    document.querySelectorAll('.card.tall').forEach(card => fit(card, 380, 'height'));
    fit($('reviewList'), 110, 'maxHeight');
    fit($('liveMany'), 150, 'maxHeight');
  }
  window.addEventListener('resize', () => fitScreen());
  let noticeTimer = 0;
  function notice(text, bad) {
    const el = $('notice');
    el.textContent = text; el.title = text; el.classList.toggle('bad', !!bad); el.hidden = false;
    fitScreen();
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { el.hidden = true; fitScreen(); }, bad ? 7000 : 4500);
  }
  function confirmBox(text) {
    return new Promise(resolve => {
      $('confirmText').textContent = text; $('confirm').hidden = false;
      const done = v => { $('confirm').hidden = true; $('confirmYes').onclick = $('confirmNo').onclick = null; resolve(v); };
      $('confirmYes').onclick = () => done(true); $('confirmNo').onclick = () => done(false);
      $('confirmYes').focus();
    });
  }
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const cycleRef = () => state.db.ref('posukPractice/chazara/students/' + state.sid + '/cycle');

  // His whole saved cycle is state.full; state.cycle is what he SEES: only the perakim his teacher chose (CC.visibleCycle).
  // Pesukim from perakim the teacher turned off stay saved but are never shown, and come back if the perek is opened again.
  function setFull(raw) {
    state.full = CC.normalize(raw); state.cycle = CC.visibleCycle(state.full, state.choice);
    if (state.extraKey && !state.cycle.items[state.extraKey]) state.extraKey = null;   // his extra-practice pick was in a closed perek
  }
  // Changes the cycle with one transaction (two tabs never overwrite each other). fn(cur) gets and returns what he SEES;
  // the change is put back into his whole cycle with hidden pesukim kept as they were (CC.mergeVisible).
  async function changeCycle(fn) {
    const apply = cur => { const choice = state.choice; return CC.mergeVisible(cur, fn(CC.visibleCycle(cur, choice)), choice); };
    if (state.preview) { setFull(apply(state.full)); paintAll(); return state.cycle; }
    const result = await cycleRef().transaction(cur => apply(cur));
    if (!result.committed) throw new Error('Could not save. Please try again.');
    setFull(result.snapshot.val());
    paintAll();
    return state.cycle;
  }

  // ---------- Hebrew text ----------
  async function pasukText(key) {
    const p = CC.parseKey(key);
    if (!p) return '';
    const list = await TXT.loadPerek(p.sefer, p.perek);
    return list[p.pasuk - 1] || '';
  }
  function fillHebrew(el, key) {
    el.textContent = '…';
    pasukText(key).then(t => { el.textContent = t || '(This pasuk could not be loaded.)'; })
      .catch(() => { el.textContent = '(The pesukim could not be loaded. Check the internet and try again.)'; });
  }
  // More than one sefer in his cycle: the sefer's name is shown with each pasuk.
  const manySeforim = key => {
    const p = CC.parseKey(key), seforim = new Set(CC.sortedKeys(state.cycle).map(k => CC.parseKey(k).sefer));
    if (p && !seforim.has(p.sefer)) seforim.add(p.sefer);
    return seforim.size > 1;
  };
  // "פרק כ״ב פסוק א׳", isolated so it reads right inside an English sentence.
  const refFor = key => '\u2068' + CC.hebRef(key, manySeforim(key)) + '\u2069';
  // The chumash-style number column on the right of a pasuk: the pasuk letter big, its perek (and sefer) small above.
  function numColumn(key, extraTag) {
    const p = CC.parseKey(key), col = document.createElement('span');
    col.className = 'pnum'; col.lang = 'he'; col.dir = 'rtl';
    const small = document.createElement('small');
    small.textContent = (manySeforim(key) ? CC.seferInfo(p.sefer).hebrew + ' ' : '') + 'פרק ' + CC.hebNum(p.perek);
    const big = document.createElement('b'); big.textContent = CC.hebNum(p.pasuk);
    col.append(small, big);
    if (extraTag) { const t = document.createElement('span'); t.className = 'tag'; t.lang = 'en'; t.dir = 'ltr'; t.textContent = 'extra practice'; col.append(t); }
    return col;
  }

  // ---------- Start screen ----------
  function paintCycleBox() {
    const pos = CC.position(state.cycle);
    if (!pos.size) {
      $('startPlace').textContent = 'My cycle is empty';
      $('startAt').hidden = true;
      $('startFrac').textContent = '0/0'; $('startBar').style.width = '0';
    } else {
      $('startPlace').textContent = 'My cycle · ' + pos.done + ' of ' + pos.size;
      // Where he will begin, big and clear (the extra-practice pasuk when he chose one).
      $('startAt').hidden = false;
      $('startAtRef').textContent = CC.hebRef(state.extraKey || pos.next, manySeforim(state.extraKey || pos.next));
      $('startAtNote').textContent = state.extraKey ? '(extra practice · your place stays)' : '';
      $('startFrac').textContent = pos.done + '/' + pos.size;
      $('startBar').style.width = (pos.size ? Math.round(pos.done / pos.size * 100) : 0) + '%';
    }
    // An empty cycle cannot start a session: the Start button gives way to "add pesukim first".
    $('startBtn').hidden = !pos.size; $('emptyStart').hidden = !!pos.size;
    $('extraTag').hidden = !state.extraKey;
    if (state.extraKey) $('extraText').textContent = 'Extra practice: ' + refFor(state.extraKey) + ' (your place stays)';
    paintStartButton();
  }
  function paintMinutes() {
    const box = $('minuteButtons');
    if (!box.children.length) {
      CC.PRESET_MINUTES.forEach(m => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'chip'; b.dataset.min = m; b.textContent = plural(m, 'minute', 'minutes');
        b.onclick = () => { state.minutes = m; $('customWrap').hidden = true; paintMinutes(); };
        box.appendChild(b);
      });
    }
    const custom = !CC.PRESET_MINUTES.includes(state.minutes) || !$('customWrap').hidden;
    box.querySelectorAll('.chip').forEach(b => {
      const on = !custom && Number(b.dataset.min) === state.minutes;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $('customBtn').classList.toggle('on', custom);
    paintStartButton();
  }
  function paintStartButton() {
    const ready = state.mic && state.mic.on && CC.position(state.cycle).size > 0 && CC.validMinutes(state.minutes);
    $('startBtn').disabled = !ready;
    $('startBtn').title = !CC.position(state.cycle).size ? 'Add pesukim in My pesukim first' : !(state.mic && state.mic.on) ? 'Turn on the mic first' : '';
  }
  $('customBtn').onclick = () => {
    $('customWrap').hidden = false; $('customMinutes').value = state.minutes; $('customMinutes').focus(); paintMinutes();
  };
  $('customMinutes').oninput = () => {
    const m = CC.validMinutes($('customMinutes').value);
    if (m) state.minutes = m; else state.minutes = 0;
    paintStartButton();
  };
  $('extraClear').onclick = () => { state.extraKey = null; paintCycleBox(); };
  $('myPesukimBtn').onclick = () => openPesukim();
  $('emptyToPesukim').onclick = () => openPesukim();
  $('changeStart').onclick = () => openChoose('place');
  $('extraBtn').onclick = () => openChoose();

  // ---------- Microphone ----------
  function paintMic(stateName, title, sub) {
    $('micBox').dataset.state = stateName;
    $('micTitle').textContent = title; $('micSub').textContent = sub;
    $('micBtn').hidden = stateName === 'on';
    // The whole bar opens the mic prompt until the mic is on.
    const box = $('micBox'), clickable = stateName !== 'on';
    box.tabIndex = clickable ? 0 : -1;
    if (clickable) box.setAttribute('role', 'button'); else box.removeAttribute('role');
    box.setAttribute('aria-label', clickable ? title : 'Mic is on');
    paintStartButton();
  }
  async function micOn() {
    if (state.mic && state.mic.on) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      paintMic('blocked', 'This computer has no mic access', 'Ask your teacher for help with the microphone.');
      return false;
    }
    let stream = null, context = null;
    try {
      paintMic('off', 'Turning on the mic…', 'Allow the microphone if the browser asks.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }, video: false });
      context = new AC();
      if (context.state === 'suspended') await context.resume().catch(() => {});
      const analyser = context.createAnalyser(); analyser.fftSize = 2048;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize), spectrum = new Float32Array(analyser.frequencyBinCount);
      const mic = state.mic = { on: true, stream, context, analyser, samples, spectrum, levelTimer: 0 };
      stream.getAudioTracks().forEach(t => t.addEventListener('ended', micLost));
      mic.levelTimer = setInterval(() => {
        if (!mic.on || state.live) return;
        analyser.getFloatTimeDomainData(samples);
        const rms = METER.rmsFromFloatSamples(samples);
        // Warm the next session's meter: it learns the room sound now, so the session counts from its first second.
        if (!mic.warm) { mic.warm = METER.createMeter({ calibrationMs: CC.METER_CALIBRATION_MS, feedbackEveryMs: 3600000 }); mic.warm.start(performance.now()); }
        let features = null;
        try { analyser.getFloatFrequencyData(spectrum); features = METER.spectralFeatures(spectrum, context.sampleRate, analyser.fftSize); } catch (_) { features = null; }
        mic.warm.sample(rms, performance.now(), null, features);
        if (!$('start').hidden) $('micLevel').style.width = Math.min(100, Math.round(rms * 1400)) + '%';
      }, 150);
      paintMic('on', 'Mic is on ✓', 'Ready. Your voice stays on this computer.');
      return true;
    } catch (error) {
      if (stream) stream.getTracks().forEach(t => t.stop());
      if (context) context.close().catch(() => {});
      const denied = error && (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError');
      paintMic('blocked', denied ? 'The mic is blocked' : 'The mic could not start',
        denied ? 'Click the mic icon in the address bar and allow it, then press Turn on mic.' : 'Check that a microphone is plugged in, then try again.');
      return false;
    }
  }
  function micLost() {
    if (!state.mic) return;
    state.mic.on = false;
    clearInterval(state.mic.levelTimer);
    try { state.mic.context.close(); } catch (_) {}
    state.mic = null;
    paintMic('off', 'Turn on the mic', 'The mic turned off. The mic must be on to start.');
    if (state.live && !state.live.paused) pauseLive('nomic');
  }
  $('micBtn').onclick = e => { e.stopPropagation(); micOn(); };
  $('micBox').onclick = () => { if ($('micBox').dataset.state !== 'on') micOn(); };
  $('micBox').onkeydown = e => {
    if ((e.key === 'Enter' || e.key === ' ') && $('micBox').dataset.state !== 'on' && e.target === $('micBox')) { e.preventDefault(); micOn(); }
  };

  // ---------- Server (points) ----------
  function endpoint() {
    const app = firebase.apps && firebase.apps[0];
    const projectId = (app && app.options && app.options.projectId) || (window.B3_FIREBASE_CONFIG && window.B3_FIREBASE_CONFIG.projectId);
    return 'https://us-central1-' + projectId + '.cloudfunctions.net/studentRewardsAutoAward';
  }
  async function currentUser() {
    const auth = firebase.auth();
    if (auth.currentUser) return auth.currentUser;
    return new Promise(resolve => {
      let done = false;
      const finish = u => { if (!done) { done = true; resolve(u || null); } };
      const off = auth.onAuthStateChanged(u => { off(); finish(u); });
      setTimeout(() => finish(auth.currentUser), 4000);
    });
  }
  async function server(body, tries = 3) {
    let last = { ok: false, error: 'The connection to the server is slow right now.' };
    for (let attempt = 1; attempt <= tries; attempt++) {
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 10000);
      try {
        const user = await currentUser();
        if (!user) return { ok: false, error: 'Sign in again from the SOLS Tools home page to earn points.' };
        const token = await user.getIdToken();
        const res = await fetch(endpoint(), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body), signal: controller.signal });
        const data = await res.json().catch(() => ({}));
        if (res.ok) return data;
        last = { ok: false, status: res.status, error: data.error || ('Error ' + res.status) };
        if (res.status < 500 && res.status !== 429 && res.status !== 408) return last;
      } catch (_) { /* dropped connection: try again */ } finally { clearTimeout(timer); }
      if (attempt < tries) await new Promise(r => setTimeout(r, attempt * 1500));
    }
    return last;
  }

  // ---------- Live ----------
  function newSessionId() {
    const a = new Uint8Array(12); crypto.getRandomValues(a);
    return 's' + Array.from(a, b => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
  }
  function viewKeys() {
    const keys = CC.fromPlace(state.cycle);
    return state.extraKey ? [state.extraKey].concat(keys.filter(k => k !== state.extraKey)) : keys;
  }
  async function startLive() {
    if (!(await micOn())) return;
    const minutes = CC.validMinutes(state.minutes);
    if (!minutes || !CC.position(state.cycle).size) return;
    const t0 = performance.now();
    const warm = state.mic && state.mic.warm; if (state.mic) state.mic.warm = null;
    const live = state.live = {
      sessionId: newSessionId(), minutes, elapsedMs: 0, lastTick: t0, paused: false, pausedBy: '',
      keys: viewKeys(), index: 0, viewed: new Set(), meter: CC.sessionMeter(METER, warm, t0), speak: CC.speakCounter(),
      points: 0, ppm: POINTS_PER_MINUTE, serverOk: !state.preview, serverMessage: state.preview ? 'Teacher preview: no points are saved.' : '',
      capped: false, heardEver: false, reportBusy: false, reportAgain: false, lastReportAt: Date.now(), reportedMinute: 0, finished: false,
      startPromise: Promise.resolve()
    };
    live.speak.mark(t0);
    $('live').dataset.paused = '0';
    $('timerOf').textContent = 'of ' + CC.clock(minutes * 60);
    $('pauseBtn').textContent = '⏸ Pause';
    paintLiveCycle(); showPasuk(0);
    show('live');
    setView(state.view);
    live.sampler = setInterval(sampleLive, 200);
    live.ticker = setInterval(tickLive, 250);
    tickLive();
    if (!state.preview) {
      // Every report waits for this: a report that reaches the server before the session is started is refused.
      live.startPromise = server({ action: 'chazara-live-start', sessionId: live.sessionId }).catch(e => ({ ok: false, error: e && e.message }));
      const r = await live.startPromise;
      if (state.live !== live) return;
      if (r && Number(r.pointsPerMinute) > 0) live.ppm = Number(r.pointsPerMinute);
      if (!r || r.ok === false || r.error) { live.serverOk = false; live.serverMessage = 'Points are not being saved: ' + ((r && r.error) || 'no answer from the server') + '.'; }
      else if (r.paused) { live.serverOk = false; live.serverMessage = 'Chazara points are switched off right now.'; }
      paintLiveFoot();
    } else paintLiveFoot();
  }
  function paintLiveCycle() {
    const pos = CC.position(state.cycle);
    $('livePlace').textContent = 'My cycle · ' + pos.done + ' of ' + pos.size + ' reviewed this round';
    $('liveBar').style.width = (pos.size ? Math.round(pos.done / pos.size * 100) : 0) + '%';
    $('liveNext').textContent = 'Next in cycle: ' + (pos.next ? refFor(pos.next) : '—');
  }
  function showPasuk(i) {
    const live = state.live; if (!live || !live.keys.length) return;
    // Round and round (owner, 25 Dec 2026): Next on his last pasuk goes back to the first, Previous on the first goes to
    // the last. Moving never ends the session, never touches the timer or points, and never counts a pasuk as reviewed.
    const n = live.keys.length;
    live.index = ((Math.trunc(i) % n) + n) % n;
    const key = live.keys[live.index];
    live.viewed.add(key);
    $('liveRef').textContent = refFor(key) + (key === state.extraKey ? ' · extra practice' : '');
    fillHebrew($('liveHebrew'), key);
    $('prevPasuk').disabled = n < 2;
    $('nextPasuk').disabled = n < 2;
  }
  // One pasuk or Many pesukim (owner, 25 Dec 2026). Only what is shown changes: the timer, mic and points go on as they were.
  state.view = (() => { try { return localStorage.getItem('chazaraCycle_view') === 'many' ? 'many' : 'one'; } catch (_) { return 'one'; } })();
  function setView(view) {
    state.view = view === 'many' ? 'many' : 'one';
    try { localStorage.setItem('chazaraCycle_view', state.view); } catch (_) {}
    const many = state.view === 'many', live = state.live;
    [['viewOne', !many], ['viewMany', many]].forEach(([id, on]) => { $(id).classList.toggle('on', on); $(id).setAttribute('aria-pressed', on ? 'true' : 'false'); });
    $('live').dataset.view = state.view;
    document.querySelector('#live .pasuk-head').hidden = many;
    $('liveHebrew').hidden = many;
    $('liveMany').hidden = !many;
    $('liveHint').textContent = many ? 'Read and translate these pesukim aloud, in order.' : 'Read and translate this pasuk aloud.';
    if (many && live && live.manyFor !== live.sessionId) {
      live.manyFor = live.sessionId;
      const box = $('liveMany'); box.innerHTML = '';
      live.keys.forEach(key => {
        const row = document.createElement('div'); row.className = 'mrow'; row.dataset.key = key;
        row.innerHTML = '<div class="mref"></div><p class="hebrew" lang="he" dir="rtl"></p>';
        row.firstChild.textContent = refFor(key) + (key === state.extraKey ? ' · extra practice' : '');
        fillHebrew(row.lastChild, key);
        box.appendChild(row);
      });
    }
    fitScreen();
  }
  $('viewOne').onclick = () => setView('one');
  $('viewMany').onclick = () => setView('many');
  $('prevPasuk').onclick = () => state.live && showPasuk(state.live.index - 1);
  $('nextPasuk').onclick = () => state.live && showPasuk(state.live.index + 1);
  function sampleLive() {
    const live = state.live, mic = state.mic;
    if (!live || live.paused || !mic || !mic.on) return;
    mic.analyser.getFloatTimeDomainData(mic.samples);
    let features = null;
    try { mic.analyser.getFloatFrequencyData(mic.spectrum); features = METER.spectralFeatures(mic.spectrum, mic.context.sampleRate, mic.analyser.fftSize); } catch (_) { features = null; }
    const at = performance.now();
    live.meter.sample(METER.rmsFromFloatSamples(mic.samples), at, null, features);
    const view = live.meter.live();
    live.speak.sample(at, view.voiceHeard);
    if (view.voiceHeard) live.heardEver = true;
    paintVoiceBar(METER.rmsFromFloatSamples(mic.samples), view.voiceHeard);
    // A mic that hears nothing at all: one calm notice, not a label that keeps changing.
    if (view.micHealth === 'silent' && !live.silentWarned) { live.silentWarned = true; notice('The mic hears nothing. Is it muted?', true); }
    const minute = Math.floor(live.speak.seconds() / 60);
    if (minute > live.reportedMinute) report();
  }
  // The live sound bar: its width follows his voice (smoothed so it moves steadily). The words never change.
  function paintVoiceBar(rms, heard) {
    const live = state.live, target = Math.min(100, Math.round((Number(rms) || 0) * 1400));
    const level = live ? (live.voiceLevel = Math.round((live.voiceLevel || 0) * 0.5 + target * 0.5)) : 0;
    $('listenLevel').style.width = level + '%';
    $('listen').querySelector('.listen-bar').setAttribute('aria-valuenow', String(level));
    $('listen').dataset.heard = heard ? '1' : '0';
  }
  function counted() { return state.live ? state.live.speak.seconds() : 0; }
  function tickLive() {
    const live = state.live; if (!live || live.finished) return;
    const now = performance.now();
    if (!live.paused) live.elapsedMs += now - live.lastTick;
    live.lastTick = now;
    const elapsed = live.elapsedMs / 1000;
    $('timer').textContent = CC.clock(elapsed);
    const pts = live.serverOk ? live.points : Math.floor(counted() / 60) * live.ppm;
    $('livePoints').textContent = plural(pts, 'point', 'points');
    $('nextPoint').textContent = live.capped ? "Today's points limit reached" : (live.ppm > 1 ? 'Next ' + live.ppm + ' points at ' : 'Next point at ') + CC.clock(CC.nextPointAt(elapsed, counted()));
    if (!live.paused && Date.now() - live.lastReportAt > REPORT_EVERY_MS) report();
    if (elapsed >= live.minutes * 60 && !live.ending) finishLive('time');
  }
  function paintLiveFoot() {
    const live = state.live; if (!live) return;
    $('liveFoot').textContent = live.serverMessage || "After you finish, you'll pick the first and last pasuk you reviewed.";
  }
  async function report() {
    const live = state.live;
    if (!live || !live.serverOk) return null;
    if (live.reportBusy) { live.reportAgain = true; return live.reportPromise; }
    live.reportBusy = true; live.lastReportAt = Date.now();
    const seconds = counted();
    live.reportPromise = (async () => {
      await live.startPromise;
      if (!live.serverOk) return null;
      const r = await server({ action: 'chazara-live-report', sessionId: live.sessionId, countedSeconds: Math.round(seconds * 10) / 10 });
      if (r && r.ok) {
        const before = live.points;
        if (Number(r.pointsPerMinute) > 0) live.ppm = Number(r.pointsPerMinute);
        live.points = Math.max(live.points, Number(r.sessionPoints) || 0);
        live.reportedMinute = Math.max(live.reportedMinute, Math.floor(seconds / 60));
        live.capped = !!r.capped;
        if (r.pointsNotSetUp) live.serverMessage = 'Your time is saved. Your points will be added once your teacher sets up your points.';
        if (live.points > before && !live.finished) notice('⭐ ' + plural(live.points, 'point', 'points') + ' so far. Keep going!');
      } else if (r && r.status && r.status < 500) {
        live.serverOk = false; live.serverMessage = 'Points are not being saved: ' + r.error;
      }
      paintLiveFoot();
      return r;
    })();
    try { return await live.reportPromise; }
    finally {
      live.reportBusy = false;
      if (live.reportAgain && !live.finished) { live.reportAgain = false; report(); }
    }
  }
  function pauseLive(why) {
    const live = state.live; if (!live || live.paused || live.finished) return;
    tickLive(); sampleLive(); // count right up to the pause
    if (live.finished || live.ending) return; // the timer ran out at this very moment
    live.speak.settle();
    live.paused = true; live.pausedBy = why || 'button';
    live.meter.pause(performance.now());
    $('live').dataset.paused = '1';
    $('pauseBtn').textContent = '▶ Resume';
    $('listen').dataset.state = why === 'nomic' ? 'nomic' : 'paused';
    paintVoiceBar(0, false);
    if (why === 'nomic') notice('The mic turned off. Press Resume to turn it on.', true);
    else if (why === 'hidden') notice('Paused while you were away.');
    report();
  }
  async function resumeLive() {
    const live = state.live; if (!live || !live.paused) return;
    if (!(await micOn())) { notice('The mic must be on to continue.', true); return; }
    live.paused = false; live.lastTick = performance.now();
    live.meter.start(live.lastTick); live.speak.mark(live.lastTick);
    $('live').dataset.paused = '0';
    $('pauseBtn').textContent = '⏸ Pause';
    $('listen').dataset.state = 'quiet';
  }
  $('pauseBtn').onclick = () => state.live && (state.live.paused ? resumeLive() : pauseLive('button'));
  $('finishBtn').onclick = () => finishLive('button');
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.live && !state.live.finished) pauseLive('hidden'); });
  async function finishLive(why) {
    const live = state.live; if (!live || live.finished || live.ending) return;
    live.ending = true; // tickLive below must not call finishLive again
    tickLive();
    sampleLive(); // Count right up to the end, not only to the last 200 ms sample.
    if (why === 'time') live.speak.settle(); // the timer stopped him in the middle of a breath
    live.finished = true;
    clearInterval(live.sampler); clearInterval(live.ticker);
    live.meter.pause(performance.now());
    $('finishBtn').disabled = true;
    const seconds = counted();
    if (live.serverOk) {
      $('liveFoot').textContent = 'Saving your time…';
      // Wait for a report already on its way, then send the final total.
      if (live.reportBusy) await live.reportPromise.catch(() => {});
      live.reportBusy = false; live.reportAgain = false;
      let r = await report();
      // The server never counts more than real time since it heard "start". When that message was slow it can be a moment
      // behind at the end: wait that moment and send the total again, so a finished minute is never lost.
      const finishedMinutes = Math.floor(seconds / 60) * 60;
      for (let i = 0; i < 3 && r && r.ok && !r.capped && !r.paused && Number(r.sessionCountedSeconds) < finishedMinutes; i++) {
        await new Promise(done => setTimeout(done, Math.min(5000, (finishedMinutes - Number(r.sessionCountedSeconds)) * 1000 + 300)));
        r = await report();
      }
    }
    $('finishBtn').disabled = false;
    state.lastSession = { elapsed: live.elapsedMs / 1000, counted: seconds, points: live.serverOk ? live.points : (state.preview ? Math.floor(seconds / 60) * live.ppm : live.points), ppm: live.ppm, serverOk: live.serverOk, heard: live.heardEver || seconds > 0, message: live.serverMessage, viewed: [...live.viewed], keys: live.keys.slice(), shown: state.view === 'one' ? live.keys[live.index] : null, timeUp: why === 'time' };
    state.live = null;
    openAfter();
  }

  // ---------- After: which pesukim did you review? ----------
  let reviewGrid = null;
  function openAfter() {
    const s = state.lastSession;
    const pos = CC.position(state.cycle);
    $('afterPlace').textContent = pos.done + ' of ' + plural(pos.size, 'pasuk', 'pesukim') + ' reviewed this round';
    $('afterBar').style.width = (pos.size ? Math.round(pos.done / pos.size * 100) : 0) + '%';
    $('afterNext').textContent = 'Next: ' + (pos.next ? refFor(pos.next) : '—');
    $('sumTime').textContent = CC.clock(s.elapsed);
    const heard = s.heard;
    $('sumSound').classList.toggle('none', !heard);
    $('sumSoundText').textContent = heard ? 'Sound detected' : 'No sound detected';
    $('sumPoints').textContent = plural(s.points, 'point', 'points') + ' earned';
    $('sumNote').textContent = state.preview ? 'Teacher preview: no points are saved.' : s.serverOk ? '(' + plural(s.ppm || POINTS_PER_MINUTE, 'point', 'points') + ' per completed minute)' : (s.message || 'Points could not be saved this time.');
    const list = $('reviewList'); list.innerHTML = '';
    // The pesukim he had in front of him during the session (still listed if his cycle changed on another computer meanwhile).
    const keys = (s.keys && s.keys.length ? s.keys : viewKeys()).filter(k => CC.parseKey(k));
    if (!keys.length) {
      // Never a blank box: say why there is nothing to choose.
      list.innerHTML = '<div class="empty">There are no pesukim to choose: your cycle is empty right now (it may have been changed on another computer). Your time is still saved. Add pesukim in My pesukim, then start again.</div>';
    }
    // First = where this session started (his place, or his extra-practice pasuk). Last = the pasuk on screen when he
    // finished, only as a suggestion he checks: nothing counts until he taps Save.
    reviewRange = null; reviewGrid = null;
    if (keys.length) {
      const order = CC.reviewRange(keys, null, null, true);
      const first = keys[0], last = s.shown && order.includes(s.shown) ? s.shown : first;
      reviewRange = { keys, first, last, all: false, editing: 'last' };
      reviewGrid = pasukGrid(list, keys, { preferKey: first, extraKey: state.extraKey, mark: rangeMark, onPick: pickRangeEnd });
    }
    $('rangeRow').hidden = !keys.length; $('rangeHint').hidden = !keys.length; $('noneReviewed').hidden = !keys.length;
    paintRange();
    $('saveReviewed').disabled = false;
    show('after');
    if (s.timeUp) notice('⏰ Time is up. Great Chazara!');
  }
  // ---------- First and last pasuk he reviewed ----------
  let reviewRange = null;
  const rangeKeys = () => reviewRange ? CC.reviewRange(reviewRange.keys, reviewRange.first, reviewRange.last, reviewRange.all) : [];
  function rangeMark(key) {
    const r = reviewRange; if (!r) return null;
    if (r.all) return { cls: 'inrange' };
    if (key === r.first && key === r.last) return { cls: 'first', tag: 'First and last' };
    if (key === r.first) return { cls: 'first', tag: 'First' };
    if (key === r.last) return { cls: 'last', tag: 'Last' };
    return r.sel && r.sel.has(key) ? { cls: 'inrange' } : null;
  }
  function pickRangeEnd(key) {
    const r = reviewRange; if (!r) return;
    if (r.all) { r.all = false; r.first = key; r.last = key; r.editing = 'last'; }
    else if (r.editing === 'first') { r.first = key; r.editing = 'last'; }
    else r.last = key;
    paintRange();
  }
  function paintRange() {
    const r = reviewRange;
    if (!r) { $('saveReviewed').textContent = 'Back to Start ›'; return; }
    const keys = rangeKeys(); r.sel = new Set(keys);
    $('rangeFirstRef').textContent = CC.hebRef(r.first);
    $('rangeLastRef').textContent = CC.hebRef(r.last);
    $('rangeFirst').classList.toggle('on', !r.all && r.editing === 'first');
    $('rangeLast').classList.toggle('on', !r.all && r.editing === 'last');
    $('rangeFirst').classList.toggle('dim', r.all); $('rangeLast').classList.toggle('dim', r.all);
    $('rangeAll').classList.toggle('on', r.all); $('rangeAll').setAttribute('aria-pressed', r.all ? 'true' : 'false');
    $('rangeHint').textContent = r.all ? 'Every pasuk in your cycle, once. To choose first and last instead, tap a pasuk.'
      : (r.editing === 'first' ? 'Tap the first pasuk you reviewed.' : 'Tap the last pasuk you reviewed.') + ' · ' + plural(keys.length, 'pasuk', 'pesukim');
    $('saveReviewed').textContent = 'Save ' + plural(keys.length, 'pasuk', 'pesukim') + ' ›';
    if (reviewGrid) reviewGrid.refresh();
  }
  $('rangeFirst').onclick = () => { if (!reviewRange) return; reviewRange.all = false; reviewRange.editing = 'first'; reviewGrid && reviewGrid.showKey(reviewRange.first); paintRange(); };
  $('rangeLast').onclick = () => { if (!reviewRange) return; reviewRange.all = false; reviewRange.editing = 'last'; reviewGrid && reviewGrid.showKey(reviewRange.last); paintRange(); };
  $('rangeAll').onclick = () => { if (!reviewRange) return; reviewRange.all = !reviewRange.all; paintRange(); };
  $('noneReviewed').onclick = async () => {
    if (!(await confirmBox('Go back without saving any pasuk? Your review time is still saved.'))) return;
    state.extraKey = null; paintAll(); show('start');
  };
  $('saveReviewed').onclick = async () => {
    const ticked = rangeKeys();
    if (!ticked.length && !(await confirmBox("You didn't choose any pasuk. Go back without saving?"))) return;
    $('saveReviewed').disabled = true;
    try {
      let result = null;
      if (ticked.length) await changeCycle(cur => { result = CC.applyReviewed(cur, ticked, Date.now()); return result.cycle; });
      state.extraKey = null;
      const pos = CC.position(state.cycle);
      if (result && result.newRound) notice('🎉 You finished your whole cycle! It starts again. Next: ' + refFor(pos.next));
      else if (result && result.moved.length) notice('✔ Your place moved forward ' + plural(result.moved.length, 'pasuk', 'pesukim') + '. Next: ' + refFor(pos.next));
      else if (result && result.extra.length) notice('✔ Saved as extra practice. Your place stays at ' + refFor(pos.next) + '.');
      paintAll(); show('start');
    } catch (e) {
      console.error(e); notice(e.message || 'Could not save. Please try again.', true);
      $('saveReviewed').disabled = false;
    }
  };

  // ---------- The tap grid ----------
  // Picking a pasuk (owner, 22 Dec 2026): no long lists or drop-downs. Perek buttons on top (only perakim that have pesukim
  // here, so only the ones his teacher opened), then one big box per pasuk with its number and first words. One tap picks it.
  // multi: each tap ticks or unticks a box (Which pesukim did you review?). Returns picked() for the ticked keys.
  function pasukGrid(box, keys, opts) {
    const { multi = false, preferKey = null, here = null, extraKey = null, onPick = null, mark = null } = opts || {};
    const { groups, start } = CC.gridGroups(keys, state.choice, preferKey);
    const picked = new Set(), many = new Set(groups.map(g => g.sefer)).size > 1;
    box.innerHTML = '';
    const tabs = document.createElement('div'); tabs.className = 'perek-tabs'; tabs.setAttribute('role', 'tablist');
    const grid = document.createElement('div'); grid.className = 'pgrid';
    let shown = -1;
    const paintTabs = () => [...tabs.children].forEach((t, i) => {
      t.classList.toggle('on', i === shown); t.setAttribute('aria-selected', i === shown ? 'true' : 'false');
      const n = groups[i].keys.filter(k => mark ? !!(mark(k) || {}).cls : picked.has(k)).length;
      t.querySelector('.ticks').textContent = (multi || mark) && n ? ' · ' + n + ' ✓' : '';
    });
    function showGroup(i) {
      shown = i; grid.innerHTML = '';
      groups[i].keys.forEach(key => {
        const p = CC.parseKey(key);
        const b = document.createElement('button'); b.type = 'button'; b.className = 'pbox'; b.dataset.key = key;
        b.innerHTML = '<b class="pbox-num" lang="he" dir="rtl"></b><span class="pbox-words" lang="he" dir="rtl">…</span><span class="pbox-tag"></span>';
        b.querySelector('.pbox-num').textContent = CC.hebNum(p.pasuk);
        const tag = key === here ? 'You are here' : key === extraKey ? 'extra practice' : '';
        b.querySelector('.pbox-tag').textContent = tag;
        b.classList.toggle('here', key === here);
        b.setAttribute('aria-label', refFor(key) + (tag ? ' (' + tag + ')' : ''));
        const words = b.querySelector('.pbox-words');
        pasukText(key).then(t => { words.textContent = CC.firstWords(t); }).catch(() => { words.textContent = ''; });
        const tagEl = b.querySelector('.pbox-tag');
        // mark(key) -> { cls: 'first' | 'last' | 'inrange', tag } paints the first-to-last range on the review screen.
        const paint = () => {
          b.classList.toggle('on', picked.has(key)); if (multi) b.setAttribute('aria-pressed', picked.has(key) ? 'true' : 'false');
          if (!mark) return;
          const m = mark(key) || {};
          ['first', 'last', 'inrange'].forEach(c => b.classList.toggle(c, m.cls === c));
          tagEl.textContent = m.tag || tag;
        };
        b._paint = paint;
        paint();
        b.onclick = () => {
          if (!multi) { if (onPick) onPick(key); return; }
          if (picked.has(key)) picked.delete(key); else picked.add(key);
          paint(); paintTabs();
        };
        grid.appendChild(b);
      });
      paintTabs();
    }
    groups.forEach((g, i) => {
      const t = document.createElement('button'); t.type = 'button'; t.className = 'perek-tab'; t.setAttribute('role', 'tab');
      t.innerHTML = '<span lang="he" dir="rtl"></span><span class="ticks"></span>';
      t.firstChild.textContent = (many ? CC.seferInfo(g.sefer).hebrew + ' ' : '') + 'פרק ' + CC.hebNum(g.perek);
      t.onclick = () => showGroup(i);
      tabs.appendChild(t);
    });
    box.append(tabs, grid);
    if (groups.length) showGroup(start);
    return {
      picked: () => [...picked].sort(CC.compareKeys),
      refresh: () => { [...grid.children].forEach(b => b._paint && b._paint()); if (shown >= 0) paintTabs(); },
      showKey: key => { const i = groups.findIndex(g => g.keys.includes(key)); if (i >= 0 && i !== shown) showGroup(i); }
    };
  }

  // ---------- My pesukim ----------
  // The perakim his teacher opened for the class (null = all). Pesukim of other perakim in his cycle are hidden (see setFull).
  function allowedPick(pick) {
    const c = state.choice;
    if (!c || CC.perekAllowed(c, pick.sefer, pick.perek)) return pick;
    return CC.classPerek(c);
  }
  // Where My pesukim opens. His teacher chose perakim: the perek the class is learning now (the newest one she opened),
  // unless he already moved to another open perek on this visit. No choice: where he was last time, or his next pasuk.
  let pickThisVisit = null;
  function savedPick() {
    const now = CC.classPerek(state.choice);
    if (now) return pickThisVisit ? allowedPick(pickThisVisit) : now;
    try { const v = JSON.parse(localStorage.getItem('chazaraCycle_pick') || 'null'); if (v && CC.seferInfo(v.sefer)) return allowedPick(v); } catch (_) {}
    const next = CC.position(state.cycle).nextRef;
    return allowedPick(next ? { sefer: next.sefer, perek: next.perek } : { sefer: 'Bereishis', perek: 1 });
  }
  function fillPickers(pick) {
    const sp = $('seferPick'), pp = $('perekPick'), c = state.choice;
    pick = allowedPick(pick);
    sp.innerHTML = '';
    CC.SEFORIM.filter(s => !c || s.id === c.sefer).forEach(s => sp.add(new Option(s.hebrew, s.id)));
    sp.value = pick.sefer;
    const perakim = c ? c.perakim : Array.from({ length: CC.seferInfo(pick.sefer).perakim }, (_, i) => i + 1);
    pp.innerHTML = '';
    perakim.forEach(i => pp.add(new Option(CC.hebNum(i), String(i))));
    pp.value = String(perakim.includes(Number(pick.perek)) ? pick.perek : perakim[0]);
    // His teacher opened a few perakim: big perek buttons instead of the drop-downs (owner, 22 Dec 2026). One sefer: no ספר menu.
    const chips = $('perekChips'), useChips = !!c && perakim.length <= 12;
    chips.innerHTML = ''; chips.hidden = !useChips;
    $('perekPickLabel').hidden = useChips; $('seferPickLabel').hidden = useChips;
    if (useChips) perakim.forEach(i => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'perek-tab' + (String(i) === pp.value ? ' on' : '');
      b.lang = 'he'; b.dir = 'rtl'; b.dataset.perek = String(i);
      b.textContent = (perakim.length < 5 ? CC.seferInfo(sp.value).hebrew + ' ' : '') + 'פרק ' + CC.hebNum(i);
      b.setAttribute('aria-pressed', String(i) === pp.value ? 'true' : 'false');
      b.onclick = () => { if (pp.value === String(i)) return; pp.value = String(i); paintChips(); boyPicked(); loadPesukimList(); };
      chips.appendChild(b);
    });
    $('teacherChoice').hidden = !c;
    $('teacherChoice').textContent = c ? ' · Your teacher chose ' + '\u2068' + CC.perakimLabel(c) + '\u2069' : '';
  }
  // Teacher changed the choice while My pesukim is open: show the new perakim right away.
  function choiceChanged() {
    setFull(state.full);
    if (!state.live) paintAll();
    if ($('pesukim').hidden) return;
    const before = $('seferPick').value + '_' + $('perekPick').value;
    fillPickers({ sefer: $('seferPick').value, perek: Number($('perekPick').value) });
    if ($('seferPick').value + '_' + $('perekPick').value !== before) loadPesukimList();
  }
  function paintChips() {
    $('perekChips').querySelectorAll('.perek-tab').forEach(b => { const on = b.dataset.perek === $('perekPick').value; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  function openPesukim() { fillPickers(savedPick()); show('pesukim'); loadPesukimList(); }
  // Only a perek HE picks is remembered for this visit (so a perek the teacher opens later still comes up next time).
  const boyPicked = () => { pickThisVisit = { sefer: $('seferPick').value, perek: Number($('perekPick').value) }; };
  $('seferPick').onchange = () => { fillPickers({ sefer: $('seferPick').value, perek: 1 }); boyPicked(); loadPesukimList(); };
  $('perekPick').onchange = () => { boyPicked(); loadPesukimList(); };
  $('pesukimDone').onclick = () => { paintAll(); show('start'); };
  let listToken = 0;
  async function loadPesukimList() {
    const sefer = $('seferPick').value, perek = Number($('perekPick').value), token = ++listToken;
    try { localStorage.setItem('chazaraCycle_pick', JSON.stringify({ sefer, perek })); } catch (_) {}
    const list = $('pesukimList');
    list.innerHTML = '<div class="empty">Loading the pesukim…</div>';
    let pesukim;
    try { pesukim = await TXT.loadPerek(sefer, perek); }
    catch (e) { if (token === listToken) list.innerHTML = '<div class="empty">The pesukim could not be loaded. Check the internet and try again.</div>'; return; }
    if (token !== listToken) return;
    list.innerHTML = '';
    pesukim.forEach((text, i) => {
      const key = CC.keyOf(sefer, perek, i + 1);
      const row = document.createElement('div'); row.className = 'prow'; row.dataset.key = key;
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'know';
      const heb = document.createElement('p'); heb.className = 'hebrew'; heb.lang = 'he'; heb.dir = 'rtl'; heb.textContent = text;
      // Like a chumash: the pasuk's number in Hebrew letters, big, on the right just before the pasuk.
      const num = document.createElement('span'); num.className = 'pnum'; num.lang = 'he'; num.dir = 'rtl';
      const big = document.createElement('b'); big.textContent = CC.hebNum(i + 1);
      const times = document.createElement('span'); times.className = 'times'; times.lang = 'en'; times.dir = 'ltr'; times.hidden = true;
      num.append(big, times);
      row.append(btn, heb, num);
      btn.onclick = () => toggleKnow(key, btn);
      list.appendChild(row);
    });
    paintKnowButtons();
  }
  function paintKnowButtons() {
    const items = CC.normalize(state.cycle).items;
    $('pesukimList').querySelectorAll('.prow').forEach(row => {
      const btn = row.querySelector('.know'), inCycle = !!items[row.dataset.key];
      // How many times he reviewed this pasuk ("×7"), also after it left his cycle.
      const times = CC.reviewCount(state.cycle, row.dataset.key), badge = row.querySelector('.times');
      badge.hidden = !times; badge.textContent = times ? '×' + times : '';
      badge.title = 'Reviewed ' + times + (times === 1 ? ' time' : ' times');
      btn.classList.toggle('in', inCycle);
      btn.innerHTML = inCycle ? 'In my cycle ✓' : '<span class="knob" aria-hidden="true"></span>I know this';
      btn.setAttribute('aria-pressed', inCycle ? 'true' : 'false');
      btn.title = inCycle ? 'Tap to take it out of your cycle' : 'Add this pasuk to your cycle';
    });
    const size = CC.position(state.cycle).size;
    $('cycleCount').textContent = '📘 ' + plural(size, 'pasuk', 'pesukim') + ' in my cycle';
  }
  async function toggleKnow(key, btn) {
    const inCycle = !!CC.normalize(state.cycle).items[key];
    if (inCycle && !(await confirmBox('Take ' + refFor(key) + ' out of your cycle?'))) return;
    btn.disabled = true;
    try { await changeCycle(cur => inCycle ? CC.remove(cur, key, Date.now()) : CC.add(cur, key, Date.now())); }
    catch (e) { console.error(e); notice(e.message || 'Could not save. Please try again.', true); }
    finally { btn.disabled = false; paintKnowButtons(); }
  }

  // ---------- Choose a pasuk (extra practice) ----------
  // mode 'extra': any pasuk of his cycle as extra practice (his place stays). mode 'place': where he starts (his place moves there).
  function openChoose(mode = 'extra') {
    const list = $('chooseList'); list.innerHTML = '';
    const place = mode === 'place';
    $('chooseTitle').textContent = place ? 'Where do you want to start?' : 'Choose a pasuk';
    $('chooseHint').textContent = place ? 'Tap the pasuk you want to start from. Your place in the cycle moves there.' : 'Extra practice: pick any pasuk from your cycle. Your place in the cycle stays where it is.';
    const keys = CC.sortedKeys(state.cycle), next = CC.position(state.cycle).next;
    if (!keys.length) list.innerHTML = '<div class="empty">Your cycle is empty. Add pesukim in My pesukim first.</div>';
    if (keys.length) pasukGrid(list, keys, {
      preferKey: next, here: next,
      onPick: async key => {
        if (!place) { state.extraKey = key; paintAll(); show('start'); return; }
        state.extraKey = null;
        try { await changeCycle(cur => CC.setPlace(cur, key, Date.now())); notice('✔ You will start at ' + refFor(key) + '.'); }
        catch (e) { console.error(e); notice(e.message || 'Could not save. Please try again.', true); }
        paintAll(); show('start');
      }
    });
    show('choose');
  }
  $('chooseBack').onclick = () => show('start');

  $('startBtn').onclick = () => startLive();

  // His totals at the top of the page: pesukim reviewed this week and all-time.
  function paintStats() {
    const t = CC.reviewTotals(state.cycle, Date.now());
    $('reviewStats').textContent = '📖 Pesukim reviewed: ' + t.week + ' this week · ' + t.total + ' all-time';
  }
  function paintAll() { paintStats(); paintCycleBox(); paintMinutes(); if (!$('pesukim').hidden) paintKnowButtons(); }

  // ---------- Who is here ----------
  function waitForAccount() {
    if (window.B3Guest && window.B3Guest.isGuest && window.B3Guest.isGuest()) return Promise.resolve({ guest: true });
    return new Promise(resolve => {
      const deadline = Date.now() + 10000;
      const wait = () => {
        if (window.B3SiteSettings && window.B3SiteSettings.onAuthStateChanged) window.B3SiteSettings.onAuthStateChanged((user, authorized) => resolve({ user, authorized }));
        else if (Date.now() < deadline) setTimeout(wait, 100);
        else resolve({ authorized: false });
      };
      wait(); setTimeout(() => resolve({ authorized: false }), 10000);
    });
  }
  function previewCycle() {
    let c = CC.normalize(null);
    for (let v = 1; v <= 8; v++) c = CC.add(c, CC.keyOf('Bereishis', 1, v), 1);
    c.next = CC.keyOf('Bereishis', 1, 3); c.started = true;
    return c;
  }
  async function boot() {
    if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
    state.db = firebase.database();
    state.sid = sessionStorage.getItem('b3Games_studentId') || sessionStorage.getItem('posukPractice_studentId') || '';
    state.name = sessionStorage.getItem('b3Games_studentName') || sessionStorage.getItem('posukPractice_studentName') || '';
    const account = await waitForAccount();
    const acting = window.B3SiteSettings && window.B3SiteSettings.getActingStudent && window.B3SiteSettings.getActingStudent();
    if (account.guest || (account.user && account.authorized && !acting)) {
      state.preview = true; state.sid = ''; setFull(previewCycle());
      state.name = account.guest ? 'Guest preview' : 'Teacher preview';
      $('studentName').title = 'Sample cycle. Nothing is saved and no points are given.';
      if (!account.guest) {
        const a = document.createElement('a'); a.className = 'back'; a.href = 'teacher.html'; a.textContent = '📊 Class report';
        document.querySelector('.who').appendChild(a);
      }
    }
    if (!state.preview) window.__B3_PAGE_AS_BOY__=true; // read by game-gate.js: a teacher found out only now gets the page again, as a teacher
    $('studentName').textContent = state.name;
    if (!state.preview && !state.sid) { show('signedOut'); return; }
    paintAll();
    if (!state.preview) {
      // The perakim his teacher chose for his class (none chosen = every perek).
      const classId = sessionStorage.getItem('b3Games_studentClass') || '';
      if (/^[A-Za-z0-9_-]{1,100}$/.test(classId)) {
        const ws = (window.B3SiteSettings && window.B3SiteSettings.workspaceId) || 'b3-2026';
        const ref = state.db.ref('b3Games/workspaces/' + ws + '/classes/' + classId + '/access/chazaraPerakim');
        try { state.choice = CC.perakimChoice((await ref.once('value')).val()); } catch (e) { console.warn('Teacher choice of perakim could not be read', e); }
        ref.on('value', s => { state.choice = CC.perakimChoice(s.val()); choiceChanged(); }, () => {});
      }
      try {
        const snap = await cycleRef().once('value');
        setFull(snap.val());
        // Another tab (or the teacher's device) may change the cycle: keep this screen up to date.
        cycleRef().on('value', s => { setFull(s.val()); if (!state.live) paintAll(); }, () => {});
      } catch (e) {
        console.error(e); notice('Your cycle could not be loaded. Please refresh the page.', true);
      }
    }
    paintAll();
    show('start');
  }
  boot().catch(e => { console.error(e); show('start'); notice('Something went wrong loading Chazara. Please refresh.', true); });
})();
