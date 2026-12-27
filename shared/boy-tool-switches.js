/*
 * One boy's own tool switches (Students & passcodes: classes/<c>/members/<boy>/toolAccess/<tool> = false) and the items of the lock
 * page. His page checks his own switch before the lock (game-gate.js, index.html, multiplayer/identity.js), so an item that is open
 * for his class stays closed for him. Used by one-lock-editor.js to say so. tests/boy-tool-switches.test.cjs checks that every item
 * goes with the switch his page really looks at.
 */
(function (root) {
  'use strict';
  // The switches that go by more than one name (backend/functions/student-tool-policy.js).
  var ALIASES = { 'class-gallery': ['gallery', 'tag', 'class-gallery'], 'rashi-letters': ['rashi', 'rashi-letters'] };
  // Games with their own page and their own switch. Every other game is played in the Arcade: one switch, "multiplayer-center".
  var OWN_GAMES = ['game-show', 'shorashim', 'yiddish', 'gematria', 'weekly-quiz', 'rashi-letters', 'sols-shoroshim'];
  function switchesOf(item, policy) {
    if (policy.isGame(item) && OWN_GAMES.indexOf(item) < 0) return ['multiplayer-center'];
    return ALIASES[item] || [item];
  }
  function isOff(toolAccess, item, policy) {
    return !!toolAccess && switchesOf(item, policy).some(function (s) { return toolAccess[s] === false; });
  }
  var api = { switchesOf: switchesOf, isOff: isOff, OWN_GAMES: OWN_GAMES };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3BoySwitches = api;
})(typeof window !== 'undefined' ? window : globalThis);
