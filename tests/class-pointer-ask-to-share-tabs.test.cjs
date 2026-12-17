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
  assert.match(css, /\.board-ask\{position:absolute;right:42px;bottom:6px/, 'clear of the 30px round button at right:6px');
  assert.match(css, /\.board-tile\.screen \.board-name\{max-width:calc\(100% - 182px\)\}/, 'name leaves room for the button: no overlap');
});

test('opening Student Screens no longer tells the boys they all see a Share My Screen button', () => {
  assert.doesNotMatch(boards, /Every student now sees a Share My Screen button/);
  assert.doesNotMatch(boards, /a boy can press Share My Screen/);
});

test('boy reports which tab he is looking at; teacher stores it', () => {
  assert.match(share, /type:'tab-state',visible:document\.visibilityState==='visible',focused:/);
  assert.match(share, /document\.addEventListener\?\.\('visibilitychange',looked\)/);
  assert.match(share, /function looked\(\)\{[^\n]*sendTabState\(\)\}/);
  assert.match(room, /if\(message\.type==='where'\)[\s\S]{0,400}if\(message\.type==='tab-state'\)\{member\.lookAt=/, 'handled inside the presence block, before its early return');
});

test('one tile per boy: the tab he looks at wins, then the newest; "N tabs open" is shown; the tile follows a tab switch', () => {
  assert.match(boards, /lookScore\(b\)-lookScore\(a\)\|\|[^;]*\|\|\(b\.connectedAt\|\|0\)-\(a\.connectedAt\|\|0\)/);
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

// ---- The ask must always reach the boy and be impossible to miss (live bug: teacher pressed Ask to share, the boy saw nothing) ----
const tabs = read('class-pointer-prototype/teacher-tabs.js');

test('an ask pressed in a Student Screens window (companion tab) is passed on by the owner tab to the boy', () => {
  const m = tabs.match(/const SEND_OK=type=>([^\n]*);/);
  assert.ok(m, 'SEND_OK found');
  const SEND_OK = new Function('type', 'return ' + m[1]);
  assert.equal(SEND_OK('share-ask'), true, 'share-ask was dropped here before, so the boy never heard the ask');
  assert.equal(SEND_OK('mirror-ctl'), true);
  assert.equal(SEND_OK('lesson-tools'), false, 'other message types stay blocked');
});

test('the boy gets a clear prompt with a Share button whenever he is asked, on any page with the sharing script', () => {
  assert.match(share, /Your teacher asked you to share your screen/);
  assert.match(share, /function renderAskPrompt\(\)/);
  assert.match(share, /function showLinked\(\)\{\s*if\(persistentShareWindow\)return;\s*try\{renderAskPrompt\(\)\}catch\{\}/, 'drawn on every state change');
  assert.match(share, /askBtn\.addEventListener\('click',\(\)=>\{if\(askBtn\.disabled\)return;askBox\.style\.display='none';btn\.click\(\)\}\)/, 'the Share button starts the normal sharing');
  assert.match(share, /Getting ready… one moment\./, 'never an empty or missing prompt while permission is being checked');
  assert.match(share, /if\(on&&!permissionReady&&latestSession\)\{try\{void watchPermission\(latestSession,true\)\}catch\{\}\}/, 'a not-yet-confirmed permission is checked again at once');
  assert.match(share, /if\(!on\)askDismissed=false/, 'a new ask shows the prompt again after Not now');
  assert.match(share, /data-overlap-ok/, 'deliberate dialog is marked for the no-overlap test');
});

test('behaviour: the prompt is shown for an ask, disabled with a reason until ready, hidden when sharing', () => {
  // Run the real renderAskPrompt in a tiny fake DOM.
  const start = share.indexOf('let askDismissed=false');
  const end = share.indexOf('function setAsked(on)');
  assert.ok(start > 0 && end > start);
  const code = share.slice(start, end);
  const made = [];
  const el = () => { const e = { style: {}, children: [], listeners: {}, setAttribute() {}, append(...c) { this.children.push(...c) }, appendChild(c) { this.children.push(c) }, addEventListener(t, f) { this.listeners[t] = f }, textContent: '' }; made.push(e); return e; };
  const document = { createElement: el, body: el() };
  const f = new Function('document', 'state', `
    const persistentShareWindow=false;
    let {askedToShare,holderState,stream,lessonOnAir,boardShown,active,permissionReady,permission}=state;
    const btn={click(){state.clicked=(state.clicked||0)+1}};
    ${code}
    state.render=()=>{askedToShare=state.askedToShare;holderState=state.holderState;stream=state.stream;lessonOnAir=state.lessonOnAir;boardShown=state.boardShown;active=state.active;permissionReady=state.permissionReady;permission=state.permission;renderAskPrompt()};
    state.box=()=>askBox;state.btn=()=>askBtn;state.note=()=>askNote;
  `);
  const state = { askedToShare: false, holderState: null, stream: null, lessonOnAir: false, boardShown: false, active: null, permissionReady: false, permission: {} };
  f(document, state);
  state.render(); assert.equal(state.box(), null, 'not asked: nothing drawn');
  state.askedToShare = true; state.render();
  assert.equal(state.box().style.display, 'flex', 'asked: prompt shown even before permission is confirmed');
  assert.equal(state.btn().disabled, true); assert.match(state.note().textContent, /Getting ready/);
  state.active = {}; state.permissionReady = true; state.render();
  assert.equal(state.btn().disabled, false); assert.match(state.note().textContent, /Click Share/);
  state.btn().listeners.click(); assert.equal(state.clicked, 1, 'Share starts sharing');
  state.render(); state.lessonOnAir = true; state.render();
  assert.equal(state.btn().disabled, true); assert.match(state.note().textContent, /showing the lesson/);
  state.lessonOnAir = false; state.stream = {}; state.render();
  assert.equal(state.box().style.display, 'none', 'sharing already: prompt gone');
});

// Plain file walk (CI has no usable git here). Skips copies and tooling folders.
function htmlPages() {
  const skip = new Set(['node_modules', '.git', '.claude', 'tests', 'e2e', 'e2e-staging', 'backend', 'docs', 'preview-pointer-repair', 'vendor']);
  const out = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir ? dir + '/' + e.name : e.name;
      if (e.isDirectory()) { if (!skip.has(e.name)) walk(rel); }
      else if (/\.html$/.test(e.name)) out.push(rel);
    }
  })('');
  return out;
}

test('every page that loads the sharing script asks for the same current version, so no page keeps an old cached copy', () => {
  const sv = new Set(), tv = new Set();
  for (const f of htmlPages()) {
    const t = read(f);
    for (const m of t.matchAll(/activity-share\.js\?v=([\w.-]+)/g)) sv.add(m[1]);
    for (const m of t.matchAll(/teacher-tabs\.js\?v=([\w.-]+)/g)) tv.add(m[1]);
  }
  assert.equal(sv.size, 1, 'found: ' + [...sv].join(', '));
  assert.equal(tv.size, 1, 'found: ' + [...tv].join(', '));
});

// Every boy-facing page (it loads student-lock.js) must also load the sharing script, or a boy on that page never sees
// the "Your teacher asked you to share your screen" box. Only teacher or backup copies are listed as exceptions.
test('every page that loads student-lock.js also loads activity-share.js (same version)', () => {
  const files = htmlPages();
  const notBoyPages = new Set(['chayus-meter/index.html', /* deliberately has no Class Pointer pieces */ 'chossid-lamdan.html', 'weekly-quiz/chossid-lamdan.html',
    'shorashim/backup-before-review-categories-20260906-001156/index.html']);
  const missing = [];
  const versions = new Set();
  for (const f of files) {
    const s = read(f);
    const m = s.match(/activity-share\.js\?v=([\w-]+)/);
    if (m) versions.add(m[1]);
    if (/student-lock\.js/.test(s) && !m && !notBoyPages.has(f)) missing.push(f);
  }
  assert.deepEqual(missing, []);
  assert.equal(versions.size, 1, 'one shared version: ' + [...versions]);
});
