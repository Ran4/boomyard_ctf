import angelUrl from '../assets/angel.png';
import ballUrl from '../assets/ball.png';
import capUrl from '../assets/cap.png';
import capSmallUrl from '../assets/capsmall.png';
import bombUrl from '../assets/bomb.png';
import bombUnlitUrl from '../assets/bomb_unlit.png';
import cushionUrl from '../assets/cushion.png';
import doomedUrl from '../assets/doomed.png';
import doomedBearUrl from '../assets/doomed_bear.png';
import doomedDuckUrl from '../assets/doomed_duck.png';
import doomedFoxUrl from '../assets/doomed_fox.png';
import flagUrl from '../assets/flag.png';
import flamesUrl from '../assets/flames.png';
import flopUrl from '../assets/flop.png';
import flopBearUrl from '../assets/flop_bear.png';
import flopDuckUrl from '../assets/flop_duck.png';
import flopFoxUrl from '../assets/flop_fox.png';
import heroUrl from '../assets/hero.png';
import heroBearUrl from '../assets/hero_bear.png';
import heroDuckUrl from '../assets/hero_duck.png';
import heroFoxUrl from '../assets/hero_fox.png';
import itemsUrl from '../assets/items.png';
import logoUrl from '../assets/logo.png';
import mothUrl from '../assets/moth.png';
import shieldUrl from '../assets/shield.png';
import starsUrl from '../assets/stars.png';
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
/** Capture the flag: a crate bound in iron, which takes more than one blast. */
export const TILE_CRATE_STRONG = 11;

export const BOMB_W = 16;
export const BOMB_H = 20;
export const HERO_W = 32;
/** A cell of a character's lying-down sheet (flop.png and the others): square, the body at the bottom of it. */
export const FLOP_W = 32;
export const FLOP_H = 32;
export const HEAD_W = 16;
export const HEAD_H = 14;
/** A cell of angel.png: the hero's cell with `ANGEL_PAD` more on each side and on top. */
export const ANGEL_PAD = 8;
export const ANGEL_W = HERO_W + 2 * ANGEL_PAD;
export const ANGEL_H = 36;
/** A cell of flag.png; the pole stands at `FLAG_POLE_X` in it and the cloth flies to the right. */
export const FLAG_W = 24;
export const FLAG_H = 28;
export const FLAG_POLE_X = 4;
/** A cell of stars.png: three stars on a flat ring, to circle a punched player's head. */
export const STARS_W = 24;
export const STARS_H = 10;
/** shield.png: the shield a player carries while they hold one. */
export const SHIELD_W = 9;
export const SHIELD_H = 11;
/** ball.png: the iron ball a Slow jinx drags on a chain. Round, so its middle is at half its size. */
export const BALL_W = 7;
export const BALL_H = 7;
/** A cell of moth.png: the moth that flutters out when No bombs refuses a bomb, wings out and wings up. */
export const MOTH_W = 9;
export const MOTH_H = 6;
/**
 * A cell of cap.png: the travelling dunce cap, upright and then turned a quarter at a time
 * clockwise. `CAP_BASE[frame]` is the middle of its bottom edge in the cell: where it sits
 * on a head.
 */
export const CAP_W = 14;
export const CAP_H = 14;
export const CAP_BASE: readonly (readonly [number, number])[] = [
  [6, 13],
  [0, 6],
  [7, 0],
  [13, 7],
];
/**
 * cushion.png: stop the music's cushion, a tile's worth, and then its front edge alone, to
 * go over the feet of whoever sits on it; somebody (or a bomb) on it sits `CUSHION_LIFT`
 * pixels higher.
 */
export const CUSHION_LIFT = 3;
/** capsmall.png: the dunce cap on a face in the status bar or the result window. */
export const CAP_SMALL_W = 7;
export const CAP_SMALL_H = 8;

/**
 * The characters, one for each seat: player one is the bear cub, two the duck, three the
 * fox, four the raccoon (the owner's order). All of them wear the poncho, dyed in the
 * player's colour. Each has a sheet laid out like hero.png (the raccoon's).
 */
