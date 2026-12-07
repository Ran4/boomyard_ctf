import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COLS, TICK_HZ, TUNING } from '../src/config.ts';
import { CRATE, FLOOR, LEFT, RIGHT, UP, WALL, centre, createWorld, idx, isSitting, playerInSeat, step, tileOf } from '../src/sim/world.ts';
import type { Dir, GameEvent, PlayerInput, SeatKind, World } from '../src/sim/world.ts';

const FOUR: SeatKind[] = ['human', 'human', 'human', 'human'];
const DUEL: SeatKind[] = ['human', 'human', 'off', 'off'];
const CLOSE_AT = TUNING.closeInAtSeconds * TICK_HZ;

/** A battle with HURRY: MUSIC, past its start delay, with no crates or pickups. */
function musicWorld(seats: SeatKind[] = FOUR, seed = 1): World {
  const w = createWorld(seed, seats, { hurry: 'music' });
  w.tick = TUNING.roundStartTicks;
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
    w.hidden[i] = -1;
  }
  return w;
}

const hold = (...dirs: Dir[]): PlayerInput => ({ dirs, bomb: false });

function put(w: World, seat: number, tx: number, ty: number): void {
  const p = playerInSeat(w, seat)!;
  p.x = p.prevX = centre(tx);
  p.y = p.prevY = centre(ty);
}

/** Step everybody with `inputs` for so many ticks; the events of all of them. */
function run(w: World, ticks: number, inputs: (PlayerInput | undefined)[] = []): GameEvent[] {
  const events: GameEvent[] = [];
  for (let n = 0; n < ticks; n++) {
    step(w, inputs);
    events.push(...w.events);
  }
  return events;
}

/** Step until an event of this type comes; the ticks it took. */
function runTo(w: World, type: GameEvent['type'], limit: number, inputs: (PlayerInput | undefined)[] = []): number {
  for (let n = 1; n <= limit; n++) {
    step(w, inputs);
    if (w.events.some((e) => e.type === type)) return n;
  }
  assert.fail(`no ${type} within ${limit} ticks`);
}

/** Tiles' walk from one tile to every other, as the cushions are placed by. */
function walks(w: World, from: number): Int16Array {
  const d = new Int16Array(w.tiles.length).fill(-1);
  d[from] = 0;
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    for (const j of [i - COLS, i + 1, i + COLS, i - 1]) {
      if (d[j] !== -1 || w.tiles[j] !== FLOOR || w.bombGrid[j] !== 0) continue;
      d[j] = d[i]! + 1;
      queue.push(j);
    }
  }
  return d;
}

/** Put a cushion down by hand, the music stopped for the usual while. */
function cushion(w: World, tx: number, ty: number): void {
  w.cushions.push({ tile: idx(tx, ty), holder: -1 });
  w.sitTicks = TUNING.musicSitTicks;
}

