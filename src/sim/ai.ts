/**
 * CPU players. `cpuInput` looks at the world and returns the buttons a CPU holds this
 * tick - the same input a human gives, so a CPU can do nothing a human cannot.
 *
 * Every few ticks, or at once when something happens, a CPU:
 *  1. works out the danger map: for every tile, when a blast will be on it (fuses, chain
 *     reactions, sliding bombs) and when a wall block will land on it;
 *  2. searches the lanes from where it stands, tile by tile, timing each step against
 *     that map, so that a path never walks into a blast;
 *  3. if its own tile is going to burn, heads for the nearest tile that is not (flee);
 *  4. otherwise picks the most worthwhile tile to go to - a pickup, a spot from which a
 *     bomb burns crates (farming) or reaches a rival (hunting) - and lays a bomb there if,
 *     with that bomb added to the danger map, there is still somewhere to flee to.
 *
 * And when no walk gets clear in time, it flops, if a dive does: the fourth button twice,
 * like anybody. With the Mitt, the stronger levels punch a rival on the next tile into a
 * blast that is coming.
 *
 * When the music stops, every tile but a free cushion is deadly once the silence is over:
 * it runs for the nearest cushion it gets to before anybody else, and sits tight on it -
 * unless a blast is coming there. It never knows when the music will stop next. In powder
 * keg an unlit bomb goes off when the bombs are due to be lit (which the status bar shows)
 * and the fuse after that, and it lays bombs only in BUILD.
 *
 * That is the strongest level. The weaker ones (`CPU_LEVELS` in config.ts) notice other
 * players' bombs late, do not foresee chain reactions, do not look for the trapping bomb,
 * pick fights less often and dawdle between errands.
 *
 * Pure and deterministic: a CPU's only state is its `Cpu` record, with its own seeded
 * generator. The scratch arrays below are reused between calls and carry nothing over.
 */

import { COLS, CPU, CPU_LEVELS, CPU_LEVEL_DEFAULT, HALF, POWERUPS, ROWS, TICK_HZ, TILE, TUNING } from '../config.ts';
import type { CpuLevel } from '../config.ts';
import { rngStep, rngValue } from './rng.ts';
import {
  CRATE,
  DIRS,
  DOWN,
  DX,
  DY,
  FLOOR,
  LEFT,
  NO_INPUT,
  RIGHT,
  UP,
  WALL,
  centre,
  chainedBy,
  cushionBars,
  flagOn,
  flopCourse,
  hasStarted,
  idx,
  isDazed,
  isFlopping,
  isSitting,
  mayLay,
  playerInSeat,
  punchTile,
  speedOf,
  ticksToLight,
  tileOf,
} from './world.ts';
import type { Dir, Player, PlayerInput, World } from './world.ts';

export interface Cpu {
  seat: number;
  /** Strength, 1 upwards: an index into `CPU_LEVELS`, plus one. */
  level: number;
  /** State of this CPU's own generator. */
  rng: number;
  /** Tiles still to walk, next one first. */
  path: number[];
  /** The tile it has decided to go to, or -1. */
  target: number;
  /** Ticks until it next looks at the arena. */
  thinkIn: number;
  /** Buttons to press on the coming tick. */
  pressBomb: boolean;
  pressDetonate: boolean;
  /** A flop being carried out: the way it goes (or -1), and how many ticks into the two presses it is. */
  flop: Dir | -1;
  flopTick: number;
  /** A punch to throw on the coming tick, the way it goes (turning that way first if need be), or -1. */
  punch: Dir | -1;
  /** A tile where laying a bomb turned out to leave no way out, and until which tick to remember that. */
  noBombTile: number;
  noBombUntil: number;
  /** Standing about until this tick (the weaker levels do). */
  idleUntil: number;
  /** Ticks spent wanting to move without getting anywhere. */
  stuck: number;
  lastX: number;
  lastY: number;
}

/** The profile for a level; anything above the strongest built plays as the strongest. */
const profile = (level: number): CpuLevel => CPU_LEVELS[Math.min(CPU_LEVELS.length, Math.max(1, level)) - 1]!;

export function createCpu(seed: number, seat: number, level: number = CPU_LEVEL_DEFAULT): Cpu {
  return {
    seat,
    level,
    rng: (Math.imul(seed ^ 0x51ed270b, seat * 2 + 1) ^ 0xa5a5a5a5) >>> 0,
    path: [],
    target: -1,
    thinkIn: 1 + seat * 2,
    pressBomb: false,
    pressDetonate: false,
    flop: -1,
    flopTick: 0,
    punch: -1,
    noBombTile: -1,
    noBombUntil: 0,
    idleUntil: 0,
    stuck: 0,
    lastX: 0,
    lastY: 0,
  };
}

const N = COLS * ROWS;
/** "No blast coming" in the danger map. */
export const NEVER = 1 << 28;
const JINX = POWERUPS.indexOf('jinx');
const STEP = [-COLS, 1, COLS, -1] as const; // tile index offsets, by direction

// --- the danger map. Up to two spans of blast per tile: the first one coming, and
// everything after it lumped together. Times are ticks from now.
const blast1From = new Int32Array(N);
const blast1To = new Int32Array(N);
const blast2From = new Int32Array(N);
const blast2To = new Int32Array(N);
/** Ticks until a wall block lands on the tile. */
const wallAt = new Int32Array(N);
/** Crates that a bomb already lying about is going to burn, and when each will be gone. */
const doomed = new Uint8Array(N);
const goneAt = new Int32Array(N);
/** The iron each strong crate will have left once the bombs lying about have gone off. */
const armourLeft = new Uint8Array(N);
/** Living rivals standing on the tile. */
const rivals = new Uint8Array(N);
/** Jinx football: tiles a jinx in the air is coming down on, or may bounce on to. */
const jinxLand = new Uint8Array(N);
/** Stop the music: tiles' walk from where another player stands, to see who gets to a cushion first; and its own queue, the search's being in use. */
const theirSteps = new Int16Array(N);
const theirQueue = new Int16Array(N);

