/* Shorashim revamp: "Play with Friends", the same live class race as the live tool (shared ../../b3-race.js, the same per-class rooms
   for gameKey "shorashim"). Everyone in the race gets the same 10 questions from the class word list (not only the words one boy has learned),
   so friends can play together. The Hebrew always shows its nekudos. Pure question builder (testable) + the screen that starts the race. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimFriends = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const COUNT = 10;
  const mix = (a, rand) => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor((rand || Math.random)() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };

  /* 10 questions from the class list: Hebrew word (with nekudos) -> its meaning. Everyone gets the same ones (the host builds them). */
  function makeQuestions(bank, rand) {
    const words = (bank && bank.entries || []).filter(e => e && e.he && e.en), seen = new Set(), pool = [];
    words.forEach(e => { const k = String(e.en).trim().toLowerCase(); if (!seen.has(k)) { seen.add(k); pool.push(e); } });
    if (pool.length < 4) return [];
    return mix(pool, rand).slice(0, COUNT).map(x => {
      const others = mix(pool.filter(y => y.en !== x.en), rand).slice(0, 3).map(y => y.en);
      return { prompt: 'What does this word mean?', big: x.he, bigClass: 'he', bigDir: 'rtl', choices: mix([x.en].concat(others), rand), answer: x.en, explain: x.he + ' = ' + x.en };
    });
  }

  let race = null;
  function leave() { if (race) { try { race.leave(); } catch (e) { /* already left */ } race = null; } }

  /* opts = { box, db, firebase, bank, studentId, studentName, onExit } */
  async function open(opts) {
    const w = typeof window !== 'undefined' ? window : {}, box = opts.box;
    if (!w.B3Race || !w.B3MultiplayerIdentity) { box.textContent = 'Play with Friends is not available on this page right now.'; return; }
    if (makeQuestions(opts.bank).length < 4) { box.textContent = 'Your class needs at least 4 words in the list before you can race.'; return; }
    box.innerHTML = '<p class="qsub">Loading…</p>';
    let actor, path = '', centerPath = '';
    try { actor = await w.B3MultiplayerIdentity.resolve(opts.db, opts.firebase.auth().currentUser, new URLSearchParams(w.location.search).get('class') || '', opts.studentId || ''); }
    catch (e) { box.textContent = (e && e.message) || 'Sign in with an assigned class account to play.'; return; }
    try { path = await w.B3Race.classRoomsPath(opts.db, actor.participantId, 'shorashim'); } catch (e) { console.warn('Shorashim race: could not find class', e); }
    try { centerPath = await w.B3Race.classCenterRoomsPath(opts.db, actor.participantId); } catch (e) { console.warn('Shorashim center: could not find class', e); }
    leave();
    race = w.B3Race.create({
      container: box, db: opts.db, roomsPath: path, centerPath,
      gameKey: 'shorashim', gameName: 'Shorashim Race', gameUrl: '../shorashim/revamp/index.html', centerUrl: '../multiplayer/index.html',
      onRoomCreated: w.B3Race.saveHostRoomCode,
      studentId: actor.participantId, studentName: actor.participantName, role: actor.role,
      makeQuestions: () => makeQuestions(opts.bank),
      onFinish: () => {},
      onExit: () => { race = null; if (opts.onExit) opts.onExit(); },
    });
    if (!w.B3Race.launchFromUrl(race)) race.start();
  }
  return { COUNT, makeQuestions, open, leave };
});
