import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assignControls, controlsLabel } from '../src/controls.ts';
import { DEFAULT_MUTATORS, createMatch, hasTeamOfTwo, isCuffMode, recordRound, rollEvent } from '../src/match.ts';
import type { Mutators } from '../src/match.ts';
import { CHAIN_LENGTH_MAX, CHAIN_LENGTH_MIN, CPU_LEVELS, CPU_LEVEL_DEFAULT, CUFF_MODE_PERCENT, TUNING } from '../src/config.ts';
import {
  MAX_LEVEL,
  MAX_ROUNDS,
  MENU_ROWS,
  MIN_LEVEL,
  MIN_ROUNDS,
  MUT_BACK,
  MUT_CAP,
  MUT_CHAIN,
  MUT_CUFFS,
  MUT_EVENTS,
  ROW_HURRY,
  ROW_LEVEL,
  ROW_MODE,
  ROW_MUTATORS,
  ROW_ROUNDS,
  ROW_START,
  ROW_TEAMS,
  TEAM_SETS,
  canStart,
  createMenu,
  mutatorsLabel,
  pressMenu,
  teamGroups,
  teamOfSeat,
} from '../src/menu.ts';
import type { Menu, MenuPress } from '../src/menu.ts';
import type { SeatKind } from '../src/sim/world.ts';

function press(menu: Menu, ...presses: MenuPress[]): boolean {
  let start = false;
  for (const p of presses) start = pressMenu(menu, p);
  return start;
}

test('join screen: starts on START with one player and three CPUs', () => {
  const menu = createMenu();
  assert.equal(menu.cursor, ROW_START);
  assert.deepEqual(menu.seats, ['human', 'cpu', 'cpu', 'cpu']);
  assert.ok(canStart(menu));
  assert.equal(press(createMenu(), 'confirm'), true, 'one press and the default match is on');
});

test('join screen: up and down move the one cursor and wrap round', () => {
  const menu = createMenu();
  press(menu, 'down');
  assert.equal(menu.cursor, 0, 'down from the last row is the first');
  press(menu, 'up');
  assert.equal(menu.cursor, ROW_START, 'up from the first row is the last');
  // All the way round, every row once: teams and mutators too.
  const stops: number[] = [];
  for (let i = 0; i < MENU_ROWS; i++) {
    press(menu, 'down');
    stops.push(menu.cursor);
  }
  assert.equal(menu.cursor, ROW_START);
  assert.deepEqual([...stops].sort((a, b) => a - b), Array.from({ length: MENU_ROWS }, (_, n) => n));
  assert.ok(stops.includes(ROW_TEAMS) && stops.includes(ROW_MUTATORS));
});

test('join screen: mode is battle, capture the flag or powder keg, and the teams row is there for all', () => {
  const menu = createMenu();
  assert.equal(menu.mode, 'battle');
  menu.cursor = ROW_MODE;
  press(menu, 'left');
  assert.equal(menu.mode, 'battle', 'left stops at battle');
  press(menu, 'right');
  assert.equal(menu.mode, 'ctf');
  press(menu, 'right', 'right');
  assert.equal(menu.mode, 'keg', 'right stops at powder keg');
  press(menu, 'left', 'down');
  assert.equal(menu.cursor, ROW_TEAMS);
  assert.equal(TEAM_SETS[menu.teams]!.label, 'EVERYONE ALONE');
  for (let i = 0; i < 20; i++) press(menu, 'right');
  assert.equal(menu.teams, TEAM_SETS.length - 1);
  for (let i = 0; i < 20; i++) press(menu, 'left');
  assert.equal(menu.teams, 0);
  press(menu, 'down');
  assert.equal(menu.cursor, ROW_HURRY);
  press(menu, 'down');
  assert.equal(menu.cursor, ROW_LEVEL);
  press(menu, 'up', 'up', 'up');
  assert.equal(menu.cursor, ROW_MODE);
  press(menu, 'left', 'down');
  assert.equal(menu.cursor, ROW_TEAMS, 'in a battle too: teams make it a team battle');
});

