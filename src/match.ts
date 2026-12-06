/** A match: rounds played with the same seats and teams until one side has won enough of them. */

import { CPU_LEVEL_DEFAULT, SEATS } from './config.ts';
import type { GameMode, SeatKind } from './sim/world.ts';

export interface Match {
  seats: SeatKind[];
  mode: GameMode;
  /** A group number per seat: the teams of capture the flag. In a battle everyone is alone. */
  teams: number[];
  roundsToWin: number;
  /** How strong the CPU players are, 1 (easiest) upwards. */
  cpuLevel: number;
  /** Rounds won, by team. A team is named by its lowest seat; in a battle that is the player's own. */
  wins: number[];
  /** Rounds finished so far, draws included. */
  rounds: number;
  /** The team that has won the match, once one has. */
  champion: number | null;
}

export function createMatch(
  seats: readonly SeatKind[],
  roundsToWin: number,
  cpuLevel: number = CPU_LEVEL_DEFAULT,
  mode: GameMode = 'battle',
  teams: readonly number[] = [0, 1, 2, 3],
): Match {
  return { seats: [...seats], mode, teams: [...teams], roundsToWin, cpuLevel, wins: new Array<number>(SEATS).fill(0), rounds: 0, champion: null };
}

/** Count a finished round. A draw (`winner` null) gives nobody a point. */
export function recordRound(match: Match, winner: number | null): void {
  match.rounds++;
  if (winner === null) return;
  match.wins[winner]!++;
  if (match.wins[winner]! >= match.roundsToWin) match.champion = winner;
}
