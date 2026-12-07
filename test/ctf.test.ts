import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COLS, POWERUPS, ROWS, TICK_HZ, TUNING } from '../src/config.ts';
import type { PowerupKind } from '../src/config.ts';
import { CRATE, DOWN, FLOOR, LEFT, NO_INPUT, RIGHT, UP, WALL, centre, createWorld, flagOn, idx, maskBit, step, tileOf } from '../src/sim/world.ts';
import type { Dir, GameEvent, PlayerInput, SeatKind, World } from '../src/sim/world.ts';

const S = TUNING.baseSpeed;
const MID_X = (COLS - 1) / 2;
const MID_Y = (ROWS - 1) / 2;
const DUEL: SeatKind[] = ['human', 'human', 'off', 'off'];
const THREE: SeatKind[] = ['human', 'human', 'human', 'off'];
const FOUR: SeatKind[] = ['human', 'human', 'human', 'human'];
const JUMP = TUNING.flagJumpTicks;
const BOUNCE = TUNING.flagBounceTicks;
/** A capture-the-flag arena in which every crate is a strong one (about one in 2000 is). */
const ALL_STRONG_SEED = 457;

const hold = (...dirs: Dir[]): PlayerInput => ({ dirs, bomb: false });
const BOMB: PlayerInput = { dirs: [], bomb: true };
const PUNCH: PlayerInput = { dirs: [], bomb: false, punch: true };
const item = (kind: PowerupKind): number => POWERUPS.indexOf(kind);

/** Is this tile wall in every arena: the outer wall, or a pillar where column and row are both even? */
const ownWall = (i: number): boolean => {
  const tx = i % COLS;
  const ty = Math.floor(i / COLS);
  return tx === 0 || ty === 0 || tx === COLS - 1 || ty === ROWS - 1 || (tx % 2 === 0 && ty % 2 === 0);
};

/** A capture-the-flag world past its start delay, with the crates (strong ones too), the extra pillars and the pickups removed. */
function ctfWorld(seats: SeatKind[] = DUEL, teams?: number[], cuffMode = false): World {
  const w = createWorld(1, seats, { mode: 'ctf', teams, cuffMode });
  w.tick = TUNING.roundStartTicks;
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] === CRATE || (w.tiles[i] === WALL && !ownWall(i))) w.tiles[i] = FLOOR;
    w.hidden[i] = -1;
    w.armour[i] = 0;
  }
  return w;
}

/** Step with one input per seat (missing ones stand still), collecting the events. */
function run(w: World, ticks: number, ...inputs: (PlayerInput | undefined)[]): GameEvent[] {
  const seen: GameEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    step(w, inputs);
    seen.push(...w.events);
  }
  return seen;
}

function runUntil(w: World, input: PlayerInput, done: () => boolean, limit = 600): void {
  for (let n = 0; n < limit; n++) {
    if (done()) return;
    step(w, [input]);
  }
  assert.fail('condition not reached');
}

function place(w: World, tx: number, ty: number, player = 0): void {
  const p = w.players[player]!;
  p.x = centre(tx);
  p.y = centre(ty);
}

/** Stand the flag on another tile. */
function moveFlag(w: World, tx: number, ty: number): void {
  const f = w.flag!;
  f.tx = tx;
  f.ty = ty;
  f.x = f.prevX = centre(tx);
  f.y = f.prevY = centre(ty);
}

/** Player one lays a bomb on a tile and is whisked out of the way. Returns the tick it goes off. */
function bombAt(w: World, tx: number, ty: number, player = 0): number {
  place(w, tx, ty, player);
  const inputs: (PlayerInput | undefined)[] = [];
  inputs[w.players[player]!.id] = BOMB;
  step(w, inputs);
  place(w, 11, 11, player);
  return w.tick + TUNING.bombFuseTicks;
}

const flagTile = (w: World): [number, number, string] => [w.flag!.tx, w.flag!.ty, w.flag!.state];

