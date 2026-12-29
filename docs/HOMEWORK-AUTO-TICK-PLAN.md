# Homework parts that tick by themselves: plan (#1574)

Status: Posuk Practice is built (this PR, staging only). Everything else here is a plan, not built.

## The rule, the same for every tool

A homework part is ticked by the **homework server**, never because a page says it is done, and never because the boy opened it.
The server reads:

- the homework itself (the assignment's own settings: class, which pesukim/mishnayos/letters/quiz, which skills, when it was given), and
- the boy's own **saved** work for that tool (one boy, one tool's records, never the whole database).

It counts work only when **all** of these hold:

- it was saved after the homework was given (or after the teacher last un-ticked that part),
- it is for the same class, sefer/masechta, perek and every required item and skill,
- it was really finished or sent (a draft, a failed send or a deleted recording does not count).

It then works the same from the homework link or straight from the tool's normal page. The tool page only asks the server to look
(`syncTools`) after it saves work. The boy's homework list asks too, every time it opens.

The server never changes:

- work that is handed in, Done or sent back,
- work the teacher marked Absent or Excused,
- a part the teacher ticked by hand.

It never un-ticks anything. A part the teacher un-ticked comes back only with work saved after that. Ticks made by the site are
stored as such (`itemsAuto`). Teacher grading (points, mistakes, redo) stays separate and is not touched. Until a part is
finished, the boy sees exactly what is left (for example "Still to do: Reading 2/3").

Safety details (review on #1576):

- **No tick without a fresh measurement.** If the teacher un-ticks a part, or changes its pesukim, skills, start date or who it is
  for, while the server is checking, that check cannot tick it. The boy is asked to try again, and the next check measures afresh.
  This also covers a part that was ticked when the check started (so nothing was measured) and un-ticked before the save.
- **Work saved without a class** (older recordings, older practice tries) counts only when his membership list shows exactly
  this one class. A boy in two classes, or one whose classes cannot be read, gets no automatic tick from it. The teacher can still
  tick by hand. New practice tries record the class he signed in to.
- **Only the boy's own send counts.** A grade the teacher enters after hearing him, or a recording the teacher attaches for him
  (queued in #1589: "Heard by teacher", "Uploaded by teacher"), is not his submission and never ticks homework by itself. Such
  records must carry `source` (anything other than `student`) or `enteredBy` / `uploadedBy`, and the homework server skips them.
  Whether a teacher grade should also tick homework is a separate decision for the owner, to be made in #1589.

## Tool by tool

| Part | Saved work the server can trust | What is needed | Order |
|---|---|---|---|
| **Posuk Practice** | `posukPractice/submissions/<boy>`, written only by the server when a recording is really sent (Reading + Translate). Translate practice and Understand (Chumash Chidon) answers come from his saved tries (`posukPractice/attempts/<boy>`). | **Built in this PR.** | done |
| **Mishnayos** | The same server-written submissions, marked `unit: 'mishnah'`, with masechta/perek/lines. | Add a `mishnayos` check to `homework-tool-evidence.cjs` (every assigned mishnah and section sent), and call `syncTools` after a send. Small. | next |
| **Chazara** | `chazaraEvents` with `reviewApplied` (a counted review), per pasuk and time. | Check that the server is the one setting `reviewApplied`. If yes: count reviews per pasuk against "times". If not: count only the minutes the server counted for points. Small to medium. | 3rd |
| **Quiz Center** | Quiz results. First check that they are scored on the server, not by the page. | If they are: the assigned quiz finished after the homework was given. If not: the server has to record the finish first. Medium. | 4th |
| **Rashi Letters** | None. Today the letters done are kept only in the open tab (`sessionStorage`). | The server must keep "letter finished" per boy (a small new record, written by the server). Medium, and touches the database rules: needs its own approval. | 5th |
| **Shoroshim** | None. Today the answers and minutes are kept only in the open tab (`sessionStorage`). | Same as Rashi: a server-written practice record (answers and minutes per day). Medium, with rules. | 6th |
| **Workbook pages** | The page photos/PDFs the boy sends (already on the server). | It shows "2 of 3 pages sent", but **the teacher marks it Done**: it needs his judgment. No change. | — |
| **Free text (no tool chosen)** | None. | The teacher marks it done. On Create Assignment this is called **"Teacher marks done"**, a way of finishing, not an activity. Remove the misleading "Other" label. Small, page-only. | with Mishnayos |

On the teacher's and the boy's report, each part shows whether it is **tracked by the site** (it ticks by itself, with "what is
left") or **checked by the teacher** ("Your teacher marks this one done"). The whole homework is Done only when every required part
is resolved. A mix of tracked and teacher-checked parts waits for the teacher's parts.

Each tool lands as its own small PR, with fictional-data tests for:

- straight from the tool vs the homework link,
- drafts and old work not counting,
- wrong class, item or skill not counting,
- sent back, excused and handed in left alone,
- repeating or reloading never counting twice.

## Separate design: teacher materials and boys' files, audio and video (not built, no production change)

Teachers attach PDF, picture, document, text, audio or video. Boys send files, audio or video. This is a staged design of its
own (#1433 is the earlier draft for PDFs and pictures). **Release blockers, from the owner:**

- **No shareable address, ever.** No permanent Firebase Storage download-token addresses, no public bucket or file settings, and
  no signed addresses handed to the browser. A boy must not be able to upload a movie and get a link he can pass around.
- **Checked on every play or open.** Every view goes through the homework server, which checks the person each time:
  - the boy assigned that homework, or
  - a teacher of that class, or
  - the owner.
  The file is streamed back for that one request. Nothing reusable is given out.
- **Only that homework.** The file belongs to one class, one assignment and one boy (or to the assignment, for teacher
  materials). Deleting or withdrawing the assignment shuts it off.
- **Consent and limits.** A boy's camera or microphone recording needs a clear "yes" each time. Limits per file (size, length) and
  per boy per day. Allowed types only, checked on the server.
- **Tests must prove each of these is refused:**
  - a copied address while logged out,
  - another boy or teacher who is not part of it,
  - another class or school,
  - a deleted or withdrawn assignment,
  - guessing a file id,
  - opening it straight from Storage,
  - a session that has expired.
- Storage rules deny all browser access to these files. Staging first. No production rules or functions without the owner's
  separate approval.
