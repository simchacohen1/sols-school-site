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
- **Slow lines (22 Dec 2026):** at most 64 KB (small tile) or 32 KB (large) waits on the boy's line; his page then holds back, and drops pictures, scrolls and mouse
  moves that a newer one replaces. Before, 1 MB could wait, which was 20 to 50 seconds at half a megabit. Light and full only change the pace; the recording does not
  start over. While one boy is open large, the others' small tiles (not on show) send every 3 seconds (`mirror-ctl` with `slow:true`).
- Each `mirror-data` carries `t` (sent) and `q` (how long its oldest change waited); the teacher's page works out how late it is and the tile says "N sec behind" from 3 seconds.
- A boy opening another page sends `leaving`, so his tile says "Opening next page"; a connection that has not opened after about 3 seconds gets a second try with the same pass.
- **Big pictures go in parts (27 Dec 2026):** a message over 12 KB is sent as `mirror-part`s, and the next part waits until at most about 24 KB is on the line, so the 4-second heartbeat always gets through. Before, the heartbeat waited behind the whole picture (Halacha: 660 KB), the boy's page took the connection for dead after 20 seconds and started again, for ever. The teacher's page says it can join parts in its `present` answer (`mirrorParts`), and joins them in `classroom.js` before anything else sees them.
- **What a tile may show without a word:** only a picture of the page he is on, with a heartbeat in the last 8.5 seconds, no whole picture still arriving, and a page that says it is recording (`rec` in `tab-state`). Otherwise the tile says "New screen coming · 40%", "N sec behind", "Old picture" or "Reconnecting". A replay that breaks asks for a whole picture at once (`mirror-ctl` with `fresh:true`, at most 3 times).
- Browser timing test: `e2e-staging/student-screens-latency.spec.ts` (students=8).
- Reliability and load measurements: `e2e-staging/student-screens-reliability.spec.ts` (students=6 to 15).
- Canvas games: rrweb samples canvases as pictures (2 per second light, 8 full).

## Privacy
- Only sols.tools pages run it (it is part of the lesson connection code), never the desktop.
- Class Activities run in a sandboxed frame (no same-origin, no network). The server adds the same recorder (`class-activities-mirror.cjs`: rrweb + `live-mirror-frame.js`, inline) to the served page. It is silent until the boy's page asks by `postMessage` (`b3-mirror-ask`), uses the same masking rules (a test compares them), and sends its changes up to the boy's page by `postMessage`, where rrweb's cross-origin-iframe support merges them into his stream. The sandbox and CSP are unchanged.
- An Interactive with own copies runs in the same kind of locked frame. The boy's page (`interactive-view.js`, `mirrorText`) puts the same recorder into his copy. A frame's own file (`srcdoc`) is never sent.
- Other pages: PDFs/worksheets and whiteboards drawn on canvas are recorded as canvas pictures; lesson web-page frames are same-origin so rrweb records them directly; My files (`my-files.html`) now joins the lesson so its tile shows too.
- Masked on the boy's computer before sending: password fields, fields named or labelled passcode / PIN / e-mail / phone / address / secret / token,
  anything marked `data-private` or `.rr-mask`. Blocked entirely: login boxes, the passcode and PIN inputs, `.rr-block`.
- Every signed-in boy's page always has one small line in its own strip at the bottom: "Your teacher or principal may view your SOLS Tools screen." (`screenNotice` in `activity-share.js`, #1587, 27 Dec 2026).
  It is the same whether or not anybody is looking, so opening, closing or enlarging a boy in Student Screens never moves his page. It must stay independent of `mirror-ctl`. The page scrolls inside `<body>` above the strip.
  Not on the sharing window, `student-view.html` or `classroom.html`, which are never mirrored.
- His page answers only the lesson connection that the school server verified for his class, so only the account that opened the lesson gets it directly.
  A principal of the same school can watch through the teacher's page: see "Principal watch-only view".

## Principal watch-only view (Live classes)
- Principal Home → **👁 Live classes** (`principal-watch/`): his classes that have a lesson running; choosing one shows every boy's sols.tools page live, and a
  click opens one large. Watch only. Live Screens only: a boy's own Share My Screen video is not passed on.
- **Who:** the server function `classPointerWatchAuth` (rules in `class-pointer-watch-core.cjs`, the staging copy must stay identical) allows only an active principal, for a class
  that is on his list AND has the same `schoolId` as his invitation. A class or a principal with no school set is refused. Owner "view as" cannot open it.