test('ctf: the flag stands on the middle tile, which is always clear; a battle has no flag', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const w = createWorld(seed, FOUR, { mode: 'ctf' });
    assert.equal(w.tiles[idx(MID_X, MID_Y)], FLOOR, `seed ${seed}`);
    assert.deepEqual(flagTile(w), [MID_X, MID_Y, 'ground']);
    assert.ok(flagOn(w, MID_X, MID_Y));
  }
  assert.equal(TUNING.ctfSeconds * TICK_HZ, createWorld(1, FOUR, { mode: 'ctf' }).clock);
  assert.equal(createWorld(1, FOUR, { mode: 'ctf' }).closeOrder.length, 0, 'and the arena does not close in');

  const battle = createWorld(1, FOUR);
  assert.equal(battle.mode, 'battle');
  assert.equal(battle.flag, null);
  assert.ok(battle.goals.every((g) => g === -1));
  assert.deepEqual(battle.players.map((p) => p.team), [0, 1, 2, 3]);
});

test('ctf: teams take the corners in order, and a goal is the wall either side of the corner tile and the corner itself', () => {
  // Two teams of one: top-left and bottom-right, whichever seats they are.
  const two = createWorld(1, ['human', 'off', 'off', 'human'], { mode: 'ctf' });
  assert.deepEqual(two.players.map((p) => [p.id, p.team, tileOf(p.x), tileOf(p.y)]), [
    [0, 0, 1, 1],
    [3, 3, COLS - 2, ROWS - 2],
  ]);
  const goals = (w: World, team: number): number[] => [...w.goals.keys()].filter((i) => w.goals[i] === team);
  assert.deepEqual(goals(two, 0), [idx(0, 0), idx(1, 0), idx(0, 1)]);
  assert.deepEqual(goals(two, 3), [idx(COLS - 1, ROWS - 2), idx(COLS - 2, ROWS - 1), idx(COLS - 1, ROWS - 1)]);
  assert.equal(two.goals.filter((g) => g >= 0).length, 6);
  assert.equal(two.homes[3], idx(COLS - 2, ROWS - 2));

  // Two against two: a team is named by its lowest seat, and its players start on the
  // corner tile and the clear tiles next to it.
  const pairs = createWorld(1, FOUR, { mode: 'ctf', teams: [0, 1, 0, 1] });
  assert.deepEqual(pairs.players.map((p) => [p.team, tileOf(p.x), tileOf(p.y)]), [
    [0, 1, 1],
    [1, COLS - 2, ROWS - 2],
    [0, 2, 1],
    [1, COLS - 3, ROWS - 2],
  ]);
  for (const p of pairs.players) assert.equal(pairs.tiles[idx(tileOf(p.x), tileOf(p.y))], FLOOR);

  // Three against one.
  const trio = createWorld(1, FOUR, { mode: 'ctf', teams: [5, 5, 5, 9] });
  assert.deepEqual(trio.players.map((p) => [p.team, tileOf(p.x), tileOf(p.y)]), [
    [0, 1, 1],
    [0, 2, 1],
    [0, 1, 2],
    [3, COLS - 2, ROWS - 2],
  ]);

  // Four teams of one: a corner each.
  const four = createWorld(1, FOUR, { mode: 'ctf' });
  assert.deepEqual(four.players.map((p) => p.team), [0, 1, 2, 3]);
  assert.equal(four.goals.filter((g) => g >= 0).length, 12);
});

test('ctf: the flag is solid - no walking on to it, a kicked bomb stops before it, a punched one bounces over it', () => {
  const walk = ctfWorld();
  place(walk, MID_X - 1, MID_Y);
  run(walk, 60, hold(RIGHT));
  assert.equal(walk.players[0]!.x, centre(MID_X - 1));
  assert.equal(walk.players[0]!.moving, false);

  const kick = ctfWorld();
  const k = kick.players[0]!;
  k.pickups.kick = 1;
  place(kick, MID_X - 4, MID_Y);
  step(kick, [BOMB]);
  runUntil(kick, hold(LEFT), () => tileOf(k.x) === MID_X - 5);
  run(kick, TUNING.kickPushTicks + 60, hold(RIGHT));
  assert.equal(kick.bombs[0]!.tx, MID_X - 1);
  assert.equal(kick.bombs[0]!.slide, -1);

  const punch = ctfWorld();
  const m = punch.players[0]!;
  m.pickups.mitt = 1;
  place(punch, MID_X - 3, MID_Y);
  step(punch, [BOMB]);
  runUntil(punch, hold(LEFT), () => tileOf(m.x) === MID_X - 4);
  step(punch, [hold(RIGHT)]);
  step(punch, [PUNCH]);
  run(punch, TUNING.punchTicks[RIGHT]! + TUNING.bounceTicks);
  assert.equal(punch.bombs[0]!.state, 'ground');
  assert.equal(punch.bombs[0]!.tx, MID_X + 1, 'three tiles on is the flag: one bounce more');
});

