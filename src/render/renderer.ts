/**
 * Draws the game the way a 16-bit console would: a 256 x 240 screen of 16 px tiles,
 * every sprite on a whole pixel, frame animation instead of rotation or scaling, and
 * the finished picture enlarged by a whole factor with hard pixel edges.
 */

import { CHAIN_LENGTH_MAX, CHAIN_LENGTH_MIN, COLS, JINX_LABELS, ROWS, SEATS, TICK_HZ, TILE, TUNING } from '../config.ts';
import { isCuffMode } from '../match.ts';
import type { Match } from '../match.ts';
import {
  HURRIES,
  HURRY_LABELS,
  MAX_LEVEL,
  MAX_ROUNDS,
  MIN_LEVEL,
  MIN_ROUNDS,
  MODES,
  MODE_LABELS,
  MUT_BACK,
  MUT_CAP,
  MUT_CHAIN,
  MUT_CUFFS,
  MUT_EVENTS,
  ROW_HURRY,
  ROW_LEVEL,
  ROW_MODE,
  ROW_MUTATORS,
  ROW_ROUNDS,
  ROW_START,
  ROW_TEAMS,
  SEAT_CHOICES,
  SEAT_CHOICE_LABELS,
  TEAM_SETS,
  canStart,
  hasHurry,
  mutatorsLabel,
  teamOfSeat,
} from '../menu.ts';
import type { Menu } from '../menu.ts';
import {
  CRATE,
  DOWN,
  DX,
  DY,
  FLOOR,
  JINX,
  LEFT,
  RIGHT,
  UP,
  WALL,
  cushionAt,
  hasStarted,
  idx,
  isClosingIn,
  isDazed,
  isFlopping,
  isLit,
  isSitting,
  kegBlastIn,
  playerInSeat,
} from '../sim/world.ts';
import type { Bomb, Dir, Flag, FlyingJinx, GameEvent, Player, World } from '../sim/world.ts';
import { drawPlainText, drawText, drawTextCentred, textWidth } from './font.ts';
import {
  ANGEL_H,
  ANGEL_PAD,
  ANGEL_W,
  BALL_H,
  BALL_W,
  BOMB_H,
  BOMB_W,
  CAP_BASE,
  CAP_H,
  CAP_SMALL_W,
  CAP_W,
  CUSHION_LIFT,
  FLAG_H,
  FLAG_POLE_X,
  FLAG_W,
  FLOP_DOWN,
  FLOP_H,
  FLOP_RIGHT,
  FLOP_UP,
  FLOP_W,
  HEAD_H,
  HEAD_W,
  HERO_BACK,
  HERO_FRONT,
  HERO_SIDE,
  HERO_W,
  MOTH_H,
  MOTH_W,
  PLAYER_COLOURS,
  SHIELD_H,
  SHIELD_W,
  STARS_H,
  STARS_W,
  T,
  TILE_CRATE,
  TILE_CRATE_BURN,
  TILE_CRATE_STRONG,
  TILE_FLOOR,
  TILE_FLOOR_ALT,
  TILE_PILLAR,
  TILE_SHADE,
  TILE_SHADE_ALT,
  TILE_WALL,
  characterOf,
  colourOfLook,
  lookOf,
} from './sprites.ts';
import type { Drawable, Sprites } from './sprites.ts';

export const SCREEN_W = 256;
export const SCREEN_H = 240;
const HUD_H = 16;
/** Simulation sub-units per screen pixel. */
const SUB = TILE / T;
/**
 * Where the arena's top-left corner lands on screen. The arena is 272 x 240 with its
 * border wall, so half a tile of wall is cropped left and right; the top wall shows
 * 12 px under the status bar (room for a head on the top row) and the bottom wall 4 px.
 */
const ORIGIN_X = -(COLS * T - SCREEN_W) / 2;
const ORIGIN_Y = HUD_H - 4;

/**
 * How thick a blast is over its life, as measured: nine steps lasting this many ticks
 * each (31 in all), thin to fat and back. Levels index the rows of flames.png.
 */
const BLAST_STEP_TICKS = [2, 3, 4, 4, 5, 4, 4, 3, 2];
const BLAST_STEP_LEVEL = [0, 1, 2, 3, 4, 3, 2, 1, 0];
/** Ticks after the blast at which a crate moves on to its next crumbling frame (of 44). */
const CRATE_BURN_AT = [2, 14, 24, 32];

const HUD_BG = '#181830';
const PANEL = '#283058';
const PANEL_EDGE = '#404878';
const DIM = '#5c6488';
const PALE = '#c0c8e8';
const GOLD = '#f8c820';
const RED = '#f04030';
const DRAW_COLOUR = '#a0a8c8';
/** Where each seat's face sits in the status bar: two either side of the clock. */
const HUD_SEAT_X = [6, 40, 184, 218];
/** How high a punched bomb rises, and one that is bouncing on. Measured: about 16 and 8 px. */
const PUNCH_RISE = 16;
const BOUNCE_RISE = 8;
/** How high a flop's dive rises at its middle. */
const FLOP_RISE = 6;
/** Flat on the ground, the legs change places every this many ticks. */
const FLOP_KICK_TICKS = 4;
/** Pixels a dropping wall block falls each tick. */
const BLOCK_FALL = 3;
/** Knocked out: ticks of white flash before the angel rises. */
const KNOCK_FLASH = 16;
/** Punched: the player rocks from one foot to the other every this many ticks, and the stars go round every this many. */
const DAZE_ROCK_TICKS = 6;
const STARS_SPIN_TICKS = 5;
/**
 * Where a held shield goes, by the way the player faces (up, right, down, left): its
 * top-left corner from the player's centre line and the top of the sprite. On the side
 * they face, at arm's height.
 */
const SHIELD_AT: readonly (readonly [number, number])[] = [
  [-8, 12],
  [3, 12],
  [-1, 13],
  [-12, 12],
];
/** Lying flat, the shield lies a little lower. */
const SHIELD_FLOP_DROP = 5;
/**
 * Each jinx's own look (suggestion 64 of `features/100_suggestions.html`, without the
 * sneeze). Slow: the iron ball trails this many pixels from the feet, on its chain. Hasty:
 * the walk cycle goes this many times as fast. Dropsy and Hasty: a bomb the jinx lays falls
 * out of the poncho, from this high, in this many ticks. No bombs: a moth flutters up for
 * this long, in seconds, and no more than this many at once.
 */
const BALL_CHAIN = 11;
const HASTY_STEP = 3;
const DROP_FROM = 10;
const DROP_TICKS = 8;
const MOTH_LIFE = 1.2;
const MOTHS_MAX = 12;
/** A sweat drop off the head lasts this long, in seconds. */
const SWEAT_LIFE = 0.45;
/**
 * The travelling dunce cap: how far down from the top of the head (the tips of the ears)
 * its band sits; how long its hop from one head to the next takes, in seconds, and how high
 * it goes; how far above a head it drops from, when it was nobody's; how long it tumbles
 * when it comes off, and how often it turns a quarter as it does.
 */
const CAP_SINK = 6;
const CAP_HOP_SECONDS = 0.4;
const CAP_HOP_RISE = 20;
const CAP_DROP = 40;
const CAP_TUMBLE_SECONDS = 1.6;
const CAP_TURN_SECONDS = 0.07;
/** How long "HURRY!" and "TIME UP!" stay up, in frames. Measured for the first: about 193. */
const BANNER_FRAMES = 193;
/** Powder keg: how long each second of the fuse (3, 2, 1) stays up big, in frames. */
const COUNT_FRAMES = 50;
/** Stop the music: the cushions' pink, for "SIT!". */
const PINK = '#f070b8';
/**
 * Seconds the result window is up before "PRESS ANY KEY" appears; until then a press does
 * nothing, so a player still mashing the bomb key cannot skip past the score.
 */
export const RESULT_KEY_SECONDS = 2;
/**
 * Capture the flag: what the flag says when everyone has been knocked out and it has the
 * arena to itself. One at random, in a speech bubble, a new one every few seconds.
 */
const LONELY_FLAG = [
  "I'M LONELY.",
  'HELLO? ANYONE?',
  'FINALLY, SOME PEACE.',
  'SO... DO I WIN?',
  'WAS IT SOMETHING I SAID?',
  "I'LL JUST WAVE, THEN.",
  'WELL, THAT ESCALATED.',
  'THIS IS FINE.',
  'WHO TAKES ME HOME NOW?',
  'I FLAP ALONE.',
  "IF I HAD LEGS, I'D RUN.",
  'ALL THIS FOR ME?',
  "I DIDN'T DO IT.",
  'BEST. ROUND. EVER.',
  'SAME TIME NEXT ROUND?',
  "I'M STILL STANDING!",
  'MOM, COME PICK ME UP.',
  'WHAT A LOVELY GARDEN.',
  'I SAW NOTHING.',
  'TEN SECONDS OF ME TIME.',
];
/** Ticks alone before the flag speaks, and between one line and the next. */
const LONELY_AFTER = 30;
const LONELY_EVERY = 240;
/** Characters on a line of the speech bubble. */
const BUBBLE_CHARS = 16;

