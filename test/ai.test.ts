import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CHAIN_LENGTH_MAX, CHAIN_LENGTH_MIN, CPU, CPU_LEVELS, CPU_LEVEL_DEFAULT, TICK_HZ, TUNING } from '../src/config.ts';
import { NEVER, cpuInput, createCpu, dangerMap } from '../src/sim/ai.ts';
import type { Cpu } from '../src/sim/ai.ts';
import { CRATE, FLOOR, JINX, LEFT, RIGHT, UP, centre, createWorld, flagOn, idx, isFlopping, playerInSeat, step, ticksToLight, tileOf } from '../src/sim/world.ts';
import type { Dir, PlayerInput, RoundSetup, SeatKind, World } from '../src/sim/world.ts';

/** How many CPU-against-CPU rounds the soak test plays. `make soak` sets it to thousands. */
const SOAK = Number(process.env.SOAK) || 250;

const START = TUNING.roundStartTicks;
/** The strongest level there is. */
const TOP = CPU_LEVELS.length;
const BOMB: PlayerInput = { dirs: [], bomb: true };
/** Seat 0 is a human who does only what the test tells them; seat 1 is the CPU under test. */
const VERSUS: SeatKind[] = ['human', 'cpu', 'off', 'off'];
const crates = (w: World): number => w.tiles.reduce((n, t) => n + (t === CRATE ? 1 : 0), 0);

/** A world past its start delay with no crates or pickups. */
function emptyWorld(seats: SeatKind[]): World {
  const w = createWorld(1, seats);
  w.tick = START;
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
    w.hidden[i] = -1;
  }
  return w;
}

function place(w: World, seat: number, tx: number, ty: number): void {
  const p = playerInSeat(w, seat)!;
  p.x = centre(tx);
  p.y = centre(ty);
}

/** One tick: the CPUs decide, `human` (if given) drives seat 0. */
function tick(w: World, cpus: Cpu[], human?: PlayerInput): void {
  const inputs: (PlayerInput | undefined)[] = [human];
  for (const cpu of cpus) inputs[cpu.seat] = cpuInput(w, cpu);
  step(w, inputs);
}

/** A CPU for every CPU seat. `levels` is one level for all of them, or a level per seat. */
function cpusFor(w: World, seed: number, levels: number | number[] = TOP): Cpu[] {
  return w.players.filter((p) => p.cpu).map((p) => createCpu(seed, p.id, typeof levels === 'number' ? levels : levels[p.id]));
}

/** The longest a round can last: the clock running out, and the wait at the end. */
const MAX_ROUND_TICKS = START + TUNING.roundSeconds * TICK_HZ + TUNING.roundEndDelayTicks + 10;

/** The longest a round of capture the flag can last: its clock, sudden death, and the wait at the end. */
const MAX_CTF_TICKS = START + (TUNING.ctfSeconds + TUNING.suddenDeathSeconds) * TICK_HZ + TUNING.roundEndDelayTicks + 10;

interface Options {
  until?: number;
  levels?: number | number[];
  /** Capture the flag, and who is with whom. */
  setup?: RoundSetup;
  /** Runs after every tick. */
  each?: (w: World) => void;
}

/** Play a round to the end, or to `until` ticks. */
function play(seed: number, seats: SeatKind[], { until, levels = TOP, setup, each }: Options = {}): World {
  const w = createWorld(seed, seats, setup);
  until ??= setup?.mode === 'ctf' ? MAX_CTF_TICKS : MAX_ROUND_TICKS;
  const cpus = cpusFor(w, seed, levels);
  while (w.phase !== 'over' && w.tick < until) {
    tick(w, cpus);
    each?.(w);
  }
  return w;
}

/** The rules no round may break, checked after a tick. */
function checkRules(w: World, seed: number): void {
  for (const p of w.players) {
    if (!p.alive) continue;
    // Nobody is ever inside something solid - the flag included.
    assert.equal(w.tiles[idx(tileOf(p.x), tileOf(p.y))], FLOOR, `seed ${seed} tick ${w.tick}: seat ${p.id} in a solid tile`);
    assert.ok(!flagOn(w, tileOf(p.x), tileOf(p.y)), `seed ${seed} tick ${w.tick}: seat ${p.id} on the flag`);
  }
  if (w.tick % 16 !== 0) return;
  // The bomb grid and the bomb counts agree with the bombs there are. A sliding bomb
  // holds two tiles until it is half-way out of the one it is leaving.
  let onGrid = 0;
  for (let i = 0; i < w.bombGrid.length; i++) onGrid += w.bombGrid[i]!;
  const held = w.bombs.reduce((n, b) => n + (b.state === 'ground' ? 1 : 0) + (b.tail >= 0 ? 1 : 0), 0);
  assert.equal(onGrid, held, `seed ${seed} tick ${w.tick}: bomb grid`);
  for (const p of w.players) {
    assert.equal(p.activeBombs, w.bombs.filter((b) => b.owner === p.id).length, `seed ${seed} tick ${w.tick}: seat ${p.id} bomb count`);
  }
}

