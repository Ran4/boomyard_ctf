# Boomyard — plan

Boomyard (working title) is an original grid-bomber arena game in 16-bit console style:
a bear cub, a duck, a fox and a raccoon in ponchos, firework bombs, a walled garden. It plays in the classic genre way —
lane-snapping movement, fused bombs, chain reactions, crates hiding pickups — but the name,
characters, arena and art are its own. The end goal is the capture-the-flag mode described
in `initial_prompt.md`.

`docs/gdd.html` is the game design document: the rules as they are, with drawings, and the
design of what is still to come. This file is the order of work.

## Where it stands (S1 to S7 built, cuffs, the flop, punching players, jinx football, shield cover, doomed eyes, jinx looks, dunce cap, fast forward, blocks to the last tile, stop the music, powder keg)

- It opens on a title screen; any key or button goes on to the join screen (and lets the
  browser play sound).
- The join screen: four seats, each OFF, PLAYER or CPU; mode (battle, capture the flag or
  powder keg); hurry (blocks or music, 7 December);
  teams (capture the flag only); CPU level; rounds to win (1 to 9); START. There is one
  cursor and every keyboard set and gamepad moves it: up and down go round, left and right
  stop at either end. The first button or Enter starts the match, which needs two sides.
  It comes back as it was left (7 December): every change goes to the browser's
  localStorage, and so does sound off or on.
- Two to four players on one machine. The first human plays with the arrow keys and
  Z X C V, the second with I J K L and Q W E R. Gamepads (d-pad or left stick, and the four
  face buttons) go first to humans who have no keys, then to the first two as an
  alternative. The join screen says what each player holds.
- The four buttons are the same on every device, in this order: lay a bomb, mitt (punch),
  remote, stop a kick. M turns the sound off and on.
- **The flop** (7 December, suggestion 23 of `features/100_suggestions.html`, your way: no
  pickup, everybody can): the fourth button twice within 15 ticks throws you two tiles
  forward on your belly in 8 ticks, and then you lie there for 48, legs going, whatever you
  press. It stops short of walls, crates, bombs and the flag; a dive into a player floors
  you both. CPUs use it when no walk gets clear of a blast in time. Mine: the 15 ticks, and
  that the tackle stayed in (the suggestion had it; say if it should go). Its lying-down
  frames are made by rule from the walk cycles and its sounds are borrowed (punch, flag
  landing, wall block): there is no `.env` with the art and sound keys on this machine, so
  nothing new was drawn or recorded.
- **The Mitt punches players too** (7 December, suggestion 24 of
  `features/100_suggestions.html`, with its numbers; team-mates too, as you asked): with no
  bomb on the tile ahead, the punch finds whoever stands there and knocks them a tile on in 8
  ticks, then they see stars for 24, rocking under three circling stars, and nothing they
  press counts, a jinx's bombs included. Blasts and pickups catch them on the way; nobody is
  punched twice within 90 ticks; someone in a flop is under the punch. CPUs of levels 3 and
  4 punch a rival into a blast that is coming (in 5000 soak rounds: 5591 punches, 2713 of
  them ending in a knock-out; rounds are a little shorter and fewer are drawn). The stars are drawn by rule in the art script; the hit's sound is
  borrowed (the wall block's thud), as the sound service's key is switched off in `.env`.
- **Jinx football** (7 December, suggestion 25, with its numbers): a blast no longer burns
  a lying jinx but sends it two tiles on, on the flag's path (diagonally, over the outer
  wall, off again in a blast still burning), 24 ticks in the air; it bounces on a tile at a
  time off anything taken, and coming down within 15 px of a player it is theirs. The Mitt
  punches a lying jinx three tiles. CPUs keep off where one is coming down, and like a
  bomb that sends one on to a rival. The sounds are the flag's.
- **Hide behind the shield** (7 December, suggestion 27): a shield is carried in plain sight,
  and a blast stops at the player holding one, as at a pickup or the flag - the shield is
  used up, and whoever stands behind is safe. During the 2 s blink after, every blast stops
  there at no cost. Where the centre is when the bomb goes off is what counts, so the holder
  can step aside on the last pulse. CPUs still treat players as see-through, so they never
  count on cover. The held shield is drawn by rule in the pickup's colours.