// --- bombs waiting to go off, for working out chain reactions.
const MAX_PENDING = 64;
const pendTile = new Int32Array(MAX_PENDING);
const pendRange = new Int32Array(MAX_PENDING);
const pendAt = new Int32Array(MAX_PENDING);
const pendDone = new Uint8Array(MAX_PENDING);
let pending = 0;

// --- the lane search.
const steps = new Int16Array(N);
/** Ticks from now until the CPU's centre crosses into the tile. */
const enterAt = new Int32Array(N);
const cameFrom = new Int16Array(N);
const queue = new Int16Array(N);
let reached = 0;
/** Ticks kept clear on either side of a blast, in the search under way. */
let margin: number = CPU.safety;
/** A tile to treat as taken by a bomb that is not there yet, or -1. */
let pretendBomb = -1;
/** A tile is somewhere to stand only if no wall block lands on it for this many ticks. */
let restNeed: number = CPU.restTicks;
/** Capture the flag: the tile the flag stands on, or -1. Solid, and it stops a blast. */
let flagTile = -1;
/** The level of the CPU doing the thinking. */
let lv: CpuLevel = profile(CPU_LEVELS.length);
/** Remote bombs wait for their owner, for good: only a blast that reaches one sets it off. */
let remoteWaits = false;

function random(cpu: Cpu, n: number): number {
  cpu.rng = rngStep(cpu.rng);
  return rngValue(cpu.rng) % n;
}

function markBlast(i: number, at: number): void {
  const to = at + TUNING.flameTicks;
  if (blast1From[i] === NEVER) {
    blast1From[i] = at;
    blast1To[i] = to;
  } else if (at <= blast1To[i]!) {
    // Blasts are marked in the order they happen, so this one overlaps or follows on.
    if (to > blast1To[i]!) blast1To[i] = to;
  } else if (blast2From[i] === NEVER) {
    blast2From[i] = at;
    blast2To[i] = to;
  } else if (to > blast2To[i]!) {
    blast2To[i] = to;
  }
}

/** Where a sliding bomb will be when it goes off (or stops). */
function slideEnd(w: World, tx: number, ty: number, dir: Dir, ticks: number): number {
  let tiles = Math.floor((ticks * TUNING.kickSpeed) / TILE) + 1;
  let i = idx(tx, ty);
  while (tiles-- > 0) {
    const next = i + STEP[dir];
    if (w.tiles[next] !== FLOOR || w.bombGrid[next] !== 0 || w.items[next]! >= 0 || rivals[next] !== 0) break;
    i = next;
  }
  return i;
}

/**
 * Fill in the danger map. `extra` is a tile to pretend this CPU has just laid a bomb on,
 * or -1.
 */
function findDanger(w: World, me: Player, extra: number): void {
  blast1From.fill(NEVER);
  blast1To.fill(0);
  blast2From.fill(NEVER);
  blast2To.fill(0);
  doomed.fill(0);
  armourLeft.set(w.armour);

  for (let i = 0; i < N; i++) {
    if (w.flameTtl[i]! > 0) {
      blast1From[i] = 0;
      blast1To[i] = w.flameTtl[i]!;
    }
    goneAt[i] = w.burn[i]! > 0 ? w.burn[i]! : NEVER;
  }

  pending = 0;
  for (const b of w.bombs) {
    if (b.state === 'gone' || pending >= MAX_PENDING - 1) continue;
    // A weaker CPU takes a moment to notice a bomb that is not its own.
    if (b.owner !== me.id && b.age < lv.notice) continue;
    // Powder keg: an unlit bomb is lit when BUILD is over, and everybody can see when that is.
    let at = b.unlit ? ticksToLight(w) + b.fuse : !b.remote ? b.fuse : remoteWaits ? NEVER : b.owner === me.id ? CPU.ownRemoteTicks : CPU.otherRemoteTicks;
    let tile = idx(b.tx, b.ty);
    if (b.state === 'air') {
      // Coming down on something solid it will bounce on; where to is not worked out.
      if (w.tiles[tile] !== FLOOR) continue;
      at += b.airTotal - b.airTicks;
    } else if (b.slide >= 0) tile = slideEnd(w, b.tx, b.ty, b.slide as Dir, at);
    else if (lv.chains && w.flameTtl[tile]! > 0) at = Math.min(at, TUNING.chainDelayTicks);
    pendTile[pending] = tile;
    pendRange[pending] = b.range;
    pendAt[pending] = Math.max(0, at);
    pendDone[pending] = 0;
    pending++;
  }
  if (extra >= 0) {
    const remote = me.pickups.remote > 0;
    const burning = lv.chains && blast1From[extra] !== NEVER ? blast1From[extra]! + TUNING.chainDelayTicks : NEVER;
    pendTile[pending] = extra;
    pendRange[pending] = me.jinx === 'weak' ? 1 : me.range;
    const fuse = w.mode === 'keg' ? ticksToLight(w) + TUNING.kegFuseTicks : TUNING.bombFuseTicks;
    pendAt[pending] = Math.min(remote ? CPU.ownRemoteTicks : fuse, burning);
    pendDone[pending] = 0;
    pending++;
  }

  // Set them off in order of time; a blast that reaches another bomb brings it forward.
  for (let round = 0; round < pending; round++) {
    let k = -1;
    for (let j = 0; j < pending; j++) if (pendDone[j] === 0 && (k < 0 || pendAt[j]! < pendAt[k]!)) k = j;
    pendDone[k] = 1;
    const at = pendAt[k]!;
    // The rest wait for ever (remote bombs nothing sets off).
    if (at >= NEVER) break;
    const from = pendTile[k]!;
    markBlast(from, at);
    for (const d of DIRS) {
      let i = from;
      // Past a pickup the blast may or may not carry on: the pickup may be gone by then.
      let unsure = false;
      for (let n = 1; n <= pendRange[k]!; n++) {
        i += STEP[d];
        const tile = w.tiles[i];
        if (tile === WALL) break;
        if (tile === CRATE) {
          // A crate that an earlier blast will have burned away by then stops nothing.
          if (goneAt[i]! <= at) {
            markBlast(i, at);
            continue;
          }
          // A strong crate loses its iron and stands.
          if (armourLeft[i]! > 0) {
            armourLeft[i]--;
            break;
          }
          doomed[i] = 1;
          if (goneAt[i] === NEVER) goneAt[i] = at + TUNING.crateBurnTicks;
          break;
        }
        let other = -1;
        for (let j = 0; j < pending; j++) if (pendDone[j] === 0 && pendTile[j] === i) other = j;
        if (other >= 0) {
          const chained = at + TUNING.chainDelayTicks;
          // The weaker levels do not see chain reactions coming.
          if (lv.chains && chained < pendAt[other]!) {
            if (!unsure) {
              pendAt[other] = chained;
            } else if (pending < MAX_PENDING) {
              // It may go off early or on its own fuse: reckon with both.
              pendTile[pending] = i;
              pendRange[pending] = pendRange[other]!;
              pendAt[pending] = chained;
              pendDone[pending] = 0;
              pending++;
            }
          }
          break;
        }
        markBlast(i, at);
        if (i === flagTile) break;
        if (w.items[i]! >= 0) unsure = true;
        // A player holding a shield stops a blast, but here every player is see-through:
        // whoever holds it may step aside before the bang, so a CPU never counts on cover.
      }
    }
  }
}