test('danger map: a bomb marks its cross with the ticks left on its fuse, and a chain brings the next bomb forward', () => {
  const w = emptyWorld(VERSUS);
  const human = w.players[0]!;
  human.maxBombs = 2;
  place(w, 0, 3, 3);
  step(w, [BOMB]);
  for (let i = 0; i < 30; i++) step(w, []);
  place(w, 0, 5, 3); // two tiles along: inside the first bomb's blast
  step(w, [BOMB]);
  place(w, 0, 1, 13);

  const [first, second] = w.bombs as [World['bombs'][0], World['bombs'][0]];
  const danger = dangerMap(w, 1);
  assert.equal(danger[idx(3, 3)], first.fuse);
  assert.equal(danger[idx(3, 5)], first.fuse, 'two tiles down the lane');
  assert.equal(danger[idx(3, 6)], NEVER, 'and no further');
  assert.equal(danger[idx(4, 3)], first.fuse);
  // The second bomb would have had 30 ticks more; the first one's blast sets it off 7 ticks after.
  assert.ok(second.fuse > first.fuse + TUNING.chainDelayTicks);
  assert.equal(danger[idx(5, 3)], first.fuse + TUNING.chainDelayTicks);
  assert.equal(danger[idx(7, 3)], first.fuse + TUNING.chainDelayTicks);
  assert.equal(danger[idx(8, 3)], NEVER);
  assert.equal(danger[idx(9, 9)], NEVER);

  // The weaker levels do not see the chain coming: for them the second bomb has its own
  // fuse (once they have noticed it at all).
  assert.equal(CPU_LEVELS[1]!.chains, false);
  for (let i = 0; i < CPU_LEVELS[1]!.notice; i++) step(w, []);
  const naive = dangerMap(w, 1, 2);
  assert.equal(naive[idx(3, 3)], first.fuse);
  assert.equal(naive[idx(7, 3)], second.fuse);
});

test('danger map: the first blast to reach a strong crate leaves it standing, so a later one does not get through', () => {
  // Bomb A's blast reaches the crate at (5,3) from the left; bomb B's, 50 ticks later, from
  // above. An ordinary crate is gone by then and B's blast goes on into its tile; a strong
  // one has only lost its iron to A, and stops B.
  for (const strong of [false, true]) {
    const w = emptyWorld(VERSUS);
    w.tiles[idx(5, 3)] = CRATE;
    w.armour[idx(5, 3)] = strong ? 1 : 0;
    w.players[0]!.maxBombs = 2;
    place(w, 0, 3, 3);
    step(w, [BOMB]);
    for (let i = 0; i < 50; i++) step(w, []);
    place(w, 0, 5, 1);
    step(w, [BOMB]);
    place(w, 0, 1, 13);
    const later = w.bombs[1]!;
    assert.ok(later.fuse > w.bombs[0]!.fuse + TUNING.crateBurnTicks);
    const danger = dangerMap(w, 1);
    assert.equal(danger[idx(5, 2)], later.fuse);
    assert.equal(danger[idx(5, 3)], strong ? NEVER : later.fuse, strong ? 'strong crate' : 'ordinary crate');
  }
});

test('levels: a weaker CPU takes a while to notice a bomb somebody else has laid', () => {
  const w = emptyWorld(VERSUS);
  place(w, 0, 3, 3);
  step(w, [BOMB]);
  place(w, 0, 1, 13);
  const notice = CPU_LEVELS[0]!.notice;
  assert.ok(notice > CPU_LEVELS[1]!.notice && CPU_LEVELS[1]!.notice > CPU_LEVELS[2]!.notice);
  assert.equal(CPU_LEVELS[TOP - 1]!.notice, 0);
  for (let i = 0; i < notice - 2; i++) step(w, []);
  assert.equal(dangerMap(w, 1, 1)[idx(3, 3)], NEVER, 'level 1 has not seen it yet');
  assert.equal(dangerMap(w, 1, TOP)[idx(3, 3)], w.bombs[0]!.fuse, 'the top level saw it at once');
  step(w, []);
  step(w, []);
  assert.equal(dangerMap(w, 1, 1)[idx(3, 3)], w.bombs[0]!.fuse, 'now it has');
  // Its own bombs it always knows about.
  place(w, 1, 9, 9);
  step(w, [undefined, BOMB]);
  assert.equal(dangerMap(w, 1, 1)[idx(9, 9)], w.bombs[1]!.fuse);
});

test('flee: a CPU caught in a bomb\'s cross walks out of it before it goes off', () => {
  const w = emptyWorld(VERSUS);
  const cpus = cpusFor(w, 1);
  place(w, 1, 5, 3);
  place(w, 0, 3, 3);
  tick(w, cpus, BOMB);
  place(w, 0, 1, 13);
  const cpu = w.players[1]!;
  let blasts = 0;
  for (let i = 0; i < TUNING.bombFuseTicks + TUNING.flameTicks; i++) {
    tick(w, cpus);
    if (w.events.some((e) => e.type === 'explosion' && e.tx === 3 && e.ty === 3)) blasts++;
  }
  assert.equal(blasts, 1);
  assert.ok(cpu.alive);
});

/** A bomb with a one-tile blast under the CPU of seat 1 at (5,5), `fuse` ticks from going off; the human who laid it is sent to a far corner. */
function bombUnderCpu(w: World, cpus: Cpu[], fuse: number): void {
  const human = w.players[0]!;
  human.range = 1;
  place(w, 1, 5, 5);
  place(w, 0, 5, 5);
  tick(w, cpus, BOMB);
  w.bombs[0]!.fuse = fuse;
  place(w, 0, 1, 13);
}

