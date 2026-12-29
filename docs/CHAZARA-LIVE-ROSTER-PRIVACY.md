# Chazara "Live now" roster: class-scoped privacy proposal

Status: **proposal only (27 Dec 2026)**. No rules have been deployed (staging or live). The draft PR #1571 must not be
published until the owner approves this proposal (or a different one) and the rules are deployed through the normal
process: staging first, then a fresh copy of the live rules (see LIVE-RULES-MATCH.md).

## The problem: a boy in two classes
The draft keeps each boy's live mic status in his own Chazara record:
`posukPractice/chazara/students/<boy>/live/<tab> = { s, v, c, at }`.

That record is readable by **every teacher of the boy**, via the teacher–student index, the owner and admins. When a
boy belongs to class A (teacher 1) and class B (teacher 2):
- The roster page shows only the open class. Entries carrying another class are ignored, and the staging test
  `chazara-live-roster.spec.ts` checks this.
- But teacher 1 can still read the raw record directly in the database, not on any page, and see "the mic hears him right
  now" plus class B's id while he reviews in class B. The staging test showed it: a direct read by this class's teacher
  returned `["TEST-SOME-OTHER-CLASS", "<this class>"]`.

So the page is class-scoped, but the data is not. That has to be fixed before publication.

## Proposal: a class-scoped live path, like Davening Player's
Davening Player already keeps live status per class at `b3Games/workspaces/<ws>/daveningLive/<class>/<boy>`, and only
the teachers of that class can read it. Chazara gets its own sibling, so nothing is shared with Davening data:

```
b3Games/workspaces/<ws>/chazaraLive/<classId>/<boy>/<tab> = { s: "on"|"paused"|"nomic", v: true|false, at: <server time> }
```

The `c` field goes away, because the class is in the path. There is still one entry per tab, so tabs never overwrite each other.

### Proposed rules (to add inside `b3Games/workspaces/$workspaceId`, next to `daveningLive`)
`<OWNER>` stands for the same owner check `daveningLive` uses in each rules file (the staging and live files differ only
there).

```json
"chazaraLive": {
  ".write": "auth != null && (<OWNER> || (root.child('b3Games/admins/' + auth.uid).exists() && root.child('b3Games/admins/' + auth.uid + '/active').val() != false))",
  "$classId": {
    ".read": "auth != null && (<OWNER> || root.child('b3Games/admins/' + auth.uid + '/active').val() == true || root.child('b3Games/workspaces/' + $workspaceId + '/teachers/' + auth.uid + '/active').val() == true && root.child('b3Games/workspaces/' + $workspaceId + '/teachers/' + auth.uid + '/classIds/' + $classId).val() == true)",
    "$studentId": {
      "$tab": {
        ".write": "auth != null && auth.token.b3StudentId == $studentId && auth.token.b3ClassId == $classId && root.child('b3Games/workspaces/' + $workspaceId + '/classes/' + $classId + '/active').val() != false && root.child('b3Games/workspaces/' + $workspaceId + '/classes/' + $classId + '/members/' + $studentId).exists() && root.child('b3Games/workspaces/' + $workspaceId + '/classes/' + $classId + '/members/' + $studentId + '/active').val() != false && $tab.matches(/^t[a-z0-9]{6,24}$/)",
        ".validate": "newData.hasChildren(['s', 'v', 'at'])",
        "s": { ".validate": "newData.isString() && (newData.val() == 'on' || newData.val() == 'paused' || newData.val() == 'nomic')" },
        "v": { ".validate": "newData.isBoolean()" },
        "at": { ".validate": "newData.isNumber() && newData.val() == now" },
        "$other": { ".validate": false }
      }
    }
  }
}
```

What this gives:

| Who | Before (draft) | With the proposal |
|---|---|---|
| Teacher of class A, boy reviewing in class B | can read raw status (not shown on page) | **cannot read** (class B's node needs class B) |
| Teacher of the class he is reviewing in | reads | reads |
| The boy | writes his own record | writes only under the class he signed in to, only while he is a member, only s/v/at |
| Another boy | denied | denied (no student read rule) |
| Owner / admins | read | read (same as Davening Player) |
| Fake time / extra fields | not checked | refused (`at` must be server time, nothing else allowed) |

The proposal **narrows** access and widens nothing. The boy's own Chazara record (`posukPractice/chazara/students/<boy>`)
keeps its current rule; the live status simply stops being written there.

## Code changes once approved (small)
- `chazara-cycle/live-status.js`: the publisher writes to the new path. It drops `c`, and the tab id format already matches
  `t[a-z0-9]+`.
- `chazara-cycle/teacher.html`: the roster listens to the one class node
  (`b3Games/workspaces/<ws>/chazaraLive/<class>`) instead of one listener per boy, which is fewer listeners and cheaper.
  States, counts, throttling, the voice hold, onDisconnect and re-arming after reconnect are unchanged.
- Tests:
  - unit tests for the new path;
  - the staging test adds "a teacher of the boy's other class is refused" and "a boy cannot write under a class he is not
    signed in to / extra fields / fake time";
  - the rules role matrix (`scripts/rules-role-matrix.cjs`) gets the new path.

## Release steps (each needs the owner's OK)
1. Deploy the rules section to **staging** only, built on the current staging rules (not a whole branch file), and run
   `chazara-live-roster.spec.ts` with the two-class checks.
2. Show the owner the results and screenshots.
3. Live: add the section to a **fresh copy of the live rules downloaded that day**, compare to make sure nothing already
   live is removed, deploy the rules, then merge the page change.

## Still out of scope
No recording, no sound or samples, no reading-quality claims, no points or progress from the roster.
