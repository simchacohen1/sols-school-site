// Class Dashboard: (1) it follows the shared class choice, (2) "Message selected parents" over WhatsApp.
// All names and numbers below are made up (555-01xx numbers). No real student or parent data belongs in this file.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const html = read('class-dashboard/index.html');
const PM = require('../class-dashboard/parent-messages.js');

/* ---------- Part 1: the dashboard follows the shared class ---------- */
function syncHarness({ shared = '', started = true } = {}) {
  const calls = [], listeners = {}, gate = { effective: '', setSite: id => calls.push(['setSite', id]) };
  const from = html.indexOf('let currentTab = "B3 WT";');
  const to = html.indexOf('const zmanimCache', from);
  assert.ok(from > 0 && to > from, 'class-follow block is present');
  const ctx = {
    window: { B3SiteClass: { get: () => shared }, B3ClassGate: gate, addEventListener: (t, fn) => { listeners[t] = fn; } },
    clearPicks: () => calls.push(['clearPicks']), buildTabs: () => calls.push(['buildTabs']),
    renderGrid: () => calls.push(['renderGrid']), buildGroupActions: () => calls.push(['buildGroupActions'])
  };
  vm.createContext(ctx);
  vm.runInContext('var dashboardStarted=' + started + ';' + html.slice(from, to) + ';this.api={get tab(){return currentTab},sharedTab,followSharedClass,pickTab};', ctx);
  return { calls, listeners, gate, api: ctx.api };
}
test('dashboard opens on the shared class (the class tag), not a fixed tab', () => {
  assert.equal(syncHarness({ shared: 'et' }).api.sharedTab(), 'B3 ET');
  assert.equal(syncHarness({ shared: 'wt' }).api.sharedTab(), 'B3 WT');
  assert.equal(syncHarness({ shared: '' }).api.sharedTab(), '');
  assert.equal(syncHarness({ shared: 'some-other-class' }).api.sharedTab(), '');
  assert.match(html, /function startDashboard\(\)\{\s*currentTab = sharedTab\(\) \|\| currentTab;/);
});
test('a class switch made in the class tag (or another tab) moves the dashboard', () => {
  const h = syncHarness({ shared: 'wt' });
  assert.equal(h.api.tab, 'B3 WT');
  h.listeners['b3-class-changed']({ detail: { id: 'et' } });
  assert.equal(h.api.tab, 'B3 ET');
  assert.equal(h.gate.effective, 'et');
  assert.deepEqual(h.calls.map(c => c[0]), ['clearPicks', 'buildTabs', 'renderGrid', 'buildGroupActions']);
});
test('"All classes", unknown classes and the class already shown change nothing', () => {
  const h = syncHarness({ shared: 'et' });
  h.api.followSharedClass('all'); h.api.followSharedClass('other'); h.api.followSharedClass(undefined);
  assert.equal(h.api.tab, 'B3 WT'); assert.equal(h.calls.length, 0);
  h.api.followSharedClass('wt'); assert.equal(h.calls.length, 0);
});
test('switching tabs on the dashboard updates the shared class, so the class tag follows', () => {
  const h = syncHarness({ shared: 'wt' });
  h.api.pickTab('B3 ET');
  assert.equal(h.api.tab, 'B3 ET');
  assert.deepEqual(h.calls.find(c => c[0] === 'setSite'), ['setSite', 'et']);
  assert.equal(h.gate.effective, 'et', 'the tag is told this page shows the shared class, so a ?class= link cannot pin it');
  h.api.pickTab('B3 WT');
  assert.deepEqual(h.calls.filter(c => c[0] === 'setSite').pop(), ['setSite', 'wt']);
  assert.match(html, /btn\.onclick = \(\) => pickTab\(cls\)/);
});
test('the page loads the shared-class reader and the class gate (other tabs are heard)', () => {
  assert.match(html, /<script src="\.\.\/site-class\.js/);
  assert.match(html, /<script src="\.\.\/class-confirm-gate\.js/);
});

/* ---------- Part 2: message selected parents ---------- */
const boys = [
  { id: 'a1', first: 'Mendy', last: 'Test', father: 'Dad A', mother: 'Mom A', fatherPhone: '+1 (555) 010-0101', motherPhone: '555-010-0102' },
  { id: 'a2', first: 'Levi Yitzchok', last: 'Test', father: 'Dad B', mother: 'Mom B', fatherPhone: '', motherPhone: '+44 20 7946 0103' },
  { id: 'a3', first: 'Shmuel', last: 'Test', father: '', mother: '', fatherPhone: '', motherPhone: '' },
  { id: 'a4', first: 'Moshe', last: 'Test', father: 'Dad D', mother: 'Mom D', fatherPhone: '555 010 0104', motherPhone: '(555) 010-0104' }
];
const MSG = "didn't finish Chumash page 12 in class today.";

test('first name is filled in automatically (at the start, or at {name})', () => {
  assert.equal(PM.buildMessage(MSG, boys[0]), "Mendy didn't finish Chumash page 12 in class today.");
  assert.equal(PM.buildMessage('Hi, {name} did great today. Well done {name}!', boys[0]), 'Hi, Mendy did great today. Well done Mendy!');
  assert.equal(PM.buildMessage(MSG, boys[1]), "Levi didn't finish Chumash page 12 in class today.");   // first word of the first name
  assert.equal(PM.buildMessage('   ', boys[0]), '');
});
test('father, mother or both use the numbers the cards already have', () => {
  const f = PM.buildQueue([boys[0]], 'father', MSG), m = PM.buildQueue([boys[0]], 'mother', MSG), b = PM.buildQueue([boys[0]], 'both', MSG);
  assert.deepEqual(f.items.map(i => i.phone), ['15550100101']);
  assert.deepEqual(m.items.map(i => i.phone), ['15550100102']);
  assert.deepEqual(b.items.map(i => i.phone), ['15550100101', '15550100102']);
  assert.equal(PM.normalizePhone('+44 20 7946 0103'), '442079460103');
});
test('a parent with no number is skipped with a note; the same number is never queued twice', () => {
  const q = PM.buildQueue(boys, 'both', MSG);
  assert.deepEqual(q.items.map(i => i.id + ':' + i.role), ['a1:father', 'a1:mother', 'a2:mother', 'a4:father']);
  assert.deepEqual(q.skipped.map(k => k.id + ':' + k.role), ['a2:father', 'a3:father', 'a3:mother']);
  assert.ok(q.skipped.every(k => k.reason === 'no number'));
});
test('chat link opens WhatsApp click-to-chat with the message already typed', () => {
  const url = PM.waUrl('15550100101', "Mendy didn't finish & more?");
  assert.equal(url, "https://wa.me/15550100101?text=" + encodeURIComponent("Mendy didn't finish & more?"));
  assert.ok(!/\s/.test(url));
});
function memoryStore() { const s = {}; return { getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); }, dump: () => JSON.stringify(s) }; }
test('recent messages are remembered (newest first, no duplicates, capped) and hold no numbers', () => {
  const st = memoryStore();
  for (let i = 1; i <= 12; i++) PM.rememberMessage(st, 'message ' + i);
  PM.rememberMessage(st, 'message 5');
  const list = PM.readRecent(st);
  assert.equal(list.length, PM.RECENT_MAX);
  assert.equal(list[0], 'message 5');
  assert.equal(list.filter(t => t === 'message 5').length, 1);
  PM.rememberMessage(st, '   ');
  assert.equal(PM.readRecent(st)[0], 'message 5');
  assert.deepEqual(PM.readRecent({ getItem: () => 'not json' }), []);
  const q = PM.buildQueue(boys, 'both', MSG); void q;   // building a queue stores nothing
  assert.ok(!/555|\d{7}/.test(st.dump()));
});
test('the page has the tick box, Select all, Clear, Message selected, mic, preview and step buttons', () => {
  for (const id of ['pickAll', 'pickClear', 'msgOpen', 'msgText', 'msgMic', 'msgPreview', 'msgOpenChat', 'msgNext', 'msgSkipNote']) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.match(html, /class="pick-box"/);
  assert.match(html, /input\[name="msgWho"\]|name="msgWho"/);
  assert.match(html, /webkitSpeechRecognition/);
  assert.match(html, /Open chat \$\{msgIndex \+ 1\} of \$\{total\}/);
  assert.match(html, /PM\.rememberMessage\(window\.localStorage/);
});

/* ---------- Privacy ---------- */
test('no phone numbers or parent details are in the page or the messaging script (they load after owner sign-in)', () => {
  for (const f of ['class-dashboard/index.html', 'class-dashboard/parent-messages.js']) {
    const text = read(f);
    assert.ok(!/\+\d[\d\s().-]{8,}\d/.test(text), f + ' has a phone-like number');
    assert.ok(!/(?<![\d.])\d{3}[\s.-]\d{3}[\s.-]\d{4}(?!\d)/.test(text), f + ' has a phone-like number');
  }
  assert.match(html, /studentRewards\/privateClassDashboard/);
  assert.ok(!/localStorage\.setItem\([^)]*(Phone|phone)/.test(html), 'numbers are never saved to the browser');
  const remember = read('class-dashboard/parent-messages.js').match(/function rememberMessage[\s\S]*?\r?\n  }\r?\n/)[0];
  assert.ok(!/phone/i.test(remember), 'recent messages store wording only');
});
test('the private record is readable only by the owner (students and other teachers cannot read it)', () => {
  const rules = JSON.parse(read('firebase-rules.json')).rules;
  const rewards = rules.studentRewards;
  // Hardened rules (live 2026-12-10, #1133): the top of studentRewards is closed; the private record has its own owner-only rule.
  assert.equal(rewards['.read'], false);
  for (const t of ['.read', '.write']) assert.equal(rewards.privateClassDashboard[t], "auth != null && auth.token.email == 'simcha5770@gmail.com' && auth.token.email_verified == true", t + ' is owner only');
});

/* ---------- The class tag itself follows a switch made in another tab ---------- */
test('class tag: a change in another tab is judged against what the page was on BEFORE the change', () => {
  const src = read('teacher-global-controls.js');
  const fn = src.slice(src.indexOf('function onClassChanged'), src.indexOf('function followAfterLesson'));
  assert.ok(fn.indexOf('var wasSelected = selected;') > -1 && fn.indexOf('var wasSelected = selected;') < fn.indexOf('selected = id;'));
  assert.match(fn, /var same = id === loadedClass \|\| id === wasSelected \|\|/);
  assert.ok(!/id === selected/.test(fn), 'selected is already the new class here, so comparing with it would always say "same" and the page would never move');
});

test('hidden parts of the message box really stay hidden (display rules must not override [hidden])', () => {
  for (const cls of ['msg-recent', 'msg-overlay', 'msg-step']) assert.match(html, new RegExp('\\.' + cls + '\\[hidden\\]\\s*\\{\\s*display:\\s*none'), cls);
});
