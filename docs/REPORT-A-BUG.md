# Report a bug button

A small **Report a bug** button on every sols.tools page, for students and teachers.

## What the person sees
- One small button, parked in a free corner. It moves when something would sit under it, so it never covers text or controls (`report-bug.js`, `place()`).
- One tap opens a small box: **Didn't work**, **Stuck**, **Looks wrong** (tap one to send), an optional voice note (up to 20 seconds), or **Send**. No typing.
- No free corner on a page? `Alt+Shift+B` opens the same box.

## What is captured by itself
Screenshot (rebuilt in the browser, no screen-share prompt, `report-bug-shot.js`), page address without its query string, class, the last 60 seconds of taps and clicks (only the element's kind, id and type, such as `button#go` or `input#name[text]`: never its visible text, label or title, because those carry boys' and teachers' names; the server cuts older browsers' taps down to the same shape), browser errors, failed requests. Who is signed in is decided by the server from the sign-in token.

Never captured: password fields or any field named like a password/passcode/PIN/token (drawn empty in the screenshot), anything marked `data-private` (drawn as a grey box), key presses, typed text, sign-in tokens, query strings. Mark any private block of a page with `data-private`. A page can opt out completely with `<html data-no-report-bug>`. It never runs in frames, in print, or in Guest Mode.

## Where reports go
- Loaded on every page by `domain-redirect.js` (the same way as the Chanukah theme), so no page needs an edit.
- Saved by the Cloud Function `bugReport` (`backend/functions/bug-report.js`, checks in `bug-report-core.cjs`) under `b3BugReports/` in the Realtime Database. Only that function writes there. The root rule already keeps browsers out, so **no database or storage rules change**.
- A student's report goes to their teacher first (`pending_teacher`). The teacher opens **Bug reports** (teacher home, or `bug-reports/index.html`), sees a list and can **Forward to the owner** or **Dismiss**. A teacher's, principal's or signed-out visitor's report goes straight to the owner. The owner (a site admin) has one inbox with every report and can resolve, dismiss or reopen.
- A teacher only reaches reports of students of classes assigned to them. Limits: a boy can send one report every 2 minutes and at most 3 an hour (counted by his student id, so a second device does not help); he is told "We already got your report, thank you." and nothing more is saved. Other signed-in people: 12 an hour. Signed-out visitors: 40 an hour. (Chosen from the first day's 91 reports: one boy sent 7 in 2.5 minutes, and 14 of 31 boys sent 3 or more.)

## Suggest an idea (boys)
- A signed-in boy also gets **💡 Suggest an idea** next to the bug button (`suggest-idea.js`, downloaded when tapped). In a tight spot both become icons; when only the bug button fits, its box has "Suggest an idea instead".
- He types the idea and may add a picture of the page. The same function `bugReport` saves it (actions `idea-*`, checks in `student-ideas-core.cjs`) under `b3StudentIdeas/`, with his name and class from his sign-in, the page and the date. **No database or storage rules change.** Limits: one every 30 seconds, 5 an hour.
- Read on `student-ideas/index.html` (owner sidebar, and a link on Bug reports): the owner sees every idea, a teacher only those of classes assigned to them, boys none. New/read is kept for each reader apart.
- `scripts/student-ideas-week.cjs` prints one week of ideas without names, for the owner's Sunday evening summary. It only reads.

## Deploying
The live function is deployed from `main` by the existing Action (`deploy-functions-from-main.yml`), never by hand. Staging copy: `backend/functions-staging`.

## Tests
`tests/bug-report-core.test.cjs`, `tests/report-bug-client.test.cjs`, `e2e/report-bug-button.spec.ts` (run with `playwright.reportbug.config.ts`), `e2e-staging/report-bug-button.spec.ts`, `tests/student-ideas.test.cjs`, `e2e-staging/suggest-idea.spec.ts`, and the site-wide `e2e/no-overlap-every-page.spec.ts`.
