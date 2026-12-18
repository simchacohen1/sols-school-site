# Shorashim revamp, small first version (owner, 2026-12-06)

Learning engine plus **Vocab Level 1 only** (231 words, 24 levels of 10). Nothing here is loaded by the live Shorashim tool.

- `engine.js`: the pure learning engine (spaced mastery, reviews, placement test, what comes next, points).
- `bank.json`: built by `node scripts/shorashim-revamp/build-bank.cjs` (do not edit by hand; a test checks it).
- Data goes to its own node `shorashimPath` (rules: separate HIGH RISK PR #1227, not deployed).

Rules (owner, 2026-12-06):
1. **No daily limits.** A boy can keep going as long as he likes. New words keep coming while he is doing well (at least 70% of his last 8 answers right, at most 5 words being learned at once). Each new word is asked in different types (meaning, Hebrew, listen), with a quick match game about every 6 questions.
2. **Mastered** = 4 right answers that are *spaced out* (at least 3 other questions since the word was last asked, so never in a row) in at least 3 question types. A mastered word comes back in later reviews (1, 3, 7, 14, 30, 45 days); one wrong answer drops it back to learning.
3. **Placement test** the first time (a few minutes: about 25 to 35 words for a boy on levels 5 to 10, up to about 80 for one near level 70): starts at level 1 and jumps ahead (1, 2, 4, 7, 11...) while he is right, then searches back to the first level where he does not know most of the words. **Every level it tries is decided on 5 to 8 words (owner, 2026-12-17; it was 2 or 3):** 4 or 5 of the first 5 right passes, 2 or fewer misses the level, 3 is too close so he gets up to 3 more and needs 6 of 8. Nothing ends the test in the middle of a level. "Not sure" counts as a miss. Words he got right count as known but come back once in review (tomorrow) to confirm. The teacher sees each boy's starting level, can change it, and can ask for a retake (saved in the boy's `teacher` note, which only the teacher writes).

**Test my level again (owner, 2026-12-16):** a button on My Path. The same placement test, starting at his current level (`placementStart(bank, from)`) and going up, to level 70. It only moves him up; nothing he mastered changes. Once a day, used up when he starts it (a first placement test today counts too). The live rules let only the teacher change a saved `start`, so it stays as saved and the retest is a dated entry in `points/unlocked` (`retest:<day>-<from>` started, `retest:<day>-<from>-<to>` finished); `resolvePlacement` raises his start from it, unless the teacher set a level or asked for a retake later. The teacher page shows it under "Tested again". No rules change.

**On hold** (kept whole on branch `claude/shorashim-revamp-stage-1-full`): prefix/suffix forms, Booklet + Perek 18/19 merge
(`SHORASHIM_BANK_SCOPE=full` still builds the 764-word bank), carry-over of old progress (`migrate.js`), the owner sample doc.

**Rounds and games (owner, 2026-12-08):** a round has 2 or 3 game styles, each played for 3 or 4 questions in a row (`rounds.js` `planRound`), then it switches. The engine is asked for the question types the current style can play (`pickNext` `allowed`); a word that cannot play the style bends to the nearest game. Tracing (Ktav Yad script letters, stroke arrows, each letter checked off, like the live tool) and the flashcard are question types too (`trace`, `flash`) and count toward mastery like the others; mastery still needs 4 spaced right answers in 3+ different types. Hebrew always shows its nekudos (a shoresh shown on its own has none by nature). Play with Friends (`friends.js`) uses the shared `b3-race.js` and the same class rooms as the live tool. The Hebrew font of the flashcard is a device-local choice (no new database path).


**Main path, tabs and pictures (owner, 2026-12-15):**
- My Path = Vocab 1, then 2, then 3 (688 words, the one repeated word אַף taught once): **70 levels**. Levels 1-24 are exactly Vocab 1 as before (22 of 10, then 6 and 5); Vocab 2 and 3 continue at level 25 in levels of 10 (the last has 7). The placement test asks about 57 questions on average over all 70 levels (far fewer at the low levels).
- The Booklet tab opens the 3rd grade booklet list, the Perek tab Perek 18 or 19 (two small buttons). Their levels come from the words he mastered there; nothing new is saved (no rules change). The placement test, the teacher's start level and the summary are for My Path only.
- Pictures: `picture-suggestions.json` has 1-4 emoji suggestions for every word of every list (made for the owner page only). The owner approves or replaces each one on `pictures.html`; only `shorashimPictures/approved/<wordId>` is ever shown to a boy (Meet screen, flashcard, Words Wall). An emoji picture is stored as `https://funtorahtools.com/shorashim/revamp/pics/emoji/<code points>` and drawn as big emoji text (`pics.js`), so it works on live, staging and previews; drawings can later go in `pics/<name>.svg`.
