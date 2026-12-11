// Class Dashboard parent messages, round two: per-boy recipient, saved messages, a clear recent list.
// All names and numbers are made up (555-01xx). No real student or parent data belongs in this file.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const html = read('class-dashboard/index.html');
const PM = require('../class-dashboard/parent-messages.js');

const boys = [
  { id: 'a1', first: 'Testy', last: 'One', father: 'Dad One', mother: 'Mom One', fatherPhone: '+1 555 010 0101', motherPhone: '+1 555 010 0102' },
  { id: 'a2', first: 'Sample', last: 'Two', father: 'Dad Two', mother: 'Mom Two', fatherPhone: '+1 555 010 0103', motherPhone: '' },
  { id: 'a3', first: 'Pretend', last: 'Three', father: 'Dad Three', mother: 'Mom Three', fatherPhone: '+1 555 010 0105', motherPhone: '+1 555 010 0106' }
];
const roles = q => q.items.map(i => i.id + ':' + i.role);

/* ---------- 1. Per-boy recipient ---------- */
test('the top choice sets every boy, and a single boy can be changed on his own', () => {
  assert.deepEqual(roles(PM.buildQueue(boys, 'father', 'hi')), ['a1:father', 'a2:father', 'a3:father']);
  assert.deepEqual(roles(PM.buildQueue(boys, 'father', 'hi', { a1: 'mother' })), ['a1:mother', 'a2:father', 'a3:father']);
  assert.deepEqual(roles(PM.buildQueue(boys, 'mother', 'hi', { a1: 'both', a3: 'father' })), ['a1:father', 'a1:mother', 'a3:father']);
});
test('a boy with a changed recipient and no number is skipped with a note, others are not affected', () => {
  const q = PM.buildQueue(boys, 'father', 'hi', { a2: 'mother' });
  assert.deepEqual(roles(q), ['a1:father', 'a3:father']);
  assert.deepEqual(q.skipped.map(k => k.id + ':' + k.role), ['a2:mother']);
});
test('nonsense overrides are ignored (the top choice applies)', () => {
  assert.deepEqual(roles(PM.buildQueue(boys, 'father', 'hi', { a1: 'uncle', a2: null })), ['a1:father', 'a2:father', 'a3:father']);
  assert.deepEqual(roles(PM.buildQueue(boys, 'father', 'hi', { toString: 'x' })), ['a1:father', 'a2:father', 'a3:father']);
});
test('the preview has a father/mother/both choice on every boy, and the top choice resets them', () => {
  assert.match(html, /sel\.className = "who-each"/);
  assert.match(html, /\["father", "mother", "both"\]\.forEach/);
  assert.match(html, /PM\.buildQueue\(boys, top, template, msgOverrides\)/);
  assert.match(html, /name="msgWho"\]'\)\.forEach\(r => r\.addEventListener\("change", \(\) => \{ msgOverrides = \{\}; renderPreview\(\);/);
  assert.match(html, /msgOverrides = \{\}; setEditing\(""\)/, 'a new message box starts with no per-boy changes');
});