test('ctf: a blast that reaches the flag sends it two tiles the way the blast is going', () => {
  const w = ctfWorld();
  const boom = bombAt(w, MID_X - 2, MID_Y);
  run(w, boom - w.tick - 1);
  assert.deepEqual(flagTile(w), [MID_X, MID_Y, 'ground']);
  const events = run(w, 1);
  assert.ok(events.some((e) => e.type === 'flagJump'));
  assert.equal(w.flag!.state, 'air');
  assert.ok(w.flameTtl[idx(MID_X, MID_Y)]! > 0, 'the blast reaches its tile');
  assert.equal(w.flameTtl[idx(MID_X + 1, MID_Y)], 0, 'and stops there');
  assert.equal(flagOn(w, MID_X, MID_Y), false, 'in the air it is in nobody\'s way');

  assert.equal(TUNING.flagJumpTiles, 2);
  assert.ok(JUMP > TUNING.flameTicks, 'the blast that launched it is over before it comes down');
  run(w, JUMP - 1);
  assert.equal(w.flag!.state, 'air');
  const landing = run(w, 1);
  assert.deepEqual(flagTile(w), [MID_X + 2, MID_Y, 'ground']);
  assert.equal(w.flag!.x, centre(MID_X + 2));
  assert.ok(landing.some((e) => e.type === 'flagLand'));
});

test('ctf: a bomb that is merely near the flag does nothing to it', () => {
  // Round the corner: the blast goes down the next lane.
  const corner = ctfWorld();
  run(corner, bombAt(corner, MID_X - 1, MID_Y - 2) - corner.tick + 1);
  assert.ok(corner.flameTtl[idx(MID_X - 1, MID_Y)]! > 0);
  assert.deepEqual(flagTile(corner), [MID_X, MID_Y, 'ground']);

  // Behind a crate.
  const crate = ctfWorld();
  crate.tiles[idx(MID_X - 1, MID_Y)] = CRATE;
  run(crate, bombAt(crate, MID_X - 2, MID_Y) - crate.tick + 1);
  assert.deepEqual(flagTile(crate), [MID_X, MID_Y, 'ground']);

  // Out of reach.
  const far = ctfWorld();
  run(far, bombAt(far, MID_X - 3, MID_Y) - far.tick + 1);
  assert.deepEqual(flagTile(far), [MID_X, MID_Y, 'ground']);
});

test('ctf: nothing touches the flag in the air; coming down in a blast still burning, it jumps again', () => {
  const w = ctfWorld();
  w.players[0]!.maxBombs = 2;
  const first = bombAt(w, MID_X - 2, MID_Y);
  run(w, 29);
  // A second bomb, 30 ticks later, two tiles beyond where the flag will come down.
  bombAt(w, MID_X + 4, MID_Y);
  run(w, first - w.tick);
  assert.equal(w.flag!.state, 'air');
  run(w, 31);
  assert.ok(w.flameTtl[idx(MID_X + 2, MID_Y)]! > 0, 'the second blast is on the landing tile');
  assert.deepEqual(flagTile(w), [MID_X + 2, MID_Y, 'air'], 'and the flag sails on over it');
  run(w, JUMP - 31);
  // Down into that blast, which is travelling left: back where it came from.
  assert.equal(w.flag!.state, 'air');
  assert.deepEqual([w.flag!.dx, w.flag!.dy], [-1, 0]);
  run(w, JUMP);
  assert.deepEqual(flagTile(w), [MID_X, MID_Y, 'ground']);
});

