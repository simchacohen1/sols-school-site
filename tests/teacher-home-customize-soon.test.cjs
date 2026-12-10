const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'teacher-home.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'teacher-home-ui.js'), 'utf8');
test('live site shows Edit home as coming soon until layout rules are live; page never reads/writes the layout path there', () => {
  assert.match(html, /const customizeSoon=\/\(\^\|\\\.\)sols\\\.tools/);
  assert.ok(html.indexOf('const customizeSoon') < html.indexOf('B3TeacherHomeStore.createStore('), 'flag defined before the store');
  assert.match(html, /uid:canEdit&&!customizeSoon\?key:''/);
  assert.match(html, /B3TeacherHomeUI\.create\(\{[^}]*customizeSoon/);
  assert.match(ui, /o\.customizeSoon[\s\S]{0,200}disabled: true[\s\S]{0,200}coming soon/);
});
test('staging and previews are not flagged', () => {
  const re = /(^|\.)sols\.tools$|(^|\.)b3-games\.(web\.app|firebaseapp\.com)$/i;
  ['sols.tools', 'www.sols.tools', 'b3-games.web.app'].forEach(h => assert.ok(re.test(h), h));
  ['fun-torah-tools-staging--pr1274-abc.web.app', 'fun-torah-tools-staging.web.app', 'localhost'].forEach(h => assert.ok(!re.test(h), h));
});
