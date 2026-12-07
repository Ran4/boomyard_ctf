import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COLS, HALF, JINXES, POWERUPS, ROWS, TICK_HZ, TILE, TUNING } from '../src/config.ts';
import type { PowerupKind } from '../src/config.ts';
import {
  CRATE,
  DOWN,
  FLOOR,
  LEFT,
  NO_INPUT,
  RIGHT,
  SPAWNS,
  UP,
  WALL,
  centre,
  createWorld,
  idx,
  speedOf,
  step,
  tileOf,
} from '../src/sim/world.ts';
import type { Dir, GameEvent, PlayerInput, SeatKind, World } from '../src/sim/world.ts';

const S = TUNING.baseSpeed;
const DUEL: SeatKind[] = ['human', 'human', 'off', 'off'];

/** A world past its start delay, with the crates and pickups removed so tests lay out their own. */
function emptyWorld(seats?: SeatKind[]): World {
  const w = createWorld(1, seats);
  w.tick = TUNING.roundStartTicks;
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
    w.hidden[i] = -1;
  }
  return w;
}

const hold = (...dirs: Dir[]): PlayerInput => ({ dirs, bomb: false });
const BOMB: PlayerInput = { dirs: [], bomb: true };
const PUNCH: PlayerInput = { dirs: [], bomb: false, punch: true };
const DETONATE: PlayerInput = { dirs: [], bomb: false, detonate: true };
const STOP: PlayerInput = { dirs: [], bomb: false, stop: true };
const item = (kind: PowerupKind): number => POWERUPS.indexOf(kind);

/** Step player one with `input` for so many ticks. */
function run(w: World, ticks: number, input: PlayerInput = NO_INPUT): void {
  for (let i = 0; i < ticks; i++) step(w, [input]);
}

/** Step with `input` until `done`, failing if it takes more than `limit` ticks. Returns the ticks used. */
function runUntil(w: World, input: PlayerInput, done: () => boolean, limit = 600): number {
  for (let n = 0; n < limit; n++) {
    if (done()) return n;
    step(w, [input]);
  }
  assert.fail('condition not reached');
}

function place(w: World, tx: number, ty: number, player = 0): void {
  const p = w.players[player]!;
  p.x = centre(tx);
  p.y = centre(ty);
}

/** Step with `input`, collecting every event along the way. */
function record(w: World, ticks: number, input: PlayerInput = NO_INPUT): GameEvent[] {
  const seen: GameEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    step(w, [input]);
    seen.push(...w.events);
  }
  return seen;
}

/** Set a blast going on a tile, as if a bomb had just reached it. */
function ignite(w: World, tx: number, ty: number, ticks = 3): void {
  w.flameTtl[idx(tx, ty)] = ticks;
}

const flames = (w: World): number => w.flameTtl.reduce((n, t) => n + (t > 0 ? 1 : 0), 0);

test('arena: border, pillar lattice, clear spawns, same seed gives same layout', () => {
  const w = createWorld(42);
  assert.equal(COLS % 2, 1);
  assert.equal(ROWS % 2, 1);
  for (let x = 0; x < COLS; x++) {
    assert.equal(w.tiles[idx(x, 0)], WALL);
    assert.equal(w.tiles[idx(x, ROWS - 1)], WALL);
  }
  assert.equal(w.tiles[idx(2, 2)], WALL);
  assert.equal(w.tiles[idx(4, 6)], WALL);
  for (const [sx, sy] of SPAWNS) {
    assert.equal(w.tiles[idx(sx, sy)], FLOOR);
    assert.equal(w.tiles[idx(sx + (sx === 1 ? 1 : -1), sy)], FLOOR);
    assert.equal(w.tiles[idx(sx, sy + (sy === 1 ? 1 : -1))], FLOOR);
  }
  assert.deepEqual(createWorld(42).tiles, w.tiles);
  assert.deepEqual(createWorld(42).hidden, w.hidden);
  assert.notDeepEqual(createWorld(43).tiles, w.tiles);
  // Every pickup is under a crate.
  w.hidden.forEach((k, i) => {
    if (k >= 0) assert.equal(w.tiles[i], CRATE);
  });
});

test('round start: nobody can move or bomb until the start delay is over', () => {
  const w = createWorld(1);
  const p = w.players[0]!;
  for (let i = 0; i < TUNING.roundStartTicks; i++) step(w, [{ dirs: [RIGHT], bomb: true }]);
  assert.equal(p.x, centre(1));
  assert.equal(w.bombs.length, 0);
  step(w, [hold(RIGHT)]);
  assert.equal(p.x, centre(1) + S);
});

test('walking: 1 px a tick, and stops dead centre against a wall', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  assert.equal(S, 16, '1 px = 16 sub-units');
  run(w, 1, hold(RIGHT));
  assert.equal(p.x, centre(1) + S);
  assert.equal(p.y, centre(1));
  run(w, 600, hold(LEFT));
  assert.equal(p.x, centre(1));
  assert.equal(p.moving, false);
  assert.equal(p.facing, LEFT);
});

test('corner cut: off the lane with the way ahead open, you go forward and drift across at once', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  place(w, 1, 1);
  const off = 2 * S + 12; // below the row's centre line, still in tile (1,1)
  p.y = centre(1) + off;
  run(w, 1, hold(RIGHT));
  assert.equal(p.x, centre(1) + S, 'forward at full speed');
  assert.equal(p.y, centre(1) + off - S, 'and across at full speed in the same tick');
  assert.equal(p.facing, RIGHT);

  // Let go mid-cut: you stay where you are, off-centre both ways.
  run(w, 5);
  assert.equal(p.x, centre(1) + S);
  assert.equal(p.y, centre(1) + off - S);

  run(w, 2, hold(RIGHT));
  assert.equal(p.y, centre(1), 'the drift stops on the centre line');
  assert.equal(p.x, centre(1) + 3 * S);
});

test('pressing into a pillar off-centre lines you up with your own tile and no more', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  place(w, 1, 2); // (2,2) is a pillar
  run(w, 5, hold(RIGHT));
  assert.equal(p.x, centre(1));
  assert.equal(p.y, centre(2));

  p.y = centre(2) + 48;
  run(w, 1, hold(RIGHT));
  assert.equal(p.x, centre(1), 'no way forward');
  assert.equal(p.y, centre(2) + 48 - S, 'but drawn to the centre line');
  run(w, 30, hold(RIGHT));
  assert.equal(p.y, centre(2), 'and it ends there: no slide round the pillar');
  assert.equal(p.x, centre(1));
  assert.equal(p.moving, false);
});

test('pressing into a crate or a bomb off-centre does nothing at all: only a pillar lines you up', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  w.tiles[idx(3, 2)] = CRATE;
  place(w, 3, 1);
  p.x = centre(3) + 48;
  run(w, 10, hold(DOWN));
  assert.equal(p.x, centre(3) + 48);
  assert.equal(p.y, centre(1));
  assert.equal(p.moving, false);

  w.tiles[idx(3, 2)] = FLOOR;
  w.players[1]!.x = centre(3);
  w.players[1]!.y = centre(2);
  step(w, [undefined, BOMB]);
  run(w, 10, hold(DOWN));
  assert.equal(p.x, centre(3) + 48, 'the same in front of a bomb');

  // On the lane you still walk up to the middle of your tile.
  p.x = centre(3);
  p.y = centre(1) - 40;
  run(w, 10, hold(DOWN));
  assert.equal(p.y, centre(1));
});

