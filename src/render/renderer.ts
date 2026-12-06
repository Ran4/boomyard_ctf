/**
 * Draws the game the way a 16-bit console would: a 256 x 240 screen of 16 px tiles,
 * every sprite on a whole pixel, frame animation instead of rotation or scaling, and
 * the finished picture enlarged by a whole factor with hard pixel edges.
 */

import { COLS, POWERUPS, POWERUP_LABELS, ROWS, TILE, TUNING } from '../config.ts';
import { CRATE, DOWN, FLOOR, LEFT, UP, idx } from '../sim/world.ts';
import type { Bomb, GameEvent, Player, RoundResult, World } from '../sim/world.ts';
import { drawSmallNumber, drawTextCentred } from './font.ts';
import {
  BOMB_H,
  BOMB_W,
  HEAD_W,
  HERO_BACK,
  HERO_FRONT,
  HERO_SIDE,
  HERO_W,
  PLAYER_COLOURS,
  T,
  TILE_CRATE,
  TILE_CRATE_BURN,
  TILE_FLOOR,
  TILE_FLOOR_ALT,
  TILE_PILLAR,
  TILE_SHADE,
  TILE_SHADE_ALT,
  TILE_WALL,
} from './sprites.ts';
import type { Sprites } from './sprites.ts';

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
const RESULT_TEXT: Record<RoundResult, string> = { win: 'YOU WIN!', lose: 'KNOCKED OUT!', draw: 'DRAW!' };
const RESULT_COLOUR: Record<RoundResult, string> = { win: '#f8c820', lose: '#f04030', draw: '#a0a8c8' };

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
  }

  private tile(g: CanvasRenderingContext2D, cell: number, tx: number, ty: number): void {
    g.drawImage(this.sprites.tiles, cell * T, 0, T, T, tx * T, ty * T, T, T);
  }

  private paintBackground(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = COLS * T;
    canvas.height = ROWS * T;
    const g = canvas.getContext('2d')!;
    const border = (tx: number, ty: number): boolean => tx === 0 || ty === 0 || tx === COLS - 1 || ty === ROWS - 1;
    const solid = (tx: number, ty: number): boolean => border(tx, ty) || (tx % 2 === 0 && ty % 2 === 0);
    for (let ty = 0; ty < ROWS; ty++) {
      for (let tx = 0; tx < COLS; tx++) {
        if (border(tx, ty)) this.tile(g, TILE_WALL, tx, ty);
        else if (solid(tx, ty)) this.tile(g, TILE_PILLAR, tx, ty);
        else this.tile(g, floorCell(tx, ty, solid(tx, ty - 1)), tx, ty);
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
    for (const e of w.events) this.handleEvent(e);
  }

  private handleEvent(e: GameEvent): void {
    const cx = 'tx' in e ? e.tx * T + T / 2 : 0;
    const cy = 'ty' in e ? e.ty * T + T / 2 : 0;
    switch (e.type) {
      case 'crateGone':
        this.burst(cx, cy, 7, 60, 0.45, ['#c87830', '#885020', '#f0b060'], 2, 260);
        break;
      case 'itemBurned':
        this.burst(cx, cy, 6, 30, 0.5, ['#707888', '#a0a8b8', '#404850'], 2, -40);
        break;
      case 'pickup':
        this.burst(cx, cy, 8, 55, 0.35, ['#ffffff', '#f8e060', '#a0f0f8'], 1, 0);
        this.floaters.push({ x: cx, y: cy - 4, text: POWERUP_LABELS[e.kind], age: 0, colour: '#ffffff' });
        break;
      case 'death':
        this.burst(e.x / SUB, e.y / SUB - 6, 14, 75, 0.6, [PLAYER_COLOURS[e.player]!.css, '#ffffff', '#f8e060'], 2, 120);
        break;
      case 'explosion':
      case 'bombPlaced':
      case 'crateBurning':
      case 'roundOver':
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
   * @param blend how far we are between the previous tick and the current one, 0..1
   * @param time  seconds, for effects that are not tied to the simulation
   */
  draw(w: World, blend: number, time: number): void {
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
    this.drawTiles(w);
    this.drawFlames(w);

    // Bombs and players, back to front.
    const things: { y: number; draw: () => void }[] = [];
    for (const b of w.bombs) things.push({ y: b.ty * T + T / 2, draw: () => this.drawBomb(b) });
    for (const p of w.players) {
      const y = Math.floor((p.prevY + (p.y - p.prevY) * blend) / SUB);
      things.push({ y, draw: () => this.drawPlayer(w, p, blend) });
    }
    things.sort((a, b) => a.y - b.y);
    for (const t of things) t.draw();

    this.drawParticles(dt);
    this.drawFloaters(dt);
    g.restore();

    this.drawHud(w);
    if (w.tick <= TUNING.roundStartTicks) {
      // Nobody can move yet.
      const text = w.tick <= TUNING.roundStartTicks - 32 ? 'READY' : 'GO!';
      drawTextCentred(g, text, SCREEN_W / 2, HUD_H + (SCREEN_H - HUD_H) / 2 - 7, '#ffffff', 2);
    }
    if (w.phase === 'over' && w.result) this.drawResult(w.result);
  }

  /** Crates, the shadows they cast, and pickups lying on the lawn. */
  private drawTiles(w: World): void {
    const g = this.g;
    for (let ty = 1; ty < ROWS - 1; ty++) {
      for (let tx = 1; tx < COLS - 1; tx++) {
        const i = idx(tx, ty);
        if (w.tiles[i] === CRATE) {
          const burning = w.burn[i]!;
          if (burning === 0) {
            this.tile(g, TILE_CRATE, tx, ty);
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
        if (w.tiles[idx(tx, ty - 1)] === CRATE) this.tile(g, floorCell(tx, ty, true), tx, ty);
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

  private drawBomb(b: Bomb): void {
    // Pulse big, medium, small, medium: a new frame every 16 ticks (measured).
    const frame = [0, 1, 2, 1][(b.age >> 4) & 3]!;
    this.g.drawImage(this.sprites.bomb, frame * BOMB_W, 0, BOMB_W, BOMB_H, b.tx * T, b.ty * T + T - BOMB_H, BOMB_W, BOMB_H);
  }

  private drawPlayer(w: World, p: Player, blend: number): void {
    const g = this.g;
    const h = this.sprites.heroH;
    const x = Math.floor((p.prevX + (p.x - p.prevX) * blend) / SUB);
    const y = Math.floor((p.prevY + (p.y - p.prevY) * blend) / SUB);
    const top = y + T / 2 - h; // feet on the bottom edge of the tile

    if (!p.alive) {
      if (p.deadTicks >= TUNING.deathTicks) return;
      // Flash white, then blink away while drifting up.
      const flashing = p.deadTicks < 24;
      if (!flashing && (p.deadTicks >> 1) % 2 === 1) return;
      const sheet = flashing && (p.deadTicks >> 2) % 2 === 0 ? this.sprites.heroFlash : this.sprites.heroes[p.id]!;
      const rise = flashing ? 0 : Math.floor((p.deadTicks - 24) / 3);
      g.drawImage(sheet, HERO_W, HERO_FRONT * h, HERO_W, h, x - HERO_W / 2, top - rise, HERO_W, h);
      return;
    }

    // Shadow: a flat dark oval under the feet.
    g.fillStyle = 'rgba(0, 0, 0, 0.3)';
    g.fillRect(x - 5, y + 5, 10, 1);
    g.fillRect(x - 7, y + 6, 14, 2);
    g.fillRect(x - 5, y + 8, 10, 1);

    const row = p.facing === UP ? HERO_BACK : p.facing === DOWN ? HERO_FRONT : HERO_SIDE;
    // Step, stand, other step, stand - a new pose every 7 ticks.
    const col = p.moving ? [0, 1, 2, 1][Math.floor(p.walkTicks / 7) & 3]! : 1;
    if (p.facing === LEFT) {
      g.save();
      g.translate(x, 0);
      g.scale(-1, 1);
      g.drawImage(this.sprites.heroes[p.id]!, col * HERO_W, row * h, HERO_W, h, -HERO_W / 2, top, HERO_W, h);
      g.restore();
    } else {
      g.drawImage(this.sprites.heroes[p.id]!, col * HERO_W, row * h, HERO_W, h, x - HERO_W / 2, top, HERO_W, h);
    }

    // Point out the human for the first few seconds of a round.
    if (p.id === 0 && w.tick < 240 && (w.tick < 180 || (w.tick >> 3) % 2 === 0)) {
      this.drawYouMarker(x, top, y + T / 2, (w.tick >> 4) % 2);
    }
  }

  /** "YOU" and an arrow: above the head, or under the feet when the status bar is in the way. */
  private drawYouMarker(x: number, top: number, feet: number, bob: number): void {
    const g = this.g;
    const ceiling = HUD_H - ORIGIN_Y; // the status bar's lower edge, in arena pixels
    const above = top - 15 >= ceiling;
    const arrowY = above ? top - 5 - bob : feet + 2 + bob;
    const textY = above ? top - 14 - bob : feet + 8 + bob;
    for (const [colour, grow] of [['#101020', 1], ['#ffffff', 0]] as const) {
      g.fillStyle = colour;
      for (let r = 0; r < 4; r++) {
        const half = above ? 3 - r : r; // a triangle pointing at the player
        g.fillRect(x - half - grow, arrowY + r - grow, half * 2 + 1 + grow * 2, 1 + grow * 2);
      }
    }
    drawTextCentred(g, 'YOU', x, textY, '#ffffff');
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

  private drawFloaters(dt: number): void {
    const life = 0.9;
    this.floaters = this.floaters.filter((f) => (f.age += dt) < life);
    for (const f of this.floaters) {
      // Rise a pixel at a time, and blink out at the end instead of fading.
      if (f.age > life * 0.75 && this.frame % 4 < 2) continue;
      drawTextCentred(this.g, f.text, Math.floor(f.x), Math.floor(f.y - f.age * 18), f.colour);
    }
  }

  // ------------------------------------------------------------------- hud

  private drawHud(w: World): void {
    const g = this.g;
    g.fillStyle = HUD_BG;
    g.fillRect(0, 0, SCREEN_W, HUD_H);
    g.fillStyle = '#404878';
    g.fillRect(0, HUD_H - 1, SCREEN_W, 1);

    // The four faces, each on a plate in the player's colour.
    for (const p of w.players) {
      const x = 4 + p.id * 20;
      g.fillStyle = p.alive ? PLAYER_COLOURS[p.id]!.css : '#404050';
      g.fillRect(x - 1, 0, HEAD_W + 2, HUD_H);
      g.fillStyle = p.alive ? '#283058' : '#202030';
      g.fillRect(x, 1, HEAD_W, HUD_H - 2);
      if (p.alive) {
        g.drawImage(this.sprites.heads[p.id]!, x, 1);
      } else {
        // Knocked out: a red cross on an empty plate.
        g.fillStyle = '#f04030';
        for (let n = 0; n < 8; n++) {
          g.fillRect(x + 4 + n, 3 + n, 2, 2);
          g.fillRect(x + 11 - n, 3 + n, 2, 2);
        }
      }
    }

    // What the human has picked up: every kind has its own place.
    const human = w.players[0]!;
    POWERUPS.forEach((kind, n) => {
      const count = human.pickups[kind];
      if (count === 0) return;
      const x = 92 + n * T;
      g.drawImage(this.sprites.items, n * T, 0, T, T, x, 0, T, T);
      if (count > 1) drawSmallNumber(g, count, x + T - 1, 9, '#ffffff');
    });
  }

  private drawResult(result: RoundResult): void {
    const g = this.g;
    const w = 168;
    const h = 52;
    const x = (SCREEN_W - w) / 2;
    const y = HUD_H + (SCREEN_H - HUD_H - h) / 2;
    g.fillStyle = '#101020';
    g.fillRect(x - 1, y - 1, w + 2, h + 4);
    g.fillStyle = RESULT_COLOUR[result];
    g.fillRect(x, y, w, h);
    g.fillStyle = '#283058';
    g.fillRect(x + 2, y + 2, w - 4, h - 4);
    g.fillStyle = '#384478';
    g.fillRect(x + 2, y + 2, w - 4, 1);
    drawTextCentred(g, RESULT_TEXT[result], SCREEN_W / 2, y + 11, '#ffffff', 2);
    if (this.frame % 60 < 40) drawTextCentred(g, 'PRESS ANY KEY', SCREEN_W / 2, y + 35, '#c0c8e8');
  }
}
