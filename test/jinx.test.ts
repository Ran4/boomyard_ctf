import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COLS, POWERUPS, TUNING } from '../src/config.ts';
import type { PowerupKind } from '../src/config.ts';
import { CRATE, DOWN, FLOOR, RIGHT, UP, centre, createWorld, idx, step } from '../src/sim/world.ts';
import type { Dir, GameEvent, Player, PlayerInput, SeatKind, World } from '../src/sim/world.ts';

const DUEL: SeatKind[] = ['human', 'human', 'off', 'off'];
const JUMP = TUNING.jinxJumpTicks;
const BOUNCE = TUNING.jinxBounceTicks;

const PUNCH: PlayerInput = { dirs: [], bomb: false, punch: true };
const BOMB: PlayerInput = { dirs: [], bomb: true };
const item = (kind: PowerupKind): number => POWERUPS.indexOf(kind);
const JINX = item('jinx');

/** A world past its start delay, with no crates, no pickups and only the arena's own pillars. Both players far off in corners. */
function emptyWorld(seats: SeatKind[] = DUEL, setup = {}): World {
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

function place(w: World, tx: number, ty: number, facing: Dir = DOWN, player = 0): Player {
  const p = w.players[player]!;
  p.x = p.prevX = centre(tx);
  p.y = p.prevY = centre(ty);
  p.facing = facing;
  return p;
}

function run(w: World, ticks: number, ...inputs: (PlayerInput | undefined)[]): GameEvent[] {
  const seen: GameEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    step(w, inputs);
    seen.push(...w.events);
  }
  return seen;
}

/**
 * Player one lays a bomb at (tx, ty) and is sent off to a far corner (player two waits in
 * another); the bomb goes off on the next tick but one.
 */
function bombAt(w: World, tx: number, ty: number, range = 2): void {
  const p = place(w, tx, ty);
  p.range = range;
  run(w, 1, BOMB);
  w.bombs[w.bombs.length - 1]!.fuse = 2;
  place(w, 1, 13);
  place(w, 15, 13, DOWN, 1);
}

const types = (events: GameEvent[]): string[] => events.map((e) => e.type);

test('jinx football: the numbers', () => {
  assert.equal(TUNING.jinxJumpTiles, 2);
  assert.equal(JUMP, 24, 'shorter than the flag\'s 40');
  assert.equal(BOUNCE, 12);
});

test('jinx football: a blast sends a lying jinx two tiles on instead of burning it, and stops there', () => {
  const w = emptyWorld();
  w.items[idx(5, 5)] = JINX;
  bombAt(w, 3, 5, 4);
  const events = run(w, 2);
  assert.ok(!types(events).includes('itemBurned'), 'not burned');
  assert.ok(events.some((e) => e.type === 'jinxJump' && e.tx === 5 && e.ty === 5));
  assert.equal(w.items[idx(5, 5)], -1, 'off the ground');
  assert.equal(w.jinxes.length, 1);
  assert.equal(w.flameTtl[idx(6, 5)], 0, 'the blast stopped at the jinx');
  assert.ok(w.flameTtl[idx(5, 5)]! > 0);
  const j = w.jinxes[0]!;
  assert.deepEqual([j.tx, j.ty], [7, 5], 'coming down two tiles on');
  run(w, JUMP - 1);
  assert.equal(w.jinxes.length, 1, 'still in the air on the last tick of the jump');
  const landed = run(w, 1);
  assert.equal(w.jinxes.length, 0);
  assert.equal(w.items[idx(7, 5)], JINX, 'lying again, two tiles on');
  assert.ok(!types(landed).includes('pickup'));

  // Every other pickup still burns.
  const v = emptyWorld();
  v.items[idx(5, 5)] = item('speed');
  bombAt(v, 3, 5, 4);
  assert.ok(types(run(v, 2)).includes('itemBurned'));
  assert.equal(v.items[idx(5, 5)], -1);
  assert.equal(v.jinxes.length, 0);
});

test('jinx football: it comes down on a player within 15 px, and the jinx is theirs', () => {
  const w = emptyWorld();
  w.items[idx(5, 5)] = JINX;
  bombAt(w, 3, 5, 4);
  run(w, 2);
  const q = place(w, 7, 5, UP, 1);
  q.x += 200; // off the middle, but within 15 px
  const events = run(w, JUMP);
  assert.equal(w.jinxes.length, 0);
  assert.equal(w.items[idx(7, 5)], -1);
  assert.notEqual(q.jinx, null, 'jinxed');
  assert.equal(q.pickups.jinx, 1);
  assert.ok(events.some((e) => e.type === 'pickup' && e.player === 1 && e.kind === 'jinx'));
  assert.ok(events.some((e) => e.type === 'jinxed' && e.player === 1));

  // Further off than that, it lies there.
  const v = emptyWorld();
  v.items[idx(5, 5)] = JINX;
  bombAt(v, 3, 5, 4);
  run(v, 2);
  const r = place(v, 8, 5, UP, 1);
  r.x -= 10; // 15.4 px from the middle of (7,5)
  run(v, JUMP);
  assert.equal(r.jinx, null);
  assert.equal(v.items[idx(7, 5)], JINX);
});

