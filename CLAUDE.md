# Boomyard

An original grid-bomber arena game in 16-bit console style, written in TypeScript and shipped
as one self-contained HTML file. The goal is a capture-the-flag mode. `PLAN.md` has the
current state and next steps; `initial_prompt.md` is the original brief.

## Commands

```
make build   out/index.html, everything inlined
make run     hot-reloading dev server on port 47816, opens Firefox
make test    simulation tests (node)
make check   type-check
make smoke   plays the built page in headless Chrome, screenshots to out/shots/
make art     generate missing raw art, then slice it into sprite sheets
```

## Layout

- `src/sim/` - the game itself: pure, integer-only, 60 ticks a second, seeded, no DOM.
- `src/render/` - draws the simulation; `src/input.ts` feeds it.
- `src/config.ts` - every gameplay number.
- `tools/` - build, dev server, smoke test, art generation and processing.
- `art/raw/` - generated source images; `src/assets/` - sprite sheets built from them.
- `original_rom/` - the owner's cartridge dump and measurement scripts. Not in git.

## Rules

- **SNES look.** 256 x 240 screen, 16 px tiles, sprites on whole pixels, frame animation,
  bitmap font, whole-number scaling. No smoothing, rotation, scaling or alpha fades.
- **Original game.** Own name, characters, art and arena. The ROM is used for mechanics
  numbers only; nothing else from it goes into the game.
- **Simulation stays pure and deterministic.** Rendering and input only read it. Change
  behaviour there together with its tests.
- **Tuning lives in `src/config.ts`**, each value marked "measured" (from the ROM) or "mine".
- **One file out.** No external requests at runtime; assets are inlined by the build.
- **Art goes through the pipeline** (`tools/gen_art.py`, then `tools/process_art.py`).
  Do not edit `src/assets/` by hand.
- **Player one** uses the arrow keys and Z X C V.
- **No sound yet**; it is a later step.

## Checking work

Run `make test` and `make check`, then `make smoke` and look at the screenshots. Do not use
`make run` to verify: it opens a browser window on the owner's screen.