test('flop: with no time left to walk clear of a bomb, a CPU dives clear of it', () => {
  // A tile and a half to walk is 24 ticks; the bomb goes off in 22. Every level knows this one.
  for (let level = 1; level <= TOP; level++) {
    const w = emptyWorld(VERSUS);
    const cpus = cpusFor(w, 1, level);
    const cpu = w.players[1]!;
    // The weaker levels take a moment to notice a bomb that is not theirs: as if it had lain there a while.
    bombUnderCpu(w, cpus, 22);
    w.bombs[0]!.age = 100;
    const seen: string[] = [];
    let presses = 0;
    for (let i = 0; i < 22 + TUNING.flameTicks + TUNING.flopDownTicks; i++) {
      const input = cpuInput(w, cpus[0]!);
      if (input.stop) presses++;
      step(w, [undefined, input]);
      for (const e of w.events) if (e.type === 'dive' || e.type === 'flop' || e.type === 'explosion' || e.type === 'death') seen.push(e.type);
    }
    assert.deepEqual(seen, ['dive', 'flop', 'explosion'], `level ${level}`);
    assert.equal(presses, 2, 'the fourth button twice, like anybody');
    assert.ok(cpu.alive, `level ${level}: clear of the blast`);
    assert.ok(Math.abs(tileOf(cpu.x) - 5) + Math.abs(tileOf(cpu.y) - 5) >= 2, 'two tiles from where the bomb was');
    // On its feet again, and back to work.
    assert.ok(!isFlopping(cpu));
    const from = [cpu.x, cpu.y].join();
    for (let i = 0; i < 300; i++) tick(w, cpus);
    assert.ok(cpu.alive);
    assert.notEqual([cpu.x, cpu.y].join(), from, `level ${level}: it carries on`);
  }
});

test('flop: a CPU that can walk out walks, and it does not dive with somebody ahead of it', () => {
  // The same bomb with its whole fuse: plenty of time, no flop.
  const w = emptyWorld(VERSUS);
  const cpus = cpusFor(w, 1);
  bombUnderCpu(w, cpus, TUNING.bombFuseTicks);
  let dives = 0;
  for (let i = 0; i < TUNING.bombFuseTicks + TUNING.flameTicks; i++) {
    tick(w, cpus);
    if (w.events.some((e) => e.type === 'dive')) dives++;
  }
  assert.equal(dives, 0);
  assert.ok(w.players[1]!.alive);

  // No time, a crate on one side and somebody standing two tiles off on each of the others:
  // nowhere to dive without landing on them, so it does not.
  const v = emptyWorld(['human', 'cpu', 'human', 'human']);
  const crowd = cpusFor(v, 1);
  bombUnderCpu(v, crowd, 22);
  v.tiles[idx(5, 4)] = CRATE;
  place(v, 0, 7, 5);
  place(v, 2, 3, 5);
  place(v, 3, 5, 7);
  const seen: string[] = [];
  for (let i = 0; i < 22 + TUNING.flameTicks; i++) {
    tick(v, crowd);
    for (const e of v.events) if (e.type === 'dive' || e.type === 'tackle') seen.push(e.type);
  }
  assert.deepEqual(seen, []);
  assert.ok([0, 2, 3].every((seat) => !isFlopping(playerInSeat(v, seat)!)));
});

test('flop: a CPU that has been landed on lies there, and gets up and carries on', () => {
  const w = emptyWorld(VERSUS);
  const cpus = cpusFor(w, 1);
  const human = w.players[0]!;
  const cpu = w.players[1]!;
  place(w, 1, 5, 5);
  place(w, 0, 7, 5);
  human.facing = LEFT;
  const stop: PlayerInput = { dirs: [], bomb: false, stop: true };
  // Keep the CPU where it is until it is landed on (it has nothing to do but come for the human).
  step(w, [stop]);
  step(w, [stop]);
  let landedOn = false;
  for (let i = 0; i < TUNING.flopDiveTicks && !landedOn; i++) {
    step(w, []);
    landedOn = w.events.some((e) => e.type === 'tackle' && e.victim === 1);
  }
  assert.ok(landedOn);
  const at = [cpu.x, cpu.y].join();
  for (let i = 0; i < TUNING.flopDownTicks; i++) {
    const input = cpuInput(w, cpus[0]!);
    assert.deepEqual(input.dirs, [], 'nothing to press lying down');
    assert.ok(!input.bomb && !input.stop);
    step(w, [undefined, input]);
    assert.equal([cpu.x, cpu.y].join(), at);
  }
  assert.ok(!isFlopping(cpu));
  for (let i = 0; i < 200; i++) tick(w, cpus);
  assert.notEqual([cpu.x, cpu.y].join(), at, 'up and about');
});

/**
 * The CPU of seat 1 at (3,5) with the Mitt, facing `facing`; the human of seat 0 on the
 * next tile, (4,5); and a bomb of the human's at (5,3) going off in `fuse` ticks, its blast
 * reaching (5,5) - the tile a punch would knock the human on to - but not (4,5).
 */
