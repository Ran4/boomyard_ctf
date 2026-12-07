import assert from 'node:assert/strict';
import { test } from 'node:test';

import { POWERUPS, TUNING } from '../src/config.ts';
import type { PowerupKind } from '../src/config.ts';
import { CRATE, DOWN, FLOOR, LEFT, RIGHT, UP, centre, createWorld, idx, isDazed, isFlopping, step, tileOf } from '../src/sim/world.ts';
import type { Dir, GameEvent, Player, PlayerInput, SeatKind, World } from '../src/sim/world.ts';

const DUEL: SeatKind[] = ['human', 'human', 'off', 'off'];
const KNOCK = TUNING.punchKnockTicks;
const DAZE = TUNING.punchDazeTicks;

const hold = (...dirs: Dir[]): PlayerInput => ({ dirs, bomb: false });
const PUNCH: PlayerInput = { dirs: [], bomb: false, punch: true };
const BOMB: PlayerInput = { dirs: [], bomb: true };
const STOP: PlayerInput = { dirs: [], bomb: false, stop: true };
const item = (kind: PowerupKind): number => POWERUPS.indexOf(kind);

/** A world past its start delay, without crates or pickups. */
function emptyWorld(seats: SeatKind[] = DUEL, setup = {}): World {
  const w = createWorld(1, seats, setup);
  w.tick = TUNING.roundStartTicks;
  for (let i = 0; i < w.tiles.length; i++) {
    const tx = i % 17;
    const ty = Math.floor(i / 17);
    // No crates, and none of capture the flag's extra pillars either.
    const builtIn = tx === 0 || ty === 0 || tx === 16 || ty === 14 || (tx % 2 === 0 && ty % 2 === 0);
    if (!builtIn) w.tiles[i] = FLOOR;
    w.hidden[i] = -1;
    w.armour[i] = 0;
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

/** Player one with the Mitt at (3,5) facing right; player two on the next tile, (4,5). */
function squareUp(seats: SeatKind[] = DUEL, setup = {}): { w: World; p: Player; q: Player } {
  const w = emptyWorld(seats, setup);
  const p = place(w, 3, 5, RIGHT);
  p.pickups.mitt = 1;
  const q = place(w, 4, 5, DOWN, 1);
  return { w, p, q };
}

test('punch a player: the numbers', () => {
  assert.equal(KNOCK, 8, '8 ticks of being knocked along');
  assert.equal(KNOCK * TUNING.kickSpeed, 256, 'at 2 px a tick, as a kicked bomb: one tile');
  assert.equal(DAZE, 24);
  assert.equal(TUNING.punchProofTicks, 90);
  assert.equal(TUNING.punchReach, 216, 'the same reach as for a bomb: 13.5 px');
});

test('punch a player: knocked a tile on in 8 ticks, then 24 ticks of stars in which nothing counts', () => {
  const { w, p, q } = squareUp();
  const events = run(w, 1, PUNCH);
  assert.deepEqual(
    events.filter((e) => e.type === 'punch' || e.type === 'punched'),
    [
      { type: 'punch', player: 0, hit: true },
      { type: 'punched', player: 0, victim: 1, x: centre(4), y: centre(5) },
    ],
  );
  assert.ok(isDazed(q));
  assert.equal(q.x, centre(4), 'off on the next tick');

  for (let k = 1; k <= KNOCK; k++) {
    run(w, 1, undefined, { dirs: [LEFT], bomb: true, punch: true, detonate: true, stop: true });
    assert.equal(q.x, centre(4) + k * TUNING.kickSpeed, `tick ${k} of the knock`);
    assert.equal(q.y, centre(5));
  }
  assert.equal(q.x, centre(5), 'one tile on');
  assert.equal(q.knockTicks, 0);
  assert.equal(q.dazedTicks, DAZE);

  for (let k = 1; k <= DAZE; k++) {
    run(w, 1, undefined, { dirs: [LEFT], bomb: true, stop: true });
    assert.equal(q.x, centre(5), `tick ${k} of the stars`);
    assert.equal(isDazed(q), k < DAZE);
  }
  assert.equal(w.bombs.length, 0, 'no bomb laid while seeing stars');
  assert.equal(q.tapTick, -1, 'and no press of the fourth button remembered');
  // Up again: the next tick is theirs.
  run(w, 1, undefined, { dirs: [LEFT], bomb: true });
  assert.equal(q.x, centre(5) - TUNING.baseSpeed);
  assert.equal(w.bombs.length, 1);

  // The puncher stood still for 11 ticks, as after any punch.
  assert.equal(p.x, centre(3));
});

test('punch a player: the puncher stands still for 11 ticks, hit or not', () => {
  const { w, p } = squareUp();
  run(w, 1, PUNCH);
  run(w, TUNING.punchLockTicks, hold(LEFT));
  assert.equal(p.x, centre(3));
  run(w, 1, hold(LEFT));
  assert.equal(p.x, centre(3) - TUNING.baseSpeed);
});

test('punch a player: a team-mate is a player like any other', () => {
  const { w, q } = squareUp(DUEL, { teams: [0, 0, 1, 1] });
  assert.equal(w.players[0]!.team, w.players[1]!.team, 'one team');
  run(w, 1, PUNCH);
  assert.ok(isDazed(q));
  run(w, KNOCK);
  assert.equal(q.x, centre(5));
});

test('punch a player: a bomb on the tile is punched first, and the player is left alone', () => {
  const { w, p, q } = squareUp();
  q.maxBombs = 1;
  run(w, 1, undefined, BOMB); // player two lays a bomb under their own feet
  const events = run(w, 1, PUNCH);
  assert.equal(w.bombs[0]!.state, 'air');
  assert.ok(!isDazed(q));
  assert.ok(!events.some((e) => e.type === 'punched'));
  assert.equal(p.frozenTicks, TUNING.punchLockTicks, "the puncher is held still as ever");
});

test('punch a player: only the tile 13.5 px ahead counts, and without the Mitt nothing happens', () => {
  // Two tiles off: out of reach.
  const far = squareUp();
  place(far.w, 5, 5, DOWN, 1);
  assert.deepEqual(run(far.w, 1, PUNCH).filter((e) => e.type === 'punch'), [{ type: 'punch', player: 0, hit: false }]);
  assert.ok(!isDazed(far.q));

  // Behind.
  const behind = squareUp();
  place(behind.w, 2, 5, DOWN, 1);
  run(behind.w, 1, PUNCH);
  assert.ok(!isDazed(behind.q));

  // Not on the lane but with the centre in the tile ahead: that is in reach.
  const off = squareUp();
  off.q.y += 100;
  run(off.w, 1, PUNCH);
  assert.ok(isDazed(off.q));
  run(off.w, KNOCK);
  assert.deepEqual([off.q.x, off.q.y], [centre(5), centre(5)], 'and drawn on to the lane on the way, as a walker is');

  // No Mitt.
  const bare = squareUp();
  bare.p.pickups.mitt = 0;
  const events = run(bare.w, 1, PUNCH);
  assert.ok(!events.some((e) => e.type === 'punch'));
  assert.ok(!isDazed(bare.q));
});

test('punch a player: a wall, crate, bomb or the flag on the next tile keeps them where they are, stars and all', () => {
  for (const what of ['crate', 'wall', 'bomb'] as const) {
    const { w, q } = squareUp();
    const i = idx(5, 5);
    if (what === 'crate') w.tiles[i] = CRATE;
    if (what === 'wall') w.tiles[i] = 1;
    if (what === 'bomb') {
      place(w, 5, 5, DOWN, 1);
      run(w, 1, undefined, BOMB);
      place(w, 4, 5, DOWN, 1);
    }
    run(w, 1, PUNCH);
    run(w, 1);
    assert.equal(q.knockTicks, 0, `${what}: the knock is over at once`);
    assert.equal(q.x, centre(4), `${what}: in the middle of their tile`);
    run(w, DAZE - 1);
    assert.ok(isDazed(q), `${what}: still seeing stars`);
    run(w, 1);
    assert.ok(!isDazed(q));
  }

  // Short of the middle of their own tile, they are knocked as far as it.
  const { w, q } = squareUp();
  w.tiles[idx(5, 5)] = CRATE;
  q.x -= 80;
  run(w, 1, PUNCH);
  run(w, KNOCK);
  assert.equal(q.x, centre(4));

  // The flag.
  const ctf = emptyWorld(DUEL, { mode: 'ctf', teams: [0, 1, 2, 3] });
  const f = ctf.flag!;
  const p = place(ctf, f.tx - 2, f.ty, RIGHT);
  p.pickups.mitt = 1;
  const r = place(ctf, f.tx - 1, f.ty, UP, 1);
  run(ctf, 1, PUNCH);
  run(ctf, KNOCK);
  assert.equal(r.x, centre(f.tx - 1), 'the flag stops them');
  assert.ok(isDazed(r));
});

test('punch a player: knocked into a blast is knocked out; on to a pickup, it is theirs - a jinx too', () => {
  const blast = squareUp();
  run(blast.w, 1, PUNCH);
  blast.w.flameTtl[idx(5, 5)] = TUNING.flameTicks;
  const events = run(blast.w, KNOCK);
  assert.ok(!blast.q.alive, 'caught on the way');
  assert.ok(events.some((e) => e.type === 'death' && e.player === 1));

  for (const kind of ['speed', 'jinx'] as const) {
    const { w, q } = squareUp();
    w.items[idx(5, 5)] = item(kind);
    const seen = run(w, 1, PUNCH).concat(run(w, KNOCK));
    assert.equal(q.pickups[kind], 1, kind);
    assert.ok(seen.some((e) => e.type === 'pickup' && e.player === 1 && e.kind === kind));
    if (kind === 'jinx') assert.notEqual(q.jinx, null);
  }
});

test('punch a player: no second punch finds them for 90 ticks after the first', () => {
  const { w, p, q } = squareUp();
  run(w, 1, PUNCH);
  // Back where they were, facing the puncher again, and the puncher ready again.
  run(w, KNOCK + DAZE);
  q.x = q.prevX = centre(4);
  for (let t = 1 + KNOCK + DAZE; t < TUNING.punchProofTicks; t += TUNING.punchLockTicks + 1) {
    const events = run(w, 1, PUNCH);
    assert.ok(events.some((e) => e.type === 'punch' && !e.hit), `tick ${t}: a miss`);
    assert.ok(!isDazed(q));
    run(w, TUNING.punchLockTicks);
  }
  run(w, TUNING.punchProofTicks);
  assert.equal(q.punchProofTicks, 0);
  run(w, 1, PUNCH);
  assert.ok(isDazed(q), 'and then it does');
  assert.equal(p.x, centre(3));
});

test('punch a player: a jinx that lays bombs by itself is held back too', () => {
  const { w, q } = squareUp();
  q.jinx = 'dropsy';
  q.jinxTicks = 500;
  q.maxBombs = 5;
  run(w, 1, PUNCH);
  w.bombs.length = 0;
  for (const b of w.bombGrid.keys()) w.bombGrid[b] = 0;
  q.activeBombs = 0;
  run(w, KNOCK + DAZE);
  assert.equal(w.bombs.length, 0, 'no bombs while seeing stars');
  run(w, 1);
  assert.equal(w.bombs.length, 1, 'and one as soon as it is over');
});

test('punch a player: somebody in a flop is not found - the punch goes over them', () => {
  // Diving towards the puncher, half-way there.
  const { w, q } = squareUp();
  place(w, 5, 5, LEFT, 1);
  run(w, 1, undefined, STOP);
  run(w, 1, undefined, STOP);
  run(w, 3);
  assert.equal(tileOf(q.x), 4, 'on the tile ahead of the puncher');
  assert.ok(q.diveTicks > 0);
  run(w, 1, PUNCH);
  assert.ok(!isDazed(q));

  // Lying on the ground there.
  const lying = squareUp();
  lying.q.downTicks = 30;
  run(lying.w, 1, PUNCH);
  assert.ok(!isDazed(lying.q));
  assert.ok(isFlopping(lying.q));
});

test('punch a player: two who punch each other at once are both knocked, each the way the other faces', () => {
  const { w, p, q } = squareUp();
  q.pickups.mitt = 1;
  q.facing = LEFT;
  run(w, 1, PUNCH, PUNCH);
  assert.ok(isDazed(p) && isDazed(q));
  run(w, KNOCK);
  assert.equal(p.x, centre(2));
  assert.equal(q.x, centre(5));
});

test('punch a player: who sits in which seat makes no difference', () => {
  const course = (puncher: number): number[] => {
    const w = emptyWorld();
    const p = place(w, 3, 5, RIGHT, puncher);
    p.pickups.mitt = 1;
    const q = place(w, 4, 5, DOWN, 1 - puncher);
    const press: (PlayerInput | undefined)[] = [];
    press[puncher] = PUNCH;
    const xs: number[] = [];
    run(w, 1, ...press);
    for (let k = 0; k < KNOCK + 2; k++) {
      run(w, 1);
      xs.push(q.x);
    }
    return xs;
  };
  assert.deepEqual(course(0), course(1));
});

test('punch a player: knocked out while seeing stars, the stars go up with the angel; back in capture the flag, they are gone', () => {
  const { w, q } = squareUp(DUEL, { mode: 'ctf', teams: [0, 1, 2, 3] });
  run(w, 1, PUNCH);
  run(w, 3);
  // A blast on the tile they are leaving and the one they are knocked on to.
  w.flameTtl[idx(4, 5)] = w.flameTtl[idx(5, 5)] = TUNING.flameTicks;
  run(w, 1);
  assert.ok(!q.alive);
  assert.equal(q.knockTicks, 0);
  assert.equal(q.dazedTicks, KNOCK - 4 + DAZE, 'as long as the stars had left');
  run(w, TUNING.respawnTicks);
  assert.ok(q.alive, 'back');
  assert.ok(!isDazed(q));
  assert.equal(q.punchProofTicks, 0);
});

test('punch a player: a dive into somebody seeing stars floors them, and the stars are over', () => {
  const w = emptyWorld(['human', 'human', 'human', 'off']);
  const p = place(w, 3, 5, RIGHT);
  p.pickups.mitt = 1;
  const q = place(w, 4, 5, DOWN, 1);
  run(w, 1, PUNCH);
  run(w, KNOCK);
  const r = place(w, 7, 5, LEFT, 2);
  run(w, 1, undefined, undefined, STOP);
  run(w, 1, undefined, undefined, STOP);
  run(w, 5);
  assert.ok(isFlopping(q), 'floored');
  assert.ok(!isDazed(q));
  assert.ok(isFlopping(r));
});
