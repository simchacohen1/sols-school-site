# Live Screens

The teacher's existing **Student Screens** button (Class Pointer, also in the teacher bar's Lesson menu and the
"Student Screens" workspace tab) now opens **Live Screens**: every connected boy's current sols.tools page, mirrored live.
Not video. The boys click nothing and get no share prompt.

## How it works
- A boy's sols.tools page already holds a PeerJS "presence" connection to the teacher's lesson. Live Screens rides on it. Nothing is stored,
  no database rules, functions or storage rules change.
- Teacher page (`student-boards.js`, `syncMirror`) sends `mirror-ctl` `light` (small tile), `full` (the boy opened large) or `off`,
  repeated every 5 s. Only while the Student Screens grid is open and showing, the teacher tab is visible, the boy is not paused and he is not
  already sharing his whole screen by video. Otherwise `off`: the boy's page records and sends nothing.
- Boy's page (`live-mirror-student.js`, loaded only when asked) records DOM, scroll, mouse, clicks, input and canvas with the
  open-source **rrweb** library (`vendor/rrweb.umd.min.js`, MIT), batches events (500 ms light, 60 ms full), gzips big batches and sends
  `mirror-data`. It switches itself off if the teacher's asks stop for 20 s or the lesson connection closes.
- Teacher page (`live-mirror-teacher.js`) replays each boy's events in his tile: small tiles update about 3 times a second, the opened boy about 20.
  A fresh full snapshot (every 45 s, or on light/full change) replaces the replay so memory does not grow.
- Canvas games: rrweb samples canvases as pictures (2 per second light, 8 full).

## Privacy
- Only sols.tools pages run it (it is part of the lesson connection code), never the desktop.
- Class Activities run in a sandboxed frame (no same-origin, no network). The server adds the same recorder (`class-activities-mirror.cjs`: rrweb + `live-mirror-frame.js`, inline) to the served page. It is silent until the boy's page asks by `postMessage` (`b3-mirror-ask`), uses the same masking rules (a test compares them), and sends its changes up to the boy's page by `postMessage`, where rrweb's cross-origin-iframe support merges them into his stream. The sandbox and CSP are unchanged.
- Other pages: PDFs/worksheets and whiteboards drawn on canvas are recorded as canvas pictures; lesson web-page frames are same-origin so rrweb records them directly; My files (`my-files.html`) now joins the lesson so its tile shows too.
- Masked on the boy's computer before sending: password fields, fields named or labelled passcode / PIN / e-mail / phone / address / secret / token,
  anything marked `data-private` or `.rr-mask`. Blocked entirely: login boxes, the passcode and PIN inputs, `.rr-block`.
- The boy sees a small note, "Your teacher can see your sols.tools screen", while it is on.
- Only his own teacher (and principal/owner) can see it: the boy's page answers only the lesson connection that the school server verified for his class.

## Boys' own Share My Screen
Stays. It is for a boy to show something outside sols.tools. A boy who shares his whole screen shows as video in his tile instead of the mirror.

## Known limits
- Pages still on the old `activity-share.js` (version `20261020-pointer-lifecycle3`) do not mirror.
- The teacher cannot yet point or draw on a mirrored page (that still works on a shared video screen).
- Images the boy uploaded privately (blob/data) may not show; same-site images and canvases do.
