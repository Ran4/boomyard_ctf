import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COLS, DOOM, TUNING } from '../src/config.ts';
import { createDoomWatch, watchDoom } from '../src/doom.ts';
import { cpuInput, createCpu, doomedOnFoot } from '../src/sim/ai.ts';
import { CRATE, DOWN, FLOOR, LEFT, RIGHT, centre, createWorld, idx, step } from '../src/sim/world.ts';
import type { Dir, Player, PlayerInput, SeatKind, World } from '../src/sim/world.ts';

const TRIO: SeatKind[] = ['human', 'human', 'human', 'off'];
const BOMB: PlayerInput = { dirs: [], bomb: true };
const hold = (...dirs: Dir[]): PlayerInput => ({ dirs, bomb: false });

/** A world past its start delay, with no crates, no pickups and only the arena's own pillars. */
function emptyWorld(seats: SeatKind[] = TRIO): World {
  const w = createWorld(1, seats);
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

function place(w: World, tx: number, ty: number, player: number, facing: Dir = DOWN): Player {
  const p = w.players[player]!;
  p.x = p.prevX = centre(tx);
  p.y = p.prevY = centre(ty);
  p.facing = facing;
  return p;
}

function run(w: World, ticks: number, ...inputs: (PlayerInput | undefined)[]): void {
  for (let i = 0; i < ticks; i++) step(w, inputs);
}

/**
 * The top-left corner as a dead end: seat 0 on (1,1), the lane along the top row shut by a
 * crate on (4,1), the way down by crates on (1,2) and (3,2). Seat 1 lays a bomb at its mouth,
 * on (3,1), and is sent off to a far corner: the blast covers every tile seat 0 can reach.
 * `open` leaves the way down at (1,2) open: a side lane the blast does not reach.
 */
function deadEnd({ open = false, remote = false } = {}): { w: World; me: Player } {
  const w = emptyWorld();
  for (const [tx, ty] of [[4, 1], [1, 2], [3, 2]] as const) w.tiles[idx(tx, ty)] = CRATE;
  if (open) w.tiles[idx(1, 2)] = FLOOR;
  const me = place(w, 1, 1, 0);
  const layer = place(w, 3, 1, 1);
  if (remote) layer.pickups.remote = 1;
  run(w, 1, undefined, BOMB);
  assert.equal(w.bombs.length, 1);
  place(w, 15, 13, 1);
  place(w, 15, 11, 2);
  return { w, me };
}

test('doomed: shut in a dead end with a bomb at its mouth, walking cannot get you clear', () => {
  const { w } = deadEnd();
  assert.equal(doomedOnFoot(w, 0), true);
  // Not the one who laid it, far away, nor the third.
  assert.equal(doomedOnFoot(w, 1), false);
  assert.equal(doomedOnFoot(w, 2), false);
});

test('doomed: not with a side lane the blast does not reach', () => {
  const { w } = deadEnd({ open: true });
  assert.equal(doomedOnFoot(w, 0), false);
});

test('doomed: not while there is still time to walk out of line, only once there is none', () => {
  // The side lane down from (1,1) is open; walking into it takes half a tile, 8 ticks.
  for (const [fuse, doomed] of [
    [30, false],
    [3, true],
  ] as const) {
    const { w, me } = deadEnd({ open: true });
    w.bombs[0]!.fuse = fuse;
    assert.equal(doomedOnFoot(w, 0), doomed, `with ${fuse} ticks to go`);
    // And the world agrees.
    run(w, fuse + 2, hold(DOWN));
    assert.equal(me.alive, !doomed);
  }
});

test('doomed: a shield, or the blink after one, and you never are', () => {
  const { w, me } = deadEnd();
  me.pickups.shield = 1;
  assert.equal(doomedOnFoot(w, 0), false);
  me.pickups.shield = 0;
  me.invulnTicks = 30;
  assert.equal(doomedOnFoot(w, 0), false);
});

test('doomed: a remote bomb waits, until a fuse sets it off', () => {
  const { w } = deadEnd({ remote: true });
  assert.ok(w.bombs[0]!.remote);
  assert.equal(doomedOnFoot(w, 0), false, 'nobody has pressed anything');
  // A bomb with a fuse on (5,1), its blast reaching the remote one: that sets it off.
  w.tiles[idx(4, 1)] = FLOOR;
  place(w, 5, 1, 2);
  run(w, 1, undefined, undefined, BOMB);
  place(w, 15, 11, 2);
  assert.equal(w.bombs.length, 2);
  assert.equal(doomedOnFoot(w, 0), true);
});

test('doomed: nobody before the round starts, nor in a flop', () => {
  const { w, me } = deadEnd();
  me.downTicks = 10;
  assert.equal(doomedOnFoot(w, 0), false);
  me.downTicks = 0;
  w.tick = 3;
  assert.equal(doomedOnFoot(w, 0), false);
});

test('doomed: working it out changes nothing in the world', () => {
  const { w } = deadEnd();
  const before = JSON.stringify(w, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v));
  doomedOnFoot(w, 0);
  doomedOnFoot(w, 1);
  assert.equal(JSON.stringify(w, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v)), before);
});