test('ctf: two blasts in the same tick - at right angles the flag goes diagonally, from opposite sides it hops on the spot', () => {
  // A crossing, so that blasts can come along both lanes.
  const diagonal = ctfWorld();
  moveFlag(diagonal, 7, 7);
  place(diagonal, 5, 7, 0);
  place(diagonal, 7, 5, 1);
  step(diagonal, [BOMB, BOMB]);
  place(diagonal, 1, 1, 0);
  place(diagonal, 1, 3, 1);
  run(diagonal, TUNING.bombFuseTicks);
  assert.equal(diagonal.flag!.state, 'air');
  assert.deepEqual([diagonal.flag!.dx, diagonal.flag!.dy], [1, 1]);
  run(diagonal, JUMP);
  assert.deepEqual(flagTile(diagonal), [9, 9, 'ground'], 'two tiles on each axis');

  const hop = ctfWorld();
  moveFlag(hop, 7, 7);
  place(hop, 5, 7, 0);
  place(hop, 9, 7, 1);
  step(hop, [BOMB, BOMB]);
  place(hop, 1, 1, 0);
  place(hop, 1, 3, 1);
  const events = run(hop, TUNING.bombFuseTicks);
  assert.ok(events.some((e) => e.type === 'flagJump'));
  assert.equal(hop.flag!.state, 'air');
  assert.deepEqual([hop.flag!.dx, hop.flag!.dy], [0, 0]);
  run(hop, JUMP - 1);
  assert.equal(hop.flag!.state, 'air', 'a hop takes as long as a jump');
  run(hop, 1);
  assert.deepEqual(flagTile(hop), [7, 7, 'ground']);
});

test('ctf: the flag flies over a player beside it, but coming down on a crate, a pickup or a player it bounces on', () => {
  const w = ctfWorld(THREE);
  w.tiles[idx(MID_X + 2, MID_Y)] = CRATE;
  w.items[idx(MID_X + 3, MID_Y)] = item('fire');
  place(w, MID_X + 1, MID_Y, 1); // right beside the flag, in its way
  place(w, MID_X + 4, MID_Y, 2); // where it would come down after two bounces
  const boom = bombAt(w, MID_X - 2, MID_Y);
  run(w, boom - w.tick);
  const events = run(w, JUMP + 3 * BOUNCE);
  assert.deepEqual(flagTile(w), [MID_X + 5, MID_Y, 'ground']);
  assert.equal(events.filter((e) => e.type === 'bounce').length, 3, 'crate, pickup, player');
  assert.equal(w.items[idx(MID_X + 3, MID_Y)], item('fire'));
  assert.ok(w.players.every((p) => p.alive));
  assert.equal(tileOf(w.players[1]!.x), MID_X + 1, 'the player beside it was simply flown over');
});

test('ctf: through the outer wall the flag comes in again on the opposite side', () => {
  const w = ctfWorld();
  moveFlag(w, COLS - 3, MID_Y);
  const boom = bombAt(w, COLS - 5, MID_Y);
  run(w, boom - w.tick);
  // Two tiles on is the right-hand wall, then the left-hand wall, then the first tile inside.
  run(w, JUMP + 2 * BOUNCE);
  assert.deepEqual(flagTile(w), [1, MID_Y, 'ground']);
  assert.equal(w.flag!.x, centre(1));
  assert.equal(w.phase, 'playing');
});

test('ctf: out through a team\'s goal is a capture, and the round is theirs', () => {
  const w = ctfWorld();
  moveFlag(w, 1, 2);
  // Player two's bomb sends it up through player one's goal: a point for team one all the same.
  const boom = bombAt(w, 1, 4, 1);
  run(w, boom - w.tick);
  assert.equal(w.flag!.state, 'air');
  run(w, JUMP - 1);
  assert.equal(w.phase, 'playing');
  // The round is over on the very tick the flag goes out: no wait, unlike after a knock-out.
  const events = run(w, 1);
  assert.ok(events.some((e) => e.type === 'capture' && e.team === 0));
  assert.ok(events.some((e) => e.type === 'roundOver' && e.winner === 0));
  assert.equal(w.flag!.state, 'gone');
  assert.equal(w.scored, 0);
  assert.equal(w.phase, 'over');
  assert.deepEqual(w.result, { winner: 0 });
});

