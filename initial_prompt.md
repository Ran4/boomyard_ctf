The OG Super Bomberman for SNES is a super fun multiplayer game.
I've played it hundreds of hours, mostly 4 players on
the "default" main map (that has nothing special going on about it).

Write a bomberman clone that is a 1:1 remake of the og one (but with new art).

Only multiplayer, and only the OG map.

Make sure the game feel is the same - like how the player snaps to paths, the same
delay before a bomb explodes etc.

Later, we'll add a CTF mode to it.

* Use gpt-image-2.5 for art, you have an OPENAI_API_KEY in .env
* Use elevenlabs for music and sound effects, you have an ELEVENLABS_API_KEY in .env

## Technology

Write it in typescript - the goal is that it should be possible to distribute it
as a single .html file (but during development it's probably better to have it as separate
typescript files.

* `make build` generates the single html page to out/
* `make run` runs a hot-reloading server and opens the page in firefox


## The CTF game

A flag spawns in the middle.
It can be moved by exploding bombs near it (it "jumps" over 2 steps).

Between 2 and 4 teams (with 1-3 players each) try to move it outside of the gamefield.
Each team has a corner (2 teams = top-left and bottom-right corner).

If a player dies, they stay dead for 8 seconds, then respawn (with no powerups)


---

Start with just a slice of the game:

* Loading directly (no menu) into with 3 CPU - no AI yet.
* The first player can control the character and put down bombs, the bombs explode etc.
* We can pick up all the powerups, but the powerups don't work yet (other than the "more bombs at a time"
  powerup), they're no-op.
* When all other NPCs are dead, or the first player is dead, a window pops up then any button makes
  the game restart.
* No music or sound effects

Plan out the next steps too.
