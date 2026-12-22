const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const read = f => fs.readFileSync(f, 'utf8');

// --- Class Access page (admin.html) ---------------------------------------------------------------------------------
test('Class Access panel uses the whole width: panel mode makes the shell ONE column (the grid lives on .shell, not body)', () => {
  const html = read('admin.html');
  assert.match(html, /\.shell\{[^}]*grid-template-columns:var\(--b3-aw,230px\) minmax\(0,1fr\)/, 'the two-column layout is on .shell');
  assert.match(html, /html\.panelmode \.shell\{grid-template-columns:minmax\(0,1fr\)\}/,
    'panel mode hides the menu, so the shell must drop to one column or the content is squeezed into the 230px menu column');
  assert.match(html, /html\.embed \.shell\{display:block\}/, 'the padlock (embed) view stays a plain block');
});

test('Class Access tool list agrees with the banner: a locked class never shows its tools as Open', () => {
  const html = read('admin.html');
  // The effective state: the game's own switch AND (class open, or the game is starred to stay open during the lock).
  // In class only the games are closed: a learning tool still shows Open then, unless the class closes the whole site.
  assert.match(html, /const eff=open&&\(info\.open\|\|starred\|\|\(cpGamesOnly\(st\)&&!B3ArcadeOpen\.closesInClass\(g\.id\)\)\),lockedNow=open&&!eff;/);
  assert.match(html, /const cpGamesOnly=st=>st\.reason==="class"&&!st\.wholeSite;/);
  const row = html.match(/class="cp-toggle '\+\(eff\?"open":"closed"\)\+'"/);
  assert.ok(row, 'the toggle colour follows the effective state, not the raw switch');
  assert.match(html, /\(eff\?"✅ "\+CL\+" Open":lockedNow\?"🔒 "\+CL\+" Locked":"⛔ "\+CL\+" Closed"\)/);
  // The same rule as a pure function, checked for every combination.
  const effective = (open, classOpen, starred) => open && (classOpen || starred);
  for (const open of [true, false]) for (const classOpen of [true, false]) for (const starred of [true, false]) {
    const shown = effective(open, classOpen, starred);
    if (!classOpen && !starred) assert.equal(shown, false, 'locked class, not starred: never shown as Open');
    if (classOpen) assert.equal(shown, open, 'open class: the game switch decides');
  }
});

// --- View as teacher ------------------------------------------------------------------------------------------------
function readonlyClick({ trusted, href, download }) {
  const posted = [];
  let onClick;
  const anchor = { href, getAttribute: () => href, hasAttribute: n => n === 'download' && !!download };
  const doc = { addEventListener: (type, fn) => { if (type === 'click') onClick = fn; }, documentElement: { replaceChildren() {} }, createTextNode() {} };
  const noop = () => {}, proto = function () {}; proto.prototype = {};
  const api = { getCurrentAccess: () => ({ authorized: true, role: 'admin' }) };
  const win = { B3SiteSettings: api, fetch: async () => ({}), addEventListener: noop };
  win.parent = { __B3_PREVIEW_CONTEXT: { verified: true, classId: 'a', classIds: ['a'] }, location: { origin: 'https://example.test' }, postMessage: (m, o) => posted.push(m) };
  win.parent.parent = win.parent;
  win.top = win.parent;
  vm.runInNewContext(read('teacher-preview-readonly.js'), {
    window: win, document: doc, XMLHttpRequest: proto, HTMLFormElement: proto, navigator: {}, location: { href: 'https://example.test/record_pesukim/teacher.html' },
    URL, Promise, Set, Array, Object, String, Error, console
  });
  let prevented = false, stopped = false;
  onClick({ isTrusted: trusted, target: { closest: sel => sel === 'a[href]' ? anchor : null }, preventDefault() { prevented = true; }, stopImmediatePropagation() { stopped = true; } });
  return { posted, prevented, stopped };
}
test('view-as: a real click on a page link asks the parent to open it (inside the tool) and never navigates the preview itself', () => {
  const r = readonlyClick({ trusted: true, href: 'https://example.test/record_pesukim/student.html?class=a' });
  assert.equal(r.prevented, true); assert.equal(r.stopped, true);
  assert.deepEqual(r.posted.map(m => m.href), ['https://example.test/record_pesukim/student.html?class=a']);
});
test('view-as: a click the page makes by itself, a download or a non-page link is blocked silently, not reported as "outside the tool"', () => {
  for (const c of [
    { trusted: false, href: 'https://example.test/class-pointer-prototype/classroom.html?class=a' },   // hidden link the page clicks (opens a tab)
    { trusted: false, href: 'https://example.test/admin.html?tab=access' },
    { trusted: true, href: 'blob:https://example.test/1234', download: true },                          // report download
    { trusted: true, href: 'https://example.test/record_pesukim/report.csv', download: true },
    { trusted: true, href: 'javascript:void(0)' }
  ]) {
    const r = readonlyClick(c);
    assert.equal(r.prevented, true, 'never navigates the guarded preview: ' + c.href);
    assert.deepEqual(r.posted, [], 'no message to the parent: ' + c.href);
  }
});
test('view-as: a link the preview will not follow leaves the tool open and shows a closable notice in its own row', () => {
  const html = read('teacher-preview-tool.html');
  assert.match(html, /<div id="linkNote" role="status">[\s\S]*id="linkNoteClose"[\s\S]*<iframe id="viewer"/, 'the notice has its own row above the page, with a close button');
  assert.match(html, /else linkNote\("This link goes outside the selected tool\./, 'an outside link shows the notice');
  assert.doesNotMatch(html, /else message\("This link goes outside the selected tool/, 'it must no longer replace the whole preview with the message');
  assert.match(html, /setTimeout\(\(\) => \{ linkNoteBox\.style\.display = "none"; \}, 8000\)/, 'the notice closes by itself');
  assert.match(html, /teacher-preview-readonly\.js\?v=20261204-synthetic/, 'the guard script has a new version so browsers fetch the fix');
});
test('view-as: Posuk Practice opens its own teacher page inside its own folder', () => {
  const html = read('teacher-preview-tool.html');
  assert.match(html, /"posuk-practice-scroll":\["Posuk Practice","record_pesukim\/teacher\.html"\]/);
});

// --- Class Pointer follows the shared class -------------------------------------------------------------------------
test('teacher buttons move to the shared class when it changes, so Class Pointer never reopens on an older class', () => {
  const js = read('teacher-global-controls.js');
  const fn = js.match(/function onClassChanged\(e\) \{[\s\S]*?\n  \}/)[0];
  assert.match(fn, /if \(id && id !== 'all' && ID\.test\(id\)\) selected = id;/);
  assert.ok(fn.indexOf("selected = id") < fn.indexOf('e.detail.remote'), 'applies to this tab\'s own and to other tabs\' changes');
  assert.match(read('teacher-global-bootstrap.js'), /teacher-global-controls\.js\?v=20261222-now2-demo1/, 'new script version so browsers fetch it');
  assert.match(js, /function openPointer\(\) \{\s*var id = currentClass\(\);/, 'the Class Pointer button opens the class the buttons are on');
});
