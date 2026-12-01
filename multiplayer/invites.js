/*
 * Arcade invitations, on every student page.
 *  - Tells the server "I'm here" about once a minute, so classmates can see who is online.
 *  - Listens for game invitations sent to this student and shows an Accept / Decline pop-up.
 *  - Accept opens the student straight into the game (the sender is already waiting in it).
 * Started by student-lock.js once the student is known. Nothing is shown while the Arcade is locked for the student.
 */
(function (root) {
  'use strict';
  if (root.FTTArcadeInvites) return;
  var PING_MS = 60000, WS_DEFAULT = 'b3-2026';
  var run = null, card = null, shownKey = '', dismissed = {};

  function workspaceId() { try { return sessionStorage.getItem('b3Games_workspaceId') || WS_DEFAULT; } catch (e) { return WS_DEFAULT; } }
  function call(data) {
    var fb = root.firebase, app = fb && fb.app && fb.app();
    if (typeof fb.functions === 'function') return fb.app().functions('us-central1').httpsCallable('multiplayerGameAction')(data).then(function (r) { return r.data; });
    return fb.auth().currentUser.getIdToken().then(function (token) {
      return fetch('https://us-central1-' + app.options.projectId + '.cloudfunctions.net/multiplayerGameAction', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ data: data })
      }).then(function (res) { return res.json(); }).then(function (body) {
        if (body && body.error) throw Object.assign(new Error(body.error.message || 'Request failed'), { code: body.error.status });
        return body && body.result;
      });
    });
  }
  function busy() { return document.querySelector && document.querySelector('.record-bar.recording, .rec-panel, [data-ftt-unsaved="true"], [data-follow-unsaved="true"]'); }

  function removeCard() { if (card) { card.remove(); card = null; } shownKey = ''; }
  function now() { return Date.now() + (run ? run.offset : 0); }

  function makeButton(label, background, color) {
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.style.cssText = 'flex:1;border:0;border-radius:12px;padding:11px 10px;font:800 16px system-ui,sans-serif;cursor:pointer;background:' + background + ';color:' + color;
    return b;
  }

  function showInvite(key, invite) {
    if (shownKey === key && card) return;
    removeCard(); shownKey = key;
    card = document.createElement('div');
    card.id = 'fttArcadeInvite'; card.setAttribute('role', 'alertdialog'); card.setAttribute('aria-live', 'assertive');
    card.setAttribute('aria-label', 'Game invitation');
    card.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147483000;width:min(340px,calc(100vw - 28px));background:#fff;color:#0f2447;' +
      'border:3px solid #2f6fed;border-radius:18px;box-shadow:0 14px 40px #0004;padding:16px;font-family:system-ui,Segoe UI,Arial,sans-serif;text-align:center';
    var title = document.createElement('div'); title.style.cssText = 'font-size:34px;line-height:1'; title.textContent = '🎮';
    var text = document.createElement('div'); text.style.cssText = 'font-weight:800;font-size:18px;margin:6px 0 2px';
    text.textContent = invite.fromName + ' invited you to play';
    var game = document.createElement('div'); game.style.cssText = 'font-weight:700;font-size:16px;color:#2f6fed;margin-bottom:12px'; game.textContent = invite.gameName;
    var msg = document.createElement('div'); msg.style.cssText = 'min-height:18px;font-size:13px;color:#b42318;margin-bottom:8px'; msg.setAttribute('role', 'status');
    var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:10px';
    var accept = makeButton('Accept', '#16a34a', '#fff'), decline = makeButton('Decline', '#e5e7eb', '#1f2937');
    row.append(accept, decline);
    card.append(title, text, game, msg, row);
    document.body.appendChild(card);
    accept.addEventListener('click', function () {
      if (busy()) { msg.textContent = 'Finish saving your work first, then tap Accept.'; return; }
      accept.disabled = decline.disabled = true; msg.textContent = '';
      call({ action: 'respond-invite', workspaceId: run.workspaceId, classId: run.classId, fromStudentId: invite.fromId, accept: true }).then(function (result) {
        var url = new URL('multiplayer/game.html', run.base);
        url.searchParams.set('game', result.gameKey); url.searchParams.set('b3Multiplayer', 'join'); url.searchParams.set('b3MultiplayerRoom', result.roomCode);
        url.searchParams.set('workspaceId', run.workspaceId); url.searchParams.set('classId', run.classId); url.searchParams.set('class', run.classId);
        location.assign(url.href);
      }).catch(function (error) {
        accept.disabled = decline.disabled = false;
        msg.textContent = /locked/i.test(error && error.message) ? 'Games are locked right now.' : 'That invitation is no longer available.';
      });
    });
    decline.addEventListener('click', function () {
      dismissed[key] = true; accept.disabled = decline.disabled = true;
      call({ action: 'respond-invite', workspaceId: run.workspaceId, classId: run.classId, fromStudentId: invite.fromId, accept: false }).catch(function () {});
      removeCard(); render();
    });
  }

  // The newest still-open invitation, if the Arcade is open for this student.
  function render() {
    if (!run) return;
    var locked = typeof run.isLocked === 'function' && run.isLocked();
    var best = null, bestKey = '';
    Object.keys(run.invites || {}).forEach(function (fromId) {
      var invite = run.invites[fromId], key = fromId + ':' + (invite && invite.at);
      if (!invite || invite.status !== 'pending' || Number(invite.expiresAt) <= now() || dismissed[key]) return;
      if (!best || Number(invite.at) > Number(best.at)) { best = invite; bestKey = key; }
    });
    if (!best || locked || !document.body) { removeCard(); return; }
    showInvite(bestKey, best);
  }

  function ping() {
    if (!run || document.visibilityState === 'hidden') return;
    if (typeof run.isLocked === 'function' && run.isLocked()) return;
    call({ action: 'presence-ping', workspaceId: run.workspaceId }).catch(function () {});
  }

  function stop() {
    if (!run) return;
    if (run.ref && run.handler) run.ref.off('value', run.handler);
    if (run.offsetRef && run.offsetHandler) run.offsetRef.off('value', run.offsetHandler);
    clearInterval(run.pingTimer); clearInterval(run.renderTimer);
    removeCard(); run = null;
  }

  function start(options) {
    options = options || {};
    var fb = root.firebase;
    if (run || root.top !== root || !fb || !fb.auth || !fb.database) return Promise.resolve();
    var user = fb.auth().currentUser;
    if (!user) return Promise.resolve();
    return user.getIdTokenResult().then(function (token) {
      var claims = token.claims || {};
      if (run || claims.b3StudentRole !== 'student' || !claims.b3StudentId || !claims.b3ClassId) return;
      var ws = workspaceId(), classId = String(claims.b3ClassId), studentId = String(claims.b3StudentId);
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(classId + '') || !/^[A-Za-z0-9_-]{1,64}$/.test(studentId) || !/^[A-Za-z0-9_-]{1,64}$/.test(ws)) return;
      var db = fb.database();
      run = { workspaceId: ws, classId: classId, studentId: studentId, isLocked: options.isLocked, base: options.base || location.href, offset: 0, invites: {} };
      run.offsetRef = db.ref('.info/serverTimeOffset');
      run.offsetHandler = function (snap) { run.offset = Number(snap.val()) || 0; };
      run.offsetRef.on('value', run.offsetHandler);
      run.handler = function (snap) { run.invites = snap.val() || {}; render(); };
      // Invitations live in the lobby the student plays in: the shared lobby of linked classes, or the class's own.
      var attach = function (lobbyId) {
        if (!run) return;
        var scope = /^[A-Za-z0-9_-]{1,64}$/.test(String(lobbyId || '')) ? 'lobbies/' + lobbyId : 'classes/' + classId;
        run.ref = db.ref('multiplayerCenter/workspaces/' + ws + '/' + scope + '/invites/' + studentId);
        // A read refusal (Arcade not turned on for this class) simply means no pop-ups.
        run.ref.on('value', run.handler, function () { run.invites = {}; render(); });
      };
      call({ action: 'lobby-of', workspaceId: ws }).then(function (r) { attach(r && r.lobbyId); }, function () { attach(''); });
      run.renderTimer = setInterval(render, 2000);
      run.pingTimer = setInterval(ping, PING_MS);
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') ping(); });
      ping();
    }).catch(function (error) { console.warn('Arcade invitations unavailable', error); });
  }

  root.FTTArcadeInvites = Object.freeze({ start: start, stop: stop });
  window.addEventListener('pagehide', stop);
})(window);
