/** A 5 x 7 bitmap font and 3 x 5 digits, drawn pixel by pixel like console text. */

const GLYPHS: Record<string, string> = {
  A: '.###./#...#/#...#/#####/#...#/#...#/#...#',
  B: '####./#...#/#...#/####./#...#/#...#/####.',
  C: '.###./#...#/#..../#..../#..../#...#/.###.',
  D: '####./#...#/#...#/#...#/#...#/#...#/####.',
  E: '#####/#..../#..../####./#..../#..../#####',
  F: '#####/#..../#..../####./#..../#..../#....',
  G: '.###./#...#/#..../#.###/#...#/#...#/.###.',
  H: '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  I: '.###./..#../..#../..#../..#../..#../.###.',
  J: '..###/...#./...#./...#./...#./#..#./.##..',
  K: '#...#/#..#./#.#../##.../#.#../#..#./#...#',
  L: '#..../#..../#..../#..../#..../#..../#####',
  M: '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#',
  N: '#...#/##..#/#.#.#/#.#.#/#..##/#...#/#...#',
  O: '.###./#...#/#...#/#...#/#...#/#...#/.###.',
  P: '####./#...#/#...#/####./#..../#..../#....',
  Q: '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
  R: '####./#...#/#...#/####./#.#../#..#./#...#',
  S: '.####/#..../#..../.###./....#/....#/####.',
  T: '#####/..#../..#../..#../..#../..#../..#..',
  U: '#...#/#...#/#...#/#...#/#...#/#...#/.###.',
  V: '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  W: '#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#',
  X: '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  Y: '#...#/#...#/.#.#./..#../..#../..#../..#..',
  Z: '#####/....#/...#./..#../.#.../#..../#####',
  '0': '.###./#...#/#..##/#.#.#/##..#/#...#/.###.',
  '1': '..#../.##../..#../..#../..#../..#../.###.',
  '2': '.###./#...#/....#/...#./..#../.#.../#####',
  '3': '####./....#/....#/.###./....#/....#/####.',
  '4': '...#./..##./.#.#./#..#./#####/...#./...#.',
  '5': '#####/#..../####./....#/....#/#...#/.###.',
  '6': '.###./#..../#..../####./#...#/#...#/.###.',
  '7': '#####/....#/...#./..#../..#../..#../..#..',
  '8': '.###./#...#/#...#/.###./#...#/#...#/.###.',
  '9': '.###./#...#/#...#/.####/....#/....#/.###.',
  '!': '..#../..#../..#../..#../..#../...../..#..',
  '+': '...../..#../..#../#####/..#../..#../.....',
  '-': '...../...../...../#####/...../...../.....',
  ':': '...../..#../..#../...../..#../..#../.....',
  '.': '...../...../...../...../...../.##../.##..',
  '<': '...#./..#../.#.../#..../.#.../..#../...#.',
  '>': '.#.../..#../...#./....#/...#./..#../.#...',
  '/': '....#/....#/...#./..#../.#.../#..../#....',
  '?': '.###./#...#/....#/...#./..#../...../..#..',
  "'": '..#../..#../.#.../...../...../...../.....',
  ',': '...../...../...../...../..#../..#../.#...',
  ' ': '...../...../...../...../...../...../.....',
};

const SMALL_DIGITS: Record<string, string> = {
  '0': '###/#.#/#.#/#.#/###',
  '1': '.#./##./.#./.#./###',
  '2': '###/..#/###/#../###',
  '3': '###/..#/###/..#/###',
  '4': '#.#/#.#/###/..#/..#',
  '5': '###/#../###/..#/###',
  '6': '###/#../###/#.#/###',
  '7': '###/..#/..#/..#/..#',
  '8': '###/#.#/###/#.#/###',
  '9': '###/#.#/###/..#/###',
};

const OUTLINE = '#101020';
const AROUND: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

function stamp(
  g: CanvasRenderingContext2D,
  glyphs: Record<string, string>,
  advance: number,
  text: string,
  x: number,
  y: number,
  scale: number,
): void {
  for (let n = 0; n < text.length; n++) {
    const glyph = glyphs[text[n]!];
    if (!glyph) continue;
    const rows = glyph.split('/');
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]!;
      for (let c = 0; c < row.length; c++) {
        if (row[c] === '#') g.fillRect(x + (n * advance + c) * scale, y + r * scale, scale, scale);
      }
    }
  }
}

function outlined(
  g: CanvasRenderingContext2D,
  glyphs: Record<string, string>,
  advance: number,
  text: string,
  x: number,
  y: number,
  colour: string,
  scale: number,
): void {
  g.fillStyle = OUTLINE;
  for (const [dx, dy] of AROUND) stamp(g, glyphs, advance, text, x + dx * scale, y + dy * scale, scale);
  g.fillStyle = colour;
  stamp(g, glyphs, advance, text, x, y, scale);
}

/** Width in pixels of `text` in the 5 x 7 font. */
export const textWidth = (text: string, scale = 1): number => (text.length * 6 - 1) * scale;

/** Outlined upper-case text; (x, y) is its top-left corner. */
export function drawText(g: CanvasRenderingContext2D, text: string, x: number, y: number, colour: string, scale = 1): void {
  outlined(g, GLYPHS, 6, text.toUpperCase(), x, y, colour, scale);
}

/** Plain text with no outline, for dark lettering on a light panel; (x, y) is its top-left corner. */
export function drawPlainText(g: CanvasRenderingContext2D, text: string, x: number, y: number, colour: string): void {
  g.fillStyle = colour;
  stamp(g, GLYPHS, 6, text.toUpperCase(), x, y, 1);
}

/** As `drawText`, centred on x. */
export function drawTextCentred(g: CanvasRenderingContext2D, text: string, cx: number, y: number, colour: string, scale = 1): void {
  drawText(g, text, Math.round(cx - textWidth(text, scale) / 2), y, colour, scale);
}

/** Tiny outlined digits, for counters squeezed on to icons; (x, y) is the top-right corner. */
export function drawSmallNumber(g: CanvasRenderingContext2D, value: number, right: number, y: number, colour: string): void {
  const text = String(value);
  outlined(g, SMALL_DIGITS, 4, text, right - (text.length * 4 - 1), y, colour, 1);
}
