# Claude instructions for Fun Torah Tools

Before any changes, **read and comply with [AGENTS.md](AGENTS.md)** at the root
of this repository. It is the single source of truth for AI coordination.

In particular: check GitHub Issues and PRs for active agent claims; claim scope
before editing; use a separate branch/worktree; do not replace current files
with old copies; never push to `main` or deploy Firebase directly; obtain
explicit owner approval for production deployments.

If GitHub issues are unavailable or another agent has overlapping work, stop
rather than guessing. These instructions also apply to Claude Desktop.

## No live changes during school hours
Never merge to `main`, deploy to live, or change live class/teacher/student records during school hours, New York time:
Monday–Thursday 8:45 am – 3:35 pm, Friday 8:45 am – 12:00 pm. Check with PowerShell `Get-Date` (Git Bash plain `date` is UTC,
do not use it). Wait until after school, then go ahead. A merge to `main` triggers live deploys, so it counts. See [AGENTS.md](AGENTS.md).

## No-wipe rules (parallel sessions must not undo each other)
Sessions of the owner and Shmully run in parallel. To stop them undoing each other's work (full text in [AGENTS.md](AGENTS.md)):
1. At session start, check open PRs and active branches for changes to the same files/pages. If another session is on the same page, warn the owner before starting.
2. Open a draft PR as soon as the session starts, so others can see what is in progress.
3. Right before merging: pull the latest `main`, rerun the tests, then merge.
4. Merge conflict: keep both sides. Never drop `main`'s changes. If unsure, stop and tell the owner instead of guessing.
5. Every fix gets a regression test, so a later session cannot silently undo it.
6. Staging is always built from current `main` plus the branch, never the branch alone.

## Live Cloud Functions: only from main, only by the Action
Live Cloud Functions are deployed ONLY from `main`, never from a branch. After a PR that changes `backend/functions` merges, the Action `deploy-functions-from-main.yml` deploys the changed functions automatically, one at a time. Never run a live function deploy yourself (no `firebase deploy` or `gcloud functions deploy` against `b3-games`, and do not dispatch that workflow). If the Action fails or lists changes as needing the owner, tell him. Do not deploy by hand. See [AGENTS.md](AGENTS.md) and `docs/LIVE-FUNCTIONS-DEPLOY.md`.

## Staging Cloud Functions: only from code that includes the latest main
Deploy staging functions only from your own checkout after merging the latest `origin/main`, and only with
`firebase --config firebase.staging.json` (never the live `backend/functions` folder, never the shared main folder).
`scripts/functions-deploy-guard.cjs` refuses anything else; never get around it. See [AGENTS.md](AGENTS.md).

