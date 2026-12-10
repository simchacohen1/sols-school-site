'use strict';
// Pure judge for the flash crawl: given what each frame of a page showed during its first seconds (an array of
// { url, top, states:[{ t, text, cover }] }, `cover` = the neutral loading cover was on), says which wrong / old / "still
// deciding" screens were SHOWN before the real one. Text that was only present under the loading cover is not shown, so it is
// not a flash. A screen is wrong-first when it has one of these phrases (or any "Checking… / Loading…" wording from
// b3-loading.js) and the frame's FINAL screen does not.
const { isDeciding } = require('../b3-loading.js');
const WRONG_FIRST = [
  /checking your sign-?in/i,
  /no games are on right now/i,
  /sign in with your (authorized |teacher )/i,
  /nothing is open/i,
  /everything is closed/i,
  /turn games on or off for this class/i,
];
// The 🔒 pop-up is the Multiplayer page in panel mode: the old arcade page must never be drawn inside it, even for a moment.
const ARCADE_IN_PANEL = /multiplayer arcade|ready to play|back to fun torah tools|back to teacher home/i;
const MAX_COVER_MS = 4000;   // the neutral spinner must not stay for ever (its own safety is 6-10 s)

function judgeFlash(frames, opts) {
  const out = [];
  const settleMs = (opts && opts.settleMs) || 4000;
  for (const f of frames || []) {
    const states = (f.states || []).filter(s => s && typeof s.text === 'string');
    if (!states.length) continue;
    const where = f.top ? 'page' : 'frame ' + f.url;
    const final = states[states.length - 1].text;
    for (const s of states.slice(0, -1)) {
      if (s.t > settleMs || s.cover) continue;
      let hit = '';
      for (const re of WRONG_FIRST) { if (re.test(s.text) && !re.test(final)) { hit = (s.text.match(re) || [''])[0]; break; } }
      if (!hit && isDeciding(s.text) && !isDeciding(final)) hit = (s.text.match(/(checking[^.…]{0,40}|loading[^.]{0,30})/i) || ['loading text'])[0];
      if (!hit && /embed=boys-panel/.test(f.url || '') && ARCADE_IN_PANEL.test(s.text) && !ARCADE_IN_PANEL.test(final)) hit = 'the old arcade page inside the lock panel';
      if (hit) out.push(`${where} showed "${hit}" at ${s.t}ms before the real screen`);
    }
    // The cover must come off: it went on and the last state still has it on, or it stayed on too long.
    const firstOn = states.find(s => s.cover);
    if (firstOn) {
      const off = states.find(s => !s.cover && s.t >= firstOn.t);
      if (!off) out.push(`${where} still showed the loading spinner at the end`);
      else if (off.t - firstOn.t > MAX_COVER_MS) out.push(`${where} showed the loading spinner for ${off.t - firstOn.t}ms`);
    }
  }
  return Array.from(new Set(out));
}
module.exports = { judgeFlash, WRONG_FIRST, ARCADE_IN_PANEL, MAX_COVER_MS };
