// Matching and Multiple Choice for SOLS Shoroshim and SOLS Shas Milim: the rules of Rabbi Kosofsky's school-games
// games, as pure functions (no DOM). `random` can be passed for tests; it defaults to Math.random.

export const PAIR_OPTIONS = Object.freeze([6, 9, 12]);
export const QUESTION_OPTIONS = Object.freeze([10, 15, 20]);

export function shuffle(items, random = Math.random) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── Matching ──

/**
 * The pair counts a boy can choose: 6, 9 and 12 when the list has that many words. A shorter list (a B2 week has 4
 * words) offers one choice, all of its words. school-games offered 6/9/12 anyway and then could never finish.
 */
export function pairChoices(wordCount) {
  const fit = PAIR_OPTIONS.filter(n => n <= wordCount);
  return fit.length ? fit : wordCount > 0 ? [wordCount] : [];
}

/** Shuffled cards for `pairs` random words: a Hebrew card and an English card per word. */
export function buildCards(words, pairs, random = Math.random) {
  const picked = shuffle(words, random).slice(0, pairs);
  return shuffle(picked.flatMap(w => [
    {id: `h-${w.id}`, pairId: w.id, text: w.hebrew, lang: "hebrew", english: w.english},
    {id: `e-${w.id}`, pairId: w.id, text: w.english, lang: "english", english: w.english}
  ]), random);
}

/** Two cards match when they are one word's Hebrew and English, or one Hebrew and one English with the same meaning. */
export function isMatch(a, b) {
  if (!a || !b || a.id === b.id || a.lang === b.lang) return false;
  return a.pairId === b.pairId || a.english === b.english;
}

/** 1000, less 5 for every whole second, at least 100. */
export const matchingScore = seconds => Math.max(1000 - Math.floor(seconds) * 5, 100);

// ── Multiple Choice ──

/**
 * `count` questions: a Hebrew word and four English answers (the right one and three other meanings from the same
 * list, "—" if the list has fewer). A list shorter than `count` is gone through again in a new order, never asking the
 * same word twice in a row. (school-games stopped at the list's length and then could not finish.)
 */
export function buildQuestions(words, count, random = Math.random) {
  const meanings = [...new Set(words.map(w => w.english))];
  const order = [];
  while (words.length && order.length < count) {
    let round = shuffle(words, random);
    if (order.length && round.length > 1 && round[0].id === order[order.length - 1].id) round.push(round.shift());
    order.push(...round.slice(0, count - order.length));
  }
  return order.map(w => {
    const others = shuffle(meanings.filter(m => m !== w.english), random).slice(0, 3);
    while (others.length < 3) others.push("—");
    return {id: w.id, hebrew: w.hebrew, answer: w.english, choices: shuffle([w.english, ...others], random)};
  });
}

/** Points for one answer: 100 for a right one, plus 25 for each right answer in a row before it. */
export const answerPoints = (correct, streakBefore) => (correct ? 100 + streakBefore * 25 : 0);

/** The score card at the end: score, right answers, best streak. `answers` is [true, false, …] in order. */
export function multipleChoiceResult(answers) {
  let score = 0, streak = 0, best = 0;
  for (const correct of answers) {
    score += answerPoints(correct, streak);
    streak = correct ? streak + 1 : 0;
    best = Math.max(best, streak);
  }
  return {score, correct: answers.filter(Boolean).length, total: answers.length, bestStreak: best};
}

// ── Flashcards ──

/** Every word once, in a new order. The boy flips each card and says "Got it" or "Still learning". */
export const flashcardDeck = (words, random = Math.random) => shuffle(words, random);

/** The message at the end, by the share of cards he got (as in school-games). tone: pro, great, good or try. */
export function flashcardMessage(got, total) {
  const pct = total > 0 ? Math.round((got / total) * 100) : 0;
  if (pct >= 91) return {text: "You're a pro! 🏆", tone: "pro"};
  if (pct >= 71) return {text: "Great job! Keep it up! ⭐", tone: "great"};
  if (pct >= 41) return {text: "Good effort! You're getting there 👍", tone: "good"};
  return {text: "Keep trying! Practice makes perfect 💪", tone: "try"};
}

/** "0:07.3" from tenths of a second; "1:05" from seconds when `tenths` is false. */
export function clock(value, tenths = true) {
  const seconds = tenths ? value / 10 : value;
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}${tenths ? "." + (value % 10) : ""}`;
}