test('ctf: coming down on a team\'s corner tile is a capture for that team too, and the flag stays there', () => {
  // Team 0's corner tile is (1,1). Player two's bomb sends the flag two tiles left on to it.
  const own = ctfWorld();
  moveFlag(own, 3, 1);
  place(own, 5, 9, 0);
  const boom = bombAt(own, 5, 1, 1);
  run(own, boom - own.tick + JUMP - 1);
  assert.equal(own.phase, 'playing');
  const events = run(own, 1);
  assert.ok(events.some((e) => e.type === 'capture' && e.team === 0));
  assert.deepEqual(flagTile(own), [1, 1, 'ground'], 'planted in the corner');
  assert.equal(own.phase, 'over');
  assert.deepEqual(own.result, { winner: 0 });

  // Team 1's corner tile (15,13), whoever's bomb it was.
  const theirs = ctfWorld();
  moveFlag(theirs, COLS - 4, ROWS - 2);
  place(theirs, 9, 9, 1);
  run(theirs, bombAt(theirs, COLS - 6, ROWS - 2, 0) - theirs.tick + JUMP);
  assert.equal(theirs.scored, 1);

  // A corner that is nobody's (with two teams, top-right) is just a tile.
  const nobody = ctfWorld();
  moveFlag(nobody, COLS - 4, 1);
  run(nobody, bombAt(nobody, COLS - 6, 1, 0) - nobody.tick + JUMP);
  assert.deepEqual(flagTile(nobody), [COLS - 2, 1, 'ground']);
  assert.equal(nobody.scored, -1);
  assert.equal(nobody.phase, 'playing');

  // Somebody standing on the corner tile: the flag bounces on - into the goal behind it.
  const blocked = ctfWorld();
  moveFlag(blocked, 3, 1);
  const stand = bombAt(blocked, 5, 1, 1);
  place(blocked, 1, 1, 0);
  run(blocked, stand - blocked.tick + JUMP);
  assert.equal(blocked.scored, -1, 'not on landing');
  assert.equal(blocked.flag!.state, 'air');
  run(blocked, BOUNCE);
  assert.equal(blocked.scored, 0, 'but through the goal a bounce later');
});

test('ctf: from the corner tile one step is enough, and diagonally the corner of the wall is the goal too', () => {
  const straight = ctfWorld();
  moveFlag(straight, COLS - 2, ROWS - 2);
  place(straight, 5, 5, 1); // off the corner tile
  const boom = bombAt(straight, COLS - 4, ROWS - 2);
  run(straight, boom - straight.tick);
  // One tile to the goal instead of two: half the time in the air.
  run(straight, JUMP / 2 - 1);
  assert.equal(straight.scored, -1);
  run(straight, 1);
  assert.equal(straight.scored, 1);

  const diagonal = ctfWorld();
  moveFlag(diagonal, 1, 1);
  place(diagonal, 3, 1, 0);
  place(diagonal, 1, 3, 1);
  step(diagonal, [BOMB, BOMB]);
  place(diagonal, 9, 9, 0);
  place(diagonal, 9, 11, 1);
  run(diagonal, TUNING.bombFuseTicks);
  assert.deepEqual([diagonal.flag!.dx, diagonal.flag!.dy], [-1, -1]);
  run(diagonal, JUMP);
  assert.equal(diagonal.scored, 0);
});

test('ctf: knocked out, you are back 10 s later near your corner, with nothing - and what you had does not drop', () => {
  const spots = new Set<number>();
  for (let seed = 1; seed <= 30; seed++) {
    const w = createWorld(seed, DUEL, { mode: 'ctf' });
    w.tick = TUNING.roundStartTicks;
    const p = w.players[0]!;
    p.pickups.bomb = 2;
    p.pickups.kick = 1;
    p.maxBombs = 3;
    p.range = 6;
    w.flameTtl[idx(1, 1)] = 3;
    const out = run(w, 1);
    assert.equal(p.alive, false);
    assert.ok(!out.some((e) => e.type === 'itemDropped'));
    assert.ok(w.items.every((k) => k === -1));
    assert.equal(w.phase, 'playing', 'one team standing decides nothing while the clock runs');

    assert.equal(TUNING.respawnTicks, 10 * TICK_HZ);
    run(w, TUNING.respawnTicks - 1);
    assert.equal(p.alive, false);
    const back = run(w, 1);
    assert.ok(p.alive);
    assert.ok(back.some((e) => e.type === 'respawn' && e.player === 0));
    const tx = tileOf(p.x);
    const ty = tileOf(p.y);
    assert.equal(w.tiles[idx(tx, ty)], FLOOR);
    assert.ok(tx - 1 <= TUNING.respawnRadius && ty - 1 <= TUNING.respawnRadius, `seed ${seed}: back at ${tx},${ty}`);
    assert.equal(p.x, centre(tx));
    assert.deepEqual([p.maxBombs, p.range, p.pickups.bomb, p.pickups.kick], [TUNING.startBombs, TUNING.startRange, 0, 0]);
    spots.add(idx(tx, ty));
  }
  assert.ok(spots.size >= 3, 'not always the same tile');
});