function findWalls(w: World, me: Player): void {
  wallAt.fill(NEVER);
  restNeed = CPU.restTicks;
  if (isSitting(w)) {
    // Stop the music: when the silence is over, a block lands everywhere but on a cushion
    // that is free or this CPU's own - so only such a cushion is somewhere to stand.
    wallAt.fill(w.sitTicks);
    for (const c of w.cushions) if (c.holder < 0 || c.holder === me.id) wallAt[c.tile] = NEVER;
    restNeed = w.sitTicks + 1;
    return;
  }
  if (w.closeNext >= w.closeOrder.length) return;
  const until = Math.max(0, w.clock - TUNING.closeInAtSeconds * TICK_HZ);
  // Further ahead than this it does not matter yet.
  if (until > 20 * TICK_HZ) return;
  let at = until + w.closeWait;
  for (let k = w.closeNext; k < w.closeOrder.length; k++) {
    wallAt[w.closeOrder[k]!] = at;
    at += TUNING.closeInTicksPerTile;
  }
  // As the arena fills up nowhere is safe for long: settle for the later half of what is left.
  restNeed = Math.min(CPU.restTicks, (at - TUNING.closeInTicksPerTile) >> 1);
}

/** Is a blast on tile `i` at any time between `from` and `to`, give or take the safety margin? */
function burnsBetween(i: number, from: number, to: number): boolean {
  if (blast1From[i] === NEVER) return false;
  const m = margin;
  if (from < blast1To[i]! + m && to > blast1From[i]! - m) return true;
  return blast2From[i] !== NEVER && from < blast2To[i]! + m && to > blast2From[i]! - m;
}

/** Could the CPU stop on tile `i`, getting there at tick `at`, and be left alone? */
function canRest(i: number, at: number): boolean {
  if (wallAt[i]! < at + restNeed || jinxLand[i] !== 0) return false;
  if (blast1From[i] === NEVER) return true;
  const last = blast2From[i] === NEVER ? blast1To[i]! : blast2To[i]!;
  return last + margin < at;
}

/**
 * Breadth-first over the lanes from tile `start`, timing each step: a tile is entered only
 * if no blast is on it while the CPU would be there. The first step is timed from where
 * the CPU really is in its tile, the rest at `tpt` ticks a tile. Leaves `steps`, `enterAt`,
 * `cameFrom` and the tiles reached, nearest first, in `queue[0..reached)`.
 */
function search(w: World, me: Player, start: number, tpt: number, shunJinx: boolean, turn: number): void {
  const speed = speedOf(me);
  const offX = me.x - centre(tileOf(me.x));
  const offY = me.y - centre(tileOf(me.y));
  steps.fill(-1);
  steps[start] = 0;
  enterAt[start] = 0;
  queue[0] = start;
  reached = 1;
  for (let head = 0; head < reached; head++) {
    const i = queue[head]!;
    const n = steps[i]! + 1;
    for (let k = 0; k < 4; k++) {
      // Which direction is tried first decides between equally near tiles; `turn` varies
      // it, so that no corner of the arena is favoured.
      const d = ((k + turn) & 3) as Dir;
      const j = i + STEP[d];
      if (steps[j]! >= 0) continue;
      const enter = i === start ? Math.ceil(Math.max(0, HALF - (offX * DX[d] + offY * DY[d])) / speed) : enterAt[i]! + tpt;
      const leave = enter + tpt;
      const tile = w.tiles[j];
      if (tile !== FLOOR) continue;
      if (w.bombGrid[j] !== 0 || j === pretendBomb || j === flagTile) continue;
      // Somebody else's cushion is solid.
      if (w.cushions.length > 0 && cushionBars(w, j, me)) continue;
      // A chain reaches only so far; where the partner is now is all there is to go on.
      if (w.cuffs.length > 0 && chainedBy(w, me, i, j) >= 0) continue;
      if (shunJinx && (w.items[j] === JINX || jinxLand[j] !== 0)) continue;
      if (wallAt[j]! <= leave + CPU.safety) continue;
      // A shield just used up makes the walker blast-proof for a while.
      if (leave + margin >= me.invulnTicks && burnsBetween(j, enter, leave)) continue;
      steps[j] = n;
      enterAt[j] = enter;
      cameFrom[j] = i;
      queue[reached++] = j;
    }
  }
}

