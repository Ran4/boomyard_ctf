/** A match: rounds played with the same seats and teams until one side has won enough of them. */

import { CPU_LEVEL_DEFAULT, CUFF_MODE_PERCENT, SEATS, TUNING } from './config.ts';
import type { GameMode, HurryKind, SeatKind } from './sim/world.ts';

/** What can come up by chance as a match starts. Only one so far. */
export type RandomEvent = 'cuffMode';

/** Rules switched on for a whole match on the join screen. */
export interface Mutators {
  /** Each team's players chained together, every round. */
  cuffMode: boolean;
  /**
   * How many tiles apart a chain lets two players get, `CHAIN_LENGTH_MIN` to
   * `CHAIN_LENGTH_MAX`: cuff mode's chains, and the one the cuffs pickup closes. The round
   * gets it as `RoundSetup.cuffReach`.
   */
  chainLength: number;
  /** Let random events happen. */
  randomEvents: boolean;
  /** The travelling dunce cap: knock out yourself or a team-mate and you wear it, round after round. */
  dunceCap: boolean;
}

export const DEFAULT_MUTATORS: Readonly<Mutators> = { cuffMode: false, chainLength: TUNING.cuffReach, randomEvents: true, dunceCap: true };

export interface Match {
  seats: SeatKind[];
  mode: GameMode;
  /** What "HURRY!" brings in a battle or powder keg: the closing arena, or stop the music. */
  hurry: HurryKind;
  /** A group number per seat: who is with whom. Everyone alone is the usual battle. */
  teams: number[];
  roundsToWin: number;
  /** How strong the CPU players are, 1 (easiest) upwards. */
  cpuLevel: number;
  mutators: Mutators;
  /** The random event this match turned out to have, if any. */
  event: RandomEvent | null;
  /** Rounds won, by team. A team is named by its lowest seat; in a battle that is the player's own. */
  wins: number[];
  /** Rounds finished so far, draws included. */
  rounds: number;
  /** The team that has won the match, once one has. */
  champion: number | null;
  /**
   * The seat wearing the match's one dunce cap, or -1. Each round starts with it where the
   * last one left it (`RoundSetup.cap`); during a round the world moves it.
   */
  cap: number;
}

/** Is some team made of two or more of the seats taken? */
export function hasTeamOfTwo(seats: readonly SeatKind[], teams: readonly number[]): boolean {
  const size = new Map<number, number>();
  seats.forEach((kind, seat) => {
    if (kind !== 'off') size.set(teams[seat] ?? seat, (size.get(teams[seat] ?? seat) ?? 0) + 1);
  });
  return [...size.values()].some((n) => n >= 2);
}

/**
 * The random event a match gets. `roll` is a number from 0 up to (not including) 100.
 * Cuff mode comes up `CUFF_MODE_PERCENT` times in a hundred, in capture the flag with at
 * least one team of two - unless random events are off, or cuff mode is on anyway.
 */
export function rollEvent(mode: GameMode, seats: readonly SeatKind[], teams: readonly number[], mutators: Mutators, roll: number): RandomEvent | null {
  if (!mutators.randomEvents || mutators.cuffMode || mode !== 'ctf' || !hasTeamOfTwo(seats, teams)) return null;
  return roll < CUFF_MODE_PERCENT ? 'cuffMode' : null;
}

/**
 * @param roll for the random event: a number from 0 up to 100 (the caller's dice; the
 *   default never brings one)
 * @param hurry what "HURRY!" brings (capture the flag has none, whatever this says)
 */
export function createMatch(
  seats: readonly SeatKind[],
  roundsToWin: number,
  cpuLevel: number = CPU_LEVEL_DEFAULT,
  mode: GameMode = 'battle',
  teams: readonly number[] = [0, 1, 2, 3],
  mutators: Readonly<Mutators> = DEFAULT_MUTATORS,
  roll = 100,
  hurry: HurryKind = 'blocks',
): Match {
  return {
    seats: [...seats],
    mode,
    hurry,
    teams: [...teams],
    roundsToWin,
    cpuLevel,
    mutators: { ...mutators },
    event: rollEvent(mode, seats, teams, mutators, roll),
    wins: new Array<number>(SEATS).fill(0),
    rounds: 0,
    champion: null,
    cap: -1,
  };
}

/** Are the teams chained together this match, by the mutator or by chance? */
export const isCuffMode = (match: Match): boolean => match.mutators.cuffMode || match.event === 'cuffMode';

/** As a round ends: the dunce cap stays where the round left it (`World.cap`), for the next one. */
export function carryCap(match: Match, cap: number): void {
  match.cap = match.mutators.dunceCap ? cap : -1;
}

/** Count a finished round. A draw (`winner` null) gives nobody a point. */
export function recordRound(match: Match, winner: number | null): void {
  match.rounds++;
  if (winner === null) return;
  match.wins[winner]!++;
  if (match.wins[winner]! >= match.roundsToWin) match.champion = winner;
}