export const CHARACTERS = ['Bear', 'Duck', 'Fox', 'Raccoon'] as const;
const CHARACTER_URLS = [heroBearUrl, heroDuckUrl, heroFoxUrl, heroUrl];
/** Each character flat on its belly, for the flop: made from its walk cycle by `tools/process_art.py`. */
const FLOP_URLS = [flopBearUrl, flopDuckUrl, flopFoxUrl, flopUrl];
/** Each character's sheet with its eyes gone wide, for a player who can no longer walk clear: made by `tools/process_art.py`. */
const DOOMED_URLS = [doomedBearUrl, doomedDuckUrl, doomedFoxUrl, doomedUrl];
/** The character a seat plays. */
export const characterOf = (seat: number): number => seat % CHARACTERS.length;

/** Rows of a character's sheet. The side view faces right; mirror it for left. */
export const HERO_FRONT = 0;
export const HERO_BACK = 1;
export const HERO_SIDE = 2;

/**
 * Rows of a character's lying-down sheet: head up the screen, to the right, down the
 * screen. Mirror the second for left. The columns are the walk cycle's, so stepping
 * through them makes the legs go.
 */
export const FLOP_UP = 0;
export const FLOP_RIGHT = 1;
export const FLOP_DOWN = 2;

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

/**
 * Team-mates wear their team's colour in different shades: the first as it is, the second
 * paler, the third darker. A "look" is a colour and a shade: `lookOf(team, member)`.
 */
const SHADES = [
  { sat: 1, light: 1 },
  { sat: 0.7, light: 1.35 },
  { sat: 1, light: 0.68 },
];
export const lookOf = (team: number, member: number): number => team * SHADES.length + Math.min(member, SHADES.length - 1);
export const colourOfLook = (look: number): PlayerColour => PLAYER_COLOURS[Math.floor(look / SHADES.length)]!;

export interface Sprites {
  tiles: Drawable;
  bomb: Drawable;
  /** The bomb re-dyed red: one waiting on the remote. */
  bombRemote: Drawable;
  /** Powder keg: the bomb grey, with no spark - laid and not lit yet. */
  bombUnlit: Drawable;
  /** Stop the music: the cushion, and its front edge alone (two tiles side by side). */
  cushion: Drawable;
  /** Rows = blast thickness 0 (thin) .. 4 (full), columns = connection mask 0..15. */
  flames: Drawable;
  /** The pickups in POWERUPS order. */
  items: Drawable;
  /** By character, then look: 3 rows (front, back, side) x 3 columns (left foot, standing, right foot). */
  heroes: Drawable[][];
  /** By character, then look: the same sheet with the eyes gone wide (your character gives up first). */
  doomed: Drawable[][];
  /** By character: the same sheet as a white silhouette, for the knocked-out flash. */
  heroFlash: Drawable[];
  /** And as a purple one, flickered over a jinxed player. */
  heroJinx: Drawable[];
  /** By character, then look: flat on its belly, 3 rows (head up, right, down) x 3 columns (the legs). */
  flops: Drawable[][];
  /** By character: the same as a purple silhouette. */
  flopJinx: Drawable[];
  /** By character, then look: the knocked-out player as an angel, two frames (wings up, wings down). */
  angels: Drawable[][];
  /** Height of a cell of a character's sheet; the same for all of them. */
  heroH: number;
  /** By character, then look: the face, for the status bar. */
  heads: Drawable[][];
  /** The capture-the-flag flag, four frames of it fluttering. */
  flag: Drawable;
  /** Stars circling a punched player's head, two frames. */
  stars: Drawable;
  /** The shield a player carries. */
  shield: Drawable;
  /** Slow's iron ball, and the moth of No bombs (two frames). */
  ball: Drawable;
  moth: Drawable;
  /** By look: the dunce cap with its band in that colour (four frames, turning), and small. */
  caps: Drawable[];
  capsSmall: Drawable[];
  /** By character, by cell of its sheet (row * 3 + column): the first row of the cell with anything in it - the top of the head. */
  heroTop: number[][];
  /** By character, by row of its lying-down sheet: the box round the body, [left, top, right, bottom) in the cell. */
  flopBox: (readonly [number, number, number, number])[][];
  /** The title. */
  logo: Drawable;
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

interface Dye {
  hue: number;
  sat: number;
  light: number;
}

/** The hero's poncho is drawn magenta, the bomb's shell navy blue. */
const PONCHO_HUES: readonly [number, number] = [285, 352];
const BOMB_HUES: readonly [number, number] = [205, 265];
const BOMB_REMOTE: Dye = { hue: 2, sat: 1.15, light: 1.25 };

/** Palette swap: re-dye every pixel whose hue is in `hues`; everything else is left alone. */
function dyed(img: Drawable, colour: Dye, hues: readonly [number, number] = PONCHO_HUES): HTMLCanvasElement {
  const [canvas, g] = toCanvas(img);
  const image = g.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const [h, s, l] = rgbToHsl(d[i]!, d[i + 1]!, d[i + 2]!);
    if (h < hues[0] || h > hues[1] || s < 0.35) continue;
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

/** Wings and halo from angel.png with the front-facing hero drawn over them, for both wing frames. */
function angel(wings: Drawable, hero: Drawable, heroH: number): HTMLCanvasElement {
  const [canvas, g] = toCanvas(wings);
  for (let frame = 0; frame * ANGEL_W < canvas.width; frame++) {
    g.drawImage(hero, HERO_W, HERO_FRONT * heroH, HERO_W, heroH, frame * ANGEL_W + ANGEL_PAD, ANGEL_H - heroH, HERO_W, heroH);
  }
  return canvas;
}

/** The box round what is drawn in each `w` x `h` cell of a sheet, row by row: [left, top, right, bottom). */
function boxes(sheet: Drawable, w: number, h: number): (readonly [number, number, number, number])[] {
  const [canvas, g] = toCanvas(sheet);
  const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
  const out: (readonly [number, number, number, number])[] = [];
  for (let cy = 0; cy + h <= canvas.height; cy += h) {
    for (let cx = 0; cx + w <= canvas.width; cx += w) {
      let [x0, y0, x1, y1] = [w, h, 0, 0];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (data[((cy + y) * canvas.width + cx + x) * 4 + 3]! === 0) continue;
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x + 1);
          y1 = Math.max(y1, y + 1);
        }
      }
      out.push([x0, y0, x1, y1]);
    }
  }
  return out;
}

