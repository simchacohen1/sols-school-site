(function () {
  'use strict';
  const GAMES = {
    'connect-four': { name: 'Connect 4', icon: '🔴', minPlayers: 2, maxPlayers: 2, columns: 7, rows: 6, computerOpponent: true },
    'tic-tac-toe': { name: 'Tic Tac Toe', icon: '⭕', minPlayers: 2, maxPlayers: 2, columns: 3, rows: 3, computerOpponent: true },
    'memory-match': { name: 'Memory Match', icon: '🧠', minPlayers: 2, columns: 4, rows: 4 },
    checkers: { name: 'Checkers', icon: '🔴', minPlayers: 2, maxPlayers: 2, columns: 8, rows: 8 },
    reversi: { name: 'Othello', icon: '⚫', minPlayers: 2, maxPlayers: 2, columns: 8, rows: 8 },
    bingo: { name: 'Bingo', icon: '🎯', minPlayers: 2, columns: 5, rows: 5 },
    'math-race': { name: 'Math Race', icon: '➕', minPlayers: 2 },
    set: { name: 'Set', icon: '🟣', minPlayers: 2 },
    ludo: { name: 'Ludo', icon: '🎲', minPlayers: 2 },
    dominoes: { name: 'Dominoes', icon: '🁣', minPlayers: 2 },
    'go-fish': { name: 'Go Fish', icon: '🐟', minPlayers: 2 },
    'uno-style': { name: 'Uno-style Cards', icon: '🃏', minPlayers: 2 },
    'dreidel-classic': { name: 'Dreidel Classic', icon: '🕎', minPlayers: 2, maxPlayers: 6, computerOpponent: true },
    'dreidel-battle': { name: 'Dreidel Battle', icon: '⚔️', minPlayers: 2, maxPlayers: 6, computerOpponent: true },
    'dreidel-target': { name: 'Dreidel Target', icon: '🎯', minPlayers: 2, maxPlayers: 6, computerOpponent: true },
    'dreidel-longest': { name: 'Longest Spin', icon: '⏱️', minPlayers: 2, maxPlayers: 6, computerOpponent: true },
    'dreidel-bowling': { name: 'Dreidel Bowling', icon: '🎳', minPlayers: 2, maxPlayers: 6, computerOpponent: true },
    'dreidel-gelt': { name: 'Gelt Grab', icon: '🪙', minPlayers: 2, maxPlayers: 6, computerOpponent: true },
    'dreidel-letter': { name: 'Letter Hunt', icon: '🔤', minPlayers: 2, maxPlayers: 6, computerOpponent: true },
    'dreidel-distance': { name: 'Dreidel Distance', icon: '📏', minPlayers: 2, maxPlayers: 6, computerOpponent: true },
    'dreidel-championship': { name: 'Dreidel Championship', icon: '🏆', minPlayers: 2, maxPlayers: 6, computerOpponent: true },
  };
  const params = new URLSearchParams(location.search);
  const gameKey = params.get('game') || '';
  const game = GAMES[gameKey];
  const isDreidel = /^dreidel-/.test(gameKey) && !!game;
  let dreidelUi = null;
  let lastRoomState = '';
  let lobbyHost = null;     // keeps the dreidel picker (and a boy's unsent choice) across redraws
  const el = id => document.getElementById(id);
  const title = el('gameTitle'), hint = el('gameHint'), message = el('message'), roomSection = el('room');
  const board = el('board'), actions = el('actions');
  let db = null, callable = null, classInfo = null, studentId = '', roomCode = '', room = null, privateHand = [], privateCard = null, ref = null, privateRef = null, listener = null, privateListener = null, pending = false, authReady = false, selectedChecker = null, selectedSet = [], askRank = null, selectedUno = null, mathDraft = '', countdownTimer = null, countdownRetryTimer = null, countdownStarting = false, awayTimer = null, settlementRetryTimer = null, settlementInFlight = '', settledRoomCode = '', settlementRetries = 0, queuedRoundTimer = null, queuedRoundKey = '', wasInLine = false;
  // Who has gone quiet: each player's page reports in every PING_MS while a game is on; the others see the times and, after SILENT_MS, may continue without him.
  const PING_MS = 10000, SILENT_MS = 30000, HIDDEN_SILENT_MS = 600000;
  let seenRef = null, seenListener = null, seenMap = {}, pingTimer = null, silentTimer = null, silentKey = '';

  function text(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value != null) node.textContent = value;
    return node;
  }
  function button(label, handler, className = 'btn', disabled = false) {
    const node = text('button', className, label);
    node.type = 'button'; node.disabled = disabled;
    node.addEventListener('click', handler);
    return node;
  }
  function notice(value, isError = false) {
    message.className = 'notice' + (isError ? ' error' : '');
    message.textContent = value;
  }
  function backToCenter() { location.assign('index.html'); }
  function call(action, extra = {}) {
    if (!callable || pending) return Promise.reject(new Error('Please wait for the previous action to finish.'));
    pending = true;
    drawActions();
    return callable({ action, gameKey, workspaceId: classInfo.workspaceId, classId: classInfo.classId, roomCode, ...extra })
      .then(result => result.data || {})
      .finally(() => { pending = false; draw(); });
  }
  function activePlayerCount(value) { return (value?.players || []).filter(player => player && player.active !== false).length; }
  function setTitle() {
    title.replaceChildren();
    const art = window.FTT_GAME_ART?.illustration?.({ key: gameKey, icon: game.icon });
    if (art) { const wrap = text('span', 'game-title-art'); wrap.append(art); title.append(wrap); } else title.append(game.icon + ' ');
    title.append(game.name);
  }
  function listen(code) {
    roomCode = code;
    const scopePath = classInfo.scopePath || `classes/${classInfo.classId}`;
    const roomPath = `multiplayerCenter/workspaces/${classInfo.workspaceId}/${scopePath}/strategyRooms/${roomCode}`;
    ref = db.ref(roomPath);
    listener = ref.on('value', snapshot => {
      room = snapshot.val();
      window.__dreidelRoom = room;     // read-only hook so automated browser checks can see what the room says
      if (!room || ['closed'].includes(room.state)) {
        unlisten(); notice('This game room has closed. You can choose another game.'); roomSection.hidden = true; showBrowse(); return;
      }
      roomSection.hidden = false;
      // A message from the lobby (such as who the host is still waiting for) must not stay on screen once the game has begun.
      if (isDreidel && lastRoomState === 'lobby' && room.state === 'playing') notice('');
      if (room.state === 'playing' && lastRoomState !== 'playing') setTimeout(sendPing, 0);
      lastRoomState = room.state;
      el('roomCode').textContent = 'Room code ' + roomCode;
      // The boy who was waiting in line has just been seated: replace the "you're in the next round" message.
      const lineNow = inLine();
      if (wasInLine && !lineNow && (room.players || []).some(player => player.studentId === studentId && player.active !== false)) notice('The next round has started. You are playing!');
      wasInLine = lineNow;
      if (room.state === 'countdown' && Number.isFinite(Number(room.countdownAt)) && activePlayerCount(room) >= 2) runCountdown(room.countdownAt);
      else { clearInterval(countdownTimer); clearTimeout(countdownRetryTimer); countdownTimer = countdownRetryTimer = null; countdownStarting = false; el('countdown').hidden = true; }
      draw();
      maybeStartQueuedRound();
      if (room.state === 'finished') settleFinishedRoom();
      else el('coinResult').hidden = true;
    }, () => notice('The game connection was interrupted. Refresh to reconnect.', true));
    seenMap = {}; silentKey = '';
    seenRef = db.ref(`multiplayerCenter/workspaces/${classInfo.workspaceId}/${scopePath}/strategySeen/${roomCode}`);
    seenListener = seenRef.on('value', snapshot => { seenMap = snapshot.val() || {}; checkSilent(); }, () => {});
    clearInterval(pingTimer); clearInterval(silentTimer);
    pingTimer = setInterval(sendPing, PING_MS); silentTimer = setInterval(checkSilent, 5000); sendPing();
    if (['bingo', 'dominoes', 'go-fish', 'uno-style'].includes(gameKey)) {
      privateRef = db.ref(`b3Private/multiplayerGames/workspaces/${classInfo.workspaceId}/${scopePath}/rooms/${roomCode}/hands/${studentId}`);
      privateListener = privateRef.on('value', snapshot => {
        const privateData = snapshot.val() || {};
        privateHand = privateData.hand || [];
        privateCard = privateData.card || null;
        draw();
      }, () => notice('Your private game information could not be loaded. Refresh to reconnect.', true));
    }
  }
  function unlisten() { if (seenRef && seenListener) seenRef.off('value', seenListener); seenRef = seenListener = null; clearInterval(pingTimer); clearInterval(silentTimer); pingTimer = silentTimer = null; seenMap = {}; silentKey = ''; if (dreidelUi) { dreidelUi.destroy(); dreidelUi = null; } if (ref && listener) ref.off('value', listener); if (privateRef && privateListener) privateRef.off('value', privateListener); clearInterval(countdownTimer); clearTimeout(countdownRetryTimer); clearTimeout(settlementRetryTimer); clearTimeout(awayTimer); clearTimeout(queuedRoundTimer); queuedRoundTimer = null; queuedRoundKey = ''; countdownTimer = countdownRetryTimer = settlementRetryTimer = awayTimer = null; ref = listener = privateRef = privateListener = null; }
  function clearSavedRejoin(code) {
    try {
      const key = 'fttMultiplayerRejoin:' + studentId, saved = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (saved?.roomCode === code) sessionStorage.removeItem(key);
    } catch (e) {}
  }
  // A boy who joined a game that was already going waits in line and is seated when the round ends.
  // Times written by the server (when a classmate left, when a round finished) are compared with the SERVER's clock, not this device's,
  // so a button never appears early on a device whose clock runs ahead.
  let serverOffset = 0;
  const serverNow = () => Date.now() + serverOffset;
  function inLine() { return (room?.waiting || []).some(person => person.studentId === studentId); }
  const QUEUED_ROUND_DELAY_MS = 6000;
  function maybeStartQueuedRound() {
    if (!room || room.state !== 'finished' || !(room.waiting || []).length) return;
    const seated = (room.players || []).some(player => player.studentId === studentId && player.active !== false);
    if (!seated && !inLine()) return;
    const key = roomCode + ':' + (room.round || 1);
    if (queuedRoundKey === key) return;
    queuedRoundKey = key;
    // The boys in line try first; the players try a little later, so one of the browsers always starts it.
    const delay = Math.max(0, Number(room.finishedAt || serverNow()) + QUEUED_ROUND_DELAY_MS - serverNow()) + (inLine() ? 300 : 2500);
    let attempts = 0;
    const attempt = () => {
      clearTimeout(queuedRoundTimer); queuedRoundTimer = null;
      if (!room || room.state !== 'finished' || !(room.waiting || []).length || !callable) return;
      if (window.B3GameGate && window.B3GameGate.isLocked && window.B3GameGate.isLocked()) return;
      attempts += 1;
      callable({ action: 'start-queued-round', gameKey, workspaceId: classInfo.workspaceId, classId: classInfo.classId, roomCode })
        .catch(() => { if (attempts < 4) queuedRoundTimer = setTimeout(attempt, 1500); });
    };
    queuedRoundTimer = setTimeout(attempt, delay);
  }
  function statusText() {
    if (!room) return 'Connecting…';
    if (inLine() && room.state !== 'lobby') return room.state === 'finished' ? 'You\'re in the next round. It starts in a moment…' : 'You\'re in the next round. You will join automatically when this round ends.';
    if (room.state === 'lobby') return room.host === studentId ? 'Waiting for classmates. You start the game when everyone is ready.' : 'Waiting for the host to start.';
    if ((room.finished || room.state === 'finished') && room.forfeitBy?.length && room.winner === studentId) return 'Your classmate left, so you win this game.';
    if (room.finished || room.state === 'finished') return room.draw ? 'It’s a draw!' : (room.winner === studentId ? 'You won! Great game.' : ((room.players || []).find(p => p.studentId === room.winner)?.name || 'A classmate') + ' won this game.');
    if (isDreidel) return room.dreidel ? game.name + (room.dreidel.rounds ? ' · Round ' + Math.min(room.dreidel.round, room.dreidel.rounds) + ' of ' + room.dreidel.rounds : ' · Round ' + room.dreidel.round) : 'Game in progress.';
    if (gameKey === 'math-race') return 'Solve the question with your classmates.';
    if (gameKey === 'set') return 'Find a set of three cards.';
    if (gameKey === 'bingo') return room.host === studentId ? 'Draw numbers for the class.' : 'Your card marks called numbers automatically.';
    if (gameKey === 'dominoes') return room.turn === studentId ? 'Your turn. Match either end of the table.' : ((room.players || []).find(player => player.studentId === room.turn)?.name || 'A classmate') + ' is choosing a tile.';
    if (gameKey === 'go-fish') return room.turn === studentId ? 'Your turn. Ask a classmate for a card rank.' : ((room.players || []).find(player => player.studentId === room.turn)?.name || 'A classmate') + ' is asking for cards.';
    if (gameKey === 'uno-style') return room.turn === studentId ? 'Your turn. Match a color or number.' : ((room.players || []).find(player => player.studentId === room.turn)?.name || 'A classmate') + ' is playing a card.';
    const current = (room.players || []).find(player => player.studentId === room.turn);
    return current ? (current.studentId === studentId ? 'Your turn!' : current.name + ' is taking a turn.') : 'Game in progress.';
  }
  function waitingNames() { return (room?.waiting || []).map(person => person.name + (person.studentId === studentId ? ' (you)' : '')).join(', '); }
  function drawPlayers() {
    const parent = el('players'); parent.replaceChildren();
    (room?.players || []).forEach(player => {
      const chip = text('span', 'player-chip' + (player.studentId === room.turn ? ' current' : ''), player.name + (player.role === 'teacher' ? ' (teacher)' : '') + (player.studentId === studentId ? ' (you)' : '') + (game?.maxPlayers === 2 ? winBadge(player.studentId) : ''));
      parent.appendChild(chip);
    });
  }
  // Two-player games: who is watching, the play-the-winner line, and each boy's win count.
  function winsOf(id) { return Number(room?.wins?.[id]) || 0; }
  function winBadge(id) { const wins = winsOf(id); return wins ? ' 🏆' + wins : ''; }
  function drawWaitingLine() {
    // The player chips are hidden on most boards, so the line has its own always-visible panel above the buttons.
    let parent = el('arcadeLine');
    if (!parent) { parent = text('div', 'wl-panel'); parent.id = 'arcadeLine'; actions.parentNode.insertBefore(parent, actions); }
    parent.replaceChildren();
    const spectators = room?.spectators || [];
    if (game?.maxPlayers !== 2 || (!spectators.length && !room?.allowSpectators) || !['playing', 'finished'].includes(room?.state)) return;
    const box = text('div', 'wl-box'); box.id = 'waitingLine';
    const wins = text('div', 'wl-wins', '🏆 Wins: ' + (room.players || []).map(player => player.name + (player.studentId === studentId ? ' (you)' : '') + ' ' + winsOf(player.studentId)).join(' · '));
    box.appendChild(wins);
    const queue = (room.winnerQueue || []).map(id => spectators.find(person => person.studentId === id)).filter(Boolean);
    const queued = new Set(queue.map(person => person.studentId));
    box.appendChild(text('div', 'wl-title', 'Play the winner — the line'));
    if (queue.length) {
      const list = document.createElement('ol'); list.className = 'wl-list';
      queue.forEach((person, index) => {
        const mine = person.studentId === studentId;
        list.appendChild(text('li', mine ? 'me' : '', (index === 0 ? 'Next: ' : '') + person.name + (mine ? ' (you)' : '') + winBadge(person.studentId)));
      });
      box.appendChild(list);
    } else box.appendChild(text('div', 'wl-empty', 'Nobody is in line yet. Watchers can tap “Play the winner next”.'));
    const watching = spectators.filter(person => !queued.has(person.studentId));
    if (watching.length) box.appendChild(text('div', 'wl-watch', '👀 Watching: ' + watching.map(person => person.name + (person.studentId === studentId ? ' (you)' : '') + winBadge(person.studentId)).join(', ')));
    parent.appendChild(box);
  }
  function addSpectatorControls() {
    if (!room?.allowSpectators || (room.players || []).some(player => player.studentId === studentId)) return;
    const queued = (room.winnerQueue || []).includes(studentId);
    actions.append(button(queued ? 'Leave the play-next line' : 'Play the winner next', () =>
      call(queued ? 'unqueue-winner' : 'queue-winner').catch(showError), 'quiet', pending || room.state !== 'playing'));
    actions.append(button('Leave as spectator', leaveRoom, 'quiet', pending));
  }
  function addHostRoomOptions() {
    if (room.host !== studentId || game?.maxPlayers !== 2) return;
    const spectatorToggle = button(room.allowSpectators ? 'Turn off spectators' : 'Allow classmates to watch', () =>
      call('spectators', { move: { allow: !room.allowSpectators } }).catch(showError), 'quiet', pending);
    actions.append(spectatorToggle);
    if (room.state !== 'lobby' || room.players.length > 1) return;
    const selector = document.createElement('select'); selector.setAttribute('aria-label', 'Choose a classmate to invite');
    selector.appendChild(text('option', '', 'Choose a classmate to invite…')); selector.options[0].value = '';
    const load = button('Load classmates', () => call('classmates').then(result => {
      selector.replaceChildren();
      const none = text('option', '', room.invitedStudentId ? 'Clear personal invitation' : 'Choose a classmate to invite…'); none.value = ''; selector.appendChild(none);
      (result.classmates || []).forEach(person => { const option = text('option', '', person.name); option.value = person.studentId; selector.appendChild(option); });
      if (room.invitedStudentId) selector.value = room.invitedStudentId;
    }).catch(showError), 'quiet', pending);
    const invite = button('Send personal invite', () => {
      if (invite.disabled) return;
      call('invite-target', { move: { studentId: selector.value } }).then(() => notice(selector.value ? 'Personal invitation reserved for your classmate.' : 'Personal invitation cleared.')).catch(showError);
    }, 'btn', pending);
    actions.append(selector, load, invite);
    if (room.invitedStudentName) actions.append(text('div', 'player-turn', 'Waiting for ' + room.invitedStudentName + '. They are saved from random matchmaking.'));
  }
  // One clear way out in every state of the room: the boy who opened a waiting game closes it; everyone else leaves.
  function leaveButton() {
    const closing = room?.state === 'lobby' && room.host === studentId;
    const node = button(closing ? '✕ Close room' : '✕ Leave game', leaveRoom, 'quiet', pending);
    node.setAttribute('data-leave-game', closing ? 'close' : 'leave');
    return node;
  }
  function drawActions() {
    actions.replaceChildren();
    if (!room) return;
    const ids = (room.players || []).map(player => player.studentId);
    if (room.state === 'countdown') { actions.append(text('div', 'player-turn', 'Your classmate is here. Game starts together!'), leaveButton()); return; }
    if (room.state === 'lobby') {
      if (room.host === studentId) {
        actions.append(button('Start game', () => call('start').catch(showError), 'btn', pending || ids.length < game.minPlayers));
      }
      actions.append(leaveButton());
      addHostRoomOptions();
      addSpectatorControls();
      actions.append(button('Browse other games', leaveRoom, 'quiet'));
      return;
    }
    if (room.finished || room.state === 'finished') {
      if (inLine()) {
        actions.append(text('div', 'player-turn', statusText()));
        actions.append(button('Leave the line', leaveRoom, 'quiet', pending));
        return;
      }
      if ((room.waiting || []).length && ids.includes(studentId)) actions.append(text('div', 'player-turn', waitingNames() + ' will join the next round.'));
      if (studentId === room.winner && room.winnerQueue?.length && room.allowSpectators) {
        actions.append(button('🏆 Play the next challenger', () => call('next-round').catch(showError), 'btn', pending));
      } else if (room.winnerQueue?.[0] === studentId && room.allowSpectators && !ids.includes(studentId)) {
        const waitMs = Number(room.finishedAt || 0) + 10000 - serverNow();
        if (waitMs > 0) {
          actions.append(text('div', 'player-turn', 'You are next! The winner starts the next game…'));
          clearTimeout(awayTimer); awayTimer = setTimeout(() => { awayTimer = null; draw(); }, Math.min(waitMs + 50, 5000));
        } else actions.append(button('▶ You are next — start the game', () => call('next-round').catch(showError), 'btn', pending));
      }
      if (room.draw && ids.includes(studentId)) actions.append(button('Rematch after the draw', () => call('rematch-draw').catch(showError), 'btn', pending));
      addSpectatorControls();
      // Play again restarts THIS room for the boys still in it (the others see it start too); nobody has to make a new game.
      if (ids.includes(studentId)) {
        const again = button('Play again', () => call('play-again').then(() => notice('')).catch(showError), 'btn', pending);
        again.setAttribute('data-play-again', '1');
        actions.append(again);
      }
      actions.append(leaveButton());
      actions.append(button('Browse other games', leaveRoom, 'quiet'));
      return;
    }
    if (room.state === 'playing') {
      if (inLine()) {
        actions.append(text('div', 'player-turn', statusText()));
        actions.append(button('Leave the line', leaveRoom, 'quiet', pending));
        actions.append(button('Browse other games', leaveRoom, 'quiet'));
        return;
      }
      if (!ids.includes(studentId)) { addSpectatorControls(); return; }
      actions.append(text('div', 'player-turn', statusText()));
      if ((room.waiting || []).length) actions.append(text('div', 'player-turn', waitingNames() + ' will join the next round.'));
      if (game?.maxPlayers === 2 && room.allowSpectators && room.winnerQueue?.length) actions.append(text('div', 'player-turn', room.winnerQueue.length + ' classmate(s) are waiting to play the winner.'));
      if (gameKey === 'bingo' && room.host === studentId) actions.append(button('Draw next number', () => call('move', { move: { type: 'draw' } }).catch(showError), 'btn', pending));
      if (gameKey === 'dominoes' && room.turn === studentId) {
        actions.append(button('Draw a tile', () => { selectedDom = null; call('move', { move: { type: 'draw' } }).catch(showError); }, 'btn uno-btn', pending));
        const picked = selectedDom != null ? privateHand[selectedDom] : null;
        if (picked) for (const end of ['left', 'right']) actions.append(button(end === 'left' ? '← Left end (' + room.ends[0] + ')' : 'Right end (' + room.ends[1] + ') →', () => { const index = selectedDom; selectedDom = null; call('move', { move: { type: 'play', index, end } }).catch(showError); }, 'uno-pick dm-end', pending || !domSides(picked)[end]));
      }
      if (gameKey === 'uno-style' && room.turn === studentId) {
        const label = room.drawPending ? `Draw ${room.drawPending} cards` : 'Draw a card';
        actions.append(button(label, () => call('move', { move: { type: room.drawPending ? 'draw-penalty' : 'draw' } }).catch(showError), 'btn uno-btn', pending));
        if (selectedUno != null) for (const color of ['red','yellow','green','blue']) actions.append(button(UNO_COLOR_NAMES[color], () => call('move', { move: { type: 'play', index: selectedUno, color } }).then(() => { selectedUno = null; }).catch(showError), 'uno-pick ' + color, pending));
      }
      if (gameKey === 'ludo' && room.turn === studentId) {
        if (room.lastRoll == null) actions.append(button('Roll die', () => call('move', { move: { type: 'roll' } }).catch(showError), 'btn uno-btn', pending));
        else actions.append(text('div', 'player-turn', 'Tap a glowing token.'));
      }
      addAwayControls();
      actions.append(button('Leave game', leaveRoom, 'quiet', pending));
      actions.append(button('Browse other games', leaveRoom, 'quiet'));
    }
  }
  // Report in while a game is on (a small call, not the game's own pending lock), so the others can tell a quiet boy from a gone one.
  function sendPing() {
    if (!callable || !classInfo || !roomCode || !room || room.state !== 'playing') return;
    if (!(room.players || []).some(player => player.studentId === studentId)) return;
    const scopePath = classInfo.scopePath || `classes/${classInfo.classId}`;
    Promise.resolve(callable({ action: 'room-ping', workspaceId: classInfo.workspaceId, scopePath, roomCode, hidden: document.hidden === true })).catch(() => {});
  }
  // A report-in is { at, hidden } (older ones are just the time). A boy whose tab is in the background counts as present for much longer,
  // because browsers slow or freeze background timers; he reports in at once when he leaves or returns to the tab.
  const seenAtOf = entry => Number(entry && typeof entry === 'object' ? entry.at : entry);
  document.addEventListener('visibilitychange', () => sendPing());
  // The other players whose page has said nothing for SILENT_MS (judged by the server's clock). A boy who never reported in is not listed.
  function silentPlayers() {
    if (!room || room.state !== 'playing') return [];
    return (room.players || []).filter(player => player && player.studentId !== studentId && player.active !== false
      && Number.isFinite(seenAtOf(seenMap[player.studentId])) && serverNow() - seenAtOf(seenMap[player.studentId]) > (seenMap[player.studentId].hidden === true ? HIDDEN_SILENT_MS : SILENT_MS));
  }
  // Redraw only when the list of quiet boys changes, so the game is not redrawn every few seconds for nothing.
  function checkSilent() {
    const key = silentPlayers().map(player => player.studentId).sort().join(',');
    if (key === silentKey) return;
    silentKey = key; draw();
  }
  // When a classmate leaves mid-game, wait a short grace period for them to come back,
  // then let the players who stayed continue (or win, if nobody else is left).
  function addAwayControls() {
    clearTimeout(awayTimer); awayTimer = null;
    const away = room?.awayPlayers || [];
    const quiet = silentPlayers();
    if (!away.length && quiet.length && room.state === 'playing') {
      const quietNames = quiet.map(player => player.name).join(', '), onlyOne = quiet.length === 1;
      const aloneNow = activePlayerCount(room) - quiet.length <= 1;
      actions.append(text('div', 'player-turn', quietNames + (onlyOne ? " hasn't" : " haven't") + ' answered for 30 seconds. Continue without ' + (onlyOne ? 'him' : 'them') + '?'));
      actions.append(button(aloneNow ? 'End game — I win' : 'Continue without ' + (onlyOne ? 'him' : 'them'), () => call('claim-forfeit').catch(showError), 'btn', pending));
      return;
    }
    if (!away.length || room.state !== 'playing') return;
    const names = away.map(player => player.name).join(', ');
    const readyAt = Math.max(...away.map(player => Number(player.leftAt) || 0)) + (Number(room.awayGraceMs) || 45000);
    const waitMs = readyAt + 500 - serverNow();   // a little extra for the trip to the server
    const alone = activePlayerCount(room) <= 1;
    if (waitMs > 0) {
      actions.append(text('div', 'player-turn', `${names} left the game. Waiting ${Math.ceil(waitMs / 1000)} seconds for them to come back…`));
      awayTimer = setTimeout(() => { awayTimer = null; draw(); }, Math.min(waitMs, 5000));
      return;
    }
    actions.append(text('div', 'player-turn', `${names} left the game.`));
    actions.append(button(alone ? 'End game — I win' : 'Continue without them', () => call('claim-forfeit').catch(showError), 'btn', pending));
  }
  function runCountdown(countdownAt) {
    if (countdownTimer) return;
    const overlay = el('countdown'); overlay.hidden = false;
    const tick = () => {
      const remaining = Number(countdownAt) - serverNow();
      overlay.textContent = remaining > 0 ? String(Math.min(3, Math.ceil(remaining / 1000))) : 'Go!';
      if (remaining <= 0 && !countdownStarting) {
        countdownStarting = true; clearInterval(countdownTimer); countdownTimer = null;
        overlay.textContent = 'Starting…';
        call('countdown-start').catch(error => {
          countdownStarting = false;
          if (room?.state === 'countdown') {
            // The two devices can have slightly different clocks. The server is
            // authoritative, so retry instead of leaving an early caller stuck.
            overlay.textContent = 'Starting…';
            countdownRetryTimer = setTimeout(() => { countdownRetryTimer = null; runCountdown(countdownAt); }, 350);
          } else showError(error);
        });
      }
    };
    tick(); countdownTimer = setInterval(tick, 100);
  }
  function showPointsResult(points) {
    const box = el('coinResult');
    if (!box || !points) return;
    box.hidden = false;
    const earned = Math.max(0, Number(points.earned) || 0);
    box.textContent = earned
      ? `⭐ +${earned} Game Center point${earned === 1 ? '' : 's'}${points.computerGame ? ' (computer game)' : ''}!`
      : (points.cap > 0 ? '⭐ No points this time — you have reached today’s game points limit.' : '⭐ No Game Center points this round.');
    if (Number.isFinite(points.balance)) box.textContent += ` Game Center balance: ${points.balance}`;
  }
  function isActiveStudentPlayer() {
    return classInfo?.role !== 'teacher' && (room?.players || []).some(player => player.studentId === studentId && player.role === 'student');
  }
  function settleFinishedRoom() {
    if (!room || room.state !== 'finished' || settledRoomCode === roomCode + ':' + (room.round || 1) || settlementInFlight === roomCode) return;
    // Only students who played can collect points; teachers and spectators would just get an error.
    if (!isActiveStudentPlayer()) return;
    settlementInFlight = roomCode;
    call('settle').then(result => {
      settledRoomCode = roomCode + ':' + (room?.round || 1); settlementInFlight = ''; settlementRetries = 0;
      clearTimeout(settlementRetryTimer); settlementRetryTimer = null;
      showPointsResult(result.points);
    }).catch(() => {
      settlementInFlight = '';
      settlementRetries += 1;
      if (settlementRetries <= 5 && room?.state === 'finished') {
        settlementRetryTimer = setTimeout(() => { settlementRetryTimer = null; settleFinishedRoom(); }, 1500);
      } else notice('Your game is finished, but your points are still saving. Refresh this game to try again.', true);
    });
  }
  // Dreidel games take two to six boys, or one boy against the computer: he chooses before a room is opened.
  function dreidelStartMenu() {
    board.replaceChildren(); actions.replaceChildren();
    const panel = text('div', 'dr-start');
    panel.append(text('h2', '', game.icon + ' ' + game.name), text('p', 'dr-rules', window.FTT_DREIDEL_UI?.rules?.[gameKey] || ''));
    // He chooses his dreidel (three for the Championship) first: a game against the computer starts the moment the room opens.
    if (!lobbyHost) lobbyHost = text('div', 'dr-lobby-host');
    panel.append(lobbyHost);
    window.FTT_DREIDEL_UI?.renderLobby?.(lobbyHost, { menu: true, room: null, me: studentId, gameKey });
    const row = text('div', 'row');
    const open = computer => () => {
      const dreidels = window.FTT_DREIDEL_UI?.draftPicks?.(lobbyHost, gameKey);
      if (!dreidels) { notice('Choose all three of your dreidels first.', true); return; }
      call('create', computer ? { computerOpponent: true, dreidels } : { dreidels }).then(result => {
        const next = new URL(location.href); next.searchParams.set('b3Multiplayer', 'host'); next.searchParams.set('b3MultiplayerRoom', result.roomCode);
        if (computer) next.searchParams.set('b3ComputerOpponent', '1');
        history.replaceState(null, '', next.href); board.replaceChildren(); listen(result.roomCode);
        notice(computer ? 'Your game against the computer is ready. Aim, hold, let go to spin!' : 'Room ready. Your classmates can join from their invitations, then you press Start game.');
      }).catch(showError);
    };
    row.append(button('👥 Play with classmates', open(false), 'btn'), button('🤖 Play alone vs the computer', open(true), 'btn'));
    panel.append(row); board.appendChild(panel);
    actions.append(button('Browse other games', backToCenter, 'quiet'));
    notice('Choose how to play.');
  }
  const COMPUTER_WAIT_MS = 30000;
  async function quickPlay() {
    const supportsComputer = game?.computerOpponent === true;
    let searchCancelled = false;
    const cancelSearch = async () => {
      searchCancelled = true;
      try {
        const response = await callable({ action: 'cancel-quick-play', gameKey, workspaceId: classInfo.workspaceId, classId: classInfo.classId });
        const result = response.data || {};
        if (result.roomCode) {
          const url = new URL(location.href); url.searchParams.set('b3MultiplayerRoom', result.roomCode); url.searchParams.set('b3Multiplayer', 'join');
          location.assign(url.href); return;
        }
      } catch (error) { showError(error); return; }
      location.assign('index.html');
    };
    actions.replaceChildren(button('Cancel search', cancelSearch, 'quiet'));
    notice('Looking for a classmate…');
    try {
      const result = await call('quick-play');
      if (result.roomCode) {
        const url = new URL(location.href); url.searchParams.set('b3MultiplayerRoom', result.roomCode); url.searchParams.set('b3Multiplayer', 'join');
        location.assign(url.href); return;
      }
      // Wait for a classmate; computer-capable games fall back to the computer after COMPUTER_WAIT_MS or when the student asks.
      const deadline = Date.now() + (supportsComputer ? COMPUTER_WAIT_MS : Number.POSITIVE_INFINITY);
      let playNow = false;
      // Poll without call(): call() redraws the actions area, which would remove the buttons below on every check.
      const pollQuickPlay = () => callable({ action: 'quick-play', gameKey, workspaceId: classInfo.workspaceId, classId: classInfo.classId }).then(response => response.data || {});
      const showWait = () => notice(supportsComputer
        ? 'Looking for a classmate… ' + Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) + ' seconds left, then you play the computer.'
        : 'Looking for a classmate. This game needs another student to play.');
      actions.replaceChildren(...(supportsComputer ? [button('Play the computer now', () => { playNow = true; }, 'btn')] : []), button('Cancel search', cancelSearch, 'quiet'));
      showWait();
      let lastPoll = Date.now();
      while (Date.now() < deadline && !playNow && !room) {
        if (searchCancelled) return;
        await new Promise(resolve => setTimeout(resolve, 250));
        if (searchCancelled) return;
        showWait();
        if (playNow || Date.now() - lastPoll < 1000) continue;
        lastPoll = Date.now();
        const poll = await pollQuickPlay();
        if (poll.roomCode) {
          const url = new URL(location.href); url.searchParams.set('b3MultiplayerRoom', poll.roomCode); url.searchParams.set('b3Multiplayer', 'join');
          location.assign(url.href); return;
        }
      }
      if (!room && !searchCancelled && supportsComputer) {
        try {
          actions.replaceChildren(); notice('Starting a game against the computer…');
          const cancelled = await call('cancel-quick-play');
          if (cancelled.roomCode) {
            const url = new URL(location.href); url.searchParams.set('b3MultiplayerRoom', cancelled.roomCode); url.searchParams.set('b3Multiplayer', 'join');
            location.assign(url.href); return;
          }
          const fallback = await call('create', { computerOpponent: true });
          const url = new URL(location.href); url.searchParams.set('b3MultiplayerRoom', fallback.roomCode); url.searchParams.set('b3Multiplayer', 'host'); url.searchParams.set('b3ComputerOpponent', '1'); location.assign(url.href);
        } catch (error) { showError(error); }
      }
    } catch (error) { showError(error); }
  }
  function cell(label, className, onClick, disabled) {
    const node = button(label, onClick, 'board-cell ' + (className || ''), disabled || pending);
    node.setAttribute('aria-label', label ? 'Card ' + label : 'Empty square');
    return node;
  }
  function drawDreidelBoard() {
    const inPlay = room && ['playing', 'finished'].includes(room.state) && room.dreidel && window.FTT_DREIDEL_UI;
    if (!inPlay) {
      if (dreidelUi) { dreidelUi.destroy(); dreidelUi = null; }
      board.replaceChildren();
      if (room && ['lobby', 'countdown'].includes(room.state)) {
        const panel = text('div', 'dr-start');
        panel.append(text('h2', '', game.icon + ' ' + game.name));
        panel.append(text('p', 'dr-rules', window.FTT_DREIDEL_UI?.rules?.[gameKey] || ''));
        panel.append(text('p', '', 'In the room: ' + (room.players || []).map(player => player.name + (player.studentId === studentId ? ' (you)' : '')).join(', ')));
        // Before the game, each boy chooses his dreidel (three of them for the Championship).
        if (!lobbyHost) lobbyHost = text('div', 'dr-lobby-host');
        panel.append(lobbyHost);
        board.appendChild(panel);
        window.FTT_DREIDEL_UI?.renderLobby?.(lobbyHost, { room, me: studentId, gameKey, pick: list => call('dreidel-pick', { move: { dreidels: list } }).catch(showError) });
      }
      return;
    }
    if (!dreidelUi) {
      board.replaceChildren();
      dreidelUi = window.FTT_DREIDEL_UI.create({
        mount: board, gameKey, me: studentId, serverNow,
        send: move => call('move', { move }),
        notify: (value, isError) => notice(value, isError),
      });
    }
    dreidelUi.update(room);
  }
  function drawBoard() {
    if (isDreidel) return drawDreidelBoard();
    board.replaceChildren();
    if (!room || room.state !== 'playing' && room.state !== 'finished') return;
    if (room.finished || room.state === 'finished') board.appendChild(text('div', 'game-result', statusText()));
    if (gameKey === 'connect-four') {
      const grid = text('div', 'board connect-board');
      const ownTurn = room.turn === studentId && !room.finished;
      for (let index = 0; index < 42; index += 1) {
        const value = room.board?.[index], selected = value === 'red' ? 'disc-red' : value === 'yellow' ? 'disc-yellow' : '';
        grid.appendChild(cell('', selected, () => call('move', { move: { type: 'drop', column: index % 7 } }).catch(showError), !ownTurn || !!value));
      }
      board.appendChild(grid);
    } else if (gameKey === 'tic-tac-toe') {
      const grid = text('div', 'board tic-board');
      const ownTurn = room.turn === studentId && !room.finished;
      (room.board || Array(9).fill(null)).forEach((value, index) => {
        const mark = value || '';
        grid.appendChild(cell(mark, mark === 'X' ? 'mark-x' : 'mark-o', () => call('move', { move: { type: 'place', index } }).catch(showError), !ownTurn || !!value));
      });
      board.appendChild(grid);
    } else if (gameKey === 'memory-match') {
      const grid = text('div', 'board memory-board');
      const visible = new Map((room.visibleCards || []).map(card => [card.index, card.face]));
      const matched = new Set(room.matched || []), flipped = new Set(room.flipped || []), ownTurn = room.turn === studentId && !room.finished;
      for (let index = 0; index < (room.cardCount || 16); index += 1) {
        const faceUp = matched.has(index) || flipped.has(index);
        grid.appendChild(cell(faceUp ? (visible.get(index) || '⭐') : '?', matched.has(index) ? 'matched-card' : '', () => call('move', { move: { type: 'flip', index } }).catch(showError), !ownTurn || faceUp));
      }
      const scores = (room.players || []).map(player => `${player.name}: ${player.score || 0}`).join(' · ');
      board.append(grid, text('div', 'player-turn', scores));
    } else if (gameKey === 'checkers') {
      drawCheckersTable(board);
    } else if (gameKey === 'reversi') {
      const grid = text('div', 'board strategy-board');
      const ownTurn = room.turn === studentId && !room.finished;
      (room.board || Array(64).fill(null)).forEach((value, index) => {
        const disc = value === 'red' ? '●' : value === 'yellow' ? '○' : '';
        const square = (Math.floor(index / 8) + index % 8) % 2 ? 'dark-square ' : 'light-square ';
        const color = value === 'red' ? 'piece-red' : value === 'yellow' ? 'piece-yellow' : '';
        grid.appendChild(cell(disc, square + color, () => call('move', { move: { type: 'place', index } }).catch(showError), !ownTurn || !!value));
      });
      board.append(grid);
    } else if (gameKey === 'bingo') {
      const card = privateCard;
      if (room.called?.length) board.appendChild(text('div', 'player-turn', 'Called: ' + room.called[room.called.length - 1] + ' · ' + room.called.length + ' numbers'));
      const grid = text('div', 'board bingo-board');
      if (card?.board) card.board.forEach((number, index) => {
        const marked = card.marked?.includes(index);
        grid.appendChild(cell(index === 12 ? 'FREE' : String(number), marked ? 'bingo-marked' : '', () => {}, true));
      });
      board.append(grid, text('div', 'player-turn', (room.players || []).map(player => `${player.name}: ${player.score ? 'BINGO!' : 'playing'}`).join(' · ')));
    } else if (gameKey === 'math-race') {
      const question = room.question;
      if (question) {
        board.append(text('div', 'game-result', question.prompt), text('div', 'player-turn', `Question ${question.index} of ${question.total} · ${question.answered} answered`));
        const entry = document.createElement('input'); entry.type = 'number'; entry.inputMode = 'numeric'; entry.id = 'mathAnswer'; entry.className = 'math-answer'; entry.value = mathDraft; entry.setAttribute('aria-label', 'Your answer');
        entry.addEventListener('input', () => { mathDraft = entry.value; });
        board.appendChild(entry);
        const send = button('Submit answer', () => {
          const answer = Number(entry.value);
          call('move', { move: { type: 'answer', answer } }).then(() => { mathDraft = ''; entry.value = ''; }).catch(showError);
        }, 'btn', pending || !!room.finished);
        board.appendChild(send);
      }
      board.appendChild(text('div', 'player-turn', (room.players || []).map(player => `${player.name}: ${player.score || 0} points`).join(' · ')));
    } else if (gameKey === 'set') {
      drawSetTable(board);
    } else if (gameKey === 'ludo') {
      drawLudoTable(board);
    } else if (gameKey === 'dominoes') {
      drawDominoTable(board);
    } else if (gameKey === 'go-fish') {
      drawGoFishTable(board);
    } else if (gameKey === 'uno-style') {
      drawUnoTable(board);
    }
  }
  const UNO_SYMBOLS = { skip: '⊘', reverse: '⇄', draw2: '+2', wild: '★', wild4: '+4' };
  const UNO_COLOR_NAMES = { red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue' };
  function unoCardFace(card, extraClass) {
    const symbol = UNO_SYMBOLS[card.kind] || String(card.value);
    const isWild = card.kind === 'wild' || card.kind === 'wild4';
    const node = text('div', 'ucard ' + (isWild ? 'wild' : (card.color || 'wild')) + (extraClass ? ' ' + extraClass : ''));
    const face = text('div', 'face');
    if (!isWild) face.appendChild(text('span', 'c1', symbol));
    face.appendChild(text('div', 'oval'));
    face.appendChild(text('div', 'big' + (symbol.length > 1 || UNO_SYMBOLS[card.kind] ? ' sym' : ''), symbol));
    if (!isWild) face.appendChild(text('span', 'c2', symbol));
    node.appendChild(face);
    return node;
  }
  function unoCardName(card) {
    const names = { skip: 'Skip', reverse: 'Reverse', draw2: 'Draw two', wild: 'Wild', wild4: 'Wild draw four' };
    return (card.color ? (UNO_COLOR_NAMES[card.color] || card.color) + ' ' : '') + (names[card.kind] || card.value);
  }
  function drawUnoTable(board) {
    const ownTurn = room.turn === studentId && !room.finished, top = room.topCard;
    const bar = text('div', 'uno-bar');
    bar.append(text('span', 'uno-room', 'Room ' + roomCode));
    const ring = text('span', 'uno-color ' + (room.color || ''));
    ring.dataset.color = room.color || ''; if (top) ring.dataset.top = String(top.value);
    ring.append(text('b', ''), document.createTextNode('Color: ' + (UNO_COLOR_NAMES[room.color] || '—')));
    bar.appendChild(ring);
    const players = text('div', 'uno-players');
    (room.players || []).forEach(player => {
      const mine = player.studentId === studentId, turn = player.studentId === room.turn && !room.finished;
      const badge = text('div', 'uno-p' + (turn ? ' turn' : ''));
      const label = text('div', '', player.name + (mine ? ' (you)' : ''));
      const count = room.handCounts?.[player.studentId] || 0;
      label.appendChild(text('small', '', count + (count === 1 ? ' card' : ' cards') + (turn ? (mine ? ' · your turn!' : ' · playing') : '')));
      badge.append(text('i', '', String(player.name || '?').slice(0, 2)), label);
      players.appendChild(badge);
    });
    const mid = text('div', 'uno-mid');
    const drawPile = text('div', 'pile'), back = text('div', 'ucard back'), backFace = text('div', 'face');
    backFace.append(text('div', 'oval'), text('div', 'big', '★')); back.appendChild(backFace);
    drawPile.append(back, text('div', 'lbl', 'Draw pile'));
    const discard = text('div', 'pile');
    discard.append(top ? unoCardFace(top, 'disc') : text('div', 'ucard back'), text('div', 'lbl', 'Top card'));
    mid.append(drawPile, discard);
    const msg = text('div', 'uno-msg', room.drawPending && ownTurn ? 'Draw ' + room.drawPending + ' cards before your turn.' : '');
    if (ownTurn && !room.drawPending) msg.appendChild(text('small', '', 'Glowing cards can be played.'));
    const hand = text('div', 'uno-hand');
    privateHand.forEach((card, index) => {
      const isWild = card.kind === 'wild' || card.kind === 'wild4';
      const playable = ownTurn && !room.drawPending && (isWild || card.color === room.color || (top && card.value === top.value));
      const node = button('', () => {
        if (!ownTurn) return;
        if (isWild) { selectedUno = index; drawActions(); draw(); return; }
        call('move', { move: { type: 'play', index } }).catch(showError);
      }, 'ucard-button', pending || !ownTurn || !!room.drawPending);
      node.setAttribute('aria-label', unoCardName(card));
      node.dataset.color = card.color || 'wild'; node.dataset.value = String(card.value);
      const face = unoCardFace(card, (playable ? 'ok' : 'no') + (selectedUno === index ? ' picked' : ''));
      face.setAttribute('aria-hidden', 'true');
      node.appendChild(face);
      hand.appendChild(node);
    });
    board.append(bar, players, mid, msg, hand);
  }
  const LUDO_COLORS = ['red', 'yellow', 'green', 'blue'], LUDO_NAMES = { red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue' };
  const LUDO_SAFE = [8, 21, 34, 47];
  const LUDO_RING = (() => {
    const ring = [], add = (c, r) => ring.push([c, r]);
    for (let c = 1; c <= 5; c += 1) add(c, 6);
    for (let r = 5; r >= 0; r -= 1) add(6, r);
    add(7, 0); add(8, 0);
    for (let r = 1; r <= 5; r += 1) add(8, r);
    for (let c = 9; c <= 14; c += 1) add(c, 6);
    add(14, 7); add(14, 8);
    for (let c = 13; c >= 9; c -= 1) add(c, 8);
    for (let r = 9; r <= 14; r += 1) add(8, r);
    add(7, 14); add(6, 14);
    for (let r = 13; r >= 9; r -= 1) add(6, r);
    for (let c = 5; c >= 0; c -= 1) add(c, 8);
    add(0, 7); add(0, 6);
    return ring;
  })();
  const LUDO_LANE = { red: i => [1 + i, 7], yellow: i => [7, 1 + i], green: i => [13 - i, 7], blue: i => [7, 13 - i] };
  function ludoPosition(color, index, position) {
    return position < 51 ? LUDO_RING[(index * 13 + position) % 52] : LUDO_LANE[color](position - 51);
  }
  function ludoCanMove(position, roll) { return position < 0 ? roll === 6 : position + roll <= 57; }
  function drawLudoTable(board) {
    const ids = (room.playersOrder && room.playersOrder.length ? room.playersOrder : (room.players || []).map(player => player.studentId));
    const colorOf = id => LUDO_COLORS[Math.max(0, ids.indexOf(id)) % 4];
    const ownTurn = room.turn === studentId && !room.finished, rolled = room.lastRoll;
    const nameOf = id => (room.players || []).find(player => player.studentId === id)?.name || 'Player';
    const bar = text('div', 'ludo-players');
    ids.forEach(id => {
      const tokens = room.tokens?.[id] || [-1, -1, -1, -1], color = colorOf(id), turn = id === room.turn && !room.finished;
      const done = tokens.filter(position => position === 57).length, yard = tokens.filter(position => position < 0).length;
      const badge = text('div', 'lt-p ' + color + (turn ? ' turn' : ''));
      const dot = text('i', ''), label = text('div', '', nameOf(id) + (id === studentId ? ' (you)' : ''));
      label.appendChild(text('small', '', done + ' home · ' + yard + ' in the yard' + (turn ? (id === studentId ? ' · your turn!' : ' · playing') : '')));
      badge.append(dot, label); bar.appendChild(badge);
    });
    const grid = text('div', 'lboard'), cellAt = {};
    const place = (c, r, cls) => { const node = text('div', 'lc ' + (cls || '')); node.style.gridColumn = String(c + 1); node.style.gridRow = String(r + 1); grid.appendChild(node); cellAt[c + ',' + r] = node; return node; };
    const slots = {};
    [['red', 0, 0], ['yellow', 9, 0], ['blue', 0, 9], ['green', 9, 9]].forEach(([color, c, r]) => {
      const yard = text('div', 'yard ' + color); yard.style.gridColumn = (c + 1) + ' / span 6'; yard.style.gridRow = (r + 1) + ' / span 6';
      const pad = text('div', 'pad'); slots[color] = [];
      for (let i = 0; i < 4; i += 1) { const slot = text('div', 'slot'); slots[color].push(slot); pad.appendChild(slot); }
      yard.appendChild(pad); grid.appendChild(yard);
    });
    LUDO_RING.forEach(([c, r], i) => place(c, r, (i % 13 === 0 ? 'st-' + LUDO_COLORS[i / 13] : '') + (LUDO_SAFE.includes(i) ? ' safe' : '')));
    LUDO_COLORS.forEach(color => { for (let i = 0; i < 6; i += 1) { const [c, r] = LUDO_LANE[color](i); place(c, r, 't-' + color); } });
    const center = text('div', 'lcenter'); center.style.gridColumn = '7 / span 3'; center.style.gridRow = '7 / span 3'; grid.appendChild(center);
    ids.forEach(id => {
      const color = colorOf(id), index = ids.indexOf(id) % 4;
      (room.tokens?.[id] || [-1, -1, -1, -1]).forEach((position, tokenIndex) => {
        const mine = id === studentId, movable = mine && ownTurn && rolled != null && ludoCanMove(position, rolled);
        const where = position < 0 ? 'in the yard' : position >= 57 ? 'home' : position >= 51 ? 'in the home lane' : 'on the track';
        const pawn = button(String(tokenIndex + 1), () => { if (movable) call('move', { move: { type: 'token', token: tokenIndex } }).catch(showError); },
          'pawn ' + color + (movable ? ' go' : ''), pending || !movable);
        pawn.setAttribute('aria-label', nameOf(id) + ' token ' + (tokenIndex + 1) + ': ' + where);
        pawn.dataset.token = String(tokenIndex);
        if (position < 0) slots[color][tokenIndex].appendChild(pawn);
        else if (position >= 57) { pawn.classList.add('finished'); center.appendChild(pawn); }
        else { const [c, r] = ludoPosition(color, index, position); cellAt[c + ',' + r].appendChild(pawn); }
      });
    });
    const roll = text('div', 'lt-roll');
    if (rolled != null) {
      const die = text('div', 'die'); die.setAttribute('aria-hidden', 'true');
      const dots = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[rolled] || [];
      for (let i = 0; i < 9; i += 1) { const dot = text('b', ''); if (!dots.includes(i)) dot.style.visibility = 'hidden'; die.appendChild(dot); }
      roll.append(die, text('div', 'lt-hint', (nameOf(room.turn) + ' rolled a ' + rolled)));
    }
    board.append(bar, grid, roll);
  }
  let selectedDom = null;
  const DOM_PIPS = { 0: [], 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  function domHalf(value) {
    const half = text('div', 'h'), pips = text('div', 'pips');
    for (let i = 0; i < 9; i += 1) pips.appendChild(text('b', DOM_PIPS[value]?.includes(i) ? '' : 'off'));
    half.appendChild(pips); return half;
  }
  function domTile(left, right, className) {
    const node = text('div', 'dt ' + (className || '') + (left === right ? ' dbl' : ''));
    node.append(domHalf(left), text('div', 'sep'), domHalf(right));
    return node;
  }
  function domChain(layout) {
    const lefts = [], rights = [];
    let first = null;
    layout.forEach((tile, index) => {
      if (index === 0 && !tile.end) { first = [tile.a, tile.b]; return; }
      if (tile.end === 'left') lefts.unshift(tile.flipped ? [tile.a, tile.b] : [tile.b, tile.a]);
      else rights.push(tile.flipped ? [tile.b, tile.a] : [tile.a, tile.b]);
    });
    return [...lefts, ...(first ? [first] : []), ...rights];
  }
  function domSides(tile) {
    const ends = room.ends || [];
    return { left: ends.length === 2 && (tile.a === ends[0] || tile.b === ends[0]), right: ends.length === 2 && (tile.a === ends[1] || tile.b === ends[1]) };
  }
  function drawDominoTable(board) {
    const ownTurn = room.turn === studentId && !room.finished;
    if (!ownTurn) selectedDom = null;
    const players = text('div', 'dm-players');
    (room.players || []).forEach(player => {
      const turn = player.studentId === room.turn && !room.finished, mine = player.studentId === studentId;
      const count = room.handCounts?.[player.studentId] || 0;
      const badge = text('div', 'dm-p' + (turn ? ' turn' : ''));
      const label = text('div', '', player.name + (mine ? ' (you)' : ''));
      label.appendChild(text('small', '', count + (count === 1 ? ' tile' : ' tiles') + (turn ? (mine ? ' · your turn!' : ' · playing') : '')));
      badge.append(text('i', '', String(player.name || '?').slice(0, 2)), label); players.appendChild(badge);
    });
    const felt = text('div', 'felt'), chain = text('div', 'dchain');
    const tiles = domChain(room.layout || []);
    tiles.forEach(([left, right], index) => {
      const open = index === 0 || index === tiles.length - 1;
      const node = domTile(left, right, open && tiles.length > 1 ? 'open' : '');
      node.dataset.a = String(left); node.dataset.b = String(right);
      chain.appendChild(node);
    });
    felt.appendChild(chain);
    const pile = text('div', 'dpile');
    pile.append(text('div', 'dback', '★'), text('div', '', 'Draw pile: ' + (room.boneyardCount || 0) + ' tiles'));
    const hand = text('div', 'dhand');
    privateHand.forEach((tile, index) => {
      const sides = domSides(tile), playable = ownTurn && (sides.left || sides.right);
      const node = button('', () => {
        if (!playable) return;
        if (sides.left && sides.right) { selectedDom = index; draw(); return; }
        selectedDom = null;
        call('move', { move: { type: 'play', index, end: sides.left ? 'left' : 'right' } }).catch(showError);
      }, 'dtile-button', pending || !playable);
      node.setAttribute('aria-label', 'Tile ' + tile.a + ' and ' + tile.b + (playable ? '' : ', cannot be played now'));
      node.dataset.a = String(tile.a); node.dataset.b = String(tile.b);
      node.appendChild(domTile(tile.a, tile.b, 'v ' + (playable ? 'go' : 'no') + (selectedDom === index ? ' picked' : '')));
      hand.appendChild(node);
    });
    const hint = text('div', 'dm-hint', ownTurn ? (selectedDom != null ? 'Choose which end to play on.' : 'Glowing tiles can be played.') : '');
    board.append(players, felt, pile, hand, hint);
  }
  const FISH_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const FISH_SUITS = [['o', '#ffba2c', '#d97a0f'], ['b', '#328ddd', '#2368ad'], ['g', '#3fc47e', '#1a7f4b'], ['p', '#a063d6', '#7434ad']];
  function fishSvg(fill, stroke) {
    const holder = text('span', 'fish');
    holder.innerHTML = '<svg viewBox="0 0 70 50" aria-hidden="true"><path d="M12 25Q27 3 46 25Q27 47 12 25L2 14v22z" fill="' + fill + '" stroke="' + stroke + '" stroke-width="2"/><circle cx="38" cy="22" r="3" fill="#14263e"/><path d="M20 26q8 5 14 0" fill="none" stroke="' + stroke + '" stroke-width="2"/></svg>';
    return holder;
  }
  function drawGoFishTable(board) {
    const ownTurn = room.turn === studentId && !room.finished;
    const groups = new Map();
    privateHand.forEach(card => { const group = groups.get(card.rank) || { count: 0, suit: card.suit || 0 }; group.count += 1; groups.set(card.rank, group); });
    if (askRank != null && (!ownTurn || !groups.has(askRank))) askRank = null;
    const players = text('div', 'gf-players');
    (room.players || []).forEach(player => {
      const mine = player.studentId === studentId, turn = player.studentId === room.turn && !room.finished;
      const cards = room.handCounts?.[player.studentId] || 0, books = room.bookCounts?.[player.studentId] || 0;
      const askable = !mine && ownTurn && askRank != null && cards > 0;
      const label = text('div', '', (askable ? 'Ask ' : '') + player.name + (mine ? ' (you)' : ''));
      label.appendChild(text('small', '', cards + (cards === 1 ? ' card' : ' cards') + ' · ' + books + (books === 1 ? ' book' : ' books')));
      const badge = askable
        ? button('', () => call('move', { move: { type: 'ask', rank: askRank, target: player.studentId } }).then(() => { askRank = null; }).catch(showError), 'gf-p ask', pending)
        : text('div', 'gf-p' + (turn ? ' turn' : ''));
      badge.append(text('i', '', String(player.name || '?').slice(0, 2)), label);
      players.appendChild(badge);
    });
    const pond = text('div', 'gf-pond');
    const books = text('div', 'gf-books'); books.appendChild(text('span', '', 'Books collected: ' + (room.bookCounts?.[studentId] || 0)));
    const water = text('div', 'water'); water.append(text('b', '', 'Pond'), text('b', '', (room.deckCount || 0) + ' cards'));
    pond.append(books, water);
    const hand = text('div', 'gf-hand');
    [...groups.entries()].forEach(([rank, group]) => {
      const [tone, fill, stroke] = FISH_SUITS[group.suit % 4];
      const node = button('', () => { askRank = askRank === rank ? null : rank; draw(); }, 'gcard-button', !ownTurn || pending);
      node.setAttribute('aria-label', FISH_RANKS[rank] + (group.count > 1 ? ', ' + group.count + ' cards' : ''));
      node.dataset.rank = String(rank);
      const card = text('div', 'fc ' + tone + (askRank === rank ? ' sel' : ownTurn ? ' can' : ''));
      const face = text('div', 'face');
      face.append(text('span', 'r', FISH_RANKS[rank]), fishSvg(fill, stroke), text('span', 'r2', FISH_RANKS[rank]));
      card.appendChild(face);
      if (group.count > 1) card.appendChild(text('span', 'n', '×' + group.count));
      node.appendChild(card); hand.appendChild(node);
    });
    const hint = text('div', 'gf-hint', ownTurn ? (askRank != null ? 'Asking for ' + FISH_RANKS[askRank] + 's — tap a player.' : 'Pick a card to ask for.') : '');
    board.append(players, pond, hand, hint);
  }
  function drawCheckersTable(board) {
    const ownTurn = room.turn === studentId && !room.finished;
    const redId = room.playersOrder?.[0];
    const mySide = redId === studentId ? 'red' : 'yellow';
    const pieces = room.board || Array(64).fill(null);
    if (selectedChecker != null && (!ownTurn || !String(pieces[selectedChecker] || '').startsWith(mySide))) selectedChecker = null;
    const counts = { red: 0, yellow: 0 };
    pieces.forEach(piece => { if (piece) counts[String(piece).startsWith('red') ? 'red' : 'yellow'] += 1; });
    const players = text('div', 'ck-players');
    (room.players || []).forEach(player => {
      const side = player.studentId === redId ? 'red' : 'yellow';
      const badge = text('div', 'ck-p' + (player.studentId === room.turn && !room.finished ? ' turn' : ''));
      const label = text('div', '', player.name + (player.studentId === studentId ? ' (you)' : ''));
      label.appendChild(text('small', '', (side === 'red' ? 'Red' : 'Dark') + ' · ' + counts[side] + (counts[side] === 1 ? ' piece' : ' pieces')));
      badge.append(text('i', side === 'red' ? 'r' : 'd'), label);
      players.appendChild(badge);
    });
    const grid = text('div', 'ck-board');
    for (let index = 0; index < 64; index += 1) {
      const piece = pieces[index] || '';
      const darkSquare = (Math.floor(index / 8) + index % 8) % 2 === 1;
      const own = !!piece && piece.startsWith(mySide);
      const target = ownTurn && selectedChecker != null && !piece && darkSquare;
      const node = button('', () => {
        if (own) { selectedChecker = selectedChecker === index ? null : index; draw(); return; }
        if (selectedChecker != null) { const from = selectedChecker; selectedChecker = null; call('move', { move: { type: 'move', from, to: index } }).catch(showError); }
      }, 'board-cell ck-sq ' + (darkSquare ? 'd' : 'l') + (target ? ' tgt' : ''), pending || !ownTurn || (!own && selectedChecker == null));
      node.setAttribute('aria-label', piece ? (piece.startsWith('red') ? 'Red ' : 'Dark ') + (piece.endsWith('-king') ? 'king' : 'piece') + (selectedChecker === index ? ', selected' : '') : 'Empty square');
      if (piece) {
        const disc = text('span', 'pc ' + (piece.startsWith('red') ? 'r' : 'y') + (selectedChecker === index ? ' sel' : own && ownTurn ? ' go' : ''));
        if (piece.endsWith('-king')) disc.appendChild(text('b', '', '♛'));
        node.appendChild(disc);
      }
      grid.appendChild(node);
    }
    const hint = text('div', 'ck-hint', ownTurn ? (selectedChecker != null ? 'Tap a gold spot to move there.' : 'Tap one of your glowing pieces.') : '');
    board.append(players, grid, hint);
  }
  const SET_COLORS = ['#e0334f', '#7b3fc9', '#1f9d5c'];
  const SET_COLOR_NAMES = ['red', 'purple', 'green'], SET_SHAPE_NAMES = ['oval', 'diamond', 'squiggle'], SET_FILL_NAMES = ['empty', 'striped', 'solid'];
  const SET_SHAPES = ['<ellipse cx="30" cy="11" rx="26" ry="9"/>', '<path d="M4 11 30 2l26 9-26 9z"/>', '<path d="M5 13C5 2 20 0 30 6s25 4 25-4v8c0 11-15 13-25 7S5 23 5 13z"/>'];
  function setSymbol(props) {
    const color = SET_COLORS[props[1]], fill = props[2] === 2 ? color : props[2] === 1 ? 'url(#setstripe' + props[1] + ')' : 'none';
    return '<svg viewBox="0 0 60 22" aria-hidden="true"><defs><pattern id="setstripe' + props[1] + '" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="1.6" fill="' + color + '"/></pattern></defs><g fill="' + fill + '" stroke="' + color + '" stroke-width="2.4">' + SET_SHAPES[props[0]] + '</g></svg>';
  }
  function drawSetTable(board) {
    const players = text('div', 'st-players');
    (room.players || []).forEach(player => {
      const badge = text('div', 'st-p' + (player.studentId === studentId ? ' me' : ''));
      const label = text('div', '', player.name + (player.studentId === studentId ? ' (you)' : ''));
      const score = player.score || 0;
      label.appendChild(text('small', '', score + (score === 1 ? ' set' : ' sets')));
      badge.append(text('i', '', String(player.name || '?').slice(0, 2)), label);
      players.appendChild(badge);
    });
    const grid = text('div', 'st-grid');
    (room.cards || []).forEach((card, index) => {
      const selected = selectedSet.includes(index);
      const node = button('', () => {
        selectedSet = selected ? selectedSet.filter(item => item !== index) : selectedSet.length < 3 ? [...selectedSet, index] : [index];
        if (selectedSet.length === 3) {
          const indices = selectedSet.slice(); selectedSet = [];
          call('move', { move: { type: 'claim', indices } }).catch(showError);
        } else draw();
      }, 'board-cell st-card' + (selected ? ' set-selected sel' : ''), pending || !!room.finished);
      const count = card.props[3] + 1;
      node.dataset.props = card.props.join(',');
      node.setAttribute('aria-label', count + ' ' + SET_COLOR_NAMES[card.props[1]] + ' ' + SET_FILL_NAMES[card.props[2]] + ' ' + SET_SHAPE_NAMES[card.props[0]] + (count > 1 ? 's' : '') + (selected ? ', selected' : ''));
      node.innerHTML = setSymbol(card.props).repeat(count);
      grid.appendChild(node);
    });
    const hint = text('div', 'st-hint', room.finished ? '' : selectedSet.length ? selectedSet.length + (selectedSet.length === 1 ? ' card' : ' cards') + ' picked — pick ' + (3 - selectedSet.length) + ' more.' : 'Pick three cards that make a set.');
    board.append(players, grid, hint);
  }
  function draw() {
    if (!room) return;
    el('room').classList.toggle('dreidel-mode', isDreidel);
    el('room').classList.toggle('uno-mode', gameKey === 'uno-style');
    el('room').classList.toggle('ludo-mode', gameKey === 'ludo');
    el('room').classList.toggle('dominoes-mode', gameKey === 'dominoes');
    el('room').classList.toggle('gofish-mode', gameKey === 'go-fish');
    el('room').classList.toggle('checkers-mode', gameKey === 'checkers');
    el('room').classList.toggle('c4-mode', gameKey === 'connect-four');
    el('room').classList.toggle('ttt-mode', gameKey === 'tic-tac-toe');
    el('room').classList.toggle('memory-mode', gameKey === 'memory-match');
    el('room').classList.toggle('reversi-mode', gameKey === 'reversi');
    el('room').classList.toggle('bingo-mode', gameKey === 'bingo');
    el('room').classList.toggle('mathrace-mode', gameKey === 'math-race');
    el('room').classList.toggle('set-mode', gameKey === 'set');
    el('roomState').textContent = statusText();
    drawPlayers(); drawWaitingLine(); drawBoard(); drawActions();
  }
  function showError(error) { notice(String(error?.message || error || 'The game action could not be saved.'), true); }
  async function leaveRoom() {
    if (pending) return;
    try {
      if (roomCode) {
        await call('leave');
        // The host now hands a game in progress to another player, so a host can rejoin it too.
        if (room && (room.state === 'playing' || room.state === 'lobby' && room.host !== studentId)) {
          sessionStorage.setItem('fttMultiplayerRejoin:' + studentId, JSON.stringify({ gameKey, roomCode }));
        }
      }
    } catch (error) { console.warn('Game leave failed:', error); }
    unlisten(); backToCenter();
  }
  function showBrowse() {
    actions.replaceChildren(button('Browse other games', backToCenter));
  }
  async function launch() {
    const savedId = String(sessionStorage.getItem('b3Games_studentId') || sessionStorage.getItem('posukPractice_studentId') || '').trim();
    if (!window.firebase || !window.B3_FIREBASE_CONFIG || !game) {
      notice(game ? 'Sign in on Fun Torah Tools first. ' : 'Choose a game from the Multiplayer Center.', true);
      showBrowse(); return;
    }
    studentId = savedId;
    setTitle();
    if (isDreidel) document.body.classList.add('dr-compact');
    document.title = game.name + ' · Arcade · SOLS';
    hint.textContent = isDreidel ? 'Aim, hold, let go: point where you want to go, hold the mouse button, your finger or the space bar to charge the power bar, and let go to spin. Play with your classmates, or play alone against the computer.' : gameKey === 'memory-match' ? 'Flip cards to find pairs. A match earns another turn.' : gameKey === 'bingo' ? 'The host draws numbers. Your card is marked as numbers are called.' : gameKey === 'go-fish' ? 'Ask for a rank already in your hand and collect four-of-a-kind books.' : gameKey === 'uno-style' ? 'Play a matching color or number. Wild cards let you pick a color.' : 'Take turns, make your move, and see who wins!';
    try {
      if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
      db = firebase.database();
      db.ref('.info/serverTimeOffset').on('value', snapshot => { serverOffset = Number(snapshot.val()) || 0; });
      firebase.auth().onAuthStateChanged(async user => {
        if (authReady) return;
        authReady = true;
        if (!user) { notice('Your saved sign-in expired. Please sign in again.', true); showBrowse(); return; }
        try {
          classInfo = await window.B3MultiplayerIdentity.resolve(db, user, params.get('classId') || '', savedId);
          studentId = classInfo.participantId;
          setTitle();
          if (typeof firebase.functions !== 'function') throw new Error('The secure multiplayer service did not load. Reload the page to try again.');
          callable = firebase.app().functions('us-central1').httpsCallable('multiplayerGameAction');
          const code = params.get('b3MultiplayerRoom');
          if (code) {
            roomCode = code;
            const isSpectating = params.get('b3Multiplayer') === 'spectate';
            const result = await call(isSpectating ? 'spectate' : 'join');
            clearSavedRejoin(code);
            if (result.public?.state === 'closed') throw new Error('That room has closed.');
            const mode = isSpectating ? 'spectate' : (result.public?.host === studentId ? 'host' : 'join');
            params.set('b3Multiplayer', mode);
            history.replaceState(null, '', location.pathname + '?' + params.toString());
            const waitingNow = (result.public?.waiting || []).some(person => person.studentId === studentId);
            listen(code); notice(isSpectating ? 'You are watching this match.' : waitingNow ? 'You\'re in the next round. You will join automatically when this round ends.' : result.public?.state && result.public.state !== 'lobby' ? 'You joined a game that is already going.' : 'Connected to your class game.');
          } else if (params.get('b3Multiplayer') === 'start' || !params.has('b3Multiplayer')) {
            if (params.get('b3Multiplayer') === 'start') {
              roomSection.hidden = false;
              if (isDreidel) { dreidelStartMenu(); return; }
              quickPlay();
              return;
            }
            const result = await call('create');
            const next = new URL(location.href); next.searchParams.set('b3Multiplayer', 'host'); next.searchParams.set('b3MultiplayerRoom', result.roomCode);
            history.replaceState(null, '', next.href);
            listen(result.roomCode); notice('Room ready. Your classmates can join from their invitations.');
          } else throw new Error('Open this game from the Multiplayer Center.');
          roomSection.hidden = false;
        } catch (error) { showError(error); showBrowse(); }
      });
    } catch (error) { showError(error); showBrowse(); }
  }
  window.addEventListener('pagehide', unlisten);
  // A site lock, a class lock or the Arcade switched off (game-gate.js covers the screen with the "locked" message):
  // also take this student out of the room, so the other players are not left waiting for someone who can no longer play.
  // "leave" is the one action the server still accepts while locked. Offline or refused, he still stops here.
  let lockLeaveStarted = false;
  async function leaveBecauseLocked() {
    if (lockLeaveStarted) return;
    lockLeaveStarted = true;
    const code = roomCode;
    try { if (callable && code && classInfo) await callable({ action: 'leave', gameKey, workspaceId: classInfo.workspaceId, classId: classInfo.classId, roomCode: code }); }
    catch (error) { console.warn('Arcade: could not leave the room while locked', error); }
    unlisten();
    roomCode = '';
    // The Arcade page behind this one shows the same "locked" message and the way back, and opens by itself when the lock ends.
    backToCenter();
  }
  function lockWatch() { if (window.B3GameGate && window.B3GameGate.isLocked() && roomCode) leaveBecauseLocked(); }
  window.addEventListener('b3gate:state', lockWatch);
  function loadScript(src) {
    return new Promise((resolve, reject) => { const node = document.createElement('script'); node.src = src; node.onload = resolve; node.onerror = () => reject(new Error('Could not load ' + src)); document.head.appendChild(node); });
  }
  if (isDreidel) {
    // The 3D table is only downloaded for the Dreidel games.
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'dreidel.css?v=dreidel-20261202-1'; document.head.appendChild(css);
    loadScript('../vendor/three/0.149.0/three.min.js').then(() => loadScript('../backend/functions/dreidel-physics.js?v=dreidel-20261202-1')).then(() => loadScript('../backend/functions/dreidel-engine.js?v=dreidel-20261202-1')).then(() => loadScript('dreidel.js?v=dreidel-20261202-1')).then(launch)
      .catch(() => { notice('The Dreidel game could not load. Check your connection and try again.', true); showBrowse(); });
  } else launch();
})();