test('doomed: the CPUs play the same whether or not anyone is watching for doom', () => {
  const seats: SeatKind[] = ['cpu', 'cpu', 'cpu', 'cpu'];
  const play = (watch: boolean): string => {
    const w = createWorld(5, seats);
    const cpus = w.players.map((p) => createCpu(5, p.id, 4));
    const doom = createDoomWatch();
    for (let t = 0; t < 1500 && w.phase !== 'over'; t++) {
      const inputs: PlayerInput[] = [];
      for (const cpu of cpus) inputs[cpu.seat] = cpuInput(w, cpu);
      step(w, inputs);
      if (watch) watchDoom(doom, w);
    }
    return JSON.stringify(w.players.map((p) => [p.x, p.y, p.alive]));
  };
  assert.equal(play(true), play(false));
});

test('doom watch: wide eyes at the second check in a row; one check that finds a way out and they are gone', () => {
  const { w } = deadEnd();
  // Kick: once it has given up, a push against the bomb sends it away along the top row.
  w.tiles[idx(4, 1)] = FLOOR;
  const me = w.players[0]!;
  me.pickups.kick = 1;
  const watch = createDoomWatch();
  const checks: boolean[] = [];
  while (checks.length < DOOM.inARow) {
    step(w, []);
    watchDoom(watch, w);
    if (w.tick % DOOM.checkEvery === 0) checks.push(watch.doomed[0]!);
  }
  assert.deepEqual(checks, [...new Array<boolean>(DOOM.inARow - 1).fill(false), true], 'not at the first check: at the second');
  assert.equal(watch.doomed[1], false);
  // The kick: walk to (2,1) and push.
  for (let t = 0; t < 40 && w.bombs[0]!.slide < 0; t++) {
    step(w, [hold(RIGHT)]);
    watchDoom(watch, w);
  }
  assert.equal(w.bombs[0]!.slide, RIGHT, 'kicked');
  for (let t = 0; t < DOOM.checkEvery; t++) {
    step(w, []);
    watchDoom(watch, w);
  }
  assert.equal(watch.doomed[0], false, 'the kick got it out after all');
  assert.ok(me.alive);
});

test('doom watch: knocked out, the look stays; back again (capture the flag), it is gone', () => {
  const { w } = deadEnd();
  const watch = createDoomWatch();
  while (w.players[0]!.alive) {
    step(w, [hold(LEFT)]);
    watchDoom(watch, w);
  }
  assert.equal(watch.doomed[0], true, 'doomed to the end');
  for (let t = 0; t < 10; t++) {
    step(w, []);
    watchDoom(watch, w);
  }
  assert.equal(watch.doomed[0], true, 'and while the knock-out flashes');
  // Back on the lawn, as in capture the flag.
  const me = w.players[0]!;
  me.alive = true;
  place(w, 9, 7, 0);
  step(w, []);
  watchDoom(watch, w);
  assert.equal(watch.doomed[0], false);
});
