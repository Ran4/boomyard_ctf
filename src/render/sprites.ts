import bombUrl from '../assets/bomb.png';
import flamesUrl from '../assets/flames.png';
import heroUrl from '../assets/hero.png';
import itemsUrl from '../assets/items.png';
import tilesUrl from '../assets/tiles.png';

/** Pixels per tile. Everything is drawn 1:1 on a 256 x 240 screen and scaled up whole. */
export const T = 16;

/** Cells of tiles.png, left to right. The burning crate takes four cells from CRATE_BURN. */
export const TILE_FLOOR = 0;
export const TILE_SHADE = 1;
export const TILE_WALL = 2;
export const TILE_PILLAR = 3;
export const TILE_CRATE = 4;
export const TILE_CRATE_BURN = 5;
/** The lawn again, turned round, so that neighbouring tiles do not repeat exactly. */
export const TILE_FLOOR_ALT = 9;
export const TILE_SHADE_ALT = 10;

export const BOMB_W = 16;
export const BOMB_H = 20;
export const HERO_W = 32;
export const HEAD_W = 16;
export const HEAD_H = 14;

/** Rows of hero.png. The side view faces right; mirror it for left. */
export const HERO_FRONT = 0;
export const HERO_BACK = 1;
export const HERO_SIDE = 2;

export type Drawable = HTMLImageElement | HTMLCanvasElement;

export interface PlayerColour {
  name: string;
  css: string;
  /** Poncho hue in degrees, with saturation and lightness multipliers. */
  hue: number;
  sat: number;
  light: number;
}

/**
 * One per player slot. The hero is drawn with a magenta poncho, and every magenta
 * pixel is re-dyed to these at load time: a palette swap.
 */
export const PLAYER_COLOURS: PlayerColour[] = [
  { name: 'Red', css: '#f04030', hue: 3, sat: 1, light: 1 },
  { name: 'Blue', css: '#4088f8', hue: 216, sat: 1, light: 1.08 },
  { name: 'Yellow', css: '#f8c820', hue: 46, sat: 1.1, light: 1.1 },
  { name: 'Green', css: '#40c048', hue: 128, sat: 0.9, light: 0.9 },
];

export interface Sprites {
  tiles: Drawable;
  bomb: Drawable;
  /** Rows = blast thickness 0 (thin) .. 4 (full), columns = connection mask 0..15. */
  flames: Drawable;
  /** The ten pickups in POWERUPS order. */
  items: Drawable;
  /** Per player colour: 3 rows (front, back, side) x 3 columns (left foot, standing, right foot). */
  heroes: Drawable[];
  /** The same sheet as a white silhouette, for the knocked-out flash. */
  heroFlash: Drawable;
  heroH: number;
  /** Per player colour: the face, for the status bar. */
  heads: Drawable[];
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

function toCanvas(img: Drawable): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  return [canvas, g];
}

function silhouette(img: Drawable, colour: string): HTMLCanvasElement {
  const [canvas, g] = toCanvas(img);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = colour;
  g.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Palette swap: re-dye the magenta poncho; fur, face and outlines are left alone. */
function dyed(img: Drawable, colour: PlayerColour): HTMLCanvasElement {
  const [canvas, g] = toCanvas(img);
  const image = g.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const [h, s, l] = rgbToHsl(d[i]!, d[i + 1]!, d[i + 2]!);
    if (h < 285 || h > 352 || s < 0.35) continue;
    const [r, gg, b] = hslToRgb(colour.hue, clamp01(s * colour.sat), clamp01(l * colour.light));
    d[i] = r;
    d[i + 1] = gg;
    d[i + 2] = b;
  }
  g.putImageData(image, 0, 0);
  return canvas;
}

/** Cut the face out of the front-facing standing frame. */
function head(hero: Drawable, heroH: number): HTMLCanvasElement {
  const [, g] = toCanvas(hero);
  const data = g.getImageData(HERO_W, 0, HERO_W, heroH).data; // row 0, column 1
  let top = 0;
  findTop: for (; top < heroH; top++) {
    for (let x = 0; x < HERO_W; x++) if (data[(top * HERO_W + x) * 4 + 3]! > 0) break findTop;
  }
  const canvas = document.createElement('canvas');
  canvas.width = HEAD_W;
  canvas.height = HEAD_H;
  const out = canvas.getContext('2d')!;
  out.drawImage(hero, HERO_W + (HERO_W - HEAD_W) / 2, top, HEAD_W, HEAD_H, 0, 0, HEAD_W, HEAD_H);
  return canvas;
}

export async function loadSprites(): Promise<Sprites> {
  const [tiles, bomb, flames, items, hero] = await Promise.all([tilesUrl, bombUrl, flamesUrl, itemsUrl, heroUrl].map(loadImage));
  const heroH = hero!.height / 3;
  const heroes = PLAYER_COLOURS.map((colour) => dyed(hero!, colour));
  return {
    tiles: tiles!,
    bomb: bomb!,
    flames: flames!,
    items: items!,
    heroes,
    heroFlash: silhouette(hero!, '#ffffff'),
    heroH,
    heads: heroes.map((h) => head(h, heroH)),
  };
}