/** Break `text` into lines of at most `width` characters, between words. */
function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.length - 1;
    if (last >= 0 && lines[last]!.length + 1 + word.length <= width) lines[last] += ` ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** How high the flag rises on a jump, and on a bounce. */
const FLAG_RISE = 22;
const FLAG_BOUNCE_RISE = 10;
/** And a jinx sent flying, as a punched bomb does. */
const JINX_RISE = 16;
const JINX_BOUNCE_RISE = 8;

/** Which of a team's players this is: 0 for the first in seat order. It picks the shade of the team's colour. */
const memberOf = (w: World, p: Player): number => w.players.filter((q) => q.team === p.team).indexOf(p);
const lookOfPlayer = (w: World, p: Player): number => lookOf(p.team, memberOf(w, p));

const isBorderTile = (tx: number, ty: number): boolean => tx === 0 || ty === 0 || tx === COLS - 1 || ty === ROWS - 1;
/** Border wall and pillars: the part of the arena that is painted once. */
const isBuiltIn = (tx: number, ty: number): boolean => isBorderTile(tx, ty) || (tx % 2 === 0 && ty % 2 === 0);

/** Which lawn tile goes where: two variants in a checkerboard, each with a shaded twin. */
function floorCell(tx: number, ty: number, shaded: boolean): number {
  if ((tx + ty) % 2 === 0) return shaded ? TILE_SHADE : TILE_FLOOR;
  return shaded ? TILE_SHADE_ALT : TILE_FLOOR_ALT;
}

/** Positions in arena pixels, speeds in pixels per second. Drawn as hard squares. */
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  colour: string;
  gravity: number;
}

interface Floater {
  x: number;
  y: number;
  text: string;
  age: number;
  colour: string;
  /** Twice the size, for "OOPS!". */
  big?: boolean;
}

/** Where the dunce cap sits on a player: the middle of its band, which way it points (a frame of cap.png), and how see-through. */
interface CapSeat {
  x: number;
  y: number;
  frame: number;
  alpha: number;
}

export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly sprites: Sprites;
  /** Floor, border wall and pillars: they never change during a round. */
  private readonly background: HTMLCanvasElement;
  private particles: Particle[] = [];
  private floaters: Floater[] = [];
  private lastTime = 0;
  private frame = 0;
  /** "HURRY!", "TIME UP!" and the like across the arena, its colour, and the frames it has left. */
  private banner = '';
  private bannerColour = RED;
  private bannerFrames = 0;
  /** Powder keg: the count of the fuse (3, 2, 1) up big in the middle, its colour, and the frames it has left. */
  private count = '';
  private countColour = '#ffffff';
  private countFrames = 0;
  /** When the result window went up, in seconds, or -1 while there is none. */
  private resultAt = -1;
  /** Capture the flag: the tick the flag was left alone (-1 if it is not), and what it is saying. */
  private aloneSince = -1;
  private lonelyLine = -1;
  /** Which stretch of `LONELY_EVERY` ticks the line was picked for. */
  private lonelySlot = -1;
  /** Chains that came off because both players went out together: their angels rise still linked. */
  private angelLinks: { a: number; b: number }[] = [];
  /** Slow: where each slowed player's iron ball lies, in arena pixels, by seat. */
  private balls = new Map<number, { x: number; y: number }>();
  /** Bombs a jinx laid by itself (Dropsy, Hasty), which fall out of the poncho; and Weak's, which stay small. */
  private dropped = new WeakSet<Bomb>();
  private weakBombs = new WeakSet<Bomb>();
  /** No bombs: moths fluttering up out of ponchos. Arena pixels; age in seconds. */
  private moths: { x: number; y: number; age: number; phase: number }[] = [];
  /** Sweat drops flying off the head of a player whose jinx has just dropped a bomb. */
  private sweat: { x: number; y: number; vx: number; vy: number; age: number }[] = [];
  /** The dunce cap hopping on to `to`'s head: from where (arena pixels), in whose colour, for how long so far (seconds), and where it was last headed. */
  private capHop: { x: number; y: number; to: number; look: number; age: number; lastX: number; lastY: number } | null = null;
  /** The dunce cap tumbling off a head: where, how fast (pixels a second), which way it turns, for how long so far. */
  private capTumble: { x: number; y: number; vx: number; vy: number; turn: number; look: number; age: number } | null = null;

  constructor(canvas: HTMLCanvasElement, sprites: Sprites) {
    this.canvas = canvas;
    this.sprites = sprites;
    canvas.width = SCREEN_W;
    canvas.height = SCREEN_H;
    this.g = canvas.getContext('2d')!;
    this.g.imageSmoothingEnabled = false;
    this.background = this.paintBackground();
    this.resize();
  }

  /** Enlarge the screen by the biggest whole number of device pixels that fits the window. */
  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const roomW = window.innerWidth * dpr;
    const roomH = (window.innerHeight - 40) * dpr; // leave space for the controls line
    const scale = Math.max(1, Math.floor(Math.min(roomW / SCREEN_W, roomH / SCREEN_H)));
    this.canvas.style.width = `${(SCREEN_W * scale) / dpr}px`;
    this.canvas.style.height = `${(SCREEN_H * scale) / dpr}px`;
  }

  /** Forget leftover effects when a new round starts. */
  reset(): void {
    this.particles.length = 0;
    this.floaters.length = 0;
    this.bannerFrames = 0;
    this.countFrames = 0;
    this.resultAt = -1;
    this.aloneSince = -1;
    this.angelLinks.length = 0;
    this.balls.clear();
    this.moths.length = 0;
    this.sweat.length = 0;
    this.capHop = null;
    this.capTumble = null;
  }

  private tile(g: CanvasRenderingContext2D, cell: number, tx: number, ty: number): void {
    g.drawImage(this.sprites.tiles, cell * T, 0, T, T, tx * T, ty * T, T, T);
  }

  private paintBackground(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = COLS * T;
    canvas.height = ROWS * T;
    const g = canvas.getContext('2d')!;
    for (let ty = 0; ty < ROWS; ty++) {
      for (let tx = 0; tx < COLS; tx++) {
        if (isBorderTile(tx, ty)) this.tile(g, TILE_WALL, tx, ty);
        else if (isBuiltIn(tx, ty)) this.tile(g, TILE_PILLAR, tx, ty);
        else this.tile(g, floorCell(tx, ty, isBuiltIn(tx, ty - 1)), tx, ty);
      }
    }
    // A dark lip where the wall meets the lawn.
    g.fillStyle = '#101020';
    g.fillRect(T - 1, T - 1, (COLS - 2) * T + 2, 1);
    g.fillRect(T - 1, (ROWS - 1) * T, (COLS - 2) * T + 2, 1);
    g.fillRect(T - 1, T - 1, 1, (ROWS - 2) * T + 2);
    g.fillRect((COLS - 1) * T, T - 1, 1, (ROWS - 2) * T + 2);
    return canvas;
  }

  // ---------------------------------------------------------------- events

  /** Turn what just happened in the simulation into debris, sparkles and labels. */
  handleEvents(w: World): void {
    for (const e of w.events) this.handleEvent(w, e);
  }

  private say(text: string, colour: string = RED): void {
    this.banner = text;
    this.bannerColour = colour;
    this.bannerFrames = BANNER_FRAMES;
  }

  private showCount(text: string, colour: string): void {
    this.count = text;
    this.countColour = colour;
    this.countFrames = COUNT_FRAMES;
  }

  private handleEvent(w: World, e: GameEvent): void {
    const teamColour = (seat: number): string => PLAYER_COLOURS[playerInSeat(w, seat)?.team ?? seat]!.css;
    const cx = 'tx' in e ? e.tx * T + T / 2 : 0;
    const cy = 'ty' in e ? e.ty * T + T / 2 : 0;
    switch (e.type) {
      case 'crateGone':
        this.burst(cx, cy, 7, 60, 0.45, ['#c87830', '#885020', '#f0b060'], 2, 260);
        break;
      case 'itemBurned':
        this.burst(cx, cy, 6, 30, 0.5, ['#707888', '#a0a8b8', '#404850'], 2, -40);
        break;
      case 'itemDropped':
        this.burst(cx, cy, 5, 40, 0.3, ['#ffffff', '#f8e060'], 1, 0);
        break;
      case 'pickup':
        // No label: you can see what you picked up. A jinx names its handicap (see 'jinxed').
        this.burst(cx, cy, 8, 55, 0.35, ['#ffffff', '#f8e060', '#a0f0f8'], 1, 0);
        break;
      case 'bombPlaced': {
        // Laid by a jinx (Dropsy, Hasty): it falls out of the poncho, and a sweat drop pops
        // off the head. Laid while Weak: it stays the smallest pulse frame.
        const p = playerInSeat(w, e.player);
        const b = w.bombs.find((q) => q.state === 'ground' && q.tx === e.tx && q.ty === e.ty && q.owner === e.player);
        if (!p || !b) break;
        if (p.jinx === 'weak') this.weakBombs.add(b);
        if (p.jinx === 'dropsy' || p.jinx === 'hasty') {
          this.dropped.add(b);
          const side = Math.random() < 0.5 ? -1 : 1;
          this.sweat.push({ x: p.x / SUB + side * 7, y: p.y / SUB - 20, vx: side * 35, vy: -55, age: 0 });
        }
        break;
      }
      case 'noBomb':
        // No bombs: the bomb button, and out of the poncho flutters a moth.
        if (this.moths.length < MOTHS_MAX) this.moths.push({ x: e.x / SUB, y: e.y / SUB - 6, age: 0, phase: Math.random() * 2 * Math.PI });
        break;
      case 'jinxed':
        this.burst(e.x / SUB, e.y / SUB - 6, 10, 50, 0.5, ['#9048d8', '#c890f8', '#402068'], 2, -60);
        this.floaters.push({ x: e.x / SUB, y: e.y / SUB - 12, text: JINX_LABELS[e.jinx], age: 0, colour: '#d8a0ff' });
        break;
      case 'shieldUsed':
        this.burst(e.x / SUB, e.y / SUB - 6, 12, 70, 0.4, ['#4088f8', '#ffffff', '#a0d0ff'], 2, 0);
        this.floaters.push({ x: e.x / SUB, y: e.y / SUB - 12, text: 'Shield', age: 0, colour: '#a0d0ff' });
        break;
      case 'shieldBlocked':
        // A blast stopped during the blink: a smaller spray, no label.
        this.burst(e.x / SUB, e.y / SUB - 6, 6, 50, 0.3, ['#4088f8', '#ffffff', '#a0d0ff'], 1, 0);
        break;
      case 'kick':
      case 'bombLanded':
      case 'bounce':
        this.burst(cx, cy + 5, 4, 30, 0.25, ['#d8e0b0', '#90a868'], 1, -30);
        break;
      case 'dive':
        // Dust where the feet left the ground.
        this.burst(e.x / SUB, e.y / SUB + 5, 4, 30, 0.25, ['#d8e0b0', '#90a868'], 1, -30);
        break;
      case 'flop':
        // And a bigger puff where the belly came down.
        this.burst(e.x / SUB, e.y / SUB + 3, 9, 50, 0.3, ['#d8e0b0', '#90a868', '#ffffff'], 1, -30);
        break;
      case 'tackle':
        // Stars over whoever was landed on.
        this.burst(e.x / SUB, e.y / SUB - 4, 8, 60, 0.4, ['#ffffff', '#f8e060'], 2, 40);
        break;
      case 'punched':
        // Sparks where the Mitt landed.
        this.burst(e.x / SUB, e.y / SUB - 8, 12, 90, 0.3, ['#ffffff', '#f8e060', '#f8a030'], 2, 0);
        break;
      case 'wallDrop':
        this.burst(cx, cy + 4, 8, 55, 0.35, ['#a0a8b8', '#707888', '#d0d8e0'], 2, 160);
        break;
      case 'crateCracked':
        // The iron flies off; an ordinary crate is left.
        this.burst(cx, cy, 10, 70, 0.45, ['#e0e8f8', '#98a0b8', '#585f7c'], 2, 240);
        break;
      case 'hurry':
        this.say('HURRY!');
        break;
      case 'musicStop':
        // The cushions come down in a puff of feathers.
        this.say('SIT!', PINK);
        for (const c of w.cushions) this.burst((c.tile % COLS) * T + T / 2, Math.floor(c.tile / COLS) * T + T / 2, 8, 45, 0.4, ['#ffffff', '#ffd8ec', PINK], 1, 120);
        break;
      case 'cushionTaken':
        // Pomf.
        this.burst(cx, cy + 4, 6, 35, 0.3, ['#ffffff', '#ffd8ec'], 1, -20);
        break;
      case 'kegCount':
        this.showCount(String(e.left), GOLD);
        break;
      case 'kegLight':
        // Every fuse catches at once (and "3" goes up with it).
        for (const b of w.bombs) this.burst(b.x / SUB + 4, b.y / SUB - 9, 5, 40, 0.3, ['#ffffff', '#f8e060', '#f8a030'], 1, 60);
        break;
      case 'timeUp':
        this.say('TIME UP!');
        break;
      case 'suddenDeath':
        this.say('SUDDEN DEATH!');
        break;
      case 'flagJump':
        this.burst(cx, cy, 8, 60, 0.35, ['#ffffff', '#ff60b0', '#f8e060'], 2, 60);
        break;
      case 'flagLand':
      case 'jinxLand':
        this.burst(cx, cy + 5, 5, 30, 0.25, ['#d8e0b0', '#90a868'], 1, -30);
        break;
      case 'jinxJump':
        this.burst(cx, cy, 8, 55, 0.35, ['#9048d8', '#c890f8', '#ffffff'], 2, 60);
        break;
      case 'capture':
        // No banner: the result window, with the score, goes up at once.
        this.burst(cx, cy, 30, 110, 0.9, [PLAYER_COLOURS[e.team]!.css, '#ffffff', '#f8e060'], 2, 120);
        break;
      case 'respawn':
        this.burst(e.x / SUB, e.y / SUB - 6, 12, 60, 0.4, [teamColour(e.player), '#ffffff', '#a0f0f8'], 1, 0);
        break;
      case 'death':
        this.burst(e.x / SUB, e.y / SUB - 6, 14, 75, 0.6, [teamColour(e.player), '#ffffff', '#f8e060'], 2, 120);
        break;
      case 'capOn': {
        // The dunce cap hops across from whoever had it - or drops from above - and "OOPS!".
        const to = playerInSeat(w, e.player);
        if (!to) break;
        const land = this.capSeat(w, to, 1) ?? { x: to.x / SUB, y: to.y / SUB - 20 };
        const from = playerInSeat(w, e.from);
        const start = from ? this.capSeat(w, from, 1) : null;
        this.capHop = {
          x: start ? start.x : land.x,
          y: start ? start.y : land.y - CAP_DROP,
          to: e.player,
          look: lookOfPlayer(w, to),
          age: 0,
          lastX: land.x,
          lastY: land.y,
        };
        this.capTumble = null;
        this.floaters.push({ x: to.x / SUB, y: to.y / SUB - 34, text: 'OOPS!', age: 0, colour: GOLD, big: true });
        break;
      }
      case 'capOff': {
        // Off it comes, turning over and over, and out of the arena.
        const p = playerInSeat(w, e.player);
        const seat = p ? this.capSeat(w, p, 1) : null;
        this.capHop = null;
        if (p && seat) {
          const side = Math.random() < 0.5 ? -1 : 1;
          this.capTumble = { x: seat.x, y: seat.y - 6, vx: side * 60, vy: -170, turn: side, look: lookOfPlayer(w, p), age: 0 };
        }
        break;
      }
      case 'cuffed':
        // Steel sparks at both wrists as the chain closes.
        for (const seat of [e.a, e.b]) {
          const p = playerInSeat(w, seat);
          if (p) this.burst(p.x / SUB, p.y / SUB - 4, 8, 45, 0.35, ['#e0e8f8', '#98a0b8', '#ffffff'], 1, 60);
        }
        break;
      case 'uncuffed': {
        const a = playerInSeat(w, e.a);
        const b = playerInSeat(w, e.b);
        if (a && b && !a.alive && !b.alive) this.angelLinks.push({ a: e.a, b: e.b });
        else for (const p of [a, b]) if (p?.alive) this.burst(p.x / SUB, p.y / SUB - 4, 5, 35, 0.3, ['#e0e8f8', '#98a0b8'], 1, 80);
        break;
      }
      case 'explosion':
      case 'crateBurning':
      case 'punch':
      case 'detonate':
      case 'jinxOver':
      case 'roundOver':
      case 'chainTaut':
      case 'cushionFreed':
      case 'musicOn':
        break;
      default:
        e satisfies never;
    }
  }

  private burst(
    x: number,
    y: number,
    count: number,
    speed: number,
    life: number,
    colours: string[],
    size: number,
    gravity: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v - gravity * 0.2,
        age: 0,
        life: life * (0.6 + Math.random() * 0.4),
        size,
        colour: colours[i % colours.length]!,
        gravity,
      });
    }
  }

  // ------------------------------------------------------------------ draw

  /**
   * @param doomed by seat: who can no longer walk clear of a blast, and looks it
   * @param blend  how far we are between the previous tick and the current one, 0..1
   * @param time   seconds, for effects that are not tied to the simulation
   */
  /** `speed`: 1, or more while the round is fast-forwarded (marked in the status bar). */
  draw(w: World, match: Match, doomed: readonly boolean[], blend: number, time: number, speed = 1): void {
    const dt = Math.min(0.05, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    this.frame++;
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    g.fillStyle = HUD_BG;
    g.fillRect(0, 0, SCREEN_W, SCREEN_H);

    g.save();
    g.beginPath();
    g.rect(0, HUD_H, SCREEN_W, SCREEN_H - HUD_H);
    g.clip();
    g.translate(ORIGIN_X, ORIGIN_Y);
    g.drawImage(this.background, 0, 0);
    this.drawGoals(w);
    this.drawTiles(w);
    this.drawCushions(w);
    this.drawFlames(w);
    this.drawChains(w, blend);

    // Bombs, players and the flag, back to front. Whatever is in the air goes over what is under it.
    const things: { y: number; draw: () => void }[] = [];
    const flag = w.flag;
    if (flag && flag.state !== 'gone') {
      const y = Math.floor((flag.prevY + (flag.y - flag.prevY) * blend) / SUB) + (flag.state === 'air' ? T : 0);
      things.push({ y, draw: () => this.drawFlag(w, flag, blend) });
    }
    for (const b of w.bombs) {
      // A bomb falling out of a jinxed poncho goes in front of whoever dropped it.
      const y = Math.floor((b.prevY + (b.y - b.prevY) * blend) / SUB) + (b.state === 'air' || this.isDropping(b) ? T : 0);
      const seat = this.bombLift(w, b) > 0 ? idx(b.tx, b.ty) : -1;
      things.push({
        y,
        draw: () => {
          this.drawBomb(w, b, blend);
          if (seat >= 0) this.drawCushionFront(seat);
        },
      });
    }
    for (const j of w.jinxes) {
      const y = Math.floor((j.prevY + (j.y - j.prevY) * blend) / SUB) + T;
      things.push({ y, draw: () => this.drawFlyingJinx(j, blend) });
    }
    for (const p of w.players) {
      const y = Math.floor((p.prevY + (p.y - p.prevY) * blend) / SUB);
      things.push({
        y,
        draw: () => {
          this.drawPlayer(w, p, doomed[p.id] === true, blend);
          this.drawWornCap(w, p, blend);
          // Sitting on a cushion: its front edge over the feet.
          const seat = p.alive ? w.cushions.find((c) => c.holder === p.id) : undefined;
          if (seat) this.drawCushionFront(seat.tile);
        },
      });
      // Slow: the iron ball, on the ground behind - or in front of - the player.
      const ball = this.dragBall(p, blend);
      if (ball) things.push({ y: Math.round(ball.y) - 5, draw: () => this.drawBall(w, p, ball, blend) });
    }
    things.sort((a, b) => a.y - b.y);
    for (const t of things) t.draw();

    this.drawFallingBlock(w);
    this.drawStopBlocks(w);
    this.drawParticles(dt);
    this.drawSweat(dt);
    this.drawCapHop(w, blend, dt);
    this.drawCapTumble(dt);
    this.drawFloaters(dt);
    this.drawMoths(dt);
    this.drawLonelyFlag(w, blend);
    g.restore();

    this.drawHud(w, match, speed);
    const centreY = HUD_H + (SCREEN_H - HUD_H) / 2 - 7;
    if (!hasStarted(w)) {
      // Nobody can move yet.
      const text = w.tick <= TUNING.roundStartTicks - 32 ? 'READY' : 'GO!';
      drawTextCentred(g, text, SCREEN_W / 2, centreY, '#ffffff', 2);
      // As the match opens: cuff mode, by chance or by choice.
      if (match.rounds === 0 && isCuffMode(match)) {
        if (match.event === 'cuffMode') drawTextCentred(g, 'RANDOM EVENT:', SCREEN_W / 2, centreY - 40, PALE);
        drawTextCentred(g, 'CUFF MODE!', SCREEN_W / 2, centreY - 29, GOLD, 2);
      }
    }
    if (this.bannerFrames > 0) {
      this.bannerFrames--;
      if (w.phase !== 'over' && this.frame % 16 < 10) drawTextCentred(g, this.banner, SCREEN_W / 2, centreY, this.bannerColour, 2);
    }
    // Powder keg: the fuse's 3, 2, 1, up big, steady - above a banner that is up at the same time.
    if (this.countFrames > 0) {
      this.countFrames--;
      const y = this.bannerFrames > 0 ? centreY - 24 : centreY;
      if (w.phase !== 'over') drawTextCentred(g, this.count, SCREEN_W / 2, y, this.countColour, 2);
    }
    if (w.phase === 'over' && w.result) {
      if (this.resultAt < 0) this.resultAt = time;
      this.drawResult(w, match, time - this.resultAt);
    } else {
      this.resultAt = -1;
    }
  }

  /**
   * Capture the flag: each team's goal, as a gate in its colour set in the outer wall, and
   * its corner tile, framed in that colour on the lawn - a flag that comes to rest there
   * scores too.
   */
  private drawGoals(w: World): void {
    if (w.mode !== 'ctf') return;
    const g = this.g;
    w.homes.forEach((home, team) => {
      if (home < 0) return;
      const x = (home % COLS) * T;
      const y = Math.floor(home / COLS) * T;
      for (const [colour, inset] of [['#101020', 1], [PLAYER_COLOURS[team]!.css, 2]] as const) {
        g.fillStyle = colour;
        g.fillRect(x + inset, y + inset, T - 2 * inset, 1);
        g.fillRect(x + inset, y + T - 1 - inset, T - 2 * inset, 1);
        g.fillRect(x + inset, y + inset, 1, T - 2 * inset);
        g.fillRect(x + T - 1 - inset, y + inset, 1, T - 2 * inset);
      }
    });
    for (let i = 0; i < w.goals.length; i++) {
      const team = w.goals[i]!;
      if (team < 0) continue;
      const x = (i % COLS) * T;
      const y = Math.floor(i / COLS) * T;
      g.fillStyle = '#101020';
      g.fillRect(x, y, T, T);
      g.fillStyle = PLAYER_COLOURS[team]!.css;
      g.fillRect(x + 1, y + 1, T - 2, T - 2);
      g.fillStyle = '#101020';
      g.fillRect(x + 4, y + 4, T - 8, T - 8);
    }
  }

  /**
   * Capture the flag: when everyone is knocked out at once, the flag has the arena to
   * itself - and says so, in a speech bubble.
   */
  private drawLonelyFlag(w: World, blend: number): void {
    const f = w.flag;
    const alone = f !== null && f.state !== 'gone' && w.players.length > 0 && w.players.every((p) => !p.alive);
    if (!alone) {
      this.aloneSince = -1;
      this.lonelySlot = -1;
      return;
    }
    if (this.aloneSince < 0) this.aloneSince = w.tick;
    const since = w.tick - this.aloneSince;
    if (since < LONELY_AFTER) return;
    // A new line now and then, never the same one twice running. (By stretch of time, not
    // by exact tick: the screen may draw a tick twice, or skip one.)
    const slot = Math.floor((since - LONELY_AFTER) / LONELY_EVERY);
    if (slot !== this.lonelySlot) {
      this.lonelySlot = slot;
      const before = this.lonelyLine;
      do this.lonelyLine = Math.floor(Math.random() * LONELY_FLAG.length);
      while (this.lonelyLine === before);
    }
    const lines = wrap(LONELY_FLAG[this.lonelyLine]!, BUBBLE_CHARS);

    const g = this.g;
    // Where the top of the pole is, in arena pixels (the flag may be in the air).
    let fx = Math.floor((f.prevX + (f.x - f.prevX) * blend) / SUB);
    let fy = Math.floor((f.prevY + (f.y - f.prevY) * blend) / SUB);
    fx = ((fx % (COLS * T)) + COLS * T) % (COLS * T);
    fy = ((fy % (ROWS * T)) + ROWS * T) % (ROWS * T);
    const poleX = fx - T / 2 + FLAG_POLE_X;
    const top = fy + T / 2 - FLAG_H;
    const feet = fy + T / 2;

    const w2 = Math.max(...lines.map((l) => textWidth(l))) + 8;
    const h2 = lines.length * 9 + 5;
    // On the screen, not under the status bar: above the flag if there is room, else below.
    const left = -ORIGIN_X + 2;
    const right = -ORIGIN_X + SCREEN_W - 2;
    const ceiling = HUD_H - ORIGIN_Y + 2;
    const above = top - 4 - h2 >= ceiling;
    const by = above ? top - 4 - h2 : feet + 4;
    const bx = Math.min(right - w2, Math.max(left, poleX - 6));

    // The tail: a little wedge from the bubble's edge towards the top of the pole (or its foot).
    const tailX = Math.min(bx + w2 - 6, Math.max(bx + 3, poleX + 1));
    for (const [fill, grow] of [['#101020', 1], ['#ffffff', 0]] as const) {
      g.fillStyle = fill;
      g.fillRect(bx + 1 - grow, by - grow, w2 - 2 + 2 * grow, h2 + 2 * grow);
      g.fillRect(bx - grow, by + 1 - grow, w2 + 2 * grow, h2 - 2 + 2 * grow);
      for (let r = 0; r < 3; r++) {
        const y = above ? by + h2 + r : by - 1 - r;
        g.fillRect(tailX - grow, y - (above ? 0 : grow), 3 - r + 2 * grow, 1 + grow);
      }
    }
    lines.forEach((line, n) => drawPlainText(g, line, bx + Math.floor((w2 - textWidth(line)) / 2), by + 3 + n * 9, '#101020'));
  }

  /** The flag: fluttering on its tile, or in the air on an arc over its shadow. */
  private drawFlag(w: World, f: Flag, blend: number): void {
    const g = this.g;
    let x = Math.floor((f.prevX + (f.x - f.prevX) * blend) / SUB);
    let y = Math.floor((f.prevY + (f.y - f.prevY) * blend) / SUB);
    let rise = 0;
    if (f.state === 'air') {
      // Over the outer wall it leaves on one side and comes in on the other.
      x = ((x % (COLS * T)) + COLS * T) % (COLS * T);
      y = ((y % (ROWS * T)) + ROWS * T) % (ROWS * T);
      const at = Math.min(1, Math.max(0, (f.airTicks + blend) / Math.max(1, f.airTotal)));
      rise = Math.floor(4 * (f.airTotal > TUNING.flagBounceTicks ? FLAG_RISE : FLAG_BOUNCE_RISE) * at * (1 - at));
      g.fillStyle = 'rgba(0, 0, 0, 0.3)';
      g.fillRect(x - 5, y + 5, 10, 2);
    }
    const frame = (w.tick >> 3) & 3;
    g.drawImage(this.sprites.flag, frame * FLAG_W, 0, FLAG_W, FLAG_H, x - T / 2, y + T / 2 - FLAG_H - rise, FLAG_W, FLAG_H);
  }

  /** Crates, the shadows they cast, and pickups lying on the lawn. */
  private drawTiles(w: World): void {
    const g = this.g;
    for (let ty = 1; ty < ROWS - 1; ty++) {
      for (let tx = 1; tx < COLS - 1; tx++) {
        const i = idx(tx, ty);
        if (w.tiles[i] === WALL) {
          // A block dropped by the closing arena, or one of capture the flag's extra
          // pillars; the arena's own pillars are in the background.
          if (!isBuiltIn(tx, ty)) this.tile(g, TILE_PILLAR, tx, ty);
          continue;
        }
        if (w.tiles[i] === CRATE) {
          const burning = w.burn[i]!;
          if (burning === 0) {
            this.tile(g, w.armour[i]! > 0 ? TILE_CRATE_STRONG : TILE_CRATE, tx, ty);
          } else {
            // Four frames of the crate glowing and crumbling; the lawn shows through.
            const elapsed = ((TUNING.crateBurnTicks - burning) * 44) / TUNING.crateBurnTicks;
            let frame = -1;
            for (const at of CRATE_BURN_AT) if (elapsed >= at) frame++;
            if (frame < 0) {
              this.tile(g, TILE_CRATE, tx, ty);
            } else {
              this.tile(g, floorCell(tx, ty, false), tx, ty);
              this.tile(g, TILE_CRATE_BURN + frame, tx, ty);
            }
          }
          continue;
        }
        if (w.tiles[i] !== FLOOR) continue;
        const above = w.tiles[idx(tx, ty - 1)];
        if (above === CRATE || (above === WALL && !isBuiltIn(tx, ty - 1))) this.tile(g, floorCell(tx, ty, true), tx, ty);
        const k = w.items[i]!;
        if (k >= 0) g.drawImage(this.sprites.items, k * T, 0, T, T, tx * T, ty * T, T, T);
      }
    }
  }

  private drawFlames(w: World): void {
    const g = this.g;
    for (let i = 0; i < w.flameTtl.length; i++) {
      const ttl = w.flameTtl[i]!;
      if (ttl === 0) continue;
      let elapsed = ((TUNING.flameTicks - ttl) * 31) / TUNING.flameTicks;
      let step = 0;
      while (step < BLAST_STEP_TICKS.length - 1 && elapsed >= BLAST_STEP_TICKS[step]!) elapsed -= BLAST_STEP_TICKS[step++]!;
      const level = BLAST_STEP_LEVEL[step]!;
      g.drawImage(this.sprites.flames, w.flameMask[i]! * T, level * T, T, T, (i % COLS) * T, Math.floor(i / COLS) * T, T, T);
    }
  }

  /** The bomb sprite with its bottom-centre at (x, feet), in arena pixels. */
  private bombSprite(b: Bomb, x: number, feet: number): void {
    // Pulse big, medium, small, medium: a new frame every 16 ticks (measured). A Weak
    // jinx's bomb stays the smallest.
    const frame = this.weakBombs.has(b) ? 2 : [0, 1, 2, 1][(b.age >> 4) & 3]!;
    const sheet = b.unlit ? this.sprites.bombUnlit : b.remote ? this.sprites.bombRemote : this.sprites.bomb;
    this.g.drawImage(sheet, frame * BOMB_W, 0, BOMB_W, BOMB_H, x - BOMB_W / 2, feet - BOMB_H, BOMB_W, BOMB_H);
  }

  /** Stop the music: how much higher a bomb lying still on a cushion is drawn. */
  private bombLift(w: World, b: Bomb): number {
    return w.cushions.length > 0 && b.state === 'ground' && b.slide < 0 && cushionAt(w, idx(b.tx, b.ty)) ? CUSHION_LIFT : 0;
  }

  /** Stop the music: how much higher a player sitting on a cushion is drawn. */
  private playerLift(w: World, p: Player): number {
    return w.cushions.length > 0 && p.alive && w.cushions.some((c) => c.holder === p.id) ? CUSHION_LIFT : 0;
  }

  private drawBomb(w: World, b: Bomb, blend: number): void {
    const g = this.g;
    let x = Math.floor((b.prevX + (b.x - b.prevX) * blend) / SUB);
    let y = Math.floor((b.prevY + (b.y - b.prevY) * blend) / SUB) - this.bombLift(w, b);
    if (b.state !== 'air') {
      let rise = 0;
      if (this.isDropping(b)) {
        // Out of a jinxed poncho: down from waist height, quicker as it goes, over its shadow.
        const at = Math.min(1, Math.max(0, (b.age - 1 + blend) / DROP_TICKS));
        rise = Math.floor(DROP_FROM * (1 - at * at));
        g.fillStyle = 'rgba(0, 0, 0, 0.3)';
        g.fillRect(x - 4, y + 5, 8, 2);
      }
      this.bombSprite(b, x, y + T / 2 - rise);
      return;
    }
    // In the air: an arc over its shadow. Over the outer wall it leaves on one side and
    // comes in on the other.
    x = ((x % (COLS * T)) + COLS * T) % (COLS * T);
    y = ((y % (ROWS * T)) + ROWS * T) % (ROWS * T);
    const at = Math.min(1, Math.max(0, (b.airTicks + blend) / Math.max(1, b.airTotal)));
    const rise = Math.floor(4 * (b.airTotal > TUNING.bounceTicks ? PUNCH_RISE : BOUNCE_RISE) * at * (1 - at));
    g.fillStyle = 'rgba(0, 0, 0, 0.3)';
    g.fillRect(x - 4, y + 5, 8, 2);
    this.bombSprite(b, x, y + T / 2 - rise);
  }

  /** Is this a bomb a jinx has just laid, still falling out of the poncho? */
  private isDropping(b: Bomb): boolean {
    return b.state === 'ground' && b.age <= DROP_TICKS && this.dropped.has(b);
  }

  /**
   * Slow: where the player's iron ball is now, or null if they drag none. It lies on the
   * ground and follows the feet on its chain: pulled along once they are further off than
   * the chain is long, left where it is while they come back towards it.
   */
  private dragBall(p: Player, blend: number): { x: number; y: number } | null {
    if (!p.alive || p.jinx !== 'slow') {
      this.balls.delete(p.id);
      return null;
    }
    const fx = (p.prevX + (p.x - p.prevX) * blend) / SUB;
    const fy = (p.prevY + (p.y - p.prevY) * blend) / SUB + 6;
    let ball = this.balls.get(p.id);
    if (!ball) {
      // Caught just now: it lies behind them.
      ball = { x: fx - DX[p.facing] * BALL_CHAIN, y: fy - DY[p.facing] * BALL_CHAIN };
      this.balls.set(p.id, ball);
    }
    const dx = ball.x - fx;
    const dy = ball.y - fy;
    const length = Math.hypot(dx, dy);
    if (length > BALL_CHAIN) {
      ball.x = fx + (dx * BALL_CHAIN) / length;
      ball.y = fy + (dy * BALL_CHAIN) / length;
    }
    return ball;
  }

  /** The iron ball and its chain, from the player's ankle to the ball. It bumps along as it is dragged. */
  private drawBall(w: World, p: Player, ball: { x: number; y: number }, blend: number): void {
    const g = this.g;
    const ax = Math.floor((p.prevX + (p.x - p.prevX) * blend) / SUB);
    const ay = Math.floor((p.prevY + (p.y - p.prevY) * blend) / SUB) + 6;
    const bx = Math.round(ball.x);
    const by = Math.round(ball.y) - (p.moving && (w.tick >> 3) % 2 === 1 ? 1 : 0);
    g.fillStyle = 'rgba(0, 0, 0, 0.3)';
    g.fillRect(bx - 3, by + 3, BALL_W, 1);
    const links = Math.max(1, Math.floor(Math.hypot(bx - ax, by - ay) / 3));
    for (let i = 1; i < links; i++) {
      const lx = Math.floor(ax + ((bx - ax) * i) / links);
      const ly = Math.floor(ay + ((by - ay) * i) / links);
      g.fillStyle = '#181828';
      g.fillRect(lx, ly + 1, 2, 1);
      g.fillStyle = i % 2 === 0 ? '#a0a8bc' : '#687088';
      g.fillRect(lx, ly, 2, 1);
    }
    g.drawImage(this.sprites.ball, bx - (BALL_W >> 1), by - (BALL_H >> 1));
  }

  /** Jinx football: a jinx in the air, on an arc over its shadow. */
  private drawFlyingJinx(j: FlyingJinx, blend: number): void {
    const g = this.g;
    // Over the outer wall it leaves on one side and comes in on the other.
    const x = ((Math.floor((j.prevX + (j.x - j.prevX) * blend) / SUB) % (COLS * T)) + COLS * T) % (COLS * T);
    const y = ((Math.floor((j.prevY + (j.y - j.prevY) * blend) / SUB) % (ROWS * T)) + ROWS * T) % (ROWS * T);
    const at = Math.min(1, Math.max(0, (j.airTicks + blend) / Math.max(1, j.airTotal)));
    const rise = Math.floor(4 * (j.airTotal > TUNING.jinxBounceTicks ? JINX_RISE : JINX_BOUNCE_RISE) * at * (1 - at));
    g.fillStyle = 'rgba(0, 0, 0, 0.3)';
    g.fillRect(x - 4, y + 5, 8, 2);
    g.drawImage(this.sprites.items, JINX * T, 0, T, T, x - T / 2, y - T / 2 - rise, T, T);
  }

  /** The next wall block of the closing arena, on its way down, and its shadow. */
  private drawFallingBlock(w: World): void {
    // Not during the wait between "HURRY!" and the first block.
    if (!isClosingIn(w) || w.phase !== 'playing' || w.closeWait > TUNING.closeInTicksPerTile) return;
    const i = w.closeOrder[w.closeNext]!;
    const tx = i % COLS;
    const ty = Math.floor(i / COLS);
    const g = this.g;
    g.fillStyle = 'rgba(0, 0, 0, 0.3)';
    g.fillRect(tx * T + 2, ty * T + 2, T - 4, T - 4);
    g.drawImage(this.sprites.tiles, TILE_PILLAR * T, 0, T, T, tx * T, ty * T - (w.closeWait - 1) * BLOCK_FALL, T, T);
  }

  /**
   * Stop the music: in the last moment of the silence, a wall block on its way down over
   * everyone not sitting on a cushion, where they stand now.
   */
  private drawStopBlocks(w: World): void {
    if (!isSitting(w) || w.phase !== 'playing' || w.sitTicks > TUNING.closeInTicksPerTile) return;
    const g = this.g;
    for (const p of w.players) {
      if (!p.alive || w.cushions.some((c) => c.holder === p.id)) continue;
      const tx = Math.floor(p.x / TILE);
      const ty = Math.floor(p.y / TILE);
      g.fillStyle = 'rgba(0, 0, 0, 0.3)';
      g.fillRect(tx * T + 2, ty * T + 2, T - 4, T - 4);
      g.drawImage(this.sprites.tiles, TILE_PILLAR * T, 0, T, T, tx * T, ty * T - (w.sitTicks - 1) * BLOCK_FALL, T, T);
    }
  }

  /** Stop the music: the cushions on the lawn, under everything else. */
  private drawCushions(w: World): void {
    for (const c of w.cushions) this.g.drawImage(this.sprites.cushion, 0, 0, T, T, (c.tile % COLS) * T, Math.floor(c.tile / COLS) * T, T, T);
  }

  /** The front edge of the cushion on tile `i`, over the feet of whoever (or whatever) is on it. */
  private drawCushionFront(i: number): void {
    this.g.drawImage(this.sprites.cushion, T, 0, T, T, (i % COLS) * T, Math.floor(i / COLS) * T, T, T);
  }

  /** @param doomed walking can no longer get them clear of a blast: their eyes go wide (and stay so as they are knocked out). */
  private drawPlayer(w: World, p: Player, doomed: boolean, blend: number): void {
    const g = this.g;
    const h = this.sprites.heroH;
    const x = Math.floor((p.prevX + (p.x - p.prevX) * blend) / SUB);
    const y = Math.floor((p.prevY + (p.y - p.prevY) * blend) / SUB) - this.playerLift(w, p);
    const top = y + T / 2 - h; // feet on the bottom edge of the tile
    const look = lookOfPlayer(w, p);
    const who = characterOf(p.id);
    const heroes = (doomed ? this.sprites.doomed : this.sprites.heroes)[who]!;

    if (!p.alive) {
      if (p.deadTicks >= TUNING.deathTicks) return;
      // Knocked out while seeing stars: they go on round the head until they would have stopped.
      const stars = p.deadTicks < p.dazedTicks;
      if (p.deadTicks < KNOCK_FLASH) {
        // The hit: a white flash.
        const sheet = (p.deadTicks >> 2) % 2 === 0 ? this.sprites.heroFlash[who]! : heroes[look]!;
        g.drawImage(sheet, HERO_W, HERO_FRONT * h, HERO_W, h, x - HERO_W / 2, top, HERO_W, h);
        if (stars) this.drawStars(w, x, top);
        return;
      }
      // Then up and away as an angel, half see-through (a flat 50 %, not a fade), wings beating.
      const rise = Math.floor((p.deadTicks - KNOCK_FLASH) / 2);
      const beat = (p.deadTicks >> 3) & 1;
      g.globalAlpha = 0.5;
      g.drawImage(this.sprites.angels[who]![look]!, beat * ANGEL_W, 0, ANGEL_W, ANGEL_H, x - ANGEL_W / 2, top - ANGEL_PAD - rise, ANGEL_W, ANGEL_H);
      if (stars) this.drawStars(w, x, top - rise);
      g.globalAlpha = 1;
      return;
    }

    const hidden = this.isHidden(w, p);
    // A jinx: flicker purple.
    const purple = p.jinx !== null && (w.tick >> 2) % 2 === 0;

    if (isFlopping(p)) {
      this.drawFlop(p, x, y, blend, hidden ? null : purple ? this.sprites.flopJinx[who]! : this.sprites.flops[who]![look]!);
      if (p.pickups.shield > 0) this.drawHeldShield(p.facing, x, top + SHIELD_FLOP_DROP);
      return;
    }

    // Shadow: a flat dark oval under the feet.
    g.fillStyle = 'rgba(0, 0, 0, 0.3)';
    g.fillRect(x - 5, y + 5, 10, 1);
    g.fillRect(x - 7, y + 6, 14, 2);
    g.fillRect(x - 5, y + 8, 10, 1);

    const sheet = purple ? this.sprites.heroJinx[who]! : heroes[look]!;
    const dazed = isDazed(p);
    const { row, col, left } = this.heroCell(w, p);
    if (p.jinx === 'hasty' && p.moving && !dazed && !hidden) this.drawSpeedLines(w, p.facing, x, y, top);
    if (hidden) {
      // nothing this frame
    } else if (left) {
      g.save();
      g.translate(x, 0);
      g.scale(-1, 1);
      g.drawImage(sheet, col * HERO_W, row * h, HERO_W, h, -HERO_W / 2, top, HERO_W, h);
      g.restore();
    } else {
      g.drawImage(sheet, col * HERO_W, row * h, HERO_W, h, x - HERO_W / 2, top, HERO_W, h);
    }
    if (dazed && !hidden) this.drawStars(w, x, top);
    // A shield held in plain sight - even in the frames a jinx or the blink hides the
    // player, so that everyone can see who will stop a blast.
    if (p.pickups.shield > 0) this.drawHeldShield(dazed ? (left ? LEFT : RIGHT) : p.facing, x, top);

    // Up against the end of a chain: sweat drops either side of the head.
    if (p.chainHeld !== 0 && !hidden) {
      const drop = (w.tick >> 2) % 4;
      g.fillStyle = '#a0d0ff';
      g.fillRect(x - 10, top + 6 + drop, 1, 2);
      g.fillRect(x + 9, top + 4 + ((drop + 2) % 4), 1, 2);
      g.fillStyle = '#ffffff';
      g.fillRect(x - 10, top + 5 + drop, 1, 1);
      g.fillRect(x + 9, top + 3 + ((drop + 2) % 4), 1, 1);
    }

    // Point out the humans for the first few seconds of a round.
    if (!p.cpu && w.tick < 240 && (w.tick < 180 || (w.tick >> 3) % 2 === 0)) {
      const alone = w.players.filter((q) => !q.cpu).length === 1;
      this.drawMarker(alone ? 'YOU' : `P${p.id + 1}`, PLAYER_COLOURS[p.team]!.css, x, top, y + T / 2, (w.tick >> 4) % 2);
    }
  }

  /**
   * A shield that has just been used up: the player blinks. The "unseen" jinx: they show
   * for two ticks in every sixteen. Is this a frame they are not to be seen in?
   */
  private isHidden(w: World, p: Player): boolean {
    return (p.invulnTicks > 0 && (w.tick >> 1) % 2 === 1) || (p.jinx === 'unseen' && (w.tick & 15) >= 2);
  }

  /** Which cell of their sheet a standing player is drawn with, and whether it is mirrored (facing left). */
  private heroCell(w: World, p: Player): { row: number; col: number; left: boolean } {
    // Punched: rocking from one foot to the other, side on, facing left and then right.
    const dazed = isDazed(p);
    const row = dazed ? HERO_SIDE : p.facing === UP ? HERO_BACK : p.facing === DOWN ? HERO_FRONT : HERO_SIDE;
    // Step, stand, other step, stand - a new pose every 7 ticks; with Hasty, three times as fast.
    const pace = p.jinx === 'hasty' ? HASTY_STEP : 1;
    const col = p.moving ? [0, 1, 2, 1][Math.floor((p.walkTicks * pace) / 7) & 3]! : 1;
    const left = dazed ? Math.floor(w.tick / DAZE_ROCK_TICKS) % 2 === 1 : p.facing === LEFT;
    return { row, col, left };
  }

  /** How high a diving player is off the ground: a low arc. */
  private flopRise(p: Player, blend: number): number {
    if (p.diveTicks === 0) return 0;
    const total = TUNING.flopDiveTicks;
    const at = Math.min(1, Math.max(0, (total - p.diveTicks - 1 + blend) / total));
    return Math.floor(4 * FLOP_RISE * at * (1 - at));
  }

  /**
   * Where the dunce cap sits on player `p`, in arena pixels: on top of the head, standing
   * or walking; at the head end of a body lying flat, pointing the way the head does; on
   * the head of the knocked-out flash, and of the angel, at its 50 %. Null once the angel
   * has gone.
   */
  private capSeat(w: World, p: Player, blend: number): CapSeat | null {
    const who = characterOf(p.id);
    const tops = this.sprites.heroTop[who]!;
    const x = Math.floor((p.prevX + (p.x - p.prevX) * blend) / SUB);
    const y = Math.floor((p.prevY + (p.y - p.prevY) * blend) / SUB) - this.playerLift(w, p);
    const top = y + T / 2 - this.sprites.heroH;
    if (!p.alive) {
      if (p.deadTicks >= TUNING.deathTicks) return null;
      const head = top + tops[HERO_FRONT * 3 + 1]! + CAP_SINK;
      if (p.deadTicks < KNOCK_FLASH) return { x, y: head, frame: 0, alpha: 1 };
      return { x, y: head - Math.floor((p.deadTicks - KNOCK_FLASH) / 2), frame: 0, alpha: 0.5 };
    }
    if (isFlopping(p)) {
      const [x0, y0, x1, y1] = this.sprites.flopBox[who]![p.facing === UP ? FLOP_UP : p.facing === DOWN ? FLOP_DOWN : FLOP_RIGHT]!;
      const cellTop = y + T / 2 - FLOP_H - this.flopRise(p, blend);
      const cellLeft = x - FLOP_W / 2;
      const midX = cellLeft + ((x0 + x1) >> 1);
      const midY = cellTop + ((y0 + y1) >> 1);
      if (p.facing === UP) return { x: midX, y: cellTop + y0 + CAP_SINK, frame: 0, alpha: 1 };
      if (p.facing === DOWN) return { x: midX, y: cellTop + y1 - CAP_SINK, frame: 2, alpha: 1 };
      // Lying to the right, or mirrored for the left.
      if (p.facing === RIGHT) return { x: cellLeft + x1 - CAP_SINK, y: midY, frame: 1, alpha: 1 };
      return { x: x + FLOP_W / 2 - x1 + CAP_SINK, y: midY, frame: 3, alpha: 1 };
    }
    const { row, col } = this.heroCell(w, p);
    return { x, y: top + tops[row * 3 + col]! + CAP_SINK, frame: 0, alpha: 1 };
  }

  /** The dunce cap, in colour `look`, its band's middle at the seat. */
  private drawCapAt(look: number, seat: CapSeat): void {
    const [bx, by] = CAP_BASE[seat.frame]!;
    this.g.globalAlpha = seat.alpha;
    this.g.drawImage(this.sprites.caps[look]!, seat.frame * CAP_W, 0, CAP_W, CAP_H, seat.x - bx, seat.y - by, CAP_W, CAP_H);
    this.g.globalAlpha = 1;
  }

  /** The dunce cap on whoever wears it - not while it is still hopping there, nor in a frame they are not to be seen in. */
  private drawWornCap(w: World, p: Player, blend: number): void {
    if (w.cap !== p.id || this.capHop?.to === p.id || (p.alive && this.isHidden(w, p))) return;
    const seat = this.capSeat(w, p, blend);
    if (seat) this.drawCapAt(lookOfPlayer(w, p), seat);
  }

  /** The dunce cap on its way to a head: an arc from where it was to where the head is now. */
  private drawCapHop(w: World, blend: number, dt: number): void {
    const hop = this.capHop;
    if (!hop) return;
    hop.age += dt;
    const p = playerInSeat(w, hop.to);
    const seat = p ? this.capSeat(w, p, blend) : null;
    if (seat) {
      hop.lastX = seat.x;
      hop.lastY = seat.y;
    }
    const at = hop.age / CAP_HOP_SECONDS;
    if (at >= 1) {
      // On the head: drawn with its wearer from now on.
      this.capHop = null;
      return;
    }
    const x = Math.round(hop.x + (hop.lastX - hop.x) * at);
    const y = Math.round(hop.y + (hop.lastY - hop.y) * at - 4 * CAP_HOP_RISE * at * (1 - at));
    this.drawCapAt(hop.look, { x, y, frame: 0, alpha: seat?.alpha ?? 1 });
  }

  /** The dunce cap tumbling off: up, over and down out of the arena, a quarter turn at a time. */
  private drawCapTumble(dt: number): void {
    const c = this.capTumble;
    if (!c) return;
    c.age += dt;
    if (c.age > CAP_TUMBLE_SECONDS) {
      this.capTumble = null;
      return;
    }
    c.vy += 420 * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    const frame = (((Math.floor(c.age / CAP_TURN_SECONDS) * c.turn) % 4) + 4) % 4;
    this.g.drawImage(this.sprites.caps[c.look]!, frame * CAP_W, 0, CAP_W, CAP_H, Math.round(c.x) - (CAP_W >> 1), Math.round(c.y) - (CAP_H >> 1), CAP_W, CAP_H);
  }

  /** The small dunce cap, on a face in the status bar or the result window: its top-left corner at (x, y). */
  private drawSmallCap(look: number, x: number, y: number): void {
    this.g.drawImage(this.sprites.capsSmall[look]!, x, y);
  }

  /**
   * A player in a flop, flat on the belly with the head the way of the dive. In the air: a
   * low arc over its shadow, legs together. On the ground: the legs go, one and then the
   * other, and kick up a speck of dust. `sheet` is null for a frame in which the player
   * is not to be seen.
   */
  private drawFlop(p: Player, x: number, y: number, blend: number, sheet: Drawable | null): void {
    const g = this.g;
    const diving = p.diveTicks > 0;
    const rise = this.flopRise(p, blend);
    if (diving) {
      g.fillStyle = 'rgba(0, 0, 0, 0.3)';
      g.fillRect(x - 7, y + 5, 14, 1);
      g.fillRect(x - 9, y + 6, 18, 2);
      g.fillRect(x - 7, y + 8, 14, 1);
    }
    const kick = Math.floor(p.downTicks / FLOP_KICK_TICKS) % 2;
    if (sheet) {
      const row = p.facing === UP ? FLOP_UP : p.facing === DOWN ? FLOP_DOWN : FLOP_RIGHT;
      const col = diving ? 1 : kick * 2;
      const top = y + T / 2 - FLOP_H - rise; // the body's lower edge on the bottom edge of the tile
      if (p.facing === LEFT) {
        g.save();
        g.translate(x, 0);
        g.scale(-1, 1);
        g.drawImage(sheet, col * FLOP_W, row * FLOP_H, FLOP_W, FLOP_H, -FLOP_W / 2, top, FLOP_W, FLOP_H);
        g.restore();
      } else {
        g.drawImage(sheet, col * FLOP_W, row * FLOP_H, FLOP_W, FLOP_H, x - FLOP_W / 2, top, FLOP_W, FLOP_H);
      }
    }
    if (diving) return;
    // A speck of dust behind the feet, on the side of the leg that has just kicked,
    // drifting off until the legs change places again.
    const d = p.facing;
    const side = kick === 0 ? -4 : 4;
    const back = 14 + (FLOP_KICK_TICKS - 1 - (p.downTicks % FLOP_KICK_TICKS));
    g.fillStyle = '#d8e0b0';
    g.fillRect(x - DX[d] * back + (DX[d] === 0 ? side : 0), y - 1 - DY[d] * (back - 3) + (DY[d] === 0 ? side : 0), 2, 1);
  }

  /**
   * Hasty: three speed lines trailing behind a player who is walking the way `facing`
   * goes, `top` the top edge of their sprite. They flicker between two sets of lengths.
   */
  private drawSpeedLines(w: World, facing: Dir, x: number, y: number, top: number): void {
    const g = this.g;
    const lengths = (w.tick >> 2) % 2 === 0 ? [6, 10, 5] : [9, 6, 8];
    g.fillStyle = '#ffffff';
    lengths.forEach((n, k) => {
      if (facing === LEFT || facing === RIGHT) {
        const row = top + 11 + k * 4;
        g.fillRect(facing === RIGHT ? x - 14 - n : x + 14, row, n, 1);
      } else {
        const col = x - 5 + k * 5;
        g.fillRect(col, facing === DOWN ? top - 1 - n : y + 10, 1, n);
      }
    });
  }

  /** The shield a player carries, on the side they face; `top` is the top edge of their sprite. */
  private drawHeldShield(facing: Dir, x: number, top: number): void {
    const [dx, dy] = SHIELD_AT[facing]!;
    this.g.drawImage(this.sprites.shield, 0, 0, SHIELD_W, SHIELD_H, x + dx, top + dy, SHIELD_W, SHIELD_H);
  }

  /** Stars going round the head of a player whose sprite's top edge is at `top`. */
  private drawStars(w: World, x: number, top: number): void {
    const frame = Math.floor(w.tick / STARS_SPIN_TICKS) % 2;
    this.g.drawImage(this.sprites.stars, frame * STARS_W, 0, STARS_W, STARS_H, x - STARS_W / 2, top - 3, STARS_W, STARS_H);
  }

  /** A label and an arrow: above the head, or under the feet when the status bar is in the way. */
  private drawMarker(text: string, colour: string, x: number, top: number, feet: number, bob: number): void {
    const g = this.g;
    const ceiling = HUD_H - ORIGIN_Y; // the status bar's lower edge, in arena pixels
    const above = top - 15 >= ceiling;
    const arrowY = above ? top - 5 - bob : feet + 2 + bob;
    const textY = above ? top - 14 - bob : feet + 8 + bob;
    for (const [fill, grow] of [['#101020', 1], [colour, 0]] as const) {
      g.fillStyle = fill;
      for (let r = 0; r < 4; r++) {
        const half = above ? 3 - r : r; // a triangle pointing at the player
        g.fillRect(x - half - grow, arrowY + r - grow, half * 2 + 1 + grow * 2, 1 + grow * 2);
      }
    }
    drawTextCentred(g, text, x, textY, '#ffffff');
  }

  /**
   * The chains, under the players: links of 2 x 2 pixels, the first half in one player's
   * colour and the rest in the other's, hanging slack between them and pulled straight when
   * someone is up against the end, then flashing white. A timed chain blinks for its last
   * two seconds. And the angels of two who went out together, still linked.
   */
  private drawChains(w: World, blend: number): void {
    const hand = (p: Player): [number, number] => [
      Math.floor((p.prevX + (p.x - p.prevX) * blend) / SUB),
      Math.floor((p.prevY + (p.y - p.prevY) * blend) / SUB) - 4,
    ];
    for (const c of w.cuffs) {
      const a = playerInSeat(w, c.a);
      const b = playerInSeat(w, c.b);
      if (!a || !b) continue;
      if (a.alive && b.alive) {
        if (c.ticks >= 0 && c.ticks < 2 * TICK_HZ && (w.tick >> 3) % 2 === 1) continue;
        this.chain(hand(a), hand(b), PLAYER_COLOURS[a.team]!.css, PLAYER_COLOURS[b.team]!.css, c.taut, w.cuffReach);
      } else if (!a.alive && !b.alive && a.deadTicks === b.deadTicks) {
        this.angelChain(a, b, hand, w.cuffReach);
      }
    }
    for (const link of this.angelLinks) {
      const a = playerInSeat(w, link.a);
      const b = playerInSeat(w, link.b);
      if (a && b && !a.alive && !b.alive) this.angelChain(a, b, hand, w.cuffReach);
    }
  }

  /** Two knocked-out players' chain, rising with their angels at the angels' 50 %. */
  private angelChain(a: Player, b: Player, hand: (p: Player) => [number, number], tiles: number): void {
    if (a.deadTicks >= TUNING.deathTicks) return;
    const rise = Math.max(0, Math.floor((a.deadTicks - KNOCK_FLASH) / 2));
    const [ax, ay] = hand(a);
    const [bx, by] = hand(b);
    this.g.globalAlpha = 0.5;
    this.chain([ax, ay - rise], [bx, by - rise], PLAYER_COLOURS[a.team]!.css, PLAYER_COLOURS[b.team]!.css, false, tiles);
    this.g.globalAlpha = 1;
  }

  /** @param tiles how many tiles long the chain is: what is not pulled out of it hangs. */
  private chain([ax, ay]: [number, number], [bx, by]: [number, number], colourA: string, colourB: string, taut: boolean, tiles: number): void {
    const g = this.g;
    const dx = bx - ax;
    const dy = by - ay;
    const length = Math.hypot(dx, dy);
    // Slack hangs: the further from the end of the chain, the deeper the sag.
    const reach = (tiles + 1) * T;
    const sag = taut ? 0 : Math.min(14, Math.max(0, reach - length) / 3);
    const cx = ax + dx / 2;
    const cy = ay + dy / 2 + 2 * sag;
    const links = Math.max(2, Math.ceil(length / 4));
    const flash = taut && this.frame % 8 < 4;
    for (let i = 1; i < links; i++) {
      const t = i / links;
      const x = Math.floor((1 - t) * (1 - t) * ax + 2 * t * (1 - t) * cx + t * t * bx);
      const y = Math.floor((1 - t) * (1 - t) * ay + 2 * t * (1 - t) * cy + t * t * by);
      g.fillStyle = '#101020';
      g.fillRect(x, y + 2, 2, 1);
      g.fillStyle = flash ? '#ffffff' : i < links / 2 ? colourA : colourB;
      g.fillRect(x, y, 2, 2);
    }
  }

  private drawParticles(dt: number): void {
    const g = this.g;
    this.particles = this.particles.filter((p) => (p.age += dt) < p.life);
    for (const p of this.particles) {
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      g.fillStyle = p.colour;
      g.fillRect(Math.floor(p.x), Math.floor(p.y), p.size, p.size);
    }
  }

  /** Sweat drops off the head of a player whose jinx has just dropped a bomb: up, out and down. */
  private drawSweat(dt: number): void {
    const g = this.g;
    this.sweat = this.sweat.filter((d) => (d.age += dt) < SWEAT_LIFE);
    for (const d of this.sweat) {
      d.vy += 300 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      const x = Math.floor(d.x);
      const y = Math.floor(d.y);
      g.fillStyle = '#a0d0ff';
      g.fillRect(x, y + 1, 2, 2);
      g.fillStyle = '#ffffff';
      g.fillRect(x, y, 1, 1);
    }
  }

  /** No bombs: moths fluttering up and away, wobbling from side to side, wings beating. */
  private drawMoths(dt: number): void {
    this.moths = this.moths.filter((m) => (m.age += dt) < MOTH_LIFE);
    for (const m of this.moths) {
      // Blink out at the end, as a label does.
      if (m.age > MOTH_LIFE * 0.8 && this.frame % 4 < 2) continue;
      const x = Math.round(m.x + 4 * Math.sin(m.age * 9 + m.phase));
      const y = Math.round(m.y - m.age * 32);
      const frame = Math.floor(m.age * 14) % 2;
      this.g.drawImage(this.sprites.moth, frame * MOTH_W, 0, MOTH_W, MOTH_H, x - (MOTH_W >> 1), y - (MOTH_H >> 1), MOTH_W, MOTH_H);
    }
  }

  private drawFloaters(dt: number): void {
    const life = 0.9;
    this.floaters = this.floaters.filter((f) => (f.age += dt) < life);
    for (const f of this.floaters) {
      // Rise a pixel at a time, and blink out at the end instead of fading.
      if (f.age > life * 0.75 && this.frame % 4 < 2) continue;
      drawTextCentred(this.g, f.text, Math.floor(f.x), Math.floor(f.y - f.age * 18), f.colour, f.big ? 2 : 1);
    }
  }

  // ------------------------------------------------------------------- hud

  /**
   * A face - the seat's character in that look - on a plate in its team's colour. 'out' is
   * a red cross on a dark plate, for someone knocked out; 'empty' is the dark plate alone,
   * for a seat nobody has taken.
   */
  private drawFace(seat: number, look: number, x: number, y: number, how: 'up' | 'out' | 'empty'): void {
    const g = this.g;
    g.fillStyle = how === 'up' ? colourOfLook(look).css : '#404050';
    g.fillRect(x - 1, y - 1, HEAD_W + 2, HEAD_H + 2);
    g.fillStyle = how === 'up' ? PANEL : '#202030';
    g.fillRect(x, y, HEAD_W, HEAD_H);
    if (how === 'up') g.drawImage(this.sprites.heads[characterOf(seat)]![look]!, x, y);
    if (how !== 'out') return;
    g.fillStyle = RED;
    for (let n = 0; n < 8; n++) {
      g.fillRect(x + 4 + n, y + 2 + n, 2, 2);
      g.fillRect(x + 11 - n, y + 2 + n, 2, 2);
    }
  }

  /** Faces with their team's rounds won, two either side of the clock; "X3" right of it in fast forward. */
  private drawHud(w: World, match: Match, speed: number): void {
    const g = this.g;
    g.fillStyle = HUD_BG;
    g.fillRect(0, 0, SCREEN_W, HUD_H);
    g.fillStyle = PANEL_EDGE;
    g.fillRect(0, HUD_H - 1, SCREEN_W, 1);

    for (const p of w.players) {
      const x = HUD_SEAT_X[p.id]!;
      const look = lookOfPlayer(w, p);
      if (p.alive) {
        this.drawFace(p.id, look, x, 1, 'up');
      } else if (p.respawnIn > 0) {
        // Capture the flag: seconds until they are back.
        this.drawFace(p.id, look, x, 1, 'empty');
        drawTextCentred(g, String(Math.ceil(p.respawnIn / TICK_HZ)), x + HEAD_W / 2, 4, PLAYER_COLOURS[p.team]!.css);
      } else {
        this.drawFace(p.id, look, x, 1, 'out');
      }
      drawText(g, String(match.wins[p.team]!), x + HEAD_W + 4, 5, p.alive ? '#ffffff' : DIM);
      // Whoever wears the dunce cap wears a small one on their plate too, knocked out or not.
      if (w.cap === p.id) this.drawSmallCap(look, x + (HEAD_W - CAP_SMALL_W) / 2, 0);
    }

    // The clock: whole seconds left, rounded up, so it reads 2:00 until a second has gone.
    const seconds = Math.ceil(w.clock / TICK_HZ);
    const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    // Red and blinking while the arena closes in, or from "HURRY!" on with stop the music.
    const hurrying = w.hurry === 'music' && w.mode !== 'ctf' && hasStarted(w) && w.clock <= TUNING.closeInAtSeconds * TICK_HZ;
    const closing = isClosingIn(w) || hurrying || w.clock === 0;
    if (!closing || this.frame % 30 < 20) drawTextCentred(g, text, SCREEN_W / 2, 5, closing || seconds <= 10 ? RED : '#ffffff');
    // Powder keg: the seconds to the blast, left of the clock - grey like an unlit bomb while
    // bombs can be laid, gold once they are lit.
    const blastIn = kegBlastIn(w);
    if (blastIn > 0) drawTextCentred(g, String(Math.ceil(blastIn / TICK_HZ)), 98, 5, isLit(w) ? GOLD : '#c0c0c8');
    if (speed > 1) drawTextCentred(g, `X${speed}`, 162, 5, GOLD);
  }

  /** A window on the game screen: dark outline, a coloured frame, a panel inside. */
  private drawWindow(x: number, y: number, w: number, h: number, frame: string): void {
    const g = this.g;
    g.fillStyle = '#101020';
    g.fillRect(x - 1, y - 1, w + 2, h + 4);
    g.fillStyle = frame;
    g.fillRect(x, y, w, h);
    g.fillStyle = PANEL;
    g.fillRect(x + 2, y + 2, w - 4, h - 4);
    g.fillStyle = '#384478';
    g.fillRect(x + 2, y + 2, w - 4, 1);
  }

  /** End of a round: who took it, and the score so far, a face for each team. `shownFor` is in seconds. */
  private drawResult(world: World, match: Match, shownFor: number): void {
    const g = this.g;
    const winner = world.result!.winner;
    const w = 184;
    const h = 94;
    const x = (SCREEN_W - w) / 2;
    const y = HUD_H + (SCREEN_H - HUD_H - h) / 2;
    const colour = winner === null ? DRAW_COLOUR : PLAYER_COLOURS[winner]!.css;
    this.drawWindow(x, y, w, h, colour);

    // A capture "scores"; being the last one standing "wins".
    const title = winner === null ? 'DRAW!' : `${PLAYER_COLOURS[winner]!.name} ${world.scored >= 0 ? 'SCORES' : 'WINS'}!`;
    drawTextCentred(g, title, SCREEN_W / 2, y + 9, '#ffffff', 2);
    const champion = match.champion !== null;
    if (champion) drawTextCentred(g, 'AND TAKES THE MATCH!', SCREEN_W / 2, y + 29, GOLD);

    const teams: number[] = [];
    for (const p of world.players) if (!teams.includes(p.team)) teams.push(p.team);
    const pitch = 40;
    let sx = SCREEN_W / 2 - (teams.length * pitch) / 2 + 6;
    const wearer = playerInSeat(world, world.cap);
    for (const team of teams) {
      // A team is named by its lowest seat, and shows that player's face - in the dunce cap,
      // if one of them wears it.
      this.drawFace(team, lookOf(team, 0), sx, y + 43, 'up');
      if (wearer && wearer.team === team) this.drawSmallCap(lookOfPlayer(world, wearer), sx + (HEAD_W - CAP_SMALL_W) / 2, y + 41);
      drawText(g, String(match.wins[team]!), sx + HEAD_W + 4, y + 47, team === winner ? GOLD : '#ffffff');
      sx += pitch;
    }
    drawTextCentred(g, `FIRST TO ${match.roundsToWin}`, SCREEN_W / 2, y + 64, DIM);
    // Not until a press would do something; then blinking, on from the moment it appears.
    const ready = shownFor - RESULT_KEY_SECONDS;
    if (ready >= 0 && ready % 1 < 0.67) drawTextCentred(g, champion ? 'PRESS ANY KEY FOR THE MENU' : 'PRESS ANY KEY', SCREEN_W / 2, y + 78, PALE);
  }

  // ----------------------------------------------------------------- title

  /** The title screen: the logo over the garden, the four characters marking time. */
  drawTitle(time: number): void {
    this.lastTime = time;
    this.frame++;
    const g = this.g;
    const h = this.sprites.heroH;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.background, ORIGIN_X, ORIGIN_Y - T);
    const logo = this.sprites.logo;
    g.drawImage(logo, Math.floor((SCREEN_W - logo.width) / 2), 44);

    // Step, stand, other step, stand - on the spot, each a little out of time with the next.
    for (let n = 0; n < PLAYER_COLOURS.length; n++) {
      const x = 50 + n * 52;
      const col = [0, 1, 2, 1][((this.frame >> 3) + n) & 3]!;
      g.fillStyle = 'rgba(0, 0, 0, 0.3)';
      g.fillRect(x - 7, 150, 14, 2);
      g.drawImage(this.sprites.heroes[characterOf(n)]![lookOf(n, 0)]!, col * HERO_W, HERO_FRONT * h, HERO_W, h, x - HERO_W / 2, 152 - h, HERO_W, h);
      if (n > 0) {
        const pulse = [0, 1, 2, 1][((this.frame >> 4) + n) & 3]!;
        g.drawImage(this.sprites.bomb, pulse * BOMB_W, 0, BOMB_W, BOMB_H, x - 26 - BOMB_W / 2, 152 - BOMB_H, BOMB_W, BOMB_H);
      }
    }
    if (this.frame % 60 < 40) drawTextCentred(g, 'PRESS ANY BUTTON', SCREEN_W / 2, 184, '#ffffff');
  }

  // ------------------------------------------------------------------ menu

  /**
   * The join screen, on the arena's lawn.
   * @param controls what each human seat is played with (null: nothing to play with), by seat
   */
  drawMenu(menu: Menu, controls: ReadonlyArray<string | null>, time: number): void {
    this.lastTime = time;
    this.frame++;
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.background, ORIGIN_X, ORIGIN_Y - T);
    this.drawWindow(20, 12, SCREEN_W - 40, 216, PANEL_EDGE);

    const blink = this.frame % 40 < 32;
    const cursor = (y: number): void => {
      // A triangle pointing at the row.
      g.fillStyle = '#ffffff';
      for (let r = 0; r < 4; r++) g.fillRect(30 + r, y + r, 1, 7 - r * 2);
    };
    if (menu.page === 'mutators') {
      this.drawMutators(menu, blink, cursor);
      return;
    }
    drawTextCentred(g, 'BOOMYARD', SCREEN_W / 2, 19, GOLD);

    // The seats 22 px apart (24 before the HURRY row came): a plate and the line under it still fit.
    const pitch = 22;
    const top = 33;
    const choiceX = [66, 96, 144];
    for (let seat = 0; seat < SEATS; seat++) {
      const y = top + seat * pitch;
      const kind = menu.seats[seat]!;
      // In capture the flag the plate shows the team: its colour, and a shade for each of its players.
      const team = teamOfSeat(menu, seat);
      let member = 0;
      for (let other = 0; other < seat; other++) if (teamOfSeat(menu, other) === team) member++;
      const look = team < 0 ? 0 : lookOf(team, member);
      if (menu.cursor === seat && blink) cursor(y + 4);
      this.drawFace(seat, look, 42, y, kind === 'off' ? 'empty' : 'up');
      SEAT_CHOICES.forEach((choice, n) => {
        const chosen = choice === kind;
        const label = SEAT_CHOICE_LABELS[choice];
        drawText(g, label, choiceX[n]!, y, chosen ? '#ffffff' : DIM);
        if (chosen) {
          g.fillStyle = team < 0 ? DIM : PLAYER_COLOURS[team]!.css;
          g.fillRect(choiceX[n]!, y + 9, textWidth(label), 1);
        }
      });
      if (kind === 'human') {
        const how = controls[seat] ?? null;
        drawText(g, how ?? 'PLUG IN A GAMEPAD', choiceX[0]!, y + 12, how ? PALE : RED);
      }
    }

    // A value to step through: "< 3 >", the arrows dimmed at either end.
    const choice = (row: number, y: number, label: string, value: string, valueX: number, less: boolean, more: boolean, live = true): void => {
      if (menu.cursor === row && blink) cursor(y);
      drawText(g, label, choiceX[0]!, y, !live ? PANEL_EDGE : menu.cursor === row ? '#ffffff' : PALE);
      if (!live) return;
      drawText(g, '<', valueX, y, less ? PALE : PANEL_EDGE);
      drawText(g, value, valueX + 10, y, '#ffffff');
      drawText(g, '>', valueX + 14 + textWidth(value), y, more ? PALE : PANEL_EDGE);
    };
    const flag = menu.mode === 'ctf';
    const modeAt = MODES.indexOf(menu.mode);
    const rowsY = top + SEATS * pitch + 2;
    choice(ROW_MODE, rowsY, 'MODE', MODE_LABELS[menu.mode], 100, modeAt > 0, modeAt < MODES.length - 1);
    // The rows 11 px apart (12 before the HURRY row came).
    choice(ROW_TEAMS, rowsY + 11, 'TEAMS', TEAM_SETS[menu.teams]!.label, 106, menu.teams > 0, menu.teams < TEAM_SETS.length - 1);
    // What "HURRY!" brings: capture the flag has none, and the row is dimmed.
    const hurryAt = HURRIES.indexOf(menu.hurry);
    choice(ROW_HURRY, rowsY + 22, 'HURRY', HURRY_LABELS[menu.hurry], 106, hurryAt > 0, hurryAt < HURRIES.length - 1, hasHurry(menu.mode));
    choice(ROW_LEVEL, rowsY + 33, 'CPU LEVEL', String(menu.cpuLevel), 166, menu.cpuLevel > MIN_LEVEL, menu.cpuLevel < MAX_LEVEL);
    choice(ROW_ROUNDS, rowsY + 44, flag ? 'CAPTURES TO WIN' : 'ROUNDS TO WIN', String(menu.roundsToWin), 166, menu.roundsToWin > MIN_ROUNDS, menu.roundsToWin < MAX_ROUNDS);
    // The mutators row opens a page of its own.
    const mutY = rowsY + 55;
    if (menu.cursor === ROW_MUTATORS && blink) cursor(mutY);
    drawText(g, 'MUTATORS', choiceX[0]!, mutY, menu.cursor === ROW_MUTATORS ? '#ffffff' : PALE);
    const summary = mutatorsLabel(menu);
    drawText(g, summary, 128, mutY, menu.mutators.cuffMode ? GOLD : '#ffffff');
    drawText(g, '>', 132 + textWidth(summary), mutY, PALE);

    const startY = rowsY + 69;
    if (menu.cursor === ROW_START && blink) cursor(startY);
    if (canStart(menu)) drawText(g, 'START', choiceX[0]!, startY, menu.cursor === ROW_START ? GOLD : PALE);
    else drawText(g, flag || menu.teams > 0 ? 'NEEDS TWO TEAMS' : 'NEEDS TWO TO PLAY', choiceX[0]!, startY, RED);

    drawTextCentred(g, 'FIRST BUTTON OR ENTER STARTS', SCREEN_W / 2, 207, DIM);
    drawTextCentred(g, 'BUTTONS: BOMB MITT REMOTE STOP', SCREEN_W / 2, 217, DIM);
  }

  /**
   * The mutators page of the join screen: each mutator, switched off or on (the chain's
   * length a number to step through), with a word on what it does.
   */
  private drawMutators(menu: Menu, blink: boolean, cursor: (y: number) => void): void {
    const g = this.g;
    drawTextCentred(g, 'MUTATORS', SCREEN_W / 2, 19, GOLD);
    const { cuffMode, chainLength, randomEvents, dunceCap } = menu.mutators;
    const onOff = (on: boolean): { value: string; gold: boolean; less: boolean; more: boolean } => ({ value: on ? 'ON' : 'OFF', gold: on, less: on, more: !on });
    const rows: { row: number; label: string; value: string; gold: boolean; less: boolean; more: boolean; about: string[] }[] = [
      {
        row: MUT_CUFFS,
        label: 'CUFF MODE',
        ...onOff(cuffMode),
        about: ['TEAM-MATES CHAINED TOGETHER,', 'ALL MATCH. FOR CAPTURE THE', 'FLAG AND TEAM BATTLES.'],
      },
      {
        row: MUT_CHAIN,
        label: 'CHAIN LENGTH',
        value: String(chainLength),
        gold: false,
        less: chainLength > CHAIN_LENGTH_MIN,
        more: chainLength < CHAIN_LENGTH_MAX,
        about: ['TILES APART A CHAIN ALLOWS,', 'IN CUFF MODE AND FROM CUFFS.'],
      },
      {
        row: MUT_EVENTS,
        label: 'RANDOM EVENTS',
        ...onOff(randomEvents),
        about: ['NOW AND THEN A MATCH BRINGS A', 'SURPRISE. SO FAR THERE IS ONE:', 'CUFF MODE, IN 2 OF 100 CAPTURE', 'THE FLAG MATCHES WITH TEAMS.'],
      },
      {
        row: MUT_CAP,
        label: 'DUNCE CAP',
        ...onOff(dunceCap),
        about: ['OWN BLAST GOT YOU? WEAR IT.'],
      },
    ];
    // Five rows and their words: the rows a little closer together than on the join screen.
    let y = 34;
    for (const r of rows) {
      const here = menu.mutCursor === r.row;
      if (here && blink) cursor(y);
      drawText(g, r.label, 42, y, here ? '#ffffff' : PALE);
      drawText(g, '<', 172, y, r.less ? PALE : PANEL_EDGE);
      drawText(g, r.value, 182, y, r.gold ? GOLD : '#ffffff');
      drawText(g, '>', 186 + textWidth(r.value), y, r.more ? PALE : PANEL_EDGE);
      r.about.forEach((line, n) => drawText(g, line, 42, y + 12 + n * 10, DIM));
      y += 15 + r.about.length * 10;
    }
    if (menu.mutCursor === MUT_BACK && blink) cursor(y);
    drawText(g, 'BACK', 42, y, menu.mutCursor === MUT_BACK ? GOLD : PALE);
    drawTextCentred(g, 'LEFT OR RIGHT CHANGES A ROW', SCREEN_W / 2, 207, DIM);
    drawTextCentred(g, 'THE BUTTON ON BACK RETURNS', SCREEN_W / 2, 217, DIM);
  }
}
