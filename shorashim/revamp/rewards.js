/* Shorashim revamp: rewards that stay INSIDE Shorashim (never Student Rewards). Pure: no DOM, no Firebase.
   Points (mostly for right answers, a little for trying) unlock things inside Shorashim: extra quick games, colour themes and milestone badges.
   Nothing is ever spent or taken away: an item unlocks when his points (or his progress) reach it, and stays unlocked. */
(function (root, factory) {
  const api = factory(typeof require === 'function' && typeof module === 'object' ? require('./rounds.js') : root.ShorashimRounds);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimRewards = api;
})(typeof window !== 'undefined' ? window : globalThis, function (Rounds) {
  'use strict';

  /* The new quick games unlock with points (the games from the live tool, and Odd one out, are there from the start). Tap only, no typing. */
  const HOW = { memory: 'Flip two numbered cards to find a Hebrew word and its meaning.', catch: 'Tap the right Hebrew word before it lands.', truefalse: 'Does the Hebrew word mean this? Tap yes or no.' };
  const GAMES = Object.freeze(Object.keys(Rounds.GAMES).filter(k => Rounds.GAMES[k].unlock > 0).map(k => ({ key: k, name: Rounds.GAMES[k].name, icon: Rounds.GAMES[k].icon, at: Rounds.GAMES[k].unlock, how: HOW[k] || '' })));
  const THEMES = Object.freeze([
    { key: 'classic', name: 'Classic', icon: '🟣', at: 0 },
    { key: 'ocean', name: 'Ocean', icon: '🌊', at: 100 },
    { key: 'sunset', name: 'Sunset', icon: '🌅', at: 200 },
    { key: 'space', name: 'Space', icon: '🚀', at: 350 },
    { key: 'forest', name: 'Forest', icon: '🌲', at: 500 },
  ]);
  /* Milestone badges: each one is earned by his progress (state = { total, mastered, bestStreak, completed }). */
  const BADGES = Object.freeze([
    { key: 'first', icon: '🌱', name: 'First word mastered', test: s => s.mastered >= 1 },
    { key: 'm5', icon: '⭐', name: '5 words mastered', test: s => s.mastered >= 5 },
    { key: 'm10', icon: '🌟', name: '10 words mastered', test: s => s.mastered >= 10 },
    { key: 'm25', icon: '🏆', name: '25 words mastered', test: s => s.mastered >= 25 },
    { key: 'streak5', icon: '🔥', name: '5 right in a row', test: s => s.bestStreak >= 5 },
    { key: 'streak10', icon: '☄️', name: '10 right in a row', test: s => s.bestStreak >= 10 },
    { key: 'pts100', icon: '💯', name: '100 points', test: s => s.total >= 100 },
    { key: 'pts500', icon: '💎', name: '500 points', test: s => s.total >= 500 },
    { key: 'level1', icon: '🏅', name: 'First set of words done', test: s => s.completed >= 1 },
  ]);
  const KEY_RE = /^[a-z]{3,12}:[a-z0-9-]{1,30}$/;   // the shape the database rules allow for points/unlocked

  const keyOf = (kind, key) => kind + ':' + key;
  const state = s => ({ total: Number(s && s.total) || 0, mastered: Number(s && s.mastered) || 0, bestStreak: Number(s && s.bestStreak) || 0, completed: Number(s && s.completed) || 0 });

  /* Every item he qualifies for right now, as keys like "game:memory". */
  function earned(s) {
    const st = state(s), out = [];
    GAMES.forEach(g => { if (st.total >= g.at) out.push(keyOf('game', g.key)); });
    THEMES.forEach(t => { if (st.total >= t.at) out.push(keyOf('theme', t.key)); });
    BADGES.forEach(b => { if (b.test(st)) out.push(keyOf('badge', b.key)); });
    return out;
  }
  const catalog = () => [].concat(GAMES.map(g => Object.assign({ kind: 'game', id: keyOf('game', g.key) }, g)), THEMES.map(t => Object.assign({ kind: 'theme', id: keyOf('theme', t.key) }, t)), BADGES.map(b => ({ kind: 'badge', id: keyOf('badge', b.key), key: b.key, icon: b.icon, name: b.name })));
  const find = id => catalog().find(c => c.id === id);

  /* Items he has just earned that are not yet in his saved "unlocked" map. */
  function newlyUnlocked(unlocked, s) {
    const have = unlocked || {};
    return earned(s).filter(k => !have[k]).map(find);
  }
  const unlockedGames = (s, saved) => GAMES.filter(g => (saved && saved[keyOf('game', g.key)]) || state(s).total >= g.at).map(g => g.key);

  /* Extra points on top of the answer itself: a word becoming mastered and a short run of right answers. */
  const MASTERED_BONUS = 25, LEVEL_BONUS = 50 /* was 100 with levels of 10 words */, STREAK_BONUS = { 3: 3, 5: 5, 10: 10 };
  function extras(o) {
    let bonus = 0; const notes = [];
    if (o.ok && STREAK_BONUS[o.streak]) { bonus += STREAK_BONUS[o.streak]; notes.push('🔥 ' + o.streak + ' in a row!'); }
    if (o.ok && o.nowMastered) { bonus += MASTERED_BONUS; notes.push('⭐ Mastered!'); }
    return { bonus, notes };
  }
  const streakText = n => (n >= 2 ? '🔥 ' + n + ' in a row' : '');

  return { GAMES, THEMES, BADGES, KEY_RE, MASTERED_BONUS, LEVEL_BONUS, STREAK_BONUS, keyOf, earned, catalog, find, newlyUnlocked, unlockedGames, extras, streakText };
});
