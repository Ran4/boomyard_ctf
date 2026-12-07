/**
 * The game simulation: pure, deterministic, no DOM. `step` advances one tick.
 * Rendering, input and the CPU players live elsewhere and only read this state.
 */

import { COLS, HALF, JINXES, POWERUPS, POWERUP_COUNTS, ROWS, SEATS, TICK_HZ, TILE, TUNING } from '../config.ts';
import type { JinxKind, PowerupKind } from '../config.ts';
import { createRng, rngStep, rngValue } from './rng.ts';
import type { Rng } from './rng.ts';

export const FLOOR = 0;
export const WALL = 1;
export const CRATE = 2;

export const UP = 0;
export const RIGHT = 1;
export const DOWN = 2;
export const LEFT = 3;
export type Dir = 0 | 1 | 2 | 3;
export const DIRS: readonly Dir[] = [UP, RIGHT, DOWN, LEFT];
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;
export const opposite = (d: Dir): Dir => ((d + 2) % 4) as Dir;

/** Bits of `flameMask`: which neighbours a blast tile connects to. */
export const maskBit = (d: Dir): number => 1 << d;

/** Who sits in a seat. Seat 0 is player one, top-left. */
export type SeatKind = 'off' | 'human' | 'cpu';
export const DEFAULT_SEATS: readonly SeatKind[] = ['human', 'cpu', 'cpu', 'cpu'];

/**
 * 'battle': last one standing. 'ctf': capture the flag, in teams. 'keg': powder keg, a
 * battle in which bombs are laid unlit and all go off together (`TUNING.kegBuildTicks`).
 */
export type GameMode = 'battle' | 'ctf' | 'keg';

/**
 * What "HURRY!" brings in a battle: 'blocks', the arena closing in; or 'music', stop the
 * music - musical chairs with cushions, a wall block for whoever is left standing.
 */
export type HurryKind = 'blocks' | 'music';

export interface RoundSetup {
  mode?: GameMode;
  /** What "HURRY!" brings (not in capture the flag). Left out, the closing arena. */
  hurry?: HurryKind;
  /**
   * A group number for each seat; seats with the same number are one team. Left out,
   * everybody is a team of one. In a battle that is the usual everyone for themselves;
   * with teams it is a team battle, the last team standing taking the round.
   */
  teams?: readonly number[];
  /** Cuff mode: each team's players are chained together for the whole round. */
  cuffMode?: boolean;
  /** How many tiles apart a chain lets two players get. Left out, `TUNING.cuffReach`. */
  cuffReach?: number;
  /** The travelling dunce cap is in play this match. Left out, it is not. */
  dunceCap?: boolean;
  /** The seat wearing the dunce cap as the round opens (brought over from the last round), or -1. */
  cap?: number;
}

export interface PlayerInput {
  /** Held directions, most recently pressed first. */
  dirs: readonly Dir[];
  /** First button: true on the tick it went down. Lays a bomb. */
  bomb: boolean;
  /** Second button: true on the tick it went down. With the mitt: punch the bomb in front of you. */
  punch?: boolean;
  /** Third button: true on the tick it went down. With the remote: set off your oldest bomb. */
  detonate?: boolean;
  /** Fourth button: true on the tick it went down. Stops the bombs you have kicked; twice in quick succession it is the flop. */
  stop?: boolean;
}

export const NO_INPUT: PlayerInput = { dirs: [], bomb: false };

export interface Player {
  /** The seat, 0..3. Not the index into `World.players`: empty seats are left out. */
  id: number;
  /** The team: the lowest seat in it, which also gives its colour. In a battle, the seat itself. */
  team: number;
  cpu: boolean;
  /** Centre, in sub-units. */
  x: number;
  y: number;
  /** Where the centre was a tick ago, for smooth drawing between ticks. */
  prevX: number;
  prevY: number;
  facing: Dir;
  moving: boolean;
  /** Ticks spent walking, drives the walk animation. */
  walkTicks: number;
  /** Tile index where a second held key last took over, or -1. Allows one turn per tile. */
  turnTile: number;
  alive: boolean;
  /** Ticks since being knocked out. */
  deadTicks: number;
  /** Capture the flag: ticks until this knocked-out player is back; 0 if not coming back. */
  respawnIn: number;
  maxBombs: number;
  activeBombs: number;
  range: number;
  /**
   * How many of each pickup this player holds. Bomb, blast and speed count up to their
   * caps; kick, mitt and remote work while the count is above zero; each
   * shield is used up by one blast.
   */
  pickups: Record<PowerupKind, number>;
  /** Ticks left during which nothing can hurt this player (a shield has just been used up). */
  invulnTicks: number;
  jinx: JinxKind | null;
  jinxTicks: number;
  /** Ticks left of standing still after a punch. */
  frozenTicks: number;
  /**
   * Punched by somebody with the Mitt: ticks left of the knock (the slide, the way
   * `knockDir` goes), and then of seeing stars. Nothing pressed counts meanwhile. Knocked
   * out while dazed, `dazedTicks` is how long the stars would still have gone on, from the
   * knock-out: the angel goes up with them.
   */
  knockTicks: number;
  knockDir: Dir;
  dazedTicks: number;
  /** Ticks left during which no punch finds this player (they have just been hit). */
  punchProofTicks: number;
  /** The flop: the tick the fourth button was last pressed with nothing coming of it yet, or -1. */
  tapTick: number;
  /** The flop: ticks of the dive left, and then ticks left lying where it ended. */
  diveTicks: number;
  downTicks: number;
  /** Kicking: the direction pushed against a bomb, for how many ticks running, and the last such tick. */
  pushDir: Dir;
  pushCount: number;
  pushTick: number;
  /** Bits (1 << seat) of the partners whose chain held this player's walking back this tick: stopped it, or made it a drag. */
  chainHeld: number;
}

/**
 * Two players chained together: neither can step on to a tile more than `cuffReach` tiles
 * from the other's on either axis. Walking on against the end drags the other along. `a` is
 * the lower seat.
 */
export interface Cuff {
  a: number;
  b: number;
  /** Ticks left; -1 for good (cuff mode). */
  ticks: number;
  /** Someone was pulling against it last tick. */
  taut: boolean;
}

export interface Bomb {
  /** On the ground: the tile it takes up. In the air: where it is coming down. */
  tx: number;
  ty: number;
  owner: number;
  /** Ticks to the blast. Stands still for a remote bomb, and in the air. */
  fuse: number;
  range: number;
  age: number;
  /** No fuse: waits for its owner's third button (or another blast). */
  remote: boolean;
  /** Powder keg: laid in BUILD and not lit yet. The fuse stands still until BUILD is over (or another blast). */
  unlit: boolean;
  /** 'gone' is a punched bomb that found nowhere to come down; it is removed the same tick. */
  state: 'ground' | 'air' | 'gone';
  /**
   * Centre in sub-units, and where it was a tick ago. A sliding bomb trails its tile:
   * it takes the next tile the moment it leaves the centre of the last one. In the air
   * this is not wrapped, so it can lie outside the arena.
   */
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  /** Direction it is sliding in after a kick, or -1. */
  slide: Dir | -1;
  /** Seat of whoever kicked it last, or -1. */
  kickedBy: number;
  /**
   * Whose blast it is, for the dunce cap: whoever laid it, or kicked or punched it last;
   * set off by another blast before its own time, whoever that one's was.
   */
  blame: number;
  /** Sliding: the tile it has just left, still taken until its centre is out of it; or -1. */
  tail: number;
  /** One punch or bounce: from here to there in `airTotal` ticks. */
  airDir: Dir;
  airFromX: number;
  airFromY: number;
  airToX: number;
  airToY: number;
  airTicks: number;
  airTotal: number;
  /** Bounces since it was punched. */
  bounces: number;
}

/**
 * Something that a blast sends flying: the flag, or a jinx. It flies a tile or more at a
 * time, straight or diagonally, over whatever is in between and over the outer wall.
 */
export interface Flight {
  /** On the ground: the tile it stands on. In the air: where it is coming down. */
  tx: number;
  ty: number;
  /** Centre in sub-units, and a tick ago. In the air this is not wrapped. */
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  /** The flight under way: one tile's step on each axis (-1, 0 or 1), from, to, and time. */
  dx: number;
  dy: number;
  airFromX: number;
  airFromY: number;
  airToX: number;
  airToY: number;
  airTicks: number;
  airTotal: number;
  /** Bounces since a blast (or a punch) last sent it off. */
  bounces: number;
}

/** The flag of capture the flag. */
export interface Flag extends Flight {
  /** 'gone' once it has left through a goal. */
  state: 'ground' | 'air' | 'gone';
  /** Directions (as `maskBit`) of the blasts that reached it this tick; `struck` says that any did. */
  hit: number;
  struck: boolean;
}

/**
 * Jinx football: a jinx in the air, sent off by a blast or a punch. A lying jinx is a
 * pickup in `World.items`, like any other.
 */
export type FlyingJinx = Flight;

/** Stop the music: a cushion on the lawn, and who sits on it (a seat, or -1). */
export interface Cushion {
  tile: number;
  holder: number;
}

export type GameEvent =
  | { type: 'bombPlaced'; tx: number; ty: number; player: number }
  /** The jinx No bombs has refused a press of the bomb button (`x`, `y`: where the player stands). */
  | { type: 'noBomb'; player: number; x: number; y: number }
  | { type: 'explosion'; tx: number; ty: number }
  | { type: 'crateBurning'; tx: number; ty: number }
  /** A blast has knocked the iron off a strong crate; it still stands. */
  | { type: 'crateCracked'; tx: number; ty: number }
  | { type: 'crateGone'; tx: number; ty: number }
  | { type: 'itemBurned'; tx: number; ty: number; kind: PowerupKind }
  | { type: 'itemDropped'; tx: number; ty: number; kind: PowerupKind }
  | { type: 'pickup'; tx: number; ty: number; kind: PowerupKind; player: number }
  | { type: 'kick'; tx: number; ty: number; player: number }
  /** The second button with the Mitt: `hit` if it found a bomb or a player. */
  | { type: 'punch'; player: number; hit: boolean }
  /** A punch has found `victim` (at `x`, `y`), who is knocked a tile on and sees stars. */
  | { type: 'punched'; player: number; victim: number; x: number; y: number }
  /** The flop: a player has thrown themselves forward; has come down (`x`, `y`: where); has floored `victim` on the way. */
  | { type: 'dive'; player: number; x: number; y: number }
  | { type: 'flop'; player: number; x: number; y: number }
  | { type: 'tackle'; player: number; victim: number; x: number; y: number }
  | { type: 'bounce'; tx: number; ty: number }
  | { type: 'bombLanded'; tx: number; ty: number }
  | { type: 'detonate'; player: number }
  | { type: 'shieldUsed'; player: number; x: number; y: number }
  /** A blast has stopped at a player who is blinking, a shield just used up: no cost. */
  | { type: 'shieldBlocked'; player: number; x: number; y: number }
  | { type: 'jinxed'; player: number; jinx: JinxKind; x: number; y: number }
  | { type: 'jinxOver'; player: number }
  /** A chain has closed between two players, or one already there has started its time again. */
  | { type: 'cuffed'; a: number; b: number }
  /** Someone has come up against the end of a chain. */
  | { type: 'chainTaut'; a: number; b: number }
  /** A chain has come off: its time is up, or one of the two is knocked out. */
  | { type: 'uncuffed'; a: number; b: number }
  | { type: 'hurry' }
  /** Stop the music: the music stops, "SIT!", and the cushions (`World.cushions`) are down. */
  | { type: 'musicStop' }
  /** Somebody sits on the cushion on this tile; somebody has got off it, or been knocked off. */
  | { type: 'cushionTaken'; player: number; tx: number; ty: number }
  | { type: 'cushionFreed'; player: number; tx: number; ty: number }
  /** The wall blocks have dropped on whoever was left standing: the cushions are gone, the music is back. */
  | { type: 'musicOn' }
  /** Powder keg: every bomb lit at once; and `left` seconds of its fuse to go, counted out loud (3, 2, 1). */
  | { type: 'kegCount'; left: number }
  | { type: 'kegLight' }
  | { type: 'timeUp' }
  | { type: 'suddenDeath' }
  | { type: 'flagJump'; tx: number; ty: number }
  /** Jinx football: a blast has sent the jinx lying on this tile flying; it has come down here and lies there. */
  | { type: 'jinxJump'; tx: number; ty: number }
  | { type: 'jinxLand'; tx: number; ty: number }
  | { type: 'flagLand'; tx: number; ty: number }
  | { type: 'capture'; team: number; tx: number; ty: number }
  | { type: 'respawn'; player: number; x: number; y: number }
  | { type: 'wallDrop'; tx: number; ty: number }
  /** Knocked out; `by` is whose blast did it, or -1 (a wall block, time up). */
  | { type: 'death'; player: number; x: number; y: number; by: number }
  /** The dunce cap is on `player`'s head now, from `from`'s (-1: it was nobody's). */
  | { type: 'capOn'; player: number; from: number }
  /** The dunce cap has come off `player`'s head: their blast got a rival, or their team took the round. */
  | { type: 'capOff'; player: number }
  | { type: 'roundOver'; winner: number | null };

