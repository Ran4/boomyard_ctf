import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MUT_CHAIN, ROW_MODE, ROW_MUTATORS, ROW_START, TEAM_SETS, createMenu, pressMenu } from '../src/menu.ts';
import type { Menu, MenuPress } from '../src/menu.ts';
import { SETTINGS_KEY, restoreSettings, settingsText } from '../src/settings.ts';

function press(menu: Menu, ...presses: MenuPress[]): void {
  for (const p of presses) pressMenu(menu, p);
}

/** The settings of a menu, without where its cursor is. */
const chosen = (menu: Menu): object => ({
  seats: menu.seats,
  mode: menu.mode,
  teams: menu.teams,
  hurry: menu.hurry,
  cpuLevel: menu.cpuLevel,
  roundsToWin: menu.roundsToWin,
  mutators: menu.mutators,
});

test('settings: the join screen comes back as it was left, and so does sound off', () => {
  const left = createMenu();
  left.seats = ['human', 'human', 'off', 'cpu'];
  left.mode = 'ctf';
  left.teams = TEAM_SETS.findIndex((set) => set.label === '1+3 V 2+4');
  left.hurry = 'music';
  left.cpuLevel = 4;
  left.roundsToWin = 7;
  left.mutators = { cuffMode: true, chainLength: 7, randomEvents: false, dunceCap: false };

  const back = createMenu();
  assert.equal(restoreSettings(back, settingsText(left, true)), true, 'sound was off');
  assert.deepEqual(chosen(back), chosen(left));
  assert.equal(restoreSettings(createMenu(), settingsText(left, false)), false, 'sound was on');
  assert.equal(settingsText(back, true), settingsText(left, true), 'and stored again it is the same text');
  assert.ok(SETTINGS_KEY.startsWith('boomyard'), 'stored under the game\'s own name');
});

test('settings: the cursor is not one of them - a visit starts on START, on the join screen itself', () => {
  const left = createMenu();
  left.cursor = ROW_MUTATORS;
  press(left, 'confirm', 'down');
  assert.equal(left.page, 'mutators');
  const before = settingsText(left, false);
  press(left, 'up', 'down', 'down');
  assert.equal(settingsText(left, false), before, 'moving the cursor changes nothing that is stored');

  const back = createMenu();
  restoreSettings(back, before);
  assert.equal(back.page, 'join');
  assert.equal(back.cursor, ROW_START);
});

test('settings: every press that changes something changes what is stored', () => {
  const menu = createMenu();
  const texts = new Set([settingsText(menu, false)]);
  const changed = (what: string): void => {
    const text = settingsText(menu, false);
    assert.ok(!texts.has(text), what);
    texts.add(text);
  };
  press(menu, 'down', 'left'); // seat 0 off
  changed('a seat');
  menu.cursor = ROW_MODE;
  press(menu, 'right', 'right');
  changed('mode');
  press(menu, 'down', 'right');
  changed('teams');
  press(menu, 'down', 'right');
  changed('hurry');
  press(menu, 'down', 'right');
  changed('CPU level');
  press(menu, 'down', 'right');
  changed('rounds to win');
  press(menu, 'down', 'confirm', 'confirm');
  changed('cuff mode');
  press(menu, 'down', 'left');
  assert.equal(menu.mutCursor, MUT_CHAIN);
  changed('chain length');
  press(menu, 'down', 'confirm');
  changed('random events');
  assert.notEqual(settingsText(menu, true), settingsText(menu, false), 'sound off');
});

test('settings: nothing stored, or nonsense, leaves the join screen as it starts', () => {
  const fresh = chosen(createMenu());
  for (const text of [null, '', 'not json', 'null', '7', '"ctf"', '[]', '{}', '{"seats":7,"mode":7,"teams":7,"mutators":7}']) {
    const menu = createMenu();
    assert.equal(restoreSettings(menu, text), false, String(text));
    assert.deepEqual(chosen(menu), fresh, String(text));
  }
});

test('settings: each one is checked by itself - a bad one keeps the usual choice, the rest still count', () => {
  const menu = createMenu();
  const muted = restoreSettings(
    menu,
    JSON.stringify({
      seats: ['off', 'wizard', 'human'], // one unknown kind, one seat missing
      mode: 'race',
      teams: [0, 0, 1, 1], // not written the way any team set is
      hurry: 'lava',
      cpuLevel: 5, // not built yet
      roundsToWin: 2.5,
      mutators: { cuffMode: true, chainLength: 9, randomEvents: 'yes', dunceCap: 0, lowGravity: true },
      muted: 'yes',
    }),
  );
  assert.equal(muted, false);
  assert.deepEqual(menu.seats, ['off', 'cpu', 'human', 'cpu']);
  assert.equal(menu.mode, 'battle');
  assert.equal(menu.teams, 0);
  assert.equal(menu.hurry, 'blocks');
  assert.equal(menu.cpuLevel, 2);
  assert.equal(menu.roundsToWin, 3);
  assert.deepEqual(menu.mutators, { cuffMode: true, chainLength: 4, randomEvents: true, dunceCap: true }, 'and nothing unknown is let in');

  // Out of range either way.
  for (const [cpuLevel, roundsToWin, chainLength] of [[0, 0, 0], [99, 10, 9], [-1, -3, -4], ['4', '9', '8'], [2.5, 2.5, 2.5]]) {
    const other = createMenu();
    restoreSettings(other, JSON.stringify({ cpuLevel, roundsToWin, mode: 'ctf', mutators: { chainLength } }));
    assert.equal(other.cpuLevel, 2);
    assert.equal(other.roundsToWin, 3);
    assert.equal(other.mutators.chainLength, 4);
    assert.equal(other.mode, 'ctf');
  }
  // What was stored before the chain had a length to choose, or the dunce cap was a choice: the usual ones.
  const older = createMenu();
  restoreSettings(older, JSON.stringify({ mutators: { cuffMode: true, randomEvents: false } }));
  assert.deepEqual(older.mutators, { cuffMode: true, chainLength: 4, randomEvents: false, dunceCap: true });
  for (let chainLength = 1; chainLength <= 8; chainLength++) {
    const each = createMenu();
    restoreSettings(each, JSON.stringify({ mutators: { chainLength } }));
    assert.equal(each.mutators.chainLength, chainLength);
  }
});

test('settings: teams are stored as who is with whom, so every team set finds its way back', () => {
  for (let teams = 0; teams < TEAM_SETS.length; teams++) {
    const left = createMenu();
    left.teams = teams;
    const text = settingsText(left, false);
    assert.deepEqual(JSON.parse(text).teams, TEAM_SETS[teams]!.groups);
    const back = createMenu();
    back.teams = (teams + 1) % TEAM_SETS.length;
    restoreSettings(back, text);
    assert.equal(back.teams, teams, TEAM_SETS[teams]!.label);
  }
});
