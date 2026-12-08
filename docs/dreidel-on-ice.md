# Dreidel on Ice (Multiplayer Arcade) - work in progress

New real-time multiplayer game, up to 12 boys, same family as the Playground games (browser-run, rooms in
`multiplayerCenter/.../games/dreidel-ice/rooms/{code}`, no server in play, no database rule change).

Rules: hold to charge, release to spin (stronger spin lasts longer but slides faster toward the edge). While spinning, tap to nudge
the dreidel back toward the center, which slows the spin a little. Sliding off the ice or stopping is out. Last one spinning wins.
Boys who join a round in progress spectate until the next round. Respects the site/class lock and the teacher's games lock.
