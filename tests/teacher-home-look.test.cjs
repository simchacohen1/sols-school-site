const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

function load(stored) {
  const store = Object.assign({}, stored || {});
  const attrs = {};
  const win = {
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    addEventListener() {},
    document: { readyState: 'complete', body: null, documentElement: { setAttribute: (k, v) => { attrs[k] = v; } }, querySelectorAll: () => [], addEventListener() {} }
  };
  vm.runInNewContext(read('shared/teacher-home-look.js'), { window: win, globalThis: win }, { filename: 'look.js' });
  return { L: win.B3TeacherHomeLook, store, attrs };
}

test('defaults to Bright + Playful and sets the html attributes', () => {
  const { L, attrs } = load();
  assert.strictEqual(JSON.stringify(L.get()), JSON.stringify({ colors: 'bright', icons: 'playful' }));
  assert.strictEqual(attrs['data-th-colors'], 'bright'); assert.strictEqual(attrs['data-th-icons'], 'playful');
  assert.strictEqual(L.iconSrc('davening'), 'assets/teacher-icons/davening.webp');
});
test('the choice is saved in this browser and restored, bad values fall back', () => {
  const a = load(); a.L.set({ colors: 'dark', icons: 'clean' });
  assert.strictEqual(JSON.stringify(JSON.parse(a.store[a.L.KEY])), JSON.stringify({ colors: 'dark', icons: 'clean' }));
  assert.strictEqual(a.attrs['data-th-colors'], 'dark');
  assert.strictEqual(a.L.iconSrc('class-gallery'), 'assets/teacher-icons-clean/class-gallery.webp');
  const b = load(a.store); assert.strictEqual(JSON.stringify(b.L.get()), JSON.stringify({ colors: 'dark', icons: 'clean' }));
  const c = load({ 'b3.teacherHome.look.v1': '{"colors":"neon","icons":7}' }); assert.strictEqual(JSON.stringify(c.L.get()), JSON.stringify({ colors: 'bright', icons: 'playful' }));
  const d = load({ 'b3.teacherHome.look.v1': 'not json' }); assert.strictEqual(JSON.stringify(d.L.get()), JSON.stringify({ colors: 'bright', icons: 'playful' }));
});
test('Bold is a third icon set, and unknown sets fall back to Playful', () => {
  const { L } = load(); L.set({ icons: 'bold' });
  assert.strictEqual(L.iconSrc('davening'), 'assets/teacher-icons-bold/davening.webp');
  assert.strictEqual(JSON.stringify(L.ICONS), JSON.stringify(['playful', 'clean', 'bold']));
  const c = load({ 'b3.teacherHome.look.v1': '{"colors":"calm","icons":"huge"}' }); assert.strictEqual(JSON.stringify(c.L.get()), JSON.stringify({ colors: 'calm', icons: 'playful' }));
});
test('changing one choice keeps the other, and listeners hear about changes', () => {
  const { L } = load(); let seen = null; L.onChange(l => { seen = l; });
  L.set({ icons: 'clean' }); assert.strictEqual(JSON.stringify(seen), JSON.stringify({ colors: 'bright', icons: 'clean' }));
  L.set({ colors: 'calm' }); assert.strictEqual(JSON.stringify(L.get()), JSON.stringify({ colors: 'calm', icons: 'clean' }));
});
test('every tile id has an icon file in all THREE sets (Class Gallery included)', () => {
  const ids = /PHOTO_IDS = \[([^\]]+)\]/.exec(read('teacher-home-ui.js'))[1].match(/'[^']+'/g).map(s => s.slice(1, -1));
  assert.strictEqual(ids.length, 23);
  ['teacher-icons', 'teacher-icons-clean', 'teacher-icons-bold'].forEach(dir => ids.forEach(id => {
    const b = fs.readFileSync(path.join(root, 'assets', dir, id + '.webp'));
    assert.strictEqual(b.slice(0, 4).toString(), 'RIFF', dir + '/' + id); assert.strictEqual(b.slice(8, 12).toString(), 'WEBP');
  }));
});
test('Teacher Home wires the picker; tile icons follow the chosen set', () => {
  const html = read('teacher-home.html'), ui = read('teacher-home-ui.js');
  assert.ok(/id="thLook"[^>]*>[^<]*<span[^>]*>🎨<\/span> Look/.test(html));
  assert.ok(html.includes('teacher-home-looks.css') && html.includes('shared/teacher-home-look.js'));
  assert.ok(html.indexOf('shared/teacher-home-look.js') < html.indexOf('teacher-home-ui.js'));
  assert.ok(html.includes('B3TeacherHomeLook.mount('));
  assert.ok(ui.includes('B3TeacherHomeLook.iconSrc(id)') && ui.includes("'data-th-icon': id"));
  assert.ok(!/D:[\/\\]teacher-icons/i.test(html + ui + read('shared/teacher-home-look.js')));
});
test('the 🔒 panel page loads the same look', () => {
  const a = read('admin.html'); assert.ok(a.includes('teacher-home-looks.css') && a.includes('shared/teacher-home-look.js'));
});
test('the looks change colours only: no sizes, spacing or layout properties in the looks CSS', () => {
  const css = read('teacher-home-looks.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const body = css.split('/* ---- the').join('');
  const bad = /(^|[;{])\s*(width|height|min-height|max-height|padding|margin|font-size|gap|display|grid-template-columns|position)\s*:/;
  // the popover and the Clean/Dark icon plate are the only blocks allowed to size things
  const themed = body.split('\n').filter(l => /^html\[data-th-colors/.test(l) && !/\.th-ic\.photo/.test(l));
  themed.forEach(l => assert.ok(!bad.test(l.replace(/^[^{]*\{/, '{')), 'layout property in a look rule: ' + l.slice(0, 90)));
});
test('every look defines every section colour; Dark and Calm keep text readable', () => {
  const css = read('teacher-home-looks.css');
  ['soft', 'calm', 'dark'].forEach(look => ['blue', 'green', 'rose', 'amber', 'violet', 'teal', 'orange', 'slate'].forEach(c =>
    assert.ok(css.includes('html[data-th-colors=' + look + '] .th-sec.c-' + c + '{'), look + ' ' + c)));
  function lum(hex) { const n = parseInt(hex.slice(1), 16), f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(n >> 16) + .7152 * f((n >> 8) & 255) + .0722 * f(n & 255); }
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const sec = {}; // header ink colour against its section background
  const bgOf = { soft: null, calm: '#ffffff', dark: '#18213a' };
  ['soft', 'calm', 'dark'].forEach(look => {
    const re = new RegExp('html\\[data-th-colors=' + look + '\\] \\.th-sec\\.c-(\\w+)\\{([^}]*)\\}', 'g'); let m;
    while ((m = re.exec(css))) {
      const ink = /--ink:(#[0-9a-f]{6})/.exec(m[2])[1]; const bg = bgOf[look] || /--bg2:(#[0-9a-f]{6})/.exec(m[2])[1];
      assert.ok(ratio(ink, bg) >= 4.5, look + ' ' + m[1] + ' header ' + ink + ' on ' + bg + ' = ' + ratio(ink, bg).toFixed(2));
    }
  });
  assert.ok(ratio('#eef3ff', '#222e4a') >= 7, 'dark tile names');
});