export interface RoundResult {
  /**
   * The team that took the round, or null for a draw. A team is named by its lowest seat,
   * so in a battle this is the seat of the last player standing.
   */
  winner: number | null;
}

export interface World {
  seed: number;
  mode: GameMode;
  /** Capture the flag: the flag, each team's corner tile (by team, -1 if none) and whose goal each tile is (-1: nobody's). */
  flag: Flag | null;
  homes: number[];
  goals: Int8Array;
  /** The team that has captured the flag this round, or -1. */
  scored: number;
  /** State of the generator used during play (jinxes, scattered pickups). */
  rngState: number;
  tick: number;
  tiles: Uint8Array;
  /** Pickup hidden under a crate: index into POWERUPS, or -1. */
  hidden: Int8Array;
  /**
   * On a crate: how many more blasts it shrugs off before one burns it. 0 is an ordinary
   * crate; a strong one (capture the flag only) starts on `strongCrateBlasts` - 1.
   */
  armour: Uint8Array;
  /** Pickup lying on the floor: index into POWERUPS, or -1. */
  items: Int8Array;
  /**
   * Jinx football: the jinxes in the air, and, on the tile of a lying jinx that blasts
   * reached this tick, `JINX_STRUCK` and the directions they were going (as `maskBit`).
   */
  jinxes: FlyingJinx[];
  jinxHit: Uint8Array;
  /** Ticks a blast stays on this tile; 0 = no blast. */
  flameTtl: Uint8Array;
  flameMask: Uint8Array;
  /** Bits of the directions the blasts on this tile are travelling in; 0 where a bomb went off. */
  flameDirs: Uint8Array;
  /** Bits (1 << seat) of whose blasts burn on this tile (`Bomb.blame`). */
  flameBy: Uint8Array;
  /** Ticks until a burning crate is gone; 0 = not burning. */
  burn: Uint8Array;
  /** 1 where a bomb sits on the ground, and on the tile a sliding bomb is still leaving. */
  bombGrid: Uint8Array;
  bombs: Bomb[];
  /** Chains between players. */
  cuffs: Cuff[];
  /** How many tiles apart a chain lets two players get, this round. */
  cuffReach: number;
  /** The travelling dunce cap is in play, and the seat wearing it (-1: nobody). */
  dunceCap: boolean;
  cap: number;
  /** The players in the round, in seat order. Empty seats are left out. */
  players: Player[];
  /** Ticks left on the round clock. */
  clock: number;
  /** Capture the flag: ticks played since the clock ran out. */
  overtime: number;
  /** What "HURRY!" brings: the closing arena, or stop the music. */
  hurry: HurryKind;
  /** Tiles in the order the closing arena fills them, how many have been filled, and ticks to the next. */
  closeOrder: number[];
  closeNext: number;
  closeWait: number;
  /**
   * Stop the music: ticks until the music next stops (0: not counting, before "HURRY!");
   * ticks left of the silence, until the blocks drop (0: the music is playing); and the
   * cushions down meanwhile.
   */
  stopIn: number;
  sitTicks: number;
  cushions: Cushion[];
  phase: 'playing' | 'ending' | 'over';
  endTimer: number;
  result: RoundResult | null;
  /** What happened during the latest tick. */
  events: GameEvent[];
}

export const idx = (tx: number, ty: number): number => ty * COLS + tx;

/** The jinx, as an index into POWERUPS: what `World.items` holds where one lies. */
export const JINX = POWERUPS.indexOf('jinx');
/** One more bomb, as an index into POWERUPS; and the pickups that powder keg hides as one more bomb instead. */
const BOMB_UP = POWERUPS.indexOf('bomb');
const KEG_SWAPPED: readonly PowerupKind[] = ['kick', 'mitt', 'remote'];
/** In `World.jinxHit`: a blast has reached the jinx on this tile, from whichever way (none: a bomb went off on it). */
const JINX_STRUCK = 1 << 4;
export const tileOf = (v: number): number => Math.floor(v / TILE);
export const centre = (t: number): number => t * TILE + HALF;

/** Spawn tiles by seat. */
export const SPAWNS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [COLS - 2, ROWS - 2],
  [COLS - 2, 1],
  [1, ROWS - 2],
];

export function createWorld(seed: number, seats: readonly SeatKind[] = DEFAULT_SEATS, setup: RoundSetup = {}): World {
  const mode = setup.mode ?? 'battle';
  const rng = createRng(seed);
  const n = COLS * ROWS;
  const tiles = new Uint8Array(n);
  const hidden = new Int8Array(n).fill(-1);

  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      const border = tx === 0 || ty === 0 || tx === COLS - 1 || ty === ROWS - 1;
      const pillar = tx % 2 === 0 && ty % 2 === 0;
      tiles[idx(tx, ty)] = border || pillar ? WALL : FLOOR;
    }
  }
  const closeOrder = spiral().filter((i) => tiles[i] === FLOOR);
  const keg = mode === 'keg';

  // Each spawn keeps itself and its two neighbours clear, so there is room to dodge the
  // first bomb. All four are kept clear, taken or not, so a seed gives one arena.
  const keepClear = new Set<number>();
  for (const [sx, sy] of SPAWNS) {
    keepClear.add(idx(sx, sy));
    keepClear.add(idx(sx + (sx === 1 ? 1 : -1), sy));
    keepClear.add(idx(sx, sy + (sy === 1 ? 1 : -1)));
  }
  // Capture the flag: the middle tile is the flag's.
  const midX = (COLS - 1) / 2;
  const midY = (ROWS - 1) / 2;
  if (mode === 'ctf') keepClear.add(idx(midX, midY));

  const free: number[] = [];
  for (let i = 0; i < n; i++) if (tiles[i] === FLOOR && !keepClear.has(i)) free.push(i);
  rng.shuffle(free);
  const crates = free.slice(0, Math.round(free.length * TUNING.crateFill));
  for (const i of crates) tiles[i] = CRATE;

  // Hide the pickups under crates. `crates` is already in random order. In powder keg the
  // Kick, the Mitt and the remote are one more bomb each instead.
  let next = 0;
  POWERUPS.forEach((kind, k) => {
    const hide = keg && KEG_SWAPPED.includes(kind) ? BOMB_UP : k;
    for (let c = 0; c < POWERUP_COUNTS[kind] && next < crates.length; c++) hidden[crates[next++]!] = hide;
  });

  // Capture the flag: a few more pillars, then some crates are strong ones. How many
  // strong crates is a throw of the dice (two, see `ctfStrongCratesRare`), and which is a
  // second shuffle, so that a strong crate may or may not hide a pickup. The generator is
  // drawn on for these only after everything else, so the crates and pickups are the same
  // as without them.
  const armour = new Uint8Array(n);
  if (mode === 'ctf') {
    addPillars(tiles, rng, idx(midX, midY));
    const usual = TUNING.ctfStrongCratesUsual;
    const rare = rng.int(100) < TUNING.ctfStrongCratesRare && crates.length > usual;
    const strong = rare ? usual + 1 + rng.int(crates.length - usual) : rng.int(usual + 1);
    for (const i of rng.shuffle([...crates]).slice(0, strong)) armour[i] = TUNING.strongCrateBlasts - 1;
  }

  // Teams. A team is named by its lowest seat. In a battle of everyone for themselves every
  // seat starts in its own corner; otherwise (capture the flag, or a team battle) the teams
  // take the corners in order (two teams: top-left and bottom-right) and a team's players
  // start on its corner tile and the two clear tiles next to it.
  const taken: number[] = [];
  for (let id = 0; id < SEATS; id++) if ((seats[id] ?? 'off') !== 'off') taken.push(id);
  const groupOf = (id: number): number => setup.teams?.[id] ?? id;
  const teamOf = (id: number): number => taken.find((other) => groupOf(other) === groupOf(id))!;
  const teams = [...new Set(taken.map(teamOf))];
  const byTeam = mode === 'ctf' || teams.length < taken.length;
  const homes = new Array<number>(SEATS).fill(-1);
  const goals = new Int8Array(n).fill(-1);
  const players: Player[] = [];
  for (const id of taken) {
    const team = teamOf(id);
    const [cx, cy] = SPAWNS[byTeam ? teams.indexOf(team) : id]!;
    const member = taken.filter((other) => teamOf(other) === team).indexOf(id);
    const tx = member === 1 ? cx + (cx === 1 ? 1 : -1) : cx;
    const ty = member === 2 ? cy + (cy === 1 ? 1 : -1) : cy;
    const p = createPlayer(id, team, seats[id] === 'cpu', tx, ty);
    // Powder keg: more bombs to start with. (The Kick comes with the mode: see `canKick`.)
    if (keg) p.maxBombs = TUNING.kegStartBombs;
    players.push(p);
    homes[team] = idx(cx, cy);
    if (mode === 'ctf') {
      // The goal: the two pieces of wall next to the corner tile, and the corner between them.
      const gx = cx === 1 ? 0 : COLS - 1;
      const gy = cy === 1 ? 0 : ROWS - 1;
      goals[idx(cx, gy)] = goals[idx(gx, cy)] = goals[idx(gx, gy)] = team;
    }
  }
  const flag: Flag | null =
    mode === 'ctf'
      ? {
          tx: midX,
          ty: midY,
          state: 'ground',
          x: centre(midX),
          y: centre(midY),
          prevX: centre(midX),
          prevY: centre(midY),
          hit: 0,
          struck: false,
          dx: 0,
          dy: 0,
          airFromX: 0,
          airFromY: 0,
          airToX: 0,
          airToY: 0,
          airTicks: 0,
          airTotal: 0,
          bounces: 0,
        }
      : null;

  // Cuff mode: each team's players in a chain, seat order: two of them chained together,
  // three of them the first to the second and the second to the third.
  const cuffs: Cuff[] = [];
  if (setup.cuffMode) {
    for (const team of teams) {
      const mates = players.filter((p) => p.team === team);
      for (let m = 1; m < mates.length; m++) cuffs.push({ a: mates[m - 1]!.id, b: mates[m]!.id, ticks: -1, taut: false });
    }
  }

  return {
    seed,
    mode,
    flag,
    homes,
    goals,
    scored: -1,
    rngState: (seed ^ 0x9e3779b9) >>> 0,
    tick: 0,
    tiles,
    hidden,
    armour,
    items: new Int8Array(n).fill(-1),
    jinxes: [],
    jinxHit: new Uint8Array(n),
    flameTtl: new Uint8Array(n),
    flameMask: new Uint8Array(n),
    flameDirs: new Uint8Array(n),
    flameBy: new Uint8Array(n),
    burn: new Uint8Array(n),
    bombGrid: new Uint8Array(n),
    bombs: [],
    cuffs,
    cuffReach: setup.cuffReach ?? TUNING.cuffReach,
    dunceCap: setup.dunceCap === true,
    cap: setup.dunceCap === true && setup.cap !== undefined && players.some((p) => p.id === setup.cap) ? setup.cap : -1,
    players,
    clock: (mode === 'ctf' ? TUNING.ctfSeconds : TUNING.roundSeconds) * TICK_HZ,
    overtime: 0,
    hurry: setup.hurry ?? 'blocks',
    // The arena closes in only in a battle (powder keg too), and only with HURRY: BLOCKS.
    closeOrder: mode === 'ctf' || setup.hurry === 'music' ? [] : closeOrder,
    closeNext: 0,
    closeWait: TUNING.closeInDelayTicks,
    stopIn: 0,
    sitTicks: 0,
    cushions: [],
    phase: 'playing',
    endTimer: 0,
    result: null,
    events: [],
  };
}

/**
 * Capture the flag: up to `ctfExtraPillarsMax` more pillars on bare lawn - none near the
 * outer wall, none on the flag's tile or next to it, and none that would cut a piece of
 * the arena off.
 */
