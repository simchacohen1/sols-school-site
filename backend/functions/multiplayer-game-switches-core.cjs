'use strict';
// The teacher's on/off switch for each multiplayer game, kept per class. A game that is off disappears from his boys' game list,
// and the server refuses to open or join it for them. Pure rules only; multiplayer-games.js does the database work.

const dreidel = require('./dreidel-engine.js');

const RACE_KEYS = ['shorashim', 'yiddish', 'gematria', 'weekly-quiz', 'rashi-letters'];
const ARCADE_KEYS = ['connect-four', 'tic-tac-toe', 'memory-match', 'checkers', 'reversi', 'bingo', 'math-race', 'set', 'ludo', 'dominoes', 'go-fish', 'uno-style'];
const PLAYGROUND_KEYS = ['tag', 'manhunt', 'dreidel-ice'];
const ALL_GAME_KEYS = Object.freeze([...RACE_KEYS, ...ARCADE_KEYS, ...dreidel.MODE_KEYS, ...PLAYGROUND_KEYS]);
const KNOWN = new Set(ALL_GAME_KEYS);

// What is stored: { [gameKey]: true } for each game that is off. Unknown keys are dropped.
function normalize(raw) {
  const out = {};
  if (raw && typeof raw === 'object') for (const key of Object.keys(raw)) if (KNOWN.has(key) && raw[key] === true) out[key] = true;
  return out;
}
// What a teacher may ask for: either every game on/off, or an exact list of the games that are off.
function fromRequest(data) {
  if (data && data.mode === 'all-on') return {};
  if (data && data.mode === 'all-off') return Object.fromEntries(ALL_GAME_KEYS.map(key => [key, true]));
  const disabled = data && data.disabled;
  if (!disabled || typeof disabled !== 'object' || Array.isArray(disabled)) throw new Error('Choose which games are on and off.');
  for (const key of Object.keys(disabled)) if (!KNOWN.has(key)) throw new Error('Unknown game: ' + String(key).slice(0, 40));
  return normalize(disabled);
}
const isDisabled = (raw, gameKey) => !!(raw && typeof raw === 'object' && raw[gameKey] === true);

module.exports = { ALL_GAME_KEYS, normalize, fromRequest, isDisabled };
