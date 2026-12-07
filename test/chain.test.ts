import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TUNING } from '../src/config.ts';
import { CRATE, FLOOR, LEFT, RIGHT, UP, centre, createWorld, speedOf, step, tileOf } from '../src/sim/world.ts';
import type { Dir, GameEvent, Player, PlayerInput, SeatKind, World } from '../src/sim/world.ts';

const DUEL: SeatKind[] = ['human', 'human', 'off', 'off'];
const hold = (...dirs: Dir[]): PlayerInput => ({ dirs, bomb: false });

/** A world past its start delay, without crates or pickups, the two seats chained for good. */
function chained(): World {
  const w = createWorld(1, DUEL);
  w.tick = TUNING.roundStartTicks;
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
    w.hidden[i] = -1;
  }
  w.cuffs.push({ a: 0, b: 1, ticks: -1, taut: false });
  assert.equal(w.cuffReach, 4);
  return w;
}

function place(w: World, seat: number, tx: number, ty: number): Player {
  const p = w.players[seat]!;
  p.x = p.prevX = centre(tx);
  p.y = p.prevY = centre(ty);
  return p;
}

/** Step with the given inputs by seat; checks the chain is never longer than it was. */
function run(w: World, ticks: number, ...inputs: (PlayerInput | undefined)[]): GameEvent[] {
  const seen: GameEvent[] = [];
  const [a, b] = w.players as [Player, Player];
  const gap = (): number => Math.max(Math.abs(tileOf(a.x) - tileOf(b.x)), Math.abs(tileOf(a.y) - tileOf(b.y)));
  for (let i = 0; i < ticks; i++) {
    const before = gap();
    step(w, inputs);
    seen.push(...w.events);
    assert.ok(gap() <= Math.max(w.cuffReach, before), `tick ${w.tick}: ${gap()} tiles apart`);
  }
  return seen;
}

test('chain: the numbers - half a pixel a tick less to drag, three quarters in a tug', () => {
  assert.equal(TUNING.chainDragSlow, 8);
  assert.equal(TUNING.chainTugSlow, 12);
});

test('chain: walking on against the end drags a partner who stands still, at 0.5 px a tick less', () => {
  const w = chained();
  const p = place(w, 0, 6, 5);
  const q = place(w, 1, 2, 5);
  const events = run(w, 1, hold(RIGHT));
  assert.ok(events.some((e) => e.type === 'chainTaut'), 'the chain goes taut');
  assert.equal(p.chainHeld, 1 << 1, 'and the walker strains at it');
  assert.equal(p.x, centre(6) + 8);
  assert.equal(q.x, centre(2) + 8, 'dragged along as far');
  assert.equal(q.prevX, centre(2), 'from where it stood as the tick began');
  assert.ok(p.moving);
  assert.ok(!q.moving, 'dragged, not walking');
  run(w, 63, hold(RIGHT));
  assert.equal(p.x, centre(8), 'two tiles in 64 ticks');
  assert.equal(q.x, centre(4));
  // With a speed pickup, a quarter of a pixel faster.
  p.pickups.speed = 1;
  run(w, 32, hold(RIGHT));
  assert.equal(p.x, centre(8) + 32 * (speedOf(p) - TUNING.chainDragSlow));
  assert.equal(q.x - centre(4), p.x - centre(8));
});

test('chain: the partner walking some other way is dragged as if standing', () => {
  const w = chained();
  const p = place(w, 0, 6, 5);
  const q = place(w, 1, 2, 5);
  // Up from row 5, column 2 runs into a pillar: no walk that way, and no pull either.
  run(w, 8, hold(RIGHT), hold(UP));
  assert.equal(p.x, centre(6) + 8 * 8);
  assert.equal(q.x, centre(2) + 8 * 8);
});

test('chain: pulling the other way it is a tug, 0.75 px a tick less each, and the faster walker wins', () => {
  const w = chained();
  const p = place(w, 0, 6, 5);
  const q = place(w, 1, 2, 5);
  run(w, 120, hold(RIGHT), hold(LEFT));
  assert.equal(p.x, centre(6), 'as fast as each other: nobody gets anywhere');
  assert.equal(q.x, centre(2));
  assert.ok(p.moving && q.moving, 'both straining');
  assert.equal(p.chainHeld, 1 << 1);
  assert.equal(q.chainHeld, 1 << 0);

  // Three speed pickups against none: 1.75 - 0.75 one way, 1 - 0.75 the other, 0.75 px a tick.
  p.pickups.speed = 3;
  run(w, 64, hold(RIGHT), hold(LEFT));
  assert.equal(p.x, centre(6) + 64 * 12);
  assert.equal(q.x, centre(2) + 64 * 12);
});