function punchSetUp(level: number, fuse: number, facing: Dir, seats: SeatKind[] = VERSUS, setup?: RoundSetup): { w: World; cpus: Cpu[] } {
  const w = createWorld(1, seats, setup);
  w.tick = START;
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
    w.hidden[i] = -1;
  }
  const cpus = cpusFor(w, 1, level);
  const human = w.players[0]!;
  place(w, 0, 5, 3);
  tick(w, [], BOMB);
  w.bombs[0]!.fuse = fuse;
  w.bombs[0]!.age = 100; // noticed by every level
  place(w, 0, 4, 5);
  human.range = 2;
  place(w, 1, 3, 5);
  const cpu = w.players[1]!;
  cpu.pickups.mitt = 1;
  cpu.facing = facing;
  return { w, cpus };
}

/** Play until the bomb has gone off and its blast is over: what the human did is nothing. */
function punchPlay(w: World, cpus: Cpu[], fuse: number): string[] {
  const seen: string[] = [];
  for (let i = 0; i < fuse + TUNING.flameTicks; i++) {
    tick(w, cpus);
    for (const e of w.events) if (e.type === 'punched' || e.type === 'death') seen.push(`${e.type} ${'victim' in e ? e.victim : e.player}`);
  }
  return seen;
}

test('the Mitt: a strong CPU punches a rival on the next tile into a blast that is coming', () => {
  for (const level of [3, 4]) {
    for (const facing of [RIGHT, UP, LEFT] as const) {
      const { w, cpus } = punchSetUp(level, 30, facing);
      assert.deepEqual(punchPlay(w, cpus, 30), ['punched 0', 'death 0'], `level ${level}, facing ${facing}`);
      assert.ok(w.players[1]!.alive, 'and stays clear itself');
    }
  }
});

test('the Mitt: a weaker CPU does not punch players; nor does any, with no blast coming, or at a team-mate', () => {
  for (const level of [1, 2]) {
    const { w, cpus } = punchSetUp(level, 30, RIGHT);
    assert.deepEqual(punchPlay(w, cpus, 30), [], `level ${level}`);
  }
  // A blast that stops a tile short of where the human would be knocked.
  const { w, cpus } = punchSetUp(TOP, 30, RIGHT);
  w.bombs[0]!.range = 1;
  assert.deepEqual(punchPlay(w, cpus, 30), []);
  // One that is over before the human would get there.
  const late = punchSetUp(TOP, 30, RIGHT);
  late.w.flameTtl[idx(5, 5)] = 3;
  late.w.bombs.length = 0;
  late.w.bombGrid.fill(0);
  late.w.players[0]!.activeBombs = 0;
  assert.deepEqual(punchPlay(late.w, late.cpus, 30), []);
  // A team-mate (a CPU that is told to do nothing by being the human of the set-up).
  const team = punchSetUp(TOP, 30, RIGHT, VERSUS, { teams: [0, 0, 1, 1] });
  assert.deepEqual(punchPlay(team.w, team.cpus, 30), []);
});

test('jinx football: a CPU gets off the tile a jinx in the air is coming down on', () => {
  for (let level = 1; level <= TOP; level++) {
    const w = emptyWorld(VERSUS);
    const cpus = cpusFor(w, 1, level);
    w.items[idx(5, 5)] = JINX;
    // The human's bomb sends the jinx two tiles on, to where the CPU stands.
    place(w, 0, 3, 5);
    w.players[0]!.range = 4;
    tick(w, cpus, BOMB);
    w.bombs[0]!.fuse = 2;
    w.bombs[0]!.age = 100;
    place(w, 0, 1, 13);
    place(w, 1, 7, 5);
    const cpu = w.players[1]!;
    // With nothing else to do it would stand where it is.
    cpus[0]!.idleUntil = 10_000;
    let flew = false;
    for (let i = 0; i < 2 + TUNING.jinxJumpTicks + 2 * TUNING.jinxBounceTicks; i++) {
      tick(w, cpus);
      flew ||= w.events.some((e) => e.type === 'jinxJump');
    }
    assert.ok(flew, `level ${level}: the jinx flew`);
    assert.equal(cpu.jinx, null, `level ${level}: not caught`);
    assert.ok(cpu.alive);
  }
});

test('jinx football: a strong CPU blasts a jinx in line with a rival on to them', () => {
  let jinxed = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const w = createWorld(seed, VERSUS);
    w.tick = START;
    for (let i = 0; i < w.tiles.length; i++) {
      if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
      w.hidden[i] = -1;
    }
    const cpus = cpusFor(w, seed);
    // The human stands still at (9,5); a jinx lies two tiles short of them, the CPU two short of that.
    place(w, 0, 9, 5);
    w.items[idx(7, 5)] = JINX;
    place(w, 1, 5, 5);
    for (let i = 0; i < 300 && w.players[0]!.jinx === null && w.players[0]!.alive; i++) tick(w, cpus);
    if (w.players[0]!.jinx !== null) jinxed++;
  }
  assert.ok(jinxed >= 8, `the human jinxed in ${jinxed} rounds of 10`);
});

