import assert from 'node:assert/strict';
import { test } from 'node:test';

import { POWERUPS, TUNING } from '../src/config.ts';
import type { PowerupKind } from '../src/config.ts';
import { CRATE, DOWN, FLOOR, LEFT, RIGHT, UP, centre, createWorld, idx, isFlopping, step, tileOf } from '../src/sim/world.ts';
import type { Dir, GameEvent, Player, PlayerInput, SeatKind, World } from '../src/sim/world.ts';

const DUEL: SeatKind[] = ['human', 'human', 'off', 'off'];
const DIVE = TUNING.flopDiveTicks;
const DOWN_FOR = TUNING.flopDownTicks;

const hold = (...dirs: Dir[]): PlayerInput => ({ dirs, bomb: false });
const STOP: PlayerInput = { dirs: [], bomb: false, stop: true };
const BOMB: PlayerInput = { dirs: [], bomb: true };
const item = (kind: PowerupKind): number => POWERUPS.indexOf(kind);

/** A world past its start delay, without crates or pickups. Seat 1 waits far off in a corner. */
function emptyWorld(seats: SeatKind[] = DUEL, setup = {}): World {
  const w = createWorld(1, seats, setup);
  w.tick = TUNING.roundStartTicks;
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
    w.hidden[i] = -1;
  }
  return w;
}

function place(w: World, tx: number, ty: number, facing: Dir, player = 0): Player {
  const p = w.players[player]!;
  p.x = p.prevX = centre(tx);
  p.y = p.prevY = centre(ty);
  p.facing = facing;
  return p;
}

/** Step with the given inputs by seat, collecting the events. */
function run(w: World, ticks: number, ...inputs: (PlayerInput | undefined)[]): GameEvent[] {
  const seen: GameEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    step(w, inputs);
    seen.push(...w.events);
  }
  return seen;
}

/** The fourth button twice, `gap` ticks apart; the dive starts on the tick after. */
function doublePress(w: World, gap = 3, seat = 0): GameEvent[] {
  const press: (PlayerInput | undefined)[] = [];
  press[seat] = STOP;
  const seen = run(w, 1, ...press);
  seen.push(...run(w, gap - 1));
  seen.push(...run(w, 1, ...press));
  return seen;
}

const types = (events: GameEvent[]): string[] => events.map((e) => e.type);

test('flop: the numbers', () => {
  assert.equal(TUNING.flopDownTicks, 48, 'the owner\'s 48 ticks on the ground');
  assert.equal(TUNING.flopDiveTicks * TUNING.flopSpeed, 2 * 256, 'two tiles');
  assert.equal(TUNING.flopDiveTicks, 8);
  assert.equal(TUNING.flopTapTicks, 15);
  assert.equal(TUNING.flopTouch, 240, '15 px');
  assert.ok(!('flop' in createWorld(1).players[0]!.pickups), 'there is no pickup for it');
});

test('flop: the fourth button twice throws you two tiles on in 8 ticks, and you lie there for 48', () => {
  const w = emptyWorld();
  const p = place(w, 3, 5, RIGHT);

  const first = run(w, 1, STOP);
  assert.deepEqual(types(first), [], 'one press: nothing yet');
  assert.ok(!isFlopping(p));
  run(w, 2);
  const second = run(w, 1, STOP);
  assert.deepEqual(second, [{ type: 'dive', player: 0, x: centre(3), y: centre(5) }]);
  assert.equal(p.x, centre(3), 'off on the next tick');
  assert.equal(p.diveTicks, DIVE);

  for (let k = 1; k <= DIVE; k++) {
    const events = run(w, 1, hold(LEFT)); // steering does nothing
    assert.equal(p.x, centre(3) + k * TUNING.flopSpeed, `tick ${k} of the dive`);
    assert.equal(p.y, centre(5));
    assert.equal(p.facing, RIGHT);
    assert.deepEqual(types(events), k === DIVE ? ['flop'] : []);
  }
  assert.equal(p.x, centre(5), 'two tiles on, in the middle of the tile');
  assert.equal(p.downTicks, DOWN_FOR);
  assert.equal(p.diveTicks, 0);

  // Down: 48 ticks in which nothing works.
  for (let k = 1; k <= DOWN_FOR; k++) {
    run(w, 1, { dirs: [LEFT], bomb: true, punch: true, detonate: true });
    assert.equal(p.x, centre(5), `tick ${k} on the ground`);
    assert.equal(p.moving, false);
    assert.equal(isFlopping(p), k < DOWN_FOR);
  }
  assert.equal(w.bombs.length, 0, 'no bomb laid lying down');
  // And up: the next tick is your own again.
  run(w, 1, { dirs: [LEFT], bomb: true });
  assert.equal(p.x, centre(5) - TUNING.baseSpeed);
  assert.equal(w.bombs.length, 1);
});