test('chain: the tug comes out the same, within a pixel, whichever seat pulls which way', () => {
  const tug = (strong: number): number => {
    const w = chained();
    const s = place(w, strong, 6, 5);
    const o = place(w, 1 - strong, 2, 5);
    s.pickups.speed = 2;
    s.x += 100; // out of step with the other's tile, so that the tiles change at different ticks
    const inputs: PlayerInput[] = [];
    inputs[strong] = hold(RIGHT);
    inputs[1 - strong] = hold(LEFT);
    run(w, 150, ...inputs);
    assert.ok(o.x > centre(2), 'the weaker one is dragged');
    return s.x;
  };
  // Seats move one after the other, and the chain is measured in whole tiles: where the two
  // change tiles at different ticks, the seats can come out up to half a pixel apart.
  assert.ok(Math.abs(tug(0) - tug(1)) < 16, `${tug(0)} against ${tug(1)}`);
});

test('chain: pressing into a pillar does not hold off a drag', () => {
  const w = chained();
  const p = place(w, 0, 6, 5);
  const q = place(w, 1, 2, 5);
  // Up from row 5, column 2 runs into a pillar, and that press lines you up on the lane's
  // centre - but not back against the chain.
  run(w, 15, hold(RIGHT), hold(UP));
  assert.equal(q.x, centre(2) + 15 * 8);
  assert.equal(p.x, centre(6) + 15 * 8);
  // Dragged on to the crossing, the same press takes them up the open column, and between
  // the pillars there the chain catches.
  run(w, 25, hold(RIGHT), hold(UP));
  assert.equal(q.x, centre(3));
  assert.equal(tileOf(q.y), 4, 'round the corner');
  assert.ok(!p.moving, 'and the one dragging is held');
});

test('chain: a crate in the partner\'s lane holds you in the middle of your tile, as before', () => {
  const w = chained();
  const p = place(w, 0, 6, 5);
  const q = place(w, 1, 2, 5);
  w.tiles[5 * 17 + 3] = CRATE;
  run(w, 30, hold(RIGHT));
  assert.equal(p.x, centre(6));
  assert.equal(q.x, centre(2));
  assert.ok(!p.moving);
  assert.equal(p.chainHeld, 1 << 1, 'straining at it all the same');
});

test('chain: too slow to drag anybody - the slow jinx is held as before', () => {
  const w = chained();
  const p = place(w, 0, 6, 5);
  const q = place(w, 1, 2, 5);
  p.jinx = 'slow';
  p.jinxTicks = 1000;
  assert.ok(speedOf(p) <= TUNING.chainDragSlow);
  run(w, 30, hold(RIGHT));
  assert.equal(p.x, centre(6));
  assert.equal(q.x, centre(2));
});

test('chain: further apart than its length, you wait at the edge of your tile while the other is reeled in', () => {
  const w = chained();
  const p = place(w, 0, 9, 5);
  const q = place(w, 1, 2, 5);
  run(w, 64, hold(RIGHT));
  assert.equal(tileOf(p.x), 9, 'no further off');
  assert.equal(p.x, 10 * 256 - 1, 'at the edge of the tile');
  assert.equal(q.x, centre(2) + 64 * 8, 'reeled in all the while');
  run(w, 16 * 4, hold(RIGHT));
  assert.ok(tileOf(p.x) > 9, 'four tiles off again: on you go');
  assert.equal(tileOf(p.x) - tileOf(q.x), 4);
});

test('chain: a dive still stops at the end of it, and drags nobody', () => {
  const w = chained();
  const p = place(w, 0, 5, 5);
  const q = place(w, 1, 2, 5);
  p.facing = RIGHT;
  const STOP: PlayerInput = { dirs: [], bomb: false, stop: true };
  run(w, 1, STOP);
  run(w, 2);
  run(w, 1, STOP);
  run(w, TUNING.flopDiveTicks);
  assert.equal(p.x, centre(6));
  assert.equal(q.x, centre(2));
});
