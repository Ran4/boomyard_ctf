import assert from 'node:assert/strict';
import { test } from 'node:test';

import { POWERUPS, POWERUP_COUNTS, TICK_HZ, TUNING } from '../src/config.ts';
import { CRATE, FLOOR, KEG_CYCLE, LEFT, RIGHT, buildLeft, centre, createWorld, idx, isLit, kegBlastIn, mayLay, playerInSeat, step, ticksToLight } from '../src/sim/world.ts';
import type { Dir, GameEvent, PlayerInput, SeatKind, World } from '../src/sim/world.ts';

const DUEL: SeatKind[] = ['human', 'human', 'off', 'off'];
const BOMB: PlayerInput = { dirs: [], bomb: true };
const hold = (...dirs: Dir[]): PlayerInput => ({ dirs, bomb: false });

/** A powder keg round on its first playable tick (BUILD just begun), with no crates or pickups. */
function kegWorld(seats: SeatKind[] = DUEL, seed = 1): World {
  const w = createWorld(seed, seats, { mode: 'keg' });
  w.tick = TUNING.roundStartTicks;
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
    w.hidden[i] = -1;
  }
  return w;
}

function put(w: World, seat: number, tx: number, ty: number): void {
  const p = playerInSeat(w, seat)!;
  p.x = p.prevX = centre(tx);
  p.y = p.prevY = centre(ty);
}

function run(w: World, ticks: number, inputs: (PlayerInput | undefined)[] = []): GameEvent[] {
  const events: GameEvent[] = [];
  for (let n = 0; n < ticks; n++) {
    step(w, inputs);
    events.push(...w.events);
  }
  return events;
}

test('powder keg: three bombs, the usual blast and the Kick to start with; under the crates no Kick, Mitt or remote, but bombs instead', () => {
  assert.equal(TUNING.kegStartBombs, 3);
  const w = createWorld(3, ['human', 'cpu', 'cpu', 'cpu'], { mode: 'keg' });
  assert.equal(w.mode, 'keg');
  for (const p of w.players) {
    assert.equal(p.maxBombs, 3);
    assert.equal(p.range, TUNING.startRange);
    assert.equal(p.pickups.kick, 0, 'the Kick comes with the mode: nothing to scatter when knocked out');
  }
  const hidden = (kind: string): number => [...w.hidden].filter((k) => k === POWERUPS.indexOf(kind as never)).length;
  assert.equal(hidden('kick') + hidden('mitt') + hidden('remote'), 0);
  assert.equal(hidden('bomb'), POWERUP_COUNTS.bomb + POWERUP_COUNTS.kick + POWERUP_COUNTS.mitt + POWERUP_COUNTS.remote);
  // The same crates as a battle on the same seed.
  const battle = createWorld(3, ['human', 'cpu', 'cpu', 'cpu']);
  assert.deepEqual([...w.tiles], [...battle.tiles]);
  assert.ok(w.closeOrder.length > 0, 'and the arena closes in after "HURRY!", as in a battle');
});

test('powder keg: in BUILD a bomb is laid unlit - grey, the fuse standing still - and outside BUILD none is laid at all', () => {
  const w = kegWorld();
  run(w, 1);
  assert.equal(buildLeft(w), TUNING.kegBuildTicks, 'BUILD from the first tick anyone can move');
  assert.equal(kegBlastIn(w), 10 * TICK_HZ, 'ten seconds to the blast');
  assert.ok(mayLay(w));
  run(w, 1, [BOMB]);
  const bomb = w.bombs[0]!;
  assert.ok(bomb.unlit);
  assert.equal(bomb.fuse, TUNING.kegFuseTicks);
  run(w, 300);
  assert.equal(bomb.fuse, TUNING.kegFuseTicks, 'it does not burn down');
  assert.equal(w.bombs.length, 1);
  // Run on to the lighting: from then until the next BUILD no bomb goes down.
  run(w, buildLeft(w));
  assert.equal(buildLeft(w), 0);
  assert.ok(!mayLay(w));
  put(w, 0, 9, 9);
  const refused = run(w, 1, [BOMB]);
  assert.ok(!refused.some((e) => e.type === 'bombPlaced'));
  assert.equal(w.bombs.length, 1);
});

