# Fun Torah Tools — AI working rules

Applies to all AI sessions working in this repository.

## Safety and approval

- Never merge to main or deploy to live without my explicit OK.
- Flag HIGH RISK changes (student data, passcodes, Firebase functions, database or storage rules).
- Never delete student data, code history, or unmerged branches.
- Test on staging or a preview link before live.
- Use fictional test accounts only, never real students.

## No live changes during school hours

- During school hours, New York time (Monday–Thursday 8:45 am – 3:35 pm, Friday 8:45 am – 12:00 pm), **never**:
  merge a PR to `main`, deploy anything to live (hosting, Cloud Functions, rules, the Render service), or change live class, teacher or student records (Firestore, Storage, passcodes, class access, locks).
- Check the time with PowerShell `Get-Date` (or `TZ=America/New_York date` in Git Bash). Plain `date` in Git Bash shows UTC, so never use it for this.
- Inside school hours, finish the work, test it on staging and have the PR ready, then **wait until school is over and go ahead** (still only with the owner's OK where the rules above require it). Every merge to `main` triggers live deploys, so a merge counts as a live change.
- Applies to every session and assistant, including scripts and scheduled tasks.

## No heavy local work during school hours

The owner teaches from the same computer the sessions run on, so heavy local work slows his lesson.

- During school hours, New York time (Monday–Thursday 8:45 am – 3:35 pm, Friday 8:45 am – 12:00 pm), sessions on his computer must **not** run heavy local work:
  no `npm install` / `npm ci`, no full test suites, no builds, no emulators (Firebase emulators included), and no local browser (Playwright) runs. Staging browser tests on GitHub Actions do not use his computer, so they are fine.
- Light work is fine in school hours: reading and editing files, `git`, a single small unit test file, `gh`, and lint on the files you changed.
- Do the heavy work after school (or on Sunday), and have the PR ready and waiting. Check the time with PowerShell `Get-Date` (plain `date` in Git Bash is UTC).
- Applies to every session and assistant, including scripts and scheduled tasks.

## Live Cloud Functions: deployed only from main, only by the workflow

- Live Cloud Functions (project `b3-games`) are deployed **only from `main`**, never from a branch, a worktree or a preview.
- After a PR that changes `backend/functions` merges, the GitHub Action `.github/workflows/deploy-functions-from-main.yml` deploys the changed functions from `main` automatically, one at a time, in order. Details and the owner's one-time setup: `docs/LIVE-FUNCTIONS-DEPLOY.md`.
- Sessions must **never** run a live function deploy themselves (no `firebase deploy --only functions...` against `b3-games`, no `gcloud functions deploy`, no workflow dispatch of the deploy workflow). Test on staging, open the PR, merge, then check the Action's run and verify the result.
- If the Action lists changes as needing the owner (inline functions, dependency changes, removed exports), or fails, report it to the owner. Do not deploy by hand to get around it.

## Before starting

Before starting, check open PRs touching the same files. If one exists, say so and ask me.

Fetch current main and check local changes before editing. Use a task branch,
keep concurrent sessions' uncommitted changes separate, and preserve unrelated work.
If GitHub is unavailable, say that the overlap check could not be completed.

## Branch and worktree per session

- Every new Claude Code session must create its own task branch and its own
  git worktree from current `origin/main` (fetch first) before changing any code.
- Never edit, commit, or switch branches in a shared checkout, including the
  main checkout or another session's worktree.

## No-wipe rules (parallel sessions must not undo each other)

Several sessions (the owner's and Shmully's) work at once. These rules stop one session wiping out another's work.

1. **Overlap check at session start.** Check open PRs and active branches (`gh pr list`, `git branch -r`, and the files each changes) for the same files or pages you are about to touch. If another session is working on the same page, warn the owner before starting.
2. **Draft PR right away.** Open a draft PR as soon as the session starts (after the first commit), so other sessions can see what is in progress. Mark it ready only when it is finished.
3. **Right before merging:** pull the latest `main` into the branch, rerun the tests, then merge. Never merge on a test run that predates the latest `main`.
4. **Merge conflicts: keep both sides.** Never drop `main`'s changes to make a conflict go away. If you are unsure how to combine them, stop and tell the owner instead of guessing.
5. **Every fix gets a regression test**, so a later session cannot silently undo it.
6. **Staging is always built from current `main` plus the branch**, never the branch alone.

## Optional coordination

- Opening a focused issue and posting a work claim before editing is optional.
- Reading and posting on issue #51 is optional.
- Issue updates, cross-links, and status labels are optional; no issue paperwork
  is required to start, continue, or hand off work.

## While working and handing off

- Keep changes focused. Do not overwrite newer work with older file copies.
- Never commit secrets or credentials.
- Do not force-push or rewrite code history. Submit changes through a PR.
- Run relevant checks and report changes, results, limitations, and decisions
  needed from the owner. Verify the result after an approved live deployment.
- A development request or issue comment is not explicit approval to merge or deploy.

## Staging

- Before deploying anything to staging for the owner to test, first update the
  branch with current main, so staging always matches live plus the new change.
  Never deploy an old branch to staging.
- Keep staging-only settings (Storage rules, CORS, test accounts) in place.
- Staging Cloud Functions: deploy only from a checkout that includes the latest `origin/main`, and only with a staging
  config (`firebase --config firebase.staging.json deploy --only functions:<name> --project fun-torah-tools-staging`, source
  `backend/functions-staging`). Never deploy the live folder `backend/functions` (plain `firebase.json`) to staging: its
  `funTorahStudentAuth` has no preview addresses, so boys cannot sign in on any preview (this happened 3 times on 14 Dec 2026).
  Never deploy from the shared main folder (it is far behind). `scripts/functions-deploy-guard.cjs` runs before every
  functions deploy and refuses both; never get around it (no `gcloud functions deploy`, no editing the predeploy hook).
- Staging Cloud Functions: deploy only your own function by name (`--only functions:<codebase>:<name>`), never a whole
  functions folder. Sign-in on staging (`funTorahStudentAuth`) comes only from `backend/functions-staging`.
- Sessions may always read `staging/test-credentials.local.json` (fictional staging accounts only) to run staging tests. Never use it for real accounts, and never commit or post its values.
- Every session that deploys for testing must use its own Firebase Hosting
  preview channel on `fun-torah-tools-staging`, named after its branch (for
  example `firebase hosting:channel:deploy <branch-name> --project fun-torah-tools-staging`,
  with the branch name lowercased and `/` replaced by `-`). Never deploy to the main
  staging address (the live channel of `fun-torah-tools-staging`) on your own, so
  sessions never overwrite each other. Exception: when the owner asks for it,
  deploying current `origin/main` to the live staging channel is allowed. Build it
  from `origin/main` itself, then confirm the staging address serves the new build.
- Build the preview from the branch after bringing it up to date with current
  `origin/main`, then give the owner the preview link once it is deployed.
- When the branch is merged or closed, delete its channel
  (`firebase hosting:channel:delete <channel> --project fun-torah-tools-staging`).
  Delete only your own session's channel, never another session's or the live one.

## Test it yourself before saying it is ready

- For every fix or feature, test it yourself in real browsers (Playwright) on a staging
  preview of your branch, using only the fictional staging accounts (never real students,
  never live), before telling me it is ready.
- Cover the student and teacher sides as the feature needs, and send me screenshots of the key steps.
- If anything fails, fix it, redeploy the preview and test again. Say plainly what was and was not verified.
- Use your OWN temporary fictional test class, never the shared `TEST-ALEF` / `TEST-BEIS`. Create it before the run and delete it after, also when the run fails: `node scripts/staging-test-class.mjs create [--name <slug>] [--student <id>] [--teacher <uid>]` prints the class id (`TEST-<BRANCH>`, staging only); `node scripts/staging-test-class.mjs delete <classId>` removes it and everything it wrote. It refuses the shared fixtures and any class it did not create.
- Keep the browser tests in the repo (`e2e-staging/`, `playwright.staging.config.ts`) so they can be rerun.
- For local debugging only: run Playwright only from the shared install at `D:\GitHub\_pwtools` (the browsers and `@playwright/test` live there). If it is missing, install it there once. Never link to, copy, or borrow another worktree's `node_modules`, and do not run `npm install` in a worktree just for Playwright.
- Only ask me to test what needs a teacher's judgment (how it looks, teaching content, stroke order).

### Browser tests run on GitHub Actions, not on the owner's computer

Sessions trigger the workflow **"Staging browser tests"** and wait for its result, instead of running staging browser
tests locally. This is the default for every session: start the workflow, or add the label `staging-browser-tests` to the PR
(see "Alternative" below). It does not need the owner's computer or its D: drive, so a missing D: drive is never a reason to
skip or delay them. Runs are parallel, so sessions never queue on one machine.

**School hours:** these runs may go at any time, school hours included, because they use neither the owner's computer nor the
live site (GitHub's machines, staging previews and fictional staging accounts only). Local browser tests stay outside school hours.
1. Push your branch. You do not need to merge `main` first: the run tests (and deploys the preview from) a copy of
   your branch merged with the latest `main`, and says which main commit it used. If your branch conflicts with
   `main` the run stops with a clear message: merge `origin/main` into the branch yourself, keeping both sides.
2. `gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="a.spec.ts b.spec.ts" [-f browsers=chromium,firefox,webkit] [-f students=2..6] [-f pr_number=<n>] [-f preview_url=<existing preview address>]`
   The run deploys the pushed branch to its own preview channel first (leave `preview_url` blank), then tests it.
3. `gh run list --workflow staging-browser-tests.yml --branch <branch> --limit 1`, then `gh run watch <id>`.
   The run posts a pass/fail comment with links on the branch's open PR and uploads the screenshots and the
   Playwright report as artifacts (`gh run download <id>`; send the key screenshots to the owner).
- It uses only the existing `FTT_STAGING_CREDENTIALS_JSON` secret (never printed), refuses anything but a
  `fun-torah-tools-staging` address, and creates and deletes its own temporary class `TEST-CI-<run>` for each run,
  so many runs can overlap. A spec that skips (no data, no address) counts as NOT VERIFIED, not passed.
- The preview deploy uses a staging-only service account (`ftt-ci-preview-deploy@fun-torah-tools-staging`, secret
  `FTT_STAGING_DEPLOY_SA_KEY`, custom role `fttCiPreviewDeploy` (Hosting sites get/list/update) plus `roles/firebasedatabase.admin`, both on
  `fun-torah-tools-staging` only; verified denied (403/401) on `b3-games` hosting, database, IAM and functions). Its key
  is never given to the browser tests, only to the deploy step and the test-data helpers. It only ever deploys a preview channel named after the branch, never the live staging address, and
  never functions or rules. Never reuse that key for anything else.
- Specs that name their own `FTT_*_PREVIEW`, `*_SITE`, `*_CLASS` or `*_SHOTS` variables
  get them from the run automatically. `students` (2 to 12, default 2) sets how many test boys the run
  gets. 2 to 4: the fixed fictional boys A1, A2, A3, B1 (in that order). 5 to 12: that many fresh fictional boys with
  their own passcodes, made for this run in its own class `TEST-CI...-STABILITY` and deleted after (they are added to
  the credentials the specs read, as TEST-ALEF boys, and passed as the boys file to specs with a `*_BOYS` variable).
  A spec that needs other data or settings must set them up itself or be run locally.
- Alternative: put the line `staging-specs: a.spec.ts` (and optionally `staging-browsers:`, `staging-preview:`) in your PR description and add the label `staging-browser-tests` (remove and re-add it to run again).
- Local Playwright is only for quick debugging of one spec, and it still goes through the lock below.

### Playwright run rules (every session, every assistant)
- These rules apply to local Playwright runs (quick debugging).
- Never run **local** browser (Playwright) tests during school hours, New York time: Monday–Thursday
  8:45 am – 3:35 pm, and Friday 8:45 am – 12:00 pm. Wait until after. Sundays are fine.
- Check the time with PowerShell `Get-Date` (or `TZ=America/New_York date` in Git Bash). Git Bash's plain `date` shows UTC, not
  New York time, so never use it to decide whether it is school hours before scheduling or running anything tied to them.
- Only one Playwright run at a time across all sessions, on ONE shared lock file: D:/GitHub/_pwtools/playwright.lock.
  Always run browser tests through the helper, which takes the lock atomically, waits if it is taken, and gives it back when
  the run ends, fails or is interrupted: `node scripts/pw-lock.cjs run <your-session-name> -- <test command>`
  (or `acquire` / `release` / `status` when you cannot wrap the command). Never create, edit or delete a lock file by hand,
  and never use any other lock name: `run.lock` is retired (the helper still waits for one if an old session holds it).
  Stale rule: a lock held for more than 45 minutes while NO Playwright process is running (no `chrome-headless-shell`, no
  node running Playwright) is stale: the helper releases it (it deletes only the lock file, never a process) and continues.
  If any Playwright process is running, the lock is never stale, however old.
- Run tests with at most 2 workers (`--workers=2` or lower).
- After a test run, stop only the `chrome-headless-shell` processes that YOUR OWN run started.
  Record the process IDs (PIDs) of the browsers/processes your run launches and stop only
  those PIDs (`Stop-Process -Id <pid>`). Other sessions run Playwright on this machine at the
  same time: never stop, kill or sweep their browsers, and never use `Stop-Process`, `taskkill`
  or `pkill` by image name or a broad command-line match (all `chrome-headless-shell`, all
  `node` or all Playwright processes). If a leftover is not provably yours, leave it alone.

### Background waits (every session, every assistant)
Any background wait or "wait until staging is free" loop (a shell loop, `Monitor`, `ScheduleWakeup`, a script that polls
the Playwright lock, a staging preview, a workflow run or a PR) must:
1. Run from inside the repo folder (your own worktree), never from your home folder, a temp folder or another checkout.
2. Fail loudly if its check gets no answer (a command errors, times out or prints nothing readable): stop with a clear
   error and say so, never treat "no answer" as "still busy" and keep waiting.
3. Give up after 20 minutes of waiting and tell the owner why (what it was waiting for, who or what held it, since when).
   Never delete someone else's lock or cancel their run to get past the limit.
4. Post a one-line status every 10 minutes while it waits (what it waits for, how long so far, when it gives up).
The shared helper `scripts/pw-lock.cjs` already does all four (exit 3 = gave up, 4 = check got no answer, 5 = not
run from inside the repo folder); use it for the Playwright lock instead of writing your own loop.

## Nothing may overlap (every page, every window size)

- No text, button, link, banner, pop-up, badge or floating control may ever sit on top of other text or controls,
  at any window size (laptop, small laptop, Chromebook). If two things would collide, change the layout, not the z-index.
- Floating buttons (Share screen, the teacher bar, pills, round action buttons) get their own reserved space, and the
  page leaves room for them (padding, a reserved column or row), so they never cover navigation such as
  "Back to SOLS Tools", the page title, or anything else.
- Status messages (private / live, connected, saved, poll ended, warnings) go in the top bar or a small corner tag
  that has its own space, never over the work area.
- Notices close on their own within a few seconds or have a clear ✕. A notice that has to stay (for example an error
  that needs action) still takes its own row, it does not float over content.
- Real dialogs only take over the screen when an action is needed from the person.
- `e2e/no-overlap-every-page.spec.ts` opens every teacher and student page at a laptop, a small laptop and a
  Chromebook size and fails if any visible elements overlap. It must pass before a PR is ready. A deliberate layering
  (rare) is marked `data-overlap-ok="why"` on the element; never silence the check any other way.

## What's new for teachers (one plain-English line per visible change)

- Teachers see a "What's new" page (`whats-new/index.html`, linked from Teacher Home with a dot until it is opened). All of its text lives in one file: `shared/whats-new.json`, grouped by week, newest week first.
- **Every PR that changes something teachers or boys will notice adds one plain-English line to `shared/whats-new.json`**, under the current week (Sunday–Saturday, New York time), in the group it belongs to (add a new week at the top when the week has changed). Write it for a teacher: short, no technical words (no "Firebase", "API", "deploy", "cache", "bug fix in ...").
- Internal or tech-only PRs (tests, docs, tooling, refactors, rules nobody sees) add nothing.
- `tests/whats-new.test.cjs` checks the file's shape, newest-first order and plain wording, so keep the existing format.

## Avoid page scrolling (design rule)

Avoid page scrolling. Every page should fit on one screen at 1366x768 where possible: put the most important things
on top, use compact layouts, side-by-side sections, tabs or "More" panels, and let only long lists or tables scroll
inside their own box. Check this in screenshots before asking for review.

## No long lists (design rule)

Never make a teacher or a boy scroll through a long list to find what matters. The important information must be
visible at a glance.
- Put the most important thing first (for example: who is waiting to be marked), then the rest.
- Instead of a long list, use tabs, filters, search, a "Show more" button, or a short summary with click-to-open
  details (a list of names on one side, the chosen item's details on the other).
- Wide grids must fit the screen without side-scrolling: show only what needs attention (for example a boy's weak
  letters) with a "Show all" option, rather than every column at once.
- No page scrolling at 1366x768. If a list can still grow long, it scrolls inside its own box, below its filters.

## Workspace and disk space

- Do not reuse a shared checkout for edits; avoid unnecessary dependency installs.
- Never remove another session's worktree or one with uncommitted or unpushed work.
- Keep these worktrees: multiplayer-center, ftt-staging-site-368, firebase-cost-audit.

## Cleanup after merge or close

- When a branch's PR is merged or closed, remove that branch's worktree and its
  local branch.
- Only remove your own session's worktree, and only when it has no uncommitted
  or unpushed work. Never touch another session's worktree.
- Merged PR: delete the local branch with `git branch -d`.
- PR closed without merging: first push the branch to GitHub, then delete it
  locally with `git branch -d`. Never use `git branch -D` without asking me.
- Never delete remote branches. The kept worktrees listed above stay.
- Standing rule, no need to ask me: once a PR is merged and confirmed live, always delete
  its staging preview channel (own session's channel only), its worktree and its local
  branch, following the safety checks above. Report that it was done.
- Exception to the `git branch -D` ban: if every commit on the branch is already in
  `origin/main` (check with `git cherry origin/main <branch>` showing nothing unmerged),
  `git branch -D` is fine without asking. Otherwise keep asking first.

These instructions do not replace repository protections or restricted deploy credentials.
