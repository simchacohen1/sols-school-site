'use strict';
// Weekly Quiz -> Nigri: each quiz's marks go under the topic of the quiz's own subject; the teacher can change it, and the choice
// is remembered per class (and per quiz subject). Regression test: a later change must not drop any of this.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const T = require('../weekly-quiz/nigri-topic-memory.js');

const memoryStore = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, data: m }; };

test('the default topic matches the quiz subject', () => {
  assert.equal(T.skillTopic('shorashim'), 'Shoroshim');
  assert.equal(T.skillTopic('translation'), 'Chumash Translation');
  assert.equal(T.skillTopic('comprehension'), 'Chumash Comprehension');
  assert.equal(T.skillTopic('mixed'), 'Chumash');
  assert.equal(T.skillTopic('integrated'), 'Chumash');
  assert.equal(T.skillTopic('general'), '', 'a quiz with no single subject makes the teacher choose');
  for (const s of ['shorashim', 'translation', 'comprehension', 'mixed', 'integrated']) assert.ok(T.TOPICS.includes(T.skillTopic(s)), s + ' maps to a real Nigri topic');
});

test('a class can have its own subject: each class starts from its own quiz subject', () => {
  const store = memoryStore();
  assert.equal(T.choose(store, 'et', 'shorashim').topic, 'Shoroshim');
  assert.equal(T.choose(store, 'wt', 'translation').topic, 'Chumash Translation');
});

test('the teacher\'s change is remembered per class and used next time', () => {
  const store = memoryStore();
  T.remember(store, 'wt', 'comprehension', 'Parsha');
  assert.deepEqual(T.choose(store, 'wt', 'comprehension'), { topic: 'Parsha', fromMemory: true });
  assert.deepEqual(T.choose(store, 'et', 'comprehension'), { topic: 'Chumash Comprehension', fromMemory: false }, 'another class is not affected');
});

test('a remembered topic for one quiz subject never overrides a different subject of the same class', () => {
  const store = memoryStore();
  T.remember(store, 'et', 'comprehension', 'Chumash-Rashi');
  assert.equal(T.choose(store, 'et', 'shorashim').topic, 'Shoroshim');
  assert.equal(T.choose(store, 'et', 'comprehension').topic, 'Chumash-Rashi');
});

test('choosing "Choose a topic" again forgets it; junk in storage is ignored; a broken storage never throws', () => {
  const store = memoryStore();
  T.remember(store, 'et', 'shorashim', 'Parsha');
  T.remember(store, 'et', 'shorashim', '');
  assert.equal(T.choose(store, 'et', 'shorashim').fromMemory, false);
  store.setItem(T.key('et', 'shorashim'), 'Not A Real Topic');
  assert.equal(T.choose(store, 'et', 'shorashim').topic, 'Shoroshim');
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.equal(T.choose(broken, 'et', 'shorashim').topic, 'Shoroshim');
  assert.equal(T.remember(broken, 'et', 'shorashim', 'Parsha'), false);
  assert.equal(T.choose(null, 'et', 'shorashim').topic, 'Shoroshim');
});

test('the note under the topic says whether it matches the quiz or was changed', () => {
  assert.match(T.note('shorashim', 'Shoroshim'), /Matches this quiz/);
  assert.match(T.note('shorashim', 'Parsha'), /changed this from Shoroshim.*remembered for this class/);
  assert.match(T.note('general', ''), /Choose the Nigri topic/);
});

test('wiring: the Send to Nigri screen shows the topic, lets him change it, remembers it, and refuses to send without one', () => {
  const root = path.join(__dirname, '..');
  const js = fs.readFileSync(path.join(root, 'weekly-quiz/nigri-sync.js'), 'utf8');
  assert.match(js, /id="nigriTopic"/);
  assert.match(js, /id="nigriTopicNote"/);
  assert.match(js, /Topic\.choose\(topicStore\(\), l\.classId, skill\)/, 'starts from his remembered topic, else the quiz subject');
  assert.match(js, /\$\('nigriTopic'\)\.addEventListener\('change'[\s\S]{0,200}Topic\.remember\(topicStore\(\), nigriClassId, nigriSkill/, 'his change is remembered');
  assert.match(js, /if \(!packet\.topic\) \{ alert\(/, 'no topic, nothing is sent');
  assert.match(js, /grade: \$\('nigriGrade'\)\.value\.trim\(\), topic: \$\('nigriTopic'\)\.value/, 'the chosen topic is what is sent');
  assert.match(js, /class_section: packet\.grade, topic: packet\.topic/);
  const html = fs.readFileSync(path.join(root, 'weekly-quiz/teacher.html'), 'utf8');
  assert.ok(html.indexOf('nigri-topic-memory.js') > -1 && html.indexOf('nigri-topic-memory.js') < html.indexOf('nigri-sync.js'), 'the topic helper loads before the sync screen');
});