- **Your character gives up first** (7 December, suggestion 61, but only the eyes, as you
  asked: no arms up, no knees knocking, no waving): when walking can no longer get a player
  clear of the blast coming to their tile, their eyes go wide - white with a pinprick pupil -
  while they still steer. Checked every 4 ticks with the CPUs' danger map at full strength
  and no margin, doomed at two checks running; only fuses count, and a shield, a flop or
  seeing stars means never doomed. A kick, punch, remote or flop that gets them out after
  all snaps the eyes back at the next check. The sweat drop, the gulp and the "!?" after an
  escape went with the arms; say if you want any of them. The eyes are drawn by rule over
  each character's sheet; who is doomed is kept outside the world, for the screen only.
- **Each jinx's own look** (7 December, suggestion 64, the looks only, as you asked: no
  "AH...", "ACHOO!" or sneeze): Slow drags an iron ball on a chain; Hasty trails speed lines
  and walks three times as fast; bombs that Dropsy and Hasty lay by themselves fall out of
  the poncho with a sweat drop; Weak's bombs stay the smallest pulse frame; No bombs lets a
  moth flutter out at a press of the bomb button (a new `noBomb` event, no sound). Unseen
  has none. The label naming a caught jinx stays. Ball and moth are drawn by rule.
- **The travelling dunce cap** (7 December, suggestion 65): a match has one. Knock out
  yourself or a team-mate with your own blast (the bomb's owner, or its last kicker or
  puncher; a chain counts for whoever started it; where blasts overlap a rival's counts
  first) and it hops on to your head with "OOPS!"; it stays on into the next rounds until
  somebody else blunders, your blast gets a rival, or you (your team) take a round, when it
  tumbles off. Wall blocks and time up give none. A small one on the status-bar face and in
  the result window. DUNCE CAP on the mutators page (on to begin with; not a row of the
  join screen itself, which is full) and `&cap=0` switch it off. Drawn by rule; the sad
  trombone and party toot are borrowed (the draw jingle and the respawn pop) since the
  sound key is off - say if you want them made.
- **Fast forward** (7 December, your wish): once the last human is out and the CPUs fight
  on, the round runs three times as fast while a human holds one of the four buttons down,
  with "X3" in gold right of the clock; let go and it is back at its own pace. Mine: for the
  first half second after the last human went down a held button does not count (the bomb
  button mashed while going down); it works in the wind-down after a deciding knock-out
  too; in capture the flag it waits until nobody is coming back (sudden death). The music
  keeps its own pace, and the sound effects come three times as thick.
- **Battle.** A round opens with "READY"; the last one standing wins it. The clock starts
  at 2:00. At 1:00 "HURRY!" goes up and the arena fills with wall blocks, ring by ring, on
  to the very last tile (7 December, your wish: it used to stop after the outer two rings,
  as the cartridge does); the last lands at about 0:16, and once one player is left they
  stop. At 0:00 everyone left is knocked out and nobody wins.