/* ---------- 2. Saved messages ---------- */
test('save, list (A to Z), edit and delete a saved message', () => {
  let r = PM.saveTemplate([], { name: 'Unfinished work', text: "didn't finish his work" }, 1000);
  assert.equal(r.error, ''); assert.equal(r.list.length, 1);
  r = PM.saveTemplate(r.list, { name: 'Call me', text: 'Please call me about {name}.' }, 2000);
  assert.deepEqual(r.list.map(t => t.name), ['Call me', 'Unfinished work']);
  const id = r.list.find(t => t.name === 'Unfinished work').id;
  const edited = PM.saveTemplate(r.list, { id, name: 'Unfinished work', text: "didn't finish his Chumash work" }, 3000);
  assert.equal(edited.list.length, 2);
  assert.equal(edited.list.find(t => t.id === id).text, "didn't finish his Chumash work");
  const renamed = PM.saveTemplate(edited.list, { id, name: 'Work not done', text: 'x' }, 4000);
  assert.deepEqual(renamed.list.map(t => t.name), ['Call me', 'Work not done']);
  assert.deepEqual(PM.deleteTemplate(renamed.list, id).map(t => t.name), ['Call me']);
  assert.equal(PM.deleteTemplate(renamed.list, 'nope').length, 2);
});
test('a saved message needs a name and text, and its name must be unique', () => {
  assert.match(PM.saveTemplate([], { name: '', text: 'hi' }).error, /name/i);
  assert.match(PM.saveTemplate([], { name: 'A', text: '  ' }).error, /message first/i);
  const one = PM.saveTemplate([], { name: 'Same', text: 'one' }).list;
  assert.match(PM.saveTemplate(one, { name: 'same', text: 'two' }).error, /already exists/);
  assert.equal(PM.saveTemplate(one, { id: one[0].id, name: 'SAME', text: 'two' }).error, '', 'editing keeps its own name');
});
test('saved messages are wording only: anything that looks like a phone number is refused', () => {
  for (const bad of ['call 555 010 0101', 'text +1 (555) 010-0101 now', '5550100101', 'call 555.010.0101']) {
    assert.match(PM.saveTemplate([], { name: 'T', text: bad }).error, /wording only/, bad);
  }
  assert.match(PM.saveTemplate([], { name: 'Call 555 010 0101', text: 'ok' }).error, /wording only/);
  assert.equal(PM.saveTemplate([], { name: 'Page 12', text: "didn't finish Chumash page 12 on 3/4 today" }).error, '');
});
test('what is stored holds only name, text and time (never a boy, a parent or a number)', () => {
  const list = PM.saveTemplate([], { name: 'Work', text: "didn't finish his work", father: 'Dad', phone: '555' }, 5).list;
  const stored = PM.templatesForStorage(list);
  const rows = Object.values(stored);
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['name', 'text', 'updatedAt']);
  assert.ok(!/555|Dad/.test(JSON.stringify(stored)));
  const back = PM.normalizeTemplates({ k1: { name: 'N', text: 'T', updatedAt: 1, fatherPhone: '555', evil: '<b>' }, k2: 'junk', k3: { name: '', text: 'x' } });
  assert.deepEqual(back, [{ id: 'k1', name: 'N', text: 'T', updatedAt: 1 }]);
  assert.deepEqual(PM.normalizeTemplates(null), []);
});
test('saved messages live on the teacher\'s own private record, so no rules change and no one else can read them', () => {
  assert.match(html, /studentRewards\/privateClassDashboardTemplates\/" \+ u\.uid/);
  const rules = JSON.parse(read('firebase-rules.json')).rules.studentRewards;
  // Hardened rules (live 2026-12-10, #1133): the top of studentRewards is closed, so saved messages have their own owner-only rule
  // (without it the owner's saved messages were refused).
  assert.equal(rules['.read'], false);
  for (const t of ['.read', '.write']) assert.equal(rules.privateClassDashboardTemplates[t], "auth != null && auth.token.email == 'simcha5770@gmail.com' && auth.token.email_verified == true", t + ' is owner only');
});
test('the box has a name field, Save, a saved list with Edit and Delete, and asks before deleting', () => {
  for (const id of ['tplName', 'tplSave', 'tplCancel', 'msgSavedList', 'msgSavedEmpty', 'tplNote']) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.match(html, /"Edit", "msg-btn pick-act"/);
  assert.match(html, /"Delete", "msg-btn pick-act"/);
  assert.match(html, /window\.confirm\(`Delete the saved message/);
  assert.match(html, /PM\.saveTemplate\(TEMPLATES/);
  assert.match(html, /PM\.templatesForStorage\(TEMPLATES\)/);
});

/* ---------- 3. Recent messages are a clear clickable list ---------- */
test('recent messages are real buttons, labelled "click one to use it", and one click fills the box', () => {
  assert.match(html, /Recent messages · click one to use it/);
  assert.match(html, /Saved messages · click one to use it/);
  assert.match(html, /recent\.forEach\(text => pickRow\(box, "", text, \(\) => useText\(text\)\)\)/);
  assert.match(html, /function useText\(text\) \{ msgEl\("msgText"\)\.value = text; renderPreview\(\);/);
  assert.match(html, /appendText\(main, "span", "Use", "pick-chip"\)/);
  assert.match(html, /main\.className = "pick-main"/);
});
test('the list text is dark and on white (never gray), and hidden parts stay hidden', () => {
  assert.match(html, /\.msg-pick \.pick-text \{ color:#2a2118;/);
  assert.match(html, /\.msg-pick \.pick-main \{[^}]*background:#fff;[^}]*color:#2a2118;/);
  assert.match(html, /\.msg-recent\[hidden\]\s*\{\s*display:\s*none/);
});

/* ---------- Privacy (whole page) ---------- */
test('no phone numbers or parent details were added to the page or the script', () => {
  for (const f of ['class-dashboard/index.html', 'class-dashboard/parent-messages.js']) {
    const text = read(f);
    assert.ok(!/\+\d[\d\s().-]{8,}\d/.test(text), f);
    assert.ok(!/(?<![\d.])\d{3}[\s.-]\d{3}[\s.-]\d{4}(?!\d)/.test(text), f);
  }
  assert.ok(!/localStorage\.setItem\([^)]*[Pp]hone/.test(html));
});

test('the message box leaves room for the class tag bar at the top (nothing floats over it)', () => {
  assert.match(html, /\.msg-overlay \{[^}]*padding:84px 16px 16px;/);
  assert.match(html, /\.msg-dialog \{[^}]*max-height:calc\(100vh - 100px\)/);
});
