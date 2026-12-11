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


---

## Update 2026-12-02 (night): second sweep. NOT deployed; hardened rules are still not safe to switch

Run: all four roles on a staging preview, staging on the hardened rules, then the same sweep with staging on the live-based rules, and the denied paths compared. Live data prerequisites are done (readiness check: no blockers; index triggers deployed; all 252 teacher-student links present).

### Found, and fixed in `firebase-rules.hardened.json` (inert until deployed; emulator tests added)
| Who | What broke | Fix |
|---|---|---|
| Weekly Quiz teacher + boys | The ET/WT (top-level) `b3Quiz` nodes lost the list reads and launch-level deletes the teacher page uses, the boy's own personal quiz pointer, assignment and practice save; "Give quiz" failed (no `studentAssignments`). Per-class nodes lost owner/admin access | The whole `b3Quiz` subtree now equals the live rules exactly, so behaviour is identical to live |
| Owner | Quiz history (`b3Quiz/classes/<id>/responses`) not readable | Covered by the b3Quiz parity above |
| Owner Admin | Workspace `schools` list and `students` directory not readable/writable | Owner/admin read+write on those two nodes (new emulator test) |
| Shorashim Match leaderboard (ET/WT boys) | Page listened to the whole shared leaderboard node, which hardened closes | Page change only (`shorashim/app.js`): boys read the class leaderboard path; existing bests copied across once. Works under both rule sets |

Rashi Letters: no live page reads `rashiLetters/matchRooms` any more (only a stale snapshot folder does), so that old blocker no longer applies.

### Still open (why it was not deployed)
The sweep only loads pages. It does not exercise writes, and the production classes ET/WT use different paths from the staging test classes. A whole-tree comparison of live vs hardened (role by role) still shows hardened dropping access that live gives, for example:
- Owner/admin **writes** on `b3Games/students/<id>` and `/memberships`, `b3Games/teachers`, `b3Games/admins`, `b3Games/workspaces/<ws>` (Owner Admin may rely on them; the sweep never tried).
- Teacher/admin on the Multiplayer Center lobby/room paths (boys keep access).
- Teacher writes on Posuk Practice and Rashi Letters settings (now owner/admin only).
- Owner/admin reads on `posukPractice/submissions` and `reviews`.
- Game Show teacher page for a teacher with no class (class-scoped question library).
- Owner sign-in "mirror"/"migrate" writes (documented harmless).
Each needs a browser test of the actual action (add student, add teacher, give quiz, answer, results, Game Show start, Multiplayer start) under the hardened rules on staging before switching.

