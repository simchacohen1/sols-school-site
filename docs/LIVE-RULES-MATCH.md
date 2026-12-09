# Main's rules must equal the live rules

`firebase-rules.json` on `main` is the saved copy of the live Realtime Database rules. The workflow **Rules match live**
(`.github/workflows/rules-match-live.yml`) downloads the live rules (read only) and fails if they differ from that file, so
nothing sits merged but not deployed, or deployed but never saved to `main`. It runs when main's rules or the check change,
every day, and on demand (Actions > Rules match live > Run workflow). Locally: `node scripts/rules-live-match-check.cjs`.

A failure means one of two things, and both need a person to look: a rules PR was merged but the owner has not deployed it yet
(deploy it, or revert the merge), or live was changed without saving the new rules to `main` (save them to `main`).

Approved nodes that are in `main` but not deployed yet are listed in `PENDING_NOT_LIVE` in
`scripts/rules-live-match-check.cjs`. The check fails if a listed node is live or gone, so the list cannot go stale.

## The pull-request rule for rules PRs
A HIGH RISK rules PR changes `firebase-rules.json` before the owner deploys. Until the deploy, this check is expected to fail
on `main`. Keep such PRs open (not merged) until deployed, as now, or add the node to `PENDING_NOT_LIVE` in the same PR.

## One-time setup (owner, once)
The check needs a **read-only** Google identity. It must not be the deploy identity. Nothing here is secret: the two values are
repository variables, not secrets, and the workflow gets only a short-lived token.

1. Create a service account that can only read the database settings:
   `gcloud iam service-accounts create live-rules-read --project b3-games`
   `gcloud projects add-iam-policy-binding b3-games --member "serviceAccount:live-rules-read@b3-games.iam.gserviceaccount.com" --role roles/firebasedatabase.viewer`
2. Let this repository's `main` and scheduled runs use it through Workload Identity Federation (the same pool as the live
   functions deploy can be reused, with a new provider or the existing one):
   `gcloud iam service-accounts add-iam-policy-binding live-rules-read@b3-games.iam.gserviceaccount.com --project b3-games --role roles/iam.workloadIdentityUser --member "principalSet://iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/<POOL>/attribute.repository/simchacohen1/B3-games"`
3. In GitHub (Settings > Secrets and variables > Actions > Variables) add:
   `LIVE_RULES_READ_WIF_PROVIDER` = `projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/<POOL>/providers/<PROVIDER>`
   `LIVE_RULES_READ_SERVICE_ACCOUNT` = `live-rules-read@b3-games.iam.gserviceaccount.com`
4. Run the workflow once by hand. Until the two variables are set it fails with "NOT VERIFIED", on purpose. The roles in step 1 are the usual read-only ones but were not tested here: if the first run says HTTP 401/403, add the project role that lets a viewer read Realtime Database settings and run it again.
