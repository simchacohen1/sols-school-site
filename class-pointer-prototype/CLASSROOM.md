# Class Pointer classroom pilot

## Dashboard entry

Teachers open **Teacher Tools → Class Pointer — Start a lesson**, choose their class, click **Open teacher classroom**, then **Start class** and **Share teaching screen**. Students already signed in to Fun Torah Tools click **Class Pointer** beside their name. The entry page verifies their existing passcode, reads their account name and active class membership, and waits for that class's lesson. Students join automatically using their account name; the teacher controls pointing/highlighting permissions and can remove students. No passcode is included in a classroom URL or sent to another participant. For other classes, the owner must grant the Class Pointer tool first.

Dashboard lesson discovery stores only temporary room metadata under `b3Games/workspaces/<workspace>/classes/<class>/classPointerSessions/<room>`, using existing authenticated class teacher rules. Disconnect cleanup and End class remove only that room, avoiding interference with another teacher's session. Discovery ignores rooms older than four hours. Screen video, pointers and highlights still travel through PeerJS/WebRTC; no lesson recording is saved. This live-lesson entry is separate from ordinary games' recess schedules; global and class game locks do not block Class Pointer. Active student accounts, class membership, and required Class Pointer grants still apply. Direct join links remain available for manual-name pilot use.

Open `classroom.html` as the teacher. Keep Zoom open for voices and webcams.

1. Click **Start class** and **Copy join link**.
2. Give the link to one student on another computer. The student enters a name and clicks **Join class**.
3. The student appears in the teacher roster automatically. Click **Share teaching screen** and choose the teaching window or tab.
4. Check that the student receives the live picture. Students do not grant camera or microphone access.
5. Choose **Selected students**, then check **Allow [name] to point**. Moving the student's mouse over the lesson must show their pointer in both views without clicking. Moving out of the picture hides it.
6. Uncheck the student or choose **Nobody**. The student cannot place a new pointer, and their existing pointer disappears. The teacher can still point.
7. Add a second student. Allow either one, both, or **Everyone admitted**. Each pointer is independent and labeled.
8. Choose Target, Arrow, or Star and a color using **Teacher tool / Teacher color** or **My pointer / My color**. Check that the style appears in everyone’s view. Enable **Spotlight the teacher's pointer** to dim the lesson around the teacher’s pointer; the spotlight hides when the teacher leaves the picture.
9. Choose **Highlighter**, **Underline**, or **Box highlighter**, a color, and **Highlight size**, then drag on the lesson. The teacher and permitted students can draw simultaneously. All browsers should show the marks. Underline draws a horizontal line; Highlight box fills the dragged rectangle.
10. Draw across another person's highlight: the earlier mark stays visible at overlaps. **Undo my highlight** removes only your latest mark; **Clear my highlights** removes only yours. Only the teacher has **Clear all highlights**. Revoking permission prevents new highlights while preserving completed marks. Removing a student clears that student's marks.
11. Test resizing, Clear teacher pointer, Clear all pointers, Stop sharing, sharing again, Remove student, and End class. Pointer clear buttons do not erase highlights. Stopping sharing clears highlights so they cannot carry over onto different teaching material.

The existing `index.html` practice simulation remains separate.

Teacher and student pages have **Full-screen lesson** above the picture. This expands the entire lesson stage, including pointers, highlights, and spotlight, while hiding the surrounding controls. Click **Exit full screen** in the top-right corner, or press **Escape**, to return. Each person controls their own view. If native browser fullscreen is unavailable, the lesson fills the browser viewport instead. Letterboxing and normalized overlay coordinates update through the existing resize observers. The exit button does not create a pointer or highlight.

While sharing, the teacher also gets **Choose shared area**, **Share full screen**, **Zoom −**, **Zoom +**, and **Move view**. **Choose shared area** opens the original capture and lets the teacher drag a rectangle around the part students should see; the selection keeps the capture's aspect ratio so text is not stretched. The browser renders that selected/zoomed viewport into a new canvas-backed video stream, and that processed stream is what admitted students receive. **Zoom +** moves closer inside the selected area; turn on **Move view** and drag the lesson to pan without placing a teacher pointer or highlight. Changing crop/zoom resets existing pointers and highlights so old marks cannot drift onto different content.

## Connection design

