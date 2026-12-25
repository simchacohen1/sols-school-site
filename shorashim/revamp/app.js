/* Shorashim revamp, student page. One screen, he never chooses. A placement test the first time, then SHORT ROUNDS (about 9 questions, each played as a different game),
   then a finish screen: Play another round or Stop. No daily limits. Saves per word after every answer, so closing the tab loses nothing.
   Points, streaks and unlocks stay inside Shorashim (never Student Rewards). Reads/writes only shorashimPath/... (own node) and reads the owner-approved pictures.
   Sound: nothing ever plays by itself. English words have a 🔊 button he presses. */
(function () {
  'use strict';
  const E = window.ShorashimEngine, Q = window.ShorashimQuiz, S = window.ShorashimStore, L = window.ShorashimLists, R = window.ShorashimRewards, Rd = window.ShorashimRounds, G = window.ShorashimGames, B = window.ShorashimBank;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const VIEWS = ['v-load', 'v-blocked', 'v-pintro', 'v-rintro', 'v-home', 'v-intro', 'v-q', 'v-pdone', 'v-done', 'v-rewards', 'v-levelup', 'v-friends', 'v-speedpick', 'v-speed', 'v-speeddone', 'v-wall', 'v-know', 'v-meet', 'v-review', 'v-rvdone', 'v-perakim', 'v-allwords', 'v-extra', 'v-matchpick', 'v-match', 'v-matchdone'];
  // not on home: home's level card already shows the level, so the side panel would only repeat it (owner 2026-12-13: show the level once)
  const SIDE_VIEWS = ['v-intro', 'v-q', 'v-done', 'v-meet'];
  const show = v => { VIEWS.forEach(id => $(id).classList.toggle('hidden', id !== v)); markBack(v); const side = SIDE_VIEWS.includes(v) && st.mode !== 'place' && !!st.bank; $('side').classList.toggle('hidden', !side); document.body.classList.toggle('has-side', side); if (side) renderSide(); };
  const status = (t, err, ms) => { const s = $('status'); s.textContent = t || ''; s.title = t || ''; s.classList.toggle('err', !!err); if (t && !err) setTimeout(() => { if (s.textContent === t) { s.textContent = ''; s.title = ''; } }, ms || 2500); };
  /* Back (22 Dec 2026: the only way back was to the site's home page). Inside Shorashim the arrow at the top and the browser's own Back
     go to his levels; from his levels they leave as before. The word check is left alone: leaving it in the middle loses it. */
  const backLink = document.querySelector('header .back');
  let viewNow = '', inHistory = false;
  const canGoBack = () => !!st.profile && st.mode !== 'place' && !['', 'v-load', 'v-blocked', 'v-pintro', 'v-home'].includes(viewNow);
  function markBack(v) {
    viewNow = v; const inside = canGoBack();
    backLink.hidden = !inside;
    if (inside) backLink.textContent = '← Back to my ' + (byWeek() ? 'weeks' : 'levels');
    if (inside && !inHistory) { inHistory = true; try { history.pushState({ shorashim: 1 }, ''); } catch (e) { inHistory = false; } }
  }
  function backToLevels() {
    if (!canGoBack()) return false;
    if (st.mode === 'speed') speedDone();             // each of these saves what he did so far
    else if (st.mode === 'review') reviewEnd();
    else if (st.mode === 'pairs') pairsEnd();
    else if (st.round) finishRound();
    if (viewNow === 'v-friends') window.ShorashimFriends.leave();
    renderHome();
    return true;
  }
  backLink.addEventListener('click', ev => { ev.preventDefault(); backToLevels(); });
  window.addEventListener('popstate', () => { if (!inHistory) return; inHistory = false; if (!backToLevels()) history.back(); });
  const block = msg => { $('blockedMsg').textContent = msg; show('v-blocked'); };
  const clock = window.ShorashimActive.watch(window.ShorashimActive.create(), document);   // time he really practised
  const RIGHT_PAUSE = 1000, BIG_PAUSE = 1500;   // a right answer: a quick celebration, then the next question on its own

  const st = { demo: false, bank: null, store: null, readOnly: false, day: '', words: {}, profile: null, teacher: null, summary: null, hist: [], sinceMaint: 0, sinceGame: 0, answered: 0, right: 0, points: 0, masteredNow: 0, seconds: 0, locked: false, events: [], tot: { planned: 0, done: 0, right: 0, seconds: 0, points: 0 }, secSaved: 0, pointsTotal: 0, mode: 'learn', pl: null, plQ: null, streak: 0, bestStreak: 0, unlocked: {}, pictures: {}, deco: {}, allWords: {}, borrowed: {}, main: null, side: '', levelQueue: [], round: null, stopGame: null, autoTimer: 0, act: '', resolved: false, shSeen: {}, again: null };

  /* the natural voice (shared/natural-voice.js) */
  function hush() { sayTurn++; if (window.SolsVoice) window.SolsVoice.stop(); try { window.speechSynthesis.cancel(); } catch (_) { /* no browser voice */ } }   // the English clip and the browser's Hebrew never talk at once
  function speak(text) { hush(); if (window.SolsVoice) window.SolsVoice.speak(text, { buttons: [...document.querySelectorAll('[data-say]')].filter(b => b.dataset.say === text) }); }
  if (window.SolsVoice) window.SolsVoice.warm();
  /* Every English word on the page has its own 🔊 that reads it aloud, and only when he presses it. */
  const say = (text, cls) => `<button type="button" class="say${cls ? ' ' + cls : ''}" data-say="${esc(text)}" aria-label="Hear ${esc(text)}">🔊</button>`;
  document.addEventListener('click', ev => { const b = ev.target.closest && ev.target.closest('[data-say]'); if (b && b.dataset.sayhe) sayWord(b.dataset.sayhe, b.dataset.say); else if (b && b.dataset.say) speak(b.dataset.say); });
  /* The word and its translation, one after the other: a new word's 🔊, and a word he just put in its right place (drag and drop). The Hebrew is read only on a
     computer that has a Hebrew voice; without one, the translation alone (an English voice would read the Hebrew wrong). */
  let sayTurn = 0;
  function sayWord(he, en) {
    hush(); const turn = sayTurn;
    try {
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return speak(en);   // the translation always goes through speak(), whatever voice that uses
      const voice = (window.speechSynthesis.getVoices() || []).find(v => /^(he|iw)([-_]|$)/i.test(v.lang || ''));
      if (!voice) return speak(en);
      window.speechSynthesis.cancel(); const h = new SpeechSynthesisUtterance(he); h.lang = voice.lang; h.voice = voice; h.rate = .8;
      h.onend = () => { if (turn === sayTurn) speak(en); }; window.speechSynthesis.speak(h);
    } catch (e) { /* no voice: the page still works */ }
  }
  const ent = (() => { let m = null, bank = null; return id => { if (bank !== st.bank) { bank = st.bank; m = new Map(st.bank.entries.map(e => [e.id, e])); } return m.get(id); }; })();

  /* What a word card or level square says when he taps it: the word, what it means, how he is doing with it. */
  function wordHint(id) {
    const e = id && ent(id); if (!e) return;
    const s = E.statusOf(st.words[id]);
    if (s === 'new') return status('🌱 A new word. You will meet it in a round.', false, 4000);
    status(e.he + ' = ' + e.en + (s === 'mastered' ? ' ✓ mastered' : (s === 'needs' ? ' (needs practice)' : ' (still learning)')), false, 4000);   // sound only from a 🔊 button
  }
  const TAB_NAME = { vocab1: 'My Path', booklet: 'Booklet', perek: 'Perakim' };
  /* The tabs (owner 2026-12-15): My Path is the class list (the main path, Vocab 1 to 3, unless the teacher chose another list);
     Booklet is the 3rd grade booklet's roots, by WEEK and not by level (owner 2026-12-23, lists.js weekBank): the week the teacher set, then all the earlier ones; Perakim (owner 2026-12-21) is any perek of Bereishis he picks: the words of our lists that are in it. Each has its own levels, worked out from
     the words he mastered in it, so nothing new is saved for them: his words, points and day are the same as on My Path.
     The placement test and the level the teacher sees are for My Path only. */
  const tabOfKey = key => key === 'booklet' ? 'booklet' : (/^b\d+$/.test(key) ? 'perek' : 'vocab1');
  function tabClick(b) {
    const tab = b.dataset.tab, name = TAB_NAME[tab] || 'This tab';
    if (st.mode === 'speed') return status('You are on a speed run. Finish, or press Stop.', false, 4000);
    if (st.mode === 'review') return status('Finish your Quick review first.', false, 4000);
    if (st.mode === 'place' || st.round) return status('You are playing. Finish, or press "I\'m done for now".', false, 4000);
    if (tab === 'perek') return openPerakim().catch(e => { console.error(e); status('Could not open Perakim. Please try again.', true); });
    if (b.classList.contains('on')) { if (!$('v-home').classList.contains('hidden')) return status('📍 You are on ' + name + '. Your words are below.', false, 4000); return renderHome(); }
    useTab(tab).catch(e => { console.error(e); status('Could not open ' + name + '. Please try again.', true); });
  }
  /* A step of the list he is on: "Level 3", or in the Booklet "Week 3" */
  const byWeek = () => !!(st.bank && st.bank.week), lvWord = () => (byWeek() ? 'Week' : 'Level');
  const lvNum = n => (byWeek() ? (st.bank.levels[n - 1] || {}).week : n), lvName = n => lvWord() + ' ' + lvNum(n);
  const inOrder = ns => ns.slice().sort((a, b) => lvNum(a) - lvNum(b));
  const tagRoots = bank => { if (B) bank.entries.forEach(e => { const r = B.rootOfItem({ front: e.he, english: e.en }); if (r) e.root = r.id; }); return bank; };   // words that have a shoresh in the shoresh bank (the Shoresh mode)
  /* the booklet up to the week his class is in now */
  async function bookletBank() {
    const entries = (await loadBuiltin()).find(l => l.key === 'booklet').entries, w = L.weekNow(await st.readWeek(), S.schoolDay(), L.weekBank(entries, 1).weeks);
    st.weekSet = w.set; return tagRoots(L.weekBank(entries, w.week));
  }
  /* the words practice may use now: in the Booklet this week's first */
  const practiceWords = () => (byWeek() ? L.weekWords(st.bank, st.words, { done: ((st.profile && st.profile.completed) || []).includes(1), day: st.day }) : st.words);
  let builtinLists = null;
  const loadBuiltin = async () => builtinLists || (builtinLists = ((await (await fetch('lists.json?v=20261215-vocab3')).json()).lists || []));
  let perakimData = null;
  const loadPerakim = async () => { if (!perakimData) { const r = await fetch('perakim.json?v=20261221-perakim'); if (!r.ok) throw new Error('perakim.json ' + r.status); perakimData = await r.json(); } return perakimData; };
  const RANK = { mastered: 3, learning: 2, needs: 1 }, rank = w => RANK[E.statusOf(w)] || 0;
  const lastPerek = () => { try { return localStorage.getItem('shorashimPerek') || ''; } catch (e) { return ''; } };
  /* the Perakim screen: all 50 perakim at a glance, each with how many of its words he mastered */
  async function openPerakim() {
    const data = await loadPerakim();
    if (st.mode === 'speed' || st.mode === 'review' || st.mode === 'place' || st.round) return;   // he started playing while it loaded
    keepWords();
    const on = st.side ? st.side.slice(1) : '', last = on || lastPerek();
    $('perakimBox').innerHTML = Object.keys(data.perakim).map(n => {
      const bank = L.perekBank(data, n, st.main.full), w = L.perekWords(bank, st.allWords, rank).words, all = bank.entries.length, m = bank.entries.filter(e => E.statusOf(w[e.id]) === 'mastered').length;
      return '<button type="button" class="pkb' + (n === last ? ' last' : '') + (m === all ? ' full' : '') + '" data-perek="' + n + '" aria-label="Perek ' + n + ', ' + m + ' of ' + all + ' words mastered"><b>' + n + '</b><small>' + (m === all ? '✓ ' : '') + m + ' of ' + all + '</small><i style="width:' + Math.round(100 * m / all) + '%"></i></button>';
    }).join('');
    show('v-perakim');
  }
  /* View all words (owner 2026-12-21): every word of the perek he is on, in one list: Hebrew, English, picture, and mastered / learning / new.
     Mastered words last, the rest in the order of the perek. Only for looking: nothing is saved, and sound only when he presses Hear it. */
  function renderAllWords() {
    const all = L.perekList(st.bank, st.words, E.statusOf), m = all.filter(x => x.status === 'mastered').length;
    const TAG = { mastered: '<span class="ktag m">✓ Mastered</span>', learning: '<span class="ktag l">Learning</span>', new: '<span class="ktag w">New</span>' };
    $('allTitle').textContent = 'Perek ' + st.side.slice(1) + ': all words';
    $('allCount').textContent = m + ' of ' + all.length + ' mastered';
    $('allBox').innerHTML = all.map(({ e, status: s }) => {
      const pic = [e.id].concat(e.same || []).map(pictureOf).find(Boolean);   // the picture may be on his other card of the same word
      return '<li class="allrow" data-id="' + esc(e.id) + '" data-status="' + s + '"><span class="wpic">' + (pic ? Pics.html(pic, '') : '') + '</span><span class="he" dir="rtl" lang="he">' + esc(e.he) + '</span><span class="en">' + esc(e.en) + '</span><button type="button" class="say hear" data-say="' + esc(e.en) + '" aria-label="Hear ' + esc(e.en) + '">🔊 Hear it</button>' + TAG[s] + '</li>';
    }).join('');
    show('v-allwords'); $('allBox').scrollTop = 0;
  }
  /* every word he ever answered, on any tab (st.words holds only the words of the tab he is on) */
  function keepWords() {
    if (!st.bank) return;
    st.bank.entries.forEach(e => { if (st.words[e.id] && st.words[e.id] === st.borrowed[e.id]) return; /* shown from his other card, never counted twice */ if (st.words[e.id]) st.allWords[e.id] = st.words[e.id]; else delete st.allWords[e.id]; });
  }
  const wordsOf = bank => { const o = {}, ids = new Set(bank.entries.map(e => e.id)); Object.keys(st.allWords).forEach(id => { if (ids.has(id)) o[id] = st.allWords[id]; }); return o; };
  function markTabs() {
    const tab = st.side ? tabOfKey(st.side) : tabOfKey(st.main.key);
    document.querySelectorAll('#tabs .tab').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); b.removeAttribute('aria-disabled'); b.title = on ? '' : 'Open ' + (TAB_NAME[b.dataset.tab] || ''); });
    $('perekNow').textContent = tab === 'perek' ? ': ' + st.side.slice(1) : '';
  }
  async function useTab(tab, perek) {
    const want = tab === 'perek' ? 'b' + perek : (tab === 'booklet' ? 'booklet' : ''), perakim = tab === 'perek' ? await loadPerakim() : null;
    if (perakim && !perakim.perakim[perek]) throw new Error('no perek ' + perek);
    keepWords(); st.borrowed = {};
    if (st.side) st.main.profile = Object.assign({}, st.main.profile, { theme: st.profile.theme });
    if (!want || st.main.key === want) {   // back to the class list
      st.side = ''; st.bank = st.main.bank; st.words = wordsOf(st.bank); st.profile = st.main.profile;
    } else {
      const sideBank = perakim ? tagRoots(L.perekBank(perakim, perek, st.main.full)) : await bookletBank();
      st.side = want; st.bank = sideBank; if (perakim) { const pw = L.perekWords(sideBank, st.allWords, rank); st.words = pw.words; st.borrowed = pw.borrowed; } else st.words = wordsOf(sideBank);
      st.profile = E.updateProfile(sideBank, st.words, { start: perakim ? E.perekCheck(st.unlocked, perek).start : 1, theme: st.main.profile.theme, totalActiveSeconds: st.main.profile.totalActiveSeconds }).profile;
    }
    if (tab === 'perek' && perek) { try { localStorage.setItem('shorashimPerek', perek); } catch (e) { /* no storage */ } }
    st.hist = []; st.levelQueue = []; st.wallLevel = 0; st.knowLevel = 0; st.weekShown = 0;
    markTabs();
    if (!st.side && st.main.needTest) { show('v-pintro'); return; }
    renderHome();
  }

  /* ---------- points, streak, theme (inside Shorashim only) ---------- */
  const hud = () => { $('hud').classList.toggle('hidden', st.mode === 'place'); $('hudPts').textContent = '⭐ ' + st.pointsTotal; $('hudStreak').textContent = R.streakText(st.streak); $('topPts').textContent = '⭐ ' + st.pointsTotal; $('topStreak').textContent = '🔥 ' + st.streak; if (st.bank && st.profile) $('lvlTag').textContent = topName(); if (st.bank && st.profile && !$('side').classList.contains('hidden')) renderSide(); };
  const topName = () => (byWeek() ? 'Week ' + st.bank.week : 'Level ' + levelInfo().n);   // the Booklet always shows the week his class is in
  const STAR_AT = [1, 10, 25, 50, 100];   // words mastered (all levels) for 1..5 stars under My words on home
  /* His level, the same everywhere (top of the page, home, side): "Level 3: 3 of 5 mastered, 2 more to finish". A level is done only at 5 of 5. */
  function levelInfo(at) {
    const n = Math.max(1, Math.min(at || st.profile.level || 1, st.bank.levels.length)), ids = st.bank.levels[n - 1].ids;
    const m = ids.filter(id => E.statusOf(st.words[id]) === 'mastered').length, left = ids.length - m;
    return { n, ids, m, total: ids.length, left, text: m + ' of ' + ids.length + ' mastered' + (left ? ', ' + left + ' more to finish' : '. ' + lvWord() + ' done!') };
  }
  /* A short map of his levels: done (✓), where he is now, the next few, and the last. Never a long list. */
  function levelMap(box, ahead) {
    box.classList.toggle('weeks', byWeek() && !ahead); box.setAttribute('aria-label', byWeek() ? 'The weeks of the booklet' : 'My levels');
    if (byWeek()) return weekMap(box, !!ahead);
    const L = st.bank.levels.length, cur = levelInfo().n, done = n => ((st.profile && st.profile.completed) || []).includes(n) || n < (st.profile.start || 1);
    const doneCount = st.bank.levels.filter(l => done(l.n)).length, to = Math.min(L, cur + (ahead || 4)), out = [];
    if (doneCount) out.push('<span class="lvdone" title="Levels done">✓ ' + doneCount + ' ' + (doneCount === 1 ? 'level' : 'levels') + ' done</span>');
    for (let n = cur; n <= to; n++) out.push('<span class="lv' + (n === cur ? ' now' : (done(n) ? ' ok' : '')) + '"' + (n === cur ? ' aria-current="step"' : '') + '>' + (n === cur ? '<b>' + n + '</b><small>You are here</small>' : (done(n) ? '✓' : n)) + '</span>');
    if (to < L) out.push('<span class="lvmore">… ' + L + '</span>');
    box.innerHTML = '<span class="lvlabel">My levels</span>' + out.join('<i class="lvline" aria-hidden="true"></i>');
  }
  /* The Booklet: every week up to now, each with how many of its words he mastered. Tapping one shows its words. short = one line, for the "Week complete" card. */
  function weekMap(box, short) {
    const weeks = inOrder(st.bank.levels.map(l => l.n)).map(n => levelInfo(n)), shown = st.weekShown || 1, full = weeks.filter(w => !w.left).length;
    if (short) { box.innerHTML = '<span class="lvdone">✓ ' + full + ' of ' + weeks.length + (weeks.length === 1 ? ' week' : ' weeks') + ' done</span>'; return; }
    box.innerHTML = '<span class="lvlabel">Words mastered in each week</span>' + weeks.map(w => '<button type="button" class="weekbtn' + (w.left ? '' : ' ok') + (w.n === 1 ? ' now' : '') + (w.n === shown ? ' on' : '') + '" data-week="' + w.n + '"' + (w.n === shown ? ' aria-current="true"' : '')
      + ' aria-label="' + lvName(w.n) + (w.n === 1 ? ', this week' : '') + ', ' + w.m + ' of ' + w.total + ' mastered"><b>' + lvNum(w.n) + '</b><small>' + (w.left ? '' : '✓ ') + w.m + '/' + w.total + '</small></button>').join('');
  }
  function weekText() {
    if (!st.weekSet) return 'Your teacher has not set the week yet, so you start with Week 1.';
    const done = (st.profile.completed || []).includes(1), left = st.bank.entries.some(e => E.statusOf(st.words[e.id]) !== 'mastered');
    if (!done) return st.bank.week > 1 ? "This week's words first, then all the earlier weeks." : "These are this week's words.";
    return left ? 'This week is done! Now the words of the earlier weeks.' : "You know every word so far. Keep reviewing for Friday's test!";
  }
  function renderSide() {
    const li = levelInfo(), lvl = li.n, ids = li.ids, m = li.m;
    const done = id => E.statusOf(st.words[id]) === 'mastered';
    // the same level number as the top of the page, with how many of ITS words he has mastered
    $('sideLvl').textContent = lvName(lvl); $('sideLvlSub').textContent = li.text; $('sideBar').style.width = Math.round(100 * m / ids.length) + '%';
    renderSideNew();
    $('sideChips').innerHTML = ids.map((id, i) => done(id) ? '<button type="button" class="c10 on" data-id="' + esc(id) + '" title="mastered" aria-label="Word ' + (i + 1) + ', mastered">✓</button>' : '<button type="button" class="c10" data-id="' + esc(id) + '" aria-label="Word ' + (i + 1) + '">' + (i + 1) + '</button>').join('');
  }
  const themeOk = key => R.THEMES.some(t => t.key === key && (t.at === 0 || st.pointsTotal >= t.at || st.unlocked[R.keyOf('theme', t.key)]));
  const applyTheme = key => { document.body.dataset.theme = themeOk(key) ? key : 'classic'; };
  const rewardState = () => ({ total: st.pointsTotal, mastered: (w => Object.keys(w).filter(id => E.statusOf(w[id]) === 'mastered' && !w[id].pk && w[id] !== st.borrowed[id]).length)(Object.assign({}, st.allWords, st.words)) /* every tab counts */, bestStreak: st.bestStreak, completed: ((st.profile && st.profile.completed) || []).length });
  function savePoints() { if (!st.readOnly) st.store.savePoints({ total: st.pointsTotal, unlocked: st.unlocked }).catch(() => {}); }
  /* items he has just earned: remembered (never taken back) and announced */
  function checkUnlocks() {
    const fresh = R.newlyUnlocked(st.unlocked, rewardState());
    fresh.forEach(it => { st.unlocked[it.id] = Date.now(); });
    const shown = fresh.filter(it => !(it.kind === 'theme' && it.at === 0));
    if (st.round) st.round.unlocks = st.round.unlocks.concat(shown);
    return shown;
  }
  /* the new words of this round, Hebrew only (never the meaning), as a reminder of what the round is about */
  function renderSideNew() {
    const ids = (st.round && st.round.newIds) || [], on = ids.length > 0 && ['v-q', 'v-intro', 'v-meet'].some(v => !$(v).classList.contains('hidden'));
    $('sideNew').classList.toggle('hidden', !on); document.body.classList.toggle('side-new', on);
    if (on) $('sideNewWords').innerHTML = ids.slice(-6).map(id => '<span class="he" dir="rtl" lang="he">' + esc(ent(id).he) + '</span>').join('');
  }
  const unlockLine = list => list.length ? ' <span class="unlock">🎁 ' + (list.length > 2 ? list.length + ' new rewards!' : list.map(it => 'New ' + it.kind + ': ' + esc(it.name)).join(' · ')) + '</span>' : '';

  /* ---------- home ---------- */
  function renderHome() {
    pairsEnd(); st.mode = 'learn'; clearTimeout(st.autoTimer);
    const li = levelInfo(byWeek() ? st.weekShown || 1 : 0);   // the Booklet opens on this week; tapping another week shows its words
    $('lvlTag').textContent = topName();
    $('levelTitle').textContent = lvName(li.n); $('tiles').classList.toggle('weeks', byWeek());
    $('allWordsBtn').classList.toggle('hidden', tabOfKey(st.side) !== 'perek');
    renderShoreshBtn();
    const ids = li.ids, stat = id => E.statusOf(st.words[id]);
    const mastered = li.m;
    $('levelCount').textContent = li.text;
    $('levelBar').style.width = Math.round(100 * mastered / ids.length) + '%';
    $('tiles').innerHTML = ids.map(id => {
      const e = ent(id), s = stat(id), cls = s === 'mastered' ? 'm' : (s === 'new' ? 'new' : (s === 'needs' ? 'n' : 'l'));
      return `<div class="tile ${cls}" data-id="${esc(id)}" tabindex="0"><span class="he" dir="rtl" lang="he">${esc(e.he)}</span><span class="en">${s === 'new' ? '&nbsp;' : esc(e.en) + say(e.en, 'tiny')}</span></div>`;
    }).join('');
    const sm = E.summary(st.bank, st.words, st.profile);
    // said in words, never a bare "75 mastered": a boy on level 106 took that for his level (owner 2026-12-23)
    $('mwTotal').innerHTML = `<b>${sm.mastered}</b> ${sm.mastered === 1 ? 'word' : 'words'} mastered in all` + (byWeek() ? ' <small>' + (st.bank.week > 1 ? '(weeks 1 to ' + st.bank.week + ')' : '(week 1)') + '</small>' : '');
    $('counts').innerHTML = `<span class="chip l"><b>${sm.learning}</b> learning</span>` + (sm.needsWork ? `<span class="chip n"><b>${sm.needsWork}</b> need work</span>` : '');
    const stars = STAR_AT.filter(x => sm.mastered >= x).length;
    $('homeStars').textContent = '★'.repeat(stars) + '☆'.repeat(5 - stars); $('homeStars').setAttribute('aria-label', stars + ' of 5 stars');
    levelMap($('lvMap'));
    $('nextOpen').textContent = '';
    const next = pick();
    $('planText').textContent = byWeek() ? weekText() : Q.homeText({ reviews: E.reviewsDue(st.words, st.day), hasNew: !!next && next.reason === 'new' || hasFresh(), allDone: !next });
    $('startBtn').disabled = !next;
    renderRetestBtn();
    hud(); applyTheme(st.profile.theme);
    show('v-home');
  }
  /* The Shoresh mode (owner 2026-12-22): his own choice, closed until he mastered every word of the perek (Perakim) or finished a level (My Path, Booklet). */
  const shoreshNow = () => st.demo ? E.shoreshMode(st.bank, {}, { completed: st.bank.levels.map(l => l.n) }, false)   // a teacher shows it to the class: open at once
    : E.shoreshMode(st.bank, st.words, st.profile, tabOfKey(st.side) === 'perek');
  const wordsLeft = n => n + (n === 1 ? ' word' : ' words') + ' to go';
  function renderShoreshBtn() {
    const m = shoreshNow(), b = $('shoreshBtn');
    b.classList.toggle('hidden', !m.show); b.classList.toggle('locked', !m.open);
    b.innerHTML = m.open ? '🔍 Shoresh games' : '🔒 Shoresh games <small>' + wordsLeft(m.left) + '</small>';
  }
  function beginShoresh() {
    const m = shoreshNow();
    if (!m.open) return status('🔒 Master ' + m.left + ' more ' + (m.left === 1 ? 'word' : 'words') + ' to open it.', false, 5000);
    const items = Rd.planShoresh(m.ids.map(id => ({ id, root: ent(id).root })), { seen: st.shSeen, rand: Math.random });
    items.forEach(x => { st.shSeen[x.root] = (st.shSeen[x.root] || 0) + 1; });
    startRound(items.map(x => Object.assign({ activity: 'shoresh', reason: 'shoresh' }, x)), null);
  }
  /* Extra games (owner 2026-12-23): tracing and memory flip, only when he opens them himself, with words he already met. */
  const extraIds = () => E.speedPool(st.bank, st.words, st.day, Math.random);
  function extraPick() {
    st.mode = 'learn'; clearTimeout(st.autoTimer);
    const n = extraIds().length;
    document.querySelectorAll('.extrag').forEach(b => { const g = Rd.GAMES[b.dataset.g], shut = !Rd.available(b.dataset.g, st.pointsTotal); b.disabled = !n || shut; b.querySelector('small').textContent = shut ? '🔒 ' + g.unlock + ' ⭐' : ''; });
    $('pairsBtn').disabled = !n;
    $('extraNote').textContent = n ? 'Just for fun and practice. You do not need these games to go up a level.' : 'Play a round first, so you have words to play with.';
    hud(); show('v-extra');
  }
  function extraBegin(game) {
    const items = Rd.planExtra(game, extraIds()); if (!items.length) return extraPick();
    startRound(items, null, game);
  }

  /* ---------- Timed Matching (match.js): tap a Hebrew word and its meaning, against the clock. An extra game: no answers, points or mastery. ---------- */
  const TM = window.ShorashimMatch;
  const pairWords = () => {   // his own words that have a meaning to show: [the ones he is learning, his review words]
    const all = extraIds().map(id => ({ id, he: ent(id).he, en: ent(id).en })), known = w => E.statusOf(st.words[w.id]) === 'mastered';
    return [all.filter(w => !known(w)), all.filter(known)];
  };
  function pairsPick() {
    pairsEnd(); st.mode = 'learn'; clearTimeout(st.autoTimer);
    const [learning, review] = pairWords(), have = TM.distinct(learning.concat(review)).length;
    $('pairSizes').innerHTML = TM.sizes(have).map(s => { const best = TM.bestOf(st.unlocked, s.n);
      return '<button class="btn primary pairn" type="button" data-n="' + s.n + '"' + (s.more ? ' disabled' : '') + '><b>' + s.n + '</b> pairs<small>' + (s.more ? '🔒 ' + s.more + ' more ' + (s.more === 1 ? 'word' : 'words') : best ? '🏆 ' + TM.clock(best) : 'No time yet') + '</small></button>'; }).join('');
    $('pairSizes').querySelectorAll('.pairn').forEach(b => { b.onclick = () => pairsBegin(Number(b.dataset.n)); });
    $('pairNote').textContent = 'You have ' + have + ' ' + (have === 1 ? 'word' : 'words') + ' to play with. This game is just for fun and practice.';
    hud(); show('v-matchpick');
  }
  function pairsBegin(n) {
    const words = TM.pick(...pairWords(), n); if (words.length < n) return pairsPick();
    pairsEnd(); st.mode = 'pairs'; st.round = null; clock.reset();
    const g = st.pairs = { n, cards: TM.cards(words), left: n, first: null, at: 0, timer: 0 };
    $('pairBoard').className = 'pairboard n' + n;
    $('pairBoard').innerHTML = g.cards.map((c, i) => '<button class="paircard ' + c.lang + '" type="button" data-i="' + i + '"' + (c.lang === 'he' ? ' lang="he" dir="rtl"' : '') + '><span>' + esc(c.text).replace(/\//g, '/<wbr>') + '</span></button>').join('');   // a long "a/b/c" may go to a new line after each /
    $('pairBoard').querySelectorAll('.paircard').forEach(b => { b.onclick = () => pairsTap(Number(b.dataset.i)); });
    $('pairClock').textContent = TM.clock(0); $('pairCount').textContent = '0 of ' + n + ' matched';
    hud(); show('v-match'); pairsFit();
    g.at = Date.now(); g.timer = setInterval(() => { $('pairClock').textContent = TM.clock(pairsTime(g)); }, 100);
  }
  const pairsTime = g => Math.max(1, Math.floor((Date.now() - g.at) / 100));
  function pairsFit() {   // a long meaning gets smaller letters, so every card shows all of its words
    document.querySelectorAll('#pairBoard .paircard').forEach(b => { const s = b.firstElementChild; b.style.fontSize = ''; let px = parseFloat(getComputedStyle(b).fontSize);
      while (px > 12 && (s.scrollWidth > b.clientWidth - 8 || s.offsetHeight > b.clientHeight - 4)) { px -= 1; b.style.fontSize = px + 'px'; } });
  }
  function pairsTap(i) {
    const g = st.pairs; if (!g) return;
    const at = k => $('pairBoard').children[k], card = at(i);
    $('pairBoard').querySelectorAll('.no').forEach(b => b.classList.remove('no'));
    if (g.first === i) { g.first = null; card.classList.remove('on'); return card.removeAttribute('aria-pressed'); }
    const a = g.first === null ? null : g.cards[g.first], b = g.cards[i];
    if (!a || a.lang === b.lang) {   // the first of a pair, or he changes his mind to another card of the same language
      if (a) { at(g.first).classList.remove('on'); at(g.first).removeAttribute('aria-pressed'); }
      g.first = i; card.classList.add('on'); return card.setAttribute('aria-pressed', 'true');
    }
    const other = at(g.first); g.first = null; other.classList.remove('on'); other.removeAttribute('aria-pressed');
    if (!TM.isMatch(a, b)) return [card, other].forEach(x => x.classList.add('no'));
    [card, other].forEach(x => { x.classList.add('gone'); x.disabled = true; });
    g.left--; $('pairCount').textContent = (g.n - g.left) + ' of ' + g.n + ' matched';
    if (!g.left) pairsDone(g, pairsTime(g));
  }
  /* stops the clock; the time he practised is kept, nothing else */
  function pairsEnd() {
    const g = st.pairs; if (!g) return; st.pairs = null; clearInterval(g.timer);
    st.tot.seconds = Math.min(86400, st.tot.seconds + clock.take()); if (!st.readOnly) saveDaily();
  }
  function pairsDone(g, time) {
    pairsEnd(); st.mode = 'learn';
    const key = TM.bestKey(g.n), before = TM.bestOf(st.unlocked, g.n), demo = st.demo || st.readOnly, record = !demo && TM.beats(time, before);   // a teacher's demo keeps no time
    if (record) st.unlocked[key] = time;
    const say = (isRecord, best) => {
      $('pairTitle').textContent = isRecord ? '🏆 New record!' : 'Nice work!';
      $('pairBest').textContent = demo ? 'This is a demo: no time is saved.' : isRecord ? (before ? 'Your old best time was ' + TM.clock(before) + '.' : 'This is your first time for ' + g.n + ' pairs. Try to beat it!') : 'Your best time: ' + TM.clock(best);
    };
    $('pairTime').textContent = TM.clock(time); $('pairText').textContent = 'You matched all ' + g.n + ' pairs.'; say(record, before);
    $('pairAgain').onclick = () => pairsBegin(g.n);
    hud(); show('v-matchdone'); $('v-matchdone').dataset.run = ''; const run = $('v-matchdone').dataset.run = String(Date.now());
    if (record) st.store.saveBest(key, time).then(best => {   // he may have a faster time from another computer
      if (best >= time) return; st.unlocked[key] = best; if ($('v-matchdone').dataset.run === run) say(false, best);
    }).catch(() => status('Could not save. Check your connection.', true));
  }
  const hasFresh = () => { for (let n = st.profile.start || 1; n <= E.freshLevel(st.bank, st.words, st.profile); n++) for (const id of st.bank.levels[n - 1].ids) if (!st.words[id]) return true; return false; };

  /* ---------- Speed run: he picks 10, 25 or 50 of HIS OWN words (needs practice and learning first, then reviews) and taps the English, fast.
     The next word comes at once, there are no round breaks, and every answer is saved and counts toward mastery like any other. One finish screen at the end. ---------- */
  function speedPick() {
    st.mode = 'learn'; clearTimeout(st.autoTimer);
    const pool = E.speedPool(st.bank, st.words, st.day).length;
    document.querySelectorAll('.speedn').forEach(b => { b.disabled = !pool; });
    $('speedNote').textContent = pool ? 'You have ' + pool + ' ' + (pool === 1 ? 'word' : 'words') + ' to practice. Words that need practice come first.' : 'Play a round first, so you have words to practice.';
    hud(); show('v-speedpick');
  }
  function speedBegin(count) {
    const ids = E.speedQueue({ bank: st.bank, words: st.words, day: st.day, count, rand: Math.random });
    if (!ids.length) return speedPick();
    st.mode = 'speed'; st.hist = []; st.round = null; clock.reset();
    st.speed = { ids, i: 0, right: 0, answered: 0, mastered: 0, missed: [], startPts: st.pointsTotal, locked: false, unlocks: [] };
    speedNext();
  }
  function speedNext() {
    clearTimeout(st.autoTimer);
    const sp = st.speed; if (!sp) return;
    if (sp.i >= sp.ids.length) return speedDone();
    const id = sp.ids[sp.i], q = Q.build({ bank: st.bank, words: st.words, id, activity: 'heb_to_meaning', rand: Math.random });
    sp.cur = { id, q }; sp.locked = false;
    $('speedCount').textContent = 'Word ' + (sp.i + 1) + ' of ' + sp.ids.length;
    $('speedBar').style.width = Math.round(100 * sp.i / sp.ids.length) + '%';
    $('speedPrompt').innerHTML = '<span class="he" dir="rtl" lang="he">' + esc(ent(id).he) + '</span>' + hebPicHTML(id, 'heb_to_meaning');
    const pics = choicePics(q);
    $('speedChoices').innerHTML = q.choices.map(c => enChoice(c, pics)).join(''); markPics($('speedChoices'), pics);
    $('speedChoices').querySelectorAll('.choice').forEach(b => { b.onclick = () => speedAnswer(b.dataset.id); });
    $('v-speed').dataset.game = 'speed';
    show('v-speed');
  }
  function speedAnswer(pickId) {
    const sp = st.speed; if (!sp || sp.locked) return; sp.locked = true;
    const { id, q } = sp.cur, ok = pickId === q.answer, before = st.words[id];
    $('speedChoices').querySelectorAll('.choice').forEach(b => { b.disabled = true; if (b.dataset.id === q.answer) b.classList.add('right'); else if (b.dataset.id === pickId) b.classList.add('wrong'); });
    const w = E.applyAnswer(before || null, { activity: 'heb_to_meaning', correct: ok, day: st.day, gap: E.gapSince(st.hist, id) });
    st.words[id] = w; st.hist.push({ id, ok });
    const nowMastered = E.statusOf(before) !== 'mastered' && w.s === 'mastered';
    const pts = E.questionPoints(ok, 1, E.statusOf(before) === 'mastered' ? 'review' : 'learn');
    st.answered++; st.tot.planned++; st.tot.done++; st.points += pts; st.pointsTotal += pts; st.tot.points += pts;
    sp.answered++; if (ok) { sp.right++; st.right++; st.tot.right++; } else sp.missed.push(id);
    if (nowMastered) { sp.mastered++; saveProfile(); }
    tick(); sp.unlocks = sp.unlocks.concat(checkUnlocks()); hud();
    if (!st.readOnly) { st.store.saveWord(id, w).catch(() => status('Could not save. Check your connection.', true)); savePoints(); saveDaily(); }
    sp.i++;
    st.autoTimer = setTimeout(speedNext, ok ? 250 : 900);   // a right answer goes on at once; a wrong one shows the right answer for a moment
  }
  function speedDone() {
    clearTimeout(st.autoTimer);
    const sp = st.speed; st.speed = null; st.mode = 'learn';
    if (!sp || !sp.answered) return renderHome();
    tick(); saveProfile(); if (!st.readOnly) { savePoints(); saveDaily(); }
    const lines = [];
    st.levelQueue.splice(0).forEach(l => lines.push('<li>🏅 ' + lvName(l) + ' complete!</li>'));
    sp.unlocks.forEach(u => lines.push('<li>🎁 New ' + esc(u.kind) + ': ' + esc(u.name) + '</li>'));
    $('speedTitle').textContent = 'You knew ' + sp.right + ' of ' + sp.answered + '!';
    $('spK').textContent = sp.right + '/' + sp.answered; $('spP').textContent = '+' + (st.pointsTotal - sp.startPts); $('spM').textContent = sp.mastered;
    $('speedEvents').innerHTML = lines.join('');
    $('speedMiss').innerHTML = sp.missed.map(id => '<span dir="auto">' + esc(ent(id).he) + ' = ' + esc(ent(id).en) + '</span>').join('');
    $('speedMiss').classList.toggle('hidden', !sp.missed.length);
    hud(); show('v-speeddone');
  }

  /* ---------- My Words Wall: every word he has mastered right now, newest first, a tile that flips; words that slipped back to learning leave it ---------- */
  /* ---------- Words I know: a level picker, that level's words as cards (Hebrew with nekudos, 🔊). He taps the words he already knows:
     they are NOT mastered, they start learning at once and are mastered by right answers in the meaning games. Tap again to unpick.
     Each tap is saved to his account at once. ---------- */
  /* Level buttons, 20 at a time with ‹ and › (there are 137 levels of 5: never a wall of buttons) */
  function levelChips(ns, on, word) {
    const at = Math.max(0, ns.indexOf(on)), from = Math.floor(at / 20) * 20, arrow = (i, t, name) => (ns[i] ? '<button type="button" class="lvgo" data-lv="' + ns[i] + '" aria-label="' + name + '">' + t + '</button>' : '');
    return arrow(from - 1, '‹', 'Earlier ' + lvWord().toLowerCase() + 's') + ns.slice(from, from + 20).map(n => '<button type="button" data-lv="' + n + '" class="' + (n === on ? 'on' : '') + '"' + (n === on ? ' aria-current="true"' : '') + ' aria-label="' + lvName(n) + '">' + (word || '') + lvNum(n) + '</button>').join('') + arrow(from + 20, '›', 'Later ' + lvWord().toLowerCase() + 's');
  }
  function renderKnow() {
    st.mode = 'learn'; clearTimeout(st.autoTimer);
    const L = st.bank.levels.length;
    if (!(st.knowLevel >= 1 && st.knowLevel <= L)) st.knowLevel = levelInfo().n;
    const picked = Object.keys(st.words).filter(id => E.isPicked(st.words[id])).length;
    $('knowCount').textContent = picked ? picked + (picked === 1 ? ' word picked' : ' words picked') : '';
    $('knowLv').innerHTML = '<span class="lvlabel">' + lvWord() + '</span>' + levelChips(inOrder(st.bank.levels.map(l => l.n)), st.knowLevel);
    $('knowLv').querySelectorAll('[data-lv]').forEach(b => { b.onclick = () => { st.knowLevel = Number(b.dataset.lv); renderKnow(); }; });
    $('knowBox').innerHTML = st.bank.levels[st.knowLevel - 1].ids.map(id => {
      const e = ent(id), w = st.words[id], s = E.statusOf(w), pk = E.isPicked(w);
      const tag = s === 'mastered' ? '<span class="ktag m">✓ Mastered</span>' : (pk ? '<span class="ktag p">✋ I know it</span>' : (w ? '<span class="ktag l">Learning</span>' : ''));
      const can = s !== 'mastered' && (!w || pk);
      return '<div class="kcard' + (pk ? ' picked' : '') + (s === 'mastered' ? ' m' : (w && !pk ? ' l' : '')) + '"><button type="button" class="kpick" data-id="' + esc(id) + '"' + (can ? '' : ' disabled') + ' aria-pressed="' + pk + '"><span class="he" dir="rtl" lang="he">' + esc(e.he) + '</span>' + tag + '</button>' + say(e.en, 'tiny') + '</div>';
    }).join('');
    $('knowBox').querySelectorAll('.kpick:not([disabled])').forEach(b => { b.onclick = () => toggleKnown(b.dataset.id); });
    hud(); show('v-know');
  }
  function toggleKnown(id) {
    if (st.readOnly) return;
    const w = st.words[id], was = E.isPicked(w);
    const next = was ? E.unpickKnown(w) : E.pickKnown(w, st.day);
    if (next) st.words[id] = next; else delete st.words[id];
    const save = next ? st.store.saveWord(id, next) : st.store.removeWord(id);
    save.then(() => status(was ? 'Taken off your known words.' : 'Added. It joins your games right away.', false, 2500)).catch(() => { if (w) st.words[id] = w; else delete st.words[id]; renderKnow(); status('Could not save. Check your connection.', true); });
    renderKnow();
  }

  function renderWall() {
    st.mode = 'learn'; clearTimeout(st.autoTimer);
    const all = E.wallWords(st.bank, st.words), levels = inOrder(Array.from(new Set(all.map(x => x.level))));
    if (!levels.includes(st.wallLevel)) st.wallLevel = 0;
    $('wallCount').textContent = all.length + (all.length === 1 ? ' word' : ' words') + ' mastered!';
    $('wallFilter').innerHTML = levels.length > 1 ? ['<button type="button" data-lv="0" class="' + (st.wallLevel === 0 ? 'on' : '') + '">All</button>'].join('') + levelChips(levels, st.wallLevel, levels.length > 8 ? '' : lvWord() + ' ') : '';
    $('wallFilter').classList.toggle('hidden', levels.length < 2);
    const list = st.wallLevel ? all.filter(x => x.level === st.wallLevel) : all;
    $('wallBox').innerHTML = list.length ? list.map(x => {
      const e = ent(x.id), pic = pictureOf(x.id);
      return '<div class="wtile" data-id="' + esc(x.id) + '" style="--h:' + ((x.level * 57) % 360) + '" tabindex="0" role="button" aria-pressed="false" aria-label="' + esc(String(e.en)) + ', tap to flip">'
        + '<div class="wface wfront"><div class="wpic">' + (pic ? Pics.html(pic, '') : '🖼️') + '</div><span class="he" dir="rtl" lang="he">' + esc(e.he) + '</span></div>'
        + '<div class="wface wback"><span class="en">' + esc(e.en) + '</span>' + say(e.en) + '</div></div>';
    }).join('') : '<p class="wallempty">' + (all.length ? 'No words in this level yet.' : 'No words mastered yet. Play a round and your first word lands here!') + '</p>';
    hud(); show('v-wall');
  }
  function flipTile(t) { const on = t.classList.toggle('flip'); t.setAttribute('aria-pressed', on ? 'true' : 'false'); }

  /* ---------- rewards screen: new games, themes and badges ---------- */
  function renderRewards() {
    const have = k => R.earned(rewardState()).includes(k) || !!st.unlocked[k];
    const row = it => { const ok = have(it.id); return `<li class="rw${ok ? ' on' : ''}"><span class="ic">${it.icon}</span><span class="nm">${esc(it.name)}</span><span class="st">${ok ? '✓' : '🔒 ' + (it.at != null ? it.at + ' points' : 'keep going')}</span></li>`; };
    $('rwPts').textContent = '⭐ ' + st.pointsTotal + ' points';
    const cat = R.catalog();
    $('rwGames').innerHTML = cat.filter(c => c.kind === 'game').map(row).join('');
    $('rwThemes').innerHTML = cat.filter(c => c.kind === 'theme').map(t => { const ok = have(t.id), cur = (st.profile.theme || 'classic') === t.key; return `<li class="rw${ok ? ' on' : ''}"><button type="button" class="themebtn${cur ? ' cur' : ''}" data-theme="${t.key}" ${ok ? '' : 'disabled'}><span class="ic">${t.icon}</span><span class="nm">${esc(t.name)}</span><span class="st">${cur ? '✓ in use' : (ok ? 'Use' : '🔒 ' + t.at + ' points')}</span></button></li>`; }).join('');
    $('rwBadges').innerHTML = cat.filter(c => c.kind === 'badge').map(row).join('');
    $('rwThemes').querySelectorAll('[data-theme]').forEach(b => b.onclick = () => { st.profile = Object.assign({}, st.profile, { theme: b.dataset.theme }); applyTheme(b.dataset.theme); saveProfile(); renderRewards(); });
    show('v-rewards');
  }

  /* ---------- a round: about 9 questions, each a different game ---------- */
  const styleNow = () => { const b = st.round && st.round.plan && Rd.blockAt(st.round.plan, st.round.n + 1); return b ? b.game : ''; };   // the game style this question of the round is played in
  const pick = () => E.pickNext({ bank: st.bank, words: practiceWords(), profile: st.profile, day: st.day, rand: Math.random, hist: st.hist, sinceMaint: st.sinceMaint, sinceGame: st.sinceGame, allowed: Rd.STYLE_ACTIVITIES[styleNow()], skipIds: st.round ? st.round.skipIds : [] });

  /* ---------- Quick review (owner 2026-12-22): after every 3 rounds, before the next one, 10 to 15 of his OLD words come fast: Hebrew, one tap on the
     meaning, a 5 second bar per word, no Next. Answers count like in a speed run, but one wrong tap on a mastered word only brings it back sooner
     (engine: quick). Time running out shows the answer: no point, not wrong, and the word comes back in the next Quick review. ---------- */
  const REVIEW_EVERY = 3, ANSWER_MS = { right: 250, wrong: 900, late: 1300 };
  // rounds finished, counted on this device (the saved summary has no round count, and adding one would need a database rules change)
  const roundsKey = () => 'shorashimRounds:' + (st.demo ? 'teacher-demo' : String(sessionStorage.getItem('b3Games_studentId') || ''));
  const roundsDone = () => { try { return Number(localStorage.getItem(roundsKey())) || 0; } catch (e) { return ((st.summary && st.summary.sessions) || 0); } };
  const countRound = () => { try { localStorage.setItem(roundsKey(), String(roundsDone() + 1)); } catch (e) { /* private mode */ } };
  // the words he was slow on and the last round a Quick review came before, on this device (no database field for it)
  const quickKey = () => 'shorashimQuick:' + (st.demo ? 'teacher-demo' : String(sessionStorage.getItem('b3Games_studentId') || ''));
  const quickNote = () => { let n = null; try { n = JSON.parse(localStorage.getItem(quickKey()) || 'null'); } catch (e) { /* private mode */ } n = n || st.quickNote || {}; return { slow: Array.isArray(n.slow) ? n.slow : [], at: Number(n.at) || 0 }; };
  const keepQuick = change => { const n = st.quickNote = Object.assign(quickNote(), change); try { localStorage.setItem(quickKey(), JSON.stringify(n)); } catch (e) { /* private mode */ } };
  const markSlow = (id, slow) => { const l = quickNote().slow.filter(x => x !== id); if (slow) l.push(id); keepQuick({ slow: l.slice(-200) }); };
  const reviewIds = () => E.quickQueue({ bank: st.bank, words: st.words, slow: quickNote().slow, rand: Math.random });
  function reviewDue() { const n = roundsDone(); return n > 0 && n % REVIEW_EVERY === 0 && quickNote().at !== n && reviewIds().length > 0; }
  function review(then) {
    const ids = reviewIds(); keepQuick({ at: roundsDone() });
    st.mode = 'review'; st.hist = []; st.round = null; clock.reset();
    st.rv = { ids, i: 0, right: 0, answered: 0, ms: 0, missed: [], startPts: st.pointsTotal, unlocks: [], then, locked: false };
    reviewNext();
  }
  function reviewNext() {
    clearTimeout(st.autoTimer);
    const rv = st.rv; if (!rv) return;
    if (rv.i >= rv.ids.length) return reviewDone();
    const id = rv.ids[rv.i], q = Q.build({ bank: st.bank, words: st.words, id, activity: 'heb_to_meaning', rand: Math.random }), pics = choicePics(q);
    rv.cur = { id, q }; rv.locked = false;
    $('rvCount').textContent = (rv.i + 1) + ' of ' + rv.ids.length;
    $('rvPrompt').innerHTML = '<span class="he" dir="rtl" lang="he">' + esc(ent(id).he) + '</span>' + hebPicHTML(id, 'heb_to_meaning');
    $('rvChoices').innerHTML = q.choices.map(c => enChoice(c, pics)).join(''); markPics($('rvChoices'), pics);
    $('rvChoices').querySelectorAll('.choice').forEach(b => { b.onclick = () => reviewAnswer(b.dataset.id); });
    show('v-review'); reviewClock();
  }
  /* the short bar of this word; it starts again when he comes back to a tab he left */
  function reviewClock() {
    const rv = st.rv, bar = $('rvBar'); rv.t0 = Date.now();
    if (rv.anim) rv.anim.cancel();
    rv.anim = bar.animate ? bar.animate([{ width: '100%' }, { width: '0%' }], { duration: E.QUICK.wordMs, fill: 'forwards' }) : null;
    st.autoTimer = setTimeout(() => {
      if (!document.hidden) return reviewAnswer(null);
      document.addEventListener('visibilitychange', () => { if (st.rv === rv && !rv.locked) reviewClock(); }, { once: true });
    }, E.QUICK.wordMs);
  }
  /* pickId = the answer he tapped, or null when the time ran out */
  function reviewAnswer(pickId) {
    const rv = st.rv; if (!rv || rv.locked) return; rv.locked = true; clearTimeout(st.autoTimer);
    const { id, q } = rv.cur, late = pickId === null, ok = pickId === q.answer, before = st.words[id], ms = Math.min(E.QUICK.wordMs, Date.now() - rv.t0);
    if (rv.anim) rv.anim.pause();
    rv.ms += ms; rv.i++;
    $('rvChoices').querySelectorAll('.choice').forEach(b => { b.disabled = true; if (b.dataset.id === q.answer) b.classList.add('right'); else if (b.dataset.id === pickId) b.classList.add('wrong'); });
    if (!ok) rv.missed.push(id);
    markSlow(id, late || (ok && ms > E.QUICK.slowMs));   // a wrong one is remembered with the word itself
    if (!late) {
      const w = E.applyAnswer(before, { activity: 'heb_to_meaning', correct: ok, day: st.day, gap: E.gapSince(st.hist, id), quick: true });
      const pts = E.questionPoints(ok, 1, E.statusOf(before) === 'mastered' ? 'review' : 'learn');
      st.words[id] = w; st.hist.push({ id, ok });
      st.answered++; st.tot.planned++; st.tot.done++; st.points += pts; st.pointsTotal += pts; st.tot.points += pts;
      rv.answered++; if (ok) { rv.right++; st.right++; st.tot.right++; }
      if (E.statusOf(before) !== 'mastered' && w.s === 'mastered') saveProfile();
      tick(); rv.unlocks = rv.unlocks.concat(checkUnlocks()); hud();
      if (!st.readOnly) { st.store.saveWord(id, w).catch(() => status('Could not save. Check your connection.', true)); savePoints(); saveDaily(); }
    }
    st.autoTimer = setTimeout(reviewNext, late ? ANSWER_MS.late : (ok ? ANSWER_MS.right : ANSWER_MS.wrong));
  }
  /* Skip review: straight on to the round. What he already answered stays. */
  function reviewEnd() {
    clearTimeout(st.autoTimer);
    const rv = st.rv; st.rv = null; st.mode = 'learn'; if (!rv) return;
    if (rv.anim) rv.anim.cancel();
    if (rv.answered) { tick(); saveProfile(); if (!st.readOnly) { savePoints(); saveDaily(); } }
    return rv;
  }
  function reviewDone() {
    const rv = reviewEnd(); if (!rv) return;
    const secs = Math.max(1, Math.round(rv.ms / 1000));
    $('rvTitle').textContent = rv.right + ' of ' + rv.ids.length + ' in ' + secs + (secs === 1 ? ' second!' : ' seconds!');
    $('rvPts').textContent = '+' + (st.pointsTotal - rv.startPts) + ' ⭐';
    $('rvEvents').innerHTML = rv.unlocks.slice(0, 2).map(u => '<li>🎁 New ' + esc(u.kind) + ': ' + esc(u.name) + '</li>').join('');
    $('rvMiss').innerHTML = rv.missed.map(id => '<span dir="auto">' + esc(ent(id).he) + ' = ' + esc(ent(id).en) + '</span>').join('');
    $('rvMiss').classList.toggle('hidden', !rv.missed.length);
    $('rvGo').onclick = () => rv.then();
    hud(); show('v-rvdone');
  }

  function begin() {
    if (reviewDue()) return review(() => begin());
    startRound(null, Rd.planRound({ total: st.pointsTotal, last: st.lastStyle, counts: E.playCounts(st.bank, practiceWords(), st.profile, st.day) }));
  }
  /* sh = the questions of a Shoresh mode round (his words are never changed in it), or null for a normal round played by plan; extra = the extra game sh is a round of */
  function startRound(sh, plan, extra) {
    st.again = extra ? () => extraBegin(extra) : (sh ? beginShoresh : begin); if (sh) plan = Rd.planOf(sh);
    st.mode = 'learn'; st.hist = []; st.sinceMaint = 0; st.sinceGame = 0; st.answered = 0; st.right = 0; st.points = 0; st.masteredNow = 0; st.events = []; st.streak = 0;
    st.round = { n: 0, sh, extra: extra || '', plan, size: Rd.planSize(plan), used: [], right: 0, asked: 0, newWords: 0, startPts: st.pointsTotal, mastered: [], unlocks: [], levelUps: [], best: 0, skipIds: [], skipped: [], skips: 0 };
    clock.reset();
    $('unsureBtn').classList.add('hidden'); $('stopBtn').classList.remove('hidden'); $('skipBtn').classList.remove('hidden');
    next();
  }
  function endGame() { clearTimeout(st.autoTimer); if (st.stopGame) { try { st.stopGame(); } catch (e) { /* already stopped */ } st.stopGame = null; } }

  function next() {
    endGame();
    if (st.levelQueue.length) return levelUp(st.levelQueue.shift());
    if (st.round.n >= st.round.size) return finishRound();
    const item = st.round.sh ? st.round.sh[st.round.n] : pick();
    if (!item) return finishRound();
    st.item = item;
    if (!st.words[item.id] && item.reason === 'new' && !item.shown) return intro(item);   // a brand-new word: he meets it first (the whole batch, one after another)
    ask(item);
  }

  const Pics = window.ShorashimPics;
  const pictureOf = id => Pics ? Pics.approvedOf(st.pictures, id) : '';   // only an owner-approved picture; a word without one shows none
  /* The picture on a Hebrew word (owner 2026-12-23): a help while the word is new, in every activity; gone for the question that would master it (engine
     needsPicture), back after a miss. Never in the level test and never in the Shoresh mode. act = the activity the answer will be saved as. */
  const helpPic = (id, act) => (st.mode === 'place' || (st.round && st.round.sh && !st.round.extra) || !E.needsPicture(st.words[id], act, E.gapSince(st.hist, id)) ? '' : pictureOf(id));
  const hebPicHTML = (id, act) => { const u = Pics ? helpPic(id, act) : ''; return u ? Pics.choicePicHTML(u).replace('class="cpic', 'class="hpic cpic') : ''; };
  /* Hebrew answers (he sees the English and picks the Hebrew): a picture on every one, or on none, so a lone picture never points at the right answer */
  function hebPics(q) {
    if (!Pics || !q || !helpPic(q.target, q.activity)) return null;
    const pics = Pics.choicePics(st.pictures, q.choices.map(c => c.id)); if (!pics) return null;
    return Object.keys(pics).reduce((o, id) => { o[id] = Pics.choicePicHTML(pics[id]).replace('class="cpic', 'class="hpic cpic'); return o; }, {});
  }
  // a picture that does not load leaves just the word; among Hebrew answers all of them go, so what is left never gives the answer away
  document.addEventListener('error', ev => { const p = ev.target && ev.target.closest && ev.target.closest('.hpic'); if (!p) return; const set = p.closest('#choices, .choices.rc, #arena'); (set ? set.querySelectorAll('.hpic') : [p]).forEach(x => x.remove()); }, true);
  const flashData = (id, buttons) => { const e = ent(id); return { he: e.he, en: e.en, deco: st.deco[id] || '', pic: helpPic(id, 'flash'), onDeco: url => { st.deco[id] = url; }, buttons }; };
  const gameCtx = onDone => ({ say, onDone, B, heb: id => hebPicHTML(id, st.act), hebPics, play: id => sayWord(ent(id).he, ent(id).en), points: () => st.pointsTotal, choicePics, enChoice, markPics });

  /* Pictures on the English answers (owner 2026-12-20): in every Hebrew-to-English multiple choice (word check, rounds, word race, speed run)
     each answer shows the approved picture of ITS OWN word beside the meaning, all the same size, with its own 🔊 that only speaks (never answers).
     All or nothing: one answer without an approved picture, or one picture that does not load, and the whole question shows none,
     so a picture can never give the answer away. The English and the 🔊 always stay. Nothing about the words asked or the scoring changes. */
  function choicePics(q) { if (q && q.type === 'heb_to_meaning' && helpPic(q.target, q.activity)) return null;   // the picture is on the Hebrew word: the same picture on its answer would leave nothing to read
    return Pics && q && q.type === 'heb_to_meaning' && Array.isArray(q.choices) ? Pics.choicePics(st.pictures, q.choices.map(c => c.id)) : null; }
  function enChoice(c, pics) {
    const pic = pics && pics[c.id] ? Pics.choicePicHTML(pics[c.id]) : '';
    if (!pic) return '<div class="cw hasSay"><button type="button" class="choice" data-id="' + esc(c.id) + '">' + esc(c.label) + '</button>' + say(c.label) + '</div>';
    return '<div class="cw hasSay hasPic"><button type="button" class="choice withpic" data-id="' + esc(c.id) + '">' + pic + '<span class="ctext">' + esc(c.label) + '</span></button>' + say(c.label) + '</div>';
  }
  /* box = the answers' box. data-pics says what he sees ("on" or "off", for the browser tests); a picture that fails takes them all away */
  function markPics(box, pics) {
    if (!box) return;
    box.dataset.pics = pics ? 'on' : 'off';
    if (!pics) return;
    const drop = () => {
      if (box.dataset.pics !== 'on') return;
      box.dataset.pics = 'off';
      box.querySelectorAll('.cpic').forEach(x => x.remove());
      box.querySelectorAll('.withpic').forEach(x => x.classList.remove('withpic'));
      box.querySelectorAll('.hasPic').forEach(x => x.classList.remove('hasPic'));
    };
    box.querySelectorAll('.cpic img').forEach(img => { img.addEventListener('error', drop, { once: true }); if (img.complete && !img.naturalWidth) drop(); });
  }

  /* turning the flashcard of a new word counts as its first type ('flash'); it is not spaced out, so it never counts as a spaced answer */
  function introCounted(item) {
    if (st.words[item.id] || st.mode !== 'learn') return;
    st.words[item.id] = E.applyAnswer(null, { activity: 'flash', correct: true, day: st.day, gap: 0 });
    st.hist.push({ id: item.id, ok: true });
    if (!st.readOnly) st.store.saveWord(item.id, st.words[item.id]).catch(() => status('Could not save. Check your connection.', true));
  }

  /* A new word: he meets it on the Meet screen (its shoresh, meaning, picture, 🔊, words built from it). New words come in batches
     (engine batchOf): the whole batch is met one after another, and only then do the round's games start, with all of them together. */
  function intro(item) {
    const r = B && B.rootOfItem({ front: ent(item.id).he, english: ent(item.id).en });
    st.round.newWords++;
    if (!(st.round.newIds || []).includes(item.id)) st.round.newIds = (st.round.newIds || []).concat(item.id);
    const batch = E.batchOf(st.bank, item.id), pos = batch.indexOf(item.id), last = batch.slice(pos + 1).every(id => st.words[id]);
    meet(item, r, () => { item.shown = true; introCounted(item); next(); }, { pos: pos + 1, of: batch.length, last });
  }

  const hebrewPrompt = q => q.prompt.he ? `<span class="he" dir="rtl" lang="he">${esc(q.prompt.he)}</span>${hebPicHTML(q.target, q.activity)}` : `<span class="en">${esc(q.prompt.en)}</span><button type="button" class="btn ghost speak" id="again" data-say="${esc(q.prompt.en)}" aria-label="Hear ${esc(q.prompt.en)}">🔊 Hear it</button>`;
  const hebChoice = (c, hp) => `<div class="cw"><button type="button" class="choice he${hp && hp[c.id] ? ' hepic' : ''}" data-id="${esc(c.id)}" dir="rtl" lang="he">${esc(c.label)}${(hp && hp[c.id]) || ''}</button></div>`;   // a Hebrew answer: no 🔊; pictures only while the word is new
  const choiceHTML = (q, pics) => { const hp = q.type !== 'heb_to_meaning' ? hebPics(q) : null; return q.choices.map(c => q.type !== 'heb_to_meaning' ? hebChoice(c, hp) : enChoice(c, pics)).join(''); };
  function showChoices(q, label) {
    st.q = q; st.act = q.activity; $('qText').textContent = label + q.text;
    const pics = choicePics(q);
    $('qPrompt').innerHTML = hebrewPrompt(q); $('choices').innerHTML = choiceHTML(q, pics); markPics($('choices'), pics);
    $('choices').querySelectorAll('.choice').forEach(b => b.onclick = () => choose(b.dataset.id));
    ['choices', 'qPrompt'].forEach(id => $(id).classList.remove('hidden'));
  }

  /* One question on screen. item = { id, activity, reason }; in the placement test it is a plain multiple choice with "Not sure" and no feedback. */
  function ask(item) {
    endGame();
    const place = st.mode === 'place', R0 = st.round;
    st.item = item; st.locked = false; st.act = ''; st.resolved = false; $('skipBtn').disabled = false;
    if (!place) R0.n++;
    $('feedback').innerHTML = ''; $('feedback').className = 'feedback';
    $('nextBtn').classList.add('hidden'); $('unsureBtn').disabled = false;
    $('qPrompt').innerHTML = ''; $('gameBoard').innerHTML = ''; $('gameBoard').classList.remove('done');
    ['choices', 'matchBoard', 'gameBoard', 'qPrompt'].forEach(id => $(id).classList.add('hidden'));
    if (!place) {
      $('qBarWrap').classList.add('hidden'); $('segs').classList.remove('hidden'); R0.marks = R0.marks || [];
      // counted per game: "Question 2 of 5" inside "Game 1 of 2", never the whole round, so a game is never more than 5 in a row
      const bp = (R0.plan && Rd.blockPos(R0.plan, R0.n)) || { i: 0, of: 1, q: R0.n, n: R0.size }, first = R0.n - bp.q;   // first: questions before this game
      $('roundNo').textContent = 'Round ' + (((st.summary && st.summary.sessions) || 0) + 1) + (bp.of > 1 ? ' · Game ' + (bp.i + 1) + ' of ' + bp.of : '');
      $('qCount').textContent = bp.n === 1 && Rd.BOARDS.includes(bp.game) ? 'One board' : 'Question ' + bp.q + ' of ' + bp.n; $('qCount').dataset.n = String(R0.n);
      $('segs').innerHTML = Array.from({ length: bp.n }, (_, k) => { const i = first + k; return '<i class="' + (i < R0.n - 1 ? (R0.marks[i] === false ? 'miss' : 'ok') : (i === R0.n - 1 ? 'cur' : '')) + '"></i>'; }).join('');
    }
    if (R0 && R0.extra) $('qText').textContent = '';
    const total = st.pointsTotal, styleNow2 = () => { const b = R0.plan && Rd.blockAt(R0.plan, R0.n); return b ? b.game : ''; };   // R0.n is already this question's number
    let game = place ? (item.activity === 'meaning_to_heb' ? 'mc2' : 'mc') : (item.game && R0.sh ? item.game : Rd.gameFor({ style: styleNow2(), activity: item.activity, total }));
    const words = place ? {} : st.words, build = a => Q.build({ bank: st.bank, words, id: item.id, activity: a, rand: Math.random });
    // the Shoresh mode only: its questions already carry their game and shoresh
    const shoresh = place || !R0.sh || R0.extra ? null : (game === 'findshoresh' ? B.buildFindQuestion({ learned: [item.root], rand: Math.random }) : B.buildSpotRound({ rootId: item.root, rand: Math.random }));
    // a shoresh game for a shoresh he has not met yet: the "Meet the shoresh" screen comes first
    const rootNow = shoresh ? B.BY_ID.get(item.root) : null;
    if (rootNow && !metRoot(rootNow.id)) return meet(item, rootNow, () => go());
    go();
    function go() {
    let gq = null;
    if (game === 'memory' || game === 'truefalse') { gq = Q.buildGame({ bank: st.bank, words, id: item.id, game, rand: Math.random }); if (!gq) game = 'mc'; }
    if (game === 'drag') { gq = Q.buildDrag({ bank: st.bank, words, id: item.id, day: st.day, rand: Math.random }); if (!gq) game = 'match'; }
    if (!place) R0.used.push(game);
    const meta = Rd.GAMES[game], board = $('gameBoard'), fin = res => result(res), label = place ? '' : meta.icon + ' ' + meta.name + ': ';
    $('qText').textContent = '';
    if (game === 'mc' || game === 'mc2' || game === 'odd') showChoices(build(game === 'mc' ? 'heb_to_meaning' : (game === 'mc2' ? 'meaning_to_heb' : 'odd_one_out')), label);
    else if (game === 'match') {
      const q = build('match');
      if (q.type !== 'match') showChoices(q, label);
      else { st.q = q; st.act = 'match'; $('qText').textContent = meta.icon + ' Match each Hebrew word to its meaning.'; $('matchBoard').classList.remove('hidden'); renderMatch(q); }
    } else if (game === 'memory' || game === 'truefalse') {
      st.q = gq; st.act = Rd.ACTIVITY_OF[game]; $('qText').textContent = label + R.GAMES.find(g => g.key === game).how; board.classList.remove('hidden'); st.stopGame = G[game](board, gq, gameCtx(fin));
    } else if (game === 'drag') {
      st.q = gq; st.act = 'match'; $('qText').textContent = meta.icon + ' Drag each Hebrew word onto its meaning.'; board.classList.remove('hidden'); st.stopGame = G.drag(board, gq, gameCtx(fin));
    } else if (game === 'race' || game === 'shoot' || game === 'whack' || game === 'catch') {
      const q = build(game === 'race' ? Rd.raceActivity(item.activity) : 'meaning_to_heb');
      st.q = q; st.act = q.activity; $('qText').textContent = label + (game === 'race' ? 'answer before the robot finishes.' : (game === 'whack' ? 'whack the Hebrew sign that means the word.' : 'find the Hebrew word that means this.'));
      board.classList.remove('hidden'); st.stopGame = G[game](board, q, gameCtx(fin));
    } else if (game === 'findshoresh' || game === 'spotwords') {
      st.q = { type: game }; st.act = 'shoresh'; $('qText').textContent = meta.icon + ' ' + meta.name;
      board.classList.remove('hidden'); st.stopGame = G[game](board, shoresh, gameCtx(fin));
    } else {   // flash, trace: practice (points and practice credit, never right or wrong)
      st.q = { type: game }; st.act = game; $('qText').textContent = meta.icon + ' ' + meta.name;
      const e = ent(item.id); board.classList.remove('hidden');
      if (game === 'trace') st.stopGame = G.trace(board, { he: e.he, en: e.en, pic: hebPicHTML(item.id, 'trace') }, gameCtx(fin));
      else st.stopGame = G.flash(board, flashData(item.id, [{ label: 'I knew it ✓', cls: 'primary', res: { effort: true, points: 3 } }, { label: 'Still learning', cls: 'ghost', res: { effort: true, points: 3 } }]), gameCtx(fin));
    }
    $('v-q').dataset.game = game;   // for the browser tests
    show('v-q');
    }
  }

  /* ---------- Meet the shoresh: before a new shoresh's games, the shoresh big (the word with nekudos, its root letters marked), its meaning,
     its picture, a 🔊 he presses (nothing plays by itself) and 2-3 real words built from it. Shown once per shoresh (remembered on this device). ---------- */
  const metKey = () => 'shorashimMet:' + (st.demo ? 'teacher-demo' : String(sessionStorage.getItem('b3Games_studentId') || ''));
  const metList = () => { try { return JSON.parse(localStorage.getItem(metKey()) || '[]'); } catch (e) { return []; } };
  const metRoot = id => metList().includes(id);
  const markMet = id => { try { const l = metList(); if (!l.includes(id)) { l.push(id); localStorage.setItem(metKey(), JSON.stringify(l.slice(-500))); } } catch (e) { /* private mode */ } };
  /* batch = a brand-new word (owner 2026-12-23): the word, its picture and translation, a 🔊, and "say it 3 times"; no mic and no checking. */
  function meet(item, r, then, batch) {
    if (batch) r = null;   // the shoresh has its own Meet screen, before the Shoresh games
    const e = ent(item.id), plain = s => String(s || '').replace(/[\u0591-\u05C7]/g, '');
    $('meetHead').textContent = batch ? 'New word ' + batch.pos + ' of ' + batch.of : 'Meet the shoresh';
    $('meetGo').textContent = batch ? 'I said it 3 times ✓' : 'Got it, let\'s play';
    $('meet3').classList.toggle('hidden', !batch); $('v-meet').classList.toggle('newword', !!batch);
    ['meetRootLine', 'meetFormsHead', 'meetForms'].forEach(id => $(id).classList.toggle('hidden', !r));
    if (!r) { $('meetHe').textContent = e.he; $('meetRoot').textContent = ''; $('meetForms').innerHTML = ''; }
    const same = r ? r.forms.find(f => plain(f.he) === plain(e.he)) : null;
    $('meetHe').innerHTML = same && B ? B.highlightHTML(Object.assign({}, same, { he: same.he }), esc, 'sh-root') : esc(e.he);
    if (r) $('meetRoot').textContent = r.disp;
    $('meetEn').textContent = e.en; $('meetSay').innerHTML = batch ? `<button type="button" class="say big" data-say="${esc(e.en)}" data-sayhe="${esc(e.he)}" aria-label="Hear the word and its translation">🔊</button>` : say(e.en);
    const pic = pictureOf(item.id); $('meetPic').classList.toggle('hidden', !pic); $('meetPic').textContent = '';   // only an approved https picture (pictureOf)
    if (pic) $('meetPic').innerHTML = Pics.html(pic, e.en);
    const forms = r ? r.forms.filter(f => plain(f.he) !== plain(e.he)).slice(0, 3) : [];
    $('meetForms').innerHTML = forms.map(f => '<div class="meetform"><span class="he" dir="rtl" lang="he">' + (B ? B.highlightHTML(f, esc, 'sh-root') : esc(f.he)) + '</span><span class="mfen">' + esc(f.gloss || '') + '</span></div>').join('');
    $('meetGo').onclick = () => { if (r) markMet(r.id); then(); };
    show('v-meet');
  }

  function choose(id) {
    if (st.locked) return; st.locked = true;
    const ok = id === st.q.answer;
    $('unsureBtn').disabled = true;
    $('choices').querySelectorAll('.choice').forEach(b => {
      b.disabled = true;
      if (st.mode === 'place') { if (b.dataset.id === id) b.classList.add('sel'); return; }   // a test does not show the right answer
      if (b.dataset.id === st.q.answer) b.classList.add('right'); else if (b.dataset.id === id) b.classList.add('wrong');
    });
    result({ ok });
  }
  function unsure() { if (st.locked) return; st.locked = true; $('unsureBtn').disabled = true; $('choices').querySelectorAll('.choice').forEach(b => { b.disabled = true; }); result({ ok: false }); }

  function renderMatch(q) {
    const get = id => q.pairs.find(p => p.id === id);
    $('matchHe').innerHTML = q.hebOrder.map(id => `<button type="button" class="choice he${hebPicHTML(id, 'match') ? ' hepic' : ''}" data-k="${esc(id)}" dir="rtl" lang="he">${esc(get(id).he)}${hebPicHTML(id, 'match')}</button>`).join('');
    $('matchEn').innerHTML = q.enOrder.map(id => `<div class="cw hasSay"><button type="button" class="choice" data-k="${esc(id)}">${esc(get(id).en)}</button>${say(get(id).en)}</div>`).join('');
    let sel = null, left = q.pairs.length, wrong = false; const missed = new Set();
    const all = () => $('matchBoard').querySelectorAll('.choice');
    all().forEach(b => b.onclick = () => {
      if (b.classList.contains('done')) return;
      const isHe = b.closest('#matchHe') !== null;
      if (!sel || sel.closest('.col') === b.closest('.col')) { if (sel) sel.classList.remove('sel'); sel = b; b.classList.add('sel'); return; }
      const a = isHe ? b : sel, e = isHe ? sel : b;
      sel.classList.remove('sel');
      if (a.dataset.k === e.dataset.k) { a.classList.add('done'); e.classList.add('done'); left--; }
      else { missed.add(a.dataset.k); if (a.dataset.k === q.target || e.dataset.k === q.target) wrong = true; [a, e].forEach(x => x.classList.add('wrong')); setTimeout(() => [a, e].forEach(x => x.classList.remove('wrong')), 500); }
      sel = null;
      if (!left) { st.locked = true; result({ ok: !wrong, pairs: q.pairs.map(p => ({ id: p.id, ok: !missed.has(p.id) })) }); }
    });
  }

  /* The other pairs of a finished board count too (owner 2026-12-23), each like its own answer. Only words he has already met: a new word is always
     introduced first. scored = Match (right or wrong); memory flip gives practice credit only. Returns { points, mastered }. */
  function creditPairs(pairs, scored) {
    const out = { points: 0, mastered: 0 }, R0 = st.round, saved = {};
    const rows = (pairs || []).filter(p => p.id !== st.item.id && st.words[p.id]).map(p => Object.assign({ gap: E.gapSince(st.hist, p.id) }, p));   // every gap as it was before this board
    rows.forEach(p => {
      const before = st.words[p.id];
      const w = scored ? E.applyAnswer(before, { activity: 'match', correct: p.ok, day: st.day, gap: p.gap }) : E.practice(before, { activity: 'match', day: st.day, gap: p.gap });
      st.words[p.id] = saved[p.id] = w; st.hist.push({ id: p.id, ok: scored ? p.ok : true });
      if (!scored) return;
      out.points += E.questionPoints(p.ok, 1, 'review');
      st.answered++; st.tot.planned++; st.tot.done++; R0.asked++;
      if (p.ok) { st.right++; st.tot.right++; R0.right++; }
      if (E.statusOf(before) !== 'mastered' && w.s === 'mastered') { st.masteredNow++; out.mastered++; R0.mastered.push(p.id); }
    });
    if (!st.readOnly && rows.length) st.store.saveWords(saved).catch(() => status('Could not save. Check your connection.', true));
    return out;
  }

  /* every game ends here: placement goes on by itself; a round question is recorded, celebrated and (right) goes on by itself or (wrong) waits for Next */
  function result(res) {
    if (st.mode === 'place') return placeAnswered(!!res.ok);
    // a practice game (memory flip, tracing, flashcard) is never right or wrong, whatever it reports: points and practice credit only
    if (res.effort || !Rd.countsTowardMastery($('v-q').dataset.game)) return effortDone(res);
    record(!!res.ok, res);
  }

  /* "Skip this activity": ends this game style and goes on in a DIFFERENT style, in the same round. The question counts as neither right nor wrong (no answer,
     no points, no streak change, no mastery), so the word is simply asked again later, in another game. Only the count per style is kept, for the teacher. */
  function skip() {
    const R0 = st.round, item = st.item;
    if (st.mode !== 'learn' || !R0 || !item || st.resolved) return;
    st.resolved = true; $('skipBtn').disabled = true;
    const style = $('v-q').dataset.game || '';
    endGame();
    R0.skipIds.push(item.id); R0.skipped.push(style); R0.skips++;
    if (R0.extra) { R0.sh = R0.sh.filter((x, i) => i !== R0.n - 1); R0.plan = Rd.planOf(R0.sh); R0.size = R0.sh.length; }   // his own choice of game: only this word is skipped
    else if (R0.sh) { R0.sh = Rd.skipShoresh(R0.sh, R0.n); R0.plan = Rd.planOf(R0.sh); R0.size = R0.sh.length; }
    else R0.plan = Rd.skipBlock(R0.plan, R0.n, { total: st.pointsTotal, avoid: R0.skipped, counts: E.playCounts(st.bank, practiceWords(), st.profile, st.day) });
    if (!R0.sh) R0.size = Rd.planSize(R0.plan);   // a board is one question, another game five
    R0.n--;   // the skipped slot is played again with another word and style, so the round keeps its length (a Shoresh round goes on to its other game, or ends)
    if (!st.readOnly && Rd.GAMES[style]) st.store.addSkip(style).catch(() => {});
    status('⏭ Skipped. Let\'s try something different.', false, 2500);
    next();
  }

  /* a practice game (memory flip, tracing, flashcard): never right or wrong, but finishing it gives the word practice credit (E.practice: a spaced step, never the last one) */
  function effortDone(res) {
    const item = st.item, pts = Math.max(1, Math.min(10, Math.round(Number(res && res.points) || 3))), g = Rd.GAMES[$('v-q').dataset.game]; st.resolved = true; $('skipBtn').disabled = true;
    if (st.mode === 'learn' && item) {
      const w = E.practice(st.words[item.id] || null, { activity: E.ACTIVITIES.includes(st.act) ? st.act : undefined, day: st.day, gap: E.gapSince(st.hist, item.id) });
      st.words[item.id] = w;
      if (!st.readOnly) st.store.saveWord(item.id, w).catch(() => status('Could not save. Check your connection.', true));
      creditPairs(res && res.pairs, false);
    }
    st.hist.push({ id: item.id, ok: true }); st.sinceMaint++; st.sinceGame = (g && g.from === 'new') ? 0 : st.sinceGame + 1;   // a fun game resets the "quick game" count, as a scored one does
    st.points += pts; st.pointsTotal += pts; st.tot.points += pts; tick();
    const fresh = checkUnlocks();
    $('feedback').innerHTML = 'Nice! <span class="gain">+' + pts + ' ⭐</span>' + unlockLine(fresh);
    $('feedback').className = 'feedback right celebrate';
    hud(); savePoints(); saveDaily();
    st.autoTimer = setTimeout(next, RIGHT_PAUSE);
  }

  /* One answer in a round: the engine decides, then it is saved right away (per word). */
  function record(ok, res) {
    const item = st.item, before = st.words[item.id], R0 = st.round, act = st.act; st.resolved = true; $('skipBtn').disabled = true;
    // the first question right after a word is introduced is never "spaced out", so it does not count toward mastery
    const gap = (!before && item.reason === 'new') ? 0 : E.gapSince(st.hist, item.id);
    const w = R0.sh ? before : E.applyAnswer(before || null, { activity: act, correct: ok, day: st.day, gap });   // the Shoresh mode never changes his words
    if (!R0.sh) st.words[item.id] = w;
    const more = R0.sh ? { points: 0, mastered: 0 } : creditPairs(res && res.pairs, true);
    st.hist.push({ id: item.id, ok });
    const lastGame = Rd.GAMES[R0.used[R0.used.length - 1]];
    st.sinceMaint = (item.reason === 'review' || item.reason === 'filler') ? 0 : st.sinceMaint + 1;
    st.sinceGame = (act === 'match' || (lastGame && lastGame.from === 'new')) ? 0 : st.sinceGame + 1;
    st.streak = ok ? st.streak + 1 : 0; st.bestStreak = Math.max(st.bestStreak, st.streak); R0.best = Math.max(R0.best, st.streak);
    const nowMastered = !R0.sh && E.statusOf(before) !== 'mastered' && w.s === 'mastered';
    const ex = R.extras({ ok, streak: st.streak, nowMastered });
    const pts = E.questionPoints(ok, 1, R0.sh ? 'review' : item.reason) + ex.bonus + ((res && res.bonus) || 0) + more.points;
    st.answered++; st.tot.planned++; st.tot.done++; st.points += pts; st.pointsTotal += pts; st.tot.points += pts; R0.asked++;
    R0.marks = R0.marks || []; R0.marks[R0.n - 1] = !!ok;
    if (ok) { st.right++; st.tot.right++; R0.right++; }
    if (nowMastered) { st.masteredNow++; R0.mastered.push(item.id); }
    if (nowMastered || more.mastered) saveProfile();   // a level can be completed right now, so it is checked right now
    tick();
    const e = ent(item.id), fresh = checkUnlocks();
    const trMsg = document.getElementById('trMsg'); if (trMsg) trMsg.classList.add('hidden');   // the answer line below says it; both together do not fit a small window
    const head = ok ? esc(Q.pickFrom(Q.RIGHT)) : esc(Q.pickFrom(Q.WRONG)) + ' <span class="fbhe" dir="rtl" lang="he">' + esc(e.he) + '</span> = <span class="fben">' + esc(e.en) + '</span>';
    $('feedback').innerHTML = head + ' ' + say(e.en, 'tiny') + ' <span class="gain">+' + pts + ' ⭐</span>'
      + (nowMastered ? ' <span class="mastered">⭐ Mastered! 🎉</span>' : '') + ex.notes.filter(n => !/Mastered/.test(n)).map(n => ' <span class="note">' + esc(n) + '</span>').join('') + unlockLine(fresh);
    $('feedback').className = 'feedback ' + (ok ? 'right celebrate' : 'wrong');
    hud();
    if (!st.readOnly) { if (!R0.sh) st.store.saveWord(item.id, w).catch(() => status('Could not save. Check your connection.', true)); savePoints(); saveDaily(); }
    if (st.answered % 10 < 1 + (more.points ? 3 : 0)) saveProfile();
    if (ok) st.autoTimer = setTimeout(next, nowMastered || fresh.length || st.levelQueue.length ? BIG_PAUSE : RIGHT_PAUSE);   // no Next button after a right answer
    else { $('nextBtn').classList.remove('hidden'); $('nextBtn').disabled = false; $('nextBtn').focus(); }   // a wrong answer stays on screen until he presses Next
  }

  /* only time he was really practising counts (active-time.js): a tab left open, or a boy who walks away, adds nothing */
  function tick() {
    const d = clock.take(); st.tot.seconds = Math.min(86400, st.tot.seconds + d);
    // tick() runs once per answer: homework.js counts it toward a Shorashim homework item (does nothing outside homework mode)
    try { window.dispatchEvent(new CustomEvent('shorashim-practice', { detail: { seconds: d } })); } catch (e) { /* old browser */ }
  }

  function saveDaily() {
    const t = st.tot;
    st.store.saveDaily(st.day, { planned: Math.min(1000, t.planned), done: Math.min(1000, t.done), right: Math.min(1000, t.right), seconds: t.seconds, points: Math.min(100000, t.points) }).catch(() => {});
  }
  function saveProfile() {
    const up = E.updateProfile(st.bank, st.words, st.profile);
    st.profile = Object.assign({}, up.profile, { lastActive: Date.now(), totalActiveSeconds: Math.min(999999999, (st.profile.totalActiveSeconds || 0) + Math.max(0, st.tot.seconds - st.secSaved)) });
    st.secSaved = st.tot.seconds;
    st.events = st.events.concat(up.events);
    up.events.forEach(ev => { if (ev.type === 'levelUp') { st.levelQueue.push(ev.level); st.pointsTotal += R.LEVEL_BONUS; st.points += R.LEVEL_BONUS; st.tot.points += R.LEVEL_BONUS; if (st.round) st.round.levelUps.push(ev.level); } });
    if (up.events.length) { checkUnlocks(); hud(); savePoints(); }
    if (st.readOnly) return;
    if (st.side || byWeek()) {   // Booklet / Perakim: their steps come from the words he mastered, nothing of My Path changes but the theme and his time
      const at = st.main.saved ? 'saved' : 'profile';   // the Booklet as the class's own list: what was saved from its old levels stays as it is
      const main = st.main[at] = Object.assign({}, st.main[at], { theme: st.profile.theme, lastActive: st.profile.lastActive, totalActiveSeconds: st.profile.totalActiveSeconds });
      const keep = E.savedProfile(main); if (keep.startBy !== 'test' && keep.startBy !== 'teacher') { delete keep.start; delete keep.startBy; delete keep.placedAt; }
      st.store.saveProfile(keep).catch(() => status('Could not save.', true));
      if (!st.side) { const s = E.summary(st.bank, st.words, st.profile); st.store.saveSummary({ mastered: s.mastered, learning: s.learning, needsWork: s.needsWork, level: st.bank.week, lastActive: st.profile.lastActive, totalActiveSeconds: st.profile.totalActiveSeconds }).catch(() => {}); }
      return;
    }
    st.main.profile = st.profile;
    const sm = E.summary(st.bank, st.words, st.profile);
    // a start level is only ever saved with its source (the test or the teacher); a default one in memory is never written
    const toSave = E.savedProfile(st.profile); if (toSave.startBy !== 'test' && toSave.startBy !== 'teacher') { delete toSave.start; delete toSave.startBy; delete toSave.placedAt; }
    st.store.saveProfile(toSave).catch(() => status('Could not save.', true));
    st.store.saveSummary({ mastered: sm.mastered, learning: sm.learning, needsWork: sm.needsWork, level: sm.level, lastActive: st.profile.lastActive, totalActiveSeconds: st.profile.totalActiveSeconds }).catch(() => {});
  }

  function levelUp(n) {
    const size = (st.bank.levels[n - 1] || { ids: [] }).ids.length, nextLv = levelInfo().n;
    $('luText').textContent = '🎉 ' + lvName(n) + ' complete! 🎉';
    const hard = (st.bank.levels[n - 1] || { ids: [] }).ids.filter(id => E.statusOf(st.words[id]) !== 'mastered').length;   // passed with his last hard words still open (engine: lastWords)
    $('luSub').textContent = (hard ? 'You worked hard! ' + (hard === 1 ? '1 word' : hard + ' words') + ' will keep coming until you know ' + (hard === 1 ? 'it' : 'them') + '.' : 'You mastered all ' + size + ' words.') + ' +' + R.LEVEL_BONUS + ' ⭐';
    levelMap($('luMap'), 2);
    $('luGo').textContent = (byWeek() ? !(st.profile.completed || []).includes(nextLv) : nextLv > n) ? (byWeek() ? 'On to ' : 'Start ') + lvName(nextLv) + ' →' : 'Continue';
    $('luGo').onclick = () => next();
    show('v-levelup');
  }

  /* the end of a round: points, stars, new words learned; then Play another round or Stop */
  function finishRound() {
    endGame();
    const R0 = st.round; tick(); saveProfile(); if (R0 && R0.asked && !R0.sh) countRound();
    if (!R0.sh && R0.plan && R0.plan.length) st.lastStyle = R0.plan[R0.plan.length - 1].game;   // the next round starts on a different style
    if (!st.readOnly) { savePoints(); saveDaily(); }
    st.summary = Object.assign({}, st.summary, { sessions: ((st.summary && st.summary.sessions) || 0) + 1 });
    const n = Rd.stars(R0.right, R0.asked), gained = st.pointsTotal - R0.startPts;
    $('doneStars').innerHTML = [1, 2, 3].map(i => '<span class="star' + (i <= n ? ' on' : '') + '">' + (i <= n ? '★' : '☆') + '</span>').join(''); $('doneStars').setAttribute('aria-label', n + ' of 3 stars');
    $('doneTitle').textContent = R0.extra && R0.n ? 'Nice playing!' : !R0.asked ? 'See you next time!' : (n === 3 ? 'Excellent work!' : (n === 2 ? 'Great job!' : 'Good try!'));
    $('doneText').textContent = R0.asked ? 'You finished another round.' : '';
    $('stC').textContent = R0.right + '/' + R0.asked; $('stP').textContent = '+' + gained; $('stN').textContent = R0.mastered.length;
    $('doneEvents').classList.toggle('hidden', !R0.asked);
    const lines = [];
    if (R0.newWords) lines.push('<li>🌱 ' + esc(Rd.newWordsText(R0.newWords)) + '</li>');
        if (R0.best >= 3) lines.push('<li>🔥 Best streak: ' + R0.best + ' in a row</li>');
    R0.levelUps.forEach(l => lines.push('<li>🏅 ' + lvName(l) + ' complete!</li>'));
    R0.unlocks.forEach(u => lines.push('<li>🎁 New ' + esc(u.kind) + ': ' + esc(u.name) + '</li>'));
    // at most 4 lines, so the card always fits on one screen (owner 2026-12-13)
    const MAXL = 4, shown = lines.length > MAXL ? lines.slice(0, MAXL - 1).concat('<li class="evmore">🎁 + ' + (lines.length - MAXL + 1) + ' more prizes: see My rewards</li>') : lines;
    $('doneEvents').innerHTML = shown.join('');
    $('moreBtn').classList.toggle('hidden', !R0.sh && !pick());
    st.round = null; hud();
    show('v-done');
  }

  /* ---------- placement test (first time, or when the teacher asks for a retake): plain questions, no feedback, goes on by itself ---------- */
  function placeBegin(from, resume) {
    st.mode = 'place'; st.retest = Number(from) || 0; st.pl = resume || E.placementStart(st.bank, from); clock.reset(); st.round = null;
    $('nextBtn').classList.add('hidden'); $('unsureBtn').classList.remove('hidden'); $('stopBtn').classList.add('hidden'); $('skipBtn').classList.add('hidden'); hud();
    placeNext();
  }
  function placeNext() {
    const q = E.placementNext(st.pl, st.bank, Math.random, st.retest ? st.words : null);
    if (!q) { st.pl.done = true; return placeFinish(); }
    st.plQ = q;
    $('qBarWrap').classList.remove('hidden'); $('segs').classList.add('hidden'); $('roundNo').textContent = '';
    const n = st.pl.asked.length; if (st.retest) keepTest();
    $('qBar').style.width = Math.min(95, Math.round(100 * n / (n + 15))) + '%';   // how long the test is depends on him, so the bar slows down and never looks finished too early
    $('qCount').textContent = 'Word check: word ' + (n + 1);
    ask({ id: q.id, activity: q.activity, reason: 'place' });
  }
  function placeAnswered(ok) {
    st.pl = E.placementAnswer(st.pl, st.plQ, ok); if (st.retest) keepTest();
    setTimeout(() => (st.pl.done ? placeFinish() : placeNext()), 350);
  }
  function placeFinish() {
    const known = E.placementKnown(st.pl), fresh = {};
    known.forEach(id => { if (!st.words[id]) { fresh[id] = E.placedWord(st.day, 'heb_to_meaning'); st.words[id] = fresh[id]; } });
    if (st.retest) return retestFinish(fresh, known.length);
    delete st.profile.startSaved; delete st.profile.startRaw;   // a new first test (or the teacher's retake) gives a new start
    st.profile = Object.assign({}, st.profile, { completed: [], start: st.pl.start, startBy: 'test', placedAt: Math.max(Date.now(), (Number(st.teacher && st.teacher.retakeAt) || 0) + 1) });  // never older than the retake he was asked for (clocks differ)
    st.tot.seconds = Math.min(86400, st.tot.seconds + clock.take());
    if (!st.readOnly && Object.keys(fresh).length) st.store.saveWords(fresh).catch(() => status('Could not save. Check your connection.', true));
    st.mode = 'learn';
    st.main.needTest = false;
    saveProfile();
    $('pdoneText').textContent = 'You start at Level ' + st.profile.level + '.';
    $('pdoneSub').textContent = known.length ? 'You already knew ' + known.length + (known.length === 1 ? ' word' : ' words') + '. They will come back once in review, just to be sure.' : 'We will learn the words one step at a time.';
    show('v-pdone');
  }

  /* An unfinished test is kept on this computer after every answer, so a boy whose page closed goes on where he stopped, and it does not cost him
     another try (owner 2026-12-23). For the same day, list and tab only; it cannot be started over. */
  const testKey = () => 'shorashimTest:' + String(sessionStorage.getItem('b3Games_studentId') || '') + ':' + (st.side || 'main');
  const bankTag = () => st.bank.entries.length + '-' + st.bank.levels.length + '-' + E.placementTag(st.bank);
  function keepTest() { if (st.readOnly) return; try { localStorage.setItem(testKey(), JSON.stringify({ day: st.retestDay, no: st.retestNo || 0, from: st.retest, bank: bankTag(), pl: st.pl })); } catch (e) { /* no storage */ } }
  function dropTest() { try { localStorage.removeItem(testKey()); } catch (e) { /* no storage */ } }
  function keptTest() {
    if (st.readOnly) return null;
    try {
      const t = JSON.parse(localStorage.getItem(testKey()) || 'null');
      if (!t || !t.pl || t.day !== S.schoolDay() || t.bank !== bankTag() || !(t.from >= 1)) return null;
      if (!onPerek() && E.retests(st.unlocked).some(r => r.day === t.day && r.n === t.no && r.to)) return null;   // he finished it on another computer
      return t;
    } catch (e) { return null; }
  }
  const onPerek = () => /^b\d+$/.test(st.side), perekNo = () => st.side.slice(1);
  const checkedToday = () => { const at = E.perekCheck(st.unlocked, perekNo()).at; return !!at && S.schoolDay(new Date(at)) === S.schoolDay(); };

  /* ---------- "Test my level again" (owner 2026-12-16): he asks for it himself. The same test, from his current level and up. Only moves him up,
     never down; nothing he mastered is touched. Once a day: starting it uses up the day, so it cannot be restarted until it goes well. ---------- */
  const testsLeft = () => E.testsLeft(st.main.profile, st.unlocked, S.schoolDay(), st.main.profile.placedAt ? S.schoolDay(new Date(st.main.profile.placedAt)) : '');
  function renderRetestBtn() {
    const b = $('retestBtn'), here = (!st.side || onPerek()) && !byWeek() && levelInfo().n < st.bank.levels.length, open = here && !!keptTest();   // My Path and each perek, and not at the last level
    const used = here && !open && (onPerek() ? checkedToday() : !testsLeft());
    b.classList.toggle('hidden', !here); $('knowBtn').classList.toggle('wide', !here);
    b.disabled = used; b.classList.toggle('used', used);
    $('retestTxt').textContent = open ? 'Finish my test' : used ? (onPerek() ? 'Checked today' : 'You can test again tomorrow') : (onPerek() ? 'Check what I know' : 'Test my level again');
  }
  function retestIntro() {
    const kept = keptTest(), left = onPerek() ? (checkedToday() ? 0 : 1) : testsLeft(); if ((st.side && !onPerek()) || (!left && !kept)) return renderHome();
    $('rintroTitle').textContent = kept ? 'Finish my test' : onPerek() ? 'Check what I know in Perek ' + perekNo() : 'Test my level again';
    $('rstartBtn').textContent = kept ? 'Go on with my test' : 'Start the test';
    $('rintroRule').textContent = kept ? 'You already answered ' + kept.pl.asked.length + (kept.pl.asked.length === 1 ? ' word.' : ' words.') + ' You go on from there, and it is still the same test.' : onPerek() ? 'You can do this once a day in each perek. Words you know are skipped.' : (left === 1 ? 'This is your last test for today.' : 'You can take ' + left + ' more tests today.') + ' Once you start, finish it.';
    $('rintroLvl').textContent = 'Level ' + levelInfo().n; $('rstartBtn').disabled = false;
    show('v-rintro');
  }
  async function retestBegin() {
    const from = levelInfo().n, day = S.schoolDay(), kept = keptTest(); $('rstartBtn').disabled = true;
    st.retestDay = day;
    if (kept) { st.retestNo = kept.no; return placeBegin(kept.from, kept.pl); }
    if (onPerek()) { st.retestNo = 0; return placeBegin(from); }
    try {
      Object.assign(st.unlocked, await st.store.readUnlocked());   // he may have tested in another tab or on another computer
      if (!testsLeft()) return renderHome();
      const which = st.retestNo = E.nextTest(st.unlocked, day), key = E.retestKey(day, which, from), at = Date.now();
      await st.store.saveRetest(key, at); st.unlocked[key] = at;
    } catch (e) { console.error(e); $('rstartBtn').disabled = false; return status('Could not start. Check your connection.', true); }
    placeBegin(from);
  }
  function retestFinish(fresh, knew) {
    const perek = onPerek(), began = st.retest, to = Math.max(began, st.pl.start), at = Math.max(Date.now(), (Number(st.profile.placedAt) || 0) + 1);
    const key = perek ? E.perekKey(perekNo(), to) : E.retestKey(st.retestDay, st.retestNo, began, to), from = Math.max(began, levelInfo().n);   // he may have moved up since he began it
    dropTest();
    st.retest = 0; st.unlocked[key] = at;
    if (to > from) st.profile = perek ? Object.assign({}, st.profile, { start: to }) : E.raiseStart(st.profile, to);
    st.tot.seconds = Math.min(86400, st.tot.seconds + clock.take());
    if (!st.readOnly) {
      st.store.saveRetest(key, at).catch(() => status('Could not save. Check your connection.', true));
      if (Object.keys(fresh).length) st.store.saveWords(fresh).catch(() => status('Could not save. Check your connection.', true));
    }
    st.mode = 'learn';
    saveProfile();
    const n = Math.max(0, to - from);
    $('pdoneText').textContent = n ? '🎉 You moved up ' + n + (n === 1 ? ' level!' : ' levels!') : 'You stay on Level ' + from + '.';
    $('pdoneSub').textContent = n ? 'From Level ' + from + ' to Level ' + to + '. You keep every word you mastered.' + (knew ? ' The words you knew will come back once in review.' : '')
      : 'Good try! You keep every word you mastered. Practice some more, and you can test again ' + (!perek && testsLeft() ? 'today.' : 'tomorrow.');
    show('v-pdone');
  }

  /* The class of a teacher demo: the link's class, else the class he picked for the whole site. Only his own classes. */
  function demoClass(account) {
    const owner = (account.access || {}).role === 'admin', own = ((account.access || {}).classIds || []).filter(id => id !== '*');
    const asked = new URLSearchParams(location.search).get('class') || '', ok = id => /^[A-Za-z0-9_-]{1,64}$/.test(id) && (owner || own.includes(id));
    const site = window.B3MultiplayerIdentity ? window.B3MultiplayerIdentity.siteClass(account.user.uid, own, owner) : '';
    return { workspaceId: window.B3_WORKSPACE_ID || 'b3-2026', classId: [asked, site, own[0] || '', owner ? 'et' : ''].find(ok) || '' };
  }

  /* ---------- start ---------- */
  async function start() {
    let studentId = String(sessionStorage.getItem('b3Games_studentId') || '').trim();
    $('who').textContent = String(sessionStorage.getItem('b3Games_studentName') || '');
    $('startBtn').onclick = () => begin();
    $('nextBtn').onclick = () => next();
    $('stopBtn').onclick = () => { endGame(); if (st.round) st.round.n = st.round.size; next(); };
    $('unsureBtn').onclick = () => unsure();
    $('skipBtn').onclick = () => skip();
    document.querySelectorAll('#tabs .tab').forEach(b => { b.onclick = () => tabClick(b); });
    $('lvMap').onclick = ev => { const b = ev.target.closest('[data-week]'); if (b) { st.weekShown = Number(b.dataset.week); renderHome(); } };
    $('perakimBox').onclick = ev => { const b = ev.target.closest('[data-perek]'); if (b) useTab('perek', b.dataset.perek).catch(e => { console.error(e); status('Could not open that perek. Please try again.', true); }); };
    $('perakimBack').onclick = () => { if (!st.side && st.main.needTest) show('v-pintro'); else renderHome(); };
    $('allWordsBtn').onclick = () => renderAllWords(); $('allBack').onclick = () => renderHome();
    $('tiles').onclick = ev => { if (ev.target.closest('[data-say]')) return; const t = ev.target.closest('.tile[data-id]'); if (t) wordHint(t.dataset.id); };
    $('tiles').onkeydown = ev => { if (ev.key !== 'Enter' && ev.key !== ' ') return; const t = ev.target.closest('.tile[data-id]'); if (t) { ev.preventDefault(); wordHint(t.dataset.id); } };
    $('sideChips').onclick = ev => { const c = ev.target.closest('.c10[data-id]'); if (c) wordHint(c.dataset.id); };
    document.querySelectorAll('[data-hint]').forEach(el => { el.onclick = () => status(el.dataset.hint, false, 4000); el.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); status(el.dataset.hint, false, 4000); } }; });
    $('moreBtn').onclick = () => (st.again || begin)();
    $('shoreshBtn').onclick = () => beginShoresh();
    $('extraBtn').onclick = () => extraPick(); $('extraBack').onclick = () => renderHome(); document.querySelectorAll('.extrag').forEach(b => { b.onclick = () => extraBegin(b.dataset.g); });
    $('pairsBtn').onclick = () => pairsPick(); $('pairPickBack').onclick = () => extraPick(); $('pairStop').onclick = () => pairsPick(); $('pairOther').onclick = () => pairsPick(); $('pairHome').onclick = () => renderHome(); window.addEventListener('resize', () => { if (st.pairs) pairsFit(); });
    $('finishBtn').onclick = () => renderHome();
    $('pstartBtn').onclick = () => placeBegin();
    $('retestBtn').onclick = () => retestIntro(); $('rstartBtn').onclick = () => retestBegin(); $('rbackBtn').onclick = () => renderHome();
    $('pgoBtn').onclick = () => renderHome();
    $('rewardsBtn').onclick = () => renderRewards();
    $('speedBtn').onclick = () => speedPick();
    $('wallBtn').onclick = () => renderWall();
    $('knowBtn').onclick = () => renderKnow(); $('knowBack').onclick = () => renderHome();
    document.querySelectorAll('.speedn').forEach(b => { b.onclick = () => speedBegin(Number(b.dataset.n)); });
    $('speedPickBack').onclick = () => renderHome();
    $('speedStop').onclick = () => speedDone();
    $('rvSkip').onclick = () => { const rv = reviewEnd(); if (rv) rv.then(); };
    $('speedAgain').onclick = () => speedPick();
    $('speedHome').onclick = () => renderHome();
    $('wallBack').onclick = () => renderHome();
    $('wallFilter').onclick = ev => { const b = ev.target.closest('[data-lv]'); if (b) { st.wallLevel = Number(b.dataset.lv) || 0; renderWall(); } };
    $('wallBox').onclick = ev => { if (ev.target.closest('[data-say]')) return; const t = ev.target.closest('.wtile'); if (t) flipTile(t); };
    $('wallBox').onkeydown = ev => { if (ev.key !== 'Enter' && ev.key !== ' ') return; const t = ev.target.closest('.wtile'); if (t) { ev.preventDefault(); flipTile(t); } };
    const openFriends = () => { show('v-friends'); window.ShorashimFriends.open({ box: $('friendsBox'), db: firebase.database(), firebase, bank: st.bank, studentId, studentName: String(sessionStorage.getItem('b3Games_studentName') || ''), onExit: () => { window.ShorashimFriends.leave(); renderHome(); } }); };
    $('friendsBtn').onclick = openFriends;
    $('friendsBack').onclick = () => { window.ShorashimFriends.leave(); renderHome(); };
    st.openFriends = openFriends;
    $('rwBack').onclick = () => renderHome();
    try {
      const vocab = await (await fetch('bank.json?v=20261215-vocab3')).json();
      st.day = S.schoolDay();
      if (!window.firebase || !window.B3_FIREBASE_CONFIG) throw new Error('Firebase not loaded');
      if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
      const account = window.B3TeacherAccountReady ? await window.B3TeacherAccountReady : null;
      // A teacher plays it as a demo for his class: the class's own word list, an empty made-up boy, and nothing is ever saved.
      const acting = window.B3SiteSettings && window.B3SiteSettings.getActingStudent && window.B3SiteSettings.getActingStudent();
      st.demo = !!(account && account.user && account.authorized && !acting);
      if (st.demo) { studentId = ''; $('who').textContent = 'Teacher demo'; }
      else if (!studentId) return block('Sign in on Fun Torah Tools first, then open Shorashim.');
      if (firebase.auth && !firebase.auth().currentUser) await new Promise(res => { const off = firebase.auth().onAuthStateChanged(u => { if (u) { off(); res(); } }); setTimeout(() => { off(); res(); }, 4000); });
      const db = firebase.database();
      const info = st.demo ? demoClass(account) : await window.FunTorahStudentClass.resolve(db, studentId);
      if (!info.classId) return block(st.demo ? 'Choose a class first: open Shorashim from your Teacher Home.' : 'Ask your teacher to add you to a class.');
      // No separate on/off switch (owner, 2026-12-14): the usual Shorashim open/close for the class (game-gate.js) decides.
      const settings = await S.readSettings(db, info.workspaceId, info.classId);
      // the list the teacher chose for this class: every question, the placement test and the games use only its words
      const key = String(settings.listKey || 'vocab1');
      const builtin = key === 'vocab1' || /^c-/.test(key) ? [] : await loadBuiltin();
      const custom = /^c-/.test(key) ? await S.readList(db, info.workspaceId, info.classId, key).catch(() => null) : null;
      const act = L.activeFor({ settings, vocabBank: vocab, builtin, custom });
      if (act.error) return block(act.error + ' Ask your teacher.');
      st.readWeek = () => S.readList(db, info.workspaceId, info.classId, L.WEEK_ID);
      const weekly = key === 'booklet';   // the class's own list is the Booklet: it goes by week too, with no word check and no levels
      st.list = act; st.listKey = key; tagRoots(act.bank); const bank = st.bank = weekly ? await bookletBank() : act.bank;
      st.store = st.demo ? S.forDemo() : S.forStudent(db, info.workspaceId, info.classId, studentId);
      const data = await st.store.load();
      st.pictures = await S.readPictures(db).catch(() => ({}));
      st.allWords = {}; Object.keys(data.words || {}).forEach(id => { const n = E.normalizeWord(data.words[id]); if (n) st.allWords[id] = n; });
      st.words = wordsOf(bank);
      const res = E.resolvePlacement(data.profile || {}, data.teacher || {}, act.bank, (data.points || {}).unlocked);
      if (weekly) res.needTest = false;
      st.profile = E.updateProfile(bank, st.words, weekly ? { start: 1, theme: res.profile.theme, totalActiveSeconds: res.profile.totalActiveSeconds } : res.profile).profile;
      st.main = { key, bank, full: act.bank.entries, profile: st.profile, saved: weekly ? res.profile : null, needTest: res.needTest }; st.side = ''; markTabs();
      st.teacher = data.teacher || {};
      st.summary = data.summary || {}; st.pointsTotal = (data.points && data.points.total) || 0; st.unlocked = Object.assign({}, (data.points && data.points.unlocked) || {});
      const td = (data.daily || {})[st.day];
      if (td) st.tot = { planned: td.planned || 0, done: td.done || 0, right: td.right || 0, seconds: td.seconds || 0, points: td.points || 0 };
      clock.reset(); st.secSaved = st.tot.seconds;
      applyTheme(st.profile.theme);
      if (res.changed) saveProfile();   // the level the teacher set is now his
      if (res.needTest) { show('v-pintro'); return; }
      renderHome();
      { const q = new URLSearchParams(location.search); if (q.get('b3Multiplayer') === 'start' || q.get('b3Multiplayer') === 'host' || q.get('b3MultiplayerRoom')) st.openFriends(); }   // a link from the Multiplayer Center
    } catch (e) {
      console.error(e);
      block('Could not load your words. Please refresh the page.');
    }
  }
  start();
})();
