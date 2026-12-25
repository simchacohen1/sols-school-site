/* Follow Teacher student listener — no screen capture, no remote control. */
(function(root) {
  'use strict';
  if (root.FTTFollowStudent) return;
  const C = root.FTTFollowTeacherCore;
  if (!C) return;

  let active = null, generation = 0, checking = false, rerunRequested = false;
  const appliedKey = 'fttFollowTeacherLastApplied';
  let banner = null;
  let policySignature = '';
  function policyChanged(run) {
    const state=run?.state;
    const signature=state && C.fresh(state, nowOf(run))
      ? [state.revision,state.mode,state.destination,state.subdestination || ''].join(':') : '';
    if (signature !== policySignature) { policySignature=signature;
      window.dispatchEvent(new CustomEvent('ftt:follow-policy-changed')); }
  }
  function activityPolicy(tool) {
    const run=active, state=run?.state;
    if (!run || run.permittedState !== state || state?.destination !== tool ||
        state.mode !== C.MODES.LOCKED || !C.fresh(state, nowOf(run)) ||
        root.firebase?.auth?.().currentUser?.uid !== run.uid ||
        sessionStorage.getItem('b3Games_studentId') !== run.studentId ||
        sessionStorage.getItem('b3Games_studentClass') !== run.classId) return null;
    const decision=C.decide(state,{studentAuthorized:true,workspaceId:run.workspaceId,
      classId:run.classId,studentId:run.studentId,allowedTools:{[tool]:true},
      currentUrl:location.href,now:nowOf(run)});
    if(decision.reason !== 'teacher-locked')return null;
    return {destination:tool, subdestination:state.subdestination || '', revision:state.revision};
  }
  function currentSection(tool) {return root.FTTFollowActivities?.[tool]?.currentSection?.();}
  async function allowsLockedActivity(tool) {
    const run = active, state = run?.state;
    if (!run || !state || state.destination !== tool || !Object.prototype.hasOwnProperty.call(C.DESTINATIONS, tool) ||
        !C.fresh(state, nowOf(run)) ||
        ![C.MODES.FREE, C.MODES.LOCKED].includes(state.mode)) return false;
    if (!(await permitted(run, tool)) || active !== run || run.state !== state ||
        !C.fresh(state, nowOf(run))) return false;
    const decision = C.decide(state, {studentAuthorized:true,workspaceId:run.workspaceId,
      classId:run.classId,studentId:run.studentId,allowedTools:{[tool]:true},
      currentUrl:location.href,currentSection:currentSection(tool),now:nowOf(run)});
    if (decision.action !== 'stay') return false;
    // The current selected activity remains available through reloads until
    // Unlock, a new destination, revoked permission, or session expiry.
    return true;
  }

  function notice(message, locked) {
    if (!document.body) return;
    if (!message) { if (banner) banner.remove(); banner = null; return; }
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'fttFollowTeacherNotice';
      banner.setAttribute('role', 'status');
      banner.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:2147483500;max-width:min(620px,calc(100% - 20px));background:#fff7df;color:#593b03;border:2px solid #eab308;border-radius:12px;box-shadow:0 8px 28px #0003;padding:12px 20px;font:700 15px system-ui;text-align:center';
      document.body.appendChild(banner);
    }
    banner.textContent = message;
    banner.dataset.locked = locked ? 'true' : 'false';
  }

  // ---- A drop must not lift a Follow me lock, and a failed listener must come back by itself -------------------------------------
  // While the connection is down (or the live listener has failed) the teacher's last broadcast cannot be refreshed, so its
  // 90-second heartbeat would run out and the lock would lift quietly. Instead the clock is held at the moment the problem began
  // (for at most 10 minutes, and the teacher's own lease still ends it). The moment the connection or the listener works again the
  // current broadcast arrives and decides: a teacher who stopped meanwhile releases the boy at once.
  const HOLD_MS = 10 * 60 * 1000;
  const retryMs = () => Number(root.B3FollowRetryMs) || 3000;
  function nowOf(run) {
    const t = Date.now() + (run.serverOffset || 0);
    return run.holdSince && Date.now() - run.holdSince < HOLD_MS ? run.holdNow : t;
  }
  function setHold(run, reason, on) {
    run.holdReasons = run.holdReasons || {};
    const was = Object.values(run.holdReasons).some(Boolean);
    run.holdReasons[reason] = !!on;
    const now = Object.values(run.holdReasons).some(Boolean);
    if (now && !was) { run.holdSince = Date.now(); run.holdNow = Date.now() + (run.serverOffset || 0); }
    if (!now && was) { run.holdSince = 0; run.holdNow = 0; void evaluate(); }
  }
  function scheduleReattach(run) {
    if (run.reattachTimer) return;
    run.reattachTimer = setTimeout(() => {
      run.reattachTimer = null;
      if (active !== run) return;
      try { run.ref.off('value', run.handler); } catch (_) { /* already detached */ }
      attach(run);
    }, retryMs());
  }
  function scheduleRecheck(run) {
    if (run.recheckTimer) return;
    run.recheckTimer = setTimeout(() => { run.recheckTimer = null; if (active === run) void evaluate(); }, retryMs());
  }
  function attach(run) {
    run.ref.on('value', run.handler, e => {
      if (active !== run) return;
      console.warn('Follow Teacher unavailable; trying again', e);
      setHold(run, 'listener', true);
      scheduleReattach(run);
    });
  }

  function stop() {
    generation++;
    if (active) {
      active.ref.off('value', active.handler);
      clearInterval(active.timer);
      clearTimeout(active.redirectTimer);
      clearTimeout(active.reattachTimer);
      clearTimeout(active.recheckTimer);
      if (active.offsetRef) active.offsetRef.off('value', active.offsetHandler);
      if (active.connRef) active.connRef.off('value', active.connHandler);
      active = null;
    }
    notice(''); policyChanged(null);
  }

  async function permitted(session, destination) {
    if (!session || !active || !Object.prototype.hasOwnProperty.call(C.DESTINATIONS, destination)) return false;
    const {db, studentId, classId, workspaceId} = session;
    const auth = root.firebase?.auth?.();
    const user = auth?.currentUser;
    if (!user) return false;
    const token = await user.getIdTokenResult();
    if (token.claims.b3StudentRole !== 'student' ||
        token.claims.b3StudentId !== studentId ||
        token.claims.b3ClassId !== classId) return false;
    if (sessionStorage.getItem('b3Games_studentId') !== studentId ||
        sessionStorage.getItem('b3Games_studentClass') !== classId) return false;

    const classRoot = 'b3Games/workspaces/' + workspaceId + '/classes/' + classId;
    const [member, profile, enabled, access, globalSettings] = await Promise.all([
      db.ref(classRoot + '/members/' + studentId).once('value'),
      db.ref('b3Games/students/' + studentId + '/profile/active').once('value'),
      db.ref(classRoot + '/toolGrants/' + destination).once('value'),
      db.ref(classRoot + '/active').once('value'),
      db.ref('b3Games/siteSettings').once('value')
    ]);
    // A class record with no `active` flag (live ET/WT) is active; only an explicit false blocks.
    if (access.val() === false ||
        !member.exists() || member.child('active').val() === false ||
        profile.val() === false || member.child('toolAccess/' + destination).val() === false) return false;
    if (!['et', 'wt'].includes(classId) && enabled.val() !== true) return false;
    const site = globalSettings.val() || {};
    if (site.games?.[destination] === false || site.classGames?.[classId]?.[destination] === false) return false;
    return auth.currentUser?.uid === user.uid && user.uid === session.uid;
  }

  async function evaluate() {
    const run = active;
    if (!run) return;
    if (checking) { rerunRequested = true; return; }
    checking = true;
    try {
      const state = run.state;
      policyChanged(run);
      if (!state || !C.fresh(state, nowOf(run)) ||
          state.mode === C.MODES.INDEPENDENT) {
        notice('');
        clearTimeout(run.redirectTimer);
        return;
      }
      if (!(await permitted(run, state.destination))) {
        run.permittedState=null;
        window.dispatchEvent(new CustomEvent('ftt:follow-activity-changed'));
        notice(''); clearTimeout(run.redirectTimer); return;
      }
      if (active !== run || run.state !== state) return;
      if (run.permittedState !== state) {
        run.permittedState=state;
        window.dispatchEvent(new CustomEvent('ftt:follow-activity-changed'));
      }
      const lastAppliedKey = sessionStorage.getItem(appliedKey) || '';
      const decision = C.decide(state, {
        studentAuthorized: true, workspaceId: run.workspaceId,
        classId: run.classId, studentId: run.studentId,
        currentUrl: location.href, currentSection:currentSection(state.destination), allowedTools: {[state.destination]: true},
        lastAppliedKey, now: nowOf(run)
      });
      if (decision.action === 'none') { notice(''); clearTimeout(run.redirectTimer); return; }
      if (decision.action === 'stay') {
        clearTimeout(run.redirectTimer);
        if (decision.mode === C.MODES.FREE) sessionStorage.setItem(appliedKey, decision.applyKey);
        notice(decision.mode === C.MODES.LOCKED ? 'Following your teacher · ' + C.DESTINATIONS[state.destination].label : '');
        return;
      }
      if (decision.action === 'navigate') {
        const timerKey = decision.applyKey + ':' + decision.mode;
        if (run.pendingKey === timerKey && run.redirectTimer) return;
        clearTimeout(run.redirectTimer);
        run.pendingKey = timerKey;
        notice('Your teacher is bringing the class to ' + C.DESTINATIONS[state.destination].label + '. Save your work now.', decision.mode === C.MODES.LOCKED);
        run.redirectTimer = setTimeout(async () => {
          run.redirectTimer = null;
          if (active !== run || !C.fresh(run.state, nowOf(run)) ||
              run.state.revision !== state.revision) return;
          if (!(await permitted(run, state.destination)) || active !== run ||
              run.state !== state || !C.fresh(state, nowOf(run))) {notice(''); return;}
          // Chazara's recording panel persists through upload and point-save.
          // Never tear down an active recording or pending save. Other activities
          // can use data-ftt-unsaved="true" or veto the event below.
          const busy = root.B3UnsavedWork?.recording?.() || document.querySelector?.('.record-bar.recording, .rec-panel, [data-ftt-unsaved="true"], [data-follow-unsaved="true"]');
          if (busy) {
            notice('Finish recording and saving your work before following the teacher.', true);
            return;
          }
          // Activities may cancel this event to finish saving current work.
          const leaving = new CustomEvent('ftt:before-follow-navigation', {
            cancelable: true, detail: {destination: decision.destination, mode: decision.mode}
          });
          if (!window.dispatchEvent(leaving)) {
            notice('Finish saving your work before following the teacher.', true);
            return;
          }
          if (decision.mode === C.MODES.FREE) {
            sessionStorage.setItem(appliedKey, decision.applyKey);
          }
          const adapter=root.FTTFollowActivities?.[state.destination];
          if (state.subdestination && C.canonicalPath(location.href) === C.canonicalPath(decision.destination) &&
              adapter?.applySection?.(state.subdestination)) {
            window.dispatchEvent(new CustomEvent('ftt:follow-policy-changed'));
            return;
          }
          location.assign(new URL(decision.destination, location.origin).href);
        }, 3500);
      }
    } catch (e) {
      // A lost Firebase/auth connection never grants permission or starts a redirect (a redirect that is waiting still re-checks
      // permission before it goes). It also must not LIFT a lock the boy was already verified for: what was true stays true, and the
      // check is tried again in a few seconds.
      console.warn('Follow Teacher could not check student access; trying again', e);
      if (run && active === run) {
        // A new heartbeat of the SAME command (same revision, destination, mode and section) keeps the permission that was already verified.
        const now = run.state, before = run.permittedState;
        if (now && before && before !== now && before.revision === now.revision && before.destination === now.destination &&
            before.mode === now.mode && (before.subdestination || '') === (now.subdestination || '')) run.permittedState = now;
        scheduleRecheck(run);
      }
    } finally {
      checking = false;
      if (rerunRequested) {
        rerunRequested = false;
        Promise.resolve().then(() => evaluate());
      }
    }
  }

  async function start({workspaceId, classId, studentId}) {
    // Never redirect a teacher preview, embedded lesson, or another iframe.
    if (window.top !== window) return;
    if (![workspaceId,classId,studentId].every(C.validId)) {stop(); return;}
    const auth = root.firebase?.auth?.();
    if (!auth?.currentUser) {stop(); return;}
    const user = auth.currentUser, claims = (await user.getIdTokenResult()).claims;
    if (claims.b3StudentRole !== 'student' || claims.b3StudentId !== studentId ||
        claims.b3ClassId !== classId) {stop();return;}
    if (active && active.classId === classId && active.studentId === studentId &&
        active.workspaceId === workspaceId && active.uid === user.uid) return;
    stop();
    const db = root.firebase.database(), ref = db.ref('b3Games/workspaces/' +
      workspaceId + '/classes/' + classId + '/access/followTeacher');
    const run = {uid:user.uid,db,ref,workspaceId,classId,studentId,
      state:null,redirectTimer:null,pendingKey:''};
    active = run;
    run.offsetRef = db.ref('.info/serverTimeOffset');
    run.offsetHandler = snap => {
      run.serverOffset = Number(snap.val()) || 0;
      void evaluate();
    };
    run.offsetRef.on('value', run.offsetHandler);
    const serial = ++generation;
    run.connRef = db.ref('.info/connected');
    run.connHandler = snap => setHold(run, 'offline', snap.val() === false && !!run.state);
    run.connRef.on('value', run.connHandler);
    run.handler = snapshot => {
      if (active !== run || serial !== generation) return;
      setHold(run, 'listener', false);   // the live listener works (again)
      run.state = snapshot.val();
      clearTimeout(run.redirectTimer); run.redirectTimer=null;
      policyChanged(run);
      if (!run.state || run.state.mode === C.MODES.INDEPENDENT) notice('');
      void evaluate();
    };
    attach(run);
    run.timer = setInterval(() => {
      if (auth.currentUser?.uid !== user.uid ||
          sessionStorage.getItem('b3Games_studentId') !== studentId ||
          sessionStorage.getItem('b3Games_studentClass') !== classId) {stop(); return;}
      // Fallback: read the broadcast again every 15 seconds in case the live listener is silent (it only acts if something changed).
      run.ref.once('value').then(snap => {
        if (active !== run || serial !== generation) return;
        if (JSON.stringify(snap.val()) !== JSON.stringify(run.state)) run.handler(snap);
        else if (run.holdReasons?.listener) setHold(run, 'listener', false);
      }, () => { /* still cannot read: the next round tries again */ });
      if (run.holdReasons?.listener) scheduleReattach(run);
      void evaluate();
    }, 15000);
  }

  root.FTTFollowStudent = Object.freeze({start,stop,allowsLockedActivity,activityPolicy});
  window.addEventListener('pagehide', stop);
})(window);
