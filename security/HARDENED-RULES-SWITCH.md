# Switching production to the hardened Realtime Database rules

**HIGH RISK (student data, database rules). Status as of 2026-11-29: the code blocker is fixed in this branch (see "Teacher-to-student index"); NOT YET SAFE TO DEPLOY: the index triggers and one-time production backfill still have to be deployed and run, with the owner's approval.**
Nothing here has been deployed to production. Production still runs `firebase-rules.json`.

## What was checked

| Check | Result |
|---|---|
| Production rules vs `firebase-rules.json` (read-only fetch) | identical, so production is the current "partly open" rule file (35 public grants) |
| Production Cloud Functions vs the code | every deployed function exists in the repo; the pages call two functions that are not deployed in production (`kriahAssessment`, `generateIntegratedChumashQuiz`). Both were already missing, not caused by the rules |
| Emulator rules tests against `firebase-rules.hardened.json` | all pass (the existing suites plus 6 new cases), plus 1 recorded blocker (below) |
| Every page on a staging preview channel, signed in as student, teacher, owner (and anonymous as a control) | 71 pages per role, results below |
| Production data shape (counts only, nothing printed) | `node scripts/hardened-rules-prod-readiness.cjs` |

## What would have broken, and what was fixed in `firebase-rules.hardened.json` / the pages

| Who | What | Cause | Fix |
|---|---|---|---|
| Owner | Teacher Home class picker, Approval Center (Posuk recordings, Shorashim recordings, Gallery posts), student directory, teacher list in Owner Admin, Chazara/Posuk allowed-student lists | The owner could read one record at a time but not a whole collection; the live rules allow it | Owner/active-admin `.read` on `classes`, workspace `teachers`, `b3Games/students`, `posukPractice/attempts`, `allowedStudents`, `shorashimLearning/recordingEvents`, `classGallery/posts` |
| Owner | Class Dashboard private settings | `studentRewards/privateClassDashboard` was closed to everyone | Owner-only rule |
| Teacher | Gematria teacher page, Halacha teacher page, Halacha Siman controls | They read the whole `classes` list then filtered; a teacher may only read their own classes | Pages read each assigned class (same fix `index.html` already had); Halacha Siman controls use the teacher's sign-in, not the pupil's |
| Student | Gematria progress (5 production classes have data) | No rule for `resources/gematria/progress` | Student reads/writes only their own progress |
| Student | Halacha book save/load | No rule for `students/<id>/halacha` | Own-student read/write, class teacher/owner/admin read |
| Teacher | Posuk Practice teacher-recorded translation audio | Rule existed in the live file but was never copied to the hardened file | Copied |
| Teacher | Class Pointer saved-whiteboard folders | Rule was only on staging | Copied from the reviewed proposal (`class-pointer-prototype/SAVED-WORK-RULES.md`), with the hardened Class Pointer read/write conditions |

New emulator tests: `tests/hardened-rules-feature-gaps-emulator.test.cjs` (each case is a path a page really uses, for student, other-class student, class teacher, other-class teacher, owner, admin, anonymous).
New page sweep: `e2e-staging/hardened-rules-sweep.spec.ts`. Helper: `scripts/rules-who-can.cjs <paths>` shows who can read/write a path under the hardened rules.

## Teacher-to-student index (replaces the old blocker)

The old hardened rules decided whether a teacher may read a student's records from `b3Games/students/<id>/profile/classId`. In production none of the 282 profiles has a classId, and 98 students are in several active classes, so a single field cannot work.

Now the rules test one key instead, kept by the backend:

`b3Games/workspaces/b3-2026/teacherStudentIndex/<teacherUid>/<studentId> = true`

