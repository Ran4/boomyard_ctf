/**
 * The game simulation: pure, deterministic, no DOM. `step` advances one tick.
 * Rendering and input live elsewhere and only read this state.
 */

import { COLS, HALF, POWERUPS, POWERUP_COUNTS, ROWS, TILE, TUNING } from '../config.ts';
import type { PowerupKind } from '../config.ts';
import { createRng } from './rng.ts';

export const FLOOR = 0;
export const WALL = 1;
export const CRATE = 2;

export const UP = 0;
export const RIGHT = 1;
export const DOWN = 2;
export const LEFT = 3;
export type Dir = 0 | 1 | 2 | 3;
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;

/** Bits of `flameMask`: which neighbours a blast tile connects to. */
export const maskBit = (d: Dir): number => 1 << d;

export interface PlayerInput {
  /** Held directions, most recently pressed first. */
  dirs: readonly Dir[];
  /** True on the tick the bomb button went down. */
  bomb: boolean;
}

export const NO_INPUT: PlayerInput = { dirs: [], bomb: false };

export interface Player {
  id: number;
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
  maxBombs: number;
  activeBombs: number;
  range: number;
  /** How many of each pickup this player has collected. */
  pickups: Record<PowerupKind, number>;
}

export interface Bomb {
  tx: number;
  ty: number;
  owner: number;
  fuse: number;
  range: number;
  age: number;
}

export type GameEvent =
  | { type: 'bombPlaced'; tx: number; ty: number; player: number }
  | { type: 'explosion'; tx: number; ty: number }
  | { type: 'crateBurning'; tx: number; ty: number }
  | { type: 'crateGone'; tx: number; ty: number }
  | { type: 'itemBurned'; tx: number; ty: number; kind: PowerupKind }
  | { type: 'pickup'; tx: number; ty: number; kind: PowerupKind; player: number }
  | { type: 'death'; player: number; x: number; y: number }
  | { type: 'roundOver'; result: RoundResult };

/** Outcome from player one's point of view. */
export type RoundResult = 'win' | 'lose' | 'draw';

export interface World {
  seed: number;
  tick: number;
  tiles: Uint8Array;
  /** Pickup hidden under a crate: index into POWERUPS, or -1. */
  hidden: Int8Array;
  /** Pickup lying on the floor: index into POWERUPS, or -1. */
  items: Int8Array;
  /** Ticks a blast stays on this tile; 0 = no blast. */
  flameTtl: Uint8Array;
  flameMask: Uint8Array;
  /** Ticks until a burning crate is gone; 0 = not burning. */
  burn: Uint8Array;
  /** 1 where a bomb sits. */
  bombGrid: Uint8Array;
  bombs: Bomb[];
  players: Player[];
  phase: 'playing' | 'ending' | 'over';
  endTimer: number;
  result: RoundResult | null;
  /** What happened during the latest tick. */
  events: GameEvent[];
}

export const idx = (tx: number, ty: number): number => ty * COLS + tx;
export const tileOf = (v: number): number => Math.floor(v / TILE);
export const centre = (t: number): number => t * TILE + HALF;

/** Spawn tiles, player one first. */
export const SPAWNS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [COLS - 2, ROWS - 2],
  [COLS - 2, 1],
  [1, ROWS - 2],
];

export function createWorld(seed: number): World {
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

  // Each spawn keeps itself and its two neighbours clear, so there is room to dodge the first bomb.
  const keepClear = new Set<number>();
  for (const [sx, sy] of SPAWNS) {
    keepClear.add(idx(sx, sy));
    keepClear.add(idx(sx + (sx === 1 ? 1 : -1), sy));
    keepClear.add(idx(sx, sy + (sy === 1 ? 1 : -1)));
  }

  const free: number[] = [];
  for (let i = 0; i < n; i++) if (tiles[i] === FLOOR && !keepClear.has(i)) free.push(i);
  rng.shuffle(free);
  const crates = free.slice(0, Math.round(free.length * TUNING.crateFill));
  for (const i of crates) tiles[i] = CRATE;

  // Hide the pickups under crates. `crates` is already in random order.
  let next = 0;
  POWERUPS.forEach((kind, k) => {
    for (let c = 0; c < POWERUP_COUNTS[kind] && next < crates.length; c++) hidden[crates[next++]!] = k;
  });

  const players = SPAWNS.map(([sx, sy], id) => createPlayer(id, sx, sy));

  return {
    seed,
    tick: 0,
    tiles,
    hidden,
    items: new Int8Array(n).fill(-1),
    flameTtl: new Uint8Array(n),
    flameMask: new Uint8Array(n),
    burn: new Uint8Array(n),
    bombGrid: new Uint8Array(n),
    bombs: [],
    players,
    phase: 'playing',
    endTimer: 0,
    result: null,
    events: [],
  };
}