test('a CPU does not lay a bomb it cannot get away from', () => {
  const w = emptyWorld(VERSUS);
  const cpus = cpusFor(w, 1);
  // Boxed into its corner by crates: a bomb would burn two of them, with nowhere to go.
  const cpu = w.players[1]!;
  const tx = tileOf(cpu.x);
  const ty = tileOf(cpu.y);
  w.tiles[idx(tx - 1, ty)] = CRATE;
  w.tiles[idx(tx, ty - 1)] = CRATE;
  place(w, 0, 1, 1);
  for (let i = 0; i < 600; i++) {
    tick(w, cpus);
    assert.equal(w.bombs.length, 0);
  }
  assert.ok(cpu.alive);

  // Given one more tile and a corner to hide round, it gets to work.
  w.tiles[idx(tx - 1, ty)] = FLOOR;
  w.tiles[idx(tx - 2, ty)] = CRATE;
  w.tiles[idx(tx, ty - 1)] = FLOOR;
  w.tiles[idx(tx, ty - 2)] = CRATE;
  let laid = 0;
  for (let i = 0; i < 600; i++) {
    tick(w, cpus);
    if (w.events.some((e) => e.type === 'bombPlaced')) laid++;
  }
  assert.ok(laid > 0);
  assert.ok(cpu.alive);
  assert.equal(w.tiles[idx(tx - 2, ty)], FLOOR, 'the crate is gone');
});

test('hunting: a CPU lays the bomb that leaves a rival nowhere to go', () => {
  const w = emptyWorld(VERSUS);
  const cpus = cpusFor(w, 1);
  // The human stands at the end of a blind alley: the top-left corner, shut in from below.
  w.tiles[idx(1, 2)] = CRATE;
  place(w, 0, 1, 1);
  place(w, 1, 3, 1);
  let laidAt = -1;
  for (let i = 0; i < 400 && w.players[0]!.alive; i++) {
    tick(w, cpus);
    if (laidAt < 0 && w.events.some((e) => e.type === 'bombPlaced')) laidAt = i;
  }
  assert.ok(laidAt >= 0 && laidAt < 30, 'at once, not after wandering about');
  assert.equal(w.players[0]!.alive, false);
  assert.ok(w.players[1]!.alive);
});

test('farming: left alone, a CPU of any level clears crates and collects pickups without knocking itself out', (t) => {
  const rounds = 40;
  const cleared: number[] = [];
  for (let level = 1; level <= TOP; level++) {
    let burned = 0;
    let collected = 0;
    const out: number[] = [];
    for (let seed = 1; seed <= rounds; seed++) {
      const before = crates(createWorld(seed));
      // Forty seconds against a human who never moves, in the far corner.
      const w = play(seed, ['cpu', 'human', 'off', 'off'], { until: START + 40 * TICK_HZ, levels: level });
      const cpu = w.players[0]!;
      if (!cpu.alive) out.push(seed);
      burned += before - crates(w);
      collected += Object.values(cpu.pickups).reduce((a, b) => a + b, 0);
    }
    t.diagnostic(`level ${level}: ${(burned / rounds).toFixed(1)} crates and ${(collected / rounds).toFixed(1)} pickups in 40 s; knocked out in seeds [${out.join(' ')}]`);
    // A jinx that makes it drop bombs as it walks can still be the end of it, now and then.
    assert.ok(out.length <= 2, `level ${level}: knocked out by its own bombs in seeds ${out.join(' ')}`);
    assert.ok(burned / rounds > 8, `level ${level}: only ${(burned / rounds).toFixed(1)} crates a round`);
    assert.ok(collected / rounds > 1, `level ${level}: only ${(collected / rounds).toFixed(1)} pickups a round`);
    cleared.push(burned);
  }
  assert.ok(cleared[TOP - 1]! > cleared[0]! * 1.5, 'the top level gets through far more than level 1');
});

test('hunting: with no crates in the way, a top-level CPU finds and knocks out a rival who stands still', () => {
  const rounds = 30;
  let won = 0;
  for (let seed = 1; seed <= rounds; seed++) {
    const w = emptyWorld(VERSUS);
    const cpus = cpusFor(w, seed);
    // Thirty seconds: long before the closing arena could do the job for it.
    for (let i = 0; i < 30 * TICK_HZ && w.players[0]!.alive; i++) tick(w, cpus);
    if (!w.players[0]!.alive && w.players[1]!.alive) won++;
  }
  assert.ok(won >= rounds * 0.9, `knocked the rival out in ${won} of ${rounds}`);
});

test('levels: the default is 2, and in a duel the stronger level wins more often', (t) => {
  assert.equal(CPU_LEVEL_DEFAULT, 2);
  assert.equal(TOP, 4, 'level 5 is a place kept for a stronger CPU still to come');
  assert.equal(createCpu(1, 0).level, CPU_LEVEL_DEFAULT);
  const rounds = 60;
  for (const [strong, weak] of [[4, 1], [4, 2], [3, 1], [2, 1]] as const) {
    let stronger = 0;
    let weaker = 0;
    for (let seed = 1; seed <= rounds; seed++) {
      // Swap corners half-way, so that the corner is not what decides it.
      const strongSeat = seed % 2;
      const levels = strongSeat === 0 ? [strong, weak] : [weak, strong];
      const w = play(seed, ['cpu', 'cpu', 'off', 'off'], { levels });
      if (w.result!.winner === strongSeat) stronger++;
      else if (w.result!.winner !== null) weaker++;
    }
    t.diagnostic(`level ${strong} against level ${weak}: ${stronger} to ${weaker}, ${rounds - stronger - weaker} drawn`);
    assert.ok(stronger > weaker * 1.5, `level ${strong} against level ${weak}: ${stronger} to ${weaker}`);
  }
});

