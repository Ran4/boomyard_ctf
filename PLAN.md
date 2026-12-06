# Boomyard — plan

Boomyard (working title) is an original grid-bomber arena game in 16-bit console style:
raccoons in ponchos, firework bombs, a walled garden. It plays in the classic genre way —
lane-snapping movement, fused bombs, chain reactions, crates hiding pickups — but the name,
characters, arena and art are its own. The end goal is the capture-the-flag mode described
in `initial_prompt.md`.

## Where it stands (slice 1)

- Loads straight into a round: you (red, top-left) and three CPUs that stand still.
- Player one: arrow keys to move, Z to lay a bomb. X, C and V are claimed as player one's
  other three buttons and do nothing yet.
- A round opens with "READY", then bombs block, explode, chain, burn crates and pickups,
  and knock out anyone in the blast.
- All ten pickups can be collected and show in the status bar. Only "+1 Bomb" does anything.
- Round ends when you or all three CPUs are out; a result window appears and any key restarts.
- No sound yet.

```
make build   one self-contained page, out/index.html (39 kB)
make run     hot-reloading dev server on port 47816, opens Firefox
make test    simulation tests (node, no browser)
make smoke   plays the built page in headless Chrome, screenshots to out/shots/
make check   type-check
make art     generate missing raw art and re-slice it
```

### The look

A 256 x 240 screen of 16 px tiles, enlarged by a whole number of pixels with hard edges.
Sprites sit on whole pixels and animate by frames (walk cycle, bomb pulse, blast stages,
crumbling crate); nothing is rotated, scaled or faded. Text is a 5 x 7 bitmap font, and the
status bar and result window are drawn on the game screen itself.

The art comes from `gpt-image-2.5-sunburst` and is turned into real low-resolution sprites
by `tools/process_art.py`: it finds the grid of big squares the model drew, reads one colour
per square, and reduces each sheet to a small palette. The four player colours are a palette
swap of the hero's magenta poncho, done at load time. Blast tiles are drawn by rule in the
same script. `uv run tools/process_art.py --preview` writes enlarged previews to
`art/preview/`.

### The code

`src/sim/` is the game itself — pure, integer-only, 60 ticks a second, seeded, no DOM — so
it can be tested headlessly and later driven by AI or a network. `src/render/` draws it,
`src/input.ts` feeds it, `src/config.ts` holds every tuning number. Add `?seed=7` to the
URL to replay one arena.

## Next steps

### S1. Feel pass

Timing and movement now follow numbers measured frame by frame from your own cartridge dump
in `original_rom/`, run in a headless emulator. Only mechanics numbers were taken from it -
no graphics, music, level data or code. They are in `src/config.ts`, each marked "measured"
or "mine":

| | |
|---|---|
| Walking | 1.25 px a tick (4.7 tiles/s), no acceleration |
| Bomb fuse | 120 ticks (2.0 s) from the press to the blast |
| Blast | 31 ticks, full length at once, deadly throughout |
| Chain reaction | 7 ticks |
| Crate | gone, pickup showing, 44 ticks after the blast |
| Start of round | about 152 ticks before anyone can move |
| Knock-out | about 118 ticks of animation; round ends 256 ticks after the deciding one |
| Start stats | 1 bomb, blast 2 tiles each way |
| Hit test, bomb tile | the tile under your centre point |

Lane snapping is the measured rule too: with the way ahead open you walk on and drift on to
the lane in the same tick (a diagonal cut round the corner); pressing into a pillar
off-centre only lines you up with your own tile; pressing into the outer wall does nothing.

Less certain, and worth your eye:

- Two keys held. Measured from about 25 traces: you keep going the way you face until the
  other key's lane opens, then turn. While the key you face is held and fully blocked, the
  other key is ignored (`blockedFacingKeyWins` in the config switches that off). "One turn
  per tile" is my addition to stop two keys trading places at an open crossing.
- Not measured: whether crates and bombs line you up like pillars do (here they do), whether
  a burning crate is solid (here it is), whether a late knock-out turns a win into a draw
  (here it does), speed beyond one pickup, blast pickup steps, caps.

The emulator scripts and two savestates are in `original_rom/measure/` (not in git), for
measuring kick, throw and the rest when those pickups are built. They run with
`uv run --python 3.12 --with stable-retro --with numpy --with pillow python <script>`.

After that it needs you at the keyboard to say what still feels off.