function pathTo(cpu: Cpu, start: number, goal: number): void {
  cpu.path.length = 0;
  for (let i = goal; i !== start; i = cameFrom[i]!) cpu.path.push(i);
  cpu.path.reverse();
}

/** Tiles between two tiles, walking the lanes as the crow flies. */
const gap = (a: number, b: number): number => Math.abs((a % COLS) - (b % COLS)) + Math.abs(Math.floor(a / COLS) - Math.floor(b / COLS));

/**
 * Capture the flag: what it is worth to this CPU's team to have a blast travelling in
 * direction `d` reach the flag. Out through the team's own goal, or down on its corner
 * tile, is the prize; nearer the team's corner is good, further away is bad, a capture for
 * another team is worst. (A taken tile makes the flag bounce on; that is not foreseen.)
 */
function flagWorth(w: World, me: Player, d: Dir): number {
  const home = w.homes[me.team]!;
  let at = flagTile;
  for (let k = 0; k < TUNING.flagJumpTiles; k++) {
    at += STEP[d];
    const goal = w.goals[at]!;
    if (goal >= 0) return goal === me.team ? CPU.captureValue : -CPU.captureValue;
    // Off the edge it comes in on the far side: nobody's gain worth planning for.
    if (at % COLS === 0 || at % COLS === COLS - 1 || at < COLS || at >= N - COLS) return 0;
  }
  // Coming down on a team's corner tile is a capture as well.
  const corner = w.homes.indexOf(at);
  if (corner >= 0) return corner === me.team ? CPU.captureValue : -CPU.captureValue;
  return (gap(flagTile, home) - gap(at, home)) * CPU.flagValue;
}

/** What a bomb laid on tile `from` would be worth: crates it burns, rivals it reaches, where it sends the flag. */
function bombWorth(w: World, me: Player, from: number, countRivals: boolean): number {
  const range = me.jinx === 'weak' ? 1 : me.range;
  let worth = 0;
  for (const d of DIRS) {
    let i = from;
    for (let n = 1; n <= range; n++) {
      i += STEP[d];
      if (i === flagTile) {
        worth += flagWorth(w, me, d);
        break;
      }
      const tile = w.tiles[i];
      if (tile === WALL) break;
      if (tile === CRATE) {
        // A strong crate takes more than one bomb: this one is its share of the job.
        if (w.burn[i] === 0 && doomed[i] === 0) worth += CPU.crateValue / (armourLeft[i]! + 1);
        break;
      }
      if (w.bombGrid[i] !== 0) break;
      if (countRivals && rivals[i] !== 0) worth += CPU.rivalValue;
      if (w.items[i]! >= 0) {
        // Burning a pickup is a waste. A jinx does not burn: it flies on (jinx football).
        worth += w.items[i] === JINX ? jinxShot(w, me, i, d, countRivals) : -CPU.crateValue;
        break;
      }
    }
  }
  return worth;
}

/**
 * Jinx football: what it is worth to send the jinx lying on tile `i` flying the way `d`
 * goes. Out of the way is worth something - CPUs will not walk over one, and two can shut
 * a corner off; on to a rival standing where it comes down a good deal more; on to this
 * CPU or a team-mate, as much against. Over the outer wall, where it comes in is not
 * worked out.
 */
function jinxShot(w: World, me: Player, i: number, d: Dir, countRivals: boolean): number {
  const tx = (i % COLS) + DX[d] * TUNING.jinxJumpTiles;
  const ty = Math.floor(i / COLS) + DY[d] * TUNING.jinxJumpTiles;
  const away = CPU.crateValue / 2;
  if (tx <= 0 || ty <= 0 || tx >= COLS - 1 || ty >= ROWS - 1) return away;
  const land = idx(tx, ty);
  if (w.players.some((p) => p.alive && p.team === me.team && idx(tileOf(p.x), tileOf(p.y)) === land)) return -CPU.jinxShotValue;
  return countRivals && rivals[land] !== 0 ? CPU.jinxShotValue : away;
}

/**
 * Hunting: would a bomb laid on `here` leave some rival with nowhere to go? Leaves the
 * danger map and the search in a state the caller has to redo.
 */
function wouldTrap(w: World, me: Player, here: number): boolean {
  findDanger(w, me, here);
  pretendBomb = here;
  margin = 0; // they may cut it as fine as they like
  let trapped = false;
  for (const p of w.players) {
    if (p.team === me.team || !p.alive || trapped) continue;
    const at = idx(tileOf(p.x), tileOf(p.y));
    // Standing clear of every blast, or on our own tile and so leaving the way we do.
    if (at === here || blast1From[at] === NEVER) continue;
    search(w, p, at, Math.ceil(TILE / speedOf(p)), false, 0);
    trapped = true;
    for (let q = 0; q < reached && trapped; q++) if (canRest(queue[q]!, enterAt[queue[q]!]!)) trapped = false;
  }
  pretendBomb = -1;
  margin = CPU.safety;
  return trapped;
}