test('the same seed plays out the same way', () => {
  const seats: SeatKind[] = ['cpu', 'cpu', 'cpu', 'cpu'];
  const endings = new Set<string>();
  for (const setup of [undefined, { mode: 'ctf', teams: [0, 1, 0, 1] }] as (RoundSetup | undefined)[]) {
    for (const seed of [3, 4, 5]) {
      const a = play(seed, seats, { levels: [1, 2, 3, 4], setup });
      const b = play(seed, seats, { levels: [1, 2, 3, 4], setup });
      assert.equal(a.tick, b.tick);
      assert.deepEqual(a.result, b.result);
      assert.deepEqual(a.tiles, b.tiles);
      const where = (w: World): unknown => [w.players.map((p) => [p.x, p.y, p.alive]), w.flag && [w.flag.tx, w.flag.ty, w.flag.state]];
      assert.deepEqual(where(a), where(b));
      endings.add(JSON.stringify([a.tick, where(a)]));
    }
  }
  assert.equal(endings.size, 6, 'and different seeds differently');
});

test('capture the flag: a CPU sends the flag towards its own corner, not away from it', () => {
  // Seat 1's team has the bottom-right corner. The flag is in the middle; no crates.
  let towards = 0;
  let away = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const w = createWorld(seed, ['human', 'cpu', 'off', 'off'], { mode: 'ctf' });
    w.tick = START;
    for (let i = 0; i < w.tiles.length; i++) {
      if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
      w.hidden[i] = -1;
      w.armour[i] = 0;
    }
    const cpus = cpusFor(w, seed);
    const home = w.homes[1]!;
    const far = (): number => Math.abs(w.flag!.tx - (home % 17)) + Math.abs(w.flag!.ty - Math.floor(home / 17));
    const before = far();
    // Until the flag has come down from its first jump (or half a minute has gone).
    let jumped = false;
    for (let i = 0; i < 30 * TICK_HZ && w.phase === 'playing'; i++) {
      tick(w, cpus);
      if (w.events.some((e) => e.type === 'flagJump')) jumped = true;
      if (jumped && w.flag!.state !== 'air') break;
    }
    if (far() < before || w.scored === 1) towards++;
    else if (far() > before) away++;
  }
  assert.ok(towards >= 16, `towards its corner in ${towards} of 20 rounds, away in ${away}`);
  assert.equal(away, 0);
});

test('capture the flag: CPU rounds all end, break no rule, and mostly end with a capture', (t) => {
  const seats: SeatKind[] = ['cpu', 'cpu', 'cpu', 'cpu'];
  const rounds = 60;
  for (const [what, teams] of [['four alone', [0, 1, 2, 3]], ['two against two', [0, 1, 0, 1]]] as const) {
    let captures = 0;
    let lastStanding = 0;
    let draws = 0;
    const wins = new Map<number, number>();
    for (let seed = 1; seed <= rounds; seed++) {
      const w = play(seed, seats, { setup: { mode: 'ctf', teams }, each: (w) => checkRules(w, seed) });
      assert.equal(w.phase, 'over', `${what}, seed ${seed}: still going at tick ${w.tick}`);
      const winner = w.result!.winner;
      if (w.scored >= 0) captures++;
      else if (winner !== null) lastStanding++;
      else draws++;
      if (winner !== null) wins.set(winner, (wins.get(winner) ?? 0) + 1);
    }
    t.diagnostic(`${what}: ${captures} captures, ${lastStanding} by last team standing, ${draws} drawn; by team ${JSON.stringify([...wins])}`);
    // Mostly: more than half. About two rounds in three of two against two end in a capture
    // (measured over 480: 66 % with a chain of 5, 67.5 % with one of 4), but 60 rounds at a
    // time gave anything from 35 to 47, so a bar at 36 fell to whichever seeds came first.
    assert.ok(captures > rounds * 0.5, `${what}: only ${captures} captures`);
    assert.ok(draws < rounds * 0.1, `${what}: ${draws} draws`);
    for (const n of wins.values()) assert.ok(n < rounds * 0.75, `${what}: one team takes nearly everything`);
  }
});