test('stop the music: nothing closes in; 4 to 10 s after "HURRY!" the music stops, and then every 10 to 16 s', () => {
  assert.deepEqual(TUNING.musicFirstTicks, [240, 600]);
  assert.deepEqual(TUNING.musicEveryTicks, [600, 960]);
  assert.equal(TUNING.musicSitTicks, 240);
  const firsts = new Set<number>();
  for (let seed = 1; seed <= 12; seed++) {
    const w = musicWorld(FOUR, seed);
    assert.equal(w.hurry, 'music');
    assert.equal(w.closeOrder.length, 0, 'no closing arena');
    w.clock = CLOSE_AT + 1;
    assert.ok(run(w, 1).some((e) => e.type === 'hurry'), '"HURRY!" all the same');
    const first = runTo(w, 'musicStop', 700);
    assert.ok(first >= 240 && first <= 600, `seed ${seed}: first stop ${first} ticks after "HURRY!"`);
    firsts.add(first);
    assert.equal(w.sitTicks, TUNING.musicSitTicks);
    // Three of the four sit down, by hand; the fourth gets the block, and the music comes back.
    w.cushions.forEach((c, n) => put(w, n, c.tile % COLS, Math.floor(c.tile / COLS)));
    const sat = run(w, TUNING.musicSitTicks);
    assert.ok(sat.some((e) => e.type === 'musicOn'));
    assert.equal(w.players.filter((p) => p.alive).length, 3);
    assert.equal(w.cushions.length, 0);
    const next = runTo(w, 'musicStop', 1000) + TUNING.musicSitTicks;
    assert.ok(next >= 600 && next <= 960, `seed ${seed}: the next stop ${next} ticks after the first`);
    assert.equal(w.cushions.length, 2, 'one fewer cushion than the three still standing');
  }
  assert.ok(firsts.size > 3, 'when the music stops is not the same every time');
  // And the same seed, the same stops.
  const again = (seed: number): number => {
    const w = musicWorld(FOUR, seed);
    w.clock = CLOSE_AT + 1;
    return runTo(w, 'musicStop', 700);
  };
  assert.equal(again(5), again(5));
});

test('stop the music: one cushion fewer than players standing, on free lawn, none within 3 tiles\' walk of anyone and one within 8 of each', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const w = musicWorld(FOUR, seed);
    // Somewhere other than the corners, different every seed; a bomb and a pickup about.
    for (const p of w.players) put(w, p.id, 1 + ((seed * 3 + p.id * 5) % 15), 1 + 2 * ((seed + p.id * 2) % 7));
    w.items[idx(9, 9)] = 0;
    w.clock = CLOSE_AT + 1;
    runTo(w, 'musicStop', 700);
    assert.equal(w.cushions.length, 3, `seed ${seed}`);
    const from = w.players.map((p) => walks(w, idx(tileOf(p.x), tileOf(p.y))));
    const tiles = w.cushions.map((c) => c.tile);
    assert.equal(new Set(tiles).size, 3, 'three different tiles');
    for (const i of tiles) {
      assert.equal(w.tiles[i], FLOOR);
      assert.equal(w.items[i], -1, 'not on a pickup');
      assert.equal(w.bombGrid[i], 0);
      for (const d of from) assert.ok(d[i]! < 0 || d[i]! > TUNING.musicNear, `seed ${seed}: a cushion ${d[i]} tiles' walk from somebody`);
    }
    for (const d of from) assert.ok(tiles.some((i) => d[i]! >= 0 && d[i]! <= TUNING.musicReach), `seed ${seed}: somebody has no cushion within 8`);
  }
});

test('stop the music: on a crowded lawn the cushions come nearer, rather than not at all', () => {
  const w = musicWorld(DUEL);
  // A little room of five tiles in the top row; everything else crates.
  for (let i = 0; i < w.tiles.length; i++) if (w.tiles[i] === FLOOR && Math.floor(i / COLS) !== 1) w.tiles[i] = CRATE;
  for (let x = 6; x <= 15; x++) w.tiles[idx(x, 1)] = CRATE;
  put(w, 0, 1, 1);
  put(w, 1, 5, 1);
  w.clock = CLOSE_AT + 1;
  runTo(w, 'musicStop', 700);
  assert.equal(w.cushions.length, 1);
  assert.ok([2, 3, 4].includes(w.cushions[0]!.tile - idx(0, 1)), 'between the two, the only lawn there is');
});

