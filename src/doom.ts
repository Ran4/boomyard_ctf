/**
 * Your character gives up first: who looks doomed. A player is doomed when walking can no
 * longer get them clear of the blast coming to their tile (`doomedOnFoot`), found so at
 * `DOOM.inARow` checks running, one every `DOOM.checkEvery` ticks; their eyes go wide while
 * they still steer. One check that finds a way out - a kick, a punch, a flop or luck after
 * all - and they look as ever. Knocked out, they keep the look they had, so it flashes with
 * them; back in capture the flag, they come back without it.
 *
 * For the screen only: the world never sees this. Pure, so it can be tested in node.
 */

import { DOOM, SEATS } from './config.ts';
import { doomedOnFoot } from './sim/ai.ts';
import type { World } from './sim/world.ts';

export interface DoomWatch {
  /** By seat: checks running that found the player doomed. */
  streak: number[];
  /** By seat: looks doomed. */
  doomed: boolean[];
  /** By seat: was standing at the last look. */
  alive: boolean[];
}

export function createDoomWatch(): DoomWatch {
  return { streak: new Array<number>(SEATS).fill(0), doomed: new Array<boolean>(SEATS).fill(false), alive: new Array<boolean>(SEATS).fill(true) };
}

/** Once a tick, after `step`. */
export function watchDoom(watch: DoomWatch, w: World): void {
  for (const p of w.players) {
    const seat = p.id;
    if (!p.alive) {
      watch.streak[seat] = 0;
      watch.alive[seat] = false;
      continue;
    }
    if (!watch.alive[seat]) {
      watch.alive[seat] = true;
      watch.doomed[seat] = false;
    }
    if (w.tick % DOOM.checkEvery !== 0) continue;
    if (doomedOnFoot(w, seat)) {
      watch.streak[seat]!++;
      if (watch.streak[seat]! >= DOOM.inARow) watch.doomed[seat] = true;
    } else {
      watch.streak[seat] = 0;
      watch.doomed[seat] = false;
    }
  }
}
