import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COLS, HALF, POWERUPS, ROWS, TILE, TUNING } from '../src/config.ts';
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
  step,
  tileOf,
} from '../src/sim/world.ts';
import type { Dir, PlayerInput, World } from '../src/sim/world.ts';

const S = TUNING.baseSpeed;

/** A world past its start delay, with the crates and pickups removed so tests lay out their own. */
function emptyWorld(): World {
  const w = createWorld(1);
  w.tick = TUNING.roundStartTicks;
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
    w.hidden[i] = -1;
  }
  return w;
}

const hold = (...dirs: Dir[]): PlayerInput => ({ dirs, bomb: false });
const BOMB: PlayerInput = { dirs: [], bomb: true };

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

function place(w: World, tx: number, ty: number): void {
  const p = w.players[0]!;
  p.x = centre(tx);
  p.y = centre(ty);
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

test('walking: 1.25 px a tick, and stops dead centre against a wall', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  assert.equal(S, 20, '1.25 px = 20 sub-units');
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
  p.y = centre(1) + 60; // below the row's centre line, still in tile (1,1)
  run(w, 1, hold(RIGHT));
  assert.equal(p.x, centre(1) + S, 'forward at full speed');
  assert.equal(p.y, centre(1) + 60 - S, 'and across at full speed in the same tick');
  assert.equal(p.facing, RIGHT);

  // Let go mid-cut: you stay where you are, off-centre both ways.
  run(w, 5);
  assert.equal(p.x, centre(1) + S);
  assert.equal(p.y, centre(1) + 60 - S);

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
  for (let i = 0; i < 400; i++) {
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

test('pickups: "one more bomb" works, the others are only counted', () => {
  const w = emptyWorld();
  const p = w.players[0]!;
  w.items[idx(2, 1)] = POWERUPS.indexOf('bomb');
  w.items[idx(3, 1)] = POWERUPS.indexOf('fire');
  w.items[idx(4, 1)] = POWERUPS.indexOf('speed');
  // Collected the tick the centre enters the tile.
  runUntil(w, hold(RIGHT), () => tileOf(p.x) === 2);
  assert.equal(p.pickups.bomb, 1);
  assert.equal(p.maxBombs, TUNING.startBombs + 1);
  runUntil(w, hold(RIGHT), () => tileOf(p.x) === 4);
  assert.equal(p.pickups.fire, 1);
  assert.equal(p.pickups.speed, 1);
  assert.equal(p.range, TUNING.startRange, 'blast pickup does nothing yet');
  assert.ok(w.items.every((k) => k === -1));

  const before = p.x;
  run(w, 1, hold(RIGHT));
  assert.equal(p.x - before, S, 'speed pickup does nothing yet');

  // Two bombs can now be out at once.
  step(w, [BOMB]);
  runUntil(w, hold(RIGHT), () => tileOf(p.x) === 5);
  step(w, [BOMB]);
  assert.equal(w.bombs.length, 2);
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

test('round: standing in a blast is a loss; the last rival going down is a win', () => {
  const lose = emptyWorld();
  step(lose, [BOMB]);
  run(lose, TUNING.bombFuseTicks);
  assert.equal(lose.players[0]!.alive, false);
  assert.equal(lose.phase, 'ending');
  run(lose, TUNING.roundEndDelayTicks - 1);
  assert.equal(lose.phase, 'ending');
  step(lose, []);
  assert.equal(lose.phase, 'over');
  assert.equal(lose.result, 'lose');

  const win = emptyWorld();
  for (const rival of win.players.slice(1)) {
    win.flameTtl[idx(tileOf(rival.x), tileOf(rival.y))] = 3;
  }
  run(win, 1);
  assert.ok(win.players.slice(1).every((r) => !r.alive));
  run(win, TUNING.roundEndDelayTicks);
  assert.equal(win.result, 'win');

  const draw = emptyWorld();
  for (const anyone of draw.players) draw.flameTtl[idx(tileOf(anyone.x), tileOf(anyone.y))] = 3;
  run(draw, 1 + TUNING.roundEndDelayTicks);
  assert.equal(draw.result, 'draw');

  // Once the round is over the world is frozen.
  const tick = draw.tick;
  run(draw, 10, hold(RIGHT));
  assert.equal(draw.tick, tick);
});

test('sanity: half a tile is a whole number of sub-units', () => {
  assert.equal(HALF * 2, TILE);
});
