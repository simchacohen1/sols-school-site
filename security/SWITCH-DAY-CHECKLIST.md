# Switch day: production Realtime Database -> hardened rules

HIGH RISK (student data). Do this only with the owner present, outside school hours.
Status 2026-11-29: index triggers deployed to production, backfill run (498 links, 255 students, 98 in several classes),
`node scripts/hardened-rules-prod-readiness.cjs` says "No data blockers found". The hardened rules are NOT deployed.

## Before
1. Re-run `node scripts/hardened-rules-prod-readiness.cjs` (must say "No data blockers found") and `node scripts/backfill-teacher-student-index.cjs --db https://b3-games-default-rtdb.firebaseio.com/` (dry run: "already up to date").
2. Save the live rules next to the backup: fetch `https://b3-games-default-rtdb.firebaseio.com/.settings/rules.json` (CLI sign-in) and keep a copy. It must equal `firebase-rules.json` on main.
3. Confirm main is the build that is live on the site, and `firebase-rules.hardened.json` on main is what you deploy (no other edits).
4. Follow `security/SECURITY-DEPLOYMENT-PROCEDURE.md` (backups, maintenance window). Deploy **Realtime Database rules only** (`firebase deploy --only database --project b3-games` with the hardened file); Storage rules are not ready.

## Right after the deploy (about 15 minutes, two people if possible: one teacher, one student device)
Teacher (a real class teacher, not the owner; ideally one with two classes):
- Teacher Home: classes load, tools show.
- Posuk Practice teacher: attempts and recordings of own students appear; grading saves.
- Chazara, Shorashim, Rashi Letters, Mishnayos: student lists and progress load.
- Halacha teacher, Gematria teacher, Daily Checklist, Student Report, Activity History: data loads for a student who is also in another class.
- Class Pointer: start a session, save a whiteboard to a folder.
- Weekly Quiz teacher: launch a quiz to the class (pointer `activeLaunchByClass`), see results.
- Class Gallery, Game Show questions, vocabulary bank, Student Rewards teacher page, a private recording playback (these run through functions and could not be tested on staging).
Student (own login, one in two classes):
- Sign in, pick a class, home page loads, points/rewards load.
- Do one Posuk Practice and save; do the Weekly Quiz; open Halacha and Gematria.
- Class Pointer: join a live session.
Owner:
- Owner Admin (teacher list, class picker), Approval Center, student directory, Teacher view of one teacher.
Also: a signed-out browser must get nothing (open a page, check it shows sign-in, not data).
Watch the Firebase console (Realtime Database usage, Functions logs) for a spike in permission_denied.

## Rule of thumb for what is a real problem
- A teacher sees "permission denied" or an empty list for their own students: stop, roll back.
- Owner-only warnings on sign-in (mirror of site settings, legacy membership migration) are expected.

## Roll back (about 2 minutes, safe: no data changes)
1. `firebase deploy --only database --project b3-games` with the saved copy of the old rules (`firebase-rules.json` on main is the same file).
2. Reload a teacher and a student page to confirm.
3. Leave the index and the two triggers in place: nothing reads them under the old rules, and they keep the index current for the next attempt.
Rollback never needs a data restore.
