/**
 * Fast forward: when the last human player is out and the round goes on without them (the
 * CPUs still fighting it out), the round runs at `FAST_FORWARD.speed` for as long as a
 * human holds one of the four buttons down, and at its own pace again when they let go.
 * Out means out for good: in capture the flag a human coming back keeps the round at its
 * own pace. For the first `FAST_FORWARD.afterTicks` after the last human went down a held
 * button does not count.
 *
 * Only the clock that feeds the simulation runs faster: the world never sees this. Pure, so
 * it can be tested in node.
 */

import { FAST_FORWARD } from './config.ts';
import type { World } from './sim/world.ts';

/** There are human players, and none of them is standing or coming back this round. */
export function humansOut(w: World): boolean {
  const humans = w.players.filter((p) => !p.cpu);
  return humans.length > 0 && humans.every((p) => !p.alive && p.respawnIn === 0);
}

/** Whether the round runs fast now, with buttons held down by seat as `Controls.held` gives them. */
export function fastForward(w: World, held: readonly boolean[]): boolean {
  if (w.phase === 'over' || !humansOut(w)) return false;
  const humans = w.players.filter((p) => !p.cpu);
  if (humans.some((p) => p.deadTicks < FAST_FORWARD.afterTicks)) return false;
  return humans.some((p) => held[p.id] === true);
}
