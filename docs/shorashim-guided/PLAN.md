# Shorashim guided redesign: plan (staging only)

Owner request, Dec 26, 2026. Nothing here goes live without his OK. No change to saved data, database rules, storage or Cloud Functions in Phases 1 to 3.
Anything that needs one is listed at the end and waits for a separate OK.

## Never changes
Word ids, approved pictures, translations, audio, saved words, mastered words, points, unlocked rewards, teacher lists, booklet week records, who may open what.
A word he mastered stays mastered through the update. The SOLS Shoroshim tool itself is not touched.

## Phase 1: clean screens
- Boys' home: one big **Continue Learning** button and three small counts (To learn, To review, Mastered). No level on the home page or in the top bar.
  Levels stay inside, only as the order new words come in. Everything else (rewards, friends, extra games, my level, level test) is under **More**.
- **Booklet tab removed**; a link goes to SOLS Shoroshim. The booklet week setting leaves the teacher page. The saved records stay.
- **Words I know**: every word of the list on one compact, searchable screen, Hebrew only. Same in Perakim, in the order of the perek.
  A word he marks goes to review, never straight to mastered, and never blocks new words. A wrong answer on it moves it to learning.
- **Dictionary**: every word, with search and a source / perek filter. Looking changes nothing.
- **Print cards**: US Letter, 8 cards to a page, Hebrew and picture on the front, English on the back, lined up for two-sided printing. No names.

## Phase 2: the guided round behind Continue Learning (BUILT, on staging only, 2026-12-27)
Built: review cards first (`cards.js`), checks after every 10 cards, then new words; one Word race over 5 words; English-only audio. The day's place in the cards is kept on that computer, because a database field needs a rules change.
1. **Review first**: 50 cards a day when he knows at least 50 words, else all of them. Due and recently missed words first, then the ones not seen longest.
   He can stop and go on later the same day.
2. A card shows the Hebrew and its approved picture side by side, with "Say the word and what it means out loud". He taps the Hebrew: English and a speaker.
   Then **Got it** or **Practice again**. This is his own report: it is never shown or saved as a right answer and never masters a word.
3. About every 10 cards, a short check: multiple choice, or matching with 12 tiles (6 Hebrew, 6 English with picture and speaker). Missed words come back.
4. Then new words: he meets each one (Hebrew, picture, English, audio) and practices it.

## Phase 3: Mastery Test and the teacher's table (NOT built, drawings only)
Its own button. No pictures, speaker on every English answer, the existing scoring. Only here, or with answers that already count today, does a word become mastered.
Results say "He says he knows it" and "Tested" separately, for the boy and on the teacher page. Teacher page cleaned up the same way.

## Needs a separate OK later (not built)
- Remembering the day's review place and Got it / Practice again on every computer: needs new saved fields, so a database rules change. Until then: kept on the computer he uses.
- Retiring the saved level numbers.

## Coordination
Effort stars (#1525) edits the same files: whoever merges second keeps both sides. #1198 is the older plan; this one replaces its home page only.