function addPillars(tiles: Uint8Array, rng: Rng, flag: number): void {
  const want = rng.int(TUNING.ctfExtraPillarsMax + 1);
  const m = TUNING.ctfPillarMargin;
  const spots: number[] = [];
  for (let ty = 1 + m; ty < ROWS - 1 - m; ty++) {
    for (let tx = 1 + m; tx < COLS - 1 - m; tx++) {
      const i = idx(tx, ty);
      const byFlag = Math.abs(tx - (flag % COLS)) + Math.abs(ty - Math.floor(flag / COLS)) <= 1;
      if (tiles[i] === FLOOR && !byFlag) spots.push(i);
    }
  }
  rng.shuffle(spots);
  let placed = 0;
  for (const i of spots) {
    if (placed === want) break;
    tiles[i] = WALL;
    if (allConnected(tiles)) placed++;
    else tiles[i] = FLOOR;
  }
}

/** Can every tile that is not wall be reached from every other, crates counting as open? */
function allConnected(tiles: Uint8Array): boolean {
  const open = tiles.reduce((count, t) => count + (t === WALL ? 0 : 1), 0);
  const start = tiles.findIndex((t) => t !== WALL);
  const seen = new Uint8Array(tiles.length);
  const queue = [start];
  seen[start] = 1;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    for (const j of [i - COLS, i + 1, i + COLS, i - 1]) {
      if (seen[j] === 0 && tiles[j] !== WALL) {
        seen[j] = 1;
        queue.push(j);
      }
    }
  }
  return queue.length === open;
}

/** Every tile inside the border wall, ring by ring from the outside in, clockwise from the top-left. */
function spiral(): number[] {
  const out: number[] = [];
  let x0 = 1;
  let y0 = 1;
  let x1 = COLS - 2;
  let y1 = ROWS - 2;
  while (x0 <= x1 && y0 <= y1) {
    for (let x = x0; x <= x1; x++) out.push(idx(x, y0));
    for (let y = y0 + 1; y <= y1; y++) out.push(idx(x1, y));
    if (y1 > y0) for (let x = x1 - 1; x >= x0; x--) out.push(idx(x, y1));
    if (x1 > x0) for (let y = y1 - 1; y > y0; y--) out.push(idx(x0, y));
    x0++;
    y0++;
    x1--;
    y1--;
  }
  return out;
}

function createPlayer(id: number, team: number, cpu: boolean, tx: number, ty: number): Player {
  const pickups = {} as Record<PowerupKind, number>;
  for (const kind of POWERUPS) pickups[kind] = 0;
  return {
    id,
    team,
    cpu,
    x: centre(tx),
    y: centre(ty),
    prevX: centre(tx),
    prevY: centre(ty),
    facing: DOWN,
    moving: false,
    walkTicks: 0,
    turnTile: -1,
    alive: true,
    deadTicks: 0,
    respawnIn: 0,
    maxBombs: TUNING.startBombs,
    activeBombs: 0,
    range: TUNING.startRange,
    pickups,
    invulnTicks: 0,
    jinx: null,
    jinxTicks: 0,
    frozenTicks: 0,
    knockTicks: 0,
    knockDir: DOWN,
    dazedTicks: 0,
    punchProofTicks: 0,
    tapTick: -1,
    diveTicks: 0,
    downTicks: 0,
    pushDir: DOWN,
    pushCount: 0,
    pushTick: -1,
    chainHeld: 0,
  };
}

/** The player in a seat, or undefined if the seat is empty. */
export const playerInSeat = (w: World, id: number): Player | undefined => w.players.find((p) => p.id === id);

/** True once the opening "READY" is over and players can act. */
export const hasStarted = (w: World): boolean => w.tick > TUNING.roundStartTicks;

/** True from "HURRY!" until the last wall block has dropped. */
export const isClosingIn = (w: World): boolean =>
  hasStarted(w) && w.clock <= TUNING.closeInAtSeconds * TICK_HZ && w.closeNext < w.closeOrder.length;

/** Powder keg: one turn of BUILD, the fuse the bombs are lit with, and the rest after the blast, in ticks. */
export const KEG_CYCLE = TUNING.kegBuildTicks + TUNING.kegFuseTicks + TUNING.kegRestTicks;

/** Powder keg: how far into the turn of BUILD, fuse and rest that is under way, in ticks; -1 before the round starts, or in another mode. */
export function kegTick(w: World): number {
  if (w.mode !== 'keg' || !hasStarted(w)) return -1;
  return (w.tick - TUNING.roundStartTicks - 1) % KEG_CYCLE;
}

/** Powder keg: ticks of BUILD left, from `kegBuildTicks` down to 1; 0 outside BUILD, and in another mode. */
export function buildLeft(w: World): number {
  const t = kegTick(w);
  return t >= 0 && t < TUNING.kegBuildTicks ? TUNING.kegBuildTicks - t : 0;
}

/**
 * Powder keg: ticks until the bombs are next lit, 0 on its very tick. An unlit bomb goes
 * off `kegFuseTicks` after that - which the status bar shows everyone, so the CPUs may count
 * on it too. -1 in another mode.
 */
export function ticksToLight(w: World): number {
  if (w.mode !== 'keg') return -1;
  const t = kegTick(w);
  if (t < 0) return TUNING.roundStartTicks + 1 - w.tick + TUNING.kegBuildTicks;
  return (TUNING.kegBuildTicks - t + KEG_CYCLE) % KEG_CYCLE;
}

/** Powder keg: from the lighting until the blast - every fuse burning at once, and counted out loud. */
export function isLit(w: World): boolean {
  const t = kegTick(w);
  return t >= TUNING.kegBuildTicks && t < TUNING.kegBuildTicks + TUNING.kegFuseTicks;
}

/** Powder keg: ticks until the blast, in BUILD and while the fuses burn; 0 in the rest after it, and in another mode. */
export function kegBlastIn(w: World): number {
  const t = kegTick(w);
  return t >= 0 && t < TUNING.kegBuildTicks + TUNING.kegFuseTicks ? TUNING.kegBuildTicks + TUNING.kegFuseTicks - t : 0;
}

/** Can bombs be laid now? Always, but in powder keg only in BUILD. */
export const mayLay = (w: World): boolean => w.mode !== 'keg' || buildLeft(w) > 0;

/** Does this player have the Kick? From the pickup; in powder keg everybody does. */
export const canKick = (w: World, p: Player): boolean => p.pickups.kick > 0 || w.mode === 'keg';

/** Stop the music: the cushion on tile `i`, if one is down there. */
export const cushionAt = (w: World, i: number): Cushion | undefined => w.cushions.find((c) => c.tile === i);

/** Stop the music: is tile `i` a cushion that somebody other than `p` sits on, and so solid to them? (With `p` left out, to anybody.) */
export function cushionBars(w: World, i: number, p?: Player): boolean {
  if (w.cushions.length === 0) return false;
  const c = cushionAt(w, i);
  return c !== undefined && c.holder >= 0 && c.holder !== p?.id;
}

/** Stop the music: is the music stopped, the cushions down and the blocks to come? */
export const isSitting = (w: World): boolean => w.sitTicks > 0;

/** Walking speed in sub-units a tick, pickups and jinx included. */
export function speedOf(p: Player): number {
  if (p.jinx === 'slow') return TUNING.jinxSlowSpeed;
  if (p.jinx === 'hasty') return TUNING.jinxFastSpeed;
  return TUNING.baseSpeed + TUNING.speedPerPickup * Math.min(p.pickups.speed, TUNING.maxSpeedPickups);
}

/** Integer in [0, n) from the world's own generator. */
function rand(w: World, n: number): number {
  w.rngState = rngStep(w.rngState);
  return rngValue(w.rngState) % n;
}

/** Advance the world by one tick. `inputs[seat]` drives the player in that seat; missing entries stand still. */
export function step(w: World, inputs: ReadonlyArray<PlayerInput | undefined>): void {
  w.events.length = 0;
  if (w.phase === 'over') return;
  w.tick++;

  // Blasts and burning crates begun on earlier ticks age first, so that one begun on tick
  // N with a life of L is there for exactly ticks N .. N+L-1.
  ageFlames(w);
  ageBurningCrates(w);

  const started = hasStarted(w);
  const divers: Player[] = [];
  const punchers: Player[] = [];
  // Before anybody moves: a chain can drag a player along on somebody else's turn. And for
  // a chain's tug, which way each seat that can walk this tick is pressing.
  const pressing: (readonly Dir[])[] = [];
  for (const p of w.players) {
    p.prevX = p.x;
    p.prevY = p.y;
    p.chainHeld = 0;
    pressing[p.id] = started && canWalk(p) ? (inputs[p.id] ?? NO_INPUT).dirs : [];
  }
  for (const p of w.players) {
    if (!p.alive) {
      p.deadTicks++;
      if (p.respawnIn > 0 && --p.respawnIn === 0) respawn(w, p);
      continue;
    }
    if (p.invulnTicks > 0) p.invulnTicks--;
    if (p.punchProofTicks > 0) p.punchProofTicks--;
    if (p.jinxTicks > 0 && --p.jinxTicks === 0) {
      p.jinx = null;
      w.events.push({ type: 'jinxOver', player: p.id });
    }
    const input = (started && inputs[p.id]) || NO_INPUT;
    // Punched - knocked along, or seeing stars - nothing counts, not even a jinx's bombs.
    const dazed = isDazed(p);
    // In a flop - diving, or lying where it ended - nothing the player presses counts.
    const flopping = isFlopping(p);
    if (p.knockTicks > 0) {
      knock(w, p);
    } else if (p.dazedTicks > 0) {
      p.dazedTicks--;
      p.moving = false;
    } else if (p.diveTicks > 0) {
      dive(w, p);
      divers.push(p);
    } else if (p.downTicks > 0) {
      p.downTicks--;
      p.moving = false;
    } else if (p.frozenTicks > 0) {
      p.frozenTicks--;
      p.moving = false;
    } else {
      movePlayer(w, p, input.dirs, pressing);
    }
    if (dazed) continue;
    // A jinx that lays bombs by itself goes on doing so, flat on your face or not.
    const jinxLays = started && (p.jinx === 'dropsy' || p.jinx === 'hasty');
    if (flopping) {
      if (jinxLays) placeBomb(w, p);
      continue;
    }
    if (input.punch && punch(w, p)) punchers.push(p);
    if (input.bomb || jinxLays) placeBomb(w, p);
    if (input.detonate) detonate(w, p);
    if (input.stop) pressStop(w, p);
  }
  // Once everybody has moved, so that who sits in which seat makes no difference.
  for (const p of divers) landDive(w, p);
  if (punchers.length > 0) punchPlayers(w, punchers);

  tickBombs(w);
  tickKeg(w);
  tickFlag(w);
  tickJinxes(w);
  scorch(w);
  collectItems(w);
  tickCushions(w);
  spreadJinx(w);
  tickClock(w);
  tickCuffs(w);
  tickRound(w);
}

// ---------------------------------------------------------------- movement

/** Can a player walk into this tile? With the player given, their chains count as well. */
function isOpen(w: World, tx: number, ty: number, p?: Player): boolean {
  const i = idx(tx, ty);
  return w.tiles[i] === FLOOR && w.bombGrid[i] === 0 && !flagOn(w, tx, ty) && (p === undefined || chainedBy(w, p, idx(tileOf(p.x), tileOf(p.y)), i) < 0);
}

/**
 * Which chain keeps player `p` from stepping from tile `from` on to tile `to`: the seat of
 * the partner at its other end, or -1 if none does. A partner who is knocked out holds
 * nobody. The step is kept from going further than `cuffReach` tiles from the partner's
 * tile on either axis, but never from going no further than `from` already is. The chain
 * to `skip` is left out: with it, a second chain that keeps the step as well.
 */
export function chainedBy(w: World, p: Player, from: number, to: number, skip = -1): number {
  for (const c of w.cuffs) {
    if (c.a !== p.id && c.b !== p.id) continue;
    const q = playerInSeat(w, c.a === p.id ? c.b : c.a);
    if (!q || !q.alive || q.id === skip) continue;
    const qx = tileOf(q.x);
    const qy = tileOf(q.y);
    const far = (a: number, b: number, at: number): boolean => Math.abs(b - at) > w.cuffReach && Math.abs(b - at) > Math.abs(a - at);
    if (far(from % COLS, to % COLS, qx) || far(Math.floor(from / COLS), Math.floor(to / COLS), qy)) return q.id;
  }
  return -1;
}

/** Is the flag standing on this tile? */
export function flagOn(w: World, tx: number, ty: number): boolean {
  const f = w.flag;
  return f !== null && f.state === 'ground' && f.tx === tx && f.ty === ty;
}

