/* Weekly Quiz -> Nigri: which Nigri topic a quiz's marks go under (pure code, no page).
 *
 * The default comes from the quiz's own subject (Shoroshim quiz -> "Shoroshim", translation -> "Chumash Translation", ...).
 * The teacher can change it on the Send to Nigri screen; the choice is remembered PER CLASS and PER QUIZ SUBJECT, so a Chumash
 * quiz and a Shorashim quiz of the same class each keep their own topic and one never overrides the other.
 * Used by weekly-quiz/nigri-sync.js and tests/weekly-quiz-nigri-topic.test.cjs.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.B3NigriTopic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TOPICS = ['Shoroshim', 'Chumash Comprehension', 'Chumash Translation', 'Chumash Havana', 'Chumash',
    'Chumash-Rashi', 'Chumash-HW', 'Halacha-Yahadus', 'Parsha'];
  const PREFIX = 'b3.weeklyQuiz.nigriTopic.';

  // The quiz's subject -> its Nigri topic ('' when the quiz has no single subject: the teacher picks).
  function skillTopic(skill) {
    if (skill === 'general') return '';
    if (skill === 'shorashim') return 'Shoroshim';
    if (skill === 'translation') return 'Chumash Translation';
    if (skill === 'mixed' || skill === 'integrated') return 'Chumash';
    return 'Chumash Comprehension';
  }
  const clean = v => String(v == null ? '' : v).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
  const key = (classId, skill) => PREFIX + clean(classId) + '.' + clean(skill || 'comprehension');

  function remembered(storage, classId, skill) {
    try {
      const v = storage && storage.getItem(key(classId, skill));
      return TOPICS.includes(v) ? v : '';
    } catch (e) { return ''; }
  }
  function remember(storage, classId, skill, topic) {
    try {
      if (!storage || !classId) return false;
      if (TOPICS.includes(topic)) storage.setItem(key(classId, skill), topic);
      else storage.removeItem(key(classId, skill));
      return true;
    } catch (e) { return false; }
  }
  // What the screen starts with: his remembered choice for this class and subject, else the quiz's own subject.
  function choose(storage, classId, skill) {
    const mine = remembered(storage, classId, skill);
    return { topic: mine || skillTopic(skill), fromMemory: !!mine };
  }
  // Plain words under the topic box.
  function note(skill, picked) {
    const subject = skillTopic(skill);
    if (!picked) return 'Choose the Nigri topic these marks belong under.';
    if (picked === subject) return 'Matches this quiz\'s subject.';
    return 'You changed this from ' + (subject || 'no automatic topic') + '. It will be remembered for this class and quiz subject.';
  }

  return { TOPICS, skillTopic, key, remembered, remember, choose, note };
});