test('pressing into the outer wall off-centre does nothing at all', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  place(w, 1, 1);
  p.x = centre(1) + 40;
  run(w, 10, hold(UP));
  assert.equal(p.x, centre(1) + 40);
  assert.equal(p.y, centre(1));
  assert.equal(p.facing, UP);
});

test('two keys held: you keep going until the other lane opens, then turn into it', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  place(w, 1, 2);
  p.y = centre(2) + 48;
  p.facing = UP;
  // Beside the pillar RIGHT has no lane, so UP carries on; the tick the centre enters
  // row 1, RIGHT takes over and the rest of the way up becomes the corner cut.
  let turnedAt = -1;
  for (let i = 0; i < 60; i++) {
    const beforeY = p.y;
    step(w, [hold(RIGHT, UP)]);
    assert.ok(p.y <= beforeY, 'never pulled back down');
    if (turnedAt < 0 && (p.facing as Dir) === RIGHT) turnedAt = tileOf(beforeY);
  }
  assert.equal(turnedAt, 1, 'turned on the first tick inside the open row');
  assert.equal(p.y, centre(1));
  assert.ok(p.x > centre(3));
});

test('two keys held across open ground make a staircase, not a jitter', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  for (let i = 0; i < 520; i++) {
    const [bx, by] = [p.x, p.y];
    step(w, [hold(RIGHT, DOWN)]);
    assert.ok(p.x >= bx && p.y >= by, `tick ${i}: went backwards`);
    assert.equal(w.tiles[idx(tileOf(p.x), tileOf(p.y))], FLOOR);
  }
  assert.equal(p.x, centre(COLS - 2));
  assert.equal(p.y, centre(ROWS - 2));
});

test('held hard against a wall, a second key is ignored until the first is released', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  p.facing = UP;
  run(w, 10, hold(RIGHT, UP));
  assert.equal(p.x, centre(1));
  assert.equal(p.moving, false);
  run(w, 1, hold(RIGHT));
  assert.equal(p.x, centre(1) + S);
});

test('the centre never enters a solid tile, whatever is pressed', () => {
  const w = createWorld(7);
  w.tick = TUNING.roundStartTicks;
  const p = w.players[0]!;
  const dirs: Dir[] = [UP, RIGHT, DOWN, LEFT];
  let s = 12345;
  for (let i = 0; i < 6000; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    const a = dirs[(s >>> 8) % 4]!;
    const b = dirs[(s >>> 12) % 4]!;
    const held = (s >>> 16) % 5 === 0 ? [] : a === b ? [a] : [a, b];
    step(w, [{ dirs: held, bomb: false }]);
    assert.equal(w.tiles[idx(tileOf(p.x), tileOf(p.y))], FLOOR, `tick ${i}`);
  }
});

test('bomb: one at a time, 120 ticks from the press to the blast, 31 ticks of blast', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  place(w, 3, 1);
  step(w, [BOMB]);
  assert.equal(w.bombs.length, 1);
  step(w, [BOMB]);
  assert.equal(w.bombs.length, 1, 'no second bomb on the same tile, and only one until a pickup');
  place(w, 9, 9); // out of the way

  assert.equal(TUNING.bombFuseTicks, 120);
  run(w, TUNING.bombFuseTicks - 2);
  assert.equal(w.bombs.length, 1, 'one tick before the fuse runs out');
  assert.equal(flames(w), 0);
  step(w, []);
  assert.equal(w.bombs.length, 0);
  assert.equal(p.activeBombs, 0);

  // Range 2: left to (1,1), right to (5,1); up is the border; down (3,2) and (3,3) are open.
  for (const [x, y] of [[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [3, 2], [3, 3]] as const) {
    assert.ok(w.flameTtl[idx(x, y)]! > 0, `blast at ${x},${y}`);
  }
  assert.equal(flames(w), 7, 'full length at once, and nowhere else');

  assert.equal(TUNING.flameTicks, 31);
  run(w, TUNING.flameTicks - 1);
  assert.equal(flames(w), 7, 'still there on its 31st tick');
  place(w, 5, 1);
  step(w, []);
  assert.equal(flames(w), 0);
  assert.ok(p.alive, 'stepping in the tick after it ends is safe');
});

test('blast: deadly on its last tick', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  place(w, 3, 1);
  step(w, [BOMB]);
  place(w, 9, 9);
  run(w, TUNING.bombFuseTicks + TUNING.flameTicks - 2);
  assert.ok(p.alive);
  place(w, 5, 1);
  step(w, []);
  assert.equal(p.alive, false);
});

test('a bomb is solid once your centre has left its tile: no stepping back at all', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  place(w, 3, 1);
  step(w, [BOMB]);
  // On the bomb's own tile you move freely, back through its centre too.
  run(w, 3, hold(RIGHT));
  run(w, 5, hold(LEFT));
  assert.equal(p.x, centre(3) - 2 * S);
  runUntil(w, hold(RIGHT), () => tileOf(p.x) === 4);
  const x = p.x;
  run(w, 10, hold(LEFT));
  assert.equal(p.x, x);
  assert.equal(p.moving, false);
});

test('blast: stops at the first crate, which is gone 44 ticks later and shows its pickup', () => {
  const w = emptyWorld();
  w.tiles[idx(2, 1)] = CRATE;
  w.tiles[idx(3, 1)] = CRATE;
  w.hidden[idx(2, 1)] = POWERUPS.indexOf('bomb');
  place(w, 1, 1);
  step(w, [BOMB]);
  place(w, 9, 9);
  run(w, TUNING.bombFuseTicks);
  assert.equal(w.bombs.length, 0);
  assert.ok(w.burn[idx(2, 1)]! > 0);
  assert.equal(w.burn[idx(3, 1)], 0, 'the crate behind is untouched');
  assert.equal(w.flameTtl[idx(2, 1)], 0, 'no blast on the crate itself');

  assert.equal(TUNING.crateBurnTicks, 44);
  run(w, TUNING.crateBurnTicks - 1);
  assert.equal(w.tiles[idx(2, 1)], CRATE, 'still solid on the 43rd tick after the blast');
  assert.equal(flames(w), 0, 'the blast itself is long over');
  step(w, []);
  assert.equal(w.tiles[idx(2, 1)], FLOOR);
  assert.equal(w.items[idx(2, 1)], POWERUPS.indexOf('bomb'));
  assert.equal(w.tiles[idx(3, 1)], CRATE);
});

test('pickups: collected the tick your centre enters the tile; bomb, blast and speed add up to a cap', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  w.items[idx(2, 1)] = item('bomb');
  w.items[idx(3, 1)] = item('fire');
  w.items[idx(4, 1)] = item('speed');
  runUntil(w, hold(RIGHT), () => tileOf(p.x) === 2);
  assert.equal(p.pickups.bomb, 1);
  assert.equal(p.maxBombs, TUNING.startBombs + 1);
  runUntil(w, hold(RIGHT), () => tileOf(p.x) === 4);
  assert.equal(p.range, TUNING.startRange + 1, 'one more tile of blast');
  assert.equal(p.pickups.speed, 1);
  assert.ok(w.items.every((k) => k === -1));

  const before = p.x;
  run(w, 1, hold(RIGHT));
  assert.equal(p.x - before, S + TUNING.speedPerPickup, 'a quarter of a pixel faster');
  assert.equal(S + TUNING.speedPerPickup, 20, 'which is the measured walking speed, 1.25 px');

  // Two bombs can now be out at once.
  step(w, [BOMB]);
  runUntil(w, hold(RIGHT), () => tileOf(p.x) === 5);
  step(w, [BOMB]);
  assert.equal(w.bombs.length, 2);

  // The caps.
  p.pickups.speed = 99;
  assert.equal(speedOf(p), S + TUNING.speedPerPickup * TUNING.maxSpeedPickups);
  assert.equal(speedOf(p), 28, 'the measured top speed, 1.75 px');
  p.range = TUNING.maxRange;
  p.maxBombs = TUNING.maxBombs;
  w.items[idx(7, 1)] = item('fire');
  w.items[idx(8, 1)] = item('bomb');
  runUntil(w, hold(RIGHT), () => tileOf(p.x) === 8);
  assert.equal(p.range, TUNING.maxRange);
  assert.equal(p.maxBombs, TUNING.maxBombs);
});