test('join screen: HURRY brings blocks or music, in a battle or powder keg; capture the flag has none', () => {
  const menu = createMenu();
  assert.equal(menu.hurry, 'blocks', 'the closing arena to begin with');
  menu.cursor = ROW_HURRY;
  press(menu, 'left');
  assert.equal(menu.hurry, 'blocks', 'left stops at blocks');
  press(menu, 'right', 'right');
  assert.equal(menu.hurry, 'music', 'right stops at music');
  menu.mode = 'ctf';
  press(menu, 'left');
  assert.equal(menu.hurry, 'music', 'in capture the flag the row does nothing, and keeps what it had');
  menu.mode = 'keg';
  press(menu, 'left');
  assert.equal(menu.hurry, 'blocks', 'in powder keg it does');
  assert.equal(createMatch(menu.seats, 3).hurry, 'blocks', 'left to itself a match has the closing arena');
  assert.equal(createMatch(menu.seats, 3, 2, 'battle', [0, 1, 2, 3], DEFAULT_MUTATORS, 100, 'music').hurry, 'music');
});

test('join screen: teams - every way of making two sides out of four seats, named by their lowest seat', () => {
  const menu = createMenu();
  menu.mode = 'ctf';
  menu.seats = ['human', 'human', 'cpu', 'cpu'];
  const teams = (): number[] => [0, 1, 2, 3].map((seat) => teamOfSeat(menu, seat));
  assert.deepEqual(teams(), [0, 1, 2, 3], 'everyone alone');

  const sets = new Set<string>();
  for (let n = 1; n < TEAM_SETS.length; n++) {
    menu.teams = n;
    const sides = new Set(teams());
    assert.equal(sides.size, 2, TEAM_SETS[n]!.label);
    for (const side of sides) assert.ok(teams().filter((t) => t === side).length <= 3);
    sets.add(teams().join());
  }
  assert.equal(sets.size, 7, '3 ways of two against two, 4 of three against one');

  menu.teams = TEAM_SETS.findIndex((set) => set.label === '1+3 V 2+4');
  assert.deepEqual(teams(), [0, 1, 0, 1]);
  assert.deepEqual(teamGroups(menu), [0, 1, 0, 1]);
  // With a seat empty the team is named by the lowest seat that is taken.
  menu.seats[0] = 'off';
  assert.deepEqual(teams(), [-1, 1, 2, 1]);
  // In a battle they count the same: a team battle.
  menu.mode = 'battle';
  assert.deepEqual(teamGroups(menu), [0, 1, 0, 1]);
  menu.teams = 0;
  assert.deepEqual(teamGroups(menu), [0, 1, 2, 3], 'everyone alone is the usual battle');
});

test('join screen: capture the flag needs two teams with someone in them', () => {
  const menu = createMenu();
  menu.mode = 'ctf';
  menu.teams = TEAM_SETS.findIndex((set) => set.label === '1+2 V 3+4');
  menu.seats = ['human', 'cpu', 'off', 'off'];
  assert.equal(canStart(menu), false, 'two players, but on the same side');
  assert.equal(press(menu, 'confirm'), false);
  menu.seats = ['human', 'off', 'cpu', 'off'];
  assert.equal(canStart(menu), true);
  menu.mode = 'battle';
  menu.seats = ['human', 'cpu', 'off', 'off'];
  assert.equal(canStart(menu), false, 'a team battle needs two teams too');
  menu.teams = 0;
  assert.equal(canStart(menu), true, 'the same two seats are enough for a battle of everyone alone');

  const match = createMatch(menu.seats, 3, 2, 'ctf', [0, 0, 2, 2]);
  assert.equal(match.mode, 'ctf');
  assert.deepEqual(match.teams, [0, 0, 2, 2]);
  recordRound(match, 2);
  assert.deepEqual(match.wins, [0, 0, 1, 0], 'a team scores under its own name');
});