function createPlayer(id: number, tx: number, ty: number): Player {
  const pickups = {} as Record<PowerupKind, number>;
  for (const kind of POWERUPS) pickups[kind] = 0;
  return {
    id,
    cpu: id !== 0,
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
    maxBombs: TUNING.startBombs,
    activeBombs: 0,
    range: TUNING.startRange,
    pickups,
  };
}

/** Advance the world by one tick. `inputs[i]` drives `players[i]`; missing entries stand still. */
export function step(w: World, inputs: ReadonlyArray<PlayerInput | undefined>): void {
  w.events.length = 0;
  if (w.phase === 'over') return;
  w.tick++;

  // Blasts and burning crates begun on earlier ticks age first, so that one begun on tick
  // N with a life of L is there for exactly ticks N .. N+L-1.
  ageFlames(w);
  ageBurningCrates(w);

  const started = w.tick > TUNING.roundStartTicks;
  for (const p of w.players) {
    p.prevX = p.x;
    p.prevY = p.y;
    if (!p.alive) {
      p.deadTicks++;
      continue;
    }
    const input = (started && inputs[p.id]) || NO_INPUT;
    movePlayer(w, p, input);
    if (input.bomb) placeBomb(w, p);
  }

  tickBombs(w);
  scorch(w);
  collectItems(w);
  tickRound(w);
}

// ---------------------------------------------------------------- movement

/** Can a player walk into this tile? */
function isOpen(w: World, tx: number, ty: number): boolean {
  const i = idx(tx, ty);
  return w.tiles[i] === FLOOR && w.bombGrid[i] === 0;
}

const isBorder = (tx: number, ty: number): boolean => tx <= 0 || ty <= 0 || tx >= COLS - 1 || ty >= ROWS - 1;
const isPerpendicular = (a: Dir, b: Dir): boolean => (a + b) % 2 === 1;

/** Is the lane in `dir` open from the tile the player's centre is in? */
function laneOpen(w: World, p: Player, dir: Dir): boolean {
  return isOpen(w, tileOf(p.x) + DX[dir], tileOf(p.y) + DY[dir]);
}

interface Move {
  x: number;
  y: number;
  /** Distance covered, along and across together; 0 means nothing happens. */
  dist: number;
}

/**
 * Where one tick of walking in `dir` would take the player. See `TUNING` in config.ts
 * for the rules; T below is the tile under the player's centre.
 */
function plan(w: World, p: Player, dir: Dir, speed: number): Move {
  const horizontal = dir === LEFT || dir === RIGHT;
  const sign = dir === RIGHT || dir === DOWN ? 1 : -1;
  const along = horizontal ? p.x : p.y;
  const across = horizontal ? p.y : p.x;
  const aheadX = tileOf(p.x) + DX[dir];
  const aheadY = tileOf(p.y) + DY[dir];
  const open = isOpen(w, aheadX, aheadY);

  // Along: free if the tile ahead is open, otherwise only up to T's centre.
  const room = open ? speed : Math.max(0, -sign * (along - centre(tileOf(along))));
  const stepAlong = Math.min(speed, room);
  // Across: drawn towards T's centre line in the same tick - except by the outer wall.
  const off = across - centre(tileOf(across));
  const drift = open || !isBorder(aheadX, aheadY) ? Math.min(speed, Math.abs(off)) : 0;

  const newAlong = along + sign * stepAlong;
  const newAcross = across - Math.sign(off) * drift;
  return { x: horizontal ? newAlong : newAcross, y: horizontal ? newAcross : newAlong, dist: stepAlong + drift };
}

