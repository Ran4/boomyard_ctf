/**
 * The join screen: one row per seat (off, player or CPU), then mode, teams (capture the
 * flag only), CPU level, rounds to win, and start. There is a single cursor that every
 * keyboard set and gamepad moves. Pure data and functions; `render/renderer.ts` draws it
 * and `main.ts` feeds it presses.
 */

import { CPU_LEVELS, CPU_LEVEL_DEFAULT, SEATS } from './config.ts';
import { DEFAULT_SEATS } from './sim/world.ts';
import type { GameMode, SeatKind } from './sim/world.ts';

/** The three choices for a seat, in the order they are shown left to right. */
export const SEAT_CHOICES: readonly SeatKind[] = ['off', 'human', 'cpu'];
export const SEAT_CHOICE_LABELS: Record<SeatKind, string> = { off: 'OFF', human: 'PLAYER', cpu: 'CPU' };

export const MODES: readonly GameMode[] = ['battle', 'ctf'];
export const MODE_LABELS: Record<GameMode, string> = { battle: 'BATTLE', ctf: 'CAPTURE THE FLAG' };

/**
 * Who is with whom in capture the flag: a group number per seat, seats with the same
 * number being one team of up to three. Every way of making two teams out of four seats,
 * and everyone alone (which is also how three or four teams are made).
 */
export const TEAM_SETS: ReadonlyArray<{ label: string; groups: readonly number[] }> = [
  { label: 'EVERYONE ALONE', groups: [0, 1, 2, 3] },
  { label: '1+2 V 3+4', groups: [0, 0, 2, 2] },
  { label: '1+3 V 2+4', groups: [0, 1, 0, 1] },
  { label: '1+4 V 2+3', groups: [0, 1, 1, 0] },
  { label: '1+2+3 V 4', groups: [0, 0, 0, 3] },
  { label: '1+2+4 V 3', groups: [0, 0, 2, 0] },
  { label: '1+3+4 V 2', groups: [0, 1, 0, 0] },
  { label: '2+3+4 V 1', groups: [0, 1, 1, 1] },
];

export const ROW_MODE = SEATS;
export const ROW_TEAMS = SEATS + 1;
export const ROW_LEVEL = SEATS + 2;
export const ROW_ROUNDS = SEATS + 3;
export const ROW_START = SEATS + 4;
export const MENU_ROWS = SEATS + 5;

export const MIN_ROUNDS = 1;
export const MAX_ROUNDS = 9;
/** CPU levels run from 1 to the strongest one built; 5 is kept for a stronger one to come. */
export const MIN_LEVEL = 1;
export const MAX_LEVEL = CPU_LEVELS.length;

export type MenuPress = 'up' | 'down' | 'left' | 'right' | 'confirm';

export interface Menu {
  /** The row the cursor is on: 0..3 a seat, then mode, teams, CPU level, rounds to win, start. */
  cursor: number;
  seats: SeatKind[];
  mode: GameMode;
  /** Index into `TEAM_SETS`. Only matters in capture the flag. */
  teams: number;
  /** How strong the CPU players are, 1 (easiest) upwards. */
  cpuLevel: number;
  /** Rounds to win the match; in capture the flag, captures. */
  roundsToWin: number;
}

export function createMenu(): Menu {
  return { cursor: ROW_START, seats: [...DEFAULT_SEATS], mode: 'battle', teams: 0, cpuLevel: CPU_LEVEL_DEFAULT, roundsToWin: 3 };
}

/** The group of each seat for the round: the chosen team set in capture the flag, everyone alone in a battle. */
export const teamGroups = (menu: Menu): readonly number[] => TEAM_SETS[menu.mode === 'ctf' ? menu.teams : 0]!.groups;

/** The team a seat is on, named by the lowest taken seat in it (which gives its colour); -1 for an empty seat. */
export function teamOfSeat(menu: Menu, seat: number): number {
  if (menu.seats[seat] === 'off') return -1;
  const groups = teamGroups(menu);
  return menu.seats.findIndex((kind, other) => kind !== 'off' && groups[other] === groups[seat]);
}

/** A match needs two sides: two seats taken, and in capture the flag two teams with someone in them. */
export function canStart(menu: Menu): boolean {
  const teams = new Set<number>();
  for (let seat = 0; seat < SEATS; seat++) if (menu.seats[seat] !== 'off') teams.add(teamOfSeat(menu, seat));
  return teams.size >= 2;
}

/** The teams row is only there in capture the flag. */
const rowShown = (menu: Menu, row: number): boolean => row !== ROW_TEAMS || menu.mode === 'ctf';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Apply one press. Up and down move the cursor and wrap round; left and right change the
 * row under it and stop at either end. Returns true when the press asks to start the match.
 */
export function pressMenu(menu: Menu, press: MenuPress): boolean {
  switch (press) {
    case 'up':
    case 'down': {
      const by = press === 'down' ? 1 : MENU_ROWS - 1;
      do menu.cursor = (menu.cursor + by) % MENU_ROWS;
      while (!rowShown(menu, menu.cursor));
      return false;
    }
    case 'left':
    case 'right': {
      const by = press === 'right' ? 1 : -1;
      if (menu.cursor < SEATS) {
        const at = SEAT_CHOICES.indexOf(menu.seats[menu.cursor]!);
        menu.seats[menu.cursor] = SEAT_CHOICES[clamp(at + by, 0, SEAT_CHOICES.length - 1)]!;
      } else if (menu.cursor === ROW_MODE) {
        menu.mode = MODES[clamp(MODES.indexOf(menu.mode) + by, 0, MODES.length - 1)]!;
      } else if (menu.cursor === ROW_TEAMS) {
        menu.teams = clamp(menu.teams + by, 0, TEAM_SETS.length - 1);
      } else if (menu.cursor === ROW_LEVEL) {
        menu.cpuLevel = clamp(menu.cpuLevel + by, MIN_LEVEL, MAX_LEVEL);
      } else if (menu.cursor === ROW_ROUNDS) {
        menu.roundsToWin = clamp(menu.roundsToWin + by, MIN_ROUNDS, MAX_ROUNDS);
      }
      return false;
    }
    case 'confirm':
      return canStart(menu);
  }
}