test('cuff mode: chained CPUs play whole rounds, and team-mates never get further apart than the chain is long', (t) => {
  const seats: SeatKind[] = ['cpu', 'cpu', 'cpu', 'cpu'];
  // The usual chain, then the shortest and the longest the mutators page offers. On a
  // 1-tile chain the CPUs get nowhere together - each takes the chain for a wall and
  // neither follows the other - so there the rounds only have to end and keep the rules:
  // in capture the flag every one of them is drawn. From 2 tiles up they play as usual.
  for (const [cuffReach, rounds] of [[TUNING.cuffReach, 30], [CHAIN_LENGTH_MIN, 10], [CHAIN_LENGTH_MAX, 10]] as const) {
    for (const mode of ['battle', 'ctf'] as const) {
      const what = `${mode} in cuff mode, a chain of ${cuffReach}`;
      let decided = 0;
      for (let seed = 1; seed <= rounds; seed++) {
        let respawned = false;
        const w = play(seed, seats, {
          setup: { mode, teams: [0, 1, 0, 1], cuffMode: true, cuffReach },
          each: (w) => {
            checkRules(w, seed);
            if (w.events.some((e) => e.type === 'respawn')) respawned = true;
            if (respawned) return; // one back near the corner may start further off, and only come closer
            // Cuffs from a pickup may close on two far apart: only the team chains count here.
            for (const c of w.cuffs) {
              if (c.ticks >= 0) continue;
              const a = playerInSeat(w, c.a)!;
              const b = playerInSeat(w, c.b)!;
              if (!a.alive || !b.alive) continue;
              const gap = Math.max(Math.abs(tileOf(a.x) - tileOf(b.x)), Math.abs(tileOf(a.y) - tileOf(b.y)));
              assert.ok(gap <= cuffReach, `${what}, seed ${seed} tick ${w.tick}: seats ${c.a} and ${c.b} ${gap} tiles apart`);
            }
          },
        });
        assert.equal(w.cuffReach, cuffReach);
        assert.equal(w.phase, 'over', `${what}, seed ${seed}: still going at tick ${w.tick}`);
        if (w.result!.winner !== null) decided++;
      }
      t.diagnostic(`${what}: ${decided} of ${rounds} rounds decided`);
      if (cuffReach > CHAIN_LENGTH_MIN) assert.ok(decided > rounds / 2, `${what}: only ${decided} rounds decided`);
    }
  }
});

test('stop the music: CPU rounds all end and break no rule, and the CPUs get to the cushions', (t) => {
  const seats: SeatKind[] = ['cpu', 'cpu', 'cpu', 'cpu'];
  const rounds = 40;
  for (const level of [2, TOP]) {
    let stops = 0;
    let cushions = 0;
    let taken = 0;
    let blocked = 0;
    let draws = 0;
    const wins = [0, 0, 0, 0];
    for (let seed = 1; seed <= rounds; seed++) {
      const w = play(seed, seats, {
        levels: level,
        setup: { hurry: 'music' },
        each: (w) => {
          checkRules(w, seed);
          // Somebody else's cushion is as solid as a crate.
          for (const c of w.cushions) {
            for (const p of w.players) {
              if (p.alive && c.holder >= 0 && c.holder !== p.id && idx(tileOf(p.x), tileOf(p.y)) === c.tile) {
                assert.fail(`seed ${seed} tick ${w.tick}: seat ${p.id} on seat ${c.holder}'s cushion`);
              }
            }
          }
          if (w.events.some((e) => e.type === 'musicStop')) {
            stops++;
            cushions += w.cushions.length;
          }
          // The tick before the blocks drop: who sits.
          if (w.sitTicks === 1) taken += w.cushions.filter((c) => c.holder >= 0).length;
          if (w.events.some((e) => e.type === 'kick') && w.cushions.length > 0) blocked++;
        },
      });
      assert.equal(w.phase, 'over', `level ${level} seed ${seed}: still going at tick ${w.tick}`);
      assert.equal(w.closeNext, 0, 'nothing closes in');
      if (w.result!.winner === null) draws++;
      else wins[w.result!.winner]!++;
    }
    t.diagnostic(`level ${level}: ${stops} stops in ${rounds} rounds, ${taken} of ${cushions} cushions sat on at the drop, wins ${wins.join(' ')}, ${draws} draws`);
    assert.ok(stops > rounds / 2, `level ${level}: the music stopped only ${stops} times`);
    assert.ok(taken >= cushions * 0.8, `level ${level}: only ${taken} of ${cushions} cushions sat on`);
  }
});

test('powder keg: an unlit bomb goes off, for a CPU, when the bombs are due to be lit and a fuse after that', () => {
  const w = createWorld(1, VERSUS, { mode: 'keg' });
  w.tick = START;
  for (let i = 0; i < w.tiles.length; i++) if (w.tiles[i] === CRATE) w.tiles[i] = FLOOR;
  place(w, 0, 5, 5);
  place(w, 1, 13, 9);
  for (let n = 0; n < 100; n++) step(w, []);
  step(w, [BOMB]);
  assert.ok(w.bombs[0]!.unlit);
  const danger = dangerMap(w, 1);
  assert.equal(danger[idx(5, 5)], ticksToLight(w) + TUNING.kegFuseTicks);
  assert.equal(danger[idx(7, 5)], ticksToLight(w) + TUNING.kegFuseTicks);
});

test('powder keg: CPU rounds all end and break no rule; the CPUs lay their bombs in BUILD and get themselves no more often than in a battle', (t) => {
  const seats: SeatKind[] = ['cpu', 'cpu', 'cpu', 'cpu'];
  const rounds = 40;
  let laid = 0;
  let outs = 0;
  let ownOuts = 0;
  let draws = 0;
  let seconds = 0;
  const wins = [0, 0, 0, 0];
  for (let seed = 1; seed <= rounds; seed++) {
    const w = play(seed, seats, {
      setup: { mode: 'keg' },
      each: (w) => {
        checkRules(w, seed);
        for (const e of w.events) {
          if (e.type === 'bombPlaced') {
            laid++;
            assert.ok(w.bombs.some((b) => b.tx === e.tx && b.ty === e.ty && b.unlit), `seed ${seed} tick ${w.tick}: a bomb laid lit`);
          }
          if (e.type === 'death') {
            outs++;
            if (e.by === e.player) ownOuts++;
          }
        }
      },
    });
    assert.equal(w.phase, 'over', `seed ${seed}: still going at tick ${w.tick}`);
    if (w.result!.winner === null) draws++;
    else wins[w.result!.winner]!++;
    seconds += w.tick / TICK_HZ;
  }
  t.diagnostic(`${laid} bombs laid in ${rounds} rounds, ${outs} knock-outs of which ${ownOuts} by their own blast, wins ${wins.join(' ')}, ${draws} draws, ${(seconds / rounds).toFixed(0)} s a round`);
  assert.ok(laid > rounds * 20, `only ${laid} bombs laid`);
  // About a third, as in a battle (where the same CPUs, 40 rounds, got themselves 43 times in 123).
  assert.ok(ownOuts < outs * 0.4, `${ownOuts} of ${outs} knock-outs by a CPU's own blast`);
});