test('a longer blast reaches further', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  p.range = 4;
  place(w, 5, 5);
  step(w, [BOMB]);
  run(w, TUNING.bombFuseTicks - 1);
  place(w, 5, 9);
  step(w, []);
  assert.ok(w.flameTtl[idx(9, 5)]! > 0);
  assert.equal(w.flameTtl[idx(10, 5)], 0);
  assert.ok(w.flameTtl[idx(5, 9)]! > 0);
  assert.equal(p.alive, false, 'and the far end of it is as deadly as the middle');
});

test('a blast burns a pickup lying in its way and stops there', () => {
  const w = emptyWorld();
  w.items[idx(2, 1)] = POWERUPS.indexOf('kick');
  place(w, 1, 1);
  step(w, [BOMB]);
  place(w, 9, 9);
  run(w, TUNING.bombFuseTicks);
  assert.equal(w.items[idx(2, 1)], -1);
  assert.ok(w.flameTtl[idx(2, 1)]! > 0);
  assert.equal(w.flameTtl[idx(3, 1)], 0);
});

test('chain reaction: a bomb caught in a blast goes off 7 ticks after that blast began', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  p.maxBombs = 2;
  place(w, 1, 1);
  step(w, [BOMB]);
  place(w, 3, 1);
  run(w, 30);
  step(w, [BOMB]); // 31 ticks after the first
  place(w, 9, 9);
  run(w, TUNING.bombFuseTicks - 31);
  assert.equal(w.bombs.length, 1, 'first bomb has gone off');
  assert.equal(w.flameTtl[idx(3, 1)], 0, 'its blast stops short of the second bomb');
  assert.equal(TUNING.chainDelayTicks, 7);
  run(w, TUNING.chainDelayTicks - 1);
  assert.equal(w.bombs.length, 1);
  step(w, []);
  assert.equal(w.bombs.length, 0);
  assert.ok(w.flameTtl[idx(5, 1)]! > 0, 'second blast reaches further along the row');
});

// -------------------------------------------------------------------- kick

/** Player one lays a bomb on (3,3) and steps off it to the left, ready to push against it. */
function bombToKick(w: World): void {
  const p = w.players[0]!;
  place(w, 3, 3);
  step(w, [BOMB]);
  runUntil(w, hold(LEFT), () => tileOf(p.x) === 2);
}

/** The same, and then the push that sets it sliding to the right. */
function kickIt(w: World): void {
  bombToKick(w);
  run(w, TUNING.kickPushTicks, hold(RIGHT));
}

test('kick: push against a bomb for four ticks and it slides, at 2 px a tick, until something is in the way', () => {
  const w = emptyWorld(DUEL);
  const p = w.players[0]!;
  p.pickups.kick = 1;
  place(w, 3, 3);
  step(w, [BOMB]);
  const laid = w.tick;
  runUntil(w, hold(LEFT), () => tileOf(p.x) === 2);
  const bomb = w.bombs[0]!;

  assert.equal(TUNING.kickPushTicks, 4);
  run(w, 3, hold(RIGHT));
  assert.equal(bomb.slide, -1, 'three ticks of pushing do nothing');
  step(w, [hold(RIGHT)]);
  assert.equal(bomb.slide, RIGHT);
  assert.equal(TUNING.kickSpeed, 32, '2 px');
  assert.equal(bomb.x, centre(3) + TUNING.kickSpeed, 'it moves on the fourth');
  assert.equal(w.bombGrid[idx(4, 3)], 1, 'taking the next tile as it sets off');
  assert.equal(w.bombGrid[idx(3, 3)], 1, 'and keeping the one it is leaving until it is half-way out');

  // So the kicker cannot follow at once: three more ticks held, seven lost in all.
  const x = p.x;
  run(w, 3, hold(RIGHT));
  assert.equal(p.x, x);
  assert.equal(w.bombGrid[idx(3, 3)], 0, 'half-way out now');
  step(w, [hold(RIGHT)]);
  assert.equal(p.x, x + S);

  run(w, 100);
  assert.equal(bomb.slide, -1, 'stopped by the outer wall');
  assert.equal(bomb.x, centre(COLS - 2));
  assert.equal(bomb.tx, COLS - 2);
  assert.equal(w.bombGrid[idx(COLS - 2, 3)], 1);
  assert.equal(w.bombGrid.reduce((n, v) => n + v, 0), 1, 'nothing left behind on the way');

  // The fuse kept running all the while.
  runUntil(w, NO_INPUT, () => w.bombs.length === 0);
  assert.equal(w.tick, laid + TUNING.bombFuseTicks);
  assert.ok(w.flameTtl[idx(COLS - 2, 3)]! > 0, 'and it goes off where it ended up');
});

test('kick: the pushing has to be four ticks running, but you need not be lined up', () => {
  const taps = emptyWorld(DUEL);
  taps.players[0]!.pickups.kick = 1;
  bombToKick(taps);
  for (let i = 0; i < 5; i++) {
    run(taps, 3, hold(RIGHT));
    run(taps, 1);
  }
  assert.equal(taps.bombs[0]!.slide, -1);
  assert.equal(taps.bombs[0]!.x, centre(3));

  // Off the lane, on the tile next to the bomb: nothing pulls you on to it, and the kick works.
  const off = emptyWorld(DUEL);
  const p = off.players[0]!;
  p.pickups.kick = 1;
  place(off, 3, 3);
  step(off, [BOMB]);
  place(off, 3, 2);
  p.y = centre(2) + 100; // most of the way down towards the bomb's row, still in tile (3,2)
  p.x = centre(3);
  run(off, TUNING.kickPushTicks, hold(DOWN));
  assert.equal(off.bombs[0]!.slide, DOWN);
});

test('kick: stops on the tile before a crate, another bomb, a player or a pickup', () => {
  const crate = emptyWorld(DUEL);
  crate.players[0]!.pickups.kick = 1;
  crate.tiles[idx(7, 3)] = CRATE;
  kickIt(crate);
  run(crate, 60);
  assert.equal(crate.bombs[0]!.x, centre(6));
  assert.equal(crate.bombs[0]!.slide, -1);

  const player = emptyWorld(DUEL);
  player.players[0]!.pickups.kick = 1;
  place(player, 7, 3, 1);
  kickIt(player);
  run(player, 60);
  assert.equal(player.bombs[0]!.x, centre(6));

  const pickup = emptyWorld(DUEL);
  pickup.players[0]!.pickups.kick = 1;
  pickup.items[idx(7, 3)] = item('fire');
  kickIt(pickup);
  run(pickup, 60);
  assert.equal(pickup.bombs[0]!.x, centre(6));
  assert.equal(pickup.items[idx(7, 3)], item('fire'), 'and the pickup is untouched');

  const other = emptyWorld(DUEL);
  other.players[0]!.pickups.kick = 1;
  other.players[0]!.maxBombs = 2;
  place(other, 7, 3);
  step(other, [BOMB]);
  kickIt(other);
  run(other, 60);
  assert.equal(other.bombs[1]!.x, centre(6));
  assert.equal(other.bombs[0]!.x, centre(7), 'the bomb it ran into stays put');
});

