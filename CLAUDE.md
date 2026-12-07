# Boomyard

An original grid-bomber arena game in 16-bit console style, written in TypeScript and shipped
as one self-contained HTML file. The goal is a capture-the-flag mode. `docs/gdd.html` is the
game design document: how the game plays, why, and what is planned. `PLAN.md` has the order
of work and where it stands; `initial_prompt.md` is the original brief.

## Commands

```
make build   out/index.html, everything inlined
make run     hot-reloading dev server on port 47816, opens Firefox
make test    simulation, CPU, menu and match tests (node), a few hundred CPU rounds included
make soak    5000 CPU-against-CPU rounds (about two minutes)
make check   type-check
make smoke   plays the built page in headless Chrome, screenshots to out/shots/
make art     generate missing raw art, then slice it into sprite sheets
make sound   generate missing sound effects and music
```

## Layout

- `src/sim/world.ts` - the game itself: pure, integer-only, 60 ticks a second, seeded, no DOM.
- `src/sim/ai.ts` - the CPU players: they read the world and return the same input a human gives.
- `src/menu.ts`, `src/match.ts`, `src/controls.ts` - join screen (and its mutators page),
  match score and random events, who plays with which keys or gamepad. Pure, tested in node.
- `src/doom.ts` - who looks doomed (can no longer walk clear of a blast): checked every few
  ticks with `doomedOnFoot` from `src/sim/ai.ts`, kept outside the world, for the screen only.
- `src/fastforward.ts` - whether the round runs at 3x: every human out and the CPUs fighting
  on, and a human holding a button down. Pure; `src/main.ts` only runs its clock faster.
- `src/settings.ts` - what is remembered between visits (the join screen, its mutators page
  and mute) as text, checked piece by piece on the way back in. Pure; `src/main.ts` keeps
  the text in localStorage (`boomyard.settings`) and writes it whenever one of them changes.
- `src/render/` - draws the game, the title and the join screen; `src/input.ts` reads keyboards
  and gamepads; `src/audio.ts` plays the tick's events as sound; `src/main.ts` ties it together.
- `src/config.ts` - every gameplay number, and the CPU players' knobs.
- `tools/` - build, dev server, smoke test, art and sound generation and processing.
- `docs/gdd.html` - the design document; `docs/img/` holds its screenshots, which are
  `make smoke` shots reduced to the game's own 256 x 240.
- `art/raw/` - generated source images; `src/assets/` - sprite sheets built from them.
- `sound/raw/` - sound as it came from the API; `src/assets/audio/` - the small files the
  build inlines, made from those by `tools/gen_sound.py`.
- `original_rom/` - the owner's cartridge dump and measurement scripts. Not in git.

## Rules

- **SNES look.** 256 x 240 screen, 16 px tiles, sprites on whole pixels, frame animation,
  bitmap font, whole-number scaling. No smoothing, rotation, scaling or alpha fades. The one
  see-through thing is a knocked-out player's angel, at a flat 50 % (the owner's wish).
- **Original game.** Own name, characters, art and arena. The ROM is used for mechanics
  numbers only; nothing else from it goes into the game.
- **Simulation stays pure and deterministic.** Rendering and input only read it. Change
  behaviour there together with its tests, and with the section of `docs/gdd.html` that
  describes it.
- **Tuning lives in `src/config.ts`**, each value marked "measured" (from the ROM) or "mine".
  Where the owner has chosen against a measured value (walking speed, the hasty jinx) the
  comment says so: do not "correct" those back.
- **One file out.** No external requests at runtime; assets are inlined by the build.
- **Art goes through the pipeline** (`tools/gen_art.py`, then `tools/process_art.py`), and
  sound through `tools/gen_sound.py`. Do not edit `src/assets/` by hand.
- **Player one** uses the arrow keys and Z X C V; the second keyboard player I J K L and
  Q W E R. The four buttons are, in that order: bomb, mitt (a punch), remote, stop a kick
  (twice in quick succession: the flop, which everybody has).
- **CPU players only press buttons.** They get no access a human does not have, and a change
  to them goes through `make test` (the soak rounds check that no corner is favoured and
  that they do not knock themselves out). Levels 1 to 4 are `CPU_LEVELS` in the config;
  the join screen starts on 2, and 5 is kept for a stronger one still to be written.
- **Sound is an echo of the simulation.** `src/audio.ts` plays the events a tick lists; a new
  sound means a new event (or a cue in `main.ts`), never a rule in the simulation. Nobody
  can check a generated sound but the owner, by ear: say so when one is added or changed.
- **Three modes**, battle, capture the flag and powder keg (`World.mode`; powder keg is a
  battle with bombs laid unlit, see `TUNING.kegBuildTicks`). A team is named by its lowest
  seat, which is also its colour; a battle is everyone alone unless teams are chosen (a team
  battle). What "HURRY!" brings in a battle or powder keg is `RoundSetup.hurry`: the closing
  arena ('blocks', on to the last tile) or stop the music ('music', cushions). Mutators (cuff mode, the chain's length) and random events are per match
  (`src/match.ts`); the simulation only sees `RoundSetup.cuffMode`, `RoundSetup.cuffReach`
  and, for the travelling dunce cap, `RoundSetup.dunceCap` and `RoundSetup.cap` (who wears
  it as the round opens; `World.cap` as it ends goes back into the match).

## Checking work

Run `make test` and `make check`, then `make smoke` and look at the screenshots. Do not use
`make run` to verify: it opens a browser window on the owner's screen. `?seats=hcco` in the
URL skips the title and the join screen (h human, c CPU, o off), `&rounds=2` sets rounds to
win, `&level=4` the CPU level, `&mode=ctf&teams=0101` capture the flag and who is with
whom, `&mode=keg` powder keg, `&hurry=music` stop the music, `&cuffs=1` the cuff mode mutator, `&chain=3` the chain's length, `&event=cuffs` the
cuff mode random event for certain, `&events=0` no random events, `&cap=0` no dunce cap,
and `?seed=7` fixes the arena. A match from the address takes nothing from the remembered settings; `make smoke`
starts with an empty browser each time.