test('every level plays whole rounds without breaking a rule', (t) => {
  const seats: SeatKind[] = ['cpu', 'cpu', 'cpu', 'cpu'];
  const rounds = 40;
  for (let level = 1; level < TOP; level++) {
    let draws = 0;
    for (let seed = 1; seed <= rounds; seed++) {
      const w = play(seed, seats, { levels: level, each: (w) => checkRules(w, seed) });
      assert.equal(w.phase, 'over', `level ${level} seed ${seed}: still going at tick ${w.tick}`);
      if (w.result!.winner === null) draws++;
    }
    t.diagnostic(`level ${level}: ${draws} of ${rounds} rounds drawn`);
  }
});

test(`soak: ${SOAK} rounds of four top-level CPUs all end, break no rule, and mostly have a winner`, (t) => {
  const seats: SeatKind[] = ['cpu', 'cpu', 'cpu', 'cpu'];
  const wins = [0, 0, 0, 0];
  let draws = 0;
  let seconds = 0;
  let early = 0;
  let timeUps = 0;
  let flops = 0;
  let flopsLost = 0;
  let flopsInto = 0;
  let punches = 0;
  let punchesHome = 0;
  let jinxJumps = 0;
  let jinxCatches = 0;
  for (let seed = 1; seed <= SOAK; seed++) {
    let firstOut = -1;
    // By seat: the tick until which a flop is under way (the dive, and the lying down).
    const flopUntil = [0, 0, 0, 0];
    // By seat: until when a knock-out counts as the work of a punch (the knock, the stars, a moment more).
    const punchedUntil = [0, 0, 0, 0];
    // The tiles jinxes in the air come down on in the coming tick.
    let landing: number[] = [];
    const w = play(seed, seats, {
      each: (w) => {
        checkRules(w, seed);
        if (firstOut < 0 && w.events.some((e) => e.type === 'death')) firstOut = w.tick;
        if (w.events.some((e) => e.type === 'timeUp')) timeUps++;
        for (const e of w.events) {
          // Nobody was ahead when it made up its mind; somebody may walk into the way after that.
          if (e.type === 'tackle') flopsInto++;
          if (e.type === 'punched') {
            punches++;
            punchedUntil[e.victim] = w.tick + CPU.punchWithin;
          }
          if (e.type === 'death' && w.tick <= punchedUntil[e.player]!) punchesHome++;
          if (e.type === 'jinxJump') jinxJumps++;
          // Caught from the air: collected where a jinx was coming down this tick.
          if (e.type === 'pickup' && e.kind === 'jinx' && landing.includes(idx(e.tx, e.ty))) jinxCatches++;
          if (e.type === 'dive') {
            flops++;
            flopUntil[e.player] = w.tick + TUNING.flopDiveTicks + TUNING.flopDownTicks;
          } else if (e.type === 'death' && w.tick <= flopUntil[e.player]!) {
            flopsLost++;
          }
        }
        landing = w.jinxes.filter((j) => j.airTicks + 1 >= j.airTotal).map((j) => idx(j.tx, j.ty));
      },
    });
    assert.equal(w.phase, 'over', `seed ${seed}: still going at tick ${w.tick}`);
    if (w.result!.winner === null) draws++;
    else wins[w.result!.winner]!++;
    seconds += w.tick / TICK_HZ;
    if (firstOut >= 0 && firstOut < START + 10 * TICK_HZ) early++;
  }
  t.diagnostic(
    `wins by seat ${wins.join(' ')}, draws ${draws} (${timeUps} by time up), ${(seconds / SOAK).toFixed(0)} s a round, someone out in the first 10 s in ${early} rounds`,
  );
  t.diagnostic(`${flops} flops: ${flopsLost} knocked out before getting up again, ${flopsInto} into somebody who walked into the way`);
  t.diagnostic(`${punches} players punched, ${punchesHome} of them knocked out before they were up and away`);
  t.diagnostic(`${jinxJumps} jinxes sent flying by a blast, ${jinxCatches} caught by somebody as they came down`);
  assert.ok(flopsInto <= flops / 10, `${flopsInto} of ${flops} flops landed on somebody`);
  assert.ok(draws < SOAK * 0.4, `${draws} draws`);
  for (const n of wins) assert.ok(n > SOAK * 0.1 && n < SOAK * 0.35, `no corner is favoured: ${wins.join(' ')}`);
  assert.ok(early < SOAK * 0.05, `${early} rounds with a knock-out in the first ten seconds`);
});