test('kick: nothing happens without the pickup, or with no room behind the bomb', () => {
  const none = emptyWorld(DUEL);
  bombToKick(none);
  run(none, 20, hold(RIGHT));
  assert.equal(none.bombs[0]!.x, centre(3));
  assert.equal(none.bombs[0]!.slide, -1);

  const tight = emptyWorld(DUEL);
  tight.players[0]!.pickups.kick = 1;
  tight.tiles[idx(4, 3)] = CRATE;
  bombToKick(tight);
  run(tight, 20, hold(RIGHT));
  assert.equal(tight.bombs[0]!.x, centre(3));
  assert.equal(tight.bombGrid[idx(3, 3)], 1);
});

test('kick: the fourth button stops the bomb you kicked at once, on the centre of the tile it is over', () => {
  // Not yet half-way out of the tile it started from: back on to that one.
  const early = emptyWorld(DUEL);
  early.players[0]!.pickups.kick = 1;
  kickIt(early);
  run(early, 2);
  const a = early.bombs[0]!;
  assert.equal(a.x, centre(3) + 3 * TUNING.kickSpeed);
  step(early, [STOP]);
  assert.equal(a.x, centre(3));
  assert.equal(a.tx, 3);
  assert.equal(a.slide, -1);
  assert.equal(early.bombGrid[idx(3, 3)], 1);
  assert.equal(early.bombGrid[idx(4, 3)], 0);
  run(early, 10);
  assert.equal(a.x, centre(3), 'and it stays stopped');

  // Past half-way: on to the tile it is now over.
  const late = emptyWorld(DUEL);
  late.players[0]!.pickups.kick = 1;
  kickIt(late);
  run(late, 5);
  const b = late.bombs[0]!;
  assert.equal(tileOf(b.x), 4);
  step(late, [STOP]);
  assert.equal(b.x, centre(4));
  assert.equal(late.bombGrid[idx(4, 3)], 1);
  assert.equal(late.bombGrid[idx(3, 3)], 0);

  // Somebody else's button does nothing to it.
  const theirs = emptyWorld(DUEL);
  theirs.players[0]!.pickups.kick = 1;
  kickIt(theirs);
  step(theirs, [undefined, STOP]);
  assert.equal(theirs.bombs[0]!.slide, RIGHT);
});

// -------------------------------------------------------------------- mitt

/** Player one lays a bomb on (3,3), steps off it to the left and turns to face it. */
function bombToPunch(w: World): void {
  bombToKick(w);
  step(w, [hold(RIGHT)]);
  assert.equal(w.players[0]!.facing, RIGHT);
}

test('mitt: a punch sends the bomb in front of you three tiles on, over what is in between; its fuse waits in the air', () => {
  const w = emptyWorld(DUEL);
  const p = w.players[0]!;
  p.pickups.mitt = 1;
  w.tiles[idx(4, 3)] = CRATE;
  bombToPunch(w);
  const bomb = w.bombs[0]!;
  const fuse = bomb.fuse;

  step(w, [PUNCH]);
  assert.equal(bomb.state, 'air', 'it leaves on the tick of the press');
  assert.equal(w.bombGrid[idx(3, 3)], 0);
  assert.equal(TUNING.punchTiles, 3);
  assert.equal(TUNING.punchTicks[RIGHT], 17);
  run(w, TUNING.punchTicks[RIGHT]! - 1);
  assert.equal(bomb.state, 'air', 'still up on the last tick of the flight');
  ignite(w, 5, 3);
  step(w, []);
  assert.equal(bomb.state, 'ground');
  assert.equal(bomb.tx, 6);
  assert.equal(bomb.x, centre(6));
  assert.equal(w.bombGrid[idx(6, 3)], 1);
  assert.equal(bomb.fuse, fuse, 'the fuse stood still, and the blast under it did nothing');
  run(w, fuse - 1);
  assert.equal(w.bombs.length, 1);
  step(w, []);
  assert.equal(w.bombs.length, 0);
  assert.ok(w.flameTtl[idx(6, 3)]! > 0);
});

test('mitt: a punch holds you still for eleven ticks, hit or miss; without the pickup the button does nothing', () => {
  const w = emptyWorld(DUEL);
  const p = w.players[0]!;
  p.pickups.mitt = 1;
  place(w, 5, 5);
  const events = record(w, 1, PUNCH);
  assert.ok(events.some((e) => e.type === 'punch' && !e.hit));
  assert.equal(TUNING.punchLockTicks, 11);
  run(w, TUNING.punchLockTicks, hold(RIGHT));
  assert.equal(p.x, centre(5));
  step(w, [hold(RIGHT)]);
  assert.equal(p.x, centre(5) + S);

  const bare = emptyWorld(DUEL);
  bombToPunch(bare);
  step(bare, [PUNCH]);
  assert.equal(bare.bombs[0]!.state, 'ground');
  run(bare, 1, hold(LEFT));
  assert.ok(bare.players[0]!.moving);
});

test('mitt: the bomb has to be on the tile 13.5 px ahead - not under you, not behind you', () => {
  // Standing on its centre, the tile ahead is the next one along.
  const on = emptyWorld(DUEL);
  on.players[0]!.pickups.mitt = 1;
  place(on, 3, 3);
  step(on, [BOMB]);
  step(on, [PUNCH]);
  assert.equal(on.bombs[0]!.state, 'ground');

  // Facing away from it.
  const away = emptyWorld(DUEL);
  away.players[0]!.pickups.mitt = 1;
  bombToKick(away);
  assert.equal(away.players[0]!.facing, LEFT);
  step(away, [PUNCH]);
  assert.equal(away.bombs[0]!.state, 'ground');

  // On its tile but short of its centre and facing it: that is in reach.
  const edge = emptyWorld(DUEL);
  const p = edge.players[0]!;
  p.pickups.mitt = 1;
  place(edge, 3, 3);
  step(edge, [BOMB]);
  p.x = centre(3) - 100; // 6.25 px short of the bomb's centre
  p.facing = RIGHT;
  step(edge, [PUNCH]);
  assert.equal(edge.bombs[0]!.state, 'air');
});

test('mitt: coming down on a crate, a pickup, a bomb or a player the bomb bounces on a tile at a time', () => {
  const w = emptyWorld(DUEL);
  const p = w.players[0]!;
  p.pickups.mitt = 1;
  p.maxBombs = 2;
  w.tiles[idx(6, 3)] = CRATE;
  w.items[idx(7, 3)] = item('speed');
  place(w, 8, 3);
  step(w, [BOMB]);
  place(w, 9, 3, 1); // player two stands on the tile after the crate, the pickup and the other bomb
  bombToPunch(w);
  step(w, [PUNCH]);
  const events = record(w, TUNING.punchTicks[RIGHT]! + 4 * TUNING.bounceTicks);
  const bomb = w.bombs[1]!;
  assert.equal(bomb.state, 'ground');
  assert.equal(bomb.tx, 10, 'over the crate, the pickup, the other bomb and the player');
  assert.equal(events.filter((e) => e.type === 'bounce').length, 4);
  assert.equal(TUNING.bounceTicks, 12);
  assert.equal(w.items[idx(7, 3)], item('speed'), 'the pickup is unharmed');
  assert.ok(w.players[1]!.alive, 'and so is the player');
});

