/*
 * Chazara cycle page (new Chazara, built beside the old one; the old page is unchanged).
 * Screens: Start, Live, Session summary, My pesukim, Choose a pasuk.
 *
 * What he reviews (owner, 27 Dec 2026): the pesukim his teacher marked as learned in class (Choose pesukim on the class
 * report). His list fills itself; he never marks pesukim himself. In a live session he reads a pasuk aloud and presses Next:
 * that saves his place and counts the pasuk (CC.advance), so there is nothing to tick afterwards and the next session
 * starts where he stopped.
 *
 * Saved data:
 *   posukPractice/chazara/students/<student>/cycle   his place, counts and session log (see cycle-core.js). Written by the
 *                                                     boy's own page, under the rule that already lets him write his own
 *                                                     Chazara record. His teacher reads it (same rule) for the report.
 *   Points: never written here. The page reports one number per session (counted speaking seconds) to the Student
 *   Rewards server ("chazara-live-start" / "chazara-live-report"), which decides and pays the points: 3 per completed minute
 *   (owner, 27 Dec 2026). The page shows the rate the server sends (pointsPerMinute), so it always matches what is paid.
 * Sound never leaves the computer: the microphone feeds only the Chayus Meter's local sound detection.
 * Live mic status (live-status.js): while a session runs, a tiny 'mic hears him / quiet / paused' entry lets his teacher's
 * class roster show who is reviewing aloud right now. No sound, no samples; removed when the session ends.
 */