const isBorder = (tx: number, ty: number): boolean => tx <= 0 || ty <= 0 || tx >= COLS - 1 || ty >= ROWS - 1;
const isPerpendicular = (a: Dir, b: Dir): boolean => (a + b) % 2 === 1;

/** Is the lane in `dir` open from the tile the player's centre is in? */
function laneOpen(w: World, p: Player, dir: Dir): boolean {
  const tx = tileOf(p.x) + DX[dir];
  const ty = tileOf(p.y) + DY[dir];
  return isOpen(w, tx, ty, p) && !cushionBars(w, idx(tx, ty), p);
}

interface Move {
  x: number;
  y: number;
  /** Distance covered, along and across together, a partner dragged included; 0 means nothing happens. */
  dist: number;
  /** The partner the chain drags along, and where to. */
  drag?: { who: Player; x: number; y: number };
}

/** The tile next to the player's on the across axis, on the side a drift towards the centre line goes. */
function acrossNext(p: Player, horizontal: boolean, off: number): number {
  const s = off > 0 ? -1 : 1;
  return horizontal ? idx(tileOf(p.x), tileOf(p.y) + s) : idx(tileOf(p.x) + s, tileOf(p.y));
}

/** Can this player walk this tick: standing, and not punched, flopping or held still? */
const canWalk = (p: Player): boolean =>
  p.alive && p.knockTicks === 0 && p.dazedTicks === 0 && p.diveTicks === 0 && p.downTicks === 0 && p.frozenTicks === 0;

/**
 * Where one tick of walking in `dir` would take the player. See `TUNING` in config.ts
 * for the rules; T below is the tile under the player's centre. `pressing` (what each seat
 * presses this tick) is given for walking only: then the end of a chain drags the partner
 * along. A dive or a knock, without it, is stopped there as by a crate.
 */
function plan(w: World, p: Player, dir: Dir, speed: number, pressing?: ReadonlyArray<readonly Dir[]>): Move {
  const horizontal = dir === LEFT || dir === RIGHT;
  const sign = dir === RIGHT || dir === DOWN ? 1 : -1;
  const along = horizontal ? p.x : p.y;
  const across = horizontal ? p.y : p.x;
  const aheadX = tileOf(p.x) + DX[dir];
  const aheadY = tileOf(p.y) + DY[dir];
  // A cushion somebody else sits on stops you as a crate would.
  const open = isOpen(w, aheadX, aheadY) && !cushionBars(w, idx(aheadX, aheadY), p);
  const from = idx(tileOf(p.x), tileOf(p.y));
  const holder = open ? chainedBy(w, p, from, idx(aheadX, aheadY)) : -1;
  if (holder >= 0) p.chainHeld |= 1 << holder;
  if (holder >= 0 && pressing) {
    const drag = planDrag(w, p, dir, speed, holder, pressing);
    if (drag) return drag;
  }
  // A chain that cannot drag its partner stops you as a crate would: in the middle of your tile.
  const free = open && holder < 0;

  // Along: free if the tile ahead is open, otherwise only up to T's centre.
  const room = free ? speed : Math.max(0, -sign * (along - centre(tileOf(along))));
  const stepAlong = Math.min(speed, room);
  // Across: drawn towards T's centre line in the same tick, if the way ahead is open or a
  // pillar. The outer wall, a crate or a bomb ahead pulls nowhere.
  const off = across - centre(tileOf(across));
  const pillar = w.tiles[idx(aheadX, aheadY)] === WALL && !isBorder(aheadX, aheadY);
  // Up against a pillar the drift only lines you up, and it does not pull back against a
  // chain at its end: otherwise pressing into a pillar would hold off anybody dragging you.
  const lineUp = pillar && !(off !== 0 && w.cuffs.length > 0 && chainedBy(w, p, from, acrossNext(p, horizontal, off)) >= 0);
  const drift = free || lineUp ? Math.min(speed, Math.abs(off)) : 0;

  const newAlong = along + sign * stepAlong;
  const newAcross = across - Math.sign(off) * drift;
  return { x: horizontal ? newAlong : newAcross, y: horizontal ? newAcross : newAlong, dist: stepAlong + drift };
}

/**
 * Walking on against the end of the chain to `holder`: the partner is dragged the same way,
 * by the rules of walking, at your speed less `chainDragSlow` - or less `chainTugSlow` if
 * they press the other way, when on their own turn they drag you back as well. You go as far
 * as they do, but not into the next tile until they have come a tile nearer: the chain is
 * never longer than it was. Null if it holds you as a crate would: a second chain keeps the
 * step as well, you are too slow to drag anybody, or the partner will not move that way -
 * a wall, crate, bomb or the flag in their lane, another chain of theirs, a dive or a knock.
 */
function planDrag(w: World, p: Player, dir: Dir, speed: number, holder: number, pressing: ReadonlyArray<readonly Dir[]>): Move | null {
  const horizontal = dir === LEFT || dir === RIGHT;
  const sign = dir === RIGHT || dir === DOWN ? 1 : -1;
  const fromX = tileOf(p.x);
  const fromY = tileOf(p.y);
  const second = chainedBy(w, p, idx(fromX, fromY), idx(fromX + DX[dir], fromY + DY[dir]), holder);
  if (second >= 0) {
    p.chainHeld |= 1 << second;
    return null;
  }
  const q = playerInSeat(w, holder)!;
  if (q.knockTicks > 0 || q.diveTicks > 0) return null;
  const back = opposite(dir);
  const against = (pressing[q.id] ?? []).includes(back) && isOpen(w, tileOf(q.x) + DX[back], tileOf(q.y) + DY[back]);
  const pull = speed - (against ? TUNING.chainTugSlow : TUNING.chainDragSlow);
  if (pull <= 0) return null;
  const towed = plan(w, q, dir, pull);
  const towedAlong = Math.abs(horizontal ? towed.x - q.x : towed.y - q.y);
  if (towedAlong === 0) return null;

  const along = horizontal ? p.x : p.y;
  const across = horizontal ? p.y : p.x;
  // Into the next tile only if the partner's new tile lets you, by the rule of `chainedBy`.
  const from = horizontal ? fromX : fromY;
  const to = from + sign;
  const at = tileOf(horizontal ? towed.x : towed.y);
  const stillFar = Math.abs(to - at) > w.cuffReach && Math.abs(to - at) > Math.abs(from - at);
  const edge = sign > 0 ? (from + 1) * TILE - 1 : from * TILE;
  const stepAlong = stillFar ? Math.min(towedAlong, Math.abs(edge - along)) : towedAlong;
  const off = across - centre(tileOf(across));
  const drift = Math.min(pull, Math.abs(off));
  const newAlong = along + sign * stepAlong;
  const newAcross = across - Math.sign(off) * drift;
  return {
    x: horizontal ? newAlong : newAcross,
    y: horizontal ? newAcross : newAlong,
    dist: stepAlong + drift + towedAlong,
    drag: { who: q, x: towed.x, y: towed.y },
  };
}

function movePlayer(w: World, p: Player, held: readonly Dir[], pressing: ReadonlyArray<readonly Dir[]>): void {
  if (held.length < 2) p.turnTile = -1;
  if (held.length === 0) {
    p.moving = false;
    return;
  }
  const speed = speedOf(p);
  const a = held[0]!;
  const b = held.length > 1 ? held[1]! : a;

  // Which direction to try first, and which to fall back on.
  let first = a;
  let second = a;
  if (b !== a) {
    if (a === p.facing || b === p.facing) {
      const other = a === p.facing ? b : a;
      const here = idx(tileOf(p.x), tileOf(p.y));
      if (plan(w, p, p.facing, speed, pressing).dist === 0) {
        // Held hard against something: the other key is ignored until this one is released.
        if (TUNING.blockedFacingKeyWins) {
          p.moving = false;
          kick(w, p, p.facing);
          return;
        }
        first = second = other;
      } else if (isPerpendicular(other, p.facing) && here !== p.turnTile && laneOpen(w, p, other)) {
        // The other key's lane has opened: it takes over. Once per tile, or two keys held
        // at an open crossing would trade places every tick.
        p.turnTile = here;
        first = second = other;
      } else {
        first = second = p.facing;
      }
    } else {
      // Neither key is the way we face: the one across our facing goes first.
      first = isPerpendicular(b, p.facing) && !isPerpendicular(a, p.facing) ? b : a;
      second = first === a ? b : a;
    }
  }

  let dir = first;
  let move = plan(w, p, first, speed, pressing);
  if (move.dist === 0 && second !== first) {
    dir = second;
    move = plan(w, p, second, speed, pressing);
  }
  if (move.dist === 0) {
    p.moving = false;
    p.facing = first; // turn to face what is in the way
    kick(w, p, first);
    return;
  }
  p.x = move.x;
  p.y = move.y;
  if (move.drag) {
    move.drag.who.x = move.drag.x;
    move.drag.who.y = move.drag.y;
  }
  p.facing = dir;
  p.moving = true;
  p.walkTicks++;
}

// -------------------------------------------------------------------- flop

/** Is this player in a flop: diving, or lying where the dive ended? */
export const isFlopping = (p: Player): boolean => p.diveTicks > 0 || p.downTicks > 0;

/**
 * The fourth button. It stops the bombs this player has kicked, as ever; and pressed a
 * second time within `flopTapTicks` it is the flop: from the next tick the player dives
 * the way they face. (Not while a punch holds them still: that press is a first one again.)
 */
function pressStop(w: World, p: Player): void {
  stopKicked(w, p);
  const second = p.tapTick >= 0 && w.tick - p.tapTick <= TUNING.flopTapTicks;
  if (!second || p.frozenTicks > 0) {
    p.tapTick = w.tick;
    return;
  }
  p.tapTick = -1;
  p.diveTicks = TUNING.flopDiveTicks;
  p.moving = false;
  w.events.push({ type: 'dive', player: p.id, x: p.x, y: p.y });
}

/**
 * One tick of a dive: on along the lane at `flopSpeed`, by the rules of walking - so a
 * wall, crate, bomb, the flag or the end of a chain stops it in the middle of the tile
 * before, and there it ends. No kicking on the way.
 */
function dive(w: World, p: Player): void {
  const move = plan(w, p, p.facing, TUNING.flopSpeed);
  p.x = move.x;
  p.y = move.y;
  p.moving = false;
  p.diveTicks = move.dist === 0 ? 0 : p.diveTicks - 1;
}

/**
 * For the CPUs, which may look ahead but press only buttons: the tile a player's centre
 * would be in after each tick of walking the way `dir` goes for `walk` ticks and then
 * diving. The last entry is where the dive ends. Everything else is taken to stay as it is.
 */
export function flopCourse(w: World, p: Player, dir: Dir, walk: number): number[] {
  const ghost: Player = { ...p };
  const course: number[] = [];
  for (let n = 0; n < walk + TUNING.flopDiveTicks; n++) {
    const diving = n >= walk;
    const move = plan(w, ghost, dir, diving ? TUNING.flopSpeed : speedOf(p));
    if (move.dist === 0 && diving) break;
    ghost.x = move.x;
    ghost.y = move.y;
    course.push(idx(tileOf(ghost.x), tileOf(ghost.y)));
  }
  return course;
}

/** Flat on the ground, for `flopDownTicks` from the next tick. A dive of their own ends with it. */
function floor(p: Player): void {
  p.diveTicks = 0;
  p.downTicks = TUNING.flopDownTicks;
  p.moving = false;
  // Landed on while seeing stars: flat out instead.
  p.knockTicks = 0;
  p.dazedTicks = 0;
}

/**
 * After a tick of a dive: anybody within `flopTouch` on both axes and ahead of the diver
 * is floored, and the dive ends there; so it does when it has run its length or come up
 * against something. Then the diver lies where they are.
 */
function landDive(w: World, p: Player): void {
  // Floored this very tick by somebody else's dive: that was the landing.
  if (!p.alive || p.downTicks > 0) return;
  for (const q of w.players) {
    if (q === p || !q.alive) continue;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    if (Math.abs(dx) >= TUNING.flopTouch || Math.abs(dy) >= TUNING.flopTouch) continue;
    if (dx * DX[p.facing] + dy * DY[p.facing] <= 0) continue;
    floor(q);
    p.diveTicks = 0;
    w.events.push({ type: 'tackle', player: p.id, victim: q.id, x: q.x, y: q.y });
  }
  if (p.diveTicks > 0) return;
  floor(p);
  w.events.push({ type: 'flop', player: p.id, x: p.x, y: p.y });
}

// ------------------------------------------------------------------- bombs