test('mitt: punched through the outer wall, a bomb comes in again on the opposite side; up takes longer than down', () => {
  const down = emptyWorld(DUEL);
  const p = down.players[0]!;
  p.pickups.mitt = 1;
  place(down, 3, 12);
  step(down, [BOMB]);
  runUntil(down, hold(UP), () => tileOf(p.y) === 11);
  step(down, [hold(DOWN)]);
  step(down, [PUNCH]);
  // Three tiles on from row 12 is the top wall: taken, so one bounce more.
  run(down, TUNING.punchTicks[DOWN]!);
  assert.equal(down.bombs[0]!.state, 'air');
  run(down, TUNING.bounceTicks);
  assert.equal(down.bombs[0]!.state, 'ground');
  assert.equal(down.bombs[0]!.tx, 3);
  assert.equal(down.bombs[0]!.ty, 1);
  assert.equal(down.bombs[0]!.y, centre(1));

  assert.deepEqual(TUNING.punchTicks, [24, 17, 19, 17], 'up, right, down, left');
});

// ------------------------------------------------------------------ remote

test('remote: bombs wait for the third button, which sets off the oldest one', () => {
  const w = emptyWorld(DUEL);
  const p = w.players[0]!;
  p.pickups.remote = 1;
  p.maxBombs = 2;
  place(w, 3, 3);
  step(w, [BOMB]);
  place(w, 9, 3);
  step(w, [BOMB]);
  place(w, 9, 9);
  run(w, 3 * TUNING.bombFuseTicks);
  assert.equal(w.bombs.length, 2, 'no fuse');

  step(w, [DETONATE]);
  assert.equal(w.bombs.length, 1);
  assert.ok(w.flameTtl[idx(3, 3)]! > 0, 'the first one laid, at once');
  assert.equal(w.flameTtl[idx(9, 3)], 0);
  step(w, [DETONATE]);
  assert.equal(w.bombs.length, 0);
  assert.equal(p.activeBombs, 0);

  // Nothing to set off, and nothing happens without the pickup.
  step(w, [DETONATE]);
  const bare = emptyWorld(DUEL);
  step(bare, [BOMB]);
  step(bare, [DETONATE]);
  assert.equal(bare.bombs.length, 1);
});

test('remote: another blast still sets one off, and it goes off by itself 148 ticks after its owner is knocked out', () => {
  const chained = emptyWorld(DUEL);
  chained.players[0]!.pickups.remote = 1;
  place(chained, 3, 3);
  step(chained, [BOMB]);
  place(chained, 9, 9);
  ignite(chained, 3, 3);
  step(chained, []);
  run(chained, TUNING.chainDelayTicks - 1);
  assert.equal(chained.bombs.length, 1);
  step(chained, []);
  assert.equal(chained.bombs.length, 0);

  // Three players, so that the round goes on after its owner is out.
  const orphan = emptyWorld(['human', 'human', 'human', 'off']);
  orphan.players[0]!.pickups.remote = 1;
  place(orphan, 3, 3);
  step(orphan, [BOMB]);
  place(orphan, 9, 9);
  run(orphan, 300);
  ignite(orphan, 9, 9);
  step(orphan, []);
  assert.equal(orphan.players[0]!.alive, false);
  assert.equal(orphan.bombs[0]!.remote, false);
  assert.equal(TUNING.remoteOrphanTicks, 148);
  run(orphan, TUNING.remoteOrphanTicks - 1);
  assert.equal(orphan.bombs.length, 1);
  step(orphan, []);
  assert.equal(orphan.bombs.length, 0);
});

// ------------------------------------------------------------------ shield

test('shield: one blast uses it up and you walk away; the next one counts', () => {
  const w = emptyWorld(DUEL);
  const p = w.players[0]!;
  p.pickups.shield = 1;
  ignite(w, 1, 1, TUNING.flameTicks);
  const events = record(w, 1);
  assert.ok(p.alive);
  assert.equal(p.pickups.shield, 0);
  assert.ok(events.some((e) => e.type === 'shieldUsed'));
  run(w, TUNING.flameTicks);
  assert.ok(p.alive, 'the same blast cannot get you a moment later');
  assert.ok(TUNING.shieldTicks > TUNING.flameTicks);

  run(w, TUNING.shieldTicks);
  assert.equal(p.invulnTicks, 0);
  ignite(w, 1, 1);
  step(w, []);
  assert.equal(p.alive, false);
});

// -------------------------------------------------------------------- jinx

test('jinx: picking one up gives a random handicap that wears off', () => {
  const w = emptyWorld(DUEL);
  const p = w.players[0]!;
  w.items[idx(2, 1)] = item('jinx');
  runUntil(w, hold(RIGHT), () => tileOf(p.x) === 2);
  assert.ok(p.jinx !== null && JINXES.includes(p.jinx));
  assert.equal(TUNING.jinxTicks, 1022);
  assert.equal(p.jinxTicks, TUNING.jinxTicks);
  p.jinx = 'slow'; // one that cannot knock you out while the test waits
  run(w, TUNING.jinxTicks - 1);
  assert.equal(p.jinx, 'slow');
  const events = record(w, 1);
  assert.equal(p.jinx, null);
  assert.ok(events.some((e) => e.type === 'jinxOver'));

  // A second one replaces the first and starts the time again.
  p.jinx = 'slow';
  p.jinxTicks = 5;
  w.items[idx(tileOf(p.x), 1)] = item('jinx');
  step(w, []);
  assert.equal(p.jinxTicks, TUNING.jinxTicks);

  // Different rounds, different handicaps: all six turn up.
  const kinds = new Set<string>();
  for (let seed = 1; seed <= 80; seed++) {
    const other = createWorld(seed, DUEL);
    other.tick = TUNING.roundStartTicks;
    other.items[idx(1, 1)] = item('jinx');
    step(other, []);
    kinds.add(other.players[0]!.jinx!);
  }
  assert.equal(JINXES.length, 6);
  assert.equal(kinds.size, JINXES.length);
});

