import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  gradeOfClass, listTypeFor, otherGrades, weeksFor, weekCount, activeWeek, wordsFor, quizletFor, canPlay
} from "../sols-shoroshim/lists.mjs";

const read = name => JSON.parse(readFileSync(new URL(`../sols-shoroshim/${name}`, import.meta.url), "utf8"));
const shoroshim = read("sols-shoroshim.json");
const shasMilim = read("sols-shas-milim.json");
const HEBREW = /[א-ת]/;

test("SOLS Shoroshim: 30 weeks of 12 words, each with an id, Hebrew, English and the grade it is first taught in", () => {
  assert.equal(shoroshim.type, "sols-shoroshim");
  assert.deepEqual(shoroshim.weeks.map(w => w.week), Array.from({length: 30}, (_, i) => i + 1));
  const words = shoroshim.weeks.flatMap(w => w.words);
  assert.equal(words.length, 360);
  assert.equal(new Set(words.map(w => w.id)).size, 360, "ids are unique");
  for (const w of words) {
    assert.ok(HEBREW.test(w.hebrew) && w.english.trim() && [2, 3, 4, 5, 6].includes(w.grade), JSON.stringify(w));
  }
  const perGrade = g => words.filter(w => w.grade === g).length;
  assert.deepEqual([2, 3, 4, 5, 6].map(perGrade), [120, 60, 60, 60, 60]);
});

test("SOLS Shas Milim: 25 weeks each for B7 (250 words) and B8 (298 words)", () => {
  assert.equal(shasMilim.type, "sols-shas-milim");
  for (const [grade, total] of [["B7", 250], ["B8", 298]]) {
    const weeks = shasMilim.lists[grade].weeks;
    assert.deepEqual(weeks.map(w => w.week), Array.from({length: 25}, (_, i) => i + 1));
    const words = weeks.flatMap(w => w.words);
    assert.equal(words.length, total);
    assert.equal(new Set(words.map(w => w.id)).size, total, "ids are unique");
    for (const w of words) assert.ok(HEBREW.test(w.hebrew) && w.english.trim(), JSON.stringify(w));
  }
});

test("a boy's class gives his grade and his own list; B2–B6 Shoroshim, B7 and B8 Shas Milim", () => {
  assert.equal(gradeOfClass("B3 ET 1"), "B3");
  assert.equal(gradeOfClass("B8"), "B8");
  assert.equal(gradeOfClass(""), null);
  assert.equal(listTypeFor("B2"), "sols-shoroshim");
  assert.equal(listTypeFor("B6"), "sols-shoroshim");
  assert.equal(listTypeFor("B7"), "sols-shas-milim");
  assert.equal(listTypeFor(null), null);
  assert.deepEqual(otherGrades("B4"), ["B2", "B3", "B5", "B6"]);
  assert.deepEqual(otherGrades("B7"), ["B2", "B3", "B4", "B5", "B6"]);
  assert.equal(weekCount(shoroshim, "B4"), 30);
  assert.equal(weekCount(shasMilim, "B8"), 25);
  assert.deepEqual(weeksFor(shasMilim, "B4"), [], "B2–B6 have no Shas Milim");
  assert.deepEqual(weeksFor(shoroshim, "B7"), [], "B7 and B8 have no Shoroshim of their own");
});

test("a week's Shoroshim grow with the grade: week 1 is 4, 6, 8, 10 and 12 words for B2–B6", () => {
  assert.deepEqual(["B2", "B3", "B4", "B5", "B6"].map(g => wordsFor(shoroshim, g, 1).length), [4, 6, 8, 10, 12]);
  assert.deepEqual(wordsFor(shoroshim, "B2", 1).map(w => w.hebrew), ["א.כ.ל", "א.מ.ר", "א.ה.ב", "בּ.נ.ה"]);
  assert.deepEqual(Object.keys(wordsFor(shoroshim, "B2", 1)[0]), ["id", "hebrew", "english"]);
});

test("All weeks so far: weeks 1 to the week chosen, a word shown again later is listed once", () => {
  assert.equal(wordsFor(shoroshim, "B2", 3, "cumulative").length, 12);
  assert.equal(wordsFor(shoroshim, "B6", 30, "cumulative").length, 360 - 21, "21 words come twice for B6");
  const b6 = wordsFor(shoroshim, "B6", 13, "cumulative").filter(w => w.hebrew === "אֵּצֶל");
  assert.equal(b6.length, 1);
  assert.equal(b6[0].id, "w10_12", "kept where it first came (week 10)");
  assert.equal(wordsFor(shasMilim, "B7", 25, "cumulative").length, 250);
  assert.equal(wordsFor(shasMilim, "B8", 5).length, 11);
});

test("the week shown: the one chosen, else the current week, within the list's weeks", () => {
  assert.equal(activeWeek(shoroshim, "B3", 7), 7);
  assert.equal(activeWeek(shoroshim, "B3", 7, 12), 12);
  assert.equal(activeWeek(shasMilim, "B7", 28), 25);
  assert.equal(activeWeek(shoroshim, "B3", null), 1);
});

test("Quizlet: B4–B6 get the sets keyed one grade lower, as school-games showed them", () => {
  const w2 = shoroshim.weeks[1].quizlet;
  assert.deepEqual(quizletFor(shoroshim, "B2", 2), w2.B2);
  assert.deepEqual(quizletFor(shoroshim, "B3", 2), w2.B3);
  assert.deepEqual(quizletFor(shoroshim, "B4", 2), w2.B3);
  assert.deepEqual(quizletFor(shoroshim, "B6", 2), w2.B5);
  assert.deepEqual(quizletFor(shasMilim, "B7", 1), shasMilim.lists.B7.weeks[0].quizlet);
  assert.deepEqual(quizletFor(shoroshim, "B2", 99), {single: null, cumulative: null});
});

test("games need at least 4 words", () => {
  assert.equal(canPlay(wordsFor(shoroshim, "B2", 1)), true);
  assert.equal(canPlay(wordsFor(shoroshim, "B2", 1).slice(0, 3)), false);
});