/** The bomb lying on a tile, if any. */
export function bombAt(w: World, tx: number, ty: number): Bomb | undefined {
  if (w.bombGrid[idx(tx, ty)] === 0) return undefined;
  return w.bombs.find((b) => b.state === 'ground' && b.tx === tx && b.ty === ty);
}

function playerOnTile(w: World, tx: number, ty: number): boolean {
  return w.players.some((p) => p.alive && tileOf(p.x) === tx && tileOf(p.y) === ty);
}

/**
 * Can a bomb or the flag come to rest on this tile: a punched bomb or the flag come down
 * there, a kicked bomb slide on to it? A wall, crate, bomb, lying pickup, the flag or a
 * player in the way stops a kicked bomb, and sends anything in the air bouncing on.
 */
function landFits(w: World, tx: number, ty: number): boolean {
  const i = idx(tx, ty);
  return w.tiles[i] === FLOOR && w.bombGrid[i] === 0 && w.items[i]! < 0 && !flagOn(w, tx, ty) && !playerOnTile(w, tx, ty);
}

function placeBomb(w: World, p: Player): Bomb | null {
  // Powder keg: no bombs but in BUILD.
  if (!mayLay(w)) return null;
  const limit = p.jinx === 'weak' ? 1 : p.maxBombs;
  if (p.jinx === 'noBombs') {
    w.events.push({ type: 'noBomb', player: p.id, x: p.x, y: p.y });
    return null;
  }
  if (p.activeBombs >= limit) return null;
  const tx = tileOf(p.x);
  const ty = tileOf(p.y);
  const i = idx(tx, ty);
  if (w.tiles[i] !== FLOOR || w.bombGrid[i] !== 0) return null;
  const x = centre(tx);
  const y = centre(ty);
  const bomb: Bomb = {
    tx,
    ty,
    owner: p.id,
    // Powder keg: unlit, with the fuse it will be lit with.
    fuse: w.mode === 'keg' ? TUNING.kegFuseTicks : TUNING.bombFuseTicks,
    range: p.jinx === 'weak' ? 1 : p.range,
    age: 0,
    remote: p.pickups.remote > 0,
    unlit: w.mode === 'keg',
    state: 'ground',
    x,
    y,
    prevX: x,
    prevY: y,
    slide: -1,
    kickedBy: -1,
    blame: p.id,
    tail: -1,
    airDir: UP,
    airFromX: x,
    airFromY: y,
    airToX: x,
    airToY: y,
    airTicks: 0,
    airTotal: 0,
    bounces: 0,
  };
  w.bombs.push(bomb);
  w.bombGrid[i] = 1;
  p.activeBombs++;
  w.events.push({ type: 'bombPlaced', tx, ty, player: p.id });
  return bomb;
}

/** A sliding bomb lets go of the tile it was leaving. */
function dropTail(w: World, b: Bomb): void {
  if (b.tail < 0) return;
  w.bombGrid[b.tail] = 0;
  b.tail = -1;
}

/** Take a bomb off the ground, wherever it was in its slide. */
function unground(w: World, b: Bomb): void {
  dropTail(w, b);
  w.bombGrid[idx(b.tx, b.ty)] = 0;
  b.slide = -1;
}

/**
 * Pushing against a bomb with nowhere to go. With the kick pickup, and once it has been
 * pushed for `kickPushTicks` ticks in a row, it slides away.
 */
function kick(w: World, p: Player, dir: Dir): void {
  if (!canKick(w, p)) return;
  const tx = tileOf(p.x) + DX[dir];
  const ty = tileOf(p.y) + DY[dir];
  const bomb = bombAt(w, tx, ty);
  if (!bomb || bomb.slide === dir) return;
  p.pushCount = p.pushDir === dir && p.pushTick === w.tick - 1 ? p.pushCount + 1 : 1;
  p.pushDir = dir;
  p.pushTick = w.tick;
  if (p.pushCount < TUNING.kickPushTicks || !landFits(w, tx + DX[dir], ty + DY[dir])) return;
  dropTail(w, bomb);
  bomb.x = centre(tx);
  bomb.y = centre(ty);
  bomb.slide = dir;
  bomb.kickedBy = p.id;
  bomb.blame = p.id;
  p.pushCount = 0;
  w.events.push({ type: 'kick', tx, ty, player: p.id });
}

/** The fourth button: every bomb this player kicked stops at once, on the centre of the tile it is over. */
function stopKicked(w: World, p: Player): void {
  for (const b of w.bombs) {
    if (b.kickedBy !== p.id || b.slide < 0 || b.state !== 'ground') continue;
    if (b.tail >= 0) {
      // Not yet half-way out of the tile it was leaving: back on to that one.
      w.bombGrid[idx(b.tx, b.ty)] = 0;
      b.tx = b.tail % COLS;
      b.ty = Math.floor(b.tail / COLS);
      b.tail = -1;
    }
    b.x = centre(b.tx);
    b.y = centre(b.ty);
    b.slide = -1;
  }
}

/** The tile a punch reaches: the one `punchReach` ahead of the player's centre, the way they face. */
export function punchTile(p: Player): number {
  const d = p.facing;
  return idx(tileOf(p.x + DX[d] * TUNING.punchReach), tileOf(p.y + DY[d] * TUNING.punchReach));
}

/**
 * The second button, with the Mitt: the bomb on the tile just ahead flies off the way the
 * player faces - or, with no bomb there, a jinx lying there. Hit or miss, the player stands
 * still for a moment. With neither there, true: whether there is a player to hit instead
 * is settled once everybody has moved.
 */
function punch(w: World, p: Player): boolean {
  if (p.pickups.mitt === 0 || p.frozenTicks > 0) return false;
  p.frozenTicks = TUNING.punchLockTicks;
  const d = p.facing;
  const at = punchTile(p);
  const bomb = bombAt(w, at % COLS, Math.floor(at / COLS));
  if (!bomb && w.items[at] === JINX) {
    // Jinx football: a lying jinx flies off as a bomb would, by the punch's rules.
    w.items[at] = -1;
    const j = grounded(at % COLS, Math.floor(at / COLS));
    launchFlight(w, j, DX[d], DY[d], TUNING.punchTiles, TUNING.punchTicks[d]!, false);
    j.airTicks = -1; // jinxes move later this same tick; the flight is counted from the next
    w.jinxes.push(j);
    w.events.push({ type: 'punch', player: p.id, hit: true });
    return false;
  }
  if (!bomb) return true;
  w.events.push({ type: 'punch', player: p.id, hit: true });
  bomb.blame = p.id;
  unground(w, bomb);
  bomb.x = centre(bomb.tx);
  bomb.y = centre(bomb.ty);
  bomb.bounces = 0;
  launch(bomb, bomb.tx, bomb.ty, d, TUNING.punchTiles, TUNING.punchTicks[d]!);
  bomb.airTicks = -1; // bombs move later this same tick; the flight is counted from the next
  return false;
}

/** Has a punch found this player: being knocked along, or seeing stars? (Of a player standing.) */
export const isDazed = (p: Player): boolean => p.knockTicks > 0 || p.dazedTicks > 0;

/**
 * The punches of this tick that found no bomb, once everybody has moved: each hits every
 * other player whose centre is on the tile it reaches - rival or team-mate - unless they
 * are in a flop (it goes over them) or were hit too recently. They are knocked a tile on
 * the way the puncher faces, from the next tick, and then see stars. Who is hit is settled
 * for every punch before any lands, so that two players can punch each other.
 */
function punchPlayers(w: World, punchers: readonly Player[]): void {
  const hits = punchers.map((p) => {
    const at = punchTile(p);
    return w.players.filter((q) => q !== p && q.alive && q.punchProofTicks === 0 && !isFlopping(q) && idx(tileOf(q.x), tileOf(q.y)) === at);
  });
  punchers.forEach((p, n) => {
    const victims = hits[n]!;
    w.events.push({ type: 'punch', player: p.id, hit: victims.length > 0 });
    for (const q of victims) {
      // Found by two punches at once: the first (in seat order) decides the way.
      if (q.knockTicks > 0) continue;
      q.knockTicks = TUNING.punchKnockTicks;
      q.knockDir = p.facing;
      q.dazedTicks = TUNING.punchDazeTicks;
      q.punchProofTicks = TUNING.punchProofTicks;
      q.frozenTicks = 0;
      q.tapTick = -1;
      q.moving = false;
      w.events.push({ type: 'punched', player: p.id, victim: q.id, x: q.x, y: q.y });
    }
  });
}

/**
 * One tick of being knocked along by a punch: on the way `knockDir` goes at `kickSpeed`,
 * by the rules of walking - so a wall, crate, bomb, the flag or the end of a chain stops
 * it in the middle of the tile before, and there the knock ends.
 */
function knock(w: World, p: Player): void {
  const move = plan(w, p, p.knockDir, TUNING.kickSpeed);
  p.x = move.x;
  p.y = move.y;
  p.moving = false;
  p.knockTicks = move.dist === 0 ? 0 : p.knockTicks - 1;
}

const wrap = (v: number, n: number): number => ((v % n) + n) % n;

/** Send a bomb through the air: `tiles` tiles in `dir` from the given tile, in `ticks` ticks. */
function launch(bomb: Bomb, tx: number, ty: number, dir: Dir, tiles: number, ticks: number): void {
  bomb.state = 'air';
  bomb.slide = -1;
  bomb.airDir = dir;
  bomb.airFromX = bomb.x;
  bomb.airFromY = bomb.y;
  // Not wrapped: over the outer wall it flies out of one side and in at the other.
  bomb.airToX = centre(tx + DX[dir] * tiles);
  bomb.airToY = centre(ty + DY[dir] * tiles);
  bomb.airTicks = 0;
  bomb.airTotal = ticks;
  bomb.tx = wrap(tx + DX[dir] * tiles, COLS);
  bomb.ty = wrap(ty + DY[dir] * tiles, ROWS);
}

function fly(w: World, b: Bomb): void {
  b.airTicks++;
  if (b.airTicks < b.airTotal) {
    b.x = b.airFromX + Math.trunc(((b.airToX - b.airFromX) * b.airTicks) / b.airTotal);
    b.y = b.airFromY + Math.trunc(((b.airToY - b.airFromY) * b.airTicks) / b.airTotal);
    return;
  }
  b.x = centre(b.tx);
  b.y = centre(b.ty);
  // Start whatever comes next from the wrapped tile, so the path stays near the arena.
  b.prevX = b.x;
  b.prevY = b.y;
  if (landFits(w, b.tx, b.ty)) {
    b.state = 'ground';
    w.bombGrid[idx(b.tx, b.ty)] = 1;
    w.events.push({ type: 'bombLanded', tx: b.tx, ty: b.ty });
    return;
  }
  // Taken: bounce on one more tile. A bomb that finds nowhere to come down in a whole lap
  // of the arena is lost.
  if (++b.bounces > COLS + ROWS) {
    b.state = 'gone';
    return;
  }
  w.events.push({ type: 'bounce', tx: b.tx, ty: b.ty });
  launch(b, b.tx, b.ty, b.airDir, 1, TUNING.bounceTicks);
}

function slide(w: World, b: Bomb): void {
  const d = b.slide as Dir;
  let left = TUNING.kickSpeed;
  while (left > 0) {
    const toCentre = (centre(b.tx) - b.x) * DX[d] + (centre(b.ty) - b.y) * DY[d];
    if (toCentre > 0) {
      const m = Math.min(left, toCentre);
      b.x += DX[d] * m;
      b.y += DY[d] * m;
      left -= m;
      // Half-way out of the tile it was leaving: that one is free again.
      if (b.tail >= 0 && idx(tileOf(b.x), tileOf(b.y)) !== b.tail) dropTail(w, b);
      // Stop the music: come to the middle of a cushion nobody sits on, it stops there and
      // keeps it from everyone until it goes off.
      if (m === toCentre && w.cushions.length > 0 && cushionAt(w, idx(b.tx, b.ty))?.holder === -1) {
        b.slide = -1;
        return;
      }
      continue;
    }
    // On a tile centre: take the next tile as well, or stop here.
    const nx = b.tx + DX[d];
    const ny = b.ty + DY[d];
    if (!landFits(w, nx, ny)) {
      b.slide = -1;
      return;
    }
    b.tail = idx(b.tx, b.ty);
    w.bombGrid[idx(nx, ny)] = 1;
    b.tx = nx;
    b.ty = ny;
  }
}

function detonate(w: World, p: Player): void {
  const bomb = w.bombs.find((b) => b.owner === p.id && b.remote && b.state === 'ground');
  if (!bomb) return;
  bomb.remote = false;
  bomb.fuse = 0;
  w.events.push({ type: 'detonate', player: p.id });
}