(function () {
  'use strict';
  const CC = window.ChazaraCycle, TXT = window.ChazaraPesukimText, METER = window.ChayusMeter, LS = window.ChazaraLiveStatus;
  const $ = id => document.getElementById(id);
  const SCREENS = ['loading', 'signedOut', 'start', 'live', 'after', 'pesukim', 'choose'];
  const REPORT_EVERY_MS = 15000;
  const POINTS_PER_MINUTE = 3;   // until the server says otherwise (its pointsPerMinute); teacher preview uses this
  const state = {
    sid: '', name: '', preview: false, db: null, full: CC.normalize(null), cycle: CC.normalize(null), minutes: 5, extraKey: null,
    mic: null, live: null, lastSession: null, choice: null, classId: '', livePub: null, wake: null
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
  // Where the page is seen. Normally the window. While a site line takes a strip along the bottom edge ("your teacher can
  // see your screen", "You are showing the class", the permanent notice), <body> gets a fixed height and scrolls by itself:
  // then the room is the body's own height, its scroll is body.scrollTop, and body.offsetHeight no longer says where the
  // page ends (it is always the fixed height), so the end is measured from the body's own children.
  function pageView() {
    const b = document.body;
    const own = getComputedStyle(document.documentElement).overflowY === 'hidden' && /(auto|scroll)/.test(getComputedStyle(b).overflowY);
    if (!own) return { key: 'w' + window.innerHeight, top: -window.scrollY, height: window.innerHeight, end: () => b.offsetHeight - window.scrollY };
    const br = b.getBoundingClientRect(), cs = getComputedStyle(b);
    return {
      key: 'b' + b.clientHeight + 'x' + window.innerHeight,
      top: br.top + b.clientTop - b.scrollTop,      // where the page's content starts, in window terms
      height: b.clientHeight,
      end: () => {                                  // where the page's content really ends, in window terms
        let end = br.top + b.clientTop + parseFloat(cs.paddingTop || 0);
        for (const c of b.children) {
          const pos = getComputedStyle(c).position;
          if (pos === 'fixed' || pos === 'absolute' || !c.getClientRects().length) continue;
          end = Math.max(end, c.getBoundingClientRect().bottom + parseFloat(getComputedStyle(c).marginBottom || 0));
        }
        return end + parseFloat(cs.paddingBottom || 0);
      }
    };
  }
  let fittedFor = '';
  function fitScreen() {
    // Room left = the height the page is seen in - where the box starts - everything the page keeps below it (its own
    // padding and the space the site reserves for its floating buttons). Measured with the box small, so the page's
    // natural height shows.
    const view = pageView();
    fittedFor = view.key;
    const fit = (el, min, prop) => {
      if (!el || el.offsetParent === null) return;
      el.style[prop] = min + 'px';
      if (prop === 'maxHeight') el.style.height = min + 'px';
      const r = el.getBoundingClientRect(), top = r.top - view.top, below = view.end() - r.bottom;
      const room = Math.max(min, Math.floor(view.height - top - below - 2));
      el.style.height = prop === 'maxHeight' ? '' : room + 'px';
      el.style[prop] = room + 'px';
    };
    document.querySelectorAll('.card.tall').forEach(card => fit(card, 380, 'height'));
    fit($('reviewList'), 110, 'maxHeight');
    // 120, not 150: at 1366x768 the live screen has about 154px for its list, so 150 left no room for a 20-26px strip below.
    fit($('liveMany'), 120, 'maxHeight');
    fit($('liveRead'), 120, 'maxHeight');
    fit($('finishGrid'), 110, 'maxHeight');
  }
  window.addEventListener('resize', () => fitScreen());
  // A strip coming or going changes the body's height without any window resize: fit again then. Only when the room
  // itself changed (not for the body growing or shrinking with its own content), so fitting never starts itself again.
  if (typeof ResizeObserver === 'function') {
    let queued = false;
    new ResizeObserver(() => {
      if (queued || pageView().key === fittedFor) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; fitScreen(); });
    }).observe(document.body);
  }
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
    // Nothing to review cannot start a session. Nothing chosen yet by his teacher is said plainly (not an empty list).
    $('startBtn').hidden = !pos.size; $('emptyStart').hidden = !!pos.size;
    $('emptyStartText').textContent = state.choice ? 'Your teacher has not chosen any pesukim yet.' : 'Nothing to review yet. Your teacher will choose the pesukim you learned in class.';
    $('ownListNote').hidden = !!state.choice || !pos.size;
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
      paintMic('on', 'Mic is on ✓', state.preview ? 'Ready. Your voice stays on this computer.' : 'Ready. No sound is sent. While you review, your teacher can see whether the mic hears you.');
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
  // His list from his place, round once. An extra-practice pasuk comes first and ALSO stays in its own place in the list, so
  // going forward from it always reaches his place and moves it on.
  function viewKeys() {
    const keys = CC.fromPlace(state.cycle);
    return state.extraKey && keys.includes(state.extraKey) && keys[0] !== state.extraKey ? [state.extraKey].concat(keys) : keys;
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
      startedAt: Date.now(), counted: new Set(), reviewed: [], moved: 0, saving: Promise.resolve(),
      points: 0, ppm: POINTS_PER_MINUTE, serverOk: !state.preview, serverMessage: state.preview ? 'Teacher preview: no points are saved.' : '',
      capped: false, heardEver: false, reportBusy: false, reportAgain: false, lastReportAt: Date.now(), reportedMinute: 0, finished: false,
      startPromise: Promise.resolve(), usedRead: false
    };
    live.from = live.keys[0] || null;   // where he started: the first pasuk shown (for a hands-free "where did you finish")
    live.speak.mark(t0);
    live.voice = LS ? LS.voiceHold() : null;
    liveStatus('start');
    keepAwake(true);
    $('live').dataset.paused = '0';
    $('timerOf').textContent = 'of ' + CC.clock(minutes * 60);
    $('pauseBtn').textContent = '⏸ Pause';
    $('liveSeen').hidden = !!state.preview || !LS;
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
    // the last. Moving never ends the session and never touches the timer or points.
    const n = live.keys.length;
    live.index = ((Math.trunc(i) % n) + n) % n;
    const key = live.keys[live.index];
    live.viewed.add(key);
    $('liveRef').textContent = refFor(key) + (key === state.extraKey ? ' · extra practice' : '');
    fillHebrew($('liveHebrew'), key);
    $('prevPasuk').disabled = n < 2;
    $('nextPasuk').disabled = n < 2;
    $('liveMany').querySelectorAll('.mrow').forEach((row, r) => row.classList.toggle('cur', r === live.index));
    markedToTop(true);
  }
  // Many pesukim: the marked pasuk sits at the top of the box, whole (not cut off at the bottom). Again a moment later,
  // once the Hebrew of the rows above has filled in and moved it.
  function markedToTop(smooth) {
    const put = () => {
      const box = $('liveMany'), cur = box.querySelector('.mrow.cur');
      if (!cur || box.hidden) return;
      box.scrollTo({ top: box.scrollTop + cur.getBoundingClientRect().top - box.getBoundingClientRect().top - 6, behavior: smooth ? 'smooth' : 'auto' });
    };
    put(); setTimeout(put, 450);
  }
  // Next (owner, 27 Dec 2026): moving forward from a pasuk is his own review of it, with nothing more for him to decide. It
  // saves his place right away (the next session starts at the following pasuk) and counts the pasuk once this session.
  // Review progress is not points: no mic check here. Points come only from the time the mic heard (the server decides).
  function creditPasuk(key) {
    const live = state.live; if (!live || !key) return;
    const count = !live.counted.has(key);
    live.counted.add(key);
    live.saving = live.saving.then(async () => {
      let res = null;
      await changeCycle(cur => { res = CC.advance(cur, key, Date.now(), { count }); return res.cycle; });
      if (res && res.counted) live.reviewed.push(key);
      if (res && res.moved) live.moved += 1;
      if (res && res.newRound) notice('🎉 You finished your whole cycle! It starts again.');
      if (state.live === live) paintLiveCycle();
    }).catch(e => { console.error(e); notice('Your place could not be saved. Check the internet.', true); });
    return live.saving;
  }
  function nextPasuk() {
    const live = state.live; if (!live) return;
    creditPasuk(live.keys[live.index]);
    showPasuk(live.index + 1);
  }
  // One pasuk or Many pesukim (owner, 25 Dec 2026), or Hands-free (owner, 28 Dec 2026). Only what is shown changes: the
  // timer, mic and points go on as they were.
  const VIEWS = ['one', 'many', 'read'];
  state.view = (() => { try { const v = localStorage.getItem('chazaraCycle_view'); return VIEWS.includes(v) ? v : 'one'; } catch (_) { return 'one'; } })();
  const VIEW_HINT = {
    one: 'Read and translate this pasuk aloud, then press Next.',
    many: 'Read the marked pasuk aloud, then press Next.',
    read: 'Read aloud from your Chumash or from here. No need to press anything: your time is counted by itself.'
  };
  function setView(view) {
    state.view = VIEWS.includes(view) ? view : 'one';
    try { localStorage.setItem('chazaraCycle_view', state.view); } catch (_) {}
    const many = state.view === 'many', read = state.view === 'read', live = state.live;
    [['viewOne', state.view === 'one'], ['viewMany', many], ['viewRead', read]].forEach(([id, on]) => { $(id).classList.toggle('on', on); $(id).setAttribute('aria-pressed', on ? 'true' : 'false'); });
    $('live').dataset.view = state.view;
    $('liveHebrew').hidden = many || read;
    $('liveMany').hidden = !many;
    $('liveRead').hidden = !read;
    $('liveHint').textContent = VIEW_HINT[state.view];
    if (live && read) live.usedRead = true;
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
    if (read && live && live.readFor !== live.sessionId) { live.readFor = live.sessionId; fillReadText(live.keys); }
    // Many pesukim keeps one marked pasuk with Previous / Next, like One pasuk: only the marked one can count, never the
    // pesukim further down the box that he may not have read. Hands-free marks nothing and counts nothing.
    if (live) $('liveMany').querySelectorAll('.mrow').forEach((row, r) => row.classList.toggle('cur', r === live.index));
    paintLiveFoot();
    fitScreen();
    if (many) markedToTop(false);
  }
  // Hands-free text: his pesukim from his place, perek by perek like a Chumash page (the perek's name at each new perek, the
  // pasuk's letter before each pasuk). It only shows text: nothing here can count a pasuk or move his place.
  function fillReadText(keys) {
    const box = $('liveRead'); box.innerHTML = ''; box.scrollTop = 0;
    let perek = '';
    keys.forEach(key => {
      const p = CC.parseKey(key), id = p.sefer + '_' + p.perek;
      if (id !== perek) {
        perek = id;
        const h = document.createElement('span'); h.className = 'read-perek';
        h.textContent = (manySeforim(key) ? CC.seferInfo(p.sefer).hebrew + ' ' : '') + 'פרק ' + CC.hebNum(p.perek);
        box.appendChild(h);
      }
      const span = document.createElement('span'); span.className = 'read-pasuk'; span.dataset.key = key;
      const num = document.createElement('b'); num.className = 'read-num'; num.textContent = CC.hebNum(p.pasuk);
      const text = document.createElement('span'); text.textContent = '…';
      pasukText(key).then(t => { text.textContent = (t || '') + ' '; }).catch(() => { text.textContent = ' '; });
      span.append(num, text);
      box.appendChild(span);
    });
  }
  // The screen stays on while a session runs (a boy reading from his Chumash may not touch it for minutes; a screen that
  // goes dark would pause the session). Where the browser cannot, nothing changes.
  async function keepAwake(on) {
    try {
      if (on && !state.wake && navigator.wakeLock && !document.hidden) {
        state.wake = await navigator.wakeLock.request('screen');
        state.wake.addEventListener('release', () => { state.wake = null; });
      } else if (!on && state.wake) { const w = state.wake; state.wake = null; await w.release(); }
    } catch (_) { state.wake = null; }
  }
  $('viewOne').onclick = () => setView('one');
  $('viewMany').onclick = () => setView('many');
  $('viewRead').onclick = () => setView('read');
  $('prevPasuk').onclick = () => state.live && showPasuk(state.live.index - 1);
  $('nextPasuk').onclick = () => nextPasuk();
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
    liveStatus('on', live.voice ? live.voice.sample(at, view.voiceHeard) : view.voiceHeard);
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
  // His teacher's live roster: only for a signed-in boy (never a teacher preview), only while a session runs.
  function liveStatus(what, heard) {
    if (!LS || state.preview || !state.sid || !state.db) return;
    if (what === 'start') {
      if (state.livePub) state.livePub.stop();
      // His class from his sign-in (b3ClassId): the rules accept only that class. No class known: nothing is sent.
      const ws = (window.B3SiteSettings && window.B3SiteSettings.workspaceId) || 'b3-2026';
      const at = LS.livePath(ws, state.classId, state.sid);
      if (!at) return;
      state.livePub = LS.publisher(state.db, at);
      state.livePub.start('on');
    } else if (what === 'stop') { if (state.livePub) state.livePub.stop(); state.livePub = null; }
    else if (state.livePub) state.livePub.update(what, heard);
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
    $('liveFoot').textContent = live.serverMessage || (state.view === 'read' ? 'Your time and points are saved by themselves. When you finish, you can tap where you stopped.' : 'Each time you press Next, your place is saved.');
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
    liveStatus(why === 'nomic' ? 'nomic' : 'paused');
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
    if (live.voice) live.voice.reset();
    liveStatus('on', false);
    keepAwake(true);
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
    liveStatus('stop');
    keepAwake(false);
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
    // The pasuk on the screen at the end is not counted (he did not move on from it): it is where he starts next time.
    await live.saving;   // every Next is saved before the summary shows
    state.lastSession = { id: live.sessionId, startedAt: live.startedAt, minutes: live.minutes, elapsed: live.elapsedMs / 1000, counted: seconds, points: live.serverOk ? live.points : (state.preview ? Math.floor(seconds / 60) * live.ppm : live.points), ppm: live.ppm, serverOk: live.serverOk, heard: live.heardEver || seconds > 0, message: live.serverMessage, reviewed: live.reviewed.slice(), moved: live.moved, timeUp: why === 'time', usedRead: live.usedRead || state.view === 'read', from: live.from };
    $('finishBtn').disabled = false;
    state.live = null;
    await saveSessionLog();
    openAfter();
  }
  // One line per session in his record, for his teacher: when, how long, and the pesukim he went through.
  async function saveSessionLog() {
    const s = state.lastSession; if (!s) return;
    const row = { at: s.startedAt, end: Date.now(), secs: s.elapsed, heard: s.counted, minutes: s.minutes, keys: s.reviewed };
    if (s.usedRead) row.hf = true;
    try { await changeCycle(cur => CC.recordSession(cur, s.id, row)); } catch (e) { console.warn('Session log not saved', e); }
  }

  // ---------- After: session summary ----------
  // Owner, 27 Dec 2026: nothing to tick. Every pasuk he moved on from with Next is already saved; the summary shows them,
  // where he starts next time, and one optional tap for the pasuk he was reading when he finished.
  function openAfter() {
    const s = state.lastSession;
    openAfterTop();
    $('sumTime').textContent = CC.clock(s.elapsed);
    const heard = s.heard;
    $('sumSound').classList.toggle('none', !heard);
    $('sumSoundText').textContent = heard ? 'Sound detected' : 'No sound detected';
    $('sumPoints').textContent = plural(s.points, 'point', 'points') + ' earned';
    $('sumNote').textContent = state.preview ? 'Teacher preview: no points are saved.' : s.serverOk ? '(' + plural(s.ppm || POINTS_PER_MINUTE, 'point', 'points') + ' per completed minute)' : (s.message || 'Points could not be saved this time.');
    paintReviewed();
    paintFinish();
    show('after');
    if (s.timeUp) notice('⏰ Time is up. Great Chazara!');
  }
  // His cycle card on the summary (also repainted after he says where he finished).
  function openAfterTop() {
    const pos = CC.position(state.cycle);
    $('afterPlace').textContent = pos.done + ' of ' + plural(pos.size, 'pasuk', 'pesukim') + ' this round';
    $('afterBar').style.width = (pos.size ? Math.round(pos.done / pos.size * 100) : 0) + '%';
    $('afterNext').textContent = 'Next time you start at ' + (pos.next ? refFor(pos.next) : '—');
  }
  function paintReviewed() {
    const s = state.lastSession, list = $('reviewList'), keys = s.reviewed;
    $('reviewedTitle').textContent = keys.length ? '📖 You went through ' + plural(keys.length, 'pasuk', 'pesukim') : '📖 No pesukim saved this time';
    list.innerHTML = '';
    if (!keys.length) {
      const d = document.createElement('div'); d.className = 'empty';
      d.textContent = 'A pasuk is saved when you press Next to move on from it. Your review time is still saved.';
      list.appendChild(d);
    } else {
      const wrap = document.createElement('div'); wrap.className = 'done-chips';
      keys.forEach(k => { const c = document.createElement('span'); c.className = 'done-chip'; c.lang = 'he'; c.dir = 'rtl'; c.textContent = CC.hebRef(k, manySeforim(k)); wrap.appendChild(c); });
      list.appendChild(wrap);
    }
  }
  $('afterDone').onclick = () => { state.extraKey = null; paintAll(); show('start'); };
  $('finishDone').onclick = () => $('afterDone').onclick();
  // ---------- Hands-free: where did you finish? (optional) ----------
  // Owner, 28 Dec 2026: after a hands-free session he MAY tap the last pasuk he read (the perakim his teacher opened, then
  // the pasuk, with its first words to find it). He confirms, and only then is his place saved: the next session starts at
  // the pasuk after it. Nothing is guessed: no tap, no change. It is his own report, so it is saved as self-reported (on
  // this session's row) and never counted as pesukim moved through. Skip or Done changes nothing: his time and points
  // were already saved when the session ended.
  function paintFinish() {
    const s = state.lastSession, keys = CC.sortedKeys(state.cycle);
    const ask = !!(s && s.usedRead && keys.length);
    $('finishCard').hidden = !ask;
    // A hands-free session with no Next pressed has nothing for the "You went through" card: only the question shows.
    $('reviewedCard').hidden = ask && !s.reviewed.length;
    // Exactly one Done on the screen: this card's when the card below is hidden.
    $('finishDoneRow').hidden = !$('reviewedCard').hidden;
    if (!ask) return;
    $('finishSaved').hidden = !s.self; $('finishGrid').hidden = !!s.self || !!s.skipped; $('finishHint').hidden = !!s.self || !!s.skipped;
    $('finishSkip').hidden = !!s.self || !!s.skipped;
    if (s.self) $('finishSavedText').textContent = '✔ You finished at ' + refFor(s.self.to) + '. Next time you start at ' + refFor(CC.position(state.cycle).next) + '.';
    if (s.skipped && !s.self) { $('finishSaved').hidden = false; $('finishSavedText').textContent = 'Skipped. Your place stays at ' + refFor(CC.position(state.cycle).next) + '.'; }
    if (!s.self && !s.skipped) pasukGrid($('finishGrid'), keys, { preferKey: s.from, here: s.from && keys.includes(s.from) ? s.from : null, hereTag: 'You started here', onPick: key => pickFinish(key) });
    fitScreen();
  }
  async function pickFinish(key) {
    const s = state.lastSession; if (!s || s.finishBusy) return;
    const keys = CC.sortedKeys(state.cycle);
    const preview = CC.finishAt(state.cycle, s.from, key, Date.now(), s.roundBefore);
    if (!preview.saved) return;
    const n = preview.range.length;
    const what = n > 1 && s.from && keys.includes(s.from) ? ' That is ' + plural(n, 'pasuk', 'pesukim') + ' from ' + refFor(s.from) + '.' : '';
    if (!(await confirmBox('You finished at ' + refFor(key) + '?' + what + ' Next time you start at ' + refFor(preview.next) + '.'))) return;
    s.finishBusy = true;
    if (s.roundBefore == null) s.roundBefore = state.cycle.round;
    const self = { to: key, n };
    if (s.from && keys.includes(s.from)) self.from = s.from;
    try {
      await changeCycle(cur => {
        const r = CC.finishAt(cur, s.from, key, Date.now(), s.roundBefore);
        return CC.noteSelfFinish(r.cycle, s.id, self);
      });
      s.self = self; s.skipped = false;
      if (preview.newRound) notice('🎉 You finished your whole cycle! It starts again.');
    } catch (e) { console.error(e); notice('Your place could not be saved. Check the internet and try again.', true); }
    s.finishBusy = false;
    openAfterTop(); paintFinish();
  }
  $('finishSkip').onclick = () => { if (state.lastSession) { state.lastSession.skipped = true; paintFinish(); } };
  $('finishChange').onclick = () => { const s = state.lastSession; if (!s) return; s.self = null; s.skipped = false; paintFinish(); };
  // ---------- The tap grid ----------
  // Picking a pasuk (owner, 22 Dec 2026): no long lists or drop-downs. Perek buttons on top (only perakim that have pesukim
  // here, so only the ones his teacher opened), then one big box per pasuk with its number and first words. One tap picks it.
  // multi: each tap ticks or unticks a box (Which pesukim did you review?). Returns picked() for the ticked keys.
  function pasukGrid(box, keys, opts) {
    const { multi = false, preferKey = null, here = null, hereTag = 'You are here', extraKey = null, onPick = null, mark = null } = opts || {};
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
        const tag = key === here ? hereTag : key === extraKey ? 'extra practice' : '';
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
  // Owner, 27 Dec 2026: what he reviews, to look at; nothing to tick. His teacher's choice fills it (only the perakim and
  // pesukim the class learned). One button per perek on top; it opens on the perek his class is learning now.
  // "In review" never means he knows it: each pasuk shows how many times he went through it, and where he will start.
  let pickThisVisit = null;
  function myPerakim() {
    const out = [];
    CC.sortedKeys(state.cycle).forEach(k => { const p = CC.parseKey(k), id = p.sefer + '_' + p.perek; if (!out.some(x => x.id === id)) out.push({ id, sefer: p.sefer, perek: p.perek }); });
    return out;
  }
  function savedPick(perakim) {
    const has = pick => pick && perakim.find(x => x.sefer === pick.sefer && x.perek === Number(pick.perek));
    const now = CC.classPerek(state.choice), next = CC.position(state.cycle).nextRef;
    return has(pickThisVisit) || has(now) || has(next) || perakim[0] || null;
  }
  function fillPerakim(pick) {
    const perakim = myPerakim(), chips = $('perekChips'), many = new Set(perakim.map(x => x.sefer)).size > 1;
    pick = perakim.find(x => pick && x.sefer === pick.sefer && x.perek === Number(pick.perek)) || savedPick(perakim);
    state.myPick = pick;
    chips.innerHTML = ''; chips.hidden = !perakim.length;
    perakim.forEach(x => {
      const on = !!pick && x.id === pick.id;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'perek-tab' + (on ? ' on' : '');
      b.lang = 'he'; b.dir = 'rtl'; b.dataset.perek = x.id;
      b.textContent = (many || perakim.length < 5 ? CC.seferInfo(x.sefer).hebrew + ' ' : '') + 'פרק ' + CC.hebNum(x.perek);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.onclick = () => { if (on) return; pickThisVisit = x; fillPerakim(x); loadPesukimList(); };
      chips.appendChild(b);
    });
    $('teacherChoice').textContent = state.choice ? 'Your teacher chose the pesukim you learned in class: ' + '\u2068' + CC.taughtLabel(state.choice) + '\u2069'
      : 'Your teacher has not chosen the pesukim yet. These are the pesukim already in your list.';
  }
  // Teacher changed what the class learned while the page is open: show it right away.
  function choiceChanged() {
    setFull(state.full);
    if (!state.live) paintAll();
    if (!$('pesukim').hidden) { fillPerakim(state.myPick); loadPesukimList(); }
  }
  function openPesukim() { fillPerakim(null); show('pesukim'); loadPesukimList(); }
  $('pesukimDone').onclick = () => { paintAll(); show('start'); };
  let listToken = 0;
  async function loadPesukimList() {
    const pick = state.myPick, token = ++listToken, list = $('pesukimList');
    if (!pick) {
      list.innerHTML = '<div class="empty">' + (state.choice ? 'Your teacher has not chosen any pesukim yet.' : 'Nothing to review yet. Your teacher will choose the pesukim you learned in class.') + '</div>';
      paintMine(); return;
    }
    list.innerHTML = '<div class="empty">Loading the pesukim…</div>';
    let pesukim;
    try { pesukim = await TXT.loadPerek(pick.sefer, pick.perek); }
    catch (e) { if (token === listToken) list.innerHTML = '<div class="empty">The pesukim could not be loaded. Check the internet and try again.</div>'; return; }
    if (token !== listToken) return;
    list.innerHTML = '';
    const mine = new Set(CC.sortedKeys(state.cycle));
    pesukim.forEach((text, i) => {
      const key = CC.keyOf(pick.sefer, pick.perek, i + 1);
      if (!mine.has(key)) return;   // only the pesukim he reviews
      const row = document.createElement('div'); row.className = 'prow'; row.dataset.key = key;
      const tag = document.createElement('span'); tag.className = 'here-tag off'; tag.textContent = '▶ You start here';
      const heb = document.createElement('p'); heb.className = 'hebrew'; heb.lang = 'he'; heb.dir = 'rtl'; heb.textContent = text;
      // Like a chumash: the pasuk's number in Hebrew letters, big, on the right just before the pasuk.
      const num = document.createElement('span'); num.className = 'pnum'; num.lang = 'he'; num.dir = 'rtl';
      const big = document.createElement('b'); big.textContent = CC.hebNum(i + 1);
      const times = document.createElement('span'); times.className = 'times'; times.lang = 'en'; times.dir = 'ltr'; times.hidden = true;
      num.append(big, times);
      row.append(tag, heb, num);
      list.appendChild(row);
    });
    paintMine();
  }
  function paintMine() {
    const next = CC.position(state.cycle).next;
    $('pesukimList').querySelectorAll('.prow').forEach(row => {
      // How many times he went through this pasuk ("×7").
      const times = CC.reviewCount(state.cycle, row.dataset.key), badge = row.querySelector('.times');
      badge.hidden = !times; badge.textContent = times ? '×' + times : '';
      badge.title = 'Reviewed ' + times + (times === 1 ? ' time' : ' times');
      row.querySelector('.here-tag').classList.toggle('off', row.dataset.key !== next);   // invisible, but keeps its column
      row.classList.toggle('here', row.dataset.key === next);
    });
    const size = CC.position(state.cycle).size;
    $('cycleCount').textContent = '📘 ' + plural(size, 'pasuk', 'pesukim') + ' to review';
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
  function paintAll() { paintStats(); paintCycleBox(); paintMinutes(); if (!$('pesukim').hidden) paintMine(); }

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
    if (!state.preview) window.__B3_PAGE_AS_BOY__=true;
    if (!state.preview) { const u = firebase.auth().currentUser; if (u) u.getIdTokenResult().then(t => { state.classId = String((t && t.claims && t.claims.b3ClassId) || ''); }).catch(() => {}); } // read by game-gate.js: a teacher found out only now gets the page again, as a teacher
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
