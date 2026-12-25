import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pairChoices, buildCards, isMatch, matchingScore, buildQuestions, answerPoints, multipleChoiceResult, clock}
  from "../sols-shoroshim/games.mjs";
import {wordsFor} from "../sols-shoroshim/lists.mjs";

const shoroshim = JSON.parse(readFileSync(new URL("../sols-shoroshim/sols-shoroshim.json", import.meta.url), "utf8"));
const seeded = (seed = 7) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

test("Matching: 6, 9 or 12 pairs when there are enough words; a 4-word B2 week plays all 4", () => {
  assert.deepEqual(pairChoices(12), [6, 9, 12]);
  assert.deepEqual(pairChoices(8), [6]);
  assert.deepEqual(pairChoices(4), [4]);
  assert.deepEqual(pairChoices(0), []);
});

test("Matching: a Hebrew and an English card per word, and only a word's own meaning matches it", () => {
  const words = wordsFor(shoroshim, "B6", 1);
  const cards = buildCards(words, 9, seeded());
  assert.equal(cards.length, 18);
  assert.equal(new Set(cards.map(c => c.pairId)).size, 9);
  const he = cards.find(c => c.lang === "hebrew"), en = cards.find(c => c.lang === "english" && c.pairId === he.pairId);
  const other = cards.find(c => c.lang === "english" && c.english !== he.english);
  assert.equal(isMatch(he, en), true);
  assert.equal(isMatch(en, he), true);
  assert.equal(isMatch(he, other), false);
  assert.equal(isMatch(he, he), false);
  const twin = {id: "e-x", pairId: "x", lang: "english", english: he.english};
  assert.equal(isMatch(he, twin), true, "another word with the same English also matches, as in school-games");
});

test("Matching score: 1000 less 5 a second, at least 100", () => {
  assert.equal(matchingScore(0), 1000);
  assert.equal(matchingScore(12.9), 940);
  assert.equal(matchingScore(500), 100);
});

test("Multiple Choice: four answers with the right one; a short list repeats, never the same word twice in a row", () => {
  const words = wordsFor(shoroshim, "B2", 1);
  const qs = buildQuestions(words, 20, seeded(3));
  assert.equal(qs.length, 20);
  for (const [i, q] of qs.entries()) {
    assert.equal(q.choices.length, 4);
    assert.ok(q.choices.includes(q.answer));
    assert.equal(new Set(q.choices).size, 4);
    if (i) assert.notEqual(q.id, qs[i - 1].id);
  }
  const big = buildQuestions(wordsFor(shoroshim, "B6", 10, "cumulative"), 15, seeded(5));
  assert.equal(new Set(big.map(q => q.id)).size, 15, "a long list asks 15 different words");
});

test("Multiple Choice score: 100 a right answer plus 25 for each right answer in a row before it", () => {
  assert.equal(answerPoints(true, 0), 100);
  assert.equal(answerPoints(true, 3), 175);
  assert.equal(answerPoints(false, 3), 0);
  assert.deepEqual(multipleChoiceResult([true, true, true, false, true]),
    {score: 100 + 125 + 150 + 0 + 100, correct: 4, total: 5, bestStreak: 3});
  assert.equal(clock(124), "0:12.4");
  assert.equal(clock(65, false), "1:05");
});

test("Flashcards: every word once in a new order; the message at the end follows the share he got", async () => {
  const {flashcardDeck, flashcardMessage} = await import("../sols-shoroshim/games.mjs");
  const words = wordsFor(shoroshim, "B4", 3);
  const deck = flashcardDeck(words, seeded(11));
  assert.equal(deck.length, words.length);
  assert.deepEqual(new Set(deck.map(w => w.id)), new Set(words.map(w => w.id)));
  assert.equal(flashcardMessage(10, 10).tone, "pro");
  assert.equal(flashcardMessage(8, 10).tone, "great");
  assert.equal(flashcardMessage(5, 10).tone, "good");
  assert.equal(flashcardMessage(4, 10).tone, "try");
  assert.equal(flashcardMessage(0, 0).tone, "try");
});
