/** Small seeded generator (mulberry32) so a round can be replayed from its seed. */
export interface Rng {
  /** Float in [0, 1). */
  next(): number;
  /** Integer in [0, n). */
  int(n: number): number;
  shuffle<T>(items: T[]): T[];
}

/**
 * The generator as two plain functions on a 32-bit state word, for callers that keep
 * their state as data (the world, the CPU players): advance with `rngStep`, read the
 * value that belongs to a state with `rngValue`.
 */
export const rngStep = (state: number): number => (state + 0x6d2b79f5) >>> 0;

/** Integer in [0, 2^32). */
export function rngValue(state: number): number {
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

export function createRng(seed: number): Rng {
  let s = seed >>> 0;
  const next = (): number => {
    s = rngStep(s);
    return rngValue(s) / 4294967296;
  };
  const int = (n: number): number => Math.floor(next() * n);
  const shuffle = <T>(items: T[]): T[] => {
    for (let i = items.length - 1; i > 0; i--) {
      const j = int(i + 1);
      const tmp = items[i]!;
      items[i] = items[j]!;
      items[j] = tmp;
    }
    return items;
  };
  return { next, int, shuffle };
}
