// SOLS Shoroshim & Shas Milim on sols.tools: the school's week, the saved scores, and that the tool is registered with the new lock.
import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {weekNow, START} from "../sols-shoroshim/week.mjs";
import {GAME_ID, MAX_SCORE, addScore, readGameId, weekPath, scoresPath} from "../sols-shoroshim/store.mjs";
import {multipleChoiceResult, PAIR_OPTIONS as MATCHING_SIZES, QUESTION_OPTIONS as CHOICE_SIZES} from "../sols-shoroshim/games.mjs";

const require = createRequire(import.meta.url), read = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const ny = text => Date.parse(text);

test("the week is 13 now and moves to 14 on Saturday night, December 26, 2026, at 10 PM New York time", () => {
  assert.equal(weekNow(null, ny("2026-12-23T19:00:00-05:00")).week, 13);
  assert.equal(weekNow(null, ny("2026-12-26T21:59:00-05:00")).week, 13);
  assert.equal(weekNow(null, ny("2026-12-26T22:00:00-05:00")).week, 14);
  assert.equal(weekNow(null, ny("2027-01-02T22:00:00-05:00")).week, 15);
});
test("the 10 PM change also holds in summer time and across the clock change", () => {
  const r = {week: 5, auto: true, at: ny("2027-03-10T12:00:00-05:00")};
  assert.equal(weekNow(r, ny("2027-03-13T21:59:00-05:00")).week, 5);
  assert.equal(weekNow(r, ny("2027-03-13T22:00:00-05:00")).week, 6);
  assert.equal(weekNow(r, ny("2027-03-20T21:59:00-04:00")).week, 6);
  assert.equal(weekNow(r, ny("2027-03-20T22:00:00-04:00")).week, 7);
});
test("a delayed week: set back it stays until the next Saturday night; paused it does not move; it stops at 30", () => {
  const at = ny("2026-12-27T09:00:00-05:00");
  assert.equal(weekNow({week: 13, auto: true, at}, ny("2027-01-02T21:00:00-05:00")).week, 13);
  assert.equal(weekNow({week: 13, auto: true, at}, ny("2027-01-02T22:30:00-05:00")).week, 14);
  assert.deepEqual(weekNow({week: 13, auto: false, at}, ny("2027-03-01T12:00:00-05:00")), {week: 13, auto: false, set: true});
  assert.equal(weekNow({week: 29, auto: true, at}, ny("2027-06-01T12:00:00-04:00")).week, 30);
  for (const bad of [{week: 31, at}, {week: "13", at}, {week: 13}, 7]) assert.equal(weekNow(bad, START.at).week, 13);
});
test("every game his page can make has an id that can be saved, and nothing else has", () => {
  for (const g of ["sols-shoroshim-B2", "sols-shoroshim-B6", "sols-shas-milim-B7", "sols-shas-milim-B8"]) for (const w of ["w1", "w30", "cum13"])
    for (const x of ["matching-4", ...MATCHING_SIZES.map(n => "matching-" + n), ...CHOICE_SIZES.map(n => "multiple-choice-" + n)]) assert.match(`${g}-${w}-${x}`, GAME_ID);
  for (const x of ["sols-shoroshim-B7-w1-matching-6", "sols-shas-milim-B8-w31-matching-6", "sols-shoroshim-B5-w0-matching-6", "a/b", ""]) assert.doesNotMatch(x, GAME_ID);
  assert.deepEqual(readGameId("sols-shas-milim-B8-cum13-multiple-choice-20"), {list: "sols-shas-milim", grade: "B8", mode: "cumulative", week: 13, game: "multiple-choice", size: 20});
});
test("a saved score keeps the best, the latest and how many games; no possible score is over the limit", () => {
  const one = addScore(null, 700, 1), two = addScore(one, 400, 2);
  assert.deepEqual(two, {best: 700, last: 400, plays: 2, at: 2});
  assert.throws(() => addScore(null, MAX_SCORE + 1, 1));
  assert.throws(() => addScore(null, 1.5, 1));
  const most = multipleChoiceResult(Array(20).fill(true)).score;
  assert.equal(most, MAX_SCORE);
});
test("it writes only under its own node, and the rules check the same game ids", () => {
  assert.equal(weekPath("b3-2026"), "solsShoroshim/b3-2026/week");
  assert.equal(scoresPath("b3-2026", "b5", "s1"), "solsShoroshim/b3-2026/scores/b5/s1");
  assert.throws(() => scoresPath("b3-2026", "a/b"));
  for (const f of ["firebase-rules.json", "firebase-rules.hardened.json", "staging/database.rules.json"])
    assert.ok(JSON.parse(read(f)).rules.solsShoroshim.$workspaceId.scores.$classId.$studentId.$gameId[".validate"].includes(GAME_ID.source), f);
});
test("the new lock knows it as its own Learning item, closed until opened, with no class tool switch", () => {
  const p = require("../arcade-open-policy.js"), item = p.ITEMS.find(i => i.id === "sols-shoroshim");
  assert.equal(item.arcadeOnly, true);
  assert.ok(require("../student-lock-core.js").FEATURES.some(f => f.id === "sols-shoroshim" && f.group === "learning"));
  assert.match(read("sols-shoroshim/index.html"), /game-gate\.js[^>]*data-game-id="sols-shoroshim"/);
});
test("every class can have the tile (old lock too): only this tool, and only the lock hides it", () => {
  require("../shared/home-tool-registry.js");
  const R = globalThis.B3HomeToolRegistry;
  assert.equal(R.everyClass("sols-shoroshim"), true);
  assert.equal(R.everyClass("shorashim"), false);
  assert.match(read("index.html"), /hasTool=id=>[^\n]*everyClass\(id\)\|\|window\.B3StudentTools\.granted/);
  assert.match(read("teacher-home.html"), /!t\.everyClass&&\(t\.classes/);
});
test("his class times are not used anywhere", () => {
  for (const f of ["app.mjs", "host.mjs", "teacher.mjs"]) assert.doesNotMatch(read("sols-shoroshim/" + f), /schedule|inSession/);
});
