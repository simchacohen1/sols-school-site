# Live Cloud Functions are deployed only from main

Rule: live Cloud Functions (project `b3-games`) are deployed **only from `main`**, by the
workflow `.github/workflows/deploy-functions-from-main.yml`. Never from a branch, never by an
AI session, never by hand from a worktree. Preview testing uses the staging project only.

## How it works

1. A PR that changes `backend/functions/**` is reviewed, tested on staging and merged.
2. The merge triggers the workflow. It compares `main` with the last commit it deployed
   successfully, works out which functions changed (`scripts/plan-live-functions.cjs`) and
   deploys them one at a time, in the order they are exported in `backend/functions/index.js`.
   The first failure stops the run; the next run starts again from the same point, so
   nothing is skipped.
3. Each function is deployed from an entry file that exports only that function, so no
   unrelated secret is read.

A function is deployed automatically when `index.js` exports it as
`exports.name = require("./module").prop;` (or through a plain `const alias = require("./module")`).
Anything else makes the run fail with a list under "Needs the owner":

- functions written inline in `index.js`, or built by a factory call;
- changes to `package.json` or `package-lock.json`;
- an export removed from `index.js` (a live function would be deleted).

The owner deploys those by hand, then runs the workflow manually with
**acknowledge_manual_changes** ticked so `main` counts as deployed. To redeploy particular
functions from `main`, run it manually and list their names in **functions** (owner only).

## Setup that exists (done 2026-12-02)

- Service account `live-functions-deployer@b3-games.iam.gserviceaccount.com`, with only:
  `roles/cloudfunctions.developer`, the custom role `firebaseDeployConfigReader`,
  `roles/serviceusage.serviceUsageConsumer` (project level), and
  `roles/iam.serviceAccountUser` on two service accounts only: the runtime service account
  `568530046190-compute@developer.gserviceaccount.com` and `b3-games@appspot.gserviceaccount.com`
  (the Firebase CLI refuses to deploy without permission to act as it).
- Workload identity provider `live-functions-from-main` in pool `github-actions-prod`; it accepts
  only this workflow file on `refs/heads/main`.
- Repository variables `LIVE_FUNCTIONS_WIF_PROVIDER` and `LIVE_FUNCTIONS_DEPLOY_SERVICE_ACCOUNT`.
- The Firebase CLI logs in through the credentials file GitHub's login writes (it has no access-token
  variable). `firebase-admin` cannot read that file type, and the functions call
  `admin.initializeApp()` when loaded during deploy, so the generated one-function entry file
  clears `GOOGLE_APPLICATION_CREDENTIALS` for the function code only. In production that variable
  is never set, so this changes nothing there.
- Proven 2026-12-02: a manual run of the workflow deployed `multiplayerGameAction` to live from `main`.
- If a function needs more (for example access to a secret it declares, or another runtime
  service account), the deploy fails with a permission error naming it. Grant exactly that.

## One-time setup (the commands that were run)

The older provider `teacher-class-access` accepts only `deploy-class-access.yml`, so this
workflow needs its own. Run once (needs project owner rights):

```powershell
gcloud iam workload-identity-pools providers create-oidc live-functions-from-main `
  --project=b3-games --location=global --workload-identity-pool=github-actions-prod `
  --issuer-uri=https://token.actions.githubusercontent.com `
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref,attribute.workflow_ref=assertion.workflow_ref" `
  --attribute-condition="assertion.repository == 'simchacohen1/B3-games' && assertion.ref == 'refs/heads/main' && assertion.workflow_ref == 'simchacohen1/B3-games/.github/workflows/deploy-functions-from-main.yml@refs/heads/main'"

gcloud iam service-accounts add-iam-policy-binding github-functions-deployer@b3-games.iam.gserviceaccount.com `
  --project=b3-games --role=roles/iam.workloadIdentityUser `
  --member="principalSet://iam.googleapis.com/projects/568530046190/locations/global/workloadIdentityPools/github-actions-prod/attribute.workflow_ref/simchacohen1/B3-games/.github/workflows/deploy-functions-from-main.yml@refs/heads/main"
```

Then add two repository **variables** (Settings > Secrets and variables > Actions > Variables):

| Variable | Value |
| --- | --- |
| `LIVE_FUNCTIONS_WIF_PROVIDER` | `projects/568530046190/locations/global/workloadIdentityPools/github-actions-prod/providers/live-functions-from-main` |
| `LIVE_FUNCTIONS_DEPLOY_SERVICE_ACCOUNT` | `github-functions-deployer@b3-games.iam.gserviceaccount.com` |

The service account must also be allowed to deploy each function (for example read access to
the secrets that function declares). If a deploy fails with a permission error, grant exactly
that and run the workflow again. Until the variables exist a run that has functions to deploy
fails early with a clear message and deploys nothing.
