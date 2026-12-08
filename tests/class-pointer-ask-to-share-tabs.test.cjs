// Regression guards (source level, like class-pointer-live-screens.test.cjs):
//  1. A boy's Share My Screen button is hidden until the teacher asks THAT boy (Student Screens > Ask to share).
//  2. With 2+ sols.tools tabs open, his one tile shows the tab he is looking at and says "N tabs open".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const share = read('class-pointer-prototype/activity-share.js');
const boards = read('class-pointer-prototype/student-boards.js');
const room = read('class-pointer-prototype/classroom.js');
const css = read('class-pointer-prototype/student-boards.css');

test('the boy\'s button is offered only when the teacher asked him (or a sharing tab is already open)', () => {
  assert.match(share, /const offered=\(active&&permissionReady&&askedToShare\)\|\|s\?\.open/);
  assert.match(share, /const checking=!offered&&!active&&askedToShare&&/, 'the greyed "checking" button also waits for the ask');
});

test('the ask comes only over his admitted lesson connection, never in the sharing tab, and the ask ends with the lesson connection', () => {
  assert.match(share, /message\.type==='share-ask'\)\{if\(admitted&&!persistentShareWindow\)setAsked\(message\.on===true\)/);
  assert.match(share, /if\(!keepPollVote\)setAsked\(false\)[\s\S]{0,200}?const conn=presenceConn/, 'leaving the lesson withdraws the ask (a short retry keeps it)');
});

test('the teacher tile has an Ask to share button that repeats the ask to that boy only', () => {
  assert.match(boards, /Ask to share/);
  assert.match(boards, /toggleAsk\(tile\.unit\.rep\)/);
  assert.match(boards, /type:'share-ask',on:want/);
  assert.match(boards, /const want=askedShare\.has\(askKey\(p\)\)/, 'per boy, not per class');
  assert.match(boards, /function syncQuality\(\)\{\s*syncAsks\(\);/);
  assert.match(css, /\.board-ask\{position:absolute;right:6px;bottom:6px/);
  assert.match(css, /\.board-tile\.screen \.board-name\{max-width:calc\(100% - 146px\)\}/, 'name leaves room for the button: no overlap');
});

test('opening Student Screens no longer tells the boys they all see a Share My Screen button', () => {
  assert.doesNotMatch(boards, /Every student now sees a Share My Screen button/);
  assert.doesNotMatch(boards, /a boy can press Share My Screen/);
});

test('boy reports which tab he is looking at; teacher stores it', () => {
  assert.match(share, /type:'tab-state',visible:document\.visibilityState==='visible',focused:/);
  assert.match(share, /document\.addEventListener\?\.\('visibilitychange',\(\)=>sendTabState\(\)\)/);
  assert.match(room, /if\(message\.type==='where'\)[\s\S]{0,400}if\(message\.type==='tab-state'\)\{member\.lookAt=/, 'handled inside the presence block, before its early return');
});

test('one tile per boy: the tab he looks at wins, then the newest; "N tabs open" is shown; the tile follows a tab switch', () => {
  assert.match(boards, /\(b\.lookAt\|\|0\)-\(a\.lookAt\|\|0\)\|\|b\.connectedAt-a\.connectedAt/);
  assert.match(boards, /const key=m\.studentId\|\|m\.name\.toLocaleLowerCase\(\);if\(!seen\.has\(key\)\)/, 'one entry per boy');
  assert.match(boards, /' tabs open'/);
  assert.match(boards, /function followTabs\(\)/);
  assert.match(boards, /syncQuality\(\);followTabs\(\);/);
});

// Behaviour of the choosing rule, copied in miniature from admitted(): same sort, one per boy.
test('behaviour: two tabs of one boy give one entry, the focused one', () => {
  const pick = list => {
    const seen = new Set(), out = [];
    for (const m of [...list].sort((a, b) => Number(a.activity === 'Screen sharing window') - Number(b.activity === 'Screen sharing window') || (b.lookAt || 0) - (a.lookAt || 0) || b.connectedAt - a.connectedAt)) {
      const k = m.studentId; if (!seen.has(k)) { seen.add(k); out.push(m); }
    }
    return out;
  };
  const older = { id: 'a', studentId: 'x', connectedAt: 1, lookAt: 500 }, newer = { id: 'b', studentId: 'x', connectedAt: 2, lookAt: 0 };
  assert.deepEqual(pick([older, newer]).map(m => m.id), ['a']);
  newer.lookAt = 900; // he switched to the newer tab
  assert.deepEqual(pick([older, newer]).map(m => m.id), ['b']);
});