test('flop: the two presses have to come within 15 ticks of each other', () => {
  for (const [gap, dives] of [[1, true], [2, true], [15, true], [16, false], [40, false]] as const) {
    const w = emptyWorld();
    const p = place(w, 3, 5, RIGHT);
    const events = doublePress(w, gap);
    assert.equal(p.diveTicks > 0, dives, `${gap} ticks apart`);
    assert.equal(types(events).includes('dive'), dives);
    if (!dives) {
      // The late press is a first press of its own: one more, soon enough, and off you go.
      run(w, 5);
      run(w, 1, STOP);
      assert.equal(p.diveTicks, DIVE, `${gap} ticks apart, then a third`);
    }
  }
  // Three quick presses are one dive, not a dive and a half.
  const w = emptyWorld();
  const p = place(w, 3, 5, RIGHT);
  run(w, 3, STOP);
  assert.equal(p.diveTicks, DIVE - 1, 'the third press came during the dive and did nothing');
  run(w, DIVE + DOWN_FOR - 1);
  assert.ok(!isFlopping(p));
  run(w, 1, STOP);
  assert.ok(!isFlopping(p), 'and is not remembered');
});

test('flop: pressing more does not get you up sooner, and presses on the ground are not counted', () => {
  const w = emptyWorld();
  const p = place(w, 3, 5, RIGHT);
  doublePress(w);
  // Mash the fourth button (and the rest) all through the dive and the lying down.
  const mash: PlayerInput = { dirs: [UP], bomb: true, punch: true, detonate: true, stop: true };
  const events = run(w, DIVE + DOWN_FOR - 1, mash);
  assert.equal(p.downTicks, 1, 'still down on the last of the 48 ticks');
  assert.equal(types(events).filter((t) => t === 'dive').length, 0);
  run(w, 1, mash);
  assert.ok(!isFlopping(p));
  assert.equal(p.x, centre(5));
  // Up again: one press is one press. A second, quick, is a new flop - the price of mashing.
  run(w, 1, STOP);
  assert.ok(!isFlopping(p), 'the mashing while down did not count as a first press');
  run(w, 1, STOP);
  assert.equal(p.diveTicks, DIVE);
});

test('flop: every way, along the lane like walking', () => {
  for (const [dir, tx, ty] of [[UP, 5, 3], [RIGHT, 7, 5], [DOWN, 5, 7], [LEFT, 3, 5]] as const) {
    const w = emptyWorld();
    const p = place(w, 5, 5, dir);
    doublePress(w);
    run(w, DIVE);
    assert.deepEqual([tileOf(p.x), tileOf(p.y)], [tx, ty], `direction ${dir}`);
    assert.deepEqual([p.x, p.y], [centre(tx), centre(ty)]);
  }
  // Off the centre line of the lane it is drawn on to it, as a walker is.
  const w = emptyWorld();
  const p = place(w, 5, 5, RIGHT);
  p.y += 40;
  doublePress(w);
  run(w, DIVE);
  assert.deepEqual([p.x, p.y], [centre(7), centre(5)]);
  // Started between two tiles, it still covers two tiles' worth.
  const v = emptyWorld();
  const q = place(v, 5, 5, RIGHT);
  q.x += 100;
  doublePress(v);
  run(v, DIVE);
  assert.equal(q.x, centre(7) + 100);
});

