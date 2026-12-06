/**
 * Every gameplay number lives here, so the feel can be tuned in one place.
 *
 * The simulation runs at a fixed 60 ticks per second and uses integers only:
 * distances are in sub-units, 256 to a tile, so 16 to a screen pixel.
 *
 * "Measured" below means: read frame by frame from the owner's own cartridge dump of the
 * 16-bit game this one is modelled on, running in an emulator (December 2026). Only these
 * mechanics numbers were taken from it. "Mine" means a choice made for this game.
 */

export const TICK_HZ = 60;
export const TILE = 256;
export const HALF = TILE / 2;

/** Arena size in tiles, including the one-tile border wall. Both must be odd. Mine. */
export const COLS = 17;
export const ROWS = 15;

export const TUNING = {
  /** Walking speed in sub-units per tick. Measured: 1.25 px per frame, no acceleration. */
  baseSpeed: 20,
  /** Extra speed per speed pickup (not applied yet). Measured for the first pickup: +0.25 px. */
  speedPerPickup: 4,

  /**
   * Lane snapping, as measured. With T the tile under the player's centre:
   *  - the tile ahead is open: walk on at full speed and, in the same tick, drift across
   *    towards T's centre line at full speed too - a diagonal cut round the corner;
   *  - the tile ahead is blocked: walk on only as far as T's centre, and still drift across
   *    to T's centre line (so pressing into a pillar off-centre lines you up, no more);
   *  - the tile ahead is the outer wall: no drift at all.
   * Whether crates and bombs ahead give the same drift as pillars was not measured; here
   * they do.
   *
   * Two directions held (measured with less certainty): the direction you are facing keeps
   * going until the other one's lane opens from the tile you are in, then that one takes
   * over - "turn at the first opening". This flag is the odd part: while the direction you
   * face is held and completely blocked, the other key is ignored until you let go.
   */
  blockedFacingKeyWins: true,

  /** Ticks from the button press to the first tick of the blast. Measured: 120 (2.0 s). */
  bombFuseTicks: 120,
  /** A bomb caught in a blast goes off this many ticks after that blast began. Measured: 7. */
  chainDelayTicks: 7,
  /** How long a blast is on screen and deadly, at full length from its first tick. Measured: 31. */
  flameTicks: 31,
  /**
   * Ticks from the blast until a crate is gone and its pickup shows. Measured: 44, so the
   * crate outlasts the blast by 13 ticks. It stays solid meanwhile (mine; not measured).
   */
  crateBurnTicks: 44,

  /** Measured: one bomb, and a blast two tiles long each way. */
  startBombs: 1,
  startRange: 2,
  /** Mine; the cap was not measured. */
  maxBombs: 8,

  /** Ticks at the start of a round before anyone can move. Measured: about 152. */
  roundStartTicks: 152,
  /** Length of the knocked-out animation. Measured: about 118. */
  deathTicks: 118,
  /**
   * Ticks between the deciding knock-out and the end of the round. Measured: 256. A
   * knock-out inside this window still counts (mine; not measured).
   */
  roundEndDelayTicks: 256,

  /** Share of the free tiles that start with a crate on them. Mine. */
  crateFill: 0.8,
};

export const POWERUPS = [
  'bomb', // one more bomb at a time
  'fire', // longer blast
  'speed', // walk faster
  'kick', // kick bombs along the lane
  'mitt', // pick up and throw bombs
  'remote', // set bombs off by hand
  'pierce', // blast goes through crates
  'shield', // survive one blast
  'ghost', // walk through crates
  'jinx', // random handicap
] as const;

export type PowerupKind = (typeof POWERUPS)[number];

/** How many of each pickup are hidden under the crates each round. Mine. */
export const POWERUP_COUNTS: Record<PowerupKind, number> = {
  bomb: 10,
  fire: 10,
  speed: 6,
  kick: 3,
  mitt: 2,
  remote: 1,
  pierce: 1,
  shield: 2,
  ghost: 1,
  jinx: 3,
};

export const POWERUP_LABELS: Record<PowerupKind, string> = {
  bomb: '+1 Bomb',
  fire: 'Blast',
  speed: 'Speed',
  kick: 'Kick',
  mitt: 'Mitt',
  remote: 'Remote',
  pierce: 'Pierce',
  shield: 'Shield',
  ghost: 'Ghost',
  jinx: 'Jinx',
};
