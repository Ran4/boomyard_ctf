import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assignControls, controlsLabel } from '../src/controls.ts';
import { createMatch, recordRound } from '../src/match.ts';
import { CPU_LEVELS, CPU_LEVEL_DEFAULT } from '../src/config.ts';
import {
  MAX_LEVEL,
  MAX_ROUNDS,
  MENU_ROWS,
  MIN_LEVEL,
  MIN_ROUNDS,
  ROW_LEVEL,
  ROW_MODE,
  ROW_ROUNDS,
  ROW_START,
  ROW_TEAMS,
  TEAM_SETS,
  canStart,
  createMenu,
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
  // All the way round. In a battle there is no teams row to stop on.
  const stops: number[] = [];
  for (let i = 0; i < MENU_ROWS - 1; i++) {
    press(menu, 'down');
    stops.push(menu.cursor);
  }
  assert.equal(menu.cursor, ROW_START);
  assert.ok(!stops.includes(ROW_TEAMS));
});

test('join screen: mode is battle or capture the flag, and the teams row is there only for the flag', () => {
  const menu = createMenu();
  assert.equal(menu.mode, 'battle');
  menu.cursor = ROW_MODE;
  press(menu, 'left');
  assert.equal(menu.mode, 'battle', 'left stops at battle');
  press(menu, 'right', 'right');
  assert.equal(menu.mode, 'ctf', 'right stops at capture the flag');
  press(menu, 'down');
  assert.equal(menu.cursor, ROW_TEAMS);
  assert.equal(TEAM_SETS[menu.teams]!.label, 'EVERYONE ALONE');
  for (let i = 0; i < 20; i++) press(menu, 'right');
  assert.equal(menu.teams, TEAM_SETS.length - 1);
  for (let i = 0; i < 20; i++) press(menu, 'left');
  assert.equal(menu.teams, 0);
  press(menu, 'down');
  assert.equal(menu.cursor, ROW_LEVEL);
  press(menu, 'up', 'up');
  assert.equal(menu.cursor, ROW_MODE);
  press(menu, 'left', 'down');
  assert.equal(menu.cursor, ROW_LEVEL, 'back in a battle the teams row is skipped again');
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
  // In a battle teams count for nothing.
  menu.mode = 'battle';
  assert.deepEqual(teamGroups(menu), [0, 1, 2, 3]);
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
  assert.equal(canStart(menu), true, 'the same two seats are enough for a battle');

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
  press(menu, 'up', 'up');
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
  press(menu, 'up');
  assert.equal(menu.cursor, ROW_ROUNDS);
  for (let i = 0; i < 20; i++) press(menu, 'left');
  assert.equal(menu.roundsToWin, MIN_ROUNDS);
  for (let i = 0; i < 20; i++) press(menu, 'right');
  assert.equal(menu.roundsToWin, MAX_ROUNDS);
  // Left and right on START do nothing.
  press(menu, 'down', 'left', 'right');
  assert.equal(menu.roundsToWin, MAX_ROUNDS);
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