test('ctf: when the clock has run out nobody comes back, and the last team standing takes the round', () => {
  const w = ctfWorld();
  w.clock = 100;
  w.flameTtl[idx(1, 1)] = 3;
  run(w, 1);
  assert.equal(w.players[0]!.alive, false);
  assert.equal(w.phase, 'playing');
  const events = run(w, 99);
  assert.equal(w.clock, 0);
  assert.ok(events.some((e) => e.type === 'suddenDeath'));
  assert.equal(w.phase, 'ending', 'one team left at 0:00');
  run(w, TUNING.respawnTicks);
  assert.equal(w.players[0]!.alive, false, 'the 10 s came and went');
  assert.deepEqual(w.result, { winner: 1 });

  // Both standing at 0:00: play on, with no way back.
  const on = ctfWorld();
  on.clock = 1;
  run(on, 1);
  assert.equal(on.phase, 'playing');
  on.flameTtl[idx(COLS - 2, ROWS - 2)] = 3;
  run(on, 1);
  assert.equal(on.phase, 'ending');
  assert.equal(on.players[1]!.respawnIn, 0);
  run(on, TUNING.roundEndDelayTicks);
  assert.deepEqual(on.result, { winner: 0 });

  // Nobody left: a draw.
  const none = ctfWorld();
  none.clock = 1;
  run(none, 1);
  none.flameTtl[idx(1, 1)] = 3;
  none.flameTtl[idx(COLS - 2, ROWS - 2)] = 3;
  run(none, 1 + TUNING.roundEndDelayTicks);
  assert.deepEqual(none.result, { winner: null });
});

test('ctf: your own team\'s bombs hurt, and a team wins with one of its players left', () => {
  const w = ctfWorld(FOUR, [0, 1, 0, 1]);
  // Seat 0 lays a bomb beside team-mate seat 2, who stays put.
  assert.equal(w.players[2]!.team, 0);
  assert.equal(tileOf(w.players[2]!.x), 2);
  place(w, 3, 1, 0);
  step(w, [BOMB]);
  place(w, 5, 5, 0);
  run(w, TUNING.bombFuseTicks);
  assert.equal(w.players[2]!.alive, false);
  assert.ok(w.players[2]!.respawnIn > 0);

  // After the clock: team 1 goes down, team 0 has one player left and wins.
  w.clock = 1;
  run(w, 1);
  assert.equal(w.players[2]!.respawnIn, 0);
  assert.equal(w.phase, 'playing');
  for (const p of w.players) if (p.team === 1) w.flameTtl[idx(tileOf(p.x), tileOf(p.y))] = 3;
  run(w, 1 + TUNING.roundEndDelayTicks);
  assert.deepEqual(w.result, { winner: 0 });
});

