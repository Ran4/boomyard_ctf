/**
 * What is remembered between visits: the join screen as it was left (seats, mode, teams,
 * hurry, CPU level, rounds to win, and the mutators page) and whether the sound is off. Pure text
 * in and out; `main.ts` keeps it in the browser's localStorage, written whenever one of
 * them changes.
 */

import { CHAIN_LENGTH_MAX, CHAIN_LENGTH_MIN, SEATS } from './config.ts';
import { HURRIES, MAX_LEVEL, MAX_ROUNDS, MIN_LEVEL, MIN_ROUNDS, MODES, SEAT_CHOICES, TEAM_SETS, teamGroups } from './menu.ts';
import type { Menu } from './menu.ts';

/** The name it is stored under. Pages opened from disk can share one store, hence the game's name in it. */
export const SETTINGS_KEY = 'boomyard.settings';

/** The settings as text, to store. The cursor is not one of them: it starts on START every visit. */
export function settingsText(menu: Menu, muted: boolean): string {
  return JSON.stringify({
    seats: menu.seats,
    mode: menu.mode,
    // The groups themselves and not the place in the list, which may be reordered one day.
    teams: teamGroups(menu),
    hurry: menu.hurry,
    cpuLevel: menu.cpuLevel,
    roundsToWin: menu.roundsToWin,
    mutators: menu.mutators,
    muted,
  });
}

const whole = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

/**
 * Put stored settings back into the join screen. Each one is checked by itself, and one
 * that is missing or makes no sense (nothing stored yet, text from another version, text
 * somebody edited) leaves the menu's own value alone. Returns whether the sound is off.
 */
export function restoreSettings(menu: Menu, text: string | null): boolean {
  let stored: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return false;
    stored = parsed as Record<string, unknown>;
  } catch {
    return false;
  }

  const { seats, mode, teams, hurry, cpuLevel, roundsToWin, mutators, muted } = stored;
  if (Array.isArray(seats)) {
    for (let seat = 0; seat < SEATS; seat++) {
      const kind = SEAT_CHOICES.find((choice) => choice === seats[seat]);
      if (kind) menu.seats[seat] = kind;
    }
  }
  const storedMode = MODES.find((m) => m === mode);
  if (storedMode) menu.mode = storedMode;
  if (Array.isArray(teams)) {
    const set = TEAM_SETS.findIndex((s) => s.groups.length === teams.length && s.groups.every((group, seat) => group === teams[seat]));
    if (set >= 0) menu.teams = set;
  }
  const storedHurry = HURRIES.find((h) => h === hurry);
  if (storedHurry) menu.hurry = storedHurry;
  if (whole(cpuLevel, MIN_LEVEL, MAX_LEVEL)) menu.cpuLevel = cpuLevel;
  if (whole(roundsToWin, MIN_ROUNDS, MAX_ROUNDS)) menu.roundsToWin = roundsToWin;
  if (typeof mutators === 'object' && mutators !== null) {
    const { cuffMode, chainLength, randomEvents, dunceCap } = mutators as Record<string, unknown>;
    if (typeof cuffMode === 'boolean') menu.mutators.cuffMode = cuffMode;
    if (whole(chainLength, CHAIN_LENGTH_MIN, CHAIN_LENGTH_MAX)) menu.mutators.chainLength = chainLength;
    if (typeof randomEvents === 'boolean') menu.mutators.randomEvents = randomEvents;
    if (typeof dunceCap === 'boolean') menu.mutators.dunceCap = dunceCap;
  }
  return muted === true;
}