### S2. Make the pickups work

Blast range, speed, kick, mitt (pick up and throw), remote detonation, pierce, shield, ghost
(walk through crates), jinx (random handicap) — each with simulation tests, and each wired
to player one's X, C and V buttons where it needs one.

Whether a knocked-out player's pickups return to the arena in the ordinary mode is to be
measured from the ROM; in capture the flag they do not (S7).

### S3. Real multiplayer on one machine

- Two to four humans: a second keyboard set plus gamepads (Gamepad API), with a join screen:
all four "bombermans" are shown in a column to the left, then there's three columns "off/Player/CPU"
that any player (p1-p4) can change. There's a single cursor. The cursor is on a row, then you press
left/right to pick between off/Player/CPU (no wraparound),
and up/down to go to previous/next cursor (with wraparound)
- Win rule becomes last one standing (it is written from player one's point of view today),
  with match score across rounds.
- Round timer (measured: starts at 2:00, one tick a second), and the arena closing in when
  time runs out.
- A small menu: players, CPUs, rounds to win.

### S4. CPU players

Danger map (which tiles will burn, and when), flee, lane path-finding, crate farming, then
hunting. Because the simulation is deterministic and headless, AI can be soak-tested by
running thousands of CPU-vs-CPU rounds in `make test`.

### S5. Sound

Sound effects and music from ElevenLabs (`ELEVENLABS_API_KEY`), in keeping with the 16-bit
look, played with WebAudio and inlined like the art. The simulation already emits an event
for every sound cue (bomb placed, explosion, crate gone, pickup, knock-out, round over).
Music will be by far the largest thing in the file, so it gets a size budget.

### S6. More art

Blast and knock-out frames drawn rather than made by rule, a title screen, a favicon. The
hero sheet is 22 x 28 px, a little bigger than the image model was asked for; a hand
clean-up pass would sharpen it.

### S7. Capture the flag

From `initial_prompt.md`: a flag spawns in the middle and jumps two tiles when a bomb goes
off near it; two to four teams of one to three players each own a corner and try to get the
flag out of the arena; a knocked-out player respawns after 8 s with no pickups. It builds on
S3 (several players) and S4 (CPU players).

Decided:

- **The flag is solid**, like a bomb. Nobody can walk on to its tile, so no bomb can be
  laid there.
- **Moving the flag.** It moves only when a blast actually reaches its tile, and then jumps
  two tiles in the direction the blast is travelling, straight away from the bomb. A bomb
  that is merely close - diagonal, or behind a pillar or crate - does nothing to it.
- **Flight.** A jump is slow: it lasts longer than a blast does (31 ticks), so the explosion
  that launched the flag is over before it comes down. Nothing touches it in the air. If it
  comes down in another blast that is still burning, it jumps again.
- **Two blasts in the same tick.** At right angles, the flag jumps diagonally. From opposite
  sides they cancel, and the flag hops straight up and comes down on its own tile. (The
  same hop is what happens if a bomb ever does end up on the flag's tile.)
- **Landing.** If the tile it would come down on is taken - pillar, crate, bomb or player -
  it bounces on one more tile, and keeps bouncing until it lands on a free one, the way a
  thrown bomb does.
- **Outer wall.** A flag that goes through the outer wall comes in again on the opposite
  side, as a thrown bomb does. To be tried and maybe changed: with four players it could
  make it too easy to hand the flag to someone else.
- **Scoring.** A team's goal is the two pieces of wall next to its corner tile, and the
  corner between them for a flag that leaves diagonally. A flag going out there scores
  for that team instead of coming round. The first team to 3 captures wins the match.
- **Knock-outs.** Out for 8 s, then back with no pickups. The pickups you had are gone;
  they do not drop where you fell.
- **Players.** Up to four for now, so the arena and the 256 px screen stay as they are.
  Seats without a human are CPU players. Online play comes later (S9).

Assumed until it can be tried: a diagonal jump is two tiles on each axis, and a jump lasts
about 40 ticks (a number in `src/config.ts`).

Before building: measure from the ROM how a thrown bomb bounces over taken tiles and what it
does at the arena edge, so the flag does the same.

### S8. Polish

Pause, key rebinding, fullscreen, settings that persist.

### S9. Online play (later)

Wanted eventually, not now. Peer-to-peer WebRTC would keep the single-file build, and the
fixed-tick deterministic simulation was built with that in mind.
