/**
 * The join screen: one row per seat (off, player or CPU), then mode, teams, hurry, CPU
 * level, rounds to win, mutators and start. The mutators row opens a page of its own: cuff mode,
 * how long a chain is, whether random events can happen, and the dunce cap. There is a single cursor
 * that every keyboard set and gamepad moves. Pure data and functions; `render/renderer.ts`
 * draws it and `main.ts` feeds it presses.
 */

import { CHAIN_LENGTH_MAX, CHAIN_LENGTH_MIN, CPU_LEVELS, CPU_LEVEL_DEFAULT, SEATS } from './config.ts';
import { DEFAULT_MUTATORS } from './match.ts';
import type { Mutators } from './match.ts';
import { DEFAULT_SEATS } from './sim/world.ts';
import type { GameMode, HurryKind, SeatKind } from './sim/world.ts';

/** The three choices for a seat, in the order they are shown left to right. */
export const SEAT_CHOICES: readonly SeatKind[] = ['off', 'human', 'cpu'];
export const SEAT_CHOICE_LABELS: Record<SeatKind, string> = { off: 'OFF', human: 'PLAYER', cpu: 'CPU' };

export const MODES: readonly GameMode[] = ['battle', 'ctf', 'keg'];
export const MODE_LABELS: Record<GameMode, string> = { battle: 'BATTLE', ctf: 'CAPTURE THE FLAG', keg: 'POWDER KEG' };

/** What "HURRY!" brings in a battle (and in powder keg): the closing arena, or stop the music. Capture the flag has neither. */
export const HURRIES: readonly HurryKind[] = ['blocks', 'music'];
export const HURRY_LABELS: Record<HurryKind, string> = { blocks: 'BLOCKS', music: 'MUSIC' };

/** Does this mode have a "HURRY!" (and so a HURRY row that does something)? */
export const hasHurry = (mode: GameMode): boolean => mode !== 'ctf';

/**
 * Who is with whom: a group number per seat, seats with the same number being one team of
 * up to three. Every way of making two teams out of four seats, and everyone alone (which
 * is also how three or four teams are made). In a battle, anything but everyone alone is
 * a team battle.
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
export const ROW_HURRY = SEATS + 2;
export const ROW_LEVEL = SEATS + 3;
export const ROW_ROUNDS = SEATS + 4;
export const ROW_MUTATORS = SEATS + 5;
export const ROW_START = SEATS + 6;
export const MENU_ROWS = SEATS + 7;

/** The rows of the mutators page. */
export const MUT_CUFFS = 0;
export const MUT_CHAIN = 1;
export const MUT_EVENTS = 2;
export const MUT_CAP = 3;
export const MUT_BACK = 4;
export const MUT_ROWS = 5;

export const MIN_ROUNDS = 1;
export const MAX_ROUNDS = 9;
/** CPU levels run from 1 to the strongest one built; 5 is kept for a stronger one to come. */
export const MIN_LEVEL = 1;
export const MAX_LEVEL = CPU_LEVELS.length;

export type MenuPress = 'up' | 'down' | 'left' | 'right' | 'confirm';

export interface Menu {
  /** The join screen itself, or its mutators page. */
  page: 'join' | 'mutators';
  /** The row the cursor is on: 0..3 a seat, then mode, teams, hurry, CPU level, rounds to win, mutators, start. */
  cursor: number;
  /** The row the cursor is on in the mutators page. */
  mutCursor: number;
  seats: SeatKind[];
  mode: GameMode;
  /** Index into `TEAM_SETS`. */
  teams: number;
  /** What "HURRY!" brings. Kept as it is in capture the flag, where the row does nothing. */
  hurry: HurryKind;
  /** How strong the CPU players are, 1 (easiest) upwards. */
  cpuLevel: number;
  /** Rounds to win the match; in capture the flag, captures. */
  roundsToWin: number;
  mutators: Mutators;
}

