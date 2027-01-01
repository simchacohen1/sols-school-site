# Class Activities: Teacher approval (issue #1630)

A boy enters something he did inside an uploaded HTML activity. His teacher approves it or sends it back. The boy sees the answer in the same activity.
No points, stars or rewards are given. Nothing leaves the site.

Contract version: **1**

## How an activity turns it on
The file uses the message names below. The server looks for `sols-approval-submit` in the file when it is uploaded or replaced. No other setting. An activity without it is not affected at all.

`sols-ready` / `sols-load` / `sols-save` / `sols-done` work exactly as before. Use them for drafts and for the page the boy is on. **Never use saved progress to show that something is approved**: only `sols-approval-state` and `sols-approval-result` say that.

## Messages from the activity to the page
Send with `window.parent.postMessage(message, "*")`.

**1. Ask for the list** (when the activity starts, and for a "Try again" button)
```js
{ type: "sols-approval-ready", v: 1 }
```

**2. Submit one act** (also used to correct an act)
```js
{ type: "sols-approval-submit", v: 1, requestId: "r7",
  entry: { id: "a-k3x9", date: "2027-01-12", category: "Helping", text: "I helped my brother clean up" } }
```

| Field | Rule |
|---|---|
| `requestId` | Text, 1 to 40 characters. Comes back in the answer, so you know which request it is. |
| `entry.id` | You make it once per act and keep it (save it with `sols-save`). 1 to 40 of `A-Z a-z 0-9 _ -`. Sending the same id again is the same act, never a second one. |
| `entry.date` | `YYYY-MM-DD`, a real date, not after today (New York), not more than 366 days ago. |
| `entry.category` | Plain text, 0 to 40 characters. May be `""`. |
| `entry.text` | Plain text, 1 to 300 characters. Tell the boy not to write other boys' names. |

Each boy can have up to 200 acts in one activity. Text that is too long is refused, not cut. `<` and `>` become spaces.

## Messages from the page to the activity
Listen with `window.addEventListener("message", ...)` and accept only `event.source === window.parent`.

**1. The list.** Sent after `sols-approval-ready`, and again by itself when something changed (for example the teacher just approved).
```js
{ type: "sols-approval-state", v: 1, ok: true, mode: "student",
  entries: [ { id, date, category, text, status, note, rev, submittedAt, decidedAt } ],
  counts: { pending: 1, approved: 1, sentBack: 0 } }
```
- `status`: `"pending"`, `"approved"` or `"sent_back"`.
- `note`: the teacher's note (0 to 300 characters). `rev`: 1, then one higher after each correction. Times are milliseconds; `decidedAt` is 0 while pending.
- Always the whole list, newest act first. Replace what you show; do not add to it.
- `mode: "preview"`: a teacher is looking. The list is empty and nothing can be submitted.

**2. The answer to one submit**
```js
{ type: "sols-approval-result", v: 1, requestId: "r7", id: "a-k3x9", ok: true, entry: { ...as above } }
{ type: "sols-approval-result", v: 1, requestId: "r7", id: "a-k3x9", ok: false, error: { code: "offline", message: "...", retry: true } }
```

## Error is not the same as empty
- `ok: true` with `entries: []` means the boy really has no acts yet.
- `ok: false` means we do not know. There is no `entries` field. Show "could not load" with Try again. Never show "nothing yet" or "0 approved", and keep what was on the screen.
- No answer after 10 seconds (for example outside SOLS): treat it as could not load.
- Only show an act as sent after `sols-approval-result` with `ok: true`. If `retry` is true, send the same `entry.id` again.

| `error.code` | Meaning | `retry` |
|---|---|---|
| `offline` | No internet, or the site did not answer | true |
| `server` | Something went wrong on the site | true |
| `busy` | Too many submits at once; wait for answers first | true |
| `signed_out` | The boy must sign in again | false |
| `not_in_class` | He is not in this class any more | false |
| `not_available` | Not given to his class, hidden, archived or deleted | false |
| `locked` | Locked for his class right now | false |
| `not_enabled` | This activity does not use Teacher approval | false |
| `bad_entry` | A field breaks a rule above (`message` says which) | false |
| `too_many` | 200 acts already, or one act corrected too many times | false |
| `already_approved` | An approved act cannot be changed | false |
| `preview` | A teacher is looking; nothing is sent | false |

`message` is a short sentence that can be shown to a boy, as plain text.

The mivtza has a few extra fields and messages of its own: [class-activities-campaign.md](class-activities-campaign.md).

## What an activity can never set
Status, note, `rev`, times, the boy, the class, the activity, or who approved. The server takes the boy and class from the sign-in and ignores any extra field. Writing "approved" into `sols-save` changes nothing: approvals are kept in a separate place that no browser can read or write directly.

## What happens when
| Action | Result |
|---|---|
| Same id, same content, sent again | Nothing changes. The act comes back as it is. |
| Same id, new content, while pending or sent back | It is a correction: `pending` again, `rev` one higher. The old wording stays in the act's history. |
| Same id, new content, after approval | Refused with `already_approved`. |
| Teacher approves twice | Approved once; the first time stays. |
| The act was corrected while the teacher was looking at the old wording | The teacher's click is refused and he is shown the new wording. |
| Teacher undoes an approval | `pending` again. The history keeps who approved, who undid it and when. |
| Reset progress | Approvals stay. |
| File replaced | Approvals stay (keep using the same ids). |
| Hidden or archived | The boy cannot open it. Approvals stay and the teacher can still answer them. |
| Taken off a class, or deleted | Approvals stay as a read-only record for the class's teachers. |

## Who can approve
Staff allowed to manage that class, checked by the server on every click. Not boys, not teachers of other classes, not signed-out or removed teachers. One activity can be given to several classes with the same address (`view.html?id=...`): each class's acts are separate.

## Where it is stored
`classActivityApprovals/<workspace>/<class>/<activity>/...`, written and read only by the `classActivities` server function. No database rule opens it to browsers.
