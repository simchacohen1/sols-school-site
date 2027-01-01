# The mivtza: one approved activity for the approved classes, one report (issue #1683)

It is an ordinary Class Activity: normal locks, normal Teacher approval, no points. This adds one page, **Mivtza: all classes**, for one account:
1. Upload the approved file once, to every approved class or to none.
2. Afterwards, a read-only report: approved, waiting and sent back for each class, the school total, each class's acts, and a spreadsheet file.

## The grant (live database, server only)
`teacherAddons/campaign` = `{uid, schoolId, classes: {<class id>: true}, sha256}`: who, which school, exactly which classes, exactly which file.
Missing or odd = nobody. No browser can read or write it. The server also checks at that moment that each class is in use, in that school, in B2–B6 and not a test class.
If one is not, nothing is uploaded and the page names it.

It opens nothing else: not another activity of the same account, no other class, and no approvals, answers or saved work. Only a class's own staff approve.
It is separate from `CLASS_ACTIVITIES_OWNER_EMAIL`, which is much wider and stays unset. Teachers' own uploads and their limit of 20 are unchanged.

## The activity
- Only one can ever be made. Its id is reserved first (`teacherAddons/campaignActivity`) and the server never gives it up.
  - Everything, with the mark `done`, is saved in one all-or-nothing write. If the answer to that write is lost, the server looks: if it is all there, the upload worked.
  - That save is sent at most once, ever (`sent`). If it cannot tell, it says so and never sends it again, so a save that arrives late can not show a hidden mivtza again or put back a class that was taken off.
    If it never arrives, the site owner checks that `owners/<id>`, `profile/<id>` and `state/<id>` are empty and removes `teacherAddons/campaignActivity`. A try that stopped before the save can be repeated after 5 minutes.
  - "All there" means exactly the granted classes, school, file and account, in every record.
  - A reservation or record that does not match the grant is never overwritten. The site owner has to look at it by hand.
- Nobody can delete it, replace its file or reset its saved work, so the report stays whole. Hide and Archive work.
- Only this account can take a class off it, or put back an approved class. `teacherAddons/campaignHistory` keeps every class it was given to, so its acts stay in the report.

## The boys' side: each act once a day, and two totals
Only for a mivtza file that carries its list of acts: `<script type="application/json" id="mivtza-acts">["Helped a neighbor", ...]</script>` (1 to 40 acts, 60 characters each). The list is read from the approved file at the upload, so the fingerprint covers it. A broken list is refused. Without a list nothing in this part applies, and no other activity has it.
- **Once a day, checked by the server:** an act's id is its day and its place in the list (`20270104-07`, or `20270104-other`). The same boy, act and day is always one record, whatever the page does. Id, day and words must fit each other, and a boy in two classes cannot send the same act in the second one.
- **Days:** a boy's own day where he lives. Accepted: today and two days back, anywhere on earth, so the server allows up to a day more than the page shows. A sent-back act can be corrected later.
- **Other:** 5 to 200 characters, once a day.
- **Undo** (`approvalUndo`, page message `sols-approval-undo {requestId, id}`, answer `sols-approval-result {ok, undone: true}`): his own act, never answered by a teacher, within 24 hours. The page offers it until the end of that day.
- **Totals:** `sols-approval-state` gets `mivtza: {mine, classTotal, elsewhere, now}`. `mine` = his approved acts in all his classes, each once. `classTotal` = the approved acts of this class, one number. `elsewhere` = his own acts in his other class. Nothing about another boy or class. The class is read at most once a minute per running copy, so its number can be a minute late.
- 1000 acts a boy, not 200. The 10-minute question is off for every act and Other (owner's decision, 31 Dec 2026). To turn it on for an act, put its exact words (or `Other`) in the file's own `<script type="application/json" id="mivtza-ten-minutes">[]</script>`. That makes a new file, so it needs the upload's fingerprint again; the server code stays the same. The answer is the boy's own word, and his teacher sees "10+ minutes" beside the act.

## How it counts
- Only an act a rebbi approved counts as approved. Taking an approval back takes it off.
- The same boy and act id in two classes is one act in the school total.
- Same boy, day and words under different act ids: shown as a possible repeat, still counted.
- A class that could not be read says so. It is never 0, the totals say "at least", and the file is not made.

## Checking it on staging
Both checks make 23 made-up sections of their own school with their own grant, and remove exactly those afterwards, also after a failure. They stop before making anything if staging does not have this code, or already has a mivtza.
- GitHub, browsers, public sample file: `gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="class-activities-campaign.spec.ts"`
- This computer, the boy's page in a browser on a pretend school: `MIVTZA_FILE=<file>` with `e2e/class-activities-mivtza-acts.spec.ts` (skipped without the file).
- This computer, no browser, also with the private file: `node scripts/staging-mivtza-check.cjs run --file <file>`. If a run was cut off: `node scripts/staging-mivtza-check.cjs clean <run>`.
`tests/staging-mivtza-check.test.cjs` runs the same steps on a pretend school, stopping at every call to prove the cleanup.

## Turning it on, and back
1. After the merge has deployed, the owner's grant is written. It works at once.
2. To stop the mivtza: Hidden, which stops it for every class.
3. To take the permission away: delete `teacherAddons/campaign`. The activity stays with its classes, so press Hidden first if it should stop.
4. To undo the code: Hidden first, then revert the merge. All acts stay stored, but the central report and the protection against deleting go away.

## One coordinator who may read the report (issue #1705)
- `teacherAddons/campaignReader = {uid, email, activity, schoolId, at, by}`, server-only, one person at a time. It opens the report (`campaignReport`: numbers, boys' names, acts, notes, the spreadsheet) and nothing else. No other action looks at it.
- Given and taken away by the account that holds the mivtza, and nobody else: **Mivtza: all classes → Who can see this**. The person must first open `class-activities/mivtza-report.html` and sign in once with Google. Until then there is no account to give it to, and the page says so.
- Checked on every request: a verified Google sign-in, exactly that account, not a student, this activity, this school, and the owner's own grant still there. Removing it works at the next request. A file they already downloaded stays with them.
- They see only the approved classes that are still in that school. The owner sees the report as before.
- Their page has no teacher guard, because they need not be a teacher. It holds no private data itself, and the sign-in lasts for that tab.
- To undo: Remove, or delete `teacherAddons/campaignReader`. The mivtza, its grant, classes, locks and acts are not involved.
