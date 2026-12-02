# Dreidel arcade (Multiplayer Center)

Nine Chanukah games in the Multiplayer Center, 2 to 6 boys, or one boy against the computer. They are ordinary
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
| `dreidel-distance` | Dreidel Distance | 4 | Aim down a runway: the dreidel that travels farthest (measured where it stops sliding, or stops spinning upright if that comes first) wins |
| `dreidel-championship` | Dreidel Championship | until one boy is left | A tournament through the other modes with three chosen dreidels per boy (see below) |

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

## Dreidel types and the physics

Every boy plays a dreidel he chose before the game (regular games: one; a boy who joins late plays the default, Classic Wood, unless he
picks while waiting in line). Eight types (`DREIDELS` in `dreidel-engine.js`) differ in **real properties**: mass, body size (half-width R),
tip radius and imbalance (how far the centre of mass is off the axis). The four bars on the cards (Spin, Power, Aim, Speed) are
**measured** from `backend/functions/dreidel-physics.js` under one standard test and scaled 15..100 across the catalog, never typed in.
No dreidel is best at everything (a unit test checks no type is beaten on every bar and none leads on all four).

`dreidel-physics.js` (pure functions, loaded by the Cloud Function and by the browser) simulates:

- **Spin decay**: tip friction (flat tip torque (2/3)·μ·m·g·r, so the spin rate falls by (4/3)·μ·g·r/R²), air drag (∝ R³ω²/m) and extra loss
  while it wobbles.
- **Standing up**: a top stays upright only above the gyroscopic limit ω_c = 2·sqrt(m·g·h·I₁)/I₃; below it, it falls over (the end of its spin).
- **Wobble and drift**: imbalance makes it wobble and walk sideways, more as it slows, turning at the precession rate m·g·h/(I₃ω).
- **Sliding**: the felt drags harder on a heavy dreidel (it presses deeper) and on a wide tip, so heavy dreidels and wide tips slide less far.
- **The hand**: the same push and twist for every dreidel (impulse and angular impulse), so a heavy or big dreidel leaves slower and spins up less than
  a small one (which is why smaller ones are more stable and spin longer); no hand spins anything faster than a cap.
- **Collisions**: momentum is shared by mass (heavy hits harder and keeps going), and every hit drains spin by 2·μ_c·j/(m·R) (small light ones lose more).

Each mode uses the sim: Target and Distance throw it over the felt, Longest Spin is the upright time, Bowling is a slick lane with ten 20 g pins,
Battle is a polished bowl where dreidels collide, Gelt Grab uses the dreidel's speed, tip (turning) and spin time, Letter Hunt its turning
speed (heavy ones turn slower and slow down as their spin runs out), Classic its balance. The server settles every round with the same code, using
the dreidel chosen before the game (`state.picks`): the browser never sends which dreidel to use, except `slot` in the Championship, which the
server checks against the boy's living dreidels.

## Choosing dreidels

- Start menu (before a room exists): the boy picks his dreidel (three for the Championship); it travels with `create` (`dreidels`). A game against the
  computer starts the moment the room opens, so this is its only chance. The computer picks for itself (seeded).
- Lobby: `action: 'dreidel-pick'`, `move: { dreidels: [...] }`, allowed while the room is in the lobby/countdown, or for a boy waiting in line for the
  next game. The Championship `start` waits until every boy has chosen on purpose (`state.picked`).
- Later games in the same room (next round, queued boys) keep the previous picks.

## The Championship

2 to 6 boys, or one boy against the computer. Before it starts each boy sees the first rounds coming up and picks three dreidels (any mix, or one
three times); they are fixed for the whole tournament. The room's seed fixes the order of the modes (`champSequence`: target, longest, distance,
bowling, battle, gelt, letter, each once, in a seeded order, then again). Each round every boy still in plays one of his living dreidels (`slot`
0..2); the round is resolved by the mode's resolver and the **bottom half of the field (at least one)** loses the dreidel it played. A boy with
no dreidel left is out and can only watch; a boy who leaves loses all three. The last boy with a dreidel wins. Game Center points are paid by the
normal completion settlement (winner and players). A boy who joins while a Championship is under way waits for the next one.
`multiplayer/dreidel.js` shows each round with a regular round screen (one per round), the boy's three dreidels to choose from, and who was knocked out.

## Teacher switches

Both new games are in `ALL_GAME_KEYS` (28 games now), so the teacher's on/off panel lists them (and the server refuses them when off) with no other change.