test('ctf: none to 10 more pillars, on bare lawn, away from the outer wall and the flag, cutting nothing off; a battle has none', () => {
  assert.equal(TUNING.ctfExtraPillarsMax, 10);
  assert.equal(TUNING.ctfPillarMargin, 2);
  const counts = new Set<number>();
  const crateCounts = new Set<number>();
  for (let seed = 1; seed <= 300; seed++) {
    const w = createWorld(seed, DUEL, { mode: 'ctf' });
    const extra: number[] = [];
    w.tiles.forEach((t, i) => {
      if (t === WALL && !ownWall(i)) extra.push(i);
    });
    counts.add(extra.length);
    for (const i of extra) {
      const tx = i % COLS;
      const ty = Math.floor(i / COLS);
      assert.ok(tx >= 3 && tx <= COLS - 4 && ty >= 3 && ty <= ROWS - 4, `seed ${seed}: a pillar at ${tx},${ty}, near the outer wall`);
      assert.ok(Math.abs(tx - MID_X) + Math.abs(ty - MID_Y) > 1, `seed ${seed}: a pillar by the flag`);
      assert.equal(w.hidden[i], -1);
    }
    // On bare lawn: every arena keeps all its crates.
    crateCounts.add(w.tiles.reduce((n, t) => n + (t === CRATE ? 1 : 0), 0));
    // Every tile that is not wall can be reached from the first corner, through crates.
    const seen = new Set([idx(1, 1)]);
    const queue = [idx(1, 1)];
    for (let head = 0; head < queue.length; head++) {
      for (const j of [queue[head]! - COLS, queue[head]! + 1, queue[head]! + COLS, queue[head]! - 1]) {
        if (!seen.has(j) && w.tiles[j] !== WALL) {
          seen.add(j);
          queue.push(j);
        }
      }
    }
    assert.equal(seen.size, w.tiles.filter((t) => t !== WALL).length, `seed ${seed}: part of the arena cut off`);
    assert.ok(createWorld(seed, DUEL).tiles.every((t, i) => t !== WALL || ownWall(i)), `seed ${seed}: an extra pillar in a battle`);
  }
  assert.equal(counts.size, 11, `every number from 0 to 10 comes up: ${[...counts].sort((a, b) => a - b)}`);
  assert.equal(crateCounts.size, 1, 'no pillar takes a crate\'s place');
});

test('ctf: strong crates - none to 20 a round, or in 5 rounds in 100 more, up to all; picked from the crates, pickups and all; a battle has none', () => {
  assert.equal(TUNING.ctfStrongCratesUsual, 20);
  assert.equal(TUNING.ctfStrongCratesRare, 5);
  assert.equal(TUNING.strongCrateBlasts, 2);
  const rounds = 2000;
  const usual = new Set<number>();
  let rare = 0;
  let most = 0;
  let hiding = 0;
  let empty = 0;
  for (let seed = 1; seed <= rounds; seed++) {
    const w = createWorld(seed, DUEL, { mode: 'ctf' });
    let strong = 0;
    let crates = 0;
    w.armour.forEach((a, i) => {
      if (w.tiles[i] === CRATE) crates++;
      if (a === 0) return;
      assert.equal(a, 1, 'one blast to shrug off');
      assert.equal(w.tiles[i], CRATE, 'only ever on a crate');
      strong++;
      if (w.hidden[i]! >= 0) hiding++;
      else empty++;
    });
    if (strong <= 20) usual.add(strong);
    else rare++;
    most = Math.max(most, strong / crates);
    if (seed <= 5) assert.deepEqual(createWorld(seed, DUEL, { mode: 'ctf' }).armour, w.armour, 'a seed gives one arena');
    if (seed <= 300) assert.ok(createWorld(seed, DUEL).armour.every((a) => a === 0), `seed ${seed}: a strong crate in a battle`);
  }
  assert.equal(usual.size, 21, `every number from 0 to 20 comes up: ${[...usual].sort((a, b) => a - b)}`);
  // 100 expected; well outside 60 to 140 would not be chance.
  assert.ok(rare > 60 && rare < 140, `more than 20 in ${rare} rounds of ${rounds}`);
  assert.ok(most > 0.9, `at most ${Math.round(most * 100)} % of the crates strong in a round`);
  assert.ok(hiding > 0 && empty > 0, 'some hide a pickup, some do not');
});

test(`ctf: once in a long while every crate is a strong one (seed ${ALL_STRONG_SEED})`, () => {
  const w = createWorld(ALL_STRONG_SEED, DUEL, { mode: 'ctf' });
  w.tiles.forEach((t, i) => {
    if (t === CRATE) assert.equal(w.armour[i], 1);
  });
});