## Worktrees: one per session, cleaned up after merge (disk space rule)
Each copy of B3-games is about 0.5 GB and his C: drive is nearly full. Every coding assistant (Claude, Codex, anyone else) must:
- Every new session must create its own task branch and its own git worktree from current `origin/main` (fetch first) before changing any code. Never edit, commit, or switch branches in the main folder or any other shared checkout.
- When your branch's PR is merged or closed, remove your worktree (`git worktree remove <path>`) and delete the local branch. Check first that nothing is uncommitted or unpushed. Merged: `git branch -d`. Closed without merging: push the branch to GitHub first, then `git branch -d`. Never use `git branch -D` without asking him. Never delete remote branches.
- Never run `npm install` or `npm ci` in a worktree that does not need it (for example when only editing HTML, docs or notes).
- Never delete a worktree you did not create, and never delete one with uncommitted work, without asking him first.
- Standing rule, no need to ask him: once a PR is merged and confirmed live, always delete its staging preview channel (`firebase hosting:channel:delete <channel> --project fun-torah-tools-staging`, your own session's channel only), its worktree and its local branch, then tell him it is done.
- Exception to the `git branch -D` ban: if every commit on the branch is already in `origin/main` (`git cherry origin/main <branch>` shows nothing unmerged), `git branch -D` is fine without asking him. Otherwise keep asking first.
- Worktrees he still needs (never remove): multiplayer-center, ftt-staging-site-368, firebase-cost-audit.

## Nothing may overlap (every page, every window size)
No text, button, link, banner, pop-up, badge or floating control may ever sit on top of other text or controls, at any
window size (laptop, small laptop, Chromebook). Fix collisions with layout, not z-index.
- Floating buttons (Share screen, teacher bar, pills) get their own reserved space and the page leaves room for them,
  so they never cover navigation like "Back to SOLS Tools" or anything else.
- Status messages (private/live, connected, saved, poll ended, warnings) go in the top bar or a small corner tag with
  its own space, never over the work area.
- Notices close on their own within a few seconds or have a clear ✕. Real dialogs only take over when an action is needed.
- `e2e/no-overlap-every-page.spec.ts` loads every teacher and student page at three window sizes and fails on any
  overlap. It must pass before you call a change ready. Deliberate layering is marked `data-overlap-ok="why"`.

## Background waits (every session)
Any background wait or "wait until staging is free" loop must (1) run from inside the repo folder, (2) fail loudly if its
check gets no answer instead of waiting forever, (3) give up after 20 minutes and tell him why, and (4) post a one-line
status every 10 minutes. `scripts/pw-lock.cjs` does this for the Playwright lock. Full rule in [AGENTS.md](AGENTS.md).

## What's new for teachers
Every PR that changes something teachers or boys will notice adds one plain-English line to `shared/whats-new.json` under
the current week (Sunday–Saturday). Internal/tech-only PRs add nothing. Full rule in [AGENTS.md](AGENTS.md).

## Avoid page scrolling (design rule)
Avoid page scrolling. Every page should fit on one screen at 1366x768 where possible: put the most important things on
top, use compact layouts, side-by-side sections, tabs or "More" panels, and let only long lists or tables scroll inside
their own box. Check this in screenshots before asking for review. See [AGENTS.md](AGENTS.md).

## No long lists (design rule)
Never make a teacher or boy scroll a long list: the important information must be visible at a glance. Use tabs,
filters, search, "Show more", or a summary with click-to-open details instead of long lists, and make wide grids fit
without side-scrolling (show what needs attention, with "Show all"). No page scrolling at 1366x768. See [AGENTS.md](AGENTS.md).

## Test it yourself in real browsers before saying it is ready
He often cannot test, so "ready" means you already tested it. For every fix or feature:
- Test it yourself in real browsers (Playwright) on a staging preview of your branch (see AGENTS.md for the preview channel), using only the fictional staging accounts. Never real students, never live.
- Cover both sides: student browsers and a teacher browser, as the feature needs (for example two students plus a teacher for anything multiplayer or lock related).
- Send him screenshots of the key steps (use `SendUserFile`), named so each shows what step it proves.
- If anything fails, fix it, redeploy the preview and test again. Do not report a failing or partly tested change as done; say plainly what was and was not verified.
- Use your OWN temporary fictional test class, never the shared `TEST-ALEF` / `TEST-BEIS`. Create it before the run and delete it after, also when the run fails: `node scripts/staging-test-class.mjs create [--name <slug>] [--student <id>] [--teacher <uid>]` prints the class id (`TEST-<BRANCH>`, staging only); `node scripts/staging-test-class.mjs delete <classId>` removes it and everything it wrote. It refuses the shared fixtures and any class it did not create.
- Keep the browser tests in the repo (`e2e-staging/`, run with `playwright.staging.config.ts`) so they can be rerun later. Reuse the helpers in `e2e-staging/staging-common.ts`. Never commit credentials or screenshots of passcodes.
- For local Playwright debugging, always use the shared install at `D:\GitHub\_pwtools` (install there if it is missing). Never link to, copy, or borrow another worktree's `node_modules`, and do not `npm install` in a worktree just for Playwright.
- Only ask him to test what needs a teacher's judgment: how it looks, teaching content, stroke order and the like. Do not ask him to check whether it works.
- The PR description lists what the browser tests covered and what is left for his judgment.

### Browser tests go to GitHub Actions
Staging browser tests run on GitHub Actions by default, not on his computer, so they do not need the D: drive. They use neither
his computer nor the live site, so they may run during school hours. Local browser tests stay outside school hours.
Start the workflow "Staging browser tests" (or add the label `staging-browser-tests` to the PR, with a `staging-specs:` line in its description) and wait for it:
`gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="x.spec.ts"`,
then `gh run watch`. Leave `preview_url` out: the run then deploys your branch first, otherwise it tests an old build. Full steps in [AGENTS.md](AGENTS.md). Local Playwright is only for quick debugging, still through the lock below.

### Playwright run rules (every session, every assistant)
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