### Test status
18-21 staging suite failures exist on current main with or without the hardened rules: stale expectations in the Multiplayer Center and Homework specs, and a staging fixture (the principal's staging record lists TEST-ALEF). Zero permission-denied errors appear in the suite. To be fixed separately.

---

## Update 2026-12-02 (after midnight): write actions tested under the hardened rules

Staging was brought up to current main (merged into this branch) and ran the hardened rules during the tests. It was put back on the live-based rules afterwards.

### Browser tests (real signed-in sessions, staging preview, hardened rules)
| Flow | Result |
|---|---|
| Weekly Quiz, B3's own top-level class WT (`b3Quiz/...`, the ET/WT paths): owner gives a quiz, a boy in class WT opens it, answers 3 questions, finishes; owner sees the live grid and the 67% result; the boy reads his own assignment and saves a practice attempt, and cannot read other boys' assignments | **5/5 pass, 0 permission-denied** (`e2e-staging/weekly-quiz-legacy-class.spec.ts`; same 5/5 on the live-based rules) |
| Weekly Quiz per class (`b3Quiz/classes/<id>`): teacher gives quiz, two boys answer, live marks, pending answer, finish | 4/6 pass, same 4/6 on the live-based rules; the failure is the page itself (below) |
| Full staging suite | **21 failures under hardened, 25 under the live-based rules. Every hardened failure also fails on the live-based rules; the 4 extra live-based failures are the privacy tests (student/teacher cannot read another class, anonymous cannot read), which hardened passes. 0 permission-denied errors in both runs.** |

Note: only the owner can open the top-level (ET/WT) Weekly Quiz teacher page; other teachers are sent to their own class page. That is why the ET/WT test signs in as the owner.

### Rules compared path by path (same sign-in, live rules vs hardened, 110 probes)
Run in the emulator with the paths the pages really write. Everything the pages use still works. What hardened refuses that live allows, and why it does not matter today:
- Owner/admin write anywhere under `workspaces/<ws>` and read of all `posukPractice/submissions` and `reviews` as one node: no page does either (the pages read per student).
- Teacher global Posuk limits and `rashiLetters/settings`: the Rashi "close practice" switch only exists for the owner in the page; a class teacher's per-class Posuk limit still works.
- Teacher whole-student-record and memberships read: only backend code does this (with its own access).
- **Delegated admins (accounts under `b3Games/admins` other than the owner) lose** `teacherInvites`, `workspaces/<ws>/teachers/<uid>/classIds`, `b3Games/teachers` and `siteSettings` writes. If such accounts exist, Owner Admin actions that add teachers would fail for them. Not checked on live (I may not read live data); owner to confirm there are none, or add those rules before switching.
- Game Show: boys buzz through a server action, so the hardened refusal of direct score writes does not matter.

### Found, not caused by the rules
"End quiz" on the Weekly Quiz control panel throws after saving the ended quiz (`stopLaunch` reads `liveLaunch` after its own listener cleared it), so the class's active-quiz pointer is not removed. Same on the live-based rules and on main. Separate fix.

## Rebuild 2026-12-08 (on today's live rules)

The first hardened file was a stale copy of the rules and would have rolled back later live changes. It was rebuilt from a fresh read-only download of the live rules (`security/live-rules-2026-12-08.json`) plus the rules additions of the open PRs #1227, #1253, #1255 and #1266 and `teacherAddons`. `/shorashimPath` and `/shorashimPictures` are on the additive-check approved list.

### What changes for people (plain words)
- Signed-out visitors can read nothing private. Only two public reads remain: site settings and the Student Rewards "website enabled" switch.
- Owner and admins keep full access, same as live (Student Rewards, usage log, meta, siteSettings, admins, teachers, classes, schools, students).
- A teacher can read and write only his own classes' data and his own boys' Posuk Practice / Shorashim data.
- A boy can read and write only his own data.
- Lost by teachers: the global Posuk Practice switches and the Rashi toggle (except ET/WT teachers keep the practice limit), and anything about other teachers' classes.
- Student Rewards direct browser writes are server-only (the owner/admin exception stays).

### Delegated admins
Live has exactly one record under `b3Games/admins`: the owner. Nobody else can lose access.

### Re-sync after another rules PR goes live
Download the live rules read-only, then `node scripts/hardened-rules-resync.cjs <live-now.json> --write`. It does a 3-way merge (base = the 2026-12-08 live snapshot). Conflicts keep the hardened side and exit 3. Then rerun the rules tests.

### Tools
`scripts/rules-role-matrix.cjs` compares live and hardened rules role by role in the emulator. `e2e-staging/hardened-rules-write-actions.spec.ts` runs real write probes as boy, teacher, owner and signed-out.

## Re-sync 2026-12-09 (after #1264 and classActivityProgress went live) and browser proof
- Re-synced on a fresh read-only download of the live rules. Live now carries: #1264 (anonymous reads closed to signed-in, arcade, usage log), classActivityProgress, and two public one-switch reads (`shorashimLearning/.../studentSiteOpen`). The hardened file keeps live's two switches public and keeps its own stricter closing of the other public reads.
- Added the open-PR nodes that were missing: #1276 `teacherHomeLayout` (own uid only) and #1227 `shorashimPath/.../skips/$style`. Restored live's Multiplayer "teacher's own hand" read (the rebuild had dropped it).
- Teachers keep the Posuk Practice / Rashi lock and "Open up to here" controls (#1231) for their own classes: roster, boy names, lock state and the per-class practice window writes (emulator tests). The Rashi global "close practice for students" switch is owner/admin only (the page shows it only to admins). The lock / open buttons themselves go through the server function, which the rules do not gate.
- Staging browser proof (GitHub workflow, hardened rules on staging, then staging put back exactly as it was): `hardened-rules-write-actions.spec.ts` 111/111 probes as expected (boy, class teacher incl. lock-control reads, owner, signed-out). Same run: Quiz Center, Weekly Quiz marks, Shorashim, Chayus, Prize Store (boy buy + cancel), Multiplayer lock, Posuk one-recording send all pass.
- 16 other spec results failed in that run. The same 16 fail identically on staging's normal rules (rerun without the swap), so the hardened rules did not cause them. Five specs fail only because the CI cannot create its own temp class (`gcloud auth application-default print-access-token` fails), which includes the Posuk and Rashi unlock-button page specs, so those two page flows were not browser-tested here; their reads and writes are covered by the emulator tests and the write-probe spec.