test('jinx: what each handicap does', () => {
  const jinxed = (jinx: (typeof JINXES)[number]): World => {
    const w = emptyWorld(DUEL);
    w.players[0]!.jinx = jinx;
    w.players[0]!.jinxTicks = 10_000;
    place(w, 5, 5);
    return w;
  };

  const slow = jinxed('slow');
  run(slow, 1, hold(RIGHT));
  assert.equal(slow.players[0]!.x, centre(5) + TUNING.jinxSlowSpeed);
  assert.equal(TUNING.jinxSlowSpeed, 6, '0.375 px');

  // Hasty: far too fast, and dropping bombs as it goes.
  const hasty = jinxed('hasty');
  hasty.players[0]!.pickups.speed = 2;
  hasty.players[0]!.pickups.shield = 9; // its own bombs would end the test early
  run(hasty, 1, hold(RIGHT));
  assert.equal(hasty.players[0]!.x, centre(5) + TUNING.jinxFastSpeed);
  assert.equal(TUNING.jinxFastSpeed, 64, '4 px');
  assert.equal(hasty.bombs.length, 1, 'a bomb nobody asked for');
  // Even at that speed you stop dead centre against a wall or a crate.
  hasty.tiles[idx(9, 5)] = CRATE;
  run(hasty, 60, hold(RIGHT));
  assert.equal(hasty.players[0]!.x, centre(8));
  hasty.tiles[idx(9, 5)] = FLOOR;
  run(hasty, 60, hold(RIGHT));
  assert.equal(hasty.players[0]!.x, centre(COLS - 2));

  const noBombs = jinxed('noBombs');
  step(noBombs, [BOMB]);
  assert.equal(noBombs.bombs.length, 0);
  // The press is refused out loud (a moth flutters out): once a press, and only then.
  assert.deepEqual(
    noBombs.events.filter((e) => e.type === 'noBomb'),
    [{ type: 'noBomb', player: 0, x: centre(5), y: centre(5) }],
  );
  step(noBombs, []);
  assert.ok(!noBombs.events.some((e) => e.type === 'noBomb'), 'not without a press');
  // A press with every bomb out is no business of the jinx's.
  const full = jinxed('weak');
  step(full, [BOMB]);
  step(full, [BOMB]);
  assert.equal(full.bombs.length, 1);
  assert.ok(!full.events.some((e) => e.type === 'noBomb'));

  const dropsy = jinxed('dropsy');
  step(dropsy, []);
  assert.equal(dropsy.bombs.length, 1, 'a bomb nobody asked for');
  assert.equal(speedOf(dropsy.players[0]!), S);

  const weak = jinxed('weak');
  weak.players[0]!.range = 6;
  weak.players[0]!.maxBombs = 3;
  step(weak, [BOMB]);
  assert.equal(weak.bombs[0]!.range, 1, 'a blast one tile long');
  runUntil(weak, hold(RIGHT), () => tileOf(weak.players[0]!.x) === 6);
  step(weak, [BOMB]);
  assert.equal(weak.bombs.length, 1, 'and one bomb at a time');

  // Being hard to see changes nothing in the rules.
  const unseen = jinxed('unseen');
  run(unseen, 1, hold(RIGHT));
  assert.equal(unseen.players[0]!.x, centre(5) + S);
  step(unseen, [BOMB]);
  assert.equal(unseen.bombs.length, 1);
});

test('jinx: catching - come within 15 px of a jinxed player and you have it too, for the time it has left', () => {
  const w = emptyWorld(DUEL);
  const [a, b] = w.players as [World['players'][0], World['players'][0]];
  a.jinx = 'slow';
  a.jinxTicks = 300;
  place(w, 5, 5);
  place(w, 6, 5, 1);
  assert.equal(TUNING.jinxTouch, 240, '15 px');
  b.x = a.x + TUNING.jinxTouch;
  run(w, 1);
  assert.equal(b.jinx, null, 'exactly 15 px away is not close enough');
  b.x = a.x + TUNING.jinxTouch - 1;
  const events = record(w, 1);
  assert.equal(b.jinx, 'slow');
  assert.equal(a.jinx, 'slow', 'the giver keeps it');
  assert.equal(b.jinxTicks, a.jinxTicks);
  assert.ok(events.some((e) => e.type === 'jinxed' && e.player === 1));
  run(w, 298);
  assert.equal(a.jinx, null);
  assert.equal(b.jinx, null);
});

// ------------------------------------------------------------------- cuffs

const TRIO: SeatKind[] = ['human', 'human', 'human', 'off'];

test('cuffs: walk on to them and a chain closes between you and the nearest rival, for 10 s', () => {
  const w = emptyWorld(TRIO);
  place(w, 5, 5);
  place(w, 9, 5, 1); // four tiles off
  place(w, 5, 11, 2); // six
  w.items[idx(5, 5)] = item('cuffs');
  const events = record(w, 1);
  assert.equal(TUNING.cuffTicks, 600);
  assert.equal(TUNING.cuffReach, 4);
  assert.deepEqual(
    w.cuffs.map((c) => [c.a, c.b]),
    [[0, 1]],
  );
  assert.ok(events.some((e) => e.type === 'cuffed' && e.a === 0 && e.b === 1));
  assert.equal(w.items[idx(5, 5)], -1);
  run(w, TUNING.cuffTicks - 2);
  assert.equal(w.cuffs.length, 1, 'still on after 599 ticks');
  const off = record(w, 1);
  assert.equal(w.cuffs.length, 0, 'and off after 600');
  assert.ok(off.some((e) => e.type === 'uncuffed' && e.a === 0 && e.b === 1));

  // Cuffs again on the same rival: the time starts again, no second chain.
  w.items[idx(5, 5)] = item('cuffs');
  step(w, []);
  run(w, 100);
  w.items[idx(5, 5)] = item('cuffs');
  place(w, 5, 4);
  step(w, []);
  place(w, 5, 5);
  step(w, []);
  assert.equal(w.cuffs.length, 1);
  assert.equal(w.cuffs[0]!.ticks, TUNING.cuffTicks - 1, 'the full time again, less the tick just played');

  // With no rival standing, nothing happens.
  const alone = emptyWorld(DUEL);
  alone.players[1]!.alive = false;
  alone.items[idx(1, 1)] = item('cuffs');
  step(alone, []);
  assert.equal(alone.items[idx(1, 1)], -1);
  assert.equal(alone.cuffs.length, 0);
});

test('cuffs: neither can step more than 4 tiles from the other on either axis; held by a partner who cannot come along, the chain stops you mid-tile', () => {
  // A partner who can come along is dragged: see test/chain.test.ts. Here a crate in their
  // lane keeps them where they are.
  const w = emptyWorld(DUEL);
  const [p, q] = w.players as [World['players'][0], World['players'][0]];
  assert.equal(w.cuffReach, 4, 'a round left to itself has the usual chain');
  place(w, 4, 5);
  place(w, 2, 5, 1);
  w.tiles[idx(3, 5)] = CRATE;
  w.cuffs.push({ a: 0, b: 1, ticks: -1, taut: false });
  const events = record(w, 200, hold(RIGHT));
  assert.equal(p.x, centre(6), 'four tiles on, in the middle of the tile');
  assert.ok(events.some((e) => e.type === 'chainTaut'), 'the chain clanks taut');
  assert.equal(events.filter((e) => e.type === 'chainTaut').length, 1, 'once, not every tick');
  assert.equal(p.chainHeld, 1 << 1, 'and the player straining at it knows who is holding them');
  // The partner comes along, and there is chain to spare again.
  w.tiles[idx(3, 5)] = FLOOR;
  for (let n = 0; n < 32; n++) step(w, [hold(RIGHT), hold(RIGHT)]);
  assert.equal(tileOf(q.x), 4);
  assert.equal(tileOf(p.x), 8);
  // Up and down the same: the axis that counts is each one on its own.
  place(w, 3, 3);
  place(w, 3, 1, 1);
  w.tiles[idx(3, 2)] = CRATE;
  run(w, 200, hold(DOWN));
  assert.equal(p.y, centre(5));
  assert.equal(p.x, centre(3));
  // Over anything in between: pillars, crates and bombs do not shorten it.
  w.tiles[idx(3, 4)] = CRATE;
  place(w, 4, 5);
  place(w, 1, 5, 1);
  w.tiles[idx(2, 5)] = CRATE;
  run(w, 200, hold(RIGHT));
  assert.equal(p.x, centre(5));
});

