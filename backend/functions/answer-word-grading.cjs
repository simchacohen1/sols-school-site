'use strict';
// Grades a boy's tapped Hebrew words against the answer words stored with the
// question (answerWordSets: arrays of word positions). No AI call.
//   exact match of any stored set  -> correct, full credit
//   close overlap (Jaccard >= 0.5) -> correct, partial credit (credit < 1)
//   some overlap, but not enough   -> incorrect, "close" hint (try again)
//   no overlap                     -> incorrect
const PARTIAL_PASS = 0.5;

function cleanSets(sets, wordCount) {
  if (!Array.isArray(sets)) return [];
  return sets
    .map(set => Array.isArray(set) ? [...new Set(set.map(Number).filter(Number.isInteger))].sort((a, b) => a - b) : [])
    .filter(set => set.length && set.every(i => i >= 0 && i < wordCount));
}

// Returns null when the question has no usable stored answer words (caller falls back to AI).
function gradeByAnswerWords(selection, answerWordSets, wordCount) {
  const sets = cleanSets(answerWordSets, wordCount);
  if (!sets.length) return null;
  const chosen = [...new Set((selection || []).map(Number))].sort((a, b) => a - b);
  if (!chosen.length) return null;
  let best = { credit: 0, set: sets[0], overlap: 0 };
  for (const set of sets) {
    const overlap = chosen.filter(i => set.includes(i)).length;
    const credit = overlap / (chosen.length + set.length - overlap);
    if (credit > best.credit) best = { credit, set, overlap };
  }
  if (best.credit === 1) {
    return { verdict: 'correct', credit: 1, partial: false, feedback: 'You found the right words!', answerWordSets: [best.set] };
  }
  if (best.credit >= PARTIAL_PASS) {
    return { verdict: 'correct', credit: Math.round(best.credit * 100) / 100, partial: true,
      feedback: 'Good! You found most of the answer.', answerWordSets: [best.set] };
  }
  return { verdict: 'incorrect', credit: 0, partial: false, answerWordSets: [],
    feedback: best.overlap
      ? 'You are close! Part of your answer is right. Look again at which words answer the question.'
      : 'Not quite. Read the question again and look for the words that answer it.' };
}

// Finds the stored question for a request by its text (index order can differ).
function findKeyedQuestion(items, questionText, questionIndex) {
  const q = String(questionText || '').trim().toLowerCase();
  const direct = Array.isArray(items) ? items[Number(questionIndex)] : null;
  if (direct && String(direct.question || '').trim().toLowerCase() === q) return direct;
  return (Array.isArray(items) ? items : []).find(item => String(item && item.question || '').trim().toLowerCase() === q) || null;
}

module.exports = { gradeByAnswerWords, findKeyedQuestion, PARTIAL_PASS };