- A teacher may read a student's records when the teacher is `active === true` **and** that key is true. (Same 16 read rules as before; only the condition changed. Owner, admin and the student themselves are unchanged.)
- The index is derived data: "every active member of every class the teacher is assigned to". A student in two classes is linked under both teachers; leaving one class cuts off only that class's teacher while the other keeps access.
- It lives in its own node, not inside `teachers/<uid>`, because the claim function and Owner Admin replace the whole teacher record, which would wipe a nested index. Clients cannot write it (no write rule: only the backend, which bypasses rules). A teacher reads only their own row; owner and admin may read all.
- **Kept current by database triggers**, not by patching each writer, because members and teacher records are written from many places (Owner Admin, class rosters, bulk import, rollback, funTorahManageStudents, funTorahTeacherClaim): `teacherStudentIndexOnMember` (a class member added/removed/archived) and `teacherStudentIndexOnTeacher` (a teacher record or class list changed, deactivated or deleted). Code: `backend/functions/teacher-student-index.js`, logic and unit tests in `teacher-student-index-core.cjs` / `tests/teacher-student-index-core.test.cjs`. Revocation is immediate (the rules also check `active`); the row is cleared by the trigger a moment later.
- **One-time backfill**: `node scripts/backfill-teacher-student-index.cjs --db <database url>`. Dry run by default (counts only, never ids or names, writes nothing). `--apply` writes only under `teacherStudentIndex`. Production needs `--apply --i-have-owner-approval-for-production` as well; **it has not been run against production.** It is idempotent and also repairs drift.
- `scripts/hardened-rules-prod-readiness.cjs` now compares the index with what it should be and reports "links missing from the index" as a blocker until the backfill has run.

### Order for production (each step needs the owner's approval)

1. Deploy the two index triggers only: `firebase deploy --only functions:teacherStudentIndexOnTeacher,functions:teacherStudentIndexOnMember --project b3-games`. They write only the new node, which no live rule reads yet.
2. Dry-run, then run, the backfill. Re-run `scripts/hardened-rules-prod-readiness.cjs`: it must report "No data blockers found".
3. Deploy the hardened rules (Realtime Database only), following `security/SECURITY-DEPLOYMENT-PROCEDURE.md`.
4. Rollback: redeploy `firebase-rules.json`. The index can stay; nothing reads it under the live rules.

Tests: `tests/hardened-rules-feature-gaps-emulator.test.cjs` (production-shaped data with no classId, multi-class student, class removed, teacher revoked or deleted, index node access), `tests/security-rules-emulator.test.cjs` fixtures are now production-shaped too.

## Staging does not prove these (cannot be tested there)

Staging has only some Cloud Functions. These work only with the production functions and could not be exercised: Class Gallery (`classGalleryRead`), Game Show student questions, vocabulary bank, Student Rewards teacher page, `funTorahClassAccess` (admin class list), private media URLs. Also staging's fictional data differs from production (profile.classId, small class counts), and the staging database currently carries extra rules from other open branches.

## Smaller behaviour changes to expect (not blockers)

- Anonymous reads stop working everywhere (that is the purpose). A returning student's page may log one denied read before sign-in finishes, then loads normally.
- Class Gallery "live classmates" and "Tag" for non-legacy classes: students cannot read the settings or presence (no production class uses it; ET/WT use the legacy paths, which the hardened file keeps).
- Owner sign-in logs two harmless "denied" warnings from legacy bridges (mirror of site settings, legacy membership migration).
- Sefer HaMitzvos student colouring saves under `students/<id>/seferHamitzvos`: students could never write there on the live rules either (0 students have data).

## When the blocker is fixed, before the owner approves

1. `node scripts/hardened-rules-prod-readiness.cjs` reports no blockers (this needs the triggers deployed and the backfill run first, see above).
2. Re-run `tests/hardened-rules-feature-gaps-emulator.test.cjs` and the full rules suite.
3. Re-run the sweep on a preview channel with staging data reshaped like production, as student, teacher and owner.
4. Follow `security/SECURITY-DEPLOYMENT-PROCEDURE.md` (backups, maintenance window, functions first, then site, then rules). Prefer `firebase.security-deploy.json` only if Storage rules are ready too; Storage hardened rules still lack the PDF Library rule, so for this change deploy Realtime Database rules only.
5. Rollback: redeploy `firebase-rules.json` (the exact file production runs now). Keep a copy of the fetched production rules beside the backup.