test('jinx football: coming down on a crate, a pickup or a bomb it bounces on a tile at a time', () => {
  const w = emptyWorld();
  w.items[idx(5, 5)] = JINX;
  w.tiles[idx(7, 5)] = CRATE;
  w.items[idx(8, 5)] = item('speed');
  bombAt(w, 3, 5, 4);
  run(w, 2);
  const events = run(w, JUMP + 2 * BOUNCE);
  assert.equal(events.filter((e) => e.type === 'bounce').length, 2);
  assert.equal(w.items[idx(9, 5)], JINX, 'over the crate and the pickup');
  assert.equal(w.items[idx(8, 5)], item('speed'), 'which is unharmed');
  assert.equal(w.tiles[idx(7, 5)], CRATE);

  // A bomb (player two's, with its whole fuse to go).
  const v = emptyWorld();
  v.items[idx(5, 5)] = JINX;
  const q = place(v, 7, 5, UP, 1);
  run(v, 1, undefined, BOMB);
  q.x = q.prevX = centre(15);
  q.y = q.prevY = centre(13);
  bombAt(v, 3, 5, 4);
  run(v, 2);
  const seen = run(v, JUMP + BOUNCE);
  assert.equal(seen.filter((e) => e.type === 'bounce').length, 1);
  assert.equal(v.items[idx(8, 5)], JINX, 'over the bomb');
  assert.equal(v.bombs.length, 1, 'which is still there');
});

test('jinx football: two blasts at right angles send it diagonally; through the outer wall it comes in on the far side', () => {
  // A blast from the left and one from below, at once.
  const w = emptyWorld();
  w.items[idx(5, 7)] = JINX;
  const p = place(w, 3, 7);
  p.maxBombs = 2;
  p.range = 3;
  run(w, 1, BOMB);
  place(w, 5, 9);
  run(w, 1, BOMB);
  for (const b of w.bombs) b.fuse = 2;
  place(w, 1, 13);
  place(w, 15, 13, DOWN, 1);
  run(w, 2);
  const j = w.jinxes[0]!;
  assert.deepEqual([j.tx, j.ty], [7, 5], 'up and to the right, two tiles each way');

  // Out over the right-hand wall.
  const v = emptyWorld();
  v.items[idx(15, 5)] = JINX;
  bombAt(v, 13, 5, 3);
  run(v, 2);
  const k = v.jinxes[0]!;
  // Two tiles right of 15 is 17, which wraps to 0: the wall. It bounces on to 1.
  run(v, JUMP + BOUNCE);
  assert.equal(v.items[idx(1, 5)], JINX, 'in from the far side');
  assert.equal(k.bounces, 1);
});

test('jinx football: coming down in a blast still burning, it is off again the way that blast goes', () => {
  const w = emptyWorld();
  w.items[idx(5, 5)] = JINX;
  bombAt(w, 3, 5, 4);
  run(w, 2);
  // A blast travelling down over (7,5) when it lands.
  run(w, JUMP - 1);
  w.flameTtl[idx(7, 5)] = 10;
  w.flameDirs[idx(7, 5)] = 1 << DOWN;
  const events = run(w, 1);
  assert.ok(events.some((e) => e.type === 'jinxJump'));
  const j = w.jinxes[0]!;
  assert.deepEqual([j.tx, j.ty], [7, 7]);
});

test('jinx football: in the air nothing touches it', () => {
  const w = emptyWorld();
  w.items[idx(5, 5)] = JINX;
  bombAt(w, 3, 5, 4);
  run(w, 2);
  // A player walks under it and a blast passes under it: nothing.
  const q = place(w, 6, 5, UP, 1);
  w.flameTtl[idx(6, 5)] = 5;
  const events = run(w, 3);
  assert.equal(q.jinx, null);
  assert.equal(w.jinxes.length, 1);
  assert.ok(!types(events).includes('jinxJump'));
});

test('jinx football: with the Mitt, a punch sends a lying jinx three tiles on, by the punch\'s rules', () => {
  const w = emptyWorld();
  const p = place(w, 3, 5, RIGHT);
  p.pickups.mitt = 1;
  w.items[idx(4, 5)] = JINX;
  // Somebody standing three tiles on gets it.
  const q = place(w, 7, 5, UP, 1);
  const events = run(w, 1, PUNCH);
  assert.ok(events.some((e) => e.type === 'punch' && e.hit));
  assert.equal(w.items[idx(4, 5)], -1);
  const j = w.jinxes[0]!;
  assert.deepEqual([j.tx, j.ty], [7, 5]);
  run(w, TUNING.punchTicks[RIGHT]! - 1);
  assert.equal(q.jinx, null, 'not yet');
  run(w, 1);
  assert.notEqual(q.jinx, null, 'there');
  assert.equal(p.frozenTicks, TUNING.punchLockTicks - TUNING.punchTicks[RIGHT]! > 0 ? TUNING.punchLockTicks - TUNING.punchTicks[RIGHT]! : 0);

  // A bomb on the tile is still punched first; a pickup that is not a jinx is not punched.
  const v = emptyWorld();
  const r = place(v, 3, 5, RIGHT);
  r.pickups.mitt = 1;
  v.items[idx(4, 5)] = item('speed');
  run(v, 1, PUNCH);
  assert.equal(v.items[idx(4, 5)], item('speed'));
  assert.equal(v.jinxes.length, 0);
});