test('flop: it stops short of a wall, a crate, a bomb and the flag - and you lie there all the same', () => {
  // A crate two tiles on: one tile of dive.
  const w = emptyWorld();
  const p = place(w, 3, 5, RIGHT);
  w.tiles[idx(5, 5)] = CRATE;
  doublePress(w);
  const events = run(w, DIVE);
  assert.equal(p.x, centre(4), 'in the middle of the tile before the crate');
  assert.equal(types(events).filter((t) => t === 'flop').length, 1);
  assert.ok(p.downTicks > DOWN_FOR - DIVE, 'down as soon as it stopped, for the whole 48');
  assert.equal(w.tiles[idx(5, 5)], CRATE);

  // Face first into a pillar from the middle of the tile: no dive at all, and 48 ticks to think about it.
  const v = emptyWorld();
  const q = place(v, 5, 5, RIGHT); // (6,5) is open, (5,4)... pillars are on even, even
  place(v, 4, 5, UP);
  assert.equal(v.tiles[idx(4, 4)], 1, 'a pillar above');
  doublePress(v);
  const flat = run(v, 1);
  assert.deepEqual(types(flat), ['flop'], 'down on the first tick');
  assert.deepEqual([q.x, q.y], [centre(4), centre(5)]);
  assert.equal(q.downTicks, DOWN_FOR);

  // The outer wall.
  const u = emptyWorld();
  const r = place(u, 2, 5, LEFT);
  doublePress(u);
  run(u, DIVE);
  assert.equal(r.x, centre(1));

  // A bomb in the way is not kicked, whatever you hold.
  const b = emptyWorld();
  const s = place(b, 6, 5, RIGHT);
  s.pickups.kick = 1;
  run(b, 1, BOMB);
  place(b, 4, 5, RIGHT);
  doublePress(b);
  run(b, DIVE);
  assert.equal(s.x, centre(5), 'up against the bomb');
  assert.equal(b.bombs[0]!.slide, -1);
  assert.equal(b.bombs[0]!.tx, 6);

  // The flag.
  const f = emptyWorld(['human', 'human', 'off', 'off'], { mode: 'ctf' });
  const flag = f.flag!;
  const t = place(f, flag.tx - 2, flag.ty, RIGHT);
  doublePress(f);
  run(f, DIVE);
  assert.equal(t.x, centre(flag.tx - 1));
  assert.equal(flag.state, 'ground');
});

test('flop: it collects what it crosses, and a blast it crosses gets you', () => {
  const w = emptyWorld();
  const p = place(w, 3, 5, RIGHT);
  w.items[idx(4, 5)] = item('fire');
  w.items[idx(5, 5)] = item('speed');
  doublePress(w);
  const events = run(w, DIVE);
  assert.equal(p.range, TUNING.startRange + 1);
  assert.equal(p.pickups.speed, 1);
  assert.equal(types(events).filter((t) => t === 'pickup').length, 2);

  // Into a blast: knocked out in mid-air, and that is the end of the flop.
  const v = emptyWorld();
  const q = place(v, 3, 5, RIGHT);
  v.flameTtl[idx(5, 5)] = 40;
  doublePress(v);
  const burned = run(v, DIVE);
  assert.equal(q.alive, false);
  assert.ok(types(burned).includes('death'));
  assert.ok(!types(burned).includes('flop'));
  assert.deepEqual([q.diveTicks, q.downTicks, q.tapTick], [0, 0, -1]);

  // Clear of a blast two tiles long by one tile: the getaway.
  const g = emptyWorld();
  const r = place(g, 3, 5, RIGHT);
  r.range = 1;
  run(g, 1, BOMB);
  g.bombs[0]!.fuse = 12; // too late to walk a tile and a half
  doublePress(g, 2);
  run(g, DIVE + 12 + TUNING.flameTicks);
  assert.equal(r.alive, true, 'two tiles from a bomb with a one-tile blast');
  assert.equal(r.x, centre(5));

  // And the beginner's classic: the same dive off a bomb with the blast you start with.
  const c = emptyWorld();
  const s = place(c, 3, 5, RIGHT);
  assert.equal(s.range, 2);
  run(c, 1, BOMB);
  c.bombs[0]!.fuse = 12;
  doublePress(c, 2);
  run(c, DIVE + 12);
  assert.equal(s.alive, false, 'flat on your face on the tip of a two-tile blast');
});

test('flop: lying in a blast is as bad as standing in one, and a shield is used up as ever', () => {
  const w = emptyWorld();
  const p = place(w, 3, 5, RIGHT);
  p.pickups.shield = 1;
  doublePress(w);
  run(w, DIVE + 5);
  w.flameTtl[idx(5, 5)] = 5;
  run(w, 1);
  assert.equal(p.alive, true);
  assert.equal(p.pickups.shield, 0);
  assert.ok(p.downTicks > 0, 'still down');
  run(w, TUNING.shieldTicks);
  w.flameTtl[idx(5, 5)] = 5;
  // Dive again, and be caught lying there.
  place(w, 3, 5, RIGHT);
  doublePress(w);
  run(w, DIVE + 5);
  w.flameTtl[idx(5, 5)] = 5;
  run(w, 1);
  assert.equal(p.alive, false);
});