function movePlayer(w: World, p: Player, input: PlayerInput): void {
  const held = input.dirs;
  if (held.length < 2) p.turnTile = -1;
  if (held.length === 0) {
    p.moving = false;
    return;
  }
  const speed = TUNING.baseSpeed;
  const a = held[0]!;
  const b = held.length > 1 ? held[1]! : a;

  // Which direction to try first, and which to fall back on.
  let first = a;
  let second = a;
  if (b !== a) {
    if (a === p.facing || b === p.facing) {
      const other = a === p.facing ? b : a;
      const here = idx(tileOf(p.x), tileOf(p.y));
      if (plan(w, p, p.facing, speed).dist === 0) {
        // Held hard against something: the other key is ignored until this one is released.
        if (TUNING.blockedFacingKeyWins) {
          p.moving = false;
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
  let move = plan(w, p, first, speed);
  if (move.dist === 0 && second !== first) {
    dir = second;
    move = plan(w, p, second, speed);
  }
  if (move.dist === 0) {
    p.moving = false;
    p.facing = first; // turn to face what is in the way
    return;
  }
  p.x = move.x;
  p.y = move.y;
  p.facing = dir;
  p.moving = true;
  p.walkTicks++;
}

// ------------------------------------------------------------------- bombs

function placeBomb(w: World, p: Player): void {
  if (p.activeBombs >= p.maxBombs) return;
  const tx = tileOf(p.x);
  const ty = tileOf(p.y);
  const i = idx(tx, ty);
  if (w.tiles[i] !== FLOOR || w.bombGrid[i] !== 0) return;
  w.bombs.push({ tx, ty, owner: p.id, fuse: TUNING.bombFuseTicks, range: p.range, age: 0 });
  w.bombGrid[i] = 1;
  p.activeBombs++;
  w.events.push({ type: 'bombPlaced', tx, ty, player: p.id });
}

function tickBombs(w: World): void {
  for (const b of w.bombs) {
    // The tick a bomb is laid does not count: the blast comes exactly `bombFuseTicks` later.
    if (b.age > 0) b.fuse--;
    b.age++;
  }
  // Explosions can shorten other fuses to zero, so keep going until none are due.
  for (;;) {
    const due = w.bombs.findIndex((b) => b.fuse <= 0);
    if (due < 0) break;
    const [bomb] = w.bombs.splice(due, 1);
    explode(w, bomb!);
  }
}

function explode(w: World, bomb: Bomb): void {
  const { tx, ty } = bomb;
  w.bombGrid[idx(tx, ty)] = 0;
  w.players[bomb.owner]!.activeBombs--;
  w.events.push({ type: 'explosion', tx, ty });

  let centreMask = 0;
  for (const d of [UP, RIGHT, DOWN, LEFT] as const) {
    let reach = 0;
    for (let n = 1; n <= bomb.range; n++) {
      const x = tx + DX[d] * n;
      const y = ty + DY[d] * n;
      const i = idx(x, y);
      const tile = w.tiles[i];
      if (tile === WALL) break;
      if (tile === CRATE) {
        if (w.burn[i] === 0) {
          w.burn[i] = TUNING.crateBurnTicks;
          w.events.push({ type: 'crateBurning', tx: x, ty: y });
        }
        break;
      }
      if (w.bombGrid[i] !== 0) {
        const other = w.bombs.find((b) => b.tx === x && b.ty === y)!;
        other.fuse = Math.min(other.fuse, TUNING.chainDelayTicks);
        break;
      }
      reach = n;
      if (w.items[i] >= 0) {
        // A pickup soaks up the blast: it burns, and the blast goes no further.
        w.events.push({ type: 'itemBurned', tx: x, ty: y, kind: POWERUPS[w.items[i]!]! });
        w.items[i] = -1;
        break;
      }
    }
    const back = maskBit(((d + 2) % 4) as Dir);
    for (let n = 1; n <= reach; n++) {
      const i = idx(tx + DX[d] * n, ty + DY[d] * n);
      w.flameTtl[i] = TUNING.flameTicks;
      w.flameMask[i] |= back | (n < reach ? maskBit(d) : 0);
    }
    if (reach > 0) centreMask |= maskBit(d);
  }
  const c = idx(tx, ty);
  w.flameTtl[c] = TUNING.flameTicks;
  w.flameMask[c] |= centreMask;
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
    if (w.flameTtl[i] === 0) w.flameMask[i] = 0;
  }
}

/** Blasts knock out whoever's centre is in them, and set off bombs lying in them. */
function scorch(w: World): void {
  for (const p of w.players) {
    if (p.alive && w.flameTtl[idx(tileOf(p.x), tileOf(p.y))]! > 0) {
      p.alive = false;
      p.moving = false;
      p.deadTicks = 0;
      w.events.push({ type: 'death', player: p.id, x: p.x, y: p.y });
    }
  }
  for (const b of w.bombs) {
    if (w.flameTtl[idx(b.tx, b.ty)]! > 0) b.fuse = Math.min(b.fuse, TUNING.chainDelayTicks);
  }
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
    const kind = POWERUPS[k]!;
    w.items[i] = -1;
    p.pickups[kind]++;
    // Only "one more bomb" does anything so far; the rest are collected and counted.
    if (kind === 'bomb') p.maxBombs = Math.min(TUNING.maxBombs, p.maxBombs + 1);
    w.events.push({ type: 'pickup', tx, ty, kind, player: p.id });
  }
}

// ------------------------------------------------------------------- round

function tickRound(w: World): void {
  const human = w.players[0]!;
  const rivalsLeft = w.players.some((p) => p.id !== 0 && p.alive);
  if (w.phase === 'playing') {
    if (!human.alive || !rivalsLeft) {
      // The deciding knock-out: the round ends exactly `roundEndDelayTicks` later.
      w.phase = 'ending';
      w.endTimer = TUNING.roundEndDelayTicks;
    }
  } else if (w.phase === 'ending' && --w.endTimer <= 0) {
    w.phase = 'over';
    w.result = human.alive ? 'win' : rivalsLeft ? 'lose' : 'draw';
    w.events.push({ type: 'roundOver', result: w.result });
  }
}