/** Look at the arena and decide: where to go, and whether to press anything. */
function think(w: World, cpu: Cpu, me: Player): void {
  const here = idx(tileOf(me.x), tileOf(me.y));
  const tpt = Math.ceil(TILE / speedOf(me));
  lv = profile(cpu.level);
  cpu.pressBomb = false;
  cpu.pressDetonate = false;

  const flag = w.flag;
  flagTile = flag && flag.state === 'ground' && flagOn(w, flag.tx, flag.ty) ? idx(flag.tx, flag.ty) : -1;
  // Jinx football: where each jinx in the air comes down, and the tile after, should it bounce.
  jinxLand.fill(0);
  for (const j of w.jinxes) {
    jinxLand[idx(j.tx, j.ty)] = 1;
    const next = idx((j.tx + j.dx + COLS) % COLS, (j.ty + j.dy + ROWS) % ROWS);
    jinxLand[next] = 1;
  }
  rivals.fill(0);
  let nearestRival = -1;
  let nearestGap = NEVER;
  for (const p of w.players) {
    // Team-mates are not rivals (their bombs hurt all the same).
    if (p.team === me.team || !p.alive) continue;
    const tx = tileOf(p.x);
    const ty = tileOf(p.y);
    rivals[idx(tx, ty)] = 1;
    const gap = Math.abs(tx - tileOf(me.x)) + Math.abs(ty - tileOf(me.y));
    if (gap < nearestGap) {
      nearestGap = gap;
      nearestRival = idx(tx, ty);
    }
  }

  const turn = random(cpu, 4);
  findWalls(w, me);
  findDanger(w, me, -1);
  search(w, me, here, tpt, true, turn);

  // Flee: this tile is going to burn, or a wall block is coming.
  if (!canRest(here, 0)) {
    cpu.target = -1;
    // Keep running for the refuge already chosen, if it still is one. With the music
    // stopped, rather for the nearest cushion it gets to before anybody else.
    let refuge = cpu.path.length > 0 ? cpu.path[cpu.path.length - 1]! : -1;
    if (isSitting(w)) refuge = firstCushion(w, me, refuge);
    if (flee(cpu, here, refuge)) return;
    // Jinxes were kept out of the search; better jinxed than knocked out.
    search(w, me, here, tpt, false, turn);
    if (flee(cpu, here, refuge)) return;
    // Cut it fine rather than stand and wait for it.
    margin = 2;
    search(w, me, here, tpt, false, turn);
    const out = flee(cpu, here, refuge);
    margin = CPU.safety;
    if (!out) {
      // No walk gets clear in time. A dive may: two tiles in the time it takes to walk half of one.
      if (flopOut(w, cpu, me, here, turn)) return;
      lastResort(w, cpu, me, here, tpt, turn);
      // Shut in with a remote bomb of our own for good: set it off and be done.
      if (w.bombs.some((b) => b.owner === me.id && b.remote && b.state === 'ground' && b.age >= CPU.remoteGiveUpTicks)) cpu.pressDetonate = true;
    }
    return;
  }

  // Sitting on a cushion while the music is stopped: stay there.
  if (isSitting(w)) {
    cpu.path.length = 0;
    cpu.target = -1;
    return;
  }

  // Safe here. A remote bomb of ours can go off: we are clear of every blast.
  if (me.pickups.remote > 0) {
    for (const b of w.bombs) {
      if (b.owner !== me.id || !b.remote || b.state !== 'ground') continue;
      const next = cpu.path.length > 0 ? cpu.path[0]! : here;
      if (b.age >= CPU.remoteWaitTicks && blast1From[next] === NEVER) cpu.pressDetonate = true;
      break;
    }
  }

  // A rival on the next tile, and a blast coming to where a punch would knock them: punch.
  if (lv.punchesPlayers && me.pickups.mitt > 0 && me.frozenTicks === 0) {
    const way = punchWay(w, me, here);
    if (way >= 0) {
      cpu.punch = way;
      cpu.path.length = 0;
      cpu.target = -1;
      return;
    }
  }

  // The weaker levels take their time between one errand and the next.
  if (w.tick < cpu.idleUntil) return;

  const canLay = me.activeBombs < (me.jinx === 'weak' ? 1 : me.maxBombs) && me.jinx !== 'noBombs' && mayLay(w);
  // Rivals in reach of a bomb count only when it is in the mood for a fight, and normally
  // only from a spot it can be on at once: they move. From "HURRY!" on it goes looking.
  const rush = w.mode === 'ctf' ? w.clock === 0 : w.clock <= TUNING.closeInAtSeconds * TICK_HZ;
  const fighting = random(cpu, 100) < (rush ? Math.max(lv.attack, CPU.rushAttack) : lv.attack);
  const reach = rush ? CPU.rushReach : 1;
  const closing = wallAt[w.closeOrder[w.closeOrder.length - 1]!] !== NEVER;
  const mayLayHere = canLay && w.tiles[here] === FLOOR && w.bombGrid[here] === 0 && !(here === cpu.noBombTile && w.tick < cpu.noBombUntil);

  // Hunting: a bomb right here that traps a rival beats everything else.
  let trap = false;
  if (lv.traps && mayLayHere && nearestGap <= me.range + 2) {
    trap = wouldTrap(w, me, here);
    findDanger(w, me, -1);
    search(w, me, here, tpt, true, turn);
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const trapNow = trap && attempt === 0;
    let best = trapNow ? here : -1;
    let bestScore = 0;
    let bestIsBomb = trapNow;
    for (let q = 0; q < reached && !trapNow; q++) {
      const i = queue[q]!;
      const n = steps[i]!;
      if (!canRest(i, enterAt[i]!)) continue;
      let value = 0;
      if (w.items[i]! >= 0 && w.items[i] !== JINX) value += CPU.itemValue;
      let bomb = 0;
      if (canLay && w.tiles[i] === FLOOR && !(i === cpu.noBombTile && w.tick < cpu.noBombUntil)) {
        bomb = bombWorth(w, me, i, fighting && n <= reach);
        if (bomb > 0) value += bomb;
      }
      // A tile that a wall block is going to land on is half as good a place to go.
      if (closing && wallAt[i] !== NEVER) value /= 2;
      if (value <= 0) continue;
      let score = (value * 100) / (n + CPU.nearness);
      if (i === cpu.target) score *= 1.25; // do not dither between two near-equal goals
      score = (score * (100 - random(cpu, lv.whim + 1))) / 100 + random(cpu, 8);
      if (score > bestScore) {
        best = i;
        bestScore = score;
        bestIsBomb = bomb > 0;
      }
    }

    if (best < 0) {
      // Nothing to collect or burn: close in on the nearest rival, or (the weakest) wander.
      best = here;
      if (!lv.stalks && !rush) {
        if (cpu.target >= 0 && cpu.target !== here && steps[cpu.target]! > 0 && canRest(cpu.target, enterAt[cpu.target]!)) {
          best = cpu.target;
        } else {
          const pick = queue[random(cpu, reached)]!;
          if (canRest(pick, enterAt[pick]!)) best = pick;
        }
      } else if (nearestRival >= 0) {
        let bestGap = NEVER;
        const rx = nearestRival % COLS;
        const ry = Math.floor(nearestRival / COLS);
        for (let q = 0; q < reached; q++) {
          const i = queue[q]!;
          if (!canRest(i, enterAt[i]!)) continue;
          // Keep off the tiles the closing arena is about to take, if there is a choice.
          const gap = Math.abs((i % COLS) - rx) + Math.abs(Math.floor(i / COLS) - ry) + (wallAt[i] !== NEVER ? 6 : 0);
          if (gap < bestGap) {
            bestGap = gap;
            best = i;
          }
        }
      }
      cpu.target = best;
      pathTo(cpu, here, best);
      return;
    }

    cpu.target = best;
    if (best !== here) {
      pathTo(cpu, here, best);
      return;
    }
    cpu.path.length = 0;
    if (!bestIsBomb) return;

    // On the spot. Lay the bomb only if there is still somewhere to flee to afterwards,
    // with time to spare.
    findDanger(w, me, here);
    margin = CPU.safety + CPU.bombCaution;
    search(w, me, here, tpt, false, turn);
    const wayOut = flee(cpu, here, -1);
    margin = CPU.safety;
    if (wayOut) {
      cpu.pressBomb = true;
      cpu.target = -1;
      return;
    }
    cpu.noBombTile = here;
    cpu.noBombUntil = w.tick + 90;
    cpu.target = -1;
    findDanger(w, me, -1);
    search(w, me, here, tpt, true, turn);
  }
}