- **How:** he gets a pass (90 seconds, one lesson, one connection); the teacher's lesson page has the server check it, then passes on the stream it already gets
  (`teacher-watch.js`). The boys' pages never connect to him. The teacher's page asks again every minute; a removed principal is disconnected.
- He is not a member of the lesson: not listed, not counted, not in the usage log. From his page only "is he looking" and "which boy is large" are read.
- The teacher sees **👁 Principal is viewing** in the top bar while he looks (also in a second Student Screens tab). Nothing is stored except the hashed pass.
- It works only while the teacher's lesson page is open. At most 5 watching connections per lesson.

## Boys' own Share My Screen
Stays. It is for a boy to show something outside sols.tools. A boy who shares his whole screen shows as video in his tile instead of the mirror.

## Known limits
- Pages still on the old `activity-share.js` (version `20261020-pointer-lifecycle3`) do not mirror.
- The teacher cannot yet point or draw on a mirrored page (that still works on a shared video screen).
- Images the boy uploaded privately (blob/data) may not show; same-site images and canvases do.

## Show to class (teacher shows one boy to every boy)
- **📺 Show** on each boy's tile (Student Screens and Student Whiteboards, `student-boards.js`) shows that boy's live page large on every other boy's
  page, with his name on top, until the teacher presses **Stop** (the tile button, or the bar at the top of Student Screens). Only one boy at a time;
  showing another boy replaces the first. Only the teacher can start or stop it: a boy's page never sends the start or stop messages.
- Boys cannot ask to be shown (owner, 2026-12-15): there is no "I want to show" button, no Approve / Not now bar and no Approve badge on the
  tiles. Only the teacher picks a boy. `classroom.js` drops a `present-request` / `present-cancel` from an old cached boy's page. The boy being
  shown sees a small **📺 You are showing the class** tag (not a button; its own bottom strip, or in his whiteboard's top bar).
- It reuses the Live Screens stream. The presenter's page is asked to stream (`mirror-ctl`, light, full if opened large, even when the grid is closed).
  The teacher's page does NOT decode his messages: `classroom.js` hands each `mirror-data/ptr/menu` message to `ClassPointerPresent.relay`, which
  forwards the bytes untouched as `present-data/ptr/menu` (plus an `epoch`) over the lesson connections that already exist, never back to the
  presenter. A boy whose connection is backed up is skipped and everybody gets a fresh full picture instead (a gap would corrupt a replay).
  Each boy's page replays it with `live-mirror-teacher.js` at the light rate (about 3 updates a second), so watching is cheap.
- A new full picture ("epoch") is asked for when somebody joins, the presenter opens another page, or a boy's page reports it has no picture yet
  (`present-need`), at most every 4 seconds. Nothing is stored. The overlay and tag are `.rr-block`, so they are never recorded into a Live Screens tile.
- The presenter sees "You are showing the class" instead of his own page. If the teacher's page goes quiet for 20 seconds, the boys' overlay closes by itself.
- Limit: only boys on a sols.tools page connected to the lesson (the "presence" connection) can be shown. A boy who is only sharing his whole screen
  by video, or has the classroom page itself open, has no Show button.

## When the lesson is gone (23 Dec 2026)

A Student Screens window (second teacher tab) shows the boys of the lesson in the other tab. When that lesson ends, or its tab goes silent for 15 seconds, the window takes the old tiles away and says "Your lesson is not open right now". A quick refresh of the lesson tab (under 12 seconds) keeps the last pictures. The next lesson on the same computer fills the window by itself.

## What is left out of the picture (27 Dec 2026)

A big part of the boy's page that is switched off (`display:none`, over about 8,000 characters) is sent as an empty element: its styles, frames and
canvases stay, everything else inside stays on his computer. Halacha went from 662 KB to about 40 KB. Changes inside such a part are not sent either.
When it is switched on, his page sends a fresh picture in place of that change, so the part is never on show empty. If a newer whole picture is ready
while an older one is still on its way in parts, the older one is dropped (at most twice in a row). Tests: `tests/student-screens-reliability.test.cjs`,
`e2e/student-screens-hidden-parts.spec.ts` (real recorder and replayer), `e2e-staging/student-screens-reliability.spec.ts` (measures it on staging).