test('stop the music: somebody with no lawn within 8 gets the nearest cushion there is', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const w = musicWorld(['human', 'human', 'human', 'off'], seed);
    // An L of lawn: the top row and the right-hand column; crates everywhere else.
    for (let i = 0; i < w.tiles.length; i++) {
      const x = i % COLS;
      const y = Math.floor(i / COLS);
      if (w.tiles[i] === FLOOR && y !== 1 && x !== 15) w.tiles[i] = CRATE;
    }
    put(w, 0, 1, 1);
    put(w, 1, 5, 1);
    put(w, 2, 15, 13);
    // Pickups on the column's tiles from 4 to 8 tiles above the third player: the nearest free lawn is 9 off.
    for (let y = 5; y <= 9; y++) w.items[idx(15, y)] = 0;
    w.clock = CLOSE_AT + 1;
    runTo(w, 'musicStop', 700);
    const tiles = w.cushions.map((c) => c.tile).sort((a, b) => a - b);
    assert.equal(tiles.length, 2);
    assert.ok(tiles.includes(idx(15, 4)), `seed ${seed}: the nearest to the third player (${tiles.map((i) => `${i % COLS},${Math.floor(i / COLS)}`).join(' ')})`);
  }
});

test('stop the music: whoever\'s centre gets there first sits, the cushion is solid to the rest, and getting up frees it', () => {
  const w = musicWorld(DUEL);
  w.clock = CLOSE_AT - 10;
  put(w, 0, 3, 5);
  put(w, 1, 7, 5);
  cushion(w, 5, 5);
  // Player one walks right on to it: taken the moment the centre crosses into its tile.
  let taken = -1;
  for (let n = 0; n < 40 && taken < 0; n++) {
    step(w, [hold(RIGHT)]);
    if (w.events.some((e) => e.type === 'cushionTaken' && e.player === 0 && e.tx === 5 && e.ty === 5)) taken = n;
  }
  assert.ok(taken >= 0);
  assert.equal(tileOf(w.players[0]!.x), 5);
  assert.equal(w.cushions[0]!.holder, 0);
  // Player two cannot walk on to it: stopped in the middle of the next tile, as by a crate.
  run(w, 40, [undefined, hold(LEFT)]);
  const duck = w.players[1]!;
  assert.equal(duck.x, centre(6));
  assert.equal(w.cushions[0]!.holder, 0, 'still player one\'s');
  // Player one gets up: free again, and player two sits.
  const off = run(w, 30, [hold(UP), hold(LEFT)]);
  assert.ok(off.some((e) => e.type === 'cushionFreed' && e.player === 0));
  assert.ok(off.some((e) => e.type === 'cushionTaken' && e.player === 1));
  assert.equal(w.cushions[0]!.holder, 1);
});

test('stop the music: two centres on it at once - the one nearer its middle sits; knocked out, a sitter lets it go', () => {
  const w = musicWorld(DUEL);
  w.clock = CLOSE_AT - 10;
  cushion(w, 5, 5);
  const [a, b] = w.players;
  a!.x = a!.prevX = centre(5) - 100;
  a!.y = a!.prevY = centre(5);
  b!.x = b!.prevX = centre(5) + 60;
  b!.y = b!.prevY = centre(5);
  step(w, []);
  assert.equal(w.cushions[0]!.holder, 1, 'player two, nearer the middle');
  // A blast on the cushion: player two is out, and player one has it.
  w.flameTtl[idx(5, 5)] = 3;
  b!.pickups.shield = 0;
  a!.pickups.shield = 1;
  const events = run(w, 1);
  assert.ok(!b!.alive);
  assert.ok(events.some((e) => e.type === 'cushionFreed' && e.player === 1));
  assert.equal(w.cushions[0]!.holder, 0);
});

