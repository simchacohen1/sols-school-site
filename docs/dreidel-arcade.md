# Dreidel arcade (Multiplayer Center)

Seven Chanukah games in the Multiplayer Center, 2 to 6 boys, or one boy against the computer. They are ordinary
arcade rooms (same create / join / invite / late-join "next round" / class lock / linked-lobby / Game Center points rules as
Connect 4, Uno and the rest). Game points are Game Center points only, paid by the existing completion settlement; the "gelt"
inside a game is only a score.

| Key | Name | Rounds | Skill |
| --- | --- | --- | --- |
| `dreidel-classic` | Dreidel Classic | 5 (turns) | Strong, steady spin sees up to three faces and keeps the best (ג > ה > נ > ש) |
| `dreidel-battle` | Dreidel Battle | 3 | Aim direction and charged power; hit rivals, do not fall off the rim; last one spinning wins |
| `dreidel-target` | Dreidel Target | 5 | Power sets distance, aim sets direction, straightness sets scatter; closer to the center scores more |
| `dreidel-longest` | Longest Spin | 3 | Spin time = power x steadiness |
| `dreidel-bowling` | Dreidel Bowling | 5 | Aim down the lane; pins fall in chain reactions |
| `dreidel-gelt` | Gelt Grab | 3 | Aim and charged power set speed and time; then steer live to collect gelt |
| `dreidel-letter` | Letter Hunt | 6 | Stop the turning dreidel on the called letter (timing) |

## How it works

- `backend/functions/dreidel-engine.js` holds all the rules. The Cloud Function (`multiplayerGameAction`, through
  `multiplayer-games-core.cjs`) settles every round with it, so a boy cannot make up a score: the browser sends only a
  clamped spin `{ power, aim, steady }` (plus `tapMs` for Letter Hunt and a `steer` string for Gelt Grab). The browser loads the
  same file to draw the round setup (target, pins, gelt, called letter) and to steer.
- A round resolves when every boy has spun. If a boy does not, any screen sends `timeout` after the timer and he scores 0 for
  the round. A boy who left does not hold the game. The computer plays by the same rules (`botInput`).
- Spin input is one control in every mode: point the mouse (or finger) where you want to go (an arrow from the dreidel shows
  it = aim), hold the mouse button / finger / space bar so the power bar fills up and down, and let go (the bar level = power;
  letting go in the golden zone = steady). A two-second "Aim, hold, let go!" hint shows before the first turn. Letter Hunt keeps
  its tap / STOP timing. The strength bar shows the spin so boys can learn to improve.
- `multiplayer/dreidel.js` (+ `dreidel.css`) is the 3D table (three.js, vendored in `vendor/three/`), sound is synthesized in the
  browser. It is only downloaded for the Dreidel games.

## Teacher on/off panel

On the Multiplayer Center page the teacher sees "Turn games on or off for this class" (every game, grouped, with All on / All off).
Stored at `multiplayerCenter/workspaces/<ws>/classes/<class>/disabledGames` (written only by the function, read live by the
class). A game that is off disappears from the boys' list, the invite picker and waiting-game invitations, and the server refuses
`create`, `join`, `spectate`, `quick-play` and `send-invite` for it (a game already under way is not interrupted). The teacher still
sees every game, marked "Off for students". For linked classes each boy follows his own class's switches. Race games and the
playground games are hidden from the list the same way (their pages are not otherwise blocked).

## Tests

- `node --test tests/dreidel-engine.test.cjs` (rules, bots, switches core).
- `e2e-staging/dreidel.spec.ts`: Playwright on a staging preview (`FTT_DREIDEL_PREVIEW`): teacher panel, all seven modes with three
  boys in one class plus one boy alone against the computer, late joining, class lock.