export async function loadSprites(): Promise<Sprites> {
  const [tiles, bomb, flames, items, wings, flag, logo, stars, shield, ball, moth, cap, capSmall, bombUnlit, cushion] = await Promise.all(
    [tilesUrl, bombUrl, flamesUrl, itemsUrl, angelUrl, flagUrl, logoUrl, starsUrl, shieldUrl, ballUrl, mothUrl, capUrl, capSmallUrl, bombUnlitUrl, cushionUrl].map(
      loadImage,
    ),
  );
  const sheets = await Promise.all(CHARACTER_URLS.map(loadImage));
  const flopSheets = await Promise.all(FLOP_URLS.map(loadImage));
  const doomedSheets = await Promise.all(DOOMED_URLS.map(loadImage));
  const heroH = sheets[0]!.height / 3;
  // Every look of every character: a palette swap of its poncho.
  const looks = (sheet: Drawable): Drawable[] =>
    PLAYER_COLOURS.flatMap((colour) =>
      SHADES.map((shade) => dyed(sheet, { hue: colour.hue, sat: colour.sat * shade.sat, light: colour.light * shade.light })),
    );
  const heroes = sheets.map(looks);
  return {
    tiles: tiles!,
    bomb: bomb!,
    bombRemote: dyed(bomb!, BOMB_REMOTE, BOMB_HUES),
    bombUnlit: bombUnlit!,
    cushion: cushion!,
    flames: flames!,
    items: items!,
    heroes,
    doomed: doomedSheets.map(looks),
    heroFlash: sheets.map((hero) => silhouette(hero, '#ffffff')),
    heroJinx: sheets.map((hero) => silhouette(hero, '#9048d8')),
    flops: flopSheets.map(looks),
    flopJinx: flopSheets.map((flop) => silhouette(flop, '#9048d8')),
    angels: heroes.map((looks) => looks.map((h) => angel(wings!, h, heroH))),
    heroH,
    heads: heroes.map((looks) => looks.map((h) => head(h, heroH))),
    flag: flag!,
    stars: stars!,
    shield: shield!,
    ball: ball!,
    moth: moth!,
    caps: looks(cap!),
    capsSmall: looks(capSmall!),
    heroTop: sheets.map((sheet) => boxes(sheet, HERO_W, heroH).map((box) => box[1])),
    // A lying body's box is the same in each of a row's frames but for the legs: take the row's first.
    flopBox: flopSheets.map((sheet) => boxes(sheet, FLOP_W, FLOP_H).filter((_, n) => n % 3 === 0)),
    logo: logo!,
  };
}