test('cuffs: a chain is as long as the round says, 1 to 8 tiles - the pickup\'s and cuff mode\'s alike', () => {
  for (let tiles = 1; tiles <= 8; tiles++) {
    // Cuff mode: chained from the start.
    const w = createWorld(1, ['human', 'human', 'off', 'human'], { teams: [0, 0, 2, 2], cuffMode: true, cuffReach: tiles });
    assert.equal(w.cuffReach, tiles);
    assert.deepEqual(w.cuffs.map((c) => [c.a, c.b, c.ticks]), [[0, 1, -1]]);
    w.tick = TUNING.roundStartTicks;
    for (let i = 0; i < w.tiles.length; i++) if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
    const p = w.players[0]!;
    // The partner between the border and a pillar, so not to be dragged to the right.
    place(w, 2, 5);
    place(w, 1, 4, 1);
    place(w, 15, 13, 2);
    run(w, 300, hold(RIGHT));
    assert.equal(p.x, centre(1 + tiles), `cuff mode, a chain of ${tiles}`);
    assert.equal(p.chainHeld, 1 << 1);
    // And back: towards the partner is always free.
    run(w, 300, hold(LEFT));
    assert.equal(p.x, centre(1), 'all the way back to the partner');

    // The pickup: chained to the nearest rival, by a chain just as long.
    const v = emptyWorld(DUEL);
    v.cuffReach = tiles;
    place(v, 1, 3);
    place(v, 1, 4, 1);
    v.items[idx(1, 3)] = item('cuffs');
    step(v, []);
    assert.equal(v.cuffs.length, 1);
    run(v, 300, hold(RIGHT));
    assert.equal(v.players[0]!.x, centre(1 + tiles), `the pickup, a chain of ${tiles}`);
  }
});

test('cuffs: apart when the chain closes, you can only come closer', () => {
  const w = emptyWorld(DUEL);
  const [p, q] = w.players as [World['players'][0], World['players'][0]];
  place(w, 1, 1);
  place(w, 13, 1, 1);
  // A crate in the lane, or the one walking off would reel the other in (test/chain.test.ts).
  w.tiles[idx(2, 1)] = CRATE;
  w.cuffs.push({ a: 0, b: 1, ticks: -1, taut: false });
  for (let n = 0; n < 60; n++) step(w, [undefined, hold(RIGHT)]);
  assert.equal(q.x, centre(13), 'no further away');
  for (let n = 0; n < 16; n++) step(w, [undefined, hold(LEFT)]);
  assert.equal(tileOf(q.x), 12, 'closer is fine');
  for (let n = 0; n < 60; n++) step(w, [undefined, hold(RIGHT)]);
  assert.equal(q.x, centre(12), 'and there is no going back');
  // Along the other axis nothing is pulling.
  run(w, 40, hold(DOWN));
  assert.ok(tileOf(p.y) >= 3);
});

test('cuffs: a knock-out takes a chain off, and cuffs do not come back into the arena', () => {
  const w = emptyWorld(DUEL);
  const p = w.players[0]!;
  place(w, 5, 5);
  place(w, 7, 5, 1);
  w.cuffs.push({ a: 0, b: 1, ticks: 300, taut: false });
  p.pickups.cuffs = 1;
  p.pickups.kick = 1;
  ignite(w, 5, 5);
  const events = record(w, 1);
  assert.equal(p.alive, false);
  assert.equal(w.cuffs.length, 0);
  assert.ok(events.some((e) => e.type === 'uncuffed'));
  const dropped = events.filter((e) => e.type === 'itemDropped');
  assert.deepEqual(
    dropped.map((e) => (e.type === 'itemDropped' ? e.kind : '')),
    ['kick'],
  );
});

test('cuff mode: a team\'s players are chained for good, in seat order; a partner who is out holds nobody', () => {
  const pairs = createWorld(1, ['human', 'human', 'human', 'human'], { teams: [0, 0, 2, 2], cuffMode: true });
  assert.deepEqual(
    pairs.cuffs.map((c) => [c.a, c.b, c.ticks]),
    [
      [0, 1, -1],
      [2, 3, -1],
    ],
  );
  const three = createWorld(1, ['human', 'human', 'human', 'human'], { mode: 'ctf', teams: [0, 0, 0, 3], cuffMode: true });
  assert.deepEqual(
    three.cuffs.map((c) => [c.a, c.b]),
    [
      [0, 1],
      [1, 2],
    ],
    'three in a row: the first to the second, the second to the third',
  );
  assert.equal(createWorld(1, ['human', 'human', 'human', 'human'], { teams: [0, 0, 2, 2] }).cuffs.length, 0, 'only in cuff mode');
  assert.equal(createWorld(1, TRIO, { cuffMode: true }).cuffs.length, 0, 'everyone alone: nobody to chain');

  const w = emptyWorld();
  w.cuffs.push({ a: 0, b: 1, ticks: -1, taut: false });
  const p = w.players[0]!;
  place(w, 3, 5);
  place(w, 2, 5, 1);
  ignite(w, 2, 5);
  run(w, 200, hold(RIGHT));
  assert.equal(w.cuffs.length, 1, 'still there');
  assert.ok(tileOf(p.x) > 7, 'but holding nobody');
});

test('team battle: teams in a battle start together in a corner, and the last team standing takes the round', () => {
  const w = createWorld(1, ['human', 'human', 'human', 'human'], { teams: [0, 1, 0, 1] });
  w.tick = TUNING.roundStartTicks;
  assert.deepEqual(
    w.players.map((p) => p.team),
    [0, 1, 0, 1],
  );
  const at = w.players.map((p) => [tileOf(p.x), tileOf(p.y)]);
  assert.deepEqual(at, [
    [1, 1],
    [COLS - 2, ROWS - 2],
    [2, 1],
    [COLS - 3, ROWS - 2],
  ]);
  // Everyone alone: each in their own corner, as ever.
  const alone = createWorld(1, ['human', 'human', 'human', 'human']);
  assert.deepEqual(
    alone.players.map((p) => [tileOf(p.x), tileOf(p.y)]),
    SPAWNS.map(([x, y]) => [x, y]),
  );
  for (const p of w.players) if (p.team === 1) p.alive = false;
  run(w, TUNING.roundEndDelayTicks + 2);
  assert.equal(w.phase, 'over');
  assert.equal(w.result!.winner, 0);
});

// --------------------------------------------------------------- knock-out

test('knock-out: what you had collected is scattered over free tiles, jinxes excepted', () => {
  const w = emptyWorld(DUEL);
  const p = w.players[0]!;
  p.pickups.bomb = 2;
  p.pickups.fire = 1;
  p.pickups.kick = 1;
  p.pickups.jinx = 3;
  ignite(w, 1, 1);
  const events = record(w, 1);
  assert.equal(p.alive, false);
  const dropped = events.filter((e) => e.type === 'itemDropped');
  assert.equal(dropped.length, 4);
  const lying: number[] = [];
  w.items.forEach((k, i) => {
    if (k < 0) return;
    lying.push(k);
    assert.equal(w.tiles[i], FLOOR);
    assert.equal(w.flameTtl[i], 0, 'not into a blast');
  });
  assert.deepEqual(lying.sort(), [item('bomb'), item('bomb'), item('fire'), item('kick')].sort());
  assert.equal(p.pickups.bomb, 0);
});

// ------------------------------------------------------------------- round

test('seats: empty seats are left out, and the arena does not depend on who plays', () => {
  const w = createWorld(5, ['human', 'off', 'cpu', 'off']);
  assert.deepEqual(w.players.map((p) => p.id), [0, 2]);
  assert.deepEqual(w.players.map((p) => p.cpu), [false, true]);
  assert.equal(w.players[1]!.x, centre(SPAWNS[2]![0]));
  assert.deepEqual(w.tiles, createWorld(5).tiles);

  // Inputs go by seat, not by place in the list.
  w.tick = TUNING.roundStartTicks;
  step(w, [undefined, undefined, hold(DOWN)]);
  assert.equal(w.players[1]!.y, centre(1) + S);
  assert.equal(w.players[0]!.y, centre(1));
});