function tickBombs(w: World): void {
  for (const b of w.bombs) {
    b.prevX = b.x;
    b.prevY = b.y;
    // The tick a bomb is laid does not count: the blast comes exactly `bombFuseTicks` later.
    if (b.state === 'ground' && !b.remote && !b.unlit && b.age > 0) b.fuse--;
    b.age++;
  }
  // By index: landing and sliding never add or remove bombs.
  for (let n = 0; n < w.bombs.length; n++) {
    const b = w.bombs[n]!;
    if (b.state === 'air') fly(w, b);
    else if (b.state === 'ground' && b.slide >= 0) slide(w, b);
  }
  for (let n = w.bombs.length - 1; n >= 0; n--) {
    const b = w.bombs[n]!;
    if (b.state !== 'gone') continue;
    w.bombs.splice(n, 1);
    const owner = playerInSeat(w, b.owner);
    if (owner) owner.activeBombs--;
  }
  // Explosions can shorten other fuses to zero, so keep going until none are due.
  for (;;) {
    const due = w.bombs.findIndex((b) => b.state === 'ground' && !b.remote && !b.unlit && b.fuse <= 0);
    if (due < 0) break;
    const [bomb] = w.bombs.splice(due, 1);
    explode(w, bomb!);
  }
}

/**
 * Powder keg, after the bombs have moved: when BUILD is over every bomb still unlit is lit
 * in the same tick - laid, sliding or anywhere - with `kegFuseTicks` to go, so that they
 * all go off together; and that fuse is counted out loud a second at a time, 3 as they
 * light, 2, 1, and the blast right after.
 */
function tickKeg(w: World): void {
  const t = kegTick(w);
  if (t < 0) return;
  if (t === TUNING.kegBuildTicks) {
    for (const b of w.bombs) {
      if (!b.unlit) continue;
      b.unlit = false;
      b.fuse = TUNING.kegFuseTicks;
    }
    w.events.push({ type: 'kegLight' });
  }
  const lit = t - TUNING.kegBuildTicks;
  if (lit >= 0 && lit < TUNING.kegFuseTicks && lit % TICK_HZ === 0) w.events.push({ type: 'kegCount', left: (TUNING.kegFuseTicks - lit) / TICK_HZ });
}

/**
 * A blast - `by`'s - has reached this bomb: it goes off `chainDelayTicks` after that blast
 * began. If that is sooner than it would have, the blast is `by`'s too: a chain counts for
 * whoever started it.
 */
function chain(b: Bomb, by: number): void {
  const waiting = b.remote || b.unlit;
  if (by >= 0 && (waiting || b.fuse > TUNING.chainDelayTicks)) b.blame = by;
  b.fuse = waiting ? TUNING.chainDelayTicks : Math.min(b.fuse, TUNING.chainDelayTicks);
  b.remote = false;
  b.unlit = false;
}

/**
 * A blast going the ways in `dirs` (as `maskBit`; none, where the bomb went off) reaches a
 * pickup on tile `i`. It burns - but a jinx is sent flying, as the flag is.
 */
function blastItem(w: World, i: number, dirs: number): void {
  if (w.items[i] === JINX) w.jinxHit[i] |= JINX_STRUCK | dirs;
  else burnItem(w, i);
}

function burnItem(w: World, i: number): void {
  if (w.items[i]! < 0) return;
  w.events.push({ type: 'itemBurned', tx: i % COLS, ty: Math.floor(i / COLS), kind: POWERUPS[w.items[i]!]! });
  w.items[i] = -1;
}

function explode(w: World, bomb: Bomb): void {
  const { tx, ty } = bomb;
  const c = idx(tx, ty);
  dropTail(w, bomb);
  w.bombGrid[c] = 0;
  const owner = playerInSeat(w, bomb.owner);
  if (owner) owner.activeBombs--;
  w.events.push({ type: 'explosion', tx, ty });
  blastItem(w, c, 0);

  let centreMask = 0;
  for (const d of DIRS) {
    // How far the blast gets in this direction: it stops at a wall, at the first crate
    // (which burns, or if it is a strong one loses its iron), at a bomb (which it sets
    // off), on a pickup (which burns), on the flag, and on a player with a shield.
    let reach = 0;
    for (let n = 1; n <= bomb.range; n++) {
      const x = tx + DX[d] * n;
      const y = ty + DY[d] * n;
      const i = idx(x, y);
      const tile = w.tiles[i];
      if (tile === WALL) break;
      if (tile === CRATE) {
        if (w.armour[i]! > 0) {
          w.armour[i]--;
          w.events.push({ type: 'crateCracked', tx: x, ty: y });
        } else if (w.burn[i] === 0) {
          w.burn[i] = TUNING.crateBurnTicks;
          w.events.push({ type: 'crateBurning', tx: x, ty: y });
        }
        break;
      }
      const other = bombAt(w, x, y);
      if (other) {
        chain(other, bomb.blame);
        break;
      }
      reach = n;
      if (flagOn(w, x, y)) {
        // The flag soaks up the blast, and is sent flying the way the blast was going.
        w.flag!.hit |= maskBit(d);
        w.flag!.struck = true;
        break;
      }
      if (w.items[i]! >= 0) {
        // A pickup soaks up the blast: it burns, and the blast goes no further. Measured.
        // (A jinx is sent flying instead: jinx football.)
        blastItem(w, i, maskBit(d));
        break;
      }
      if (shieldStops(w, x, y)) break;
    }
    const back = maskBit(opposite(d));
    for (let n = 1; n <= reach; n++) {
      const i = idx(tx + DX[d] * n, ty + DY[d] * n);
      w.flameTtl[i] = TUNING.flameTicks;
      w.flameMask[i] |= back | (n < reach ? maskBit(d) : 0);
      w.flameDirs[i] |= maskBit(d);
      w.flameBy[i] |= 1 << bomb.blame;
    }
    if (reach > 0) centreMask |= maskBit(d);
  }
  w.flameTtl[c] = TUNING.flameTicks;
  w.flameMask[c] |= centreMask;
  w.flameBy[c] |= 1 << bomb.blame;
}

/**
 * Hide behind the shield: is a player standing on this tile who stops a blast there - one
 * holding an unused shield, or blinking because one has just been used up? Their tile is
 * the end of the blast; the shield is used up as ever when it burns them (`scorch`), and
 * during the blink stopping it costs nothing. Whoever stands behind them is safe. Nobody
 * else stops a blast, and only where their centre is when the bomb goes off counts.
 */
function shieldStops(w: World, tx: number, ty: number): boolean {
  let stops = false;
  for (const p of w.players) {
    if (!p.alive || tileOf(p.x) !== tx || tileOf(p.y) !== ty) continue;
    if (p.invulnTicks > 0) w.events.push({ type: 'shieldBlocked', player: p.id, x: p.x, y: p.y });
    if (p.invulnTicks > 0 || p.pickups.shield > 0) stops = true;
  }
  return stops;
}

function ageBurningCrates(w: World): void {
  for (let i = 0; i < w.burn.length; i++) {
    if (w.burn[i] === 0) continue;
    w.burn[i]--;
    if (w.burn[i] > 0) continue;
    w.tiles[i] = FLOOR;
    w.items[i] = w.hidden[i]!;
    w.hidden[i] = -1;
    w.events.push({ type: 'crateGone', tx: i % COLS, ty: Math.floor(i / COLS) });
  }
}

function ageFlames(w: World): void {
  for (let i = 0; i < w.flameTtl.length; i++) {
    if (w.flameTtl[i] === 0) continue;
    w.flameTtl[i]--;
    if (w.flameTtl[i] === 0) w.flameMask[i] = w.flameDirs[i] = w.flameBy[i] = 0;
  }
}

/** Blasts knock out whoever's centre is in them, and set off bombs lying in them. */
function scorch(w: World): void {
  const blunders: number[] = [];
  const hits: number[] = [];
  for (const p of w.players) {
    const i = idx(tileOf(p.x), tileOf(p.y));
    if (!p.alive || p.invulnTicks > 0 || w.flameTtl[i] === 0) continue;
    if (p.pickups.shield > 0) {
      p.pickups.shield--;
      p.invulnTicks = TUNING.shieldTicks;
      w.events.push({ type: 'shieldUsed', player: p.id, x: p.x, y: p.y });
    } else {
      const by = culprit(w, p, w.flameBy[i]!);
      knockOut(w, p, by);
      const blamed = playerInSeat(w, by);
      if (blamed) (blamed.team === p.team ? blunders : hits).push(by);
    }
  }
  for (const b of w.bombs) {
    const i = idx(b.tx, b.ty);
    if (b.state === 'ground' && w.flameTtl[i]! > 0) chain(b, lowestSeat(w.flameBy[i]!));
  }
  passCap(w, blunders, hits);
}

/** The lowest seat in a set of seats (as bits), or -1 for none. */
const lowestSeat = (bits: number): number => (bits === 0 ? -1 : 31 - Math.clz32(bits & -bits));

/**
 * Whose blast knocked out `p`, of those burning on their tile (`by`, as bits): a rival's
 * counts first (the lowest seat, if several), then their own, then a team-mate's.
 */
function culprit(w: World, p: Player, by: number): number {
  let mate = -1;
  for (const q of w.players) {
    if ((by & (1 << q.id)) === 0 || q === p) continue;
    if (q.team !== p.team) return q.id;
    if (mate < 0) mate = q.id;
  }
  return (by & (1 << p.id)) !== 0 ? p.id : mate;
}

/**
 * The travelling dunce cap, after this tick's knock-outs: whoever's own blast got
 * themselves or a team-mate (`blunders`) wears it now - the lowest seat, if several did,
 * unless the one wearing it already is among them. Otherwise, if whoever wears it got a
 * rival (`hits`), it comes off.
 */
function passCap(w: World, blunders: readonly number[], hits: readonly number[]): void {
  if (!w.dunceCap) return;
  if (blunders.length > 0) {
    if (blunders.includes(w.cap)) return;
    const from = w.cap;
    w.cap = Math.min(...blunders);
    w.events.push({ type: 'capOn', player: w.cap, from });
  } else if (w.cap >= 0 && hits.includes(w.cap)) {
    w.events.push({ type: 'capOff', player: w.cap });
    w.cap = -1;
  }
}

/** Knocked out; `by` is whose blast did it, -1 for anything else. */
function knockOut(w: World, p: Player, by = -1): void {
  p.alive = false;
  p.moving = false;
  p.deadTicks = 0;
  p.invulnTicks = 0;
  p.jinx = null;
  p.jinxTicks = 0;
  w.events.push({ type: 'death', player: p.id, x: p.x, y: p.y, by });

  p.frozenTicks = 0;
  p.tapTick = -1;
  p.diveTicks = 0;
  p.downTicks = 0;
  // Seeing stars when it happened: the angel goes up with them, for as long as they had left.
  p.dazedTicks += p.knockTicks;
  p.knockTicks = 0;
  p.punchProofTicks = 0;
  // Remote bombs left behind go off by themselves a while later.
  for (const b of w.bombs) {
    if (b.owner === p.id && b.remote) {
      b.remote = false;
      b.fuse = TUNING.remoteOrphanTicks;
    }
  }
  if (w.mode === 'ctf') {
    // Capture the flag: what they had is gone, and they will be back.
    for (const kind of POWERUPS) p.pickups[kind] = 0;
    p.respawnIn = w.phase === 'playing' && w.clock > 0 ? TUNING.respawnTicks : 0;
  } else if (TUNING.pickupsReturn) {
    scatterPickups(w, p);
  }
}

/**
 * Capture the flag: a knocked-out player comes back, with nothing, on a free tile picked
 * at random near the team's corner. It may be a tile that is about to burn: bad luck.
 * Once the clock has run out nobody comes back.
 */
function respawn(w: World, p: Player): void {
  if (w.phase !== 'playing' || w.clock === 0) return;
  const home = w.homes[p.team]!;
  const hx = home % COLS;
  const hy = Math.floor(home / COLS);
  let spot = home;
  for (let radius = TUNING.respawnRadius; radius < COLS; radius++) {
    const free: number[] = [];
    for (let ty = Math.max(1, hy - radius); ty <= Math.min(ROWS - 2, hy + radius); ty++) {
      for (let tx = Math.max(1, hx - radius); tx <= Math.min(COLS - 2, hx + radius); tx++) {
        if (isOpen(w, tx, ty)) free.push(idx(tx, ty));
      }
    }
    if (free.length === 0) continue;
    spot = free[rand(w, free.length)]!;
    break;
  }
  p.x = p.prevX = centre(spot % COLS);
  p.y = p.prevY = centre(Math.floor(spot / COLS));
  p.alive = true;
  p.deadTicks = 0;
  p.facing = DOWN;
  p.moving = false;
  p.turnTile = -1;
  p.dazedTicks = 0;
  p.maxBombs = TUNING.startBombs;
  p.range = TUNING.startRange;
  p.pushCount = 0;
  w.events.push({ type: 'respawn', player: p.id, x: p.x, y: p.y });
}