test('join screen: left and right pick off, player or CPU for the seat, and stop at either end', () => {
  const menu = createMenu();
  press(menu, 'down', 'down'); // seat 1, a CPU
  assert.equal(menu.cursor, 1);
  press(menu, 'right');
  assert.equal(menu.seats[1], 'cpu', 'no wrapping past CPU');
  press(menu, 'left');
  assert.equal(menu.seats[1], 'human');
  press(menu, 'left');
  assert.equal(menu.seats[1], 'off');
  press(menu, 'left');
  assert.equal(menu.seats[1], 'off', 'no wrapping past OFF');
  press(menu, 'right', 'right');
  assert.equal(menu.seats[1], 'cpu');
  assert.deepEqual(menu.seats, ['human', 'cpu', 'cpu', 'cpu'], 'the other seats are untouched');
});

test('join screen: the CPU level starts on 2 and goes from 1 to the strongest there is', () => {
  const menu = createMenu();
  assert.equal(menu.cpuLevel, 2);
  assert.equal(menu.cpuLevel, CPU_LEVEL_DEFAULT);
  press(menu, 'up', 'up', 'up');
  assert.equal(menu.cursor, ROW_LEVEL);
  for (let i = 0; i < 9; i++) press(menu, 'left');
  assert.equal(menu.cpuLevel, MIN_LEVEL);
  assert.equal(MIN_LEVEL, 1);
  for (let i = 0; i < 9; i++) press(menu, 'right');
  assert.equal(menu.cpuLevel, MAX_LEVEL);
  assert.equal(MAX_LEVEL, CPU_LEVELS.length);
  assert.equal(MAX_LEVEL, 4, 'level 5 is not built yet');
  assert.equal(menu.roundsToWin, 3, 'and the other rows are untouched');

  const match = createMatch(menu.seats, menu.roundsToWin, menu.cpuLevel);
  assert.equal(match.cpuLevel, 4);
});

test('join screen: rounds to win goes from 1 to 9', () => {
  const menu = createMenu();
  press(menu, 'up', 'up');
  assert.equal(menu.cursor, ROW_ROUNDS);
  for (let i = 0; i < 20; i++) press(menu, 'left');
  assert.equal(menu.roundsToWin, MIN_ROUNDS);
  for (let i = 0; i < 20; i++) press(menu, 'right');
  assert.equal(menu.roundsToWin, MAX_ROUNDS);
  // Left and right on START do nothing.
  press(menu, 'down', 'down', 'left', 'right');
  assert.equal(menu.cursor, ROW_START);
  assert.equal(menu.roundsToWin, MAX_ROUNDS);
});

