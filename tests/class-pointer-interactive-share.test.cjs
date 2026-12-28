'use strict';
// Interactive Share, like a whiteboard (owner, 14 Dec 2026). The whiteboard has a clear Share place in the bottom bar; the Interactive
// did not, and the bottom bar's "Send to students" sent the whiteboard instead. Now, while an Interactive is open, the bottom bar's
// Share place belongs to it: "📡 Shared with the boys · x/y see it" or "🔒 Only you see it", 📤 Send to students (to every boy who
// does not have it yet), and ⏹ Stop sharing / ▶ Show to students. Opening an Interactive still sends it at once.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const mode = read('class-pointer-prototype/interactive-mode.js');
const annotate = read('class-pointer-prototype/classroom-annotate.js');
const html = read('class-pointer-prototype/classroom.html');

test('opening an Interactive shares it with the boys at once', () => {
  assert.match(mode, /teacher:ownMode&&file\?uid:'',shared:true,copyId\};/);
});

test('nothing reaches a boy while it is not shared (picture stream, own copies, resync)', () => {
  assert.match(mode, /if\(!state\.shared\)\{pending=\[\];return\}/);
  assert.match(mode, /!own\.packed\|\|!state\.shared\|\|preparing\(\)\)return;/);
  assert.match(mode, /if\(message\.type==='ia-resync'\)\{\r?\n\s*if\(!state\.shared\)return;/);
});

test('Stop sharing closes it on every boy’s screen and keeps it open for the teacher; Show to students sends it afresh', () => {
  const fn = mode.slice(mode.indexOf('function share(on)'), mode.indexOf('// Live log: counts only'));
  assert.match(fn, /send\(entry,\{type:'ia-stop',id:state\.id\}\)/);
  assert.match(fn, /shared:false,controller:''\};synced=new WeakMap\(\)/);
  assert.doesNotMatch(fn, /frame\.remove|box\.hidden=true/);
  assert.match(fn, /shared:true\};synced=new WeakMap\(\)/);
  assert.match(fn, /if\(state\.mode==='own'\)syncOwn\(\);else\{askFresh\(\);schedule\(\)\}/);
  assert.match(mode, /share,isShared:\(\)=>active\(\)&&state\.shared/);
});

test('the bar says plainly when only the teacher sees it', () => {
  assert.match(mode, /seePill\.textContent='🔒 Only you see it'/);
});

test('the bottom bar’s Share place belongs to an open Interactive', () => {
  assert.match(annotate, /\.\.\.\(ia\(\)\?iaItems\(\):\[/);
  const fn = annotate.slice(annotate.indexOf('function iaItems()'), annotate.indexOf('// The ⋯ menu'));
  assert.match(fn, /'📡 Shared with the boys'/);
  assert.match(fn, /'🔒 Only you see it'/);
  assert.match(fn, /label:'Send to students'[^\n]*onClick:\(\)=>\{if\(on\)I\?\.sendAgain\?\.\(\);else I\?\.share\?\.\(true\)\}/);
  assert.match(fn, /label:'Stop sharing'[^\n]*onClick:\(\)=>I\?\.share\?\.\(false\)/);
  assert.match(fn, /label:'Show to students'[^\n]*onClick:\(\)=>I\?\.share\?\.\(true\)/);
  // Not the whiteboard's Send to students (copies of the board) while an Interactive is open.
  assert.doesNotMatch(fn, /sendItems|FTTSavedWork/);
  // The bar is redrawn when the Interactive's share state or count changes.
  assert.match(annotate, /boardShare\(\),window\.ClassPointerInteractive\?\.shareSig\?\.\(\)\|\|''/);
});

test('the page loads the new files', () => {
  assert.match(html, /interactive-mode\.js\?v=(20261214-(share1|autoopen1|names1|names2)|2026121[5-8]-\w+|2026122\d-\w+)/);
  assert.match(html, /classroom-annotate\.js\?v=202612\d\d-\w+/);
});

test('the top bar does not say "nothing shown" while an Interactive is shared, and follows Stop sharing at once', () => {
  const dash = read('class-pointer-prototype/teacher-dashboard.js');
  assert.match(dash, /!interactiveShared\(\)&&!document\.body\.classList\.contains\('boards-on'\)/);
  assert.match(dash, /function interactiveShared\(\)\{const I=window\.ClassPointerInteractive;return !!I\?\.active\?\.\(\)&&/);
  assert.match(dash, /document\.addEventListener\('classpointer:interactive',\(\)=>setTimeout\(\(\)=>\{try\{syncLive\(\);syncJoined\(\)\}catch\{\}\},0\)\)/);
  assert.match(dash, /isIa\?\(interactiveShared\(\)\?'Live: Interactive':'Private interactive'\)/);
  assert.match(html, /teacher-dashboard\.js\?v=(20261214-share1|20261215-stopall1|20261224-home1|20261226-words2|20261227-tiles1)/);
});

test('the bottom bar’s "x/y see it" updates as soon as the count changes (it showed 0/2 while the boys saw it)', () => {
  assert.match(mode, /if\(sig!==seen\.sig\)\{seen\.sig=sig;document\.dispatchEvent\(new CustomEvent\('classpointer:interactive-seen'\)\)\}/);
  assert.match(annotate, /document\.addEventListener\('classpointer:interactive-seen',\(\)=>check\(\)\);/);
});