test('powder keg: after 7 s of BUILD every bomb is lit in the same tick, the fuse is counted 3, 2, 1, and right after the 1 they all go off together', () => {
  assert.equal(TUNING.kegBuildTicks, 7 * TICK_HZ);
  assert.equal(TUNING.kegFuseTicks, 3 * TICK_HZ, 'the count is the fuse');
  assert.equal(KEG_CYCLE, 12 * TICK_HZ, '12 s from one blast to the next');
  const w = kegWorld();
  put(w, 0, 3, 5);
  put(w, 1, 11, 9);
  // Bombs laid one after the other, three each, a while apart.
  for (const [seat, tx, ty] of [[0, 3, 5], [1, 11, 9], [0, 5, 5], [1, 13, 9], [0, 7, 5], [1, 15, 9]] as const) {
    put(w, seat, tx, ty);
    const inputs: (PlayerInput | undefined)[] = [];
    inputs[seat] = BOMB;
    run(w, 1, inputs);
    run(w, 30);
  }
  put(w, 0, 1, 1);
  put(w, 1, 15, 13);
  assert.equal(w.bombs.length, 6);
  assert.ok(w.bombs.every((b) => b.unlit));
  const toLight = ticksToLight(w);
  assert.equal(toLight, buildLeft(w));
  assert.equal(kegBlastIn(w), toLight + TUNING.kegFuseTicks);
  const events: { tick: number; e: GameEvent }[] = [];
  const blasts = new Map<number, number>();
  for (let n = 0; n < toLight + TUNING.kegFuseTicks + 5; n++) {
    step(w, []);
    for (const e of w.events) events.push({ tick: w.tick, e });
    const k = w.events.filter((e) => e.type === 'explosion').length;
    if (k > 0) blasts.set(w.tick, k);
    if (w.events.some((e) => e.type === 'kegLight')) {
      assert.ok(w.bombs.every((b) => !b.unlit && b.fuse === TUNING.kegFuseTicks), 'every fuse lit at once');
      assert.ok(isLit(w));
    }
  }
  const lightAt = events.find(({ e }) => e.type === 'kegLight')!.tick;
  const counts = events.filter(({ e }) => e.type === 'kegCount');
  assert.deepEqual(
    counts.map(({ e }) => (e.type === 'kegCount' ? e.left : 0)),
    [3, 2, 1],
  );
  assert.deepEqual(
    counts.map(({ tick }) => tick - lightAt),
    [0, TICK_HZ, 2 * TICK_HZ],
    '3 as they light, then a second apart',
  );
  assert.deepEqual([...blasts], [[lightAt + 3 * TICK_HZ, 6]], 'all six on one tick, a second after the 1');
  assert.ok(!isLit(w));
  // Then the rest, and BUILD again.
  assert.equal(buildLeft(w), 0);
  assert.equal(kegBlastIn(w), 0);
  run(w, TUNING.kegRestTicks - 5);
  assert.equal(buildLeft(w), TUNING.kegBuildTicks);
  assert.ok(w.players.every((p) => p.alive));
});

test('powder keg: everybody has the Kick, and an unlit bomb slides as any other, still unlit', () => {
  const w = kegWorld();
  put(w, 0, 3, 5);
  put(w, 1, 15, 13);
  run(w, 1, [BOMB]);
  run(w, 20, [hold(LEFT)]);
  run(w, 30, [hold(RIGHT)]);
  const bomb = w.bombs[0]!;
  assert.ok(bomb.tx > 3, `kicked along the lane (now on ${bomb.tx})`);
  assert.ok(bomb.unlit);
  run(w, 60);
  assert.equal(bomb.fuse, TUNING.kegFuseTicks);
});

test('powder keg: a blast that reaches an unlit bomb sets it off', () => {
  const w = kegWorld();
  put(w, 0, 5, 5);
  put(w, 1, 15, 13);
  run(w, 1, [BOMB]);
  put(w, 0, 1, 1);
  w.flameTtl[idx(5, 5)] = 10;
  run(w, 1);
  assert.ok(!w.bombs[0]!.unlit);
  assert.ok(w.bombs[0]!.fuse <= TUNING.chainDelayTicks);
  const events = run(w, TUNING.chainDelayTicks + 1);
  assert.ok(events.some((e) => e.type === 'explosion'));
});
