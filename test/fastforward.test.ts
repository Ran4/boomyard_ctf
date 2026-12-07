import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COLS, FAST_FORWARD, TUNING } from '../src/config.ts';
import { fastForward, humansOut } from '../src/fastforward.ts';
import { FLOOR, createWorld, idx, step, tileOf } from '../src/sim/world.ts';
import type { PlayerInput, RoundSetup, SeatKind, World } from '../src/sim/world.ts';

const BOMB: PlayerInput = { dirs: [], bomb: true };

/** A world past its start delay, with no crates, no pickups and only the arena's own pillars. */
function lawn(seats: SeatKind[], setup: RoundSetup = {}): World {
  const w = createWorld(1, seats, setup);
  w.tick = TUNING.roundStartTicks;
  for (let i = 0; i < w.tiles.length; i++) {
    const tx = i % COLS;
    const ty = Math.floor(i / COLS);
    const builtIn = tx === 0 || ty === 0 || tx === COLS - 1 || ty === 14 || (tx % 2 === 0 && ty % 2 === 0);
    if (!builtIn) w.tiles[i] = FLOOR;
    w.hidden[i] = -1;
    w.armour[i] = 0;
  }
  return w;
}

function run(w: World, ticks: number, inputs: (PlayerInput | undefined)[] = []): void {
  for (let i = 0; i < ticks; i++) step(w, inputs);
}

/** A blast on the seat's tile: out at the next tick. */
function blastUnder(w: World, seat: number): void {
  const p = w.players.find((q) => q.id === seat)!;
  w.flameTtl[idx(tileOf(p.x), tileOf(p.y))] = 3;
  run(w, 1);
  assert.equal(p.alive, false);
}

/** Buttons held down, by seat: in these seats. */
function holding(...seats: number[]): boolean[] {
  return [0, 1, 2, 3].map((seat) => seats.includes(seat));
}

test('fast forward: the last human out on their own bomb, the CPUs fighting on - fast while a button is held, after a moment', () => {
  const w = lawn(['human', 'cpu', 'cpu', 'off']);
  const me = w.players[0]!;
  run(w, 1, [BOMB]);
  assert.equal(humansOut(w), false);
  assert.equal(fastForward(w, holding(0)), false, 'not while a human stands');
  for (let n = 0; n < 200 && me.alive; n++) run(w, 1);
  assert.equal(me.alive, false);
  assert.equal(w.phase, 'playing', 'two CPUs left: the round goes on');
  assert.equal(humansOut(w), true);

  // The bomb button mashed while being knocked out does nothing.
  assert.equal(fastForward(w, holding(0)), false);
  run(w, FAST_FORWARD.afterTicks - 1);
  assert.equal(fastForward(w, holding(0)), false);
  run(w, 1);
  assert.equal(fastForward(w, holding(0)), true, 'held: fast');
  assert.equal(fastForward(w, holding()), false, 'let go: its own pace');
  assert.equal(fastForward(w, holding(1, 2)), false, "a CPU's seat is not a human's");
});

test('fast forward: while the round winds down after the last human went out, and not once it is over', () => {
  const w = lawn(['human', 'cpu', 'off', 'off']);
  blastUnder(w, 0);
  assert.equal(w.phase, 'ending');
  run(w, FAST_FORWARD.afterTicks);
  assert.equal(fastForward(w, holding(0)), true);
  run(w, TUNING.roundEndDelayTicks);
  assert.equal(w.phase, 'over');
  assert.equal(fastForward(w, holding(0)), false);
});

test('fast forward: two humans - only once both are out, and counted from the later one', () => {
  const w = lawn(['human', 'human', 'cpu', 'cpu']);
  blastUnder(w, 0);
  assert.equal(humansOut(w), false);
  run(w, FAST_FORWARD.afterTicks);
  assert.equal(fastForward(w, holding(0, 1)), false, 'one human still standing');
  blastUnder(w, 1);
  assert.equal(humansOut(w), true);
  assert.equal(fastForward(w, holding(0)), false, 'the second has only just gone down');
  run(w, FAST_FORWARD.afterTicks);
  assert.equal(fastForward(w, holding(0)), true, 'and then either may hold a button');
  assert.equal(fastForward(w, holding(1)), true);
});

test('fast forward: capture the flag - not while a human is coming back; in sudden death, yes', () => {
  const w = createWorld(1, ['human', 'cpu', 'cpu', 'cpu'], { mode: 'ctf', teams: [0, 0, 1, 1] });
  w.tick = TUNING.roundStartTicks;
  w.clock = 100;
  blastUnder(w, 0);
  assert.ok(w.players[0]!.respawnIn > 0);
  assert.equal(humansOut(w), false);
  run(w, FAST_FORWARD.afterTicks);
  assert.equal(fastForward(w, holding(0)), false);
  run(w, 100);
  assert.equal(w.clock, 0);
  assert.equal(w.phase, 'playing', 'both teams still have someone');
  assert.equal(humansOut(w), true, 'nobody comes back in sudden death');
  assert.equal(fastForward(w, holding(0)), true);
});

test('fast forward: with no humans there is nobody to hold a button', () => {
  const w = lawn(['cpu', 'cpu', 'cpu', 'off']);
  assert.equal(humansOut(w), false);
  assert.equal(fastForward(w, holding(0, 1, 2)), false);
});