test('ctf: a strong crate stops the first blast and loses its iron; the second burns it', () => {
  const w = ctfWorld();
  const strong = idx(3, 1);
  const behind = idx(4, 1);
  w.tiles[strong] = w.tiles[behind] = CRATE;
  w.armour[strong] = 1;
  w.hidden[strong] = item('fire');

  let at = bombAt(w, 1, 1);
  let seen = run(w, at - w.tick);
  assert.ok(seen.some((e) => e.type === 'explosion'));
  assert.deepEqual(
    seen.filter((e) => e.type === 'crateCracked'),
    [{ type: 'crateCracked', tx: 3, ty: 1 }],
  );
  assert.ok(!seen.some((e) => e.type === 'crateBurning'));
  assert.equal(w.tiles[strong], CRATE, 'still standing');
  assert.equal(w.armour[strong], 0, 'an ordinary crate now');
  assert.equal(w.burn[strong], 0);
  assert.equal(w.flameTtl[strong], 0, 'the blast stopped short of it');
  assert.ok(w.flameTtl[idx(2, 1)]! > 0);
  assert.equal(w.burn[behind], 0, 'and the crate behind is untouched');

  run(w, TUNING.flameTicks);
  at = bombAt(w, 1, 1);
  seen = run(w, at - w.tick);
  assert.ok(seen.some((e) => e.type === 'crateBurning' && e.tx === 3 && e.ty === 1));
  assert.ok(!seen.some((e) => e.type === 'crateCracked'));
  run(w, TUNING.crateBurnTicks);
  assert.equal(w.tiles[strong], FLOOR);
  assert.equal(w.items[strong], item('fire'), 'with its pickup');
  assert.equal(w.tiles[behind], CRATE);
});

test('ctf: two blasts reaching a strong crate in the same tick are two blasts: it burns', () => {
  const w = ctfWorld();
  const strong = idx(3, 1);
  w.tiles[strong] = CRATE;
  w.armour[strong] = 1;
  place(w, 1, 1, 0);
  place(w, 5, 1, 1);
  step(w, [BOMB, BOMB]);
  place(w, 11, 11, 0);
  place(w, 11, 9, 1);
  const seen = run(w, TUNING.bombFuseTicks);
  assert.equal(seen.filter((e) => e.type === 'explosion').length, 2);
  assert.equal(seen.filter((e) => e.type === 'crateCracked').length, 1);
  assert.equal(seen.filter((e) => e.type === 'crateBurning').length, 1);
  assert.ok(w.burn[strong]! > 0);
});

test('ctf: a blast records which way it is travelling, for a flag that lands in it', () => {
  const w = ctfWorld();
  const boom = bombAt(w, 5, 5);
  run(w, boom - w.tick);
  assert.equal(w.flameDirs[idx(5, 5)], 0, 'no way at all where the bomb went off');
  assert.equal(w.flameDirs[idx(6, 5)], maskBit(RIGHT));
  assert.equal(w.flameDirs[idx(5, 4)], maskBit(UP));
  assert.equal(w.flameDirs[idx(5, 7)], maskBit(DOWN));
  assert.equal(w.flameDirs[idx(3, 5)], maskBit(LEFT));
  run(w, TUNING.flameTicks);
  assert.ok(w.flameDirs.every((d) => d === 0));
  assert.equal(S, TUNING.baseSpeed);
  assert.deepEqual(NO_INPUT.dirs, []);
});

test('ctf: cuff mode - out, a team-mate holds nobody; back near the corner, the chain holds again', () => {
  const w = ctfWorld(FOUR, [0, 0, 2, 2], true);
  const [p, q] = w.players as [World['players'][0], World['players'][0]];
  assert.equal(w.cuffs.length, 2);
  q.alive = false;
  q.respawnIn = 300;
  for (let n = 0; n < 200 && tileOf(p.x) < 10; n++) step(w, [hold(RIGHT)]);
  assert.equal(tileOf(p.x), 10, 'free to go while the partner is out');
  for (let n = 0; n < 300 && !q.alive; n++) step(w, []);
  assert.ok(q.alive, 'back');
  assert.ok(tileOf(q.x) <= 4, 'near the corner');
  run(w, 40, hold(RIGHT));
  assert.equal(p.x, centre(10), 'now the chain holds: no further away');
  run(w, 20, hold(LEFT));
  assert.ok(tileOf(p.x) < 10, 'closer is fine');
});
