# Messages that covered a boy's whiteboard

Checked on December 27, 2026 against `main` at 19d848bb5. Both problems are on `main`; they did not come from the Hebrew tiles work.

## What covered the board

| Message | Why it covered the board | How long |
|---|---|---|
| “Your last whiteboard … was not saved before the page closed” with Bring it back / Not now (`saved-work.js`, `offerRestore`) | It is pinned to the bottom left corner of the window, over the drawing tools and the board. | Until the boy answers |
| “Drawing on your screen. Your teacher sees it while you share.” (`annotation-toolbar.js`, `showTip`) | It floats next to the drawing tools, which is where the board starts. It also had the wrong words: the tools open a moment before the board is laid out, so they used the message for screen sharing. | 4.5 seconds |

## The remedy (on the draft)

- The question has its own strip between the top bar and the board. The board is a little smaller until the boy answers, then goes back to its size.
- The tip is in the free part of the top bar, with the right words: “Drawing on your whiteboard. Your teacher sees it.” It takes no extra room, so nothing moves when it comes or goes. On a window too narrow for it, it is left out.
- Only the place changed. When the question is asked, what the two buttons do, and what is saved or deleted are the same as before. No points, rules or server change.
- Tests: `e2e-staging/whiteboard-messages-room.spec.ts` (three window sizes), and unit tests in `class-pointer-whiteboard-round2` and `class-pointer-annotation-toolbar`.

## Bring it back and a new activity (fixed on the draft)

**Reproduced on staging, December 27, 2026, with fictional boys, before the fix:**

- One activity: Bring it back put the old lines on top of the new tiles.
- A list of two boards: Bring it back removed the whole list from that boy's page, and from his place on the teacher's grid. The other boy kept his.
- After a refresh with an activity up, the page could ask on top of the activity, because a board with only tiles counts as empty. This one was shown by running the old page code in a unit test, not on staging.

**The fix:** he is asked only when the old copy takes nothing of the teacher's away. That means nothing of the teacher's is on the board, or the copy was made on the very same activity.

- When something new comes from the teacher, the question steps aside at once. Nothing is brought back or deleted.
- The copy stays on his computer as before (up to 14 days), and he is asked again when his board is blank.
- Not now still removes the copy, and only when he presses it. My files, saving, points and database rules are unchanged.
- Tests: `e2e-staging/whiteboard-bring-back.spec.ts`, and unit tests in `class-pointer-whiteboard-round2` and `class-pointer-board-activities`.

## Seen, not changed

1. **“My files is full”** is pinned to the same corner and covers the same place. The strip would suit it too.
2. **The teacher's own whiteboard** still shows the question in the corner. That page has a different layout, so it needs its own small change.
3. **The drawing tools** lie over about 18 pixels of the board's empty left edge on a boy's screen.
4. **The first tool pressed** on a board that just opened can jump back to Select, so a boy has to press Pen twice. The toolbar opens a moment before the board is laid out and then sets its starting tool again. The same code is on `main`.
5. **A boy's Save button always makes a new file**, even when the automatic save already made one for the same board, so My files can hold two copies of it. When both start at the same moment, the two even get the same name. The same code is on `main`.