// -------------------------------------------------------------------- flag

/**
 * Send the flag or a jinx through the air: `tiles` tiles, one (dx, dy) step at a time, in
 * `ticks` ticks. With `goals`, a way that leads out through a team's goal goes no further.
 */
function launchFlight(w: World, f: Flight, dx: number, dy: number, tiles: number, ticks: number, goals: boolean): void {
  let far = tiles;
  for (let k = 1; k <= tiles && goals; k++) {
    if (w.goals[idx(wrap(f.tx + dx * k, COLS), wrap(f.ty + dy * k, ROWS))]! >= 0) {
      far = k;
      break;
    }
  }
  f.dx = dx;
  f.dy = dy;
  f.x = f.prevX = f.airFromX = centre(f.tx);
  f.y = f.prevY = f.airFromY = centre(f.ty);
  // Not wrapped: over the outer wall it flies out of one side and in at the other.
  f.airToX = centre(f.tx + dx * far);
  f.airToY = centre(f.ty + dy * far);
  f.airTicks = 0;
  f.airTotal = tiles === 0 ? ticks : Math.max(1, Math.round((ticks * far) / tiles));
  f.tx = wrap(f.tx + dx * far, COLS);
  f.ty = wrap(f.ty + dy * far, ROWS);
}

/**
 * Blasts going the ways in `hit` (as `maskBit`) have reached it: off it goes, `tiles` tiles.
 * Blasts from opposite sides cancel; two at right angles send it diagonally; with nothing
 * left over it hops straight up and down.
 */
function strike(w: World, f: Flight, hit: number, tiles: number, ticks: number, goals: boolean): void {
  const dx = ((hit >> RIGHT) & 1) - ((hit >> LEFT) & 1);
  const dy = ((hit >> DOWN) & 1) - ((hit >> UP) & 1);
  f.bounces = 0;
  launchFlight(w, f, dx, dy, dx === 0 && dy === 0 ? 0 : tiles, ticks, goals);
}

/** A blast (or several at once) has reached the flag: off it goes. */
function strikeFlag(w: World, f: Flag, hit: number): void {
  w.events.push({ type: 'flagJump', tx: f.tx, ty: f.ty });
  f.state = 'air';
  strike(w, f, hit, TUNING.flagJumpTiles, TUNING.flagJumpTicks, true);
}

/**
 * One tick of a flight. True while it is still in the air; on the tick it comes down,
 * false, with its centre on the tile.
 */
function soar(f: Flight): boolean {
  f.airTicks++;
  if (f.airTicks < f.airTotal) {
    f.x = f.airFromX + Math.trunc(((f.airToX - f.airFromX) * f.airTicks) / f.airTotal);
    f.y = f.airFromY + Math.trunc(((f.airToY - f.airFromY) * f.airTicks) / f.airTotal);
    return true;
  }
  f.x = f.prevX = centre(f.tx);
  f.y = f.prevY = centre(f.ty);
  return false;
}

/** Come down on a taken tile: on a tile further the way it was going - after a hop on the spot, any way. */
function bounceOn(w: World, f: Flight, ticks: number, goals: boolean): void {
  let { dx, dy } = f;
  if (dx === 0 && dy === 0) {
    const d = rand(w, 4) as Dir;
    dx = DX[d];
    dy = DY[d];
  }
  w.events.push({ type: 'bounce', tx: f.tx, ty: f.ty });
  launchFlight(w, f, dx, dy, 1, ticks, goals);
}

/**
 * A capture for `team`: the round is theirs there and then - no wait, as there is after a
 * knock-out. The bookkeeping at the end of this tick closes it.
 */
function capture(w: World, f: Flag, team: number): void {
  w.scored = team;
  w.phase = 'ending';
  w.endTimer = 1;
  w.events.push({ type: 'capture', team, tx: f.tx, ty: f.ty });
}

function tickFlag(w: World): void {
  const f = w.flag;
  if (!f || f.state === 'gone') return;
  f.prevX = f.x;
  f.prevY = f.y;
  if (f.state === 'ground') {
    if (f.struck) strikeFlag(w, f, f.hit);
    f.hit = 0;
    f.struck = false;
    return;
  }
  // In the air nothing touches it.
  f.hit = 0;
  f.struck = false;
  if (soar(f)) return;
  const i = idx(f.tx, f.ty);
  const goal = w.goals[i]!;
  if (goal >= 0 && w.phase === 'playing') {
    // Out through a team's goal.
    f.state = 'gone';
    capture(w, f, goal);
    return;
  }
  if (landFits(w, f.tx, f.ty)) {
    f.state = 'ground';
    w.events.push({ type: 'flagLand', tx: f.tx, ty: f.ty });
    // Down on a team's corner tile - the outermost tile of the lawn in that corner - is a
    // capture too, and the flag stays planted there.
    const home = w.homes.indexOf(i);
    if (home >= 0 && w.phase === 'playing') {
      capture(w, f, home);
      return;
    }
    // Down in a blast that is still burning: off again, the way that blast is going.
    if (w.flameTtl[i]! > 0) strikeFlag(w, f, w.flameDirs[i]!);
    return;
  }
  // Taken: bounce on a tile.
  if (++f.bounces > 4 * (COLS + ROWS)) {
    // Nowhere to come down, anywhere: back to the middle.
    f.tx = (COLS - 1) / 2;
    f.ty = (ROWS - 1) / 2;
    f.x = f.prevX = centre(f.tx);
    f.y = f.prevY = centre(f.ty);
    f.state = 'ground';
    return;
  }
  bounceOn(w, f, TUNING.flagBounceTicks, true);
}

// ------------------------------------------------------------ jinx football

/** A flight standing on a tile, ready to be sent off. */
function grounded(tx: number, ty: number): Flight {
  const x = centre(tx);
  const y = centre(ty);
  return { tx, ty, x, y, prevX: x, prevY: y, dx: 0, dy: 0, airFromX: x, airFromY: y, airToX: x, airToY: y, airTicks: 0, airTotal: 0, bounces: 0 };
}

/** A blast has reached a jinx (lying, or just come down in it): off it goes, the flag's way but quicker. */
function strikeJinx(w: World, j: FlyingJinx, hit: number): void {
  w.events.push({ type: 'jinxJump', tx: j.tx, ty: j.ty });
  strike(w, j, hit, TUNING.jinxJumpTiles, TUNING.jinxJumpTicks, false);
}

/**
 * Jinx football. The jinxes in the air fly on; one that comes down within `jinxTouch` of a
 * player is theirs, as if they had walked on to it (the one nearest, if two are as near:
 * the lower seat). Otherwise it lies where it comes down - unless a blast is still burning
 * there, which sends it off again - or, on a wall, crate, bomb, pickup or the flag, bounces
 * on a tile at a time. Then the lying jinxes that blasts reached this tick take off.
 */
function tickJinxes(w: World): void {
  let landed = false;
  for (const j of w.jinxes) {
    j.prevX = j.x;
    j.prevY = j.y;
    if (soar(j)) continue;
    const i = idx(j.tx, j.ty);
    const solid = w.tiles[i] !== FLOOR;
    let catcher: Player | null = null;
    let best = 0;
    for (const p of w.players) {
      if (solid || !p.alive) continue;
      const dx = Math.abs(p.x - j.x);
      const dy = Math.abs(p.y - j.y);
      if (dx >= TUNING.jinxTouch || dy >= TUNING.jinxTouch) continue;
      if (catcher === null || dx + dy < best) {
        catcher = p;
        best = dx + dy;
      }
    }
    if (catcher) {
      collect(w, catcher, JINX, j.tx, j.ty);
      j.airTotal = -1;
      landed = true;
    } else if (landFits(w, j.tx, j.ty)) {
      if (w.flameTtl[i]! > 0) {
        strikeJinx(w, j, w.flameDirs[i]!);
        continue;
      }
      w.items[i] = JINX;
      w.events.push({ type: 'jinxLand', tx: j.tx, ty: j.ty });
      j.airTotal = -1;
      landed = true;
    } else if (++j.bounces > COLS + ROWS) {
      // Nowhere to come down in a whole lap of the arena: lost.
      j.airTotal = -1;
      landed = true;
    } else {
      bounceOn(w, j, TUNING.jinxBounceTicks, false);
    }
  }
  if (landed) w.jinxes = w.jinxes.filter((j) => j.airTotal >= 0);

  for (let i = 0; i < w.jinxHit.length; i++) {
    const hit = w.jinxHit[i]!;
    if (hit === 0) continue;
    w.jinxHit[i] = 0;
    if (w.items[i] !== JINX) continue;
    w.items[i] = -1;
    const j = grounded(i % COLS, Math.floor(i / COLS));
    strikeJinx(w, j, hit & ~JINX_STRUCK);
    w.jinxes.push(j);
  }
}

/** What the player had collected goes back on to free tiles, at random. Jinxes and cuffs do not come back. */
function scatterPickups(w: World, p: Player): void {
  const free: number[] = [];
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] !== FLOOR || w.items[i]! >= 0 || w.bombGrid[i] !== 0 || w.flameTtl[i]! > 0) continue;
    if (playerOnTile(w, i % COLS, Math.floor(i / COLS))) continue;
    free.push(i);
  }
  POWERUPS.forEach((kind, k) => {
    const count = kind === 'jinx' || kind === 'cuffs' ? 0 : p.pickups[kind];
    p.pickups[kind] = 0;
    for (let c = 0; c < count && free.length > 0; c++) {
      const pick = rand(w, free.length);
      const i = free[pick]!;
      free[pick] = free[free.length - 1]!;
      free.pop();
      w.items[i] = k;
      w.events.push({ type: 'itemDropped', tx: i % COLS, ty: Math.floor(i / COLS), kind });
    }
  });
}

// ----------------------------------------------------------------- pickups

function collectItems(w: World): void {
  for (const p of w.players) {
    if (!p.alive) continue;
    const tx = tileOf(p.x);
    const ty = tileOf(p.y);
    const i = idx(tx, ty);
    const k = w.items[i]!;
    if (k < 0) continue;
    w.items[i] = -1;
    collect(w, p, k, tx, ty);
  }
}

/** Player `p` collects pickup `k` (an index into POWERUPS), found on tile (tx, ty). */
function collect(w: World, p: Player, k: number, tx: number, ty: number): void {
  const kind = POWERUPS[k]!;
  p.pickups[kind]++;
  if (kind === 'bomb') p.maxBombs = Math.min(TUNING.maxBombs, p.maxBombs + 1);
  else if (kind === 'fire') p.range = Math.min(TUNING.maxRange, p.range + 1);
  w.events.push({ type: 'pickup', tx, ty, kind, player: p.id });
  if (kind === 'jinx') giveJinx(w, p, JINXES[rand(w, JINXES.length)]!, TUNING.jinxTicks);
  if (kind === 'cuffs') cuffNearest(w, p);
}

/**
 * Cuffs: a chain closes between `p` and the nearest rival standing (the lower seat if two
 * are as near), for `cuffTicks`. If the two are chained already, its time starts again.
 * With no rival standing, nothing happens.
 */
function cuffNearest(w: World, p: Player): void {
  let near: Player | null = null;
  let best = 0;
  for (const q of w.players) {
    if (q === p || !q.alive || q.team === p.team) continue;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const d = dx * dx + dy * dy;
    if (near === null || d < best) {
      near = q;
      best = d;
    }
  }
  if (near === null) return;
  const a = Math.min(p.id, near.id);
  const b = Math.max(p.id, near.id);
  const had = w.cuffs.find((c) => c.a === a && c.b === b);
  if (had) {
    if (had.ticks >= 0) had.ticks = TUNING.cuffTicks;
  } else {
    w.cuffs.push({ a, b, ticks: TUNING.cuffTicks, taut: false });
  }
  w.events.push({ type: 'cuffed', a, b });
}

/**
 * Chains: a timed one comes off when its time is up or either player is knocked out; one
 * of cuff mode stays, and holds nobody while either is out. And a chain that someone has
 * just come up against goes taut.
 */