PeerJS 1.5.5 uses its public signaling service to establish WebRTC data and one-way video connections. Video is sent from the teacher directly to each admitted student. No lesson recording, student camera or student microphone is used. Direct-link names are self-entered; dashboard entry uses the account name. Students with a valid name join automatically while the class is open, up to the 12-student pilot limit. A random join link identifies a temporary session. Refreshing or closing the teacher page ends it.

The teacher is authoritative: admission and pointing permission are checked on receipt, not only in student controls. Student identities derive from the connection and use a separate namespace from the teacher. Untrusted names render as text. Coordinates are finite values between 0 and 1, relative to the contained video picture. Shapes and colors use fixed allowlists. Only the teacher controls the spotlight. Hover updates are coalesced with a trailing update to retain the final position. Mouse leave, revoking access, disconnecting, stopping capture, or ending class cancels queued updates and removes the appropriate pointer state.

Highlight strokes use the same normalized coordinates and permission policy. Each person's marks are stored independently with connection-derived ownership. SVG masks protect earlier marks from other people's overlapping strokes. Students may undo or clear only their own marks; the teacher may clear the whole lesson. Strokes are limited to 256 points, 40 marks per person, and 240 marks per class to bound browser and network work. Completed marks persist until their owner clears them, the teacher clears all, the student leaves, or screen sharing stops. Highlights stay attached to screen positions; scrolling the captured teaching material does not track document text.

This is a first-device pilot, with a maximum of 12 students per teacher session. Teacher upload bandwidth grows with each student. School filtering, blocked signaling, and restrictive networks can prevent connections. A school-device test is required before classroom use. A managed relay or broadcast service may be needed for dependable connections across school networks or larger classes; that infrastructure is not provisioned by this change.