/**
 * Stop the music: of the free cushions the latest search reaches in time, the nearest that
 * this CPU gets to before anybody else could (walking the lanes at their own speed); if it
 * gets to none first, `otherwise`.
 */
function firstCushion(w: World, me: Player, otherwise: number): number {
  const theirs = new Map<number, number>();
  for (const c of w.cushions) if (c.holder < 0) theirs.set(c.tile, NEVER);
  for (const q of w.players) {
    if (q === me || !q.alive) continue;
    walkFrom(w, idx(tileOf(q.x), tileOf(q.y)));
    const tpt = Math.ceil(TILE / speedOf(q));
    for (const [tile, at] of theirs) if (theirSteps[tile]! >= 0) theirs.set(tile, Math.min(at, theirSteps[tile]! * tpt));
  }
  let best = -1;
  for (const [tile, at] of theirs) {
    if (steps[tile]! < 0 || !canRest(tile, enterAt[tile]!) || enterAt[tile]! >= at) continue;
    if (best < 0 || enterAt[tile]! < enterAt[best]!) best = tile;
  }
  return best >= 0 ? best : otherwise;
}

/** Tiles' walk from tile `start` over the lanes - past no wall, crate or bomb - into `theirSteps`; -1 where it cannot. Near enough: a cushion somebody sits on is walked through. */
function walkFrom(w: World, start: number): void {
  theirSteps.fill(-1);
  theirSteps[start] = 0;
  theirQueue[0] = start;
  let end = 1;
  for (let head = 0; head < end; head++) {
    const i = theirQueue[head]!;
    for (const d of DIRS) {
      const j = i + STEP[d];
      if (theirSteps[j]! >= 0 || w.tiles[j] !== FLOOR || w.bombGrid[j] !== 0) continue;
      theirSteps[j] = theirSteps[i]! + 1;
      theirQueue[end++] = j;
    }
  }
}

/**
 * The Mitt on a rival: the way in which a punch would find a rival on the next tile and
 * knock them on to a tile that a blast reaches while they are being knocked or seeing
 * stars - or -1. A way the CPU does not face it turns to as it punches, with a step of its
 * walking; the punch has to reach the same tile from before and after that step. It is
 * thought of only on a tile no blast is coming to, so the 11 ticks of standing still after
 * the punch cost nothing: the way out is to stay put.
 */
function punchWay(w: World, me: Player, here: number): Dir | -1 {
  for (const d of DIRS) {
    const turned: Player = { ...me, facing: d };
    const at = punchTile(turned);
    const step = d === me.facing ? 0 : speedOf(me);
    if (at === here || w.bombGrid[at] !== 0 || punchTile({ ...turned, x: me.x + DX[d] * step, y: me.y + DY[d] * step }) !== at) continue;
    const rival = w.players.some(
      (q) => q.team !== me.team && q.alive && q.punchProofTicks === 0 && !isFlopping(q) && !isDazed(q) && idx(tileOf(q.x), tileOf(q.y)) === at,
    );
    if (!rival) continue;
    // Where they end up: the next tile on, unless something there stops them.
    let land = at + STEP[d];
    if (w.tiles[land] !== FLOOR || w.bombGrid[land] !== 0 || land === flagTile) land = at;
    const keep = margin;
    margin = 0;
    const caught = burnsBetween(land, CPU.punchFrom, CPU.punchWithin);
    margin = keep;
    if (caught) return d;
  }
  return -1;
}