export function createMenu(): Menu {
  return {
    page: 'join',
    cursor: ROW_START,
    mutCursor: MUT_CUFFS,
    seats: [...DEFAULT_SEATS],
    mode: 'battle',
    teams: 0,
    hurry: 'blocks',
    cpuLevel: CPU_LEVEL_DEFAULT,
    roundsToWin: 3,
    mutators: { ...DEFAULT_MUTATORS },
  };
}

/** The group of each seat for the round: the chosen team set. */
export const teamGroups = (menu: Menu): readonly number[] => TEAM_SETS[menu.teams]!.groups;

/** What the mutators row says on the join screen: the first of them that is on. */
export function mutatorsLabel(menu: Menu): string {
  if (menu.mutators.cuffMode) return 'CUFF MODE';
  if (menu.mutators.randomEvents) return 'RANDOM EVENTS';
  return menu.mutators.dunceCap ? 'DUNCE CAP' : 'NONE';
}

/** The team a seat is on, named by the lowest taken seat in it (which gives its colour); -1 for an empty seat. */
export function teamOfSeat(menu: Menu, seat: number): number {
  if (menu.seats[seat] === 'off') return -1;
  const groups = teamGroups(menu);
  return menu.seats.findIndex((kind, other) => kind !== 'off' && groups[other] === groups[seat]);
}

/** A match needs two sides: two teams with someone in them (everyone alone: two seats taken). */
export function canStart(menu: Menu): boolean {
  const teams = new Set<number>();
  for (let seat = 0; seat < SEATS; seat++) if (menu.seats[seat] !== 'off') teams.add(teamOfSeat(menu, seat));
  return teams.size >= 2;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Apply one press. Up and down move the cursor and wrap round; left and right change the
 * row under it and stop at either end. On the mutators row, right or the button opens the
 * mutators page. Returns true when the press asks to start the match.
 */
export function pressMenu(menu: Menu, press: MenuPress): boolean {
  if (menu.page === 'mutators') {
    pressMutators(menu, press);
    return false;
  }
  if (menu.cursor === ROW_MUTATORS && (press === 'right' || press === 'confirm')) {
    menu.page = 'mutators';
    menu.mutCursor = MUT_CUFFS;
    return false;
  }
  switch (press) {
    case 'up':
    case 'down': {
      const by = press === 'down' ? 1 : MENU_ROWS - 1;
      menu.cursor = (menu.cursor + by) % MENU_ROWS;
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
      } else if (menu.cursor === ROW_HURRY) {
        if (hasHurry(menu.mode)) menu.hurry = HURRIES[clamp(HURRIES.indexOf(menu.hurry) + by, 0, HURRIES.length - 1)]!;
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

/**
 * The mutators page: up and down move; left, right and the button switch a mutator on and
 * off; BACK goes back. The chain's length is a number like the join screen's: left and
 * right change it and stop at either end, and the button leaves it alone.
 */
function pressMutators(menu: Menu, press: MenuPress): void {
  if (press === 'up' || press === 'down') {
    menu.mutCursor = (menu.mutCursor + (press === 'down' ? 1 : MUT_ROWS - 1)) % MUT_ROWS;
    return;
  }
  if (menu.mutCursor === MUT_BACK) {
    if (press === 'confirm' || press === 'left') menu.page = 'join';
    return;
  }
  if (menu.mutCursor === MUT_CHAIN) {
    if (press !== 'confirm') menu.mutators.chainLength = clamp(menu.mutators.chainLength + (press === 'right' ? 1 : -1), CHAIN_LENGTH_MIN, CHAIN_LENGTH_MAX);
    return;
  }
  const on = press === 'confirm' ? undefined : press === 'right';
  if (menu.mutCursor === MUT_CUFFS) menu.mutators.cuffMode = on ?? !menu.mutators.cuffMode;
  else if (menu.mutCursor === MUT_EVENTS) menu.mutators.randomEvents = on ?? !menu.mutators.randomEvents;
  else menu.mutators.dunceCap = on ?? !menu.mutators.dunceCap;
}