test('stop the music: when the silence is over a block drops on everyone not sitting, where they stand, and the music comes back', () => {
  const w = musicWorld(FOUR);
  w.clock = CLOSE_AT - 10;
  cushion(w, 5, 5);
  cushion(w, 9, 9);
  put(w, 0, 5, 5);
  put(w, 1, 9, 9);
  put(w, 2, 3, 7);
  put(w, 3, 13, 3);
  w.players[3]!.pickups.shield = 1;
  run(w, 1);
  assert.deepEqual(
    w.cushions.map((c) => c.holder),
    [0, 1],
  );
  assert.ok(isSitting(w));
  const before = run(w, TUNING.musicSitTicks - 2);
  assert.ok(!before.some((e) => e.type === 'wallDrop'), 'nothing until the silence is over');
  const drop = run(w, 1);
  assert.equal(w.tiles[idx(3, 7)], WALL);
  assert.equal(w.tiles[idx(13, 3)], WALL);
  assert.equal(w.tiles[idx(5, 5)], FLOOR, 'the cushions keep their sitters');
  assert.deepEqual(
    w.players.map((p) => p.alive),
    [true, true, false, false],
    'no shield helps',
  );
  assert.ok(drop.some((e) => e.type === 'musicOn'));
  assert.equal(w.cushions.length, 0);
  assert.ok(!isSitting(w));
  // The blocks stay.
  run(w, 60);
  assert.equal(w.tiles[idx(3, 7)], WALL);
});

test('stop the music: a kicked bomb stops on a free cushion and keeps it from everyone until it goes off', () => {
  const w = musicWorld(DUEL);
  w.clock = CLOSE_AT - 10;
  put(w, 0, 3, 5);
  put(w, 1, 9, 5);
  const p = w.players[0]!;
  p.pickups.kick = 1;
  cushion(w, 7, 5);
  w.sitTicks = 1000; // longer than this takes
  step(w, [{ dirs: [], bomb: true }]);
  // Walk away left, then back right into it: a kick.
  run(w, 20, [hold(LEFT)]);
  run(w, 30, [hold(RIGHT)]);
  run(w, 30);
  const bomb = w.bombs[0]!;
  assert.equal(bomb.slide, -1);
  assert.deepEqual([bomb.tx, bomb.ty, bomb.x, bomb.y], [7, 5, centre(7), centre(5)], 'on the middle of the cushion');
  assert.equal(w.cushions[0]!.holder, -1);
  // Player two cannot get on: the bomb is in the way.
  run(w, 20, [undefined, hold(LEFT)]);
  assert.equal(w.players[1]!.x, centre(8));
  assert.equal(w.cushions[0]!.holder, -1);
  // Both out of the blast's way. Once the bomb has gone off (and its blast is over), the
  // cushion is there to be taken again.
  put(w, 0, 1, 1);
  put(w, 1, 10, 5);
  for (let n = 0; n < 300 && w.bombs.length > 0; n++) step(w, []);
  run(w, TUNING.flameTicks);
  assert.ok(w.players.every((q) => q.alive));
  const after = run(w, 60, [undefined, hold(LEFT)]);
  assert.ok(after.some((e) => e.type === 'cushionTaken' && e.player === 1));
});

test('stop the music: capture the flag has none, and HURRY: BLOCKS still closes the arena in', () => {
  const flag = createWorld(1, FOUR, { mode: 'ctf', hurry: 'music' });
  flag.tick = TUNING.roundStartTicks;
  flag.clock = CLOSE_AT + 1;
  const events = run(flag, 1000);
  assert.ok(!events.some((e) => e.type === 'musicStop' || e.type === 'hurry'));
  const blocks = createWorld(1, FOUR, { hurry: 'blocks' });
  assert.ok(blocks.closeOrder.length > 0);
  assert.equal(createWorld(1, FOUR).hurry, 'blocks', 'left out, the closing arena');
});

test('stop the music: the silence ends with the round decided - no blocks drop once it is', () => {
  const w = musicWorld(DUEL);
  w.clock = CLOSE_AT - 10;
  cushion(w, 5, 5);
  put(w, 0, 3, 3);
  put(w, 1, 9, 9);
  // Player two is knocked out during the silence: the round is player one's, block or no block.
  w.flameTtl[idx(9, 9)] = 3;
  run(w, TUNING.musicSitTicks + TUNING.roundEndDelayTicks);
  assert.equal(w.tiles[idx(3, 3)], FLOOR);
  assert.deepEqual(w.result, { winner: 0 });
});