/**
 * Set the path to a tile that can be rested on: `prefer` if it will do, otherwise the
 * nearest. Uses the latest search.
 */
function flee(cpu: Cpu, here: number, prefer: number): boolean {
  if (prefer >= 0 && steps[prefer]! > 0 && canRest(prefer, enterAt[prefer]!)) {
    pathTo(cpu, here, prefer);
    return true;
  }
  for (let q = 0; q < reached; q++) {
    const i = queue[q]!;
    if (!canRest(i, enterAt[i]!)) continue;
    pathTo(cpu, here, i);
    return true;
  }
  return false;
}

/**
 * The flop as a way out: is there a direction in which walking on while the fourth button
 * is pressed twice, and then the dive, crosses no blast, has nobody ahead to land on, and
 * ends on a tile that will be left alone from then on - the CPU lies there for a while and
 * can do nothing about what comes? If so, set it going.
 */
function flopOut(w: World, cpu: Cpu, me: Player, here: number, turn: number): boolean {
  // Walking goes on for the tick of each press and the ticks between them.
  const walk = CPU.flopTapGap + 1;
  const reach = walk * speedOf(me) + TUNING.flopDiveTicks * TUNING.flopSpeed + TUNING.flopTouch;
  margin = CPU.flopMargin;
  let way: Dir | -1 = -1;
  for (let k = 0; k < 4 && way < 0; k++) {
    const d = ((k + turn) & 3) as Dir;
    const course = flopCourse(w, me, d, walk);
    const land = course.length;
    // A dive that gets nowhere, or not off this tile, is no way out.
    if (land <= walk || course[land - 1] === here) continue;
    const ahead = w.players.some((q) => {
      if (q === me || !q.alive) return false;
      const along = (q.x - me.x) * DX[d] + (q.y - me.y) * DY[d];
      const across = Math.abs((q.x - me.x) * DY[d]) + Math.abs((q.y - me.y) * DX[d]);
      return along > 0 && along < reach && across < TUNING.flopTouch;
    });
    if (ahead) continue;
    let clear = canRest(course[land - 1]!, land);
    for (let s = 1; s <= land && clear; s++) {
      const i = course[s - 1]!;
      if (wallAt[i]! <= s + CPU.safety) clear = false;
      else if (s + margin >= me.invulnTicks && burnsBetween(i, s, s + 1)) clear = false;
    }
    if (clear) way = d;
  }
  margin = CPU.safety;
  if (way < 0) return false;
  cpu.flop = way;
  cpu.flopTick = 0;
  cpu.path.length = 0;
  cpu.target = -1;
  return true;
}

/**
 * No way out that the timing allows. Run for it all the same: to the nearest tile that no
 * blast is coming to, or failing that the one that stays untouched longest. (When a blast
 * comes is partly a guess - somebody else's remote bomb may never go off at all.)
 */
function lastResort(w: World, cpu: Cpu, me: Player, here: number, tpt: number, turn: number): void {
  margin = -NEVER; // no blast stops this search
  search(w, me, here, tpt, false, turn);
  margin = CPU.safety;
  let best = here;
  let bestAt = -1;
  for (let q = 0; q < reached; q++) {
    const i = queue[q]!;
    const at = Math.min(blast1From[i]!, wallAt[i]!);
    // The queue is nearest first, so the first tile that is clear for good is the one.
    if (at > bestAt) {
      bestAt = at;
      best = i;
      if (at === NEVER) break;
    }
  }
  pathTo(cpu, here, best);
}