test('join screen: the mutators page - cuff mode off, a chain of 4, random events and the dunce cap on to begin with', () => {
  const menu = createMenu();
  assert.deepEqual(menu.mutators, { cuffMode: false, chainLength: 4, randomEvents: true, dunceCap: true });
  assert.equal(mutatorsLabel(menu), 'RANDOM EVENTS');
  press(menu, 'up');
  assert.equal(menu.cursor, ROW_MUTATORS);
  // The button on the mutators row opens the page; it does not start the match.
  assert.equal(press(menu, 'confirm'), false);
  assert.equal(menu.page, 'mutators');
  assert.equal(menu.mutCursor, MUT_CUFFS);
  press(menu, 'right');
  assert.equal(menu.mutators.cuffMode, true);
  press(menu, 'right');
  assert.equal(menu.mutators.cuffMode, true, 'right is on, and stays on');
  press(menu, 'left');
  assert.equal(menu.mutators.cuffMode, false);
  press(menu, 'confirm');
  assert.equal(menu.mutators.cuffMode, true, 'the button switches it');
  press(menu, 'down');
  assert.equal(menu.mutCursor, MUT_CHAIN);
  press(menu, 'down');
  assert.equal(menu.mutCursor, MUT_EVENTS);
  press(menu, 'left');
  assert.equal(menu.mutators.randomEvents, false);
  press(menu, 'down');
  assert.equal(menu.mutCursor, MUT_CAP);
  press(menu, 'left');
  assert.equal(menu.mutators.dunceCap, false, 'the dunce cap off');
  press(menu, 'confirm');
  assert.equal(menu.mutators.dunceCap, true, 'and on again');
  press(menu, 'left');
  press(menu, 'down');
  assert.equal(menu.mutCursor, MUT_BACK);
  assert.equal(press(menu, 'confirm'), false);
  assert.equal(menu.page, 'join');
  assert.equal(menu.cursor, ROW_MUTATORS);
  assert.equal(mutatorsLabel(menu), 'CUFF MODE');
  menu.mutators.cuffMode = false;
  assert.equal(mutatorsLabel(menu), 'NONE');
  menu.mutators.dunceCap = true;
  assert.equal(mutatorsLabel(menu), 'DUNCE CAP');
  // Right on the row opens the page as well; down wraps round it.
  press(menu, 'right', 'down', 'down', 'down', 'down', 'down');
  assert.equal(menu.page, 'mutators');
  assert.equal(menu.mutCursor, MUT_CUFFS);
});

test('join screen: the mutators page - a chain is 1 to 8 tiles long, 4 to begin with', () => {
  const menu = createMenu();
  assert.equal(TUNING.cuffReach, 4);
  assert.equal(menu.mutators.chainLength, TUNING.cuffReach);
  assert.deepEqual([CHAIN_LENGTH_MIN, CHAIN_LENGTH_MAX], [1, 8]);
  menu.cursor = ROW_MUTATORS;
  press(menu, 'confirm', 'down');
  assert.equal(menu.mutCursor, MUT_CHAIN);
  press(menu, 'right');
  assert.equal(menu.mutators.chainLength, 5);
  for (let i = 0; i < 20; i++) press(menu, 'right');
  assert.equal(menu.mutators.chainLength, 8, 'right stops at 8');
  for (let i = 0; i < 20; i++) press(menu, 'left');
  assert.equal(menu.mutators.chainLength, 1, 'left stops at 1');
  press(menu, 'right', 'right', 'confirm');
  assert.equal(menu.mutators.chainLength, 3, 'the button leaves it alone');
  assert.equal(menu.page, 'mutators', 'and left on this row does not leave the page');
  assert.deepEqual([menu.mutators.cuffMode, menu.mutators.randomEvents, menu.mutators.dunceCap], [false, true, true], 'the other rows are untouched');
  // The match takes it along, whatever the mode: the cuffs pickup's chain is as long.
  press(menu, 'down', 'down', 'down', 'confirm');
  assert.equal(menu.page, 'join');
  const match = createMatch(menu.seats, menu.roundsToWin, menu.cpuLevel, menu.mode, teamGroups(menu), menu.mutators);
  assert.equal(match.mutators.chainLength, 3);
  assert.equal(createMatch(menu.seats, 3).mutators.chainLength, 4, 'left to itself a match has the usual chain');
});

