/* Shorashim revamp, student page. One screen, he never chooses. A placement test the first time, then SHORT ROUNDS (about 9 questions, each played as a different game),
   then a finish screen: Play another round or Stop. No daily limits. Saves per word after every answer, so closing the tab loses nothing.
   Points, streaks and unlocks stay inside Shorashim (never Student Rewards). Reads/writes only shorashimPath/... (own node) and reads the owner-approved pictures.
   Sound: nothing ever plays by itself. English words have a 🔊 button he presses. */
(function () {
  'use strict';
  const E = window.ShorashimEngine, Q = window.ShorashimQuiz, S = window.ShorashimStore, L = window.ShorashimLists, Src = window.ShorashimSource, R = window.ShorashimRewards, WB = window.ShorashimWordbook, Rd = window.ShorashimRounds, C = window.ShorashimCards, G = window.ShorashimGames, B = window.ShorashimBank;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const VIEWS = ['v-load', 'v-blocked', 'v-rintro', 'v-home', 'v-intro', 'v-q', 'v-pdone', 'v-done', 'v-rewards', 'v-levelup', 'v-friends', 'v-speedpick', 'v-speed', 'v-speeddone', 'v-wall', 'v-know', 'v-meet', 'v-cards', 'v-review', 'v-rvdone', 'v-allwords', 'v-old', 'v-extra', 'v-matchpick', 'v-match', 'v-matchdone', 'v-more', 'v-dict', 'v-print'];
  // the panel beside a round holds only the round's new words: no level anywhere on the boys' page (owner 2026-12-28)
  const SIDE_VIEWS = ['v-intro', 'v-q', 'v-done', 'v-meet'];
  const show = v => { VIEWS.forEach(id => $(id).classList.toggle('hidden', id !== v)); markBack(v); paintSide(); };
  const status = (t, err, ms) => { const s = $('status'); s.textContent = t || ''; s.title = t || ''; s.classList.toggle('err', !!err); if (t && !err) setTimeout(() => { if (s.textContent === t) { s.textContent = ''; s.title = ''; } }, ms || 2500); };
  /* Back (22 Dec 2026: the only way back was to the site's home page). Inside Shorashim the arrow at the top and the browser's own Back
     go to his levels; from his levels they leave as before. The word check is left alone: leaving it in the middle loses it. */
  const backLink = document.querySelector('header .back');
  let viewNow = '', inHistory = false;
  const canGoBack = () => !!st.profile && st.mode !== 'place' && !['', 'v-load', 'v-blocked', 'v-home'].includes(viewNow);
  function markBack(v) {
    viewNow = v; const inside = canGoBack();
    backLink.hidden = !inside;
    if (inside) backLink.textContent = '← Back to my words';
    if (inside && !inHistory) { inHistory = true; try { history.pushState({ shorashim: 1 }, ''); } catch (e) { inHistory = false; } }
  }
  function backToHome() {
    if (!canGoBack()) return false;
    if (st.mode === 'speed') speedDone();             // each of these saves what he did so far
    else if (st.mode === 'review') reviewEnd();
    else if (st.mode === 'cards') cardsEnd();
    else if (st.mode === 'pairs') pairsEnd();
    else if (st.round) finishRound();
    if (viewNow === 'v-friends') window.ShorashimFriends.leave();
    renderHome();
    return true;
  }
  backLink.addEventListener('click', ev => { ev.preventDefault(); backToHome(); });
  window.addEventListener('popstate', () => { if (!inHistory) return; inHistory = false; if (!backToHome()) history.back(); });
  const block = msg => { $('blockedMsg').textContent = msg; show('v-blocked'); };
  const clock = window.ShorashimActive.watch(window.ShorashimActive.create(), document);   // time he really practised
  const RIGHT_PAUSE = 1000, BIG_PAUSE = 1500, RACE_PAUSE = { right: 700, wrong: 1400, end: 2600 };   // a right answer: a quick celebration, then the next question on its own

  const st = { demo: false, bank: null, store: null, readOnly: false, day: '', words: {}, profile: null, teacher: null, summary: null, hist: [], sinceMaint: 0, sinceGame: 0, answered: 0, right: 0, points: 0, masteredNow: 0, seconds: 0, locked: false, events: [], tot: { planned: 0, done: 0, right: 0, seconds: 0, points: 0 }, secSaved: 0, pointsTotal: 0, stars: { mark: '', base: 0, saved: 0, wait: 0, timer: 0 }, mode: 'learn', pl: null, plQ: null, streak: 0, bestStreak: 0, unlocked: {}, pictures: {}, deco: {}, allWords: {}, borrowed: {}, main: null, side: '', levelQueue: [], round: null, stopGame: null, autoTimer: 0, act: '', resolved: false, shSeen: {}, again: null };

  /* the natural voice (shared/natural-voice.js). Only English is ever read aloud, never the Hebrew (owner 2026-12-27) */
    function speak(text) { if (window.SolsVoice) window.SolsVoice.speak(text, { buttons: [...document.querySelectorAll('[data-say]')].filter(b => b.dataset.say === text) }); }
  if (window.SolsVoice) window.SolsVoice.warm();
  /* Every English word on the page has its own 🔊 that reads it aloud, and only when he presses it. */
  const say = (text, cls) => `<button type="button" class="say${cls ? ' ' + cls : ''}" data-say="${esc(text)}" aria-label="Hear ${esc(text)}">🔊</button>`;
  document.addEventListener('click', ev => { const b = ev.target.closest && ev.target.closest('[data-say]'); if (b && b.dataset.say) speak(b.dataset.say); });
  const ent = (() => { let m = null, bank = null; return id => { if (bank !== st.bank) { bank = st.bank; m = new Map(st.bank.entries.map(e => [e.id, e])); } return m.get(id); }; })();

  /* What a word card or level square says when he taps it: the word, what it means, how he is doing with it. */
  function wordHint(id) {
    const e = id && ent(id); if (!e) return;
    const s = E.statusOf(st.words[id]);
    if (s === 'new') return status('🌱 A new word. You will meet it in a round.', false, 4000);
    status(e.he + ' = ' + e.en + (s === 'mastered' ? ' ✓ mastered' : (s === 'needs' ? ' (needs practice)' : ' (still learning)')), false, 4000);   // sound only from a 🔊 button
  }
  /* One learning source (owner 2026-12-28): the teacher alone chooses it for the class (source.js), and the boy goes straight into it. There is nothing here to
     change it with: no tabs, no link and nothing kept on the computer. A perek is a "side" list next to the regular path: its place is worked out from the words he
     mastered in it, so nothing new is saved for it and what is saved for the path stays as it is. "My previous booklet words" is a side list too. */
  const tabOfKey = key => key === 'booklet' ? 'booklet' : (/^b\d+$/.test(key) ? 'perek' : 'vocab1');
  /* A step of the list he is on: in the Booklet it is "Week 3" */
  const byWeek = () => !!(st.bank && st.bank.week), doneText = n => (byWeek() ? lvName(n) + ' complete!' : 'You finished a set of words!');
  const lvNum = n => (byWeek() ? (st.bank.levels[n - 1] || {}).week : n), lvName = n => 'Week ' + lvNum(n);   // only weeks have a name a boy sees; the steps of the other lists stay inside
  const inOrder = ns => ns.slice().sort((a, b) => lvNum(a) - lvNum(b));
  const tagRoots = bank => { if (B) bank.entries.forEach(e => { const r = B.rootOfItem({ front: e.he, english: e.en }); if (r) e.root = r.id; }); return bank; };   // words that have a shoresh in the shoresh bank (the Shoresh mode)
  /* the booklet up to the week his class is in now */
  async function bookletBank() {
    const entries = (await loadBuiltin()).find(l => l.key === 'booklet').entries, w = L.weekNow(await st.readWeek(), S.schoolDay(), L.weekBank(entries, 1).weeks);
    st.weekSet = w.set; return tagRoots(L.weekBank(entries, w.week));
  }
  /* the words practice may use now: in the Booklet this week's first */
  const practiceWords = () => (st.side === 'booklet' ? st.words : byWeek() ? L.weekWords(st.bank, st.words, { done: ((st.profile && st.profile.completed) || []).includes(1), day: st.day }) : st.words);
  let builtinLists = null;
  const loadBuiltin = async () => builtinLists || (builtinLists = ((await (await fetch('lists.json?v=20261215-vocab3')).json()).lists || []));
  let perakimData = null;
  let pesukimData = null;   // every pasuk of each card, only for printing chosen pesukim
  const loadPesukim = async () => { if (!pesukimData) { const r = await fetch('pesukim.json?v=20261230-pesukim3'); if (!r.ok) throw new Error('pesukim.json ' + r.status); pesukimData = await r.json(); } return pesukimData; };
  const loadPerakim = async () => { if (!perakimData) { const r = await fetch('perakim.json?v=20261221-perakim'); if (!r.ok) throw new Error('perakim.json ' + r.status); perakimData = await r.json(); } return perakimData; };
  const RANK = { mastered: 3, learning: 2, needs: 1 }, rank = w => RANK[E.statusOf(w)] || 0;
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
  /* My previous booklet words (owner 2026-12-27): the weekly booklet is in SOLS Shoroshim now. What he saved here before stays: every saved word is shown, and he
     may practice only those in the weeks his class has open (lists.js oldBooklet). Nothing new is opened, and looking saves nothing. Only on the More screen, and
     only for a boy who has such words or whose class is still on that list. */
  const hasOld = () => (st.main && st.main.key === 'booklet') || L.hasOldBooklet(st.allWords);
  async function openOld() {
    keepWords();
    const entries = (await loadBuiltin()).find(l => l.key === 'booklet').entries, w = L.weekNow(await st.readWeek(), S.schoolDay(), L.weekBank(entries, 1).weeks);
    if (st.mode === 'speed' || st.mode === 'review' || st.mode === 'cards' || st.mode === 'place' || st.round) return;   // he started playing while it loaded
    st.oldBook = Object.assign({ entries, week: w.week, set: w.set }, L.oldBooklet(entries, st.allWords, w.week)); st.oldWeek = 0; renderOld();
  }
  function renderOld() {
    const o = st.oldBook, stat = id => E.statusOf(st.allWords[id]), n = o.weeks.reduce((t, x) => t + x.words.length, 0), m = o.weeks.reduce((t, x) => t + x.words.filter(e => stat(e.id) === 'mastered').length, 0);
    const at = o.weeks.find(x => x.week === st.oldWeek) || o.weeks.find(x => x.open) || o.weeks[0], own = st.main.key === 'booklet', later = n - o.open.length;
    $('oldCount').textContent = n ? n + (n === 1 ? ' word' : ' words') + ' saved · ' + m + ' mastered' : '';
    $('oldNote').textContent = !n ? 'You have no saved booklet words yet.' : !later ? 'These are the booklet words you saved here before.'
      : (o.set ? 'Your class is on Week ' + o.week : 'No week is set for your class') + ', so you can practice your words of ' + (o.week > 1 ? 'weeks 1 to ' + o.week : 'Week 1') + '. The later ones are saved here to look at.';
    $('oldWeeks').innerHTML = o.weeks.map(x => { const k = x.words.filter(e => stat(e.id) === 'mastered').length; return '<button type="button" class="weekbtn' + (k === x.words.length ? ' ok' : '') + (x === at ? ' on' : '') + '" data-week="' + x.week + '" aria-pressed="' + (x === at) + '" aria-label="Week ' + x.week + ', ' + k + ' of your ' + x.words.length + ' saved words mastered' + (x.open ? '' : ', only to look at') + '"><b>' + x.week + '</b><small>' + (x.open ? '' : '👁 ') + k + '/' + x.words.length + '</small></button>'; }).join('');
    const TAG = { mastered: '<span class="ktag m">✓ Mastered</span>', needs: '<span class="ktag l">Learning</span>', learning: '<span class="ktag l">Learning</span>' };
    $('oldHead').textContent = at ? 'Week ' + at.week + (at.open ? '' : ' (only to look at)') : '';
    $('oldBox').innerHTML = !at ? '' : at.words.map(e => { const pic = pictureOf(e.id); return '<li class="allrow" data-id="' + esc(e.id) + '"><span class="wpic">' + (pic ? Pics.html(pic, '') : '') + '</span><span class="he" dir="rtl" lang="he">' + esc(e.he) + '</span><span class="en">' + esc(e.en) + '</span><button type="button" class="say hear" data-say="' + esc(e.en) + '" aria-label="Hear ' + esc(e.en) + '">🔊 Hear it</button>' + (TAG[stat(e.id)] || TAG.learning) + '</li>'; }).join('');
    $('oldGo').textContent = own ? 'Continue Learning' : 'Practice ' + (o.open.length === 1 ? 'this 1 word' : 'my ' + o.open.length + ' words'); $('oldGo').classList.toggle('hidden', !own && !o.open.length);
    show('v-old');
  }
  /* A normal round with only these words: the same games, points and mastery rules, saved on the same word records. Afterwards he is back on the list he came from. */
  function practiceOld() {
    if (st.main.key === 'booklet') return st.side ? useTab('vocab1') : renderHome();   // his class is still on the booklet: Continue Learning already goes by its weeks
    const bank = L.oldBookletBank(st.oldBook.entries, st.allWords, st.oldBook.week); if (!bank) return renderOld();
    keepWords(); st.oldBack = onPerek() ? perekNo() : ''; st.borrowed = {};
    st.side = 'booklet'; st.bank = tagRoots(bank); st.words = {}; bank.levels.forEach(l => l.ids.forEach(id => { st.words[id] = st.allWords[id]; }));
    st.profile = E.updateProfile(bank, st.words, { start: 1, theme: st.profile.theme, totalActiveSeconds: st.main.profile.totalActiveSeconds }).profile;
    st.hist = []; st.levelQueue = []; hud(); begin();
  }
  async function leaveOld() { const p = st.oldBack; await useTab(p ? 'perek' : 'vocab1', p); await openOld(); }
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
    st.hist = []; st.levelQueue = []; st.wallLevel = 0; st.knowLevel = 0; st.weekShown = 0;
    renderHome();
  }

  /* ---------- points, streak, theme (inside Shorashim only) ---------- */
  const hud = () => { $('hud').classList.toggle('hidden', st.mode === 'place'); $('hudPts').textContent = '⭐ ' + st.pointsTotal; $('hudStreak').textContent = R.streakText(st.streak); $('topPts').textContent = '⭐ ' + st.pointsTotal; $('topStreak').textContent = '🔥 ' + st.streak; if (st.bank && st.profile) paintTop(); paintSide(); };
  const topName = () => 'Week ' + st.bank.week;   // the Booklet always shows the week his class is in
  /* No level at the top of the page (owner 2026-12-26): only the perek he is on, or the week when his class's own list is the Booklet. */
  const paintTop = () => { $('lvlTag').textContent = st.side === 'booklet' ? 'Previous booklet' : onPerek() ? 'Perek ' + perekNo() : byWeek() ? topName() : ''; $('lvlTag').dataset.level = levelInfo().n; };
  const STAR_AT = [1, 10, 25, 50, 100];   // words mastered (all levels) for 1..5 stars under My words on home
  /* The set of words he is on: "3 of 5 mastered, 2 more to finish". Its number (the level) stays inside: no level is shown to a boy (owner 2026-12-28). */
  function levelInfo(at) {
    const n = Math.max(1, Math.min(at || st.profile.level || 1, st.bank.levels.length)), ids = st.bank.levels[n - 1].ids;
    const m = ids.filter(id => E.statusOf(st.words[id]) === 'mastered').length, left = ids.length - m;
    return { n, ids, m, total: ids.length, left, text: m + ' of ' + ids.length + ' mastered' + (left ? ', ' + left + ' more to finish' : '. All done!') };
  }
  /* The Booklet: every week up to now, each with how many of its words he mastered. Tapping one shows its words. short = one line, for the "Week complete" card. */
  function weekMap(box, short) {
    box.classList.toggle('weeks', !short); box.setAttribute('aria-label', 'The weeks of the booklet');   // 'weeks' lets the row wrap: without it the last weeks are cut off on a small screen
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
  const themeOk = key => R.THEMES.some(t => t.key === key && (t.at === 0 || st.pointsTotal >= t.at || st.unlocked[R.keyOf('theme', t.key)]));
  const applyTheme = key => { document.body.dataset.theme = themeOk(key) ? key : 'classic'; };
  const rewardState = () => ({ total: st.pointsTotal, mastered: (w => Object.keys(w).filter(id => E.statusOf(w[id]) === 'mastered' && !w[id].pk && w[id] !== st.borrowed[id]).length)(Object.assign({}, st.allWords, st.words)) /* every tab counts */, bestStreak: st.bestStreak, completed: ((st.profile && st.profile.completed) || []).length });
  /* Stars. What this open page earned = pointsTotal - stars.base; stars.saved = how much of that is known to be saved, under this page's own mark (store.js starsAfter).
     Every save sends all of it, so a save that failed is made good by the next one; when none comes, it is tried again by itself (5 seconds, then longer, at most a minute). */
  function starsFrom(p) { const s = st.stars; clearTimeout(s.timer); Object.assign(s, { mark: S.newMark(st.day), base: S.starsOf(p), saved: 0, wait: 0, timer: 0 }); st.pointsTotal = s.base; }
  function savePoints() {
    if (st.readOnly || !st.store) return;
    const s = st.stars; if (S.markAge(s.mark) > 20) { s.base += s.saved; s.saved = 0; s.mark = S.newMark(); }   // a page left open for weeks: a new mark, before the old one is cleared away
    const mark = s.mark, sent = st.pointsTotal - s.base; clearTimeout(s.timer); s.timer = 0;
    st.store.savePoints({ mark, sent, unlocked: st.unlocked }).then(() => { if (s.mark === mark) s.saved = Math.max(s.saved, sent); s.wait = 0; },
      () => { if (s.timer) return; s.wait = Math.min(60000, s.wait ? s.wait * 2 : 5000); s.timer = setTimeout(savePoints, s.wait); });
  }
  /* he comes back to a tab that was left open: show what he earned elsewhere meanwhile (never in the middle of a round) */
  async function freshStars() {
    const idle = () => st.store && !st.demo && !st.readOnly && st.mode === 'learn' && !st.round && !st.speed; if (!idle()) return;
    const s = st.stars, p = await st.store.readPoints(); if (!p || !idle()) return;
    const mine = st.pointsTotal - s.base, there = Number((p.unlocked || {})[s.mark]) || 0;   // what is still on its way is not in the saved total yet
    st.pointsTotal = S.starsOf(p) + Math.max(0, mine - there); s.base = st.pointsTotal - mine; st.unlocked = Object.assign({}, st.unlocked, p.unlocked || {}); hud();
  }
  /* items he has just earned: remembered (never taken back) and announced */
  function checkUnlocks() {
    const fresh = R.newlyUnlocked(st.unlocked, rewardState());
    fresh.forEach(it => { st.unlocked[it.id] = Date.now(); });
    const shown = fresh.filter(it => !(it.kind === 'theme' && it.at === 0));
    if (st.round) st.round.unlocks = st.round.unlocks.concat(shown);
    return shown;
  }
  /* the new words of this round, Hebrew only (never the meaning), as a reminder of what the round is about */
  function paintSide() {
    const ids = (st.round && st.round.newIds) || [], on = ids.length > 0 && st.mode !== 'place' && SIDE_VIEWS.includes(viewNow);
    $('side').classList.toggle('hidden', !on); $('sideNew').classList.toggle('hidden', !on); document.body.classList.toggle('has-side', on); document.body.classList.toggle('side-new', on);
    if (on) $('sideNewWords').innerHTML = ids.slice(-6).map(id => '<span class="he" dir="rtl" lang="he">' + esc(ent(id).he) + '</span>').join('');
  }
  const unlockLine = list => list.length ? ' <span class="unlock">🎁 ' + (list.length > 2 ? list.length + ' new rewards!' : list.map(it => 'New ' + it.kind + ': ' + esc(it.name)).join(' · ')) + '</span>' : '';

  /* ---------- home (owner 2026-12-26): one big button, three small counts, and the rest one tap away under More ---------- */
  function paintTally() {
    const c = E.tally(st.bank, st.words, st.day, byWeek() || E.atEnd(st.bank, st.words, st.profile) ? 1 : st.profile.start);
    $('tally').innerHTML = [['learn', '🌱', 'To learn'], ['review', '🔁', 'To review'], ['mastered', '✓', 'Mastered']].map(([k, icon, name]) => '<span class="tl ' + k + '" data-n="' + c[k] + '"><b>' + c[k] + '</b><small><i aria-hidden="true">' + icon + '</i> ' + name + '</small></span>').join('');
  }
  const openMore = () => { renderHome(); show('v-more'); };
  function renderHome() {
    if (st.side === 'booklet') { pairsEnd(); st.mode = 'learn'; clearTimeout(st.autoTimer); st.round = null; leaveOld().catch(e => { console.error(e); status('Could not open this. Please try again.', true); }); return; }   // after practicing his previous booklet words
    pairsEnd(); st.mode = 'learn'; clearTimeout(st.autoTimer);
    const li = levelInfo(byWeek() ? st.weekShown || 1 : 0);   // the Booklet opens on this week; tapping another week shows its words
    paintTally(); $('levelTitle').textContent = byWeek() ? lvName(li.n) : 'My words now'; $('tiles').classList.toggle('weeks', byWeek());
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
    $('lvMap').classList.toggle('hidden', !byWeek()); if (byWeek()) weekMap($('lvMap'));
    $('nextOpen').textContent = '';
    const next = pick();
    $('planText').textContent = byWeek() ? weekText() : Q.homeText({ reviews: E.reviewsDue(st.words, st.day), hasNew: !!next && next.reason === 'new' || hasFresh(), allDone: !next });
    const cards = cardsLeft(); if (cards) $('planText').textContent = cards + (cards === 1 ? ' word' : ' words') + ' to review first, then new words. Go as long as you like.';
    $('startBtn').disabled = !next && !cards;
    renderRetestBtn(); $('oldBtn').classList.toggle('hidden', !hasOld());
    hud(); applyTheme(st.profile.theme);
    show('v-home'); sourceMoved(() => viewNow === 'v-home');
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
    $('extraNote').textContent = n ? 'Just for fun and practice. You do not need these games to learn new words.' : 'Play a round first, so you have words to play with.';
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
  const hasFresh = () => E.freshIds(st.bank, st.words, st.profile, 1).length > 0;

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
    st.levelQueue.splice(0).forEach(l => lines.push('<li>🏅 ' + doneText(l) + '</li>'));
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
    return arrow(from - 1, '‹', 'Earlier ' + 'weeks') + ns.slice(from, from + 20).map(n => '<button type="button" data-lv="' + n + '" class="' + (n === on ? 'on' : '') + '"' + (n === on ? ' aria-current="true"' : '') + ' aria-label="' + lvName(n) + '">' + (word || '') + lvNum(n) + '</button>').join('') + arrow(from + 20, '›', 'Later ' + 'weeks');
  }
  const KNOW = [['all', 'All'], ['open', 'Not marked'], ['known', 'I know']];
  const knownWord = id => E.isPicked(st.words[id]) || E.statusOf(st.words[id]) === 'mastered';
  function knowTile(id) {
    const e = ent(id), w = st.words[id], s = E.statusOf(w), pk = E.isPicked(w), learning = !!w && !pk && s !== 'mastered';
    return '<button type="button" class="ktile' + (pk ? ' picked' : s === 'mastered' ? ' m' : learning ? ' l' : '') + '" data-id="' + esc(id) + '" aria-pressed="' + (pk || s === 'mastered') + '"' + (s === 'mastered' ? ' title="Mastered"' : learning ? ' title="You are learning this word"' : '') + '><span class="he" dir="rtl" lang="he">' + esc(e.he) + '</span></button>';
  }
  function paintKnowCount() {
    const ids = st.bank.entries.map(e => e.id), picked = ids.filter(id => E.isPicked(st.words[id])).length, m = ids.filter(id => E.statusOf(st.words[id]) === 'mastered').length;
    $('knowCount').textContent = (picked === 1 ? '1 word' : picked + ' words') + ' marked' + (m ? ' · ' + m + ' mastered' : '');
  }
  function renderKnow() {
    st.mode = 'learn'; clearTimeout(st.autoTimer);
    const at = KNOW.some(k => k[0] === st.knowShow) ? st.knowShow : 'all', q = WB.letters($('knowFind').value);
    paintKnowCount();
    $('knowLv').innerHTML = KNOW.map(([k, name]) => '<button type="button" data-show="' + k + '" class="' + (k === at ? 'on' : '') + '" aria-pressed="' + (k === at) + '">' + name + '</button>').join('');
    const list = st.bank.entries.map(e => e.id).filter(id => (!q || WB.letters(ent(id).he).includes(q)) && (at === 'all' || (at === 'known') === knownWord(id)));
    $('knowBox').innerHTML = list.map(knowTile).join('') || '<p class="wallempty">' + (q ? 'No word like that here.' : at === 'known' ? 'You have not marked any words yet.' : 'You marked every word!') + '</p>';
    hud(); show('v-know');
  }
  async function toggleKnown(id) {
    if (st.readOnly) return;
    const w = st.words[id], s = E.statusOf(w), was = E.isPicked(w), bank = st.bank;
    if (s === 'mastered') return status('✓ You already mastered this word.', false, 3000);
    if (w && !was) return status('🌱 You are learning this word now. Get it right in a round.', false, 3000);
    const repaint = () => { if (st.bank !== bank) return; const t = $('knowBox').querySelector('.ktile[data-id="' + CSS.escape(id) + '"]'), had = document.activeElement === t; if (t) { t.outerHTML = knowTile(id); if (had) $('knowBox').querySelector('.ktile[data-id="' + CSS.escape(id) + '"]').focus(); } paintKnowCount(); };
    const next = was ? E.unpickKnown(w) : E.pickKnown(w, st.day);
    if (next) st.words[id] = next; else delete st.words[id];
    repaint();
    try { await (next ? st.store.saveWord(id, next) : st.store.removeWord(id)); }
    catch (e) { if (st.bank === bank) { if (w) st.words[id] = w; else delete st.words[id]; } repaint(); status('Could not save. Check your connection.', true); }
  }

  /* ---------- Dictionary (owner 2026-12-26): every word of our lists, any time. Only for looking: nothing is saved, and sound only from its button. ---------- */
  let wordBook = null;
  async function loadBook() {
    if (wordBook) return wordBook;
    const [lists, data] = await Promise.all([loadBuiltin(), loadPerakim()]);
    const own = /^c-/.test(st.listKey || '') && !Src.perekOf(st.listKey) ? st.main.full : [];
    return (wordBook = { words: WB.book({ vocab: st.vocab, lists: lists.filter(l => l.entries), perakim: data, own }), lists, data, own });
  }
  const whereOptions = (b, heb) => '<option value="">All words</option><option value="vocab1">Vocab 1 to 3</option>' + (b.own.length ? '<option value="own">My class list</option>' : '') + b.lists.filter(l => l.entries && !/^perek/.test(l.key)).map(l => '<option value="' + esc(l.key) + '">' + esc(l.name) + '</option>').join('')
    + '<optgroup label="Bereishis">' + Object.keys(b.data.perakim).map(n => '<option value="p' + n + '">Perek ' + (heb ? WB.heNum(n) + '\u200E (' + n + ')' : n) + '</option>').join('') + '</optgroup>';
  const findIn = (b, q, where) => WB.find(b.words, { q, where, order: /^p\d+$/.test(where) ? b.data.perakim[where.slice(1)] : null });
  const cardPic = c => c.ids.map(pictureOf).find(Boolean) || '';   // only an approved picture, never a stand-in
  const placeText = c => { const p = c.perakim; return p.length ? 'Perek ' + p.slice(0, 4).join(', ') + (p.length > 4 ? ' +' + (p.length - 4) : '') : c.sources.includes('booklet') ? 'Booklet' : c.sources.includes('vocab1') ? 'Vocab' : ''; };
  const DICT_STEP = 60;
  async function openDict() {
    const b = await loadBook(); if (st.round || st.mode === 'speed' || st.mode === 'review' || st.mode === 'place') return;
    if (!$('dictWhere').options.length) $('dictWhere').innerHTML = whereOptions(b);
    $('dictFind').value = ''; $('dictWhere').value = onPerek() ? 'p' + perekNo() : ''; st.dictMax = DICT_STEP;
    renderDict(); show('v-dict'); $('dictBox').scrollTop = 0;
  }
  function renderDict() {
    const list = findIn(wordBook, $('dictFind').value, $('dictWhere').value), some = list.slice(0, st.dictMax);
    $('dictCount').textContent = list.length + (list.length === 1 ? ' word' : ' words');
    $('dictBox').innerHTML = some.map(c => { const pic = cardPic(c);
      return '<li class="allrow dictrow" data-id="' + esc(c.id) + '"><span class="wpic' + (pic ? '' : ' none') + '">' + (pic ? Pics.html(pic, '') : '') + '</span><span class="he" dir="rtl" lang="he">' + esc(c.he) + '</span><span class="en">' + esc(c.en) + '</span>' + say(c.en) + '<span class="place">' + esc(placeText(c)) + '</span></li>'; }).join('')
      + (list.length > some.length ? '<li class="morerow"><button type="button" class="btn ghost" id="dictMore">Show more (' + (list.length - some.length) + ')</button></li>' : list.length ? '' : '<li class="wallempty">No word like that. Try fewer letters.</li>');
  }

  /* ---------- Print cards (owner 2026-12-26): US Letter, 8 cards on a page, Hebrew and picture in front, English behind it. No names on the pages. ---------- */
  const PRINT_LIST = 120, PREVIEW = 2, num = n => n.toLocaleString('en-US');   // words listed at a time; sheets shown at a time. The pages themselves are made only when he presses Print
  const classWhere = () => (onPerek() ? 'p' + perekNo() : /^c-/.test(st.listKey) ? 'own' : st.listKey);
  async function openPrint() {
    const b = await loadBook(); if (st.round || st.mode === 'speed' || st.mode === 'review' || st.mode === 'place') return;
    const mine = st.demo ? '' : '<optgroup label="My words"><option value="my:learn">Words I am learning</option><option value="my:review">My review words</option></optgroup>';
    $('prWhat').innerHTML = mine + (st.demo ? '<optgroup label="Lists">' + whereOptions(b, true).replace('<optgroup label="Bereishis">', '</optgroup><optgroup label="Bereishis">') : '<option value="' + classWhere() + '">' + (onPerek() ? 'All the words of Perek ' + perekNo() : 'All my class words') + '</option>');   // a boy prints his own words or his class's, not any list he likes
    $('prWhat').value = onPerek() ? 'p' + perekNo() : st.demo ? '' : 'my:learn'; $('prFind').value = '';
    st.printPick = new Set(onPerek() || !st.demo ? printList().map(c => c.id) : []); st.prMax = PRINT_LIST;
    st.prPk = null; choicesChanged(); show('v-print');
    if (st.demo && !pesukimData) loadPesukim().then(() => { if (!$('v-print').classList.contains('hidden')) renderPrint(); }, () => {});   // without it everything else still prints
  }
  /* The teacher's two choices inside a perek (owner 2026-12-30, issue 1608): which pesukim, and which perakim's words the boys already had. Only for printing: no list, setting or progress is changed. */
  function perekPick() {
    const m = st.demo && /^p(\d+)$/.exec($('prWhat').value); if (!m) return null;
    const n = Number(m[1]), s = st.prPk && st.prPk.n === n ? st.prPk : (st.prPk = { n, pesukim: null, skip: new Set(), open: '', view: '', cardsOnly: false }), index = (pesukimData && pesukimData.perakim[n]) || null;
    return { s, index, r: WB.perekCards(findIn(wordBook, '', 'p' + n), { index, pesukim: s.pesukim, skip: s.skip, cardsOnly: s.cardsOnly, words: wordBook.words }) };
  }
  const pkOn = s => !!(s.pesukim || s.skip.size);
  function pkChanged() { const k = perekPick(); k.s.view = ''; $('prFind').value = ''; st.prMax = PRINT_LIST; st.printPick = new Set(k.r.cards.map(c => c.id)); choicesChanged(); }   // exactly the cards that fit are chosen; he can still tap any word on or off
  function renderPerekPick(k) {
    $('prPerek').classList.toggle('hidden', !k); $('prPick').classList.toggle('picking', !!(k && k.s.open)); $('prPick').classList.toggle('perek', !!(k && k.index)); $('prPick').classList.toggle('viewing', !!(k && k.s.view)); $('prPanel').classList.toggle('hidden', !(k && k.s.open)); if (!k) return;
    const s = k.s, total = k.index ? k.index.pesukim : 0, some = s.pesukim ? [...s.pesukim] : [];
    $('prPesukim').disabled = !k.index; $('prPesukim').innerHTML = '<b>Pesukim:</b> ' + (!k.index ? 'all' : !s.pesukim ? 'all ' + total : some.length ? '<bdi>' + WB.heList(some) + '</bdi> (' + some.length + ')' : 'none');
    $('prPesukim').title = k.index ? '' : 'Choosing pesukim is ready for Perek ' + Object.keys((pesukimData || { perakim: {} }).perakim).map(WB.heNum).join(', ') + ' only.';
    $('prSkip').disabled = s.n < 2; $('prSkip').innerHTML = '<b>Skip words from:</b> ' + (s.skip.size ? '<bdi>' + WB.heList([...s.skip]) + '</bdi>' : 'none');
    [['prPesukim', 'pesukim'], ['prSkip', 'skip']].forEach(([id, o]) => { $(id).setAttribute('aria-expanded', String(s.open === o)); $(id).classList.toggle('on', s.open === o); });
    $('prSum').classList.toggle('hidden', !pkOn(s) && !k.index); const roots = k.index && !s.cardsOnly, also = k.r.left.filter(x => x.same.length).length; $('prSumText').textContent = num(k.r.cards.length) + ' existing vocabulary ' + (k.r.cards.length === 1 ? 'card' : 'cards') + (s.skip.size ? ', ' + num(k.r.left.length) + ' left out' : '') + (s.skip.size && !roots ? ' (only the same cards; roots not compared)' : '');
    $('prSame').classList.toggle('hidden', !also); $('prSame').textContent = s.view === 'same' ? 'Back to the cards' : num(also) + ' from old roots'; $('prSame').setAttribute('aria-pressed', String(s.view === 'same'));
    $('prLeft').classList.toggle('hidden', !k.r.left.length); $('prLeft').textContent = s.view === 'left' ? 'Back to the cards' : 'All ' + num(k.r.left.length) + ' left out'; $('prLeft').setAttribute('aria-pressed', String(s.view === 'left'));
    const none = k.r.missing.length; $('prNoCard').classList.toggle('hidden', !none); $('prNoCard').textContent = s.view === 'none' ? 'Back to the cards' : num(none) + ' without a card'; $('prNoCard').setAttribute('aria-pressed', String(s.view === 'none'));
    $('prRoots').classList.toggle('hidden', s.open !== 'skip' || !k.index); $('prRootsOn').checked = !s.cardsOnly;
    if (!s.open) return;
    const pes = s.open === 'pesukim', top = pes ? total : s.n - 1, on = i => (pes ? !s.pesukim || s.pesukim.has(i) : s.skip.has(i)), opt = at => Array.from({ length: top }, (_, i) => '<option value="' + (i + 1) + '"' + (i + 1 === at ? ' selected' : '') + '>' + WB.heNum(i + 1) + '</option>').join('');
    const nums = (pes ? some : [...s.skip]).sort((a, b) => a - b), key = s.n + s.open;
    $('prPanelTitle').textContent = pes ? 'Which pesukim of Perek ' + WB.heNum(s.n) + '?' : 'Words from which perakim do the boys already have?';
    if ($('prPanel').dataset.key !== key) { $('prPanel').dataset.key = key; $('prA').innerHTML = opt(nums[0] || 1); $('prB').innerHTML = opt(nums[nums.length - 1] || top); }   // the two boxes keep what he is choosing
    $('prChipAll').textContent = pes ? 'All' : 'All before'; $('prChipNone').textContent = 'None';
    $('prChips').innerHTML = Array.from({ length: top }, (_, i) => '<button type="button" class="prchip' + (on(i + 1) ? ' on' : '') + '" data-n="' + (i + 1) + '" aria-pressed="' + on(i + 1) + '" aria-label="' + (pes ? 'Pasuk ' : 'Perek ') + (i + 1) + '">' + WB.heNum(i + 1) + '</button>').join('');
  }
  function setPick(nums) { const k = perekPick(), all = k.s.open === 'pesukim' && nums.length === k.index.pesukim; if (k.s.open === 'pesukim') k.s.pesukim = all ? null : new Set(nums); else k.s.skip = new Set(nums); pkChanged(); }
  function printList() {
    const what = $('prWhat').value, q = $('prFind').value, k = perekPick(); if (k && k.s.view === 'none') return []; if (k && pkOn(k.s)) return WB.find(k.s.view === 'left' ? k.r.left.map(x => x.c) : k.s.view === 'same' ? k.r.left.filter(x => x.same.length).map(x => x.c) : k.r.cards, { q });
    if (!/^my:/.test(what)) return findIn(wordBook, q, what);
    const all = Object.assign({}, st.allWords, st.words), kind = id => { const w = all[id], s = E.statusOf(w); return !w ? '' : s === 'mastered' || E.isKnown(w) ? 'review' : 'learn'; };
    return findIn(wordBook, q, '').filter(c => { const k = c.ids.map(kind).filter(Boolean); return what === 'my:review' ? k.includes('review') : k.includes('learn') && !k.includes('review'); });
  }
  /* the words he chose, in the order of the list he is looking at (a perek: the order of the perek), then the others */
  const printCards = () => { const w = $('prWhat').value, k = perekPick(), here = /^my:/.test(w) ? [] : k && pkOn(k.s) ? k.r.all : findIn(wordBook, '', w); return [...new Set(here.concat(wordBook.words))].filter(c => st.printPick.has(c.id)); };
  const pageHTML = (p, i) => '<section class="psheet side-' + p.side + '" data-page="' + (i + 1) + '">' + p.cards.map(c => {
    if (!c) return '<div class="pc empty"></div>';
    if (p.side === 'back') return '<div class="pc" data-id="' + esc(c.id) + '"><span class="pen' + (c.en.length > 26 ? ' long' : '') + '">' + esc(c.en).replace(/\//g, '/<wbr>') + '</span></div>';
    const pic = cardPic(c); return '<div class="pc' + (pic ? '' : ' nopic') + '" data-id="' + esc(c.id) + '"><span class="phe' + (c.he.includes('/') ? ' forms' : '') + '" dir="rtl" lang="he">' + esc(c.he).replace(/\//g, '/<wbr>') + '</span>' + (pic ? '<span class="ppic' + (Pics.count((Pics.parse(pic) || {}).emoji || '') > 3 ? ' many' : '') + '">' + Pics.html(pic, '').replace(' loading="lazy"', '') + '</span>' : '') + '</div>';
  }).join('') + '</section>';
  /* other words, or another list: the numbers of the range fit the new list, the preview starts over, and pages made before are gone */
  function choicesChanged() { st.prSheet = 0; st.prPart = 0; st.printing = null; const area = $('printArea'); if (area) area.innerHTML = ''; const n = printList().length; $('prFrom').value = n ? 1 : ''; $('prTo').value = n || ''; renderPrint(); }
  function renderPrint() {
    const k = perekPick(), from = new Map(k ? k.r.left.map(x => [x.c.id, x]) : []), note = c => (k && /left|same/.test(k.s.view) && from.has(c.id) ? (from.get(c.id).same.length ? 'Same root as ' + from.get(c.id).same.map(w => w.he + ' (' + w.en + ')').join(', ') + ', in Perek ' : 'In Perek ') + WB.heList(from.get(c.id).from) : (k && k.r.notes[c.id]) || ''); renderPerekPick(k);
    const list = printList(), some = list.slice(0, st.prMax), cards = printCards(); $('prPick').classList.toggle('short', !!(k && pkOn(k.s) && !$('prFind').value && list.length <= 24));   // a short list needs no search and no "cards 1 to 9": more room for the words
    const n = cards.length, sheets = Math.ceil(n / WB.PER_PAGE), parts = WB.parts(n);
    $('prList').innerHTML = some.map((c, i) => '<button type="button" class="prword' + (st.printPick.has(c.id) ? ' on' : '') + '" data-id="' + esc(c.id) + '" aria-pressed="' + st.printPick.has(c.id) + '"><span class="prn">' + (i + 1) + '</span><span class="he" dir="rtl" lang="he">' + esc(c.he) + '</span><span>' + esc(c.en) + (k && k.r.roots[c.id] ? '<small class="prroot">Root <bdi>' + esc(k.r.roots[c.id]) + '</bdi></small>' : k && k.index ? '<small class="prroot">No root listed</small>' : '') + '</span>' + (note(c) ? '<small class="prnote"><bdi>' + esc(note(c)) + '</bdi></small>' : '') + '</button>').join('')
      + (list.length > some.length ? '<button type="button" class="btn ghost small" id="prMore">Show more (' + num(list.length - some.length) + ')</button>' : list.length ? '' : k && k.s.view === 'none' ? '<p class="rule">For you to review. These words are in the pesukim, but we have no card for them, so they are not printed:</p>' + k.r.missing.map(m => '<div class="prword nocard"><span dir="rtl" lang="he">' + m.at.map(([p, w]) => esc(w) + ' (' + WB.heNum(p) + ')').join(', ') + '</span></div>').join('') : '<p class="rule">No words here yet.</p>');
    $('prAll').textContent = 'Choose all ' + num(list.length); ['prFrom', 'prTo'].forEach(id => { $(id).max = list.length; $(id).disabled = !list.length; }); $('prRange').disabled = $('prAll').disabled = !list.length;
    $('prCount').textContent = num(n) + (n === 1 ? ' card' : ' cards') + (n ? ', ' + num(sheets) + (sheets === 1 ? ' sheet' : ' sheets') + ' of paper' : '');
    if (st.prPart > parts.length) st.prPart = 0;
    $('prPart').classList.toggle('hidden', parts.length < 2);
    $('prPart').innerHTML = '<option value="0">All ' + num(sheets) + ' sheets together</option>' + parts.map(p => '<option value="' + p.n + '">Part ' + p.n + ' of ' + parts.length + ': sheets ' + p.sheets[0] + ' to ' + p.sheets[1] + '</option>').join(''); $('prPart').value = String(st.prPart);
    $('prGo').textContent = st.prPart ? 'Print part ' + st.prPart : 'Print'; $('prGo').disabled = !n;
    const last = Math.max(0, Math.ceil(sheets / PREVIEW) - 1), at = st.prSheet = Math.min(Math.max(0, st.prSheet), last), first = at * PREVIEW;   // only the sheets on screen are made
    $('prNav').classList.toggle('hidden', !last); $('prPrev').disabled = !at; $('prNext').disabled = at === last; $('prAt').textContent = 'Sheets ' + num(first + 1) + ' to ' + num(Math.min(sheets, first + PREVIEW)) + ' of ' + num(sheets);
    $('prSheets').innerHTML = WB.sheets(cards.slice(first * WB.PER_PAGE, (first + PREVIEW) * WB.PER_PAGE)).map((p, i) => { const sh = first + Math.floor(i / 2), a = sh * WB.PER_PAGE + 1; return '<figure><figcaption>Sheet ' + num(sh + 1) + ', ' + p.side + ' (cards ' + num(a) + ' to ' + num(Math.min(n, a + WB.PER_PAGE - 1)) + ')</figcaption><div class="pview">' + pageHTML(p, first * 2 + i) + '</div></figure>'; }).join('') || '<p class="big-note">Choose words on the left.</p>';
  }
  function choosePrint(ids) { ids.forEach(id => st.printPick.add(id)); st.prSheet = 0; st.prPart = 0; renderPrint(); }
  /* "Cards 81 to 160" of the list he is looking at (also after a search): only these are chosen */
  function chooseRange() {
    const list = printList(), some = WB.range(list, $('prFrom').value, $('prTo').value);
    if (!some) return status('Type two numbers from 1 to ' + num(list.length) + ', the smaller one first.', true);
    status(''); st.printPick = new Set(); choosePrint(some.map(c => c.id));
  }
  /* The pages are made here, 10 sheets at a time with the count on the button, so a big list does not freeze the screen. All the pictures are there before the page is printed. */
  async function printNow() {
    if (!st.printPick.size || st.printing) return;
    const job = st.printing = {}, all = printCards(), part = WB.parts(all.length)[st.prPart - 1], cards = part ? all.slice(part.from - 1, part.to) : all, pages = WB.sheets(cards), total = pages.length / 2, step = WB.PART_SHEETS * 2; let late = 0;
    let area = $('printArea'); if (!area) { area = document.createElement('div'); area.id = 'printArea'; area.setAttribute('aria-hidden', 'true'); document.body.appendChild(area); }
    area.innerHTML = ''; $('prGo').disabled = true;
    try {
      for (let i = 0; i < pages.length; i += step) {
        $('prGo').textContent = 'Getting ready: ' + num(i / 2) + ' of ' + num(total);
        const box = document.createElement('div'); box.className = 'pbatch'; box.innerHTML = pages.slice(i, i + step).map((p, k) => pageHTML(p, i + k)).join(''); area.appendChild(box);
        const imgs = [...box.querySelectorAll('img')]; await Promise.race([Promise.all(imgs.map(x => (x.decode ? x.decode().catch(() => {}) : null))), new Promise(r => setTimeout(r, 15000))]);
        if (st.printing !== job) return;   // he went back, or chose other words
        imgs.forEach(x => { if (!x.complete) late++; if (!x.complete || !x.naturalWidth) dropPic(x); });
        await new Promise(r => setTimeout(r));
      }
      if (st.printing !== job) return;
      if (late) status(num(late) + (late === 1 ? ' picture' : ' pictures') + ' did not load. Those cards have only the word.', true);
      window.print();
      if (part) { st.prPart = Math.min(part.n + 1, WB.parts(all.length).length); st.prSheet = Math.floor((WB.parts(all.length)[st.prPart - 1].sheets[0] - 1) / PREVIEW); }   // the next part is ready to print
    } finally { if (st.printing === job) { st.printing = null; renderPrint(); } }
  }

  function renderWall() {
    st.mode = 'learn'; clearTimeout(st.autoTimer);
    const all = E.wallWords(st.bank, st.words), levels = byWeek() ? inOrder(Array.from(new Set(all.map(x => x.level)))) : [];
    if (!levels.includes(st.wallLevel)) st.wallLevel = 0;
    $('wallCount').textContent = all.length + (all.length === 1 ? ' word' : ' words') + ' mastered!';
    $('wallFilter').innerHTML = levels.length > 1 ? ['<button type="button" data-lv="0" class="' + (st.wallLevel === 0 ? 'on' : '') + '">All</button>'].join('') + levelChips(levels, st.wallLevel, levels.length > 8 ? '' : 'Week ') : '';
    $('wallFilter').classList.toggle('hidden', levels.length < 2);
    const list = st.wallLevel ? all.filter(x => x.level === st.wallLevel) : all;
    $('wallBox').innerHTML = list.length ? list.map(x => {
      const e = ent(x.id), pic = pictureOf(x.id);
      return '<div class="wtile" data-id="' + esc(x.id) + '" style="--h:' + ((x.level * 57) % 360) + '" tabindex="0" role="button" aria-pressed="false" aria-label="' + esc(String(e.en)) + ', tap to flip">'
        + '<div class="wface wfront"><div class="wpic">' + (pic ? Pics.html(pic, '') : '🖼️') + '</div><span class="he" dir="rtl" lang="he">' + esc(e.he) + '</span></div>'
        + '<div class="wface wback"><span class="en">' + esc(e.en) + '</span>' + say(e.en) + '</div></div>';
    }).join('') : '<p class="wallempty">' + (all.length ? 'No words here yet.' : 'No words mastered yet. Play a round and your first word lands here!') + '</p>';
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

  /* ---------- Continue Learning starts with the review cards (cards.js), then new words. The day's place is kept on this computer only (a database field would
     need a rules change). Not for a class that goes by the old Booklet's weeks, and not for his previous booklet words: those stay exactly as they were. ---------- */
  const cardsKey = () => 'shorashimCards:' + (st.demo ? 'teacher-demo' : String(sessionStorage.getItem('b3Games_studentId') || '')) + ':' + (st.side || (st.listKey === 'vocab1' ? 'main' : st.listKey));
  const cardsKept = () => { let k = null; try { k = JSON.parse(localStorage.getItem(cardsKey()) || 'null'); } catch (e) { /* private mode */ } return k || (st.cardsMem || {})[cardsKey()] || null; };
  const cardsKeep = s => { (st.cardsMem = st.cardsMem || {})[cardsKey()] = s; try { localStorage.setItem(cardsKey(), JSON.stringify(s)); } catch (e) { /* private mode */ } };
  function cardsToday() {
    if (byWeek() || st.side === 'booklet') return null;
    const o = { bank: st.bank, words: st.words, day: S.schoolDay(), rand: Math.random }, kept = cardsKept();
    return C.resume(kept, o) || C.start(Object.assign(o, { again: (kept && kept.again) || [] }));
  }
  const cardsLeft = () => { const s = cardsToday(); return s ? s.queue.length : 0; };
  function cardsDue() { if (st.cardsOff) return false; const s = cardsToday(); return !!s && C.step(s) !== 'end'; }
  function cardsBegin() {
    st.mode = 'cards'; st.round = null; st.hist = []; clock.reset(); st.cd = { s: cardsToday(), right: 0, asked: 0, busy: false }; cardsKeep(st.cd.s);
    cardsNext();
  }
  const cardsTime = () => { st.tot.seconds = Math.min(86400, st.tot.seconds + clock.take()); };   // his own report is not an answer, so only his time counts
  function cardsNext() {
    clearTimeout(st.autoTimer); const cd = st.cd; if (!cd) return;
    const s = cd.s, what = C.step(s); cd.busy = false;
    $('cdCount').textContent = what === 'card' ? '🔁 Review ' + (s.done.length + 1) + ' of ' + s.total : what === 'check' ? '⭐ Quick check' : '';
    $('cdBar').style.width = Math.round(100 * s.done.length / Math.max(1, s.total)) + '%';
    ['cdMain', 'cdCheck', 'cdDone'].forEach((id, i) => $(id).classList.toggle('hidden', ['card', 'check', 'end'][i] !== what));
    $('cdStop').classList.toggle('hidden', what === 'end');
    if (what === 'card') cardShow(s.queue[0]); else if (what === 'check') cardsCheck(); else cardsDone();
    show('v-cards');
  }
  function cardShow(id) {
    const e = ent(id), pic = pictureOf(id), box = $('cdPic');
    st.cd.id = id; st.cd.open = false;
    $('cdSay').innerHTML = 'Say the word and what it means <b>out loud</b>. Then tap the Hebrew.';
    $('cdHe').innerHTML = esc(e.he).replace(/\//g, '/<wbr>'); $('cdHe').classList.toggle('longhe', e.he.includes('/')); $('cdFace').disabled = false; $('cdFace').setAttribute('aria-label', 'Show what the word means');
    box.classList.toggle('hidden', !pic); box.innerHTML = pic ? Pics.html(pic, '') : '';
    $('cdEn').innerHTML = ''; $('cdRow').classList.add('off'); ['cdAgain', 'cdGot'].forEach(x => { $(x).disabled = true; });
  }
  /* he tapped the Hebrew: the English, read aloud once, with a 🔊 to hear it again */
  function cardOpen() {
    const cd = st.cd; if (!cd || cd.open || C.step(cd.s) !== 'card') return; cd.open = true; const e = ent(cd.id);
    $('cdSay').textContent = 'Did you know it?'; $('cdFace').disabled = true;
    $('cdEn').innerHTML = '<span class="en' + (e.en.length > 14 ? ' long' : '') + '">' + esc(e.en).replace(/\//g, '/<wbr>') + '</span>' + say(e.en, 'big');
    $('cdRow').classList.remove('off'); ['cdAgain', 'cdGot'].forEach(x => { $(x).disabled = false; }); $('cdGot').focus({ preventScroll: true });
    speak(e.en);
  }
  function cardSaid(got) { const cd = st.cd; if (!cd || !cd.open || cd.busy) return; cd.busy = true; cd.s = C.answer(cd.s, got); cardsKeep(cd.s); cardsTime(); cardsNext(); }
  /* A short check: real answers, saved and scored like any review answer (3 points right, 1 for trying). */
  function cardsCheck() {
    const cd = st.cd, p = C.check(cd.s, (ids, n) => Q.distinct(st.bank, ids, n)); cd.missed = []; $('cdMsg').textContent = '';
    $('cdBoard').className = p.kind === 'pairs' ? 'cdpairs' : 'cdchoice';
    if (p.kind === 'pairs') checkPairs(p.ids); else checkChoice(p.ids, 0);
  }
  function checkAnswered(id, activity, ok) {
    const cd = st.cd, w = E.checkAnswer(st.words[id], { activity, correct: ok, day: st.day }), pts = E.questionPoints(ok, 1, 'review');
    st.words[id] = w; cd.asked++; if (ok) { cd.right++; st.tot.right++; } else cd.missed.push(id);
    st.tot.planned++; st.tot.done++; st.pointsTotal += pts; st.tot.points += pts; tick(); checkUnlocks(); hud();
    if (!st.readOnly) { st.store.saveWord(id, w).catch(() => status('Could not save. Check your connection.', true)); savePoints(); saveDaily(); }
  }
  function checkOver() { const cd = st.cd; if (!cd) return; cd.s = C.checked(cd.s, cd.missed); cardsKeep(cd.s); saveProfile(); cardsNext(); }
  function checkChoice(ids, i) {
    const cd = st.cd; if (!cd) return; if (i >= ids.length) return checkOver();
    const id = ids[i], q = Q.build({ bank: st.bank, words: st.words, id, activity: 'heb_to_meaning', rand: Math.random }), pics = choicePics(q); let done = false;
    $('cdAsk').textContent = 'What does this word mean? ' + (i + 1) + ' of ' + ids.length; $('cdMsg').textContent = '';
    $('cdBoard').innerHTML = '<div class="prompt"><span class="he" dir="rtl" lang="he">' + esc(ent(id).he) + '</span>' + hebPicHTML(id, 'heb_to_meaning') + '</div><div class="choices">' + q.choices.map(c => enChoice(c, pics)).join('') + '</div>';
    const box = $('cdBoard').querySelector('.choices'); markPics(box, pics);
    box.querySelectorAll('.choice').forEach(b => { b.onclick = () => {
      if (done || st.cd !== cd) return; done = true; const ok = b.dataset.id === q.answer;
      box.querySelectorAll('.choice').forEach(x => { x.disabled = true; if (x.dataset.id === q.answer) x.classList.add('right'); else if (x === b) x.classList.add('wrong'); });
      $('cdMsg').textContent = ok ? '✓ Right!' : '✗ Not quite. This word will come back.'; checkAnswered(id, 'heb_to_meaning', ok);
      st.autoTimer = setTimeout(() => checkChoice(ids, i + 1), ok ? 800 : 2000);
    }; });
  }
  /* 6 pairs, 12 mixed tiles: 6 Hebrew, and 6 English with the word's own picture and a 🔊. The first wrong tap on a word is its answer; he still finds its pair. */
  function checkPairs(ids) {
    const cd = st.cd, miss = new Set(), left = new Set(ids); let sel = null;
    $('cdAsk').textContent = 'Match each Hebrew word to its meaning.';
    const tiles = E.shuffle(ids.map(id => ({ id, he: true })).concat(ids.map(id => ({ id, he: false }))), Math.random);
    $('cdBoard').innerHTML = tiles.map(t => { const e = ent(t.id), pic = t.he ? '' : pictureOf(t.id);
      return t.he ? '<div class="cw"><button type="button" class="choice he' + (e.he.includes('/') ? ' longhe' : '') + '" data-id="' + esc(t.id) + '" dir="rtl" lang="he">' + esc(e.he).replace(/\//g, '/<wbr>') + '</button></div>'
        : '<div class="cw hasSay"><button type="button" class="choice cdtile' + (e.en.length > 9 ? ' long' : '') + '" data-id="' + esc(t.id) + '">' + (pic ? Pics.choicePicHTML(pic) : '') + '<span class="ctext">' + esc(e.en).replace(/\//g, '/<wbr>') + '</span></button>' + say(e.en) + '</div>'; }).join('');
    $('cdBoard').querySelectorAll('.choice').forEach(b => { b.onclick = () => {
      if (st.cd !== cd || b.classList.contains('done') || !left.size) return;
      const isHe = x => x.classList.contains('he');
      if (!sel || isHe(sel) === isHe(b)) { const same = sel === b; if (sel) sel.classList.remove('sel'); sel = same ? null : b; if (sel) b.classList.add('sel'); return; }
      const h = isHe(b) ? b : sel, e = isHe(b) ? sel : b, id = h.dataset.id; sel.classList.remove('sel'); sel = null;
      if (id !== e.dataset.id) {
        if (!miss.has(id)) { miss.add(id); checkAnswered(id, 'match', false); }
        $('cdMsg').textContent = '✗ Not a pair. Try again.'; [h, e].forEach(x => x.classList.add('wrong')); setTimeout(() => [h, e].forEach(x => x.classList.remove('wrong')), 600); return;
      }
      [h, e].forEach(x => { x.classList.add('done'); x.disabled = true; }); left.delete(id); $('cdMsg').textContent = '✓ A pair!';
      if (!miss.has(id)) checkAnswered(id, 'match', true);
      if (!left.size) st.autoTimer = setTimeout(checkOver, 900);
    }; });
  }
  function cardsDone() {
    const cd = st.cd, s = cd.s, hard = s.again; cardsTime(); if (!st.readOnly) saveDaily(); st.justReviewed = true;
    $('cdTitle').textContent = '🎉 Review done!'; $('cdText').textContent = 'You reviewed ' + s.total + (s.total === 1 ? ' word' : ' words') + ' today.' + (hard.length ? ' These come first next time:' : '');
    $('cdHard').innerHTML = hard.slice(0, 12).map(id => '<span dir="auto">' + esc(ent(id).he) + ' = ' + esc(ent(id).en) + '</span>').join('') + (hard.length > 12 ? '<span>+ ' + (hard.length - 12) + ' more</span>' : '');
  }
  /* leaves the cards; his place is kept, so Continue Learning goes on from there today */
  function cardsEnd() { clearTimeout(st.autoTimer); if (!st.cd) return; st.cd = null; st.mode = 'learn'; cardsTime(); if (window.SolsVoice) window.SolsVoice.stop(); if (!st.readOnly) saveDaily(); }
  function cardsToWords() { cardsEnd(); st.cardsOff = true; begin(); }

  /* The teacher may choose another source while the boy is on the page. A round he is in is finished first; before the next one, and on the home screen, the page
     opens again on the new source. No answer from the database (Wi-Fi) = he goes on with the words he has. */
  let moving = false;
  async function sourceMoved(still) {
    if (moving) return true; if (!st.readKey) return false;
    const key = await Promise.race([st.readKey().catch(() => ''), new Promise(res => setTimeout(() => res(''), 2000))]);
    if (moving || !key || key === st.listKey || !still()) return moving;
    moving = true; status('Your teacher chose new words. Opening them…', false, 9000); setTimeout(() => location.reload(), 700); return true;   // what he just did is on its way to the database first
  }
  let going = false;
  async function go() { if (going) return; going = true; const moved = await sourceMoved(() => true); going = false; if (!moved) begin(); }

  function begin() {
    if (cardsDue()) return cardsBegin();
    if (st.justReviewed) { st.justReviewed = false; if (reviewDue()) keepQuick({ at: roundsDone() }); }   // he has just reviewed: no Quick review right on top of it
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
  /* a race that still has words to ask goes on over the next question (goOn); anything else that ends a game ends the race too */
  const raceOn = () => { const r = st.round && st.round.race; return !!r && r.at < r.items.length; };
  function endGame(goOn) { clearTimeout(st.autoTimer); if (!goOn && st.round && st.round.race) { const r = st.round.race; st.round.race = null; if (r.view) r.view.stop(); } if (st.stopGame) { try { st.stopGame(); } catch (e) { /* already stopped */ } st.stopGame = null; } }

  function next() {
    const racing = raceOn(); endGame(racing);
    if (racing) return ask(st.round.race.items[st.round.race.at]);   // a finished level is celebrated after the race
    if (st.levelQueue.length) return levelUp(st.levelQueue.shift());
    if (st.round.n >= st.round.size) return finishRound();
    const item = st.round.sh ? st.round.sh[st.round.n] : pick();
    if (!item) return finishRound();
    st.item = item;
    if (!st.words[item.id] && item.reason === 'new' && !item.shown) return intro(item);   // a brand-new word: he meets it first (the whole batch, one after another)
    ask(!st.round.sh && styleNow() === 'race' ? raceBegin(item) : item);
  }
  /* The words of the whole race are picked before it starts (only words he has met, none twice), so nothing comes in the middle of it. With too few words the turn is
     multiple choice; with fewer than planned the race is shorter. Every word is asked, scored and saved exactly like one question of any other game. */
  function raceBegin(item) {
    const R0 = st.round, bp = Rd.blockPos(R0.plan, R0.n + 1);
    const items = Rd.raceItems(item, bp.n - bp.q + 1, had => E.pickNext({ bank: st.bank, words: practiceWords(), profile: st.profile, day: st.day, rand: Math.random, noNew: true, allowed: Rd.STYLE_ACTIVITIES.race,
      hist: st.hist.concat(had.map(x => ({ id: x.id, ok: true }))), sinceMaint: st.sinceMaint + had.length, sinceGame: 0, skipIds: R0.skipIds.concat(had.map(x => x.id)) }));
    if (items.length < 2) { R0.plan = Rd.setBlock(R0.plan, R0.n + 1, bp.n - bp.q + 1, 'mc'); return item; }
    if (items.length < bp.n - bp.q + 1) { R0.plan = Rd.setBlock(R0.plan, R0.n + 1, items.length); R0.size = Rd.planSize(R0.plan); }
    R0.race = { items, at: 0, view: null };
    return items[0];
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
  // the Dictionary and the printed cards: a picture whose file is gone leaves just the word, never a broken-picture box
  const dropPic = img => { const box = img && img.closest && img.closest('.ppic, .dictrow .wpic'); if (!box) return; if (box.classList.contains('ppic')) { box.closest('.pc').classList.add('nopic'); box.remove(); } else { box.classList.add('none'); box.textContent = ''; } };
  document.addEventListener('error', ev => dropPic(ev.target), true);
  const flashData = (id, buttons) => { const e = ent(id); return { he: e.he, en: e.en, deco: st.deco[id] || '', pic: helpPic(id, 'flash'), onDeco: url => { st.deco[id] = url; }, buttons }; };
  const gameCtx = onDone => ({ say, onDone, B, heb: id => hebPicHTML(id, st.act), hebPics, play: id => speak(ent(id).en), points: () => st.pointsTotal, choicePics, enChoice, markPics });

  /* Pictures on the English answers (owner 2026-12-20): in every Hebrew-to-English multiple choice (word check, rounds, word race, speed run)
     each answer shows the approved picture of ITS OWN word beside the meaning, all the same size, with its own 🔊 that only speaks (never answers).
     All or nothing: one answer without an approved picture, or one picture that does not load, and the whole question shows none,
     so a picture can never give the answer away. The English and the 🔊 always stay. Nothing about the words asked or the scoring changes. */
  function choicePics(q) { if (q && q.type === 'heb_to_meaning' && helpPic(q.target, q.activity)) return null;   // the picture is on the Hebrew word: the same picture on its answer would leave nothing to read
    return Pics && q && q.type === 'heb_to_meaning' && Array.isArray(q.choices) ? Pics.choicePics(st.pictures, q.choices.map(c => c.id)) : null; }
  function enChoice(c, pics) {
    const pic = pics && pics[c.id] ? Pics.choicePicHTML(pics[c.id]) : '';
    if (!pic) return '<div class="cw hasSay"><button type="button" class="choice" data-id="' + esc(c.id) + '">' + esc(c.label) + '</button>' + say(c.label) + '</div>';
    return '<div class="cw hasSay hasPic"><button type="button" class="choice withpic" data-id="' + esc(c.id) + '">' + pic + '<span class="ctext">' + esc(c.label).replace(/\//g, '/<wbr>') + '</span></button>' + say(c.label) + '</div>';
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
    endGame(raceOn());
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
    } else if (game === 'race' && R0.race) {   // the same track from the first word to the last
      const q = build(item.activity), r = R0.race; r.at++;
      st.q = q; st.act = q.activity; $('qText').textContent = label + 'get to the finish before the robot.';
      board.classList.remove('hidden'); if (!r.view) r.view = G.race(board, r.items.length); r.view.ask(q, gameCtx(fin));
    } else if (game === 'shoot' || game === 'whack' || game === 'catch') {
      const q = build('meaning_to_heb');
      st.q = q; st.act = q.activity; $('qText').textContent = label + (game === 'whack' ? 'whack the Hebrew sign that means the word.' : 'find the Hebrew word that means this.');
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
    if (!r) { $('meetHe').innerHTML = esc(e.he).replace(/\//g, '/<wbr>'); $('meetHe').classList.toggle('longhe', e.he.includes('/')); $('meetRoot').textContent = ''; $('meetForms').innerHTML = ''; }
    const same = r ? r.forms.find(f => plain(f.he) === plain(e.he)) : null;
    $('meetHe').innerHTML = same && B ? B.highlightHTML(Object.assign({}, same, { he: same.he }), esc, 'sh-root') : esc(e.he);
    if (r) $('meetRoot').textContent = r.disp;
    $('meetEn').innerHTML = esc(e.en).replace(/\//g, '/<wbr>'); $('meetSay').innerHTML = say(e.en, batch ? 'big' : '');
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
    if (st.resolved) return;   // one question counts once: a second tap ("I knew it" twice) gave points again and skipped the next question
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
    if (res && res.race) st.autoTimer = setTimeout(next, res.race.end ? RACE_PAUSE.end : ok ? RACE_PAUSE.right : RACE_PAUSE.wrong);   // the robot is driving: no Next button in a race (after a miss he already found the right one)
    else if (ok) st.autoTimer = setTimeout(next, nowMastered || fresh.length || st.levelQueue.length ? BIG_PAUSE : RIGHT_PAUSE);   // no Next button after a right answer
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
  /* A finished set of words pays once. The regular path remembers its own (completed); on the teacher's other lists nothing is saved for it, so it is remembered by its words. */
  const setKey = n => 'done:' + L.hash8(st.bank.levels[n - 1].ids.slice().sort().join('|'));
  function saveProfile() {
    const up = E.updateProfile(st.bank, st.words, st.profile);
    st.profile = Object.assign({}, up.profile, { lastActive: Date.now(), totalActiveSeconds: Math.min(999999999, (st.profile.totalActiveSeconds || 0) + Math.max(0, st.tot.seconds - st.secSaved)) });
    st.secSaved = st.tot.seconds;
    up.events = up.events.filter(ev => !(ev.type === 'levelUp' && (st.bank.levels[ev.level - 1] || {}).part));   // previous booklet words: only a whole week is a finished week, as before
    if (st.side || st.main.saved) up.events = up.events.filter(ev => { if (ev.type !== 'levelUp') return true; const k = setKey(ev.level); if (st.unlocked[k]) return false; st.unlocked[k] = Date.now(); return true; });
    st.events = st.events.concat(up.events);
    up.events.forEach(ev => { if (ev.type === 'levelUp') { st.levelQueue.push(ev.level); st.pointsTotal += R.LEVEL_BONUS; st.points += R.LEVEL_BONUS; st.tot.points += R.LEVEL_BONUS; if (st.round) st.round.levelUps.push(ev.level); } });
    if (up.events.length) { checkUnlocks(); hud(); savePoints(); }
    if (!st.side) st.main.profile = st.profile;
    if (st.readOnly) return;
    if (st.side || byWeek() || st.main.saved) {   // Booklet / Perakim: their steps come from the words he mastered, nothing of My Path changes but the theme and his time
      const at = st.main.saved ? 'saved' : 'profile';   // the Booklet as the class's own list: what was saved from its old levels stays as it is
      const main = st.main[at] = Object.assign({}, st.main[at], { theme: st.profile.theme, lastActive: st.profile.lastActive, totalActiveSeconds: st.profile.totalActiveSeconds });
      const keep = E.savedProfile(main); if (keep.startBy !== 'test' && keep.startBy !== 'teacher') { delete keep.start; delete keep.startBy; delete keep.placedAt; }
      st.store.saveProfile(keep).catch(() => status('Could not save.', true));
      if (!st.side) { const s = E.summary(st.bank, st.words, st.profile); st.store.saveSummary({ mastered: s.mastered, learning: s.learning, needsWork: s.needsWork, level: st.bank.week || s.level, lastActive: st.profile.lastActive, totalActiveSeconds: st.profile.totalActiveSeconds }).catch(() => {}); }
      return;
    }
    const sm = E.summary(st.bank, st.words, st.profile);
    // a start level is only ever saved with its source (the test or the teacher); a default one in memory is never written
    const toSave = E.savedProfile(st.profile); if (toSave.startBy !== 'test' && toSave.startBy !== 'teacher') { delete toSave.start; delete toSave.startBy; delete toSave.placedAt; }
    st.store.saveProfile(toSave).catch(() => status('Could not save.', true));
    st.store.saveSummary({ mastered: sm.mastered, learning: sm.learning, needsWork: sm.needsWork, level: sm.level, lastActive: st.profile.lastActive, totalActiveSeconds: st.profile.totalActiveSeconds }).catch(() => {});
  }

  function levelUp(n) {
    const size = (st.bank.levels[n - 1] || { ids: [] }).ids.length, nextLv = levelInfo().n;
    $('luText').textContent = '🎉 ' + doneText(n) + ' 🎉';
    const hard = (st.bank.levels[n - 1] || { ids: [] }).ids.filter(id => E.statusOf(st.words[id]) !== 'mastered').length;   // passed with his last hard words still open (engine: lastWords)
    $('luSub').textContent = (hard ? 'You worked hard! ' + (hard === 1 ? '1 word' : hard + ' words') + ' will keep coming until you know ' + (hard === 1 ? 'it' : 'them') + '.' : 'You mastered all ' + size + ' words.') + ' +' + R.LEVEL_BONUS + ' ⭐';
    $('luMap').classList.toggle('hidden', !byWeek()); if (byWeek()) weekMap($('luMap'), true);
    $('luGo').textContent = (byWeek() ? !(st.profile.completed || []).includes(nextLv) : nextLv > n) ? (byWeek() ? 'On to ' + lvName(nextLv) : 'More words') + ' →' : 'Continue';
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
    R0.levelUps.forEach(l => lines.push('<li>🏅 ' + doneText(l) + '</li>'));
    R0.unlocks.forEach(u => lines.push('<li>🎁 New ' + esc(u.kind) + ': ' + esc(u.name) + '</li>'));
    // at most 4 lines, so the card always fits on one screen (owner 2026-12-13)
    const MAXL = 4, shown = lines.length > MAXL ? lines.slice(0, MAXL - 1).concat('<li class="evmore">🎁 + ' + (lines.length - MAXL + 1) + ' more prizes: see My rewards</li>') : lines;
    $('doneEvents').innerHTML = shown.join('');
    $('moreBtn').classList.toggle('hidden', !R0.sh && !pick());
    st.round = null; hud();
    show('v-done');
  }

  /* ---------- "Check what I know", only when the boy asks for it himself (never needed to start, issue 1606): plain questions, no feedback, goes on by itself ---------- */
  function placeBegin(from, resume) {
    st.mode = 'place'; st.retest = Number(from) || 1; st.pl = resume || E.placementStart(st.bank, from); clock.reset(); st.round = null;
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
    retestFinish(fresh, known.length);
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
    b.classList.toggle('hidden', !here);
    b.disabled = used; b.classList.toggle('used', used);
    $('retestTxt').textContent = open ? 'Finish my check' : used ? (onPerek() ? 'Checked today' : 'You can check again tomorrow') : 'Check what I know';
  }
  function retestIntro() {
    const kept = keptTest(), left = onPerek() ? (checkedToday() ? 0 : 1) : testsLeft(); if ((st.side && !onPerek()) || (!left && !kept)) return renderHome();
    $('rintroTitle').textContent = kept ? 'Finish my check' : onPerek() ? 'Check what I know in Perek ' + perekNo() : 'Check what I know';
    $('rstartBtn').textContent = kept ? 'Go on with my check' : 'Start the check';
    $('rintroRule').textContent = kept ? 'You already answered ' + kept.pl.asked.length + (kept.pl.asked.length === 1 ? ' word.' : ' words.') + ' You go on from there, and it is still the same check.' : onPerek() ? 'You can do this once a day in each perek. Words you know are skipped.' : (left === 1 ? 'This is your last check for today.' : 'You can do this ' + left + ' more times today.') + ' Once you start, finish it.';
    $('rstartBtn').disabled = false;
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
    $('pdoneText').textContent = n ? '🎉 You skipped ahead!' : 'You go on from the same place.';
    $('pdoneSub').textContent = n ? 'You keep every word you mastered.' + (knew ? ' The words you knew will come back once in review.' : '')
      : 'Good try! You keep every word you mastered. Practice some more, and you can check again ' + (!perek && testsLeft() ? 'today.' : 'tomorrow.');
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
    $('startBtn').onclick = () => { st.cardsOff = false; go(); };
    $('cdFace').onclick = () => cardOpen(); $('cdGot').onclick = () => cardSaid(true); $('cdAgain').onclick = () => cardSaid(false);
    $('cdGo').onclick = () => cardsToWords(); $('cdStop').onclick = () => { cardsEnd(); renderHome(); };
    $('nextBtn').onclick = () => next();
    $('stopBtn').onclick = () => { endGame(); if (st.round) st.round.n = st.round.size; next(); };
    $('unsureBtn').onclick = () => unsure();
    $('skipBtn').onclick = () => skip();
    $('lvMap').onclick = ev => { const b = ev.target.closest('[data-week]'); if (b) { st.weekShown = Number(b.dataset.week); openMore(); } };
    $('allWordsBtn').onclick = () => renderAllWords(); $('allBack').onclick = () => renderHome();
    $('tiles').onclick = ev => { if (ev.target.closest('[data-say]')) return; const t = ev.target.closest('.tile[data-id]'); if (t) wordHint(t.dataset.id); };
    $('tiles').onkeydown = ev => { if (ev.key !== 'Enter' && ev.key !== ' ') return; const t = ev.target.closest('.tile[data-id]'); if (t) { ev.preventDefault(); wordHint(t.dataset.id); } };
    document.querySelectorAll('[data-hint]').forEach(el => { el.onclick = () => status(el.dataset.hint, false, 4000); el.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); status(el.dataset.hint, false, 4000); } }; });
    $('moreBtn').onclick = () => (st.again || go)();
    $('shoreshBtn').onclick = () => beginShoresh();
    $('extraBtn').onclick = () => extraPick(); $('extraBack').onclick = () => openMore(); $('moreActs').onclick = () => openMore(); $('moreBack').onclick = () => renderHome(); document.querySelectorAll('.extrag').forEach(b => { b.onclick = () => extraBegin(b.dataset.g); });
    $('pairsBtn').onclick = () => pairsPick(); $('pairPickBack').onclick = () => extraPick(); $('pairStop').onclick = () => pairsPick(); $('pairOther').onclick = () => pairsPick(); $('pairHome').onclick = () => renderHome(); window.addEventListener('resize', () => { if (st.pairs) pairsFit(); });
    $('finishBtn').onclick = () => renderHome();
    $('retestBtn').onclick = () => retestIntro(); $('rstartBtn').onclick = () => retestBegin(); $('rbackBtn').onclick = () => renderHome();
    $('pgoBtn').onclick = () => renderHome();
    $('rewardsBtn').onclick = () => renderRewards();
    $('speedBtn').onclick = () => speedPick();
    $('wallBtn').onclick = () => renderWall();
    $('knowBtn').onclick = () => { st.knowShow = 'all'; $('knowFind').value = ''; renderKnow(); $('knowBox').scrollTop = 0; };
    $('knowFind').oninput = () => renderKnow(); $('knowLv').onclick = ev => { const b = ev.target.closest('[data-show]'); if (b) { st.knowShow = b.dataset.show; renderKnow(); } };
    $('knowBox').onclick = ev => { const b = ev.target.closest('.ktile'); if (b) toggleKnown(b.dataset.id); };
    const cannot = e => { console.error(e); status('Could not open this. Please try again.', true); };
    $('dictBtn').onclick = () => openDict().catch(cannot); $('dictBack').onclick = () => renderHome();
    $('dictFind').oninput = $('dictWhere').onchange = () => { st.dictMax = DICT_STEP; renderDict(); $('dictBox').scrollTop = 0; };
    $('dictBox').onclick = ev => { if (ev.target.closest('#dictMore')) { st.dictMax += DICT_STEP; renderDict(); } };
    $('printBtn').onclick = () => openPrint().catch(cannot); $('prBack').onclick = () => { st.printPick = new Set(); choicesChanged(); renderHome(); }; $('prGo').onclick = () => printNow().catch(cannot);
    $('prWhat').onchange = () => { $('prFind').value = ''; st.prMax = PRINT_LIST; choicesChanged(); $('prList').scrollTop = 0; }; $('prFind').oninput = () => { st.prMax = PRINT_LIST; choicesChanged(); };
    $('prAll').onclick = () => { st.printing = null; choosePrint(printList().map(c => c.id)); }; $('prNone').onclick = () => { st.printPick = new Set(); choicesChanged(); };
    $('prRange').onclick = () => { st.printing = null; chooseRange(); }; ['prFrom', 'prTo'].forEach(id => { $(id).onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); $('prRange').click(); } }; });
    [['prPesukim', 'pesukim'], ['prSkip', 'skip']].forEach(([id, o]) => { $(id).onclick = () => { const k = perekPick(); k.s.open = k.s.open === o ? '' : o; $('prPanel').dataset.key = ''; renderPrint(); }; });
    $('prDone').onclick = () => { const k = perekPick(), id = k.s.open === 'skip' ? 'prSkip' : 'prPesukim'; k.s.open = ''; renderPrint(); $(id).focus(); }; $('prRootsOn').onchange = () => { perekPick().s.cardsOnly = !$('prRootsOn').checked; pkChanged(); }; [['prSame', 'same'], ['prLeft', 'left'], ['prNoCard', 'none']].forEach(([id, v]) => { $(id).onclick = () => { const k = perekPick(); k.s.view = k.s.view === v ? '' : v; st.printing = null; st.prMax = PRINT_LIST; $('prFind').value = ''; const n = printList().length; $('prFrom').value = n ? 1 : ''; $('prTo').value = n || ''; renderPrint(); $('prList').scrollTop = 0; }; });
    $('prAB').onclick = () => { const a = Number($('prA').value), b = Number($('prB').value); setPick(Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => Math.min(a, b) + i)); };
    $('prChipAll').onclick = () => setPick([...$('prChips').children].map(x => Number(x.dataset.n))); $('prChipNone').onclick = () => setPick([]);
    $('prChips').onclick = ev => { const b = ev.target.closest('.prchip'); if (!b) return; const n = Number(b.dataset.n); setPick([...$('prChips').children].filter(x => (Number(x.dataset.n) === n) !== x.classList.contains('on')).map(x => Number(x.dataset.n))); const again = $('prChips').querySelector('[data-n="' + n + '"]'); if (again) again.focus(); };
    $('prPrev').onclick = () => { st.prSheet--; renderPrint(); }; $('prNext').onclick = () => { st.prSheet++; renderPrint(); };
    $('prPart').onchange = () => { st.prPart = Number($('prPart').value) || 0; const p = WB.parts(st.printPick.size)[st.prPart - 1]; st.prSheet = p ? Math.floor((p.sheets[0] - 1) / PREVIEW) : 0; renderPrint(); };
    $('prList').onclick = ev => { if (ev.target.closest('#prMore')) { st.prMax += PRINT_LIST; return renderPrint(); } const b = ev.target.closest('.prword'); if (!b) return; const id = b.dataset.id; st.printing = null; if (st.printPick.has(id)) st.printPick.delete(id); else st.printPick.add(id); renderPrint(); };
    $('oldBtn').onclick = () => openOld().catch(cannot); $('oldBack').onclick = () => openMore(); $('oldGo').onclick = () => practiceOld();
    $('oldWeeks').onclick = ev => { const b = ev.target.closest('[data-week]'); if (b) { st.oldWeek = Number(b.dataset.week); renderOld(); } };
    $('knowBack').onclick = () => renderHome();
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
    document.addEventListener('visibilitychange', () => { if (!document.hidden) freshStars().catch(() => {}); });
    // a tap on Weekly booklet in the middle of something does not throw him out of it
    $('solsLink').addEventListener('click', ev => {
      const busy = st.mode === 'speed' ? 'Finish your speed run first.' : st.mode === 'review' ? 'Finish your Quick review first.' : st.mode === 'cards' ? 'Finish your review first.' : st.mode === 'place' || st.round ? 'Finish your game first.' : '';
      if (busy) { ev.preventDefault(); status(busy, false, 4000); }
    });
    try {
      const vocab = await (await fetch('bank.json?v=20261215-vocab3')).json();
      st.day = S.schoolDay(); st.vocab = vocab.entries;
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
      const key = String(settings.listKey || Src.PATH), perek = Src.perekOf(key);
      const builtin = key === Src.PATH || /^c-/.test(key) ? [] : await loadBuiltin();
      const custom = /^c-/.test(key) && !perek ? await S.readList(db, info.workspaceId, info.classId, key) : null;
      const srcLog = await S.readList(db, info.workspaceId, info.classId, Src.LOG_ID);   // the class's earlier switches (source.js)
      const chosen = L.activeFor({ settings, vocabBank: vocab, builtin, custom, perakim: perek ? await loadPerakim() : null });
      if (chosen.error) return block(chosen.error + ' Ask your teacher.');
      const act = perek ? L.activeFor({ settings: {}, vocabBank: vocab, builtin, custom }) : chosen;   // a perek is opened next to the regular path (useTab)
      st.readKey = async () => String((await S.readSettings(db, info.workspaceId, info.classId)).listKey || Src.PATH);
      st.readWeek = () => S.readList(db, info.workspaceId, info.classId, L.WEEK_ID);
      const weekly = key === 'booklet';   // the class's own list is the Booklet: it goes by week too, with no word check and no levels
      st.list = act; st.listKey = key; tagRoots(act.bank); const bank = st.bank = weekly ? await bookletBank() : act.bank;
      st.store = st.demo ? S.forDemo() : S.forStudent(db, info.workspaceId, info.classId, studentId);
      if (!st.demo && !st.readOnly) await st.store.finishPoints();   // stars of a tab that was closed right after an answer
      const data = await st.store.load();
      st.pictures = await S.readPictures(db).catch(() => ({}));
      st.allWords = {}; Object.keys(data.words || {}).forEach(id => { const n = E.normalizeWord(data.words[id]); if (n) st.allWords[id] = n; });
      st.words = wordsOf(bank);
      const v = Src.view({ data, settings, log: srcLog, key }), kept = weekly || v.keep;   // which list his saved level belongs to
      const res = E.resolvePlacement(v.profile, v.teacher, act.bank, v.unlocked);
      if (kept) res.changed = false;
      st.profile = E.updateProfile(bank, st.words, weekly ? { start: 1, theme: res.profile.theme, totalActiveSeconds: res.profile.totalActiveSeconds } : res.profile).profile;
      st.main = { key: act.key, bank, full: act.bank.entries, profile: st.profile, saved: kept ? Object.assign({}, data.profile) : null }; st.side = '';
      st.teacher = data.teacher || {};
      st.summary = data.summary || {}; starsFrom(data.points); st.unlocked = Object.assign({}, (data.points && data.points.unlocked) || {});
      $('topPts').textContent = '⭐ ' + st.pointsTotal;   // every first screen shows his stars, the word check too (it used to say 0)
      const td = (data.daily || {})[st.day];
      if (td) st.tot = { planned: td.planned || 0, done: td.done || 0, right: td.right || 0, seconds: td.seconds || 0, points: td.points || 0 };
      clock.reset(); st.secSaved = st.tot.seconds;
      applyTheme(st.profile.theme);
      if (res.changed) saveProfile();   // the level the teacher set is now his
      if (perek) await useTab('perek', perek);
      else renderHome();
      { const open = new URLSearchParams(location.search).get('open'); if (open === 'dictionary') await openDict(); else if (open === 'cards') await openPrint(); }   // the teacher page's links
      { const q = new URLSearchParams(location.search); if (q.get('b3Multiplayer') === 'start' || q.get('b3Multiplayer') === 'host' || q.get('b3MultiplayerRoom')) st.openFriends(); }   // a link from the Multiplayer Center
    } catch (e) {
      console.error(e);
      block('Could not load your words. Please refresh the page.');
    }
  }
  start();
})();