test('flop: a dive that reaches a player ahead ends there and floors them both, for as long', () => {
  // Either seat diving into the other: the same thing happens.
  for (const [diver, victim] of [[0, 1], [1, 0]] as const) {
    const w = emptyWorld();
    const p = place(w, 3, 5, RIGHT, diver);
    const q = place(w, 5, 5, DOWN, victim);
    doublePress(w, 3, diver);
    const events = run(w, DIVE);
    const tackle = events.find((e) => e.type === 'tackle');
    assert.deepEqual(tackle, { type: 'tackle', player: diver, victim, x: q.x, y: q.y });
    assert.ok(p.x < q.x && q.x - p.x < TUNING.flopTouch, 'stopped within 15 px of them');
    assert.equal(p.x, centre(3) + 5 * TUNING.flopSpeed, 'on the fifth tick, short of the two tiles');
    assert.equal(q.x, centre(5), 'nobody is pushed anywhere');
    assert.equal(p.downTicks, q.downTicks, `seat ${diver} into seat ${victim}: down for as long`);
    assert.ok(q.downTicks > 0);
    assert.ok(types(events).includes('flop'));
    // Both up on the same tick; until then the victim can do nothing either.
    const held: (PlayerInput | undefined)[] = [];
    held[victim] = hold(RIGHT);
    run(w, p.downTicks, ...held);
    assert.equal(q.x, centre(5));
    assert.ok(!isFlopping(p) && !isFlopping(q));
    run(w, 1, ...held);
    assert.equal(q.x, centre(5) + TUNING.baseSpeed);
  }
  // Three tiles off is out of reach: a dive is two tiles, and 15 px is not quite a third.
  const w = emptyWorld();
  const p = place(w, 3, 5, RIGHT);
  const q = place(w, 6, 5, DOWN, 1);
  doublePress(w);
  assert.ok(!types(run(w, DIVE)).includes('tackle'));
  assert.equal(p.x, centre(5));
  assert.ok(!isFlopping(q));
});

test('flop: only somebody ahead is floored - not one behind, nor one out of the way', () => {
  const w = emptyWorld(['human', 'human', 'human', 'human']);
  const p = place(w, 5, 5, RIGHT);
  const behind = place(w, 4, 5, RIGHT, 1); // a tile back, and closer than 15 px once... never ahead
  behind.x = p.x - 100;
  const beside = place(w, 7, 3, DOWN, 2); // two tiles up the crossing column
  const onTop = place(w, 5, 5, LEFT, 3); // on the very same spot
  doublePress(w);
  const events = run(w, DIVE);
  assert.ok(!types(events).includes('tackle'));
  assert.equal(p.x, centre(7), 'the whole two tiles');
  assert.ok(!isFlopping(behind) && !isFlopping(beside) && !isFlopping(onTop));

  // Somebody knocked out is nobody.
  const v = emptyWorld();
  const q = place(v, 3, 5, RIGHT);
  place(v, 5, 5, DOWN, 1).alive = false;
  doublePress(v);
  run(v, DIVE);
  assert.equal(q.x, centre(5));
});

test('flop: two dives into each other, and a dive into somebody already down', () => {
  const w = emptyWorld();
  const p = place(w, 3, 5, RIGHT);
  const q = place(w, 7, 5, LEFT, 1);
  run(w, 1, STOP, STOP);
  const events = run(w, 1, STOP, STOP);
  assert.equal(types(events).filter((t) => t === 'dive').length, 2);
  const crash = run(w, DIVE);
  assert.ok(types(crash).includes('tackle'));
  assert.ok(p.downTicks > 0 && p.downTicks === q.downTicks, 'both down, for as long');
  assert.ok(q.x - p.x < TUNING.flopTouch && q.x > p.x, 'face to face');
  assert.equal(p.diveTicks + q.diveTicks, 0);

  // Lying there, 20 ticks from getting up, and somebody lands on you: 48 again.
  const v = emptyWorld();
  const a = place(v, 3, 5, RIGHT);
  const b = place(v, 7, 5, DOWN, 1);
  doublePress(v, 3, 1);
  run(v, DIVE + DOWN_FOR - 20);
  assert.equal(b.downTicks, 20);
  place(v, 7, 7, UP, 1); // where the first dive ended
  place(v, 5, 7, RIGHT, 0);
  doublePress(v, 2, 0);
  run(v, DIVE);
  assert.ok(a.downTicks > 0);
  assert.equal(b.downTicks, a.downTicks, 'floored afresh');
});