test('match: cuff mode by the mutator, or by chance in 2 of 100 capture-the-flag matches with a team of two', () => {
  const seats: SeatKind[] = ['human', 'cpu', 'cpu', 'cpu'];
  const pairs = [0, 0, 2, 2];
  const alone = [0, 1, 2, 3];
  const on: Mutators = { ...DEFAULT_MUTATORS };
  assert.equal(CUFF_MODE_PERCENT, 2);
  assert.equal(rollEvent('ctf', seats, pairs, on, 0), 'cuffMode');
  assert.equal(rollEvent('ctf', seats, pairs, on, 1.99), 'cuffMode');
  assert.equal(rollEvent('ctf', seats, pairs, on, 2), null);
  assert.equal(rollEvent('ctf', seats, alone, on, 0), null, 'nobody to chain together');
  assert.equal(rollEvent('battle', seats, pairs, on, 0), null, 'capture the flag only');
  assert.equal(rollEvent('ctf', seats, pairs, { ...on, randomEvents: false }, 0), null, 'random events off');
  assert.equal(rollEvent('ctf', seats, pairs, { ...on, cuffMode: true }, 0), null, 'cuff mode is on anyway');
  // A team of two means two of the seats taken: an empty seat does not count.
  assert.equal(hasTeamOfTwo(['human', 'off', 'cpu', 'cpu'], [0, 0, 2, 3]), false);
  assert.equal(hasTeamOfTwo(['human', 'cpu', 'cpu', 'off'], [0, 1, 0, 1]), true);

  const lucky = createMatch(seats, 3, 2, 'ctf', pairs, on, 1);
  assert.equal(lucky.event, 'cuffMode');
  assert.ok(isCuffMode(lucky));
  const plain = createMatch(seats, 3, 2, 'ctf', pairs, on, 50);
  assert.equal(plain.event, null);
  assert.ok(!isCuffMode(plain));
  const chosen = createMatch(seats, 3, 2, 'battle', pairs, { ...on, cuffMode: true, randomEvents: false });
  assert.ok(isCuffMode(chosen), 'the mutator: in a team battle too');
  assert.equal(chosen.event, null);
});

test('join screen: a match needs two seats taken', () => {
  const menu = createMenu();
  menu.seats = ['human', 'off', 'off', 'off'];
  assert.equal(canStart(menu), false);
  assert.equal(press(menu, 'confirm'), false);
  menu.seats = ['off', 'off', 'cpu', 'cpu'];
  assert.equal(press(menu, 'confirm'), true, 'two CPUs will do');
});

test('match: first to the rounds needed wins; a draw gives nobody a point', () => {
  const match = createMatch(['human', 'cpu', 'off', 'cpu'], 2);
  recordRound(match, 3);
  recordRound(match, null);
  recordRound(match, 0);
  assert.deepEqual(match.wins, [1, 0, 0, 1]);
  assert.equal(match.rounds, 3);
  assert.equal(match.champion, null);
  recordRound(match, 3);
  assert.equal(match.champion, 3);
});

test('controls: the first two humans get the keyboard sets, and gamepads go first to humans without keys', () => {
  const labels = (seats: SeatKind[], pads: number[]): (string | null | undefined)[] =>
    assignControls(seats, pads).map((c) => (c ? controlsLabel(c) : undefined));

  assert.deepEqual(labels(['human', 'cpu', 'cpu', 'cpu'], []), ['ARROWS+ZXCV', undefined, undefined, undefined]);
  assert.deepEqual(labels(['human', 'human', 'off', 'off'], []), ['ARROWS+ZXCV', 'IJKL+QWER', undefined, undefined]);
  // By order among the humans, not by seat number.
  assert.deepEqual(labels(['cpu', 'human', 'off', 'human'], []), [undefined, 'ARROWS+ZXCV', undefined, 'IJKL+QWER']);
  // A gamepad is an alternative for a human who has keys...
  assert.deepEqual(labels(['human', 'human', 'off', 'off'], [0]), ['ARROWS+ZXCV OR PAD 1', 'IJKL+QWER', undefined, undefined]);
  // ...but a human without keys comes first.
  assert.deepEqual(labels(['human', 'human', 'human', 'human'], [0, 1]), ['ARROWS+ZXCV', 'IJKL+QWER', 'PAD 1', 'PAD 2']);
  assert.deepEqual(labels(['human', 'human', 'human', 'human'], [0, 1, 3]), ['ARROWS+ZXCV OR PAD 4', 'IJKL+QWER', 'PAD 1', 'PAD 2']);
  // Nothing to hold: the join screen says so.
  assert.deepEqual(labels(['human', 'human', 'human', 'cpu'], []), ['ARROWS+ZXCV', 'IJKL+QWER', null, undefined]);
});