/** The buttons a CPU holds this tick. Call once per tick, before `step`. */
export function cpuInput(w: World, cpu: Cpu): PlayerInput {
  const me = playerInSeat(w, cpu.seat);
  if (!me || !hasStarted(w) || w.phase === 'over') return NO_INPUT;
  if (!me.alive) {
    // Knocked out. In capture the flag it will be back, somewhere else: forget every plan.
    cpu.path.length = 0;
    cpu.target = -1;
    cpu.thinkIn = 1;
    return NO_INPUT;
  }

  // Diving, flat on the ground or punched: nothing to press, and whatever was planned is off.
  if (isFlopping(me) || isDazed(me)) {
    cpu.path.length = 0;
    cpu.target = -1;
    cpu.flop = -1;
    cpu.punch = -1;
    cpu.thinkIn = 1;
    return NO_INPUT;
  }
  // Carrying out a flop: face the way it goes and press the fourth button twice.
  if (cpu.flop >= 0) {
    const n = cpu.flopTick++;
    const dir = cpu.flop as Dir;
    if (n >= CPU.flopTapGap) cpu.flop = -1;
    return { dirs: [dir], bomb: false, stop: n === 0 || n === CPU.flopTapGap };
  }

  // React to what happened last tick.
  for (const e of w.events) {
    if (
      e.type === 'bombPlaced' ||
      e.type === 'explosion' ||
      e.type === 'kick' ||
      e.type === 'punch' ||
      e.type === 'punched' ||
      e.type === 'bombLanded' ||
      e.type === 'wallDrop' ||
      e.type === 'flagLand' ||
      e.type === 'jinxJump' ||
      e.type === 'hurry' ||
      e.type === 'musicStop' ||
      e.type === 'cushionTaken' ||
      e.type === 'cushionFreed' ||
      e.type === 'kegLight'
    ) {
      if (cpu.thinkIn > CPU.reaction) cpu.thinkIn = CPU.reaction;
      break;
    }
  }

  const here = idx(tileOf(me.x), tileOf(me.y));
  if (cpu.path.length > 0 && cpu.path[0] === here) {
    cpu.path.shift();
    // Arrived: the weaker levels stand about for a while before the next errand.
    if (cpu.path.length === 0) cpu.idleUntil = w.tick + random(cpu, profile(cpu.level).dawdle + 1);
  }

  // Wanting to move and getting nowhere: look again.
  if (cpu.path.length > 0 && me.x === cpu.lastX && me.y === cpu.lastY) {
    if (++cpu.stuck > 10) cpu.thinkIn = 0;
  } else {
    cpu.stuck = 0;
  }
  cpu.lastX = me.x;
  cpu.lastY = me.y;

  if (--cpu.thinkIn <= 0) {
    think(w, cpu, me);
    cpu.thinkIn = CPU.thinkEvery + random(cpu, 3);
    cpu.stuck = 0;
  }

  const dirs: Dir[] = [];
  const punch = cpu.punch;
  cpu.punch = -1;
  if (punch >= 0) {
    // Turn that way, if not facing it already, and punch on the same tick.
    if (me.facing !== punch) dirs.push(punch as Dir);
  } else if (cpu.pressBomb) {
    // Stand still for the tick the bomb goes down: a step could carry the centre into
    // the next tile, and the bomb with it, which is not the tile the way out was planned from.
  } else if (cpu.path.length > 0) {
    const next = cpu.path[0]!;
    const dir = DIRS.find((d) => here + STEP[d] === next);
    if (
      dir === undefined ||
      w.bombGrid[next] !== 0 ||
      w.tiles[next] === WALL ||
      (w.cuffs.length > 0 && chainedBy(w, me, here, next) >= 0) ||
      (w.cushions.length > 0 && cushionBars(w, next, me))
    ) {
      // The path no longer fits the arena, the chain has been pulled the other way, or somebody sits on the cushion.
      cpu.path.length = 0;
      cpu.thinkIn = 0;
    } else if (w.flameTtl[next]! > 1 && me.invulnTicks < 20) {
      // Never walk into a blast that is there to see; wait for it.
    } else {
      dirs.push(dir);
    }
  } else {
    // Standing: settle on the middle of the tile - unless the end of a chain lies that way,
    // where the press would drag the partner instead: a CPU takes it for a wall.
    const dx = centre(tileOf(me.x)) - me.x;
    const dy = centre(tileOf(me.y)) - me.y;
    const speed = speedOf(me);
    const settle = Math.abs(dx) >= speed ? (dx > 0 ? RIGHT : LEFT) : Math.abs(dy) >= speed ? (dy > 0 ? DOWN : UP) : -1;
    if (settle >= 0 && !(w.cuffs.length > 0 && chainedBy(w, me, here, here + STEP[settle as Dir]) >= 0)) dirs.push(settle as Dir);
  }

  const input: PlayerInput = {
    dirs,
    bomb: cpu.pressBomb,
    punch: punch >= 0,
    detonate: cpu.pressDetonate,
  };
  cpu.pressBomb = false;
  cpu.pressDetonate = false;
  return input;
}

/**
 * Your character gives up first: can the player in `seat` no longer walk clear? True when a
 * blast is coming to their tile and no tile they can walk to in time stays clear of it -
 * worked out as the strongest CPU would, cutting it as fine as can be (no safety margin).
 * Only fuses count: a remote bomb waits, unless a blast with a fuse behind it sets it off.
 * Kicking, punching, the remote and the flop are left out on purpose - whoever gets out by
 * one of those has beaten the odds. Never doomed: a player holding a shield or blinking
 * because one has just been used up, and one in a flop or seeing stars, who cannot walk.
 * For the screen only; it changes nothing in the world.
 */
export function doomedOnFoot(w: World, seat: number): boolean {
  const me = playerInSeat(w, seat);
  if (!me || !me.alive || !hasStarted(w) || w.phase === 'over') return false;
  if (me.pickups.shield > 0 || me.invulnTicks > 0 || isFlopping(me) || isDazed(me)) return false;
  lv = profile(CPU_LEVELS.length);
  const flag = w.flag;
  flagTile = flag && flag.state === 'ground' && flagOn(w, flag.tx, flag.ty) ? idx(flag.tx, flag.ty) : -1;
  // A jinx coming down is no reason to give up.
  jinxLand.fill(0);
  // A kicked bomb stops at whoever stands in its way.
  rivals.fill(0);
  for (const p of w.players) if (p.alive) rivals[idx(tileOf(p.x), tileOf(p.y))] = 1;
  findWalls(w, me);
  remoteWaits = true;
  findDanger(w, me, -1);
  remoteWaits = false;
  const here = idx(tileOf(me.x), tileOf(me.y));
  if (blast1From[here] === NEVER) return false;
  margin = 0;
  search(w, me, here, Math.ceil(TILE / speedOf(me)), false, 0);
  // The search lets a walk leave this tile whenever it likes; the blast may get here first.
  const leaveBy = blast1From[here]!;
  let shutIn = true;
  for (let q = 1; q < reached && shutIn; q++) {
    const i = queue[q]!;
    let first = i;
    while (cameFrom[first] !== here) first = cameFrom[first]!;
    if (enterAt[first]! <= leaveBy && canRest(i, enterAt[i]!)) shutIn = false;
  }
  margin = CPU.safety;
  return shutIn;
}

/** For tests: the danger map as a CPU of the given level in `seat` sees it - ticks until a blast is on each tile. */
export function dangerMap(w: World, seat: number, level: number = CPU_LEVELS.length): Int32Array {
  const me = playerInSeat(w, seat)!;
  lv = profile(level);
  flagTile = -1;
  rivals.fill(0);
  findDanger(w, me, -1);
  return blast1From.slice();
}
