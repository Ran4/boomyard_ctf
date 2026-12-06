/**
 * Which keyboard set and gamepad each human seat is played with. Pure, so it can be
 * tested; `input.ts` reads the actual devices.
 */

import type { SeatKind } from './sim/world.ts';

/** The keyboard sets, in the order humans get them. Player one's is fixed by the project rules. */
export const KEY_SET_LABELS = ['ARROWS+ZXCV', 'IJKL+QWER'] as const;

export interface SeatControls {
  /** Index into the keyboard sets, or null. */
  keys: number | null;
  /** Gamepad index, or null. */
  pad: number | null;
}

/**
 * The first human (in seat order) gets the first keyboard set and the second human the
 * second. Connected gamepads go first to the humans who have no keys, then to the other
 * two, so that with four humans and two gamepads everybody has something to hold.
 * Seats that are off or CPU get null.
 */
export function assignControls(seats: readonly SeatKind[], pads: readonly number[]): (SeatControls | null)[] {
  const out: (SeatControls | null)[] = seats.map(() => null);
  const humans: number[] = [];
  seats.forEach((kind, seat) => {
    if (kind === 'human') humans.push(seat);
  });
  const sets = KEY_SET_LABELS.length;
  humans.forEach((seat, n) => {
    out[seat] = { keys: n < sets ? n : null, pad: null };
  });
  [...humans.slice(sets), ...humans.slice(0, sets)].forEach((seat, n) => {
    if (n < pads.length) out[seat]!.pad = pads[n]!;
  });
  return out;
}

/** Short text for the join screen, or null when a human seat has nothing to play with. */
export function controlsLabel(c: SeatControls): string | null {
  const parts: string[] = [];
  if (c.keys !== null) parts.push(KEY_SET_LABELS[c.keys]!);
  if (c.pad !== null) parts.push(`PAD ${c.pad + 1}`);
  return parts.length > 0 ? parts.join(' OR ') : null;
}