- **Stop the music** (7 December, suggestion 100 of `features/100_suggestions.html`, a new
  choice on the join screen: HURRY BLOCKS or MUSIC). With MUSIC nothing closes in: 4 to 10 s
  after "HURRY!", and then every 10 to 16 s (start to start, seeded), a record scratch, the
  music stops, "SIT!", and pink cushions drop, one fewer than there are players standing -
  none within 3 tiles' walk of anyone, everyone with one within 8 as far as the lawn
  allows. 4 s of silence with a clock ticking; whoever's centre gets to a cushion first sits
  (drawn 3 px higher, the cushion's front over the feet), and it is solid to everyone else
  until they get up or are knocked out. A kicked bomb stops on a free cushion and keeps it.
  Then a wall block on everyone not sitting, where they stand, for good, and the music
  comes back. CPUs run for the nearest cushion they get to first and sit tight (in 40
  four-CPU rounds they sat on 94 % of the cushions at the drop). Mine: two arriving in the
  same tick - the one nearer the middle sits and the other is put back a tick; when no
  cushion can be brought within 8 of somebody, the nearest there is to them. The cushion
  is drawn by rule after the suggestion's own drawing; the scratch, the tick and the pomf
  are new sounds from the sound service, unheard.
- **Powder keg** (7 December, suggestion 97, the third entry on MODE): a battle in turns of
  BUILD 6 s, then every bomb lit at once with a 3 s fuse counted out loud - 3 as they light,
  2, 1 - the blast right after the 1, and 2 s of rest: 11 s from one blast to the next (the seconds to the blast start on 9). The
  count being the fuse is your change (the suggestion had 10 s of BUILD with the count in
  it, then LIGHT! and a 2 s fuse: 14 s). Bombs are laid only in BUILD, grey and unlit, the
  fuse standing still (kick them about). The seconds to the blast show left of the clock,
  grey while bombs can be laid and gold for the 3, 2, 1, which also come up big with a
  beep; the tune gives way to a fuse hiss until the blast. Everyone starts with three bombs
  and the Kick; the Kick, Mitt and remote under the crates are bombs instead. HURRY! as in
  a battle, blocks or music. CPUs take an unlit bomb to go off when the bombs are due to be
  lit plus the fuse, and lay only in BUILD. The grey bomb is made by rule from the bomb's
  frames; the beep and the hiss are new sounds, unheard.
- **Team battle.** A battle with teams chosen on the join screen: teams start together in
  a corner, and the last team standing takes the round.
- **Capture the flag.** Teams blast a flag across the arena and out through their own
  corner's goal, or on to its corner tile; a capture takes the round. Knocked-out players
  are back after 10 s, until
  the clock runs out; then it is sudden death (S7 below).
- **Mutators and random events** (7 December, your rules): the join screen's MUTATORS row
  opens a page with CUFF MODE (each team chained together all match, in capture the flag
  and team battles), CHAIN LENGTH (1 to 8 tiles, starting on 4: your numbers; it is the
  cuffs pickup's chain too), RANDOM EVENTS (on to begin with) and DUNCE CAP (on). CPU team-mates cope with
  a chain of 2 or more; on a 1-tile chain they barely leave their corner, since neither
  follows the other - a change to the CPUs if you want it. The one random event so far:
  cuff mode, in 2 capture-the-flag matches in 100 that have a team of two, announced with
  "RANDOM EVENT: CUFF MODE!" as the match opens.
- The result window shows the score; "PRESS ANY KEY" appears after two seconds, and until
  then a press does nothing. The first to the rounds (or captures) needed takes the match,
  and any key goes back to the join screen.
- Nine pickups, all working (S2 below). The ninth, the **cuffs** (7 December, suggestion
  28 of `features/100_suggestions.html`): a chain to the nearest rival for 10 s; neither
  can get more than 4 tiles from the other (5 at first; now CHAIN LENGTH on the mutators
  page, which starts on 4).
- Seats set to CPU play for themselves, at a level from 1 to 4 (S4 below). The join screen
  starts on 2.
- A knocked-out player flashes white, then floats up as a half see-through angel.
- Sound effects and music (S5 below). Nobody has listened to them yet.

```
make build   one self-contained page, out/index.html (944 kB, of which sound 757)
make run     hot-reloading dev server on port 47816, opens Firefox
make test    simulation, capture-the-flag, CPU, join-screen and match tests (node, no browser)
make soak    5000 CPU-against-CPU rounds, about two minutes
make smoke   plays the built page in headless Chrome, screenshots to out/shots/
make check   type-check
make art     generate missing raw art and re-slice it
make sound   generate missing sound effects and music
```

Add `?seed=7` to the URL to replay one arena, and `?seats=hcco` to skip the title and the
join screen (one letter a seat: h human, c CPU, o off; `&rounds=2` for the rounds to win,
`&level=4` for the CPU level, `&mode=keg` for powder keg, `&hurry=music` for stop the
music, `&mode=ctf&teams=0101` for capture the flag and who is with
whom, `&cuffs=1` for cuff mode, `&chain=3` for the chain's length, `&event=cuffs` for the
random event for certain, `&events=0` for none, `&cap=0` for no dunce cap). Such a match takes nothing from the
remembered join screen.

Not tried, because it needs you: the sound (by ear, the cuffs' clink, clank and unlock too, the three the flop borrows and the thud a punched player gets, and the record scratch, clock tick, cushion pomf, keg beep and fuse hiss), how the flop's double press feels in the hand, two people on one keyboard (some
keyboards drop keys when many are held), and a real gamepad - that code has only been read,
never run.

### The look

A 256 x 240 screen of 16 px tiles, enlarged by a whole number of pixels with hard edges.
Sprites sit on whole pixels and animate by frames (walk cycle, bomb pulse, blast stages,
crumbling crate); nothing is rotated, scaled or faded. Text is a 5 x 7 bitmap font, and the
status bar, the join screen and the result window are drawn on the game screen itself.

The art comes from `gpt-image-2.5-sunburst` and is turned into real low-resolution sprites
by `tools/process_art.py`: it finds the grid of big squares the model drew, reads one colour
per square, and reduces each sheet to a small palette. Each seat has its own character
(bear cub, duck, fox, raccoon, from player one to four; the bear, the duck and the fox
drawn by the model from the raccoon's sheet, so that they match), and the four player colours are a palette swap of the magenta poncho
they all wear, done at load time; a remote bomb (red) is the same swap
on the bomb. Blast tiles, and the wings and halo of a knocked-out player's angel, are drawn
by rule in the same script. `uv run tools/process_art.py --preview` writes enlarged
previews to `art/preview/`.

The angel is drawn half see-through: a flat 50 %, the way the console's colour math does
it, not a fade. It is the one place anything is transparent.

The title logo and the flag (S6, S7) came from the image model and through the same
script; the browser-tab icon is the bomb, doubled. Team-mates in capture the flag wear
their team's colour in three shades, and a goal is a gate in that colour drawn by the game.

No art was generated for S2 to S4. A dropped wall block is the pillar tile, a punched bomb
is the bomb sprite on an arc over a shadow, a jinxed player flickers purple (or, with the
"unseen" jinx, shows only in flickers), and one whose shield was just used up blinks. The
raw pickup sheet still has a drill and a ghost on it; they are not sliced any more.

### The code

`src/sim/world.ts` is the game itself - pure, integer-only, 60 ticks a second, seeded, no
DOM - so it can be tested headlessly and later driven by a network. `src/sim/ai.ts` is the
CPU players; they return the same input a human gives. `src/menu.ts`, `src/match.ts` and
`src/controls.ts` are the join screen, the score and who-holds-what, also pure.
`src/settings.ts` turns the join screen and mute into text and back, checking each piece;
`src/main.ts` keeps that text in localStorage.
`src/render/` draws, `src/input.ts` reads keyboards and gamepads, `src/audio.ts` plays
what a tick's events call for, `src/config.ts` holds every tuning number.

## Next steps

### S1. Feel pass

Timing and movement now follow numbers measured frame by frame from your own cartridge dump
in `original_rom/`, run in a headless emulator. Only mechanics numbers were taken from it -
no graphics, music, level data or code. They are in `src/config.ts`, each marked "measured"
or "mine":

| | |
|---|---|
| Walking | measured 1.25 px a tick; **the game starts you at 1 px**, at your wish, and the first speed pickup makes it 1.25 |
| Bomb fuse | 120 ticks (2.0 s) from the press to the blast |
| Blast | 31 ticks, full length at once, deadly throughout |
| Chain reaction | 7 ticks |
| Crate | gone, pickup showing, 44 ticks after the blast |
| Start of round | about 152 ticks before anyone can move |
| Knock-out | about 118 ticks of animation; round ends 256 ticks after the deciding one (**the game: 130**, at your wish, just after the angel has gone) |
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
- Measured since: a crate or a bomb straight ahead does not line you up - only a pillar
  does - and a burning crate is solid until it is gone. Both are in.
- Still open: exactly when a pillar slides you sideways. One later trace suggests it
  depends on the tile diagonally ahead; the rule here is the earlier, simpler one.
- Not measured: whether a late knock-out turns a win into a draw (here it does).

The emulator scripts and savestates are in `original_rom/measure/` (not in git): the first
round's as before, the second round's prefixed `m_`, with `mlib.py` as the helper that
plants pickups and reads the game's memory. They run with
`uv run --python 3.12 --with stable-retro --with numpy --with pillow python <script>`.

It still needs you at the keyboard to say what feels off.

### S2. The pickups - built

Eight pickups, each with simulation tests. The rules were measured from the ROM in a
second round (kick, punch, caps, jinx, knock-out, clock); `src/config.ts` says for every
number whether it is measured or mine.

| Pickup | What it does | |
|---|---|---|
| +1 Bomb | One more bomb out at a time, up to 10. | measured |
| Blast | One tile longer each way, up to 10. | measured |
| Speed | +0.25 px a tick each. Three of them take you from 1 px to the measured top speed, 1.75 px. | steps measured; the start is yours |
| Kick | Push against a bomb on the next tile for four ticks running - lined up or not - and it slides at 2 px a tick, fuse still running, until the tile before a wall, crate, bomb, player or pickup. The tile it leaves stays taken until it is half-way out, so you cannot follow at once. The fourth button stops a bomb you kicked there and then, on the centre of the tile it is over. | measured |
| Mitt | A punch: the second button sends the bomb on the tile in front of you three tiles the way you face, over whatever is in between, and holds you still for 11 ticks, hit or miss. In the air (17 ticks sideways, 19 down, 24 up) its fuse stands still and nothing sets it off. Coming down on a wall, crate, bomb or pickup it bounces on a tile at a time, 12 ticks each; on a player it just lands. Through the outer wall it comes in on the opposite side. | measured |
| Remote | Your bombs have no fuse; the third button sets off the oldest. Another blast still sets them off, and one goes off by itself 148 ticks after its owner is knocked out. Remote bombs are red. | measured |
| Shield | The blast that would knock you out uses it up instead, and nothing hurts you for 2 s. It does not help against a wall block or time up. | mine |
| Jinx | A random handicap for 17 s (1022 ticks): weak (a one-tile blast and one bomb at a time), unseen (you show only in flickers), slow (0.375 px), hasty (4 px, and laying a bomb whenever it can), dropsy (laying a bomb whenever it can) or no bombs. Come within 15 px of a jinxed player and you have it too. | measured, but for hasty |

A knocked-out player's pickups are scattered over free tiles of the arena, one for each
collected (measured; jinxes do not come back, which is mine).

Where the game goes its own way, and why:

- **The mitt was a carry-and-throw for an hour.** The ROM has no such move - its glove is
  a punch - so that is what the mitt does now.
- **Walking starts a step slower** than measured, because 1.25 px felt too fast to you.
- **Hasty always drops bombs.** The ROM has fast with and without; you asked for one.
- **Ghost and Pierce are gone**, at your wish. So is the "reversed directions" jinx, which
  was mine and is not in the ROM.
- **The shield** is not the ROM's vest (11 s of being untouchable): it soaks up one blast.
  The ROM's battle mode does not hand out the vest or the remote in its crates at all;
  here both are in the mix. How many of each pickup a round hides is mine.

### S3. Multiplayer on one machine - built

As described at the top. Choices of mine that you may want otherwise:

- **The join screen is also the menu**: seat rows, then CPU level, rounds to win, START.
  The first button starts from any row.
- **Second keyboard set**: I J K L to move, Q W E R as the four buttons, chosen to sit clear
  of both of player one's hands.
- **Status bar**: each player's face and rounds won, two either side of the clock. The
  strip that showed player one's pickups is gone - there is no room for four of them.
  A label still pops up when you collect something.
- **Draws**: nobody left when the round ends gives nobody a point.

The arena closing in follows the ROM: "HURRY!" at 1:00, the first block 256 ticks later,
then one every 16 ticks until the two outer rings are full (74 blocks here, done with
about 36 s left), and everyone out at 0:00. (Since 7 December, at the owner's wish, the
blocks go on to the very last tile: 153 of them, the last at about 0:16.) A block knocks out whoever is under it and
removes a bomb, crate or pickup. Two things are mine: the order (a spiral from the
top-left, clockwise - the ROM's own order was deliberately not copied) and the block
falling from above with a shadow, where the ROM's simply appears.

### S4. CPU players - built

A CPU looks at the arena every 8 ticks, and within 6 of a bomb, a blast or a wall block:

1. **Danger map.** For every tile, when a blast will be on it: fuses, chain reactions,
   sliding bombs, crates that will have burned away by then; and when a wall block lands.
2. **Lane search.** Tile by tile from where it stands, each step timed against the danger
   map, so a path never crosses a blast while it burns.
3. **Flee.** If its own tile is going to burn it heads for the nearest tile that is not,
   and keeps to that choice.
4. **Farm.** Otherwise it goes for pickups and for spots where a bomb burns crates, and
   lays the bomb only if there is still a way out with time to spare.
5. **Hunt.** A bomb that would leave a rival nowhere to go is laid at once; with nothing
   left to burn it closes in on the nearest rival. From "HURRY!" on every CPU goes looking
   for a fight, so that careful players do not just wait for time up.

A CPU only presses buttons, like a player. It does not punch or use the stop button, and
never picks up a jinx on purpose.

**Levels.** The join screen has a CPU level, for all CPUs at once, starting on 2. Level 4
is everything above. The lower ones take things away (`CPU_LEVELS` in `src/config.ts`):

| Level | Notices someone else's bomb after | Sees chain reactions coming | Lays the trapping bomb | Bombs a rival in reach | Between errands |
|---|---|---|---|---|---|
| 1 | 0.8 s | no | no | 1 look in 10 | stands about up to 1.5 s, and wanders rather than stalks |
| 2 | 0.5 s | no | no | 1 look in 3 | stands about up to 0.75 s |
| 3 | 0.2 s | yes | no | always | hardly pauses |
| 4 | at once | yes | yes | always | never |

Level 5 is a place kept for a stronger CPU, to be written as its own step; until then the
join screen stops at 4.

In 60-round duels (swapping corners) level 4 beats level 1 by 51 to 4 and level 2 by 38
to 14; level 2 beats level 1 by 41 to 6. Left alone for 40 s, level 1 clears 19 crates
and level 4 clears 35.

`make test` plays 250 rounds of four level-4 CPUs, and 40 of each lower level, checking
that every round ends, that nobody is ever inside something solid, and that the bomb
counts add up; `make soak` plays 5000. Of the 5000: about 93 s a round; each of the four
corners wins 20 or 21 %; 19 % are draws, most of them (16 % of all rounds) by time up;
someone is out in the first ten seconds in five rounds. It also plays 60 rounds of capture
the flag each way (four alone, two against two) with the same checks.

Known weak spots:

- **Time up.** With the ROM's rule that 0:00 is a draw, careful CPUs draw a lot when left
  to themselves: about one four-CPU round in six at level 4, one in three at level 2.
- **Slow to hunt** before "HURRY!": it farms until there is nothing left.
- **Dropsy and hasty** (the jinxes) with several bombs can get a CPU killed by its own chain.
- **The levels are a first guess.** Whether 2 is the right place to start, and whether 1
  is easy enough, is for you to say after playing them.

### S5. Sound - built, unheard

27 effects and two tunes from ElevenLabs (its sound-effects and music endpoints), made by
`tools/gen_sound.py`: the API's output is kept in `sound/raw/`, and ffmpeg trims, levels
and shrinks each to a small mono MP3 in `src/assets/audio/`, which the build inlines.
Effects 127 kB, music 422 kB (the budget was 200 and 600); the page is 818 kB with them.

`src/audio.ts` plays them with WebAudio. Every effect is an event the simulation already
lists, so sound added no rules. The title and join screen have one tune (16 bars), a round
another (32 bars); each is cut on a bar line and loops on it, the old lap's tail dying
away under the new one, and from "HURRY!" (and in sudden death) the round's tune plays
12 % faster. A browser allows no sound before a key press, which
the title screen takes care of. M mutes, and that is remembered between visits.

The style asked for was early-1990s 16-bit console sound, to go with the picture. Every
file was measured (length, level, not silent) and the smoke test checks that all 29 decode
in the browser - but **nobody has listened to any of them**. That is for your ears: say
which are wrong and they are a line in the script's table and one command to redo
(`uv run tools/gen_sound.py --force sfx_blast`).

What the measurements already make doubtful, so listen to these first:

- `sfx_shield`: a high onset, but the body is a 135 Hz tone, not a ting (already redone once).
- `sfx_bounce`: two thirds of its energy below 150 Hz (already redone once).
- `sfx_draw` only falls in pitch, where "down and back up" was asked; `sfx_punch` falls
  where a rise was asked.
- `sfx_match`, `sfx_win`, `sfx_ready`, `sfx_capture`, `sfx_knockout` end before their slot
  is up and finish in silence.
- Bass-heavy, perhaps faint on laptop speakers: `sfx_flag_jump`, `sfx_flag_land`,
  `sfx_sudden`, `sfx_wall`, and both tunes (no EQ was applied).
- The two loop points. Each tune's file runs half a second past its last bar line, and
  that tail has the next bar's first beat in it; the player turns it down within 0.2 s of
  the new lap starting, but the join may still be heard as a bump.
- Decoding was checked in Chrome only. The player skips any silence a decoder leaves at
  the front of a file and times the music loop itself, so Firefox should behave the same,
  but that has not been heard either.

The sound cost 3,454 ElevenLabs credits (most of it the two tunes); 24,764 were left.

### S6. More art - part built

Built: the title screen (the logo over the garden, the four characters marking time), the
logo and the flag from the image model, and the browser-tab icon. Since (your wish, 6
December): a character for each seat - from player one to four a bear cub, a duck, a fox
and the raccoon - all in the same poncho, in the player's colour as before. The duck and the
order were yours; the fox and the bear are mine.

Not done: blast frames drawn rather than made by rule (the rule-made ones read well, and
drawn ones would need a way to make 80 matching tiles from a few drawn pieces), and the
hand clean-up of the character sheets. The knock-out is the angel, wings and halo by rule. One
blemish: the gold knob on the flagpole came out beige when its palette was reduced.

### S7. Capture the flag - built

The rules are yours, from `initial_prompt.md`, the decisions made before building, and
your answers on 6 December. `docs/gdd.html` has them with drawings; in short:

- **Teams**: two to four, of one to three players, each with a corner (two teams:
  top-left and bottom-right). The join screen offers everyone alone and every way of
  making two sides out of four seats. Your own team's bombs hurt you.
- **The flag** stands on the middle tile (never a crate there) and is solid. A blast that
  reaches its tile stops there and sends it two tiles the way the blast was going, 40
  ticks in the air, where nothing touches it. Down in a blast still burning, it jumps
  again. Two blasts at once: diagonally if at right angles, a hop on the spot if opposite.
- **Landing**: it flies over a player beside it, but coming down on a wall, crate, bomb,
  pickup or player it bounces on a tile at a time. Through the outer wall it comes in on
  the opposite side.
- **Scoring**: out through a team's goal - the two pieces of wall next to its corner tile
  and the corner between them - or coming to rest on that corner tile is a capture for that
  team, whoever's bomb it was, and
  ends the round there and then: the score window goes up at once. The next round starts
  afresh: flag in the middle, new crates, no pickups.
  First to the captures needed wins the match.
- **Knocked out**: back 10 s later with nothing, on a free tile picked at random within
  three tiles of the team's corner - possibly one about to burn. Nothing drops.
- **Clock**: two minutes, no closing arena. At 0:00, sudden death: nobody comes back, and
  the last team standing takes the round.
- **Alone**: when everyone is knocked out at once, the flag says something in a speech
  bubble - one of twenty lines, a new one every four seconds.
- **More pillars** (your rule, 6 December): each round between none and ten extra
  pillars, each number as likely, on bare lawn, never within two rows or columns of the
  outer wall; placed before the strong crates are picked. Mine: never on the flag's tile or
  next to it (a pillar on either side would leave it out of every blast's reach), and never
  one that cuts part of the arena off.
- **Strong crates** (your rule, 6 December): each round some crates are bound in iron and
  take two blasts. How many: in 95 rounds in 100 between none and 20, in the other 5
  between 21 and every crate (`?seed=457&mode=ctf` has them all), each number as likely. The first knocks
  the iron off and leaves an ordinary crate; two in the same tick burn it. CPUs count one
  as half a crate. The look (darker wood, iron brackets and a band, drawn by rule) is mine;
  the sound borrows the wall block's thud for now.

Mine, where you left it open: the 40 ticks of a jump and 20 of a bounce; the three tiles;
the two-minute clock; that pickups count as "taken" for a landing flag; and one rule you
did not ask for - if sudden death has not settled it after two more minutes, everyone left
is knocked out and the round is a draw. Without it two careful sides could go on for ever
(CPUs did, in testing).

CPU players value a bomb by what it does to the flag: much for a capture, something for
each tile nearer their corner, as much against for each tile further away or for someone
else's goal. So they head for the flag and blast it homewards; nobody guards a goal. Four
CPUs end nine rounds in ten with a capture, typically after a minute and a half; two
against two, the sides come out even over 400 rounds.

Still open: whether coming in on the opposite side stays (you marked it "to be tried");
whether the framed corner tiles make the goals plain enough (the wall part of the bottom
goals shows only 4 px); and two against one against one, which the join screen does not
offer.

### S8. Polish

Pause, key rebinding, fullscreen. Settings that persist are built (7 December): the join
screen, its mutators page and mute, in the browser's localStorage.

### S9. Online play (later)

Wanted eventually, not now. Peer-to-peer WebRTC would keep the single-file build, and the
fixed-tick deterministic simulation was built with that in mind.
