import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COLS, TICK_HZ, TUNING } from '../src/config.ts';
import { DEFAULT_MUTATORS, carryCap, createMatch } from '../src/match.ts';
import { DOWN, FLOOR, RIGHT, UP, centre, createWorld, step } from '../src/sim/world.ts';
import type { Dir, GameEvent, Player, PlayerInput, RoundSetup, SeatKind, World } from '../src/sim/world.ts';

const TRIO: SeatKind[] = ['human', 'human', 'human', 'off'];
const BOMB: PlayerInput = { dirs: [], bomb: true };
const PUNCH: PlayerInput = { dirs: [], bomb: false, punch: true };
const hold = (...dirs: Dir[]): PlayerInput => ({ dirs, bomb: false });
const CAP: RoundSetup = { dunceCap: true };

/** A world past its start delay, with no crates, no pickups and only the arena's own pillars. */
function emptyWorld(setup: RoundSetup = CAP, seats: SeatKind[] = TRIO): World {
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

/** `player` lays a bomb on (tx, ty); it goes off in `fuse` ticks. The bomb, last laid. */
function layBomb(w: World, player: number, tx: number, ty: number, fuse: number) {
  place(w, tx, ty, player);
  const inputs: PlayerInput[] = [];
  inputs[player] = BOMB;
  run(w, 1, ...inputs);
  const b = w.bombs[w.bombs.length - 1]!;
  b.fuse = fuse;
  return b;
}

const deaths = (events: GameEvent[]) => events.flatMap((e) => (e.type === 'death' ? [[e.player, e.by]] : []));
const caps = (events: GameEvent[]) => events.filter((e) => e.type === 'capOn' || e.type === 'capOff');

/** Everyone else far away in the bottom corners, out of every blast. */
function clearOthers(w: World, ...seats: number[]): void {
  const spots = [
    [1, 13],
    [15, 13],
    [15, 11],
  ];
  seats.forEach((seat, n) => place(w, spots[n]![0]!, spots[n]![1]!, seat));
}

test('dunce cap: knocked out by your own blast, you wear it', () => {
  const w = emptyWorld();
  assert.equal(w.cap, -1, 'nobody, as a match opens');
  layBomb(w, 0, 5, 5, 3);
  clearOthers(w, 1, 2);
  const events = run(w, 3);
  assert.deepEqual(deaths(events), [[0, 0]], 'whose blast: their own');
  assert.deepEqual(caps(events), [{ type: 'capOn', player: 0, from: -1 }]);
  assert.equal(w.cap, 0);
});

test('dunce cap: a rival\'s blast gives no cap - and takes it off whoever caught a rival', () => {
  const w = emptyWorld({ ...CAP, cap: 1 });
  assert.equal(w.cap, 1, 'brought over from the last round');
  layBomb(w, 1, 5, 5, 3);
  place(w, 15, 13, 1);
  place(w, 6, 5, 0); // in seat 1's blast
  place(w, 15, 11, 2);
  const events = run(w, 3);
  assert.deepEqual(deaths(events), [[0, 1]]);
  assert.deepEqual(caps(events), [{ type: 'capOff', player: 1 }]);
  assert.equal(w.cap, -1);
});

test('dunce cap: it hops from whoever had it to the next to blunder', () => {
  const w = emptyWorld({ ...CAP, cap: 2 });
  layBomb(w, 0, 5, 5, 3);
  clearOthers(w, 1, 2);
  const events = run(w, 3);
  assert.deepEqual(caps(events), [{ type: 'capOn', player: 0, from: 2 }]);
  assert.equal(w.cap, 0);
});

test('dunce cap: knocking out a team-mate is a blunder too; you wear it, not they', () => {
  const w = emptyWorld({ ...CAP, teams: [0, 0, 2, 3] });
  layBomb(w, 0, 5, 5, 3);
  place(w, 1, 13, 0);
  place(w, 6, 5, 1); // the team-mate, in the blast
  place(w, 15, 11, 2);
  const events = run(w, 3);
  assert.deepEqual(deaths(events), [[1, 0]]);
  assert.deepEqual(caps(events), [{ type: 'capOn', player: 0, from: -1 }]);
});

test('dunce cap: where blasts overlap, a rival\'s counts first', () => {
  const w = emptyWorld();
  // Seat 0's bomb and seat 1's go off together; both reach (5,5), where seat 0 stands.
  layBomb(w, 0, 4, 5, 4);
  layBomb(w, 1, 5, 7, 3);
  w.bombs[0]!.fuse = 3;
  place(w, 5, 5, 0);
  place(w, 15, 13, 1);
  place(w, 15, 11, 2);
  const events = run(w, 3);
  assert.deepEqual(deaths(events), [[0, 1]], "the rival's blast");
  assert.deepEqual(caps(events), []);
});

test('dunce cap: a kicked bomb is the kicker\'s blast', () => {
  const w = emptyWorld();
  // Seat 1's bomb on (6,5); seat 0 kicks it from (5,5) along to the right, on to seat 2.
  layBomb(w, 1, 6, 5, 200);
  place(w, 15, 13, 1);
  const kicker = place(w, 5, 5, 0, RIGHT);
  kicker.pickups.kick = 1;
  place(w, 13, 5, 2);
  run(w, 6, hold(RIGHT));
  const b = w.bombs[0]!;
  assert.equal(b.blame, 0, 'kicked: the kicker\'s now');
  place(w, 1, 13, 0);
  b.fuse = 60;
  // It slides until it meets seat 2, and goes off there.
  let events: GameEvent[] = [];
  for (let t = 0; t < 120 && w.players[2]!.alive; t++) events = events.concat(run(w, 1));
  assert.deepEqual(deaths(events), [[2, 0]]);
});

test('dunce cap: a punched bomb is the puncher\'s blast - coming down on their own head, a blunder', () => {
  const w = emptyWorld();
  w.players[0]!.pickups.mitt = 1;
  // Seat 1's bomb on (5,5); seat 0 punches it from (5,6) up: three tiles on, to (5,2)... the
  // flight lands on (5,2), and seat 0 walks under it.
  layBomb(w, 1, 5, 5, 200);
  place(w, 15, 13, 1);
  place(w, 15, 11, 2);
  place(w, 5, 6, 0, UP);
  run(w, 1, PUNCH);
  const b = w.bombs[0]!;
  assert.equal(b.state, 'air');
  assert.equal(b.blame, 0);
  run(w, 40);
  assert.equal(b.state, 'ground');
  place(w, b.tx, b.ty + 1, 0);
  b.fuse = 3;
  const events = run(w, 3);
  assert.deepEqual(deaths(events), [[0, 0]]);
  assert.deepEqual(caps(events), [{ type: 'capOn', player: 0, from: -1 }]);
});

test('dunce cap: a chain counts for whoever started it', () => {
  const w = emptyWorld();
  // Seat 0's bomb on (3,5) sets off seat 1's on (5,5), long before its own time; seat 1's
  // blast catches seat 1, standing at (5,7). Seat 0's blunder? No: seat 0 caught a rival.
  layBomb(w, 1, 5, 5, 200);
  layBomb(w, 0, 3, 5, 3);
  place(w, 1, 13, 0);
  place(w, 5, 7, 1);
  place(w, 15, 11, 2);
  const events = run(w, 3 + TUNING.chainDelayTicks + 1);
  assert.deepEqual(deaths(events), [[1, 0]]);
  assert.deepEqual(caps(events), [], 'nobody blundered');
});

test('dunce cap: a bomb set off no sooner than its own fuse stays its own', () => {
  const w = emptyWorld();
  // Seat 1's bomb has 3 ticks left when seat 0's blast reaches it: 7 more would be later.
  layBomb(w, 1, 5, 5, 200);
  layBomb(w, 0, 3, 5, 3);
  w.bombs[0]!.fuse = 6;
  place(w, 1, 13, 0);
  place(w, 5, 7, 1);
  place(w, 15, 11, 2);
  const events = run(w, 8);
  assert.deepEqual(deaths(events), [[1, 1]], 'its own blast');
  assert.deepEqual(caps(events), [{ type: 'capOn', player: 1, from: -1 }]);
});

test('dunce cap: your own blast catching you and a rival at once - the blunder wins', () => {
  const w = emptyWorld({ ...CAP, cap: 0 });
  layBomb(w, 0, 5, 5, 3);
  place(w, 6, 5, 1);
  place(w, 15, 11, 2);
  const events = run(w, 3);
  assert.deepEqual(deaths(events), [[0, 0], [1, 0]]);
  assert.deepEqual(caps(events), [], 'still on: no hop, no tumble');
  assert.equal(w.cap, 0);
});

test('dunce cap: wall blocks and time up give no cap', () => {
  const w = emptyWorld();
  // Time up.
  w.clock = 1;
  const events = run(w, 1);
  assert.deepEqual(deaths(events), [[0, -1], [1, -1], [2, -1]]);
  assert.deepEqual(caps(events), []);
  // A wall block.
  const v = emptyWorld();
  v.clock = TUNING.closeInAtSeconds * TICK_HZ;
  v.closeWait = 1;
  const first = v.closeOrder[0]!;
  place(v, first % COLS, Math.floor(first / COLS), 0);
  const blocks = run(v, 1);
  assert.deepEqual(deaths(blocks), [[0, -1]]);
  assert.deepEqual(caps(blocks), []);
});

test('dunce cap: taking the round takes it off', () => {
  const w = emptyWorld({ ...CAP, cap: 1 }, ['human', 'human', 'off', 'off']);
  // Seat 0 goes under a wall block - nobody's blast - and seat 1, in the cap, takes the round.
  w.clock = TUNING.closeInAtSeconds * TICK_HZ;
  w.closeWait = 1;
  const first = w.closeOrder[0]!;
  place(w, first % COLS, Math.floor(first / COLS), 0);
  place(w, 9, 7, 1);
  const events = run(w, TUNING.roundEndDelayTicks + 5);
  assert.deepEqual(deaths(events), [[0, -1]]);
  assert.equal(w.result?.winner, 1);
  assert.deepEqual(caps(events), [{ type: 'capOff', player: 1 }]);
  assert.ok(events.findIndex((e) => e.type === 'capOff') < events.findIndex((e) => e.type === 'roundOver'), 'as the round ends');
  assert.equal(w.cap, -1);
});

test('dunce cap: in teams, the team taking the round takes it off its player', () => {
  // Capture the flag: seat 2 wears it, and seat 2's team (seat 0's) scores.
  const w = createWorld(1, ['human', 'human', 'human', 'human'], { ...CAP, mode: 'ctf', teams: [0, 1, 0, 1], cap: 2 });
  w.tick = TUNING.roundStartTicks;
  w.scored = 0;
  w.phase = 'ending';
  w.endTimer = 1;
  const events = run(w, 1);
  assert.equal(w.result?.winner, 0);
  assert.deepEqual(caps(events), [{ type: 'capOff', player: 2 }]);
  // Had the other team scored, it would have stayed on.
  const v = createWorld(1, ['human', 'human', 'human', 'human'], { ...CAP, mode: 'ctf', teams: [0, 1, 0, 1], cap: 2 });
  v.tick = TUNING.roundStartTicks;
  v.scored = 1;
  v.phase = 'ending';
  v.endTimer = 1;
  assert.deepEqual(caps(run(v, 1)), []);
  assert.equal(v.cap, 2);
});

test('dunce cap: switched off, nobody ever wears it', () => {
  const w = emptyWorld({ cap: 0 });
  assert.equal(w.cap, -1);
  layBomb(w, 0, 5, 5, 3);
  clearOthers(w, 1, 2);
  const events = run(w, 3);
  assert.deepEqual(deaths(events), [[0, 0]], 'blame is noted all the same');
  assert.deepEqual(caps(events), []);
  assert.equal(w.cap, -1);
});

test('dunce cap: a seat nobody sits in wears nothing', () => {
  assert.equal(createWorld(1, TRIO, { ...CAP, cap: 3 }).cap, -1);
  assert.equal(createWorld(1, TRIO, { ...CAP, cap: 2 }).cap, 2);
});

test('dunce cap: the match carries it from one round to the next, and starts without one', () => {
  const match = createMatch(TRIO, 3);
  assert.equal(match.mutators.dunceCap, true, 'on, to begin with');
  assert.equal(match.cap, -1);
  carryCap(match, 2);
  assert.equal(match.cap, 2);
  carryCap(match, -1);
  assert.equal(match.cap, -1);
  const off = createMatch(TRIO, 3, 2, 'battle', [0, 1, 2, 3], { ...DEFAULT_MUTATORS, dunceCap: false });
  carryCap(off, 1);
  assert.equal(off.cap, -1);
  // And a round of that match starts with it on.
  const w = createWorld(1, match.seats, { dunceCap: match.mutators.dunceCap, cap: 2 });
  assert.equal(w.cap, 2);
});
