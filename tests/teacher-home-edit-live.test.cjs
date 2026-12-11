const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'teacher-home.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'teacher-home-ui.js'), 'utf8');
const rules = JSON.parse(fs.readFileSync(path.join(root, 'firebase-rules.json'), 'utf8'));

// The layout rules are in main (= live), so Edit home works on every site.
test('Edit home is on everywhere: no "coming soon" flag on the live site', () => {
  assert.doesNotMatch(html, /customizeSoon/);
  assert.doesNotMatch(ui, /customizeSoon|coming soon/);
  assert.match(html, /B3TeacherHomeStore\.createStore\(\{db,ws:WS,uid:canEdit\?key:''/, 'teachers who can edit save to their own account');
  assert.match(ui, /id: 'thEditBtn', 'aria-pressed'/, 'the Edit home button is a working toggle');
});
test('the database rule the saved layout needs is in main', () => {
  const node = rules.rules.b3Games.workspaces.$workspaceId.teacherHomeLayout;
  assert.ok(node && node.$uid, 'teacherHomeLayout/$uid rule exists');
  assert.match(node.$uid['.write'], /auth\.uid == \$uid/, 'a teacher writes only their own layout');
});