function tickCuffs(w: World): void {
  for (let k = w.cuffs.length - 1; k >= 0; k--) {
    const c = w.cuffs[k]!;
    const a = playerInSeat(w, c.a)!;
    const b = playerInSeat(w, c.b)!;
    if (c.ticks >= 0 && (!a.alive || !b.alive || --c.ticks <= 0)) {
      w.cuffs.splice(k, 1);
      w.events.push({ type: 'uncuffed', a: c.a, b: c.b });
      continue;
    }
    const taut = (a.chainHeld & (1 << c.b)) !== 0 || (b.chainHeld & (1 << c.a)) !== 0;
    if (taut && !c.taut) w.events.push({ type: 'chainTaut', a: c.a, b: c.b });
    c.taut = taut;
  }
}

function giveJinx(w: World, p: Player, jinx: JinxKind, ticks: number): void {
  p.jinx = jinx;
  p.jinxTicks = ticks;
  w.events.push({ type: 'jinxed', player: p.id, jinx, x: p.x, y: p.y });
}

/** A jinx is catching: coming close to a jinxed player gives you theirs, for as long as they have left. */
function spreadJinx(w: World): void {
  for (const a of w.players) {
    if (!a.alive || a.jinx === null) continue;
    for (const b of w.players) {
      if (b === a || !b.alive || b.jinx !== null) continue;
      if (Math.abs(a.x - b.x) < TUNING.jinxTouch && Math.abs(a.y - b.y) < TUNING.jinxTouch) giveJinx(w, b, a.jinx, a.jinxTicks);
    }
  }
}

// ------------------------------------------------------------------- round

/** The clock: the arena closing in when it runs low, and everyone out when it runs out. */
function tickClock(w: World): void {
  if (w.phase !== 'playing' || !hasStarted(w)) return;
  if (w.clock === 0) {
    // Capture the flag, after the clock: sudden death does not go on for ever.
    if (w.mode === 'ctf' && ++w.overtime >= TUNING.suddenDeathSeconds * TICK_HZ) {
      w.events.push({ type: 'timeUp' });
      for (const p of w.players) if (p.alive) knockOut(w, p);
    }
    return;
  }
  const closeAt = TUNING.closeInAtSeconds * TICK_HZ;
  w.clock--;
  if (w.mode === 'ctf') {
    // No closing in and no time up: from here on nobody comes back.
    if (w.clock === 0) {
      w.events.push({ type: 'suddenDeath' });
      for (const p of w.players) p.respawnIn = 0;
    }
    return;
  }
  if (w.hurry === 'music') tickMusic(w);
  if (w.clock === closeAt) {
    w.events.push({ type: 'hurry' });
    if (w.hurry === 'music') w.stopIn = between(w, TUNING.musicFirstTicks);
  }
  if (w.clock <= closeAt && w.closeNext < w.closeOrder.length && --w.closeWait <= 0) {
    w.closeWait = TUNING.closeInTicksPerTile;
    dropWall(w, w.closeOrder[w.closeNext++]!);
  }
  if (w.clock === 0) {
    // Time up: nobody wins. No shield helps.
    w.events.push({ type: 'timeUp' });
    for (const p of w.players) if (p.alive) knockOut(w, p);
  }
}

/** A whole number of ticks from `lo` to `hi`, each as likely, from the world's generator. */
const between = (w: World, [lo, hi]: readonly [number, number]): number => lo + rand(w, hi - lo + 1);

/**
 * Stop the music, from "HURRY!" on: the countdown to the next stop, and when it comes the
 * cushions and the silence; when the silence is over, the blocks.
 */
function tickMusic(w: World): void {
  if (w.sitTicks > 0 && --w.sitTicks === 0) dropOnStanding(w);
  if (w.stopIn > 0 && --w.stopIn === 0) {
    w.stopIn = between(w, TUNING.musicEveryTicks);
    const standing = w.players.filter((p) => p.alive);
    w.cushions = placeCushions(w, standing, standing.length - 1).map((tile) => ({ tile, holder: -1 }));
    w.sitTicks = TUNING.musicSitTicks;
    w.events.push({ type: 'musicStop' });
  }
}

/**
 * Where the cushions go: `want` tiles of free lawn - no crate, bomb, pickup, blast or player
 * on it, and somebody able to walk there - none within `musicNear` tiles' walk of anyone
 * standing, and, as far as can be done, each of them with one within `musicReach`. Picked
 * with the world's generator: each time the tile that brings one in reach of the most
 * players who have none yet, the first of a shuffle among equals; when none brings anybody
 * more in reach, the nearest there is to somebody who still has none; and once everyone
 * has one, any. Where the lawn is too crowded for all that, tiles nearer people will do;
 * where there is not lawn enough, fewer.
 */
function placeCushions(w: World, standing: readonly Player[], want: number): number[] {
  if (want <= 0) return [];
  const walks = standing.map((p) => walkSteps(w, idx(tileOf(p.x), tileOf(p.y))));
  const lawn: number[] = [];
  for (let i = 0; i < w.tiles.length; i++) {
    if (w.tiles[i] !== FLOOR || w.bombGrid[i] !== 0 || w.items[i]! >= 0 || w.flameTtl[i]! > 0) continue;
    if (playerOnTile(w, i % COLS, Math.floor(i / COLS)) || walks.every((d) => d[i]! < 0)) continue;
    lawn.push(i);
  }
  let picks: number[] = [];
  for (let near = TUNING.musicNear; near >= 0; near--) {
    picks = lawn.filter((i) => walks.every((d) => d[i]! < 0 || d[i]! > near));
    if (picks.length >= want) break;
  }
  for (let k = picks.length - 1; k > 0; k--) {
    const j = rand(w, k + 1);
    [picks[k], picks[j]] = [picks[j]!, picks[k]!];
  }
  const inReach = (d: Int16Array, i: number): boolean => d[i]! >= 0 && d[i]! <= TUNING.musicReach;
  const covered = standing.map(() => false);
  const chosen: number[] = [];
  while (chosen.length < want && picks.length > 0) {
    let best = 0;
    let bestGain = 0;
    picks.forEach((i, n) => {
      const gain = walks.reduce((sum, d, k) => sum + (!covered[k] && inReach(d, i) ? 1 : 0), 0);
      if (gain > bestGain) {
        best = n;
        bestGain = gain;
      }
    });
    // Nobody else can have one within reach: the nearest there is to somebody who has none,
    // and that will do for them.
    let pickedFor = -1;
    if (bestGain === 0) {
      let bestWalk = -1;
      picks.forEach((i, n) => {
        walks.forEach((d, k) => {
          if (covered[k] || d[i]! < 0 || (bestWalk >= 0 && d[i]! >= bestWalk)) return;
          best = n;
          bestWalk = d[i]!;
          pickedFor = k;
        });
      });
    }
    const tile = picks.splice(best, 1)[0]!;
    chosen.push(tile);
    walks.forEach((d, k) => {
      if (inReach(d, tile)) covered[k] = true;
    });
    if (pickedFor >= 0) covered[pickedFor] = true;
  }
  return chosen;
}

/** Tiles' walk from tile `from` to every other, over lawn with no bomb on it; -1 where nobody could walk. */
function walkSteps(w: World, from: number): Int16Array {
  const d = new Int16Array(w.tiles.length).fill(-1);
  d[from] = 0;
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    for (const j of [i - COLS, i + 1, i + COLS, i - 1]) {
      if (d[j] !== -1 || w.tiles[j] !== FLOOR || w.bombGrid[j] !== 0) continue;
      d[j] = d[i]! + 1;
      queue.push(j);
    }
  }
  return d;
}

/**
 * Stop the music, once everybody has moved: whoever has got off their cushion, or been
 * knocked out, lets it go; and a cushion that nobody sits on and no bomb keeps is taken by
 * whoever's centre is on it - the nearest its middle, if two are (as near: the lower seat).
 */
function tickCushions(w: World): void {
  for (const c of w.cushions) {
    const tx = c.tile % COLS;
    const ty = Math.floor(c.tile / COLS);
    if (c.holder >= 0) {
      const p = playerInSeat(w, c.holder);
      if (p && p.alive && tileOf(p.x) === tx && tileOf(p.y) === ty) continue;
      w.events.push({ type: 'cushionFreed', player: c.holder, tx, ty });
      c.holder = -1;
    }
    if (w.bombGrid[c.tile] !== 0) continue;
    let sitter: Player | null = null;
    let best = 0;
    for (const p of w.players) {
      if (!p.alive || tileOf(p.x) !== tx || tileOf(p.y) !== ty) continue;
      const off = Math.abs(p.x - centre(tx)) + Math.abs(p.y - centre(ty));
      if (sitter === null || off < best) {
        sitter = p;
        best = off;
      }
    }
    if (!sitter) continue;
    c.holder = sitter.id;
    w.events.push({ type: 'cushionTaken', player: sitter.id, tx, ty });
    // Anybody else who stepped on to it this very tick is a moment too late: back where they were.
    for (const p of w.players) {
      if (p === sitter || !p.alive || tileOf(p.x) !== tx || tileOf(p.y) !== ty) continue;
      if (tileOf(p.prevX) === tx && tileOf(p.prevY) === ty) continue;
      p.x = p.prevX;
      p.y = p.prevY;
    }
  }
}

/**
 * Stop the music, the silence over: a wall block drops on everyone not sitting on a
 * cushion, where they stand, and stays, as in the closing arena. (Anyone whose centre is on
 * a cushion somebody else sits on is knocked out all the same, but the sitter keeps it and
 * no block lands there.) Then the cushions go, and the music comes back.
 */
function dropOnStanding(w: World): void {
  const seated = w.cushions.map((c) => c.holder);
  for (const p of w.players) {
    if (!p.alive || seated.includes(p.id)) continue;
    const i = idx(tileOf(p.x), tileOf(p.y));
    if (cushionBars(w, i, p)) knockOut(w, p);
    else dropWall(w, i);
  }
  w.cushions = [];
  w.events.push({ type: 'musicOn' });
}

/** A wall block comes down on a tile for good, on top of whatever is there. */
function dropWall(w: World, i: number): void {
  const tx = i % COLS;
  const ty = Math.floor(i / COLS);
  const bomb = bombAt(w, tx, ty);
  if (bomb) {
    unground(w, bomb);
    w.bombs.splice(w.bombs.indexOf(bomb), 1);
    const owner = playerInSeat(w, bomb.owner);
    if (owner) owner.activeBombs--;
  }
  // A bomb sliding off this tile keeps going; it just has nothing left to let go of.
  for (const b of w.bombs) if (b.tail === i) b.tail = -1;
  w.tiles[i] = WALL;
  w.hidden[i] = -1;
  w.armour[i] = 0;
  w.items[i] = -1;
  w.burn[i] = 0;
  w.flameTtl[i] = 0;
  w.flameMask[i] = 0;
  w.flameDirs[i] = 0;
  w.flameBy[i] = 0;
  w.bombGrid[i] = 0;
  w.events.push({ type: 'wallDrop', tx, ty });
  // No shield helps against this.
  for (const p of w.players) {
    if (p.alive && tileOf(p.x) === tx && tileOf(p.y) === ty) knockOut(w, p);
  }
}

/** The teams that still have someone standing. */
export function teamsStanding(w: World): number[] {
  const teams: number[] = [];
  for (const p of w.players) if (p.alive && !teams.includes(p.team)) teams.push(p.team);
  return teams;
}

function tickRound(w: World): void {
  if (w.phase === 'playing') {
    // Capture the flag: while the clock runs the knocked-out come back, so nothing is decided.
    if (w.mode === 'ctf' && w.clock > 0) return;
    if (teamsStanding(w).length <= 1) {
      // The deciding knock-out: the round ends exactly `roundEndDelayTicks` later.
      w.phase = 'ending';
      w.endTimer = TUNING.roundEndDelayTicks;
    }
  } else if (w.phase === 'ending' && --w.endTimer <= 0) {
    // A capture settles it. Otherwise: the last team standing, and a knock-out during
    // the wait still counts - nobody left is a draw.
    const left = teamsStanding(w);
    w.phase = 'over';
    w.result = { winner: w.scored >= 0 ? w.scored : left.length === 1 ? left[0]! : null };
    // Taking the round takes the dunce cap off (in teams: the team taking it).
    const wearer = playerInSeat(w, w.cap);
    if (wearer && wearer.team === w.result.winner) {
      w.events.push({ type: 'capOff', player: wearer.id });
      w.cap = -1;
    }
    w.events.push({ type: 'roundOver', winner: w.result.winner });
  }
}
