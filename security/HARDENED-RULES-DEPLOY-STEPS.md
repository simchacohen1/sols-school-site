# Deploying the hardened Realtime Database rules (owner only)

Only the owner runs these steps. They change the live Realtime Database **rules only**: no functions, no Storage rules, no
site pages, and no data. Run them outside school hours (Friday after 12:00 pm New York time). Run each block in PowerShell from
the PR #1133 worktree, which has the branch checked out, and stop at the first step that does not say what it should.

## 1. Make a fresh live backup (data and rules)

```powershell
$B = "D:\Backups\b3-games\$(Get-Date -Format yyyy-MM-dd_HHmm)-before-hardened-rules"
New-Item -ItemType Directory -Force $B | Out-Null
firebase projects:list | Out-Null   # renews the Firebase sign-in token
firebase database:get / --project b3-games --output "$B\rtdb-full.json"
node -e "const t=require(require('os').homedir()+'/.config/configstore/firebase-tools.json').tokens.access_token;fetch('https://b3-games-default-rtdb.firebaseio.com/.settings/rules.json',{headers:{Authorization:'Bearer '+t}}).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.text()}).then(s=>require('fs').writeFileSync(process.argv[1],s))" "$B\live-rules-before.json"
Get-ChildItem $B | Select-Object Name, Length
Get-FileHash "$B\*.json" -Algorithm SHA256
node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));console.log('backup parses OK')" "$B\rtdb-full.json"
```

You should see two files that are not tiny, and "backup parses OK". The backup folder is on D: and outside the repo. Never
commit it, because it holds student data.

## 2. Check that live has not changed since the hardened file was built

```powershell
node scripts/hardened-rules-resync.cjs "$B\live-rules-before.json"
```

It must say **"Live has not changed since the snapshot: nothing to carry over."** If it lists changed rules or conflicts,
stop: another rules change went live after this branch was prepared, so it has to be carried in and tested again first.

## 3. Check the data the new rules rely on

```powershell
node scripts/hardened-rules-prod-readiness.cjs
```

This reads counts only and writes nothing. It must end with **"No data blockers found"**. The teacher-to-boy index has to be
complete; if links are missing, stop.

## 4. Deploy the hardened rules (Realtime Database only)

```powershell
firebase deploy --only database --project b3-games --config firebase.security-deploy.json
```

`firebase.security-deploy.json` points the database rules at `firebase-rules.hardened.json`. `--only database` keeps it from
touching functions or Storage.

## 5. Check right away (about 5 minutes)

```powershell
node -e "const t=require(require('os').homedir()+'/.config/configstore/firebase-tools.json').tokens.access_token;fetch('https://b3-games-default-rtdb.firebaseio.com/.settings/rules.json',{headers:{Authorization:'Bearer '+t}}).then(r=>r.json()).then(live=>{const want=JSON.parse(require('fs').readFileSync('firebase-rules.hardened.json','utf8'));console.log(JSON.stringify(live)===JSON.stringify(want)?'LIVE = hardened file':'LIVE DIFFERS')})"
```

Then by hand:

- Signed out, open a teacher page: it asks you to sign in and shows no class data.
- As the owner: Teacher Home, Owner Admin, the Approval Center, the Prize Store page and the usage report all load.
- As a teacher (or ask one): his class's Posuk Practice, including the Chazara tab and the lock and "Open up to here" buttons,
  Class Pointer, and Weekly Quiz.
- As a boy: sign in, open the Arcade and one Posuk Practice posuk.

## 6. If anything breaks: put the old rules back (about 1 minute)

```powershell
'{ "database": { "rules": "live-rules-before.json" } }' | Set-Content "$B\firebase.json"
firebase deploy --only database --project b3-games --config "$B\firebase.json"
```

This redeploys exactly the rules captured in step 1. It changes no data. Restore data from `rtdb-full.json` only if data was
actually lost, and that is a separate decision.

## 7. After the switch has held

Live then differs from `firebase-rules.json` on `main`, so the daily "Rules match live" check fails until `main` is updated.
The fix is to make `firebase-rules.json` equal to `firebase-rules.hardened.json` in PR #1133 and then merge it. Claude can
prepare that commit once you confirm the switch is live.