test('round: the last one standing wins, and it goes on while two or more are up', () => {
  const w = emptyWorld();
  assert.equal(w.players.length, 4);
  ignite(w, 1, 1);
  step(w, []);
  assert.equal(w.players[0]!.alive, false);
  assert.equal(w.phase, 'playing', 'three left: play on');

  for (const p of w.players.slice(2)) ignite(w, tileOf(p.x), tileOf(p.y));
  step(w, []);
  assert.equal(w.phase, 'ending');
  run(w, TUNING.roundEndDelayTicks - 1);
  assert.equal(w.phase, 'ending');
  const events = record(w, 1);
  assert.equal(w.phase, 'over');
  assert.deepEqual(w.result, { winner: 1 });
  assert.ok(events.some((e) => e.type === 'roundOver' && e.winner === 1));

  // Once the round is over the world is frozen.
  const tick = w.tick;
  run(w, 10, hold(RIGHT));
  assert.equal(w.tick, tick);
});

test('round: the result comes a moment after the last angel has gone', () => {
  assert.ok(TUNING.roundEndDelayTicks > TUNING.deathTicks, 'not while the angel is still rising');
  assert.ok(TUNING.roundEndDelayTicks <= TUNING.deathTicks + 15, 'and no long wait after it');
});

test('round: nobody left is a draw, and a knock-out during the wait still counts', () => {
  const both = emptyWorld(DUEL);
  for (const p of both.players) ignite(both, tileOf(p.x), tileOf(p.y));
  run(both, 1 + TUNING.roundEndDelayTicks);
  assert.deepEqual(both.result, { winner: null });

  const late = emptyWorld(DUEL);
  ignite(late, 1, 1);
  run(late, 100);
  assert.equal(late.phase, 'ending');
  ignite(late, COLS - 2, ROWS - 2);
  run(late, TUNING.roundEndDelayTicks);
  assert.deepEqual(late.result, { winner: null });
});

test('clock: two minutes, counting from the moment players can move', () => {
  const w = createWorld(1, DUEL);
  assert.equal(TUNING.roundSeconds, 120);
  assert.equal(w.clock, 120 * TICK_HZ);
  for (let i = 0; i < TUNING.roundStartTicks; i++) step(w, []);
  assert.equal(w.clock, 120 * TICK_HZ);
  run(w, TICK_HZ);
  assert.equal(w.clock, 119 * TICK_HZ);
});

/** How many tiles in from the border wall a tile is: 1 for the outermost ring of the arena. */
const ringOf = (i: number): number => Math.min(i % COLS, Math.floor(i / COLS), COLS - 1 - (i % COLS), ROWS - 1 - Math.floor(i / COLS));

test('closing in: "HURRY!" with a minute left, then wall blocks drop ring by ring, on whatever is there', () => {
  const w = emptyWorld(DUEL);
  const p = w.players[0]!;
  // Every floor tile of the arena exactly once, the outer ring first, from the top-left.
  assert.equal(new Set(w.closeOrder).size, w.closeOrder.length);
  assert.equal(w.closeOrder.length, w.tiles.reduce((n, t) => n + (t === FLOOR ? 1 : 0), 0));
  assert.deepEqual(w.closeOrder.slice(0, 3), [idx(1, 1), idx(2, 1), idx(3, 1)]);
  const rings = w.closeOrder.map(ringOf);
  assert.deepEqual(rings, [...rings].sort((a, b) => a - b));

  const closeAt = TUNING.closeInAtSeconds * TICK_HZ;
  assert.equal(closeAt, 60 * TICK_HZ);
  w.clock = closeAt + 1;
  const hurry = record(w, 1);
  assert.ok(hurry.some((e) => e.type === 'hurry'));

  // The first block lands 256 ticks later. Meanwhile: a bomb on its tile, and on the next
  // one the player, shielded.
  assert.equal(TUNING.closeInDelayTicks, 256);
  run(w, TUNING.closeInDelayTicks - 22);
  step(w, [BOMB]);
  place(w, 2, 1);
  p.pickups.shield = 1;
  w.items[idx(3, 1)] = item('fire');
  run(w, 19);
  assert.equal(w.tiles[idx(1, 1)], FLOOR);
  const first = record(w, 1);
  assert.equal(w.tiles[idx(1, 1)], WALL);
  assert.ok(first.some((e) => e.type === 'wallDrop' && e.tx === 1 && e.ty === 1));
  assert.equal(w.bombs.length, 0, 'the bomb under it is gone, without a blast');
  assert.equal(p.activeBombs, 0);
  assert.equal(w.bombGrid[idx(1, 1)], 0);
  assert.ok(!first.some((e) => e.type === 'explosion'));
  assert.ok(p.alive);

  // Then one every 16 ticks.
  assert.equal(TUNING.closeInTicksPerTile, 16);
  run(w, TUNING.closeInTicksPerTile - 1);
  assert.equal(w.tiles[idx(2, 1)], FLOOR);
  step(w, []);
  assert.equal(w.tiles[idx(2, 1)], WALL);
  assert.equal(p.alive, false, 'no shield helps against a wall block');
  assert.equal(w.phase, 'ending');

  // With one player left the blocks stop.
  run(w, TUNING.roundEndDelayTicks);
  assert.equal(w.tiles[idx(3, 1)], FLOOR);
  assert.equal(w.items[idx(3, 1)], item('fire'));
  assert.deepEqual(w.result, { winner: 1 });
});

test('closing in: the blocks go on to the very last tile of the arena, well before time up', () => {
  // Both players on the last tile of the spiral: the middle of the middle row's right end.
  const w = emptyWorld(DUEL);
  const last = w.closeOrder[w.closeOrder.length - 1]!;
  assert.equal(last, idx(9, 7));
  place(w, 9, 7);
  place(w, 9, 7, 1);
  w.players[0]!.pickups.shield = 1;
  w.clock = TUNING.closeInAtSeconds * TICK_HZ + 1;
  runUntil(w, NO_INPUT, () => w.closeNext === w.closeOrder.length - 1, TUNING.closeInDelayTicks + w.closeOrder.length * TUNING.closeInTicksPerTile);
  // Everything but that one tile is wall now; both still stand on it.
  w.tiles.forEach((t, i) => assert.equal(t, i === last ? FLOOR : WALL));
  assert.ok(w.players.every((q) => q.alive) && w.phase === 'playing');
  assert.ok(w.clock > 10 * TICK_HZ, `with time still on the clock (${(w.clock / TICK_HZ).toFixed(1)} s)`);
  // The last block takes them both, shield or no shield: nobody wins.
  run(w, TUNING.closeInTicksPerTile);
  assert.equal(w.tiles[last], WALL);
  assert.ok(w.players.every((q) => !q.alive));
  run(w, TUNING.roundEndDelayTicks);
  assert.deepEqual(w.result, { winner: null });
});

test('closing in: when the clock runs out nobody wins', () => {
  const w = emptyWorld(DUEL);
  place(w, 7, 7);
  place(w, 9, 7, 1);
  w.players[0]!.pickups.shield = 1;
  w.clock = 2;
  run(w, 1);
  assert.ok(w.players.every((q) => q.alive));
  const events = record(w, 1);
  assert.equal(w.clock, 0);
  assert.ok(events.some((e) => e.type === 'timeUp'));
  assert.ok(w.players.every((q) => !q.alive), 'everyone still standing is knocked out, shield or no shield');
  assert.equal(w.phase, 'ending');
  run(w, TUNING.roundEndDelayTicks);
  assert.deepEqual(w.result, { winner: null });
});

test('sanity: half a tile is a whole number of sub-units', () => {
  assert.equal(HALF * 2, TILE);
});
