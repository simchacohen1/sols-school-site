# Chayus Meter (#802) — pages-only version

**Status: on the ET and WT Davening pages on branch `feat/chayus-meter-pages-only`. Not merged, not deployed.**

A boy may turn on his microphone during davening and see that he is davening **steadily**. It never rewards loudness. This version runs entirely in the page: no server, no database, no network requests.

## What the boy sees (`panel.js`)

- The microphone is **off** until he clicks "Turn on My Chayus Meter". The browser asks permission every time.
- A flame inside a ring. It is driven only by "is a voice heard" and "how steadily over about the last quarter minute" (`meter.live()` in `core.js`). Loudness is not an input, so a quiet voice and a shout draw the same picture. Very loud input only shows "A comfortable voice is perfect. No need to be loud."
- No score or percentage is ever shown to the boy.
- It adjusts to each boy's own microphone: in the first few seconds it measures that boy's room sound (a low percentile, so one dropped sample cannot spoil it) and keeps learning his own voice level, then counts speech that is clearly above HIS background (about 7 dB), never a fixed loudness. A weak microphone or a soft voice counts the same as a strong one.
- Only speech-like sound counts (`spectralFeatures` / `isSpeechLike` in `core.js`): most energy in the voice band and a harmonic, not flat, spectrum; sound that never varies at all (a tone, a hum, a fan) is not speech. Broadband noise and rumble are tuned out. Music with a changing volume can still look like speech: this is not validated on real microphones yet.
- Counted time is exactly 1 second per second of voice. It used to count up to 2x for a voice well above the bar. That also let a boy double his time by muting the class audio, which dropped the echo bar and pushed his voice into the 2x range. Muting (or volume 0) now keeps the same bar, and loudness never adds time.
- A boy whose microphone is silent (muted or unplugged) or very weak sees a hint on his own screen (`live().micHealth`). A normal quiet davening voice registers; a noisier room needs a clearer voice. A steady background sound (a fan, or davening from the speakers) is learned as background and fades out.
- A short word of encouragement about every 2.5 minutes of measured davening.
- **Pause**, **Resume** and **Turn microphone off** at any time. Hiding the tab or a disconnected microphone pauses the meter. Turning it off starts completely fresh next time.
- Denied or missing microphone: the meter stays off, davening works as normal.

## Privacy

Sound goes only into a local analyser. There is no recorder, no peer connection, no socket and no `fetch` in `panel.js` (a test enforces this). Nothing is saved to the browser either. Raw audio and transcripts do not exist beyond the current instant.

## Independent of Chazzan

The panel shares no state, audio or microphone with the player or with any Chazzan feature. It is added after `<main>` and does not touch the page's own scripts. Chazzan (#799) is not on main yet; when it lands, Chayus needs no change.

## One screen with the player, and the live view for the teacher (`davening-sync/sync.js`)

On the ET and WT Davening pages the meter now sits inside the player's card.

- **Student:** sees what the teacher is playing (track, play/pause, position, speed) and hears it in step. He controls only his own volume and mute. His meter works as above (microphone off until he turns it on).
- **Teacher:** keeps the full player. Choose a class and "Students follow my player" publishes the player's state to `classes/<class>/access/daveningPlayer/<et|wt>` (teacher write, class read; the same access Follow the Teacher uses).
- **Live meters:** while a boy's meter is on, a status word, a yes/no "voice heard" and a steadiness rounded to 5% are written to `daveningLive/<class>/<student>` for his teacher. No sound, no samples, no text. It is removed when the meter goes off or the page closes. `panel.js` still makes no network calls: it only announces the status as a page event, and `sync.js` does the writing. **HIGH RISK:** this path needs the database rule in `firebase-rules.json` / `firebase-rules.hardened.json` (a student may write only his own entry; only the class's teachers read it). Not deployed to live.
- A visitor who is not a signed-in student or teacher gets the old stand-alone page.

## Not built yet (second step, needs the owner's OK)

**Teacher summary per boy.** Each boy's numbers stay on his own computer, so nothing reaches the teacher yet. `teacher-preview.html` shows the intended layout with fictional names only. Delivering real summaries needs a server piece (signed-in student identity, class isolation, bounded aggregate storage, retention), as in closed draft PR #800. That is high risk and is deliberately not part of this change. No points are ever automatic; the teacher decides in Student Rewards.

## Files

- `core.js` — the meter engine: room-noise calibration, yes/no voice activity, steadiness, pauses, summary numbers, and `teacherRows` for the future teacher view.
- `panel.js` — the student panel mounted on both Davening pages.
- `teacher-preview.html` — fictional layout preview of the future teacher summary.

## Tests

- `node --test tests/chayus-meter.test.cjs` — meter logic, plus a check that `panel.js` makes no network or recording calls and both pages load it.
- `e2e/chayus-panel.spec.cjs` (Playwright, Chromium) — runs the real ET and WT pages with a generated speech-like tone as the microphone: click-to-start, quiet vs. loud look the same, pause/resume/off release the microphone with no network calls, denied or missing microphone, and encouragement at about 2.5 minutes.

**Not verified:** a real microphone on real school computers. In particular, davening audio playing from the speakers may be picked up as voice; the browser's echo cancellation is on, but this needs a real-room check.
