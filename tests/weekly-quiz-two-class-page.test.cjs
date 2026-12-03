'use strict';
// The Weekly Quiz student page for a boy who is in two classes: the pieces that switch him to the quiz's class.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'weekly-quiz', 'index.html'), 'utf8');

test('the page still parses, and every server call names the class the boy is acting in', () => {
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  assert.ok(scripts.length);
  for (const source of scripts) new vm.Script(source);
  assert.match(html, /body:JSON\.stringify\(\{action,classId:myClassId,\.\.\.payload\}\)/);
});

test('a link that names its class opens in that class when he is a member of it', () => {
  assert.match(html, /const wantedClass=String\(new URLSearchParams\(location\.search\)\.get\('class'\)\|\|''\)\.trim\(\);/);
  assert.match(html, /myActiveClasses=activeClasses\.slice\(\);/);
  assert.match(html, /const classId=\(wantedClass&&activeClasses\.includes\(wantedClass\)\)\?wantedClass:activeClasses\.includes\(signedInClass\)\?signedInClass:/);
});

test('a refused quiz is tried in his other classes, and My Quizzes lists every class he is in', () => {
  assert.match(html, /async function classOfLaunch\(id\)/);
  assert.match(html, /function switchToClass\(c\)/);
  // refused as "not assigned" from a link/pointer, and from the live refresh
  assert.equal((html.match(/notAssigned\(e(?:rror)?\)&&myActiveClasses\.length>1&&!classTried\[id\]/g) || []).length, 2);
  // the assignment list of each of his other classes is merged in; opening one of them switches class first
  assert.match(html, /callStudentQuizFunction\('assignments',\{classId:c\}\)/);
  assert.match(html, /if\(lc&&lc!==myClassId&&!teacherPreview&&myActiveClasses\.includes\(lc\)\)\{userPickedLaunchId=id;switchToClass\(lc\);return;\}/);
});

test('switching class never happens in the teacher preview and only to a class he is a member of', () => {
  assert.match(html, /function switchToClass\(c\)\{\s*if\(!c\|\|c===myClassId\|\|teacherPreview\)return false;/);
  assert.match(html, /for\(const c of myActiveClasses\)\{\s*if\(c===myClassId\)continue;\s*try\{await callStudentQuizFunction\('launch'/);
});