References: [PeerJS getting started](https://peerjs.com/client/getting-started), [PeerJS API](https://peerjs.com/docs/#api), [PeerJS release 1.5.5](https://github.com/peers/peerjs/releases/tag/v1.5.5).

## Validation

Run `node --test tests/class-pointer.test.cjs tests/class-pointer-viewport.test.cjs`. Tests cover admission, allow-one/several/everyone/nobody policy, malformed coordinates, letterboxing and resize math, connection-bound identity, forged teacher identity, revocation, disconnect cleanup, bounded highlight payloads, and owner-only undo/clear.

Browser verification uses separate teacher and student tabs, the real PeerJS signaling service, real WebRTC media/data connections, and a synthetic animated teaching-screen stream instead of capturing private desktop content. Same-computer tabs do not prove connectivity from a student's school network.

## PDF mode

The teacher page has **Open PDF** beside Share teaching screen. The PDF is read in the teacher's browser with pdf.js (vendor/pdf.min.js, legacy build 3.11.174, Apache-2.0) and sent in 64 KB pieces over the existing PeerJS data connection to each admitted student. Nothing is uploaded or stored online. PDFs up to 25 MB are sent whole to each student. Bigger PDFs (up to 500 MB, for example scanned books) use page-by-page mode: the teacher's browser turns only the pages near the current view (the pages in view, three ahead, one behind) into 2400-px-wide JPEG pictures and sends those; students see the pictures and the first page of a big file may take a moment. Pictures are made with pdf.js print intent so they still work when the teacher tab is hidden. Students who join later receive what they need automatically.

Every browser draws the pages itself (sharp text, right-to-left Hebrew shows as in the file). The teacher's zoom, scroll position and page are copied to students (students follow; they do not scroll). Teacher buttons sit at the bottom of the lesson (so they also work in full screen): Previous, page box + Go, Next, zoom out/in, Fit width, Hide, Close PDF; Ctrl+mouse wheel also zooms.

Pointers and drawings use one document position (x across the page width, y 0..1 down the whole PDF), so they stay on the words at any zoom or screen size. Existing permissions (nobody / selected / everyone, Writing checkbox) are unchanged and still checked by the teacher. Opening a PDF stops screen sharing, and starting screen sharing closes the PDF. Helpers: pdf-core.js (math, tested in tests/class-pointer-pdf.test.cjs), pdf-mode.js (screen). classroom.js exposes a small window.ClassPointerBridge for it.

Limits: pointers/drawings are not text-based (no text selection); overlapping marks from different people are not layered as in screen-share mode; teacher touch-scrolling is not supported (use wheel/buttons); password-protected PDFs are refused.

Two pages side by side: the teacher's **Two pages** button shows pairs like a printed Hebrew book (page 1 alone on the left, then 2 on the right with 3 on the left, and so on). **Page 1 on right/left** swaps sides; **Page 1 alone** turns the lone first page off. The layout is sent to students with every view update. Drawings and pointers are tied to the layout, so switching between one and two pages clears them. The page box + Go button jumps to any page number.

## Pen and whiteboards

**Pen** (toolbar ✒️ Pen, key **D**) draws a solid, thin freehand line on any lesson: shared screen, PDF, webpage, snapshot or whiteboard. It uses the same colors, sizes, Undo/Clear and Writing permission as Highlight. Two dark ink colors (Black, Blue ink) were added for writing on white. Pen lines have their own limit (150 per person, 400 marks per class); highlights keep 40 per person and 240 per class.

**🧾 Whiteboard** opens a blank 16:9 page for everyone, using the webpage lesson mode, so zoom, pointers, all drawing tools and late joiners work as usual. It switches the teacher to Pen with black ink. Close it with **Close whiteboard** at the bottom.

**🧑‍🎨 Student boards** (after Start class) gives every admitted student a private 16:9 board with pen, eraser, six colors, three sizes, Undo, Clear and Full screen. Students need no sharing or permission. The teacher's lesson area becomes a grid with one named tile per student, sized so every board is visible at once and re-laid out as students join, leave, or the window changes size. Tiles update live while a student draws (green border). Click a tile to open that board large: the teacher writes on it (default red) and the student sees it immediately. Students can erase or clear only their own lines; the teacher can undo or clear their own marks or clear a whole board. **Close boards** returns everyone to the lesson; boards are kept (by student name, so a student who refreshes gets his board back) until **Clear all boards** or End class.

Board lines travel as `board-*` messages over the existing PeerJS data connection; nothing is stored online. Both sides apply the same operations, and the author of each change comes from the connection, never from the message. Limits: 400 lines per board, 600 points per line (longer lines are split automatically). Code: `student-boards.js` and `student-boards.css`, with small hooks in `classroom.js` (`window.ClassPointerBoards`) and an optional `opts` argument on `ClassPointerPdf.openSnapshot`.

**Whiteboards or Screens, and pausing a student.** The Student boards bar has a class-wide switch: **📝 Whiteboards** (above) or **🖥 Screens**. In Screens mode each student sees a **Share my screen** button (his browser asks which screen or window), and his live screen appears in his tile; click a tile to watch it large. The share is a one-way PeerJS media call from the student to the teacher (low frame rate, up to 1600×900), accepted by the teacher only in Screens mode and only for admitted, non-paused students. Switching modes, closing boards, or ending the class stops every student's share; whiteboards are kept. Every tile has **🚫** to pause one student (he sees "Your teacher paused this for you"; his board messages and screen are refused) and **✅** to allow him again. A pause follows the student's name, so it survives a refresh. Screen sharing needs Chrome or Edge on a computer. Each shared screen uses the teacher's download bandwidth, so test with the full class on the school network.

## Pages (slides) in a whiteboard

A whiteboard can have up to **20 pages**, on the teacher's lesson whiteboard and on every student's own board. Nothing is stored online for pages: they live in the page, in saved files, and in the existing `board-*` messages.

- **Teacher whiteboard.** A strip at the top right shows *Page 2 of 4*, previous / next, **＋ New page** and **Pages**, which opens a small picture of every page. From the pictures the teacher can go to a page, copy it, delete it (after a question) or move it earlier or later; pictures can also be dragged into a new place. Each page keeps its own pictures and marks. Students always see the page the teacher is on.
- **Student boards.** Each student has the same strip on their own board (add, delete, move, small pictures). The teacher's copy follows live. When the teacher opens one student's board, a strip lets the teacher look at any page of that board and draw on the page being looked at; it follows the student's page until the teacher chooses another. Changes name their page (`pg`), so a mark always lands on the right page. The first page of every board is `pg0`.
- **Send to class.** In the **Send** menu a one-page whiteboard works exactly as before. With several pages the menu offers **This page** (one picture on every board, as before) and **All N pages** (every student gets every page as the background of one page, with a private drawing layer on each, and a copy in My files).
- **Saving.** A one-page whiteboard is saved exactly as before (`version:1`). More than one page is saved as `version:2` (`{version:2, kind, current, pages:[...]}`, each page shaped like the old file). Old one-page files open as one page. Templates, folders and My files only name and list the file, so they work the same; a file with several pages shows *N pages* in its row and carries a `boardPages` note beside it.
- **No Firebase rules, functions or Storage rules change.** A saved board is still one JSON file inside the same size limits (3 MB for a student, 10 MB for a teacher).

## Group work: students who share one board

In **Student boards → Whiteboards** the teacher's **👥 Groups** button splits the students who are here into groups (a number of groups, or students per group), shuffled at random, and then lets the teacher move any student to another group, add a group, rename groups, or **Ungroup everyone** (each student returns to their own board, which was kept).

- **One board per group.** The board lives on the teacher's page, like every student board. A line a member draws is checked there, marked with that member's code (`who`, e.g. `m3`; set by the teacher's page, never by the sender) and passed on to the other members as a `board-peer` message. A member can only remove, move or clear their own lines. Pages work as on any board: adding, deleting or moving a page is shared; moving to a page is each member's own. Live drawing previews show one member at a time; finished lines always show.
- **Teacher.** The gallery shows one tile for each group (and one for each student in no group). A click opens it large with the usual toolbar and page strip; the teacher's lines go to every member. 🚫 pauses the whole group.
- **Send to class.** Words, tiles, pictures and **All pages** go to group boards too.
- **Save group boards.** One whiteboard file for each group that has something on it, in the teacher's own files: a picture of every page (everyone's lines), with the group name and members in the file name. Students can still save their own copy of the group board.
- **Rejoining.** Who is in which group is remembered in the teacher's browser for 12 hours, so a student who leaves and comes back returns to the same group and the same lines. **End class** forgets the groups.
- **The teacher's page must stay open**: group boards are kept there. If it closes the groups stop syncing; each student still has what they last saw.
- **No Firebase rules, functions or Storage rules change.**

## Send a word or coloring page to all student whiteboards

Teachers can open **Student boards → Whiteboards** to see each boy’s private board in a live grid. The new **Send to all boards** bar lets the teacher enter a Hebrew word or shoresh, optionally add a short instruction, and click **Send word**. Alternatively, click **Coloring page** to upload a JPEG, PNG, WebP or GIF. Uploaded pictures are resized and converted into a bounded JPEG background before being sent over the existing PeerJS connections; animated GIFs display as a still image. All students receive the same fixed word/picture but can draw, mark, underline, or color independently. The word or image is locked beneath the drawing layer; erasers and clear only affect marks.

The teacher sees all students' work updating live in individual named grid tiles. Clicking a tile enlarges that board and allows the teacher to write private feedback visible to that student alone. **Blank boards** removes the activity. Sending another activity clears the prior marks after confirmation if students have drawn. Returning to Screens mode does not delete the teacher's activity; switching back to Whiteboards restores it. Late joiners receive the current activity. Student drawings and backgrounds are transient and disappear at the end of the class. The coloring option is freehand coloring, not a paint-bucket fill tool. The maximum transmitted image payload is 420 KB, so very complex photographs may be refused rather than stall the classroom connection.

## Paste to everyone and individual word editing

In **Student boards → Whiteboards**, the teacher can copy text or an image from another application and press **Ctrl+V** while the teacher grid is open. Text becomes the class word activity; a copied picture/screenshot is converted into the same resized JPEG activity as an uploaded image. Pasting inside the word/instructions field still works normally; click **Send word** afterward. Pasting outside a field sends immediately. Replacing an activity prompts before discarding existing drawings or customized text.

Each boy receives his own editable Hebrew text object when a word is sent. He can type a different word, press **A− / A+** to adjust its size, choose any text color, or select **↔ Move** and drag the word around his board (touch or mouse); his teacher sees those changes live in the named tile. The teacher can edit an individual boy's text from that boy's enlarged board, without affecting classmates. The activity instructions remain shared and not editable by students; the picture background also remains locked. Late joiners start with the original word; a returning student restores his individualized text while the session is open. There is no permanent save across classroom sessions.

## Automatic classroom start

Click **Open teacher classroom** in Teacher Tools → Class Pointer. The classroom page now begins the class session automatically after validating the teacher account and assigned class, connects to PeerJS, publishes the room for student discovery, and enables **Share teaching screen** when ready. There is no second **Start class** click. Browser screen capture still requires the teacher to click **Share teaching screen**, as browsers do not allow a page to start capture automatically. On authorization/connection errors, show a retry button; after intentionally ending the class, show **Start another class**. The existing student automatic-join flow, class isolation, PDF/whiteboard modes, and teacher controls are retained.

## Teacher workspace (design match, Oct 2026)

- Drawing tools appear only after the teacher picks something to teach from. While live, the tabs row shows **Live: <source>**, a **Switch / stop** menu and Full screen.
- The Students panel is one table: each student's level on the teacher's screen (Nothing, Pointer, + Highlight, + Pen), plus Screen and Board checkboxes. **Everyone** sets the level for the whole class and the default for students who join later (default: Nothing). Levels chosen for students who have not joined yet are remembered by name for this class session.
- Levels are per student: `publish()` sends each member's own `tools`, and the teacher enforces them on every point and stroke. The full-screen toolbar keeps the original "Tools for selected students" menu.
- Send screens / Send whiteboards, the join link and Enable student sharing are under **More options** in the panel.

## Two-way: the teacher points and draws on a student's screen (Nov 2026)

Teacher → students: the teacher's lesson (screen, PDF, webpage or whiteboard) appears over every signed-in student's current activity. In **Students**, the teacher chooses what each student may do on it (Nothing, Pointer, + Highlight, + Pen). Students see named, colored pointers, and their toolbar says in words what they may do ("👀 Watch only", "You may point", …).

Students → teacher: in **Student screens** each student clicks **Share My Screen** and chooses Entire Screen. When the teacher opens one student's screen large (in the Student screens gallery, or with **Enlarge** in the small floating screen tray), a toolbar appears above the picture: **👀 Watch** (default, nothing is sent), **👆 Point**, **✏️ Pen**, **🖍 Highlight**, five colors, **↶ Undo** and **🧽 Clear**. The student sees the teacher's red "Teacher" pointer and drawings on a see-through layer over his own screen, with a short "Your teacher is showing you something on your screen" note. The layer never blocks his clicks.

How it travels: positions are 0..1 across and down the captured screen. `screen-annotate.js` (teacher) sends `board-screen-live` (pointer and the line being drawn, about 20 a second) and `board-screen-marks` (finished lines, at most 80 lines of 400 points) only to the open, server-verified connections of that one student. `student-boards.js` (student) checks every value and places it on the page using where the browser window sits on the screen; marks drawn outside his browser window (another program, the taskbar) are only seen by the teacher. Marks clear when the student stops sharing, his connection to the class ends, or the class ends; a tab that reconnects gets the current marks again. Nothing is stored online. Page zoom other than 100% shifts the student's copy slightly; the teacher's view is always exact.

**❓ Help** in the top bar opens a five-step guide. It opens by itself the first time a teacher uses Class Pointer in that browser.

## Saved work: Save, My files, class folders (Nov 2026, issue #770)

**Not turned on until the owner publishes the rules in `SAVED-WORK-RULES.md` (HIGH RISK, not deployed).** Until then every save, list and open answers "Saving is not turned on yet. Ask your teacher."

- **Files:** `saved-work-core.js` (names, paths, limits, folder rules, place memory for a student's saved PDFs; no browser needed), `saved-work.js` (sign-in check, Firebase Storage and Database calls, the Save and My files windows, `window.FTTSavedWork`), `my-files.html` + `my-files.js` (the student's page and its PDF reader).
- **Teacher:** the toolbar (More) calls `FTTSavedWork.saveCurrent()` and `FTTSavedWork.open()`. Save stores the lesson whiteboard (`ClassPointerPdf.exportWhiteboard()`) in `pointerWhiteboards/<teacher uid>/`. My files lists, opens (`importWhiteboard`), renames and deletes them. The **Class folders** tab makes folders and one level of subfolders for the class in the address bar, and sets "Students save here now". Class folders need the `pointerFileFolders` database rule. It is in `firebase-rules.json` and works for an ordinary teacher on staging; on a database that does not have it yet an ordinary teacher gets "Saving is not turned on yet".
- **Student:** `saved-work.js` adds 💾 Save and 📂 My files to the bar of the student's own whiteboard (`#myBoard .boards-bar`), in the classroom and on activity pages. Save shows the class folders, preselects the one the teacher pointed to, and stores the board (`ClassPointerBoards.exportBoard()`) plus a small picture in `studentFiles/<class>/<student>/`. My files reopens a saved board onto the open board (`importBoard`). The My files page lists everything by folder, shows a saved whiteboard as a picture, uploads PDFs (25 MB at most) and opens them in a small reader that remembers the page and zoom.
- **Privacy:** a student's files are readable only with that student's own sign-in for that class. Other students and teachers cannot list or open them. Deleting a class folder never deletes files; they show under "Other".
- **Sign-in:** students need the Firebase sign-in made on the home page (`signInWithCustomToken`, kept per tab). If it is missing, or belongs to a different student than the tab, Save says to sign in on the home page first. Activity pages get it from `game-gate.js`; `saved-work.js` loads the Firebase Auth and Storage parts itself the first time they are needed.
- **Safety on open:** a saved whiteboard must parse as JSON, be `version: 1`, be the right `kind` and fit the size limit before it is handed to the whiteboard code, which checks every mark again. PDFs are only ever given to pdf.js. Names are always written as text.
- **Limits:** student whiteboard 3 MB, teacher whiteboard 10 MB, picture 2 MB, PDF 25 MB (rules and page agree); 200 files per student and 200 whiteboards per teacher (page only, rules cannot count); 60 folders per class, names up to 40 letters.
- **Tests:** `tests/class-pointer-saved-work.test.cjs`, `-ui.test.cjs`, `tests/class-pointer-home-saved-files.test.cjs`; rules in `tests/storage-rules-emulator.test.cjs` (needs the Firebase emulator).

## Send a whiteboard to every student (issue #835)

The teacher can send the current lesson whiteboard, or a saved whiteboard, to the whole class:

- **Current whiteboard:** classroom toolbar, More, Saved work, **Send whiteboard to students**.
- **A saved whiteboard:** More, My files, My whiteboards, **Send to students** on the file.

Both turn the whiteboard into a picture and open the usual "Send to every whiteboard?" preview in `student-boards.js`.
Nothing is sent until the teacher presses **Send to all boards**. Each student then has the picture locked on their own
whiteboard, with a private drawing layer of their own on top, so everyone gets their own copy to draw on. A student's
marks stay on their own board (the teacher sees them live). The same limits as before apply (a picture the size of one
class picture, and a confirmation if students already have marks).

No new Firebase rules, Storage rules or functions.

- **Each student keeps their own copy.** When the picture arrives, it is saved once in that student's own 📂 My files
  (private, like every file there) as "From your teacher <date time>", and the student sees a short notice. Opening it
  later puts the picture back as the locked background, with the student's own drawing layer on top. If saving is not
  turned on yet, nothing is said and the picture is still on the board; if My files is full the student is told.
- **Every saved teacher whiteboard has a picture.** Save makes a picture of the whiteboard first (made smaller if it is
  too big to store) and refuses to save without one, so any saved whiteboard can be sent from the list.

## Templates and subject folders (teacher)

- **Subject folders:** when a teacher saves a whiteboard they can type a folder (for example Chumash). **My files** lists
  the teacher's whiteboards by folder, A to Z. The folder is just a name written on the file (Storage custom metadata),
  so there are no new rules or data paths. A folder exists while it has a whiteboard in it. **Move to folder** changes it.
- **Templates:** tick *Keep as a template* when saving, or press **Make template** on a saved whiteboard. **Use template**
  puts a fresh copy on the whiteboard that is not tied to the file: Save can only make a new file, never save over the
  template. **Show templates only** filters the list. Templates and folders are the teacher's own; students never see them.

## Student zones on the shared whiteboard

On the teacher's **Whiteboard** (the one every student sees), the toolbar's **▦ Zones** button gives each student their own part of the board.

- **Making zones.** *Draw a zone* (drag a box on the board), or open *Zones…* to split the whole board into rows × columns, or press **One box for each student here** (one box each, given out automatically). The window lists every zone; each one is given to one student, several students or a whole group (a group from 🧑‍🤝‍🧑 Groups) with *＋ Give to…*, and can be taken away again. **Lock all zones** stops every student at once (they still see the board); **Unlock all zones** gives it back. **Remove all zones** frees the board.
- **What a student can do.** Only inside a box that is theirs they can draw, move, resize or take away their marks. A press outside it does nothing and says the part is locked; a line dragged out of the box stops at its edge. Everything else is dimmed for them, with *Your box* and the other boxes' owners named, so they can still see the whole board. A student with no zone can write nowhere while zones are on. The teacher can write, move and erase everywhere.
- **Enforced on the teacher's page.** `classroom.js` checks every new, changed and removed mark of a student against that student's zones (who the student is comes from the connection, never from the message). A student page that has been changed cannot get around it. Without zones on the slide being shown the board is free, exactly as before.
- **Slides, saving and templates.** Each slide has its own zones (a copied slide copies them; a new slide has none). They are saved inside the whiteboard file (`zones` on each page, `zonesLocked` on the file) with who has each zone, so *Save*, *My files*, the automatic save, *Make template* and *Use template* all keep them, and an old file opens with none. A student that joins or refreshes is told their zones again.
- **Not changed.** Private student copies (*Send to class*, Student boards) and Group boards work exactly as before; zones never apply to them. No Firebase rules, Storage rules or functions change.
- **Limits.** Up to 30 zones on a slide and 12 owners on a zone. Students that are on another Fun Torah Tools page (not in the classroom page) are held to their zones by the teacher's page too, but only see the dimming on the classroom page.
- **Code.** `board-zones-core.js` (the rules, no page needed), `board-zones.js` (the teacher's Zones button, window and drawing), `pdf-mode.js` (boxes per slide, saving, the student's guards and dimming), `classroom.js` (checks and messages `lesson-zones`). Tests: `tests/class-pointer-board-zones.test.cjs`.

## Fill-in worksheets (answer boxes on a PDF)

A teacher puts boxes on a PDF, sends it to the class, and each boy fills in his own copy. It builds on the PDF worksheets that already existed (PDF Library, **Send to class**, the student's My files).

- **Teacher.** On the start screen (and in **Teach from**) there is a **Fill-in worksheet** choice. It opens the worksheet list: pick a PDF from the library or **New worksheet from a PDF on my computer** (up to 25 MB, 60 pages). The editor shows the page. Pick **Typed answer**, **Checkbox** or **Drawing area**, then drag on the page where the boys answer (a single click makes a usual-sized box). Click a box to type a label, move it, resize it from the corner, copy it or delete it (Delete key, arrow keys nudge). Up to 120 boxes. **Save** keeps it in the PDF Library to use again (the list shows "4 answer boxes", and **Edit boxes** reopens it); **Save and send to class** saves and asks the usual "Send to the class?" question (subject, important).
- **Where the boxes live.** Inside the PDF file itself: one comment line after the last `%%EOF`, with the end of the file repeated after it so every reader still finds `startxref` (`worksheet-fields-core.js`, `writeFields` / `readFields`). The PDF opens normally anywhere. The sent copy, the boy's copy in My files and the library file all carry the boxes, so **no server, Storage rule or database change was needed**. Library files cannot be overwritten (the rules allow only new files and detail changes), so saving writes a new library file and deletes the old one.
- **Student.** Opening a worksheet from My files shows the boxes over the page (`worksheet-fill.js`): typed answers (right to left or left to right by what is typed, so Hebrew and English both work), a tick box, and a drawing area (mouse, finger or pen, 🧽 clears it). A "2 of 4 answered" chip counts them. Nothing needs saving by hand: a moment after he stops, the worksheet saves itself in his own My files (the first time a new file, then the same file), and the button says **✓ Saved**. Leaving waits for the save. Only the pages that changed make new pictures. The usual drawing toolbar stays folded up for worksheets with boxes (the pencil opens it). A worksheet with no boxes works exactly as before.
- **What is saved.** The student's worksheet file (`kind:'worksheet'`) gets an `answers` object next to `marks`: `{text:{id:string}, check:{id:true}, draw:{id:[{p:[[x,y],...]}]}}`, checked again on open (only boxes that exist, the right kind, 1,500 letters, 60 lines of 300 points). The page pictures the teacher sees have the answers drawn in (blue ink).
- **Teacher looks and marks.** **My files → Student files →** the boy → **View** shows every page with his answers (read only, as before). **✏️ Mark** opens his pages on the teacher's whiteboard with the red pen, so ticks, circles and comments use the normal tools; the whiteboard saves itself in the teacher's own files. Nothing is sent to the boy and his file does not change.
- **Limits and notes.** Marked copies are in the teacher's files only (the boy does not see them yet). The page picture of a worksheet is made at about 1,100 px wide. Opening a saved worksheet resumes on the page he left.
- **Tests.** `tests/worksheet-fields-core.test.cjs` (boxes, the PDF line, answers, limits). Browser: `e2e-staging/worksheet-fill-in.spec.ts` (teacher builds, saves, reuses and sends; two students fill in, in Hebrew and English; autosave and reopen on another computer; teacher views and marks), run on a staging preview with the fictional TEST-ALEF accounts.
