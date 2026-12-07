import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COLS, TUNING } from '../src/config.ts';
import { DOWN, FLOOR, LEFT, RIGHT, UP, centre, createWorld, idx, maskBit, step } from '../src/sim/world.ts';
import type { Dir, GameEvent, Player, PlayerInput, SeatKind, World } from '../src/sim/world.ts';

const TRIO: SeatKind[] = ['human', 'human', 'human', 'off'];
const BOMB: PlayerInput = { dirs: [], bomb: true };
const hold = (...dirs: Dir[]): PlayerInput => ({ dirs, bomb: false });

/** A world past its start delay, with no crates, no pickups and only the arena's own pillars. */
function emptyWorld(seats: SeatKind[] = TRIO, setup = {}): World {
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

function place(w: World, tx: number, ty: number, player: number, facing: Dir = DOWN): Player {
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
 * Seat 0 lays a bomb with a blast four tiles long at (3,5), and is sent off to a far corner;
 * it goes off in `fuse` ticks. Seat 1 holds a shield on (5,5); seat 2 queues behind on (6,5).
 */
function queue(fuse: number, setup = {}): { w: World; holder: Player; behind: Player } {
  const w = emptyWorld(TRIO, setup);
  const p = place(w, 3, 5, 0);
  p.range = 4;
  run(w, 1, BOMB);
  w.bombs[0]!.fuse = fuse;
  place(w, 1, 13, 0);
  const holder = place(w, 5, 5, 1, LEFT);
  holder.pickups.shield = 1;
  const behind = place(w, 6, 5, 2, LEFT);
  return { w, holder, behind };
}

test('shield cover: a blast stops at a player holding a shield, and whoever queues behind is safe', () => {
  const { w, holder, behind } = queue(3);
  const events = run(w, 3);
  assert.ok(events.some((e) => e.type === 'explosion'));
  assert.ok(events.some((e) => e.type === 'shieldUsed' && e.player === 1), 'the shield is used up');
  assert.equal(holder.pickups.shield, 0);
  assert.equal(holder.invulnTicks, TUNING.shieldTicks);
  assert.ok(holder.alive && behind.alive);
  // The end of the arm lies under the holder; behind them, grass.
  assert.ok(w.flameTtl[idx(5, 5)]! > 0);
  assert.equal(w.flameMask[idx(5, 5)], maskBit(LEFT), 'an end piece: joined back towards the bomb only');
  assert.equal(w.flameTtl[idx(6, 5)], 0);
  assert.equal(w.flameTtl[idx(7, 5)], 0);
  // The other arms are as long as ever.
  assert.ok(w.flameTtl[idx(3, 9)]! > 0 || w.tiles[idx(3, 9)] !== FLOOR);
  assert.ok(w.flameTtl[idx(1, 5)]! > 0);
});

test('shield cover: the holder steps aside before the bang, and the blast runs on through the one behind', () => {
  const { w, holder, behind } = queue(20);
  // Into the side lane: (5,4) is open, (5,6) too; up it is.
  run(w, 20, undefined, hold(UP));
  assert.notEqual(Math.floor(holder.y / 256), 5, 'out of the lane');
  run(w, 1);
  assert.ok(!behind.alive, 'the one who trusted them');
  assert.ok(holder.alive);
  assert.equal(holder.pickups.shield, 1, 'and the shield is still theirs');
  assert.ok(w.flameTtl[idx(7, 5)]! > 0);
});

test('shield cover: what counts is where the centre is when the bomb goes off', () => {
  // Half-way out of the lane but with the centre still on the tile: the blast stops.
  const { w, holder, behind } = queue(3);
  holder.y -= 120;
  run(w, 3);
  assert.ok(behind.alive);
  assert.equal(holder.pickups.shield, 0);
  // The centre on the next tile up: the blast goes on.
  const v = queue(3);
  v.holder.y -= 130;
  run(v.w, 3);
  assert.ok(!v.behind.alive);
  assert.equal(v.holder.pickups.shield, 1);
});

test('shield cover: during the blink after it a second blast stops there too, at no cost', () => {
  const { w, holder, behind } = queue(3);
  run(w, 3);
  run(w, TUNING.flameTicks);
  assert.equal(w.flameTtl[idx(5, 5)], 0, 'the first blast is over');
  // Another, from the other side, while the holder still blinks.
  const p = place(w, 8, 5, 0);
  p.range = 4;
  behind.x = behind.prevX = centre(3);
  run(w, 1, BOMB);
  w.bombs[0]!.fuse = 2;
  place(w, 1, 13, 0);
  assert.ok(holder.invulnTicks > 0);
  const events = run(w, 2);
  assert.ok(events.some((e) => e.type === 'shieldBlocked' && e.player === 1));
  assert.ok(!events.some((e) => e.type === 'shieldUsed'));
  assert.ok(w.flameTtl[idx(5, 5)]! > 0);
  assert.equal(w.flameTtl[idx(4, 5)], 0);
  assert.ok(behind.alive, 'safe behind them again, on the other side');

  // Once the blink is over, with no shield left, they stop nothing.
  run(w, TUNING.shieldTicks);
  assert.equal(holder.invulnTicks, 0);
  const q = place(w, 8, 5, 0);
  q.range = 5;
  run(w, 1, BOMB);
  w.bombs[0]!.fuse = 2;
  place(w, 1, 13, 0);
  run(w, 2);
  assert.ok(!holder.alive);
  assert.ok(!behind.alive);
});

test('shield cover: two shields, two blasts stopped, one used up each time', () => {
  const { w, holder, behind } = queue(3);
  holder.pickups.shield = 2;
  run(w, 3);
  assert.equal(holder.pickups.shield, 1);
  assert.ok(behind.alive);
  // Long after the blink, another blast: the second shield stops it.
  run(w, TUNING.shieldTicks + 10);
  assert.equal(holder.invulnTicks, 0);
  const p = place(w, 3, 5, 0);
  run(w, 1, BOMB);
  w.bombs[0]!.fuse = 2;
  place(w, 1, 13, 0);
  const events = run(w, 2);
  assert.ok(events.some((e) => e.type === 'shieldUsed' && e.player === 1));
  assert.equal(holder.pickups.shield, 0);
  assert.ok(holder.alive && behind.alive);
  assert.equal(p.range, 4);
});

test('shield cover: nobody else stops a blast, and standing on the bomb stops no arm', () => {
  const plain = queue(3);
  plain.holder.pickups.shield = 0;
  run(plain.w, 3);
  assert.ok(!plain.holder.alive && !plain.behind.alive);

  // On the bomb's own tile, shield and all: every arm goes out as ever.
  const w = emptyWorld();
  const p = place(w, 3, 5, 0);
  p.range = 4;
  p.pickups.shield = 1;
  run(w, 1, BOMB);
  w.bombs[0]!.fuse = 2;
  const q = place(w, 5, 5, 1);
  run(w, 2);
  assert.ok(p.alive, 'the shield saves the one on the bomb');
  assert.equal(p.pickups.shield, 0);
  assert.ok(!q.alive, 'and nobody else');
});

test('shield cover: in capture the flag, a holder between a bomb and the flag keeps it still', () => {
  const w = emptyWorld(['human', 'human', 'off', 'off'], { mode: 'ctf', teams: [0, 1, 2, 3] });
  const f = w.flag!;
  const p = place(w, f.tx - 3, f.ty, 0);
  p.range = 4;
  run(w, 1, BOMB);
  w.bombs[0]!.fuse = 2;
  place(w, 1, 13, 0);
  const holder = place(w, f.tx - 1, f.ty, 1);
  holder.pickups.shield = 1;
  const events = run(w, 2 + 41);
  assert.ok(!events.some((e) => e.type === 'flagJump'));
  assert.equal(f.state, 'ground');
  assert.deepEqual([f.tx, f.ty], [(COLS - 1) / 2, 7]);
  assert.ok(holder.alive);
});

test('shield cover: the blast stops at the holder whichever way it comes', () => {
  for (const [bx, by, d] of [[5, 2, DOWN], [5, 8, UP], [2, 5, RIGHT], [8, 5, LEFT]] as const) {
    const w = emptyWorld();
    const p = place(w, bx, by, 0);
    p.range = 6;
    run(w, 1, BOMB);
    w.bombs[0]!.fuse = 2;
    place(w, 1, 13, 0);
    const holder = place(w, 5, 5, 1);
    holder.pickups.shield = 1;
    run(w, 2);
    const beyond = idx(5 + (d === RIGHT ? 1 : d === LEFT ? -1 : 0), 5 + (d === DOWN ? 1 : d === UP ? -1 : 0));
    assert.ok(w.flameTtl[idx(5, 5)]! > 0, `from ${d}: the end of the blast under the holder`);
    assert.equal(w.flameTtl[beyond], 0, `from ${d}: nothing beyond`);
  }
});
