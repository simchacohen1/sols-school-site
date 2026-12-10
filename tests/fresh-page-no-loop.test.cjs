// Regression: the "A new version of this page is ready" bar kept coming back after Update now and Ctrl+F5 (2026-12-07).
// Cause: other scripts (Report a bug, Chanukah backdrop, teacher controls) add their own "?v=" scripts to the running page,
// so its list never matched the freshly downloaded HTML. Only a NEW address in the published HTML may count as an update.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { freshPageIsOutdated } = require('../fresh-page.js');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const versioned = html => Array.from(html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"]+)"/g)).map(m => m[1]).filter(u => /[?&]v=/.test(u) && !/^https?:/i.test(u));

test('scripts added to the running page do not count as a new version', () => {
  const published = ['../a.js?v=1', '../b.js?v=1'];
  const running = [...published, '/report-bug.js?v=20261207-1', '/chanukah-theme.js?v=20261205-1', 'teacher-global-controls.js?v=x'];
  assert.strictEqual(freshPageIsOutdated(running, published), false);
});
test('a bumped version on a page script is still caught', () => {
  assert.strictEqual(freshPageIsOutdated(['../a.js?v=1', '/report-bug.js?v=1'], ['../a.js?v=2']), true);
  assert.strictEqual(freshPageIsOutdated([], ['../a.js?v=2']), true);
});
for (const page of ['davening_student_app_et/index.html', 'davening_student_app_wt/index.html', 'chayus-meter/index.html']) {
  test(`${page}: a page that has loaded the report-bug and theme scripts is not "outdated" against its own HTML`, () => {
    const published = versioned(read(page));
    assert.ok(published.length > 0);
    const running = [...published, '/report-bug.js?v=20261207-1', '/chanukah-theme.js?v=20261205-1'];
    assert.strictEqual(freshPageIsOutdated(running, published), false);
  });
}
test('the update bar is marked so the Report a bug button keeps clear of it', () => {
  assert.match(read('fresh-page.js'), /data-bug-avoid/);
  assert.match(read('report-bug.js'), /hasAttribute\('data-bug-avoid'\)/);
});
test('pages load the fixed fresh-page.js version, not the cached old one', () => {
  for (const page of ['davening_student_app_et/index.html', 'davening_student_app_wt/index.html', 'chayus-meter/index.html'])
    assert.doesNotMatch(read(page), /fresh-page\.js\?v=20261130-fresh/);
});

// Runs the real fresh-page.js against a fake page, so a typo in the script itself cannot hide.
function runPage(runningUrls, publishedUrls) {
  const vm = require('node:vm');
  const mk = urls => ({ querySelectorAll: () => urls.map(u => ({ getAttribute: a => (a === 'src' ? u : null) })) });
  const out = { reloads: 0, banners: 0, errors: [] };
  const timers = [];
  const store = {};
  const body = { append: () => { out.banners++; } };
  const document = Object.assign(mk(runningUrls), { hidden: false, body, getElementById: () => null, createElement: () => ({ style: {}, setAttribute() {}, append() {} }), addEventListener() {} });
  const sandbox = {
    document, console, module: undefined,
    navigator: { onLine: true },
    location: { pathname: '/page/index.html', reload: () => { out.reloads++; } },
    sessionStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    fetch: async () => ({ ok: true, text: async () => 'x' }),
    DOMParser: class { parseFromString() { return mk(publishedUrls); } },
    setTimeout: fn => { timers.push(fn); }, setInterval: () => {},
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read('fresh-page.js'), sandbox);
  return Promise.all(timers.map(fn => fn())).then(() => out);
}
test('real script: extra scripts injected into the running page cause no reload and no bar', async () => {
  const published = ['../a.js?v=1'];
  const out = await runPage([...published, '/report-bug.js?v=1', '/chanukah-theme.js?v=1'], published);
  assert.deepStrictEqual([out.reloads, out.banners], [0, 0]);
});
test('real script: a genuinely new version reloads once', async () => {
  const out = await runPage(['../a.js?v=1'], ['../a.js?v=2']);
  assert.deepStrictEqual([out.reloads, out.banners], [1, 0]);
});

test('a tab left open all day checks often, and a boy whose mic was on updates as soon as it is off', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'fresh-page.js'), 'utf8');
  assert.match(src, /const EVERY_MS = 2 \* 60 \* 1000/);
  assert.match(src, /setTimeout\(check, BUSY_RETRY_MS\)/);
  for (const ev of ['pageshow', 'online', 'focus']) assert.ok(src.includes("addEventListener('" + ev + "'"), ev);
});