test('flop: the first press still stops a bomb you kicked', () => {
  const w = emptyWorld();
  const p = place(w, 3, 3, RIGHT);
  p.pickups.kick = 1;
  run(w, 1, BOMB);
  while (tileOf(p.x) !== 2) run(w, 1, hold(LEFT));
  run(w, TUNING.kickPushTicks, hold(RIGHT));
  const bomb = w.bombs[0]!;
  assert.equal(bomb.slide, RIGHT);
  run(w, 6);
  run(w, 1, STOP);
  assert.equal(bomb.slide, -1, 'stopped, as ever');
  assert.ok(!isFlopping(p));
  run(w, 1, STOP);
  assert.equal(p.diveTicks, DIVE, 'and the second press, soon after, is a flop');
});

test('flop: not while a punch holds you still, and not before the round has started', () => {
  const w = emptyWorld();
  const p = place(w, 3, 5, RIGHT);
  p.pickups.mitt = 1;
  run(w, 1, { dirs: [], bomb: false, punch: true });
  assert.equal(p.frozenTicks, TUNING.punchLockTicks);
  run(w, 2, STOP);
  assert.ok(!isFlopping(p), 'two presses inside the punch: no dive');
  run(w, TUNING.punchLockTicks);
  assert.ok(!isFlopping(p));

  const v = createWorld(1, DUEL);
  const q = v.players[0]!;
  run(v, 20, STOP);
  assert.ok(!isFlopping(q), 'READY is not over');
  assert.equal(q.tapTick, -1);
});

test('flop: the end of a chain stops it, and the chain goes taut', () => {
  const w = emptyWorld();
  const p = place(w, 5, 5, RIGHT);
  place(w, 2, 5, DOWN, 1);
  w.cuffs.push({ a: 0, b: 1, ticks: -1, taut: false });
  assert.equal(w.cuffReach, 4);
  doublePress(w);
  const events = run(w, DIVE);
  assert.equal(p.x, centre(6), 'four tiles from the partner, and no further');
  assert.ok(types(events).includes('chainTaut'));
  assert.ok(types(events).includes('flop'));
  assert.ok(p.downTicks > DOWN_FOR - DIVE);
});

test('flop: a jinx still does its work - bombs drop by themselves, and slow legs dive as far', () => {
  const w = emptyWorld();
  const p = place(w, 3, 5, RIGHT);
  p.jinx = 'dropsy';
  p.jinxTicks = 500;
  p.activeBombs = p.maxBombs; // none to spare until the dive is under way
  doublePress(w);
  run(w, DIVE);
  p.activeBombs = 0;
  run(w, 1);
  assert.equal(w.bombs.length, 1, 'dropsy lays one under the player lying there');
  assert.deepEqual([w.bombs[0]!.tx, w.bombs[0]!.ty], [5, 5]);

  const v = emptyWorld();
  const q = place(v, 3, 5, RIGHT);
  q.jinx = 'slow';
  q.jinxTicks = 500;
  doublePress(v);
  run(v, DIVE);
  assert.equal(q.x, centre(5));
});

test('flop: knocked out lying down, the next life starts on its feet', () => {
  const w = emptyWorld(['human', 'human', 'off', 'off'], { mode: 'ctf', teams: [0, 1, 2, 3] });
  const p = place(w, 3, 5, RIGHT);
  doublePress(w);
  run(w, DIVE + 3);
  assert.ok(p.downTicks > 0);
  w.flameTtl[idx(5, 5)] = 3;
  run(w, 1);
  assert.equal(p.alive, false);
  run(w, TUNING.respawnTicks);
  assert.equal(p.alive, true);
  assert.ok(!isFlopping(p));
  const x = p.x;
  const y = p.y;
  run(w, 4, hold(RIGHT), undefined);
  run(w, 4, hold(DOWN), undefined);
  assert.ok(p.x !== x || p.y !== y, 'and walks');
});
