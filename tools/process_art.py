# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Turn the raw generated images in art/raw/ into real low-resolution pixel art in src/assets/.

    uv run tools/process_art.py            # write the sprite sheets
    uv run tools/process_art.py --preview  # also write enlarged previews to art/preview/

The image model draws "pixel art" as big squares in a 1024 px picture. For each sprite this
finds the pitch and offset of that square grid, reads one colour per square, and so recovers
the sprite at its true size (a 16 x 16 tile, an 18 x 26 character, ...). Colours are then
reduced to a small palette, as on a 16-bit console.

Sheets written (all lossless PNG, cells left to right):
  tiles.png   16x16: floor, floor in shadow, wall, pillar, crate, crate burning x4,
              second floor, second floor in shadow, strong crate
  bomb.png    16x20: three pulse frames
  bomb_unlit.png 16x20: the same three frames in grey without the spark: powder keg's unlit
              bomb, made from bomb.png by rule
  flames.png  16x16: rows = blast thickness 0..4, columns = connection mask 0..15
  hero.png    32x28: rows = front, back, side; columns = left foot, standing, right foot.
              The raccoon; hero_duck.png, hero_fox.png and hero_bear.png are the others
  flop.png    32x32: the same character flat on its belly, made from the sheet above by
              rule. Rows = head up the screen, to the right, down the screen; columns as
              above, which makes the legs go. flop_duck.png and so on are the others
  doomed.png  32x28: the character's sheet with its eyes gone wide, white with a pinprick
              pupil, for a player who can no longer walk clear of a blast. Drawn by rule
              over the sheet above; doomed_duck.png and so on are the others
  items.png   16x16: the nine pickups, in POWERUPS order
  angel.png   48x36: wings and halo for a knocked-out player, wings up and wings down
  stars.png   24x10: three stars circling a punched player's head, two frames
  shield.png  9x11: the shield a player holds while they have one
  ball.png    7x7: the iron ball a Slow jinx drags along on a chain
  cap.png     14x14: the dunce cap, a white cone with a D and a magenta band (re-dyed in the
              wearer's colour by the game): upright, then turned a quarter at a time
              clockwise, for its tumble
  capsmall.png 7x8: the dunce cap, small, for a face in the status bar or the result window
  moth.png    9x6: the moth that flutters out when No bombs refuses a bomb, wings out and up
  cushion.png 16x16: stop the music's cushion, and then its front edge alone, which goes over
              the feet of whoever sits on it
  flag.png    24x28: the capture-the-flag flag, four frames of it fluttering
  logo.png    the title, as one picture, at twice its drawn size
  favicon.png 32x32: the bomb, twice its size, for the browser tab
"""

import pathlib
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "art" / "raw"
OUT = ROOT / "src" / "assets"
PREVIEW = ROOT / "art" / "preview"

TILE = 16
HERO_CELL_W = 32
HERO_H = 28
# A character lying flat: a square cell, for a body along the lane or across it.
FLOP_CELL = 32
# Seen from above and a little in front, as the arena is, a body on the ground takes up less
# of the screen's height than one standing: this much of it.
FLOP_FLAT = 0.7
BOMB_CELL = (16, 20)
# The hero's cell with 8 px more on each side and on top, for wings and a halo.
ANGEL_CELL = (48, 36)
# The flag: its pole stands at FLAG_POLE_X in the cell, the cloth flies to the right.
FLAG_CELL = (24, 28)
FLAG_POLE_X = 4
# Stars circling the head of a player who has been punched: a flat ring seen from above.
STARS_CELL = (24, 10)
# The shield a player carries while they hold one.
SHIELD_CELL = (9, 11)
# The jinxes' own looks: Slow's iron ball, and the moth of No bombs (two frames).
BALL_CELL = (7, 7)
MOTH_CELL = (9, 6)
# Stop the music: a cushion fills a tile, and its front edge is drawn again over a sitter's feet.
CUSHION_CELL = (16, 16)
# Powder keg: the unlit bomb's spark is whatever gold lies right of this column in a cell.
SPARK_FROM_X = 10
# The travelling dunce cap: a cell square enough to turn the 11 x 14 cone in; and a small one.
CAP_CELL = (14, 14)
CAP_SMALL_CELL = (7, 8)

# Rows of a character's sheet (HERO_FRONT and so on in src/render/sprites.ts).
HERO_FRONT, HERO_BACK, HERO_SIDE = 0, 1, 2
# Where the eyes are on each character's sheet, read off the finished sheets: by row (the
# back view shows none), then one entry per column, then the centre of each eye in cell
# pixels (x, y). The side view faces right. Should a sheet be drawn again, read them again:
# `doomed` checks only that each lands on the face.
EYES = {
    "hero_bear": {
        HERO_FRONT: [[(11, 13), (19, 13)], [(12, 13), (19, 13)], [(12, 13), (19, 13)]],
        HERO_SIDE: [[(21, 11)], [(21, 11)], [(21, 11)]],
    },
    "hero_duck": {
        HERO_FRONT: [[(12, 10), (19, 10)], [(12, 10), (19, 10)], [(12, 10), (19, 10)]],
        HERO_SIDE: [[(21, 10)], [(21, 10)], [(21, 10)]],
    },
    "hero_fox": {
        HERO_FRONT: [[(12, 14), (19, 14)], [(11, 14), (19, 14)], [(11, 14), (19, 14)]],
        HERO_SIDE: [[(21, 11)], [(21, 12)], [(21, 11)]],
    },
    "hero": {
        HERO_FRONT: [[(12, 14), (19, 14)], [(12, 14), (19, 14)], [(12, 14), (19, 14)]],
        HERO_SIDE: [[(22, 13)], [(22, 12)], [(22, 12)]],
    },
}
# A white face would swallow a white eye: these characters' eyes get a dark rim as well.
EYE_RIMMED = {"hero_duck"}

# Order of the icons on the generated sheet (two rows of five) = POWERUPS order in config.ts.
ITEM_ORDER = ["bomb", "fire", "speed", "kick", "mitt", "remote", "shield", "jinx", "cuffs"]
# The icons as drawn on the raw sheet, in reading order. The drill ("pierce") and the ghost
# are drawn but no longer in the game.
RAW_ITEMS = ["bomb", "fire", "speed", "kick", "mitt", "remote", "pierce", "shield", "ghost", "jinx"]
# Pickups added later, each drawn on a raw image of its own (art/raw/<name>.png).
LONE_ITEMS = ["cuffs"]


# --------------------------------------------------------------------------- loading


def load(name: str) -> np.ndarray:
    """RGBA array; the invisible colour the model leaves in empty pixels is cleared."""
    a = np.array(Image.open(RAW / f"{name}.png").convert("RGBA")).astype(np.int32)
    a[a[..., 3] < 128] = 0
    a[..., 3] = np.where(a[..., 3] >= 128, 255, 0)
    return a


def blobs(mask: np.ndarray, grow: int, min_area: int = 400) -> list[tuple[int, int, int, int]]:
    """Bounding boxes (x0, y0, x1, y1) of the separate sprites on a sheet."""
    labels, _ = ndimage.label(ndimage.binary_dilation(mask, iterations=grow))
    boxes = []
    for i, sl in enumerate(ndimage.find_objects(labels), start=1):
        part = (labels[sl] == i) & mask[sl]
        if part.sum() < min_area:
            continue
        ys, xs = np.nonzero(part)
        boxes.append((sl[1].start + xs.min(), sl[0].start + ys.min(), sl[1].start + xs.max() + 1, sl[0].start + ys.max() + 1))
    return boxes


def in_reading_order(boxes: list[tuple[int, int, int, int]], rows: int) -> list[list[tuple[int, int, int, int]]]:
    """Group boxes into `rows` rows by vertical centre, each row sorted left to right."""
    boxes = sorted(boxes, key=lambda b: (b[1] + b[3]) / 2)
    per_row = len(boxes) // rows
    return [sorted(boxes[r * per_row : (r + 1) * per_row], key=lambda b: b[0]) for r in range(rows)]


# ---------------------------------------------------------------- pixel-grid recovery


def edge_profile(a: np.ndarray, axis: int) -> np.ndarray:
    """How much the picture changes across each boundary between neighbouring columns (or rows)."""
    d = np.abs(np.diff(a, axis=axis)).sum(axis=2)
    return d.sum(axis=1 - axis).astype(np.float64)


def edge_peaks(profile: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Positions and strengths of the clear colour boundaries along one axis."""
    p = np.convolve(profile, [0.25, 0.5, 0.25], mode="same")
    strong = p > 0.12 * p.max()
    is_peak = strong & (p >= np.roll(p, 1)) & (p >= np.roll(p, -1))
    pos = np.nonzero(is_peak)[0]
    # Merge neighbours on a plateau into one boundary.
    keep = [i for n, i in enumerate(pos) if n == 0 or i - pos[n - 1] > 2]
    keep = np.array(keep)
    return keep.astype(np.float64), p[keep]


def fit_axis(pos: np.ndarray, weight: np.ndarray, pitch: float) -> tuple[float, float]:
    """Best offset for this pitch, and the share of edge weight that lands on its grid lines."""
    tol = 0.16 * pitch  # relative, so that a fine grid gets no free matches
    best, best_o = -1.0, 0.0
    for o in np.arange(0, pitch, 0.25):
        miss = np.abs((pos - o + pitch / 2) % pitch - pitch / 2)
        s = float(weight[miss <= tol].sum() / weight.sum())
        if s > best:
            best, best_o = s, float(o)
    return best, best_o


def fit_grid(profiles: list[np.ndarray], lo: float, hi: float) -> tuple[float, list[float]]:
    """Find the size (pitch) and per-axis offset of the squares the picture is made of.

    Every colour boundary of true pixel art lies on a grid line. Half the true pitch explains
    the boundaries just as well, so the answer is the largest pitch that explains nearly all.
    """
    peaks = [edge_peaks(p) for p in profiles]

    def score(pitch: float) -> tuple[float, list[float]]:
        fits = [fit_axis(pos, w, pitch) for pos, w in peaks]
        return float(np.mean([f[0] for f in fits])), [f[1] for f in fits]

    pitches = np.arange(hi, lo, -0.05)
    scored = [(float(q), *score(float(q))) for q in pitches]
    top = max(s for _, s, _ in scored)
    for q, s, _ in scored:
        if s >= max(0.9 * top, 0.75):
            # Refine: among nearby pitches take the one with the smallest total miss.
            def miss(pitch: float) -> float:
                total = 0.0
                for pos, w in peaks:
                    _, o = fit_axis(pos, w, pitch)
                    d = np.abs((pos - o + pitch / 2) % pitch - pitch / 2)
                    total += float((np.minimum(d, pitch / 4) * w).sum() / w.sum())
                return total

            fine = min(np.arange(q - 0.3, q + 0.3, 0.01), key=lambda v: miss(float(v)))
            return float(fine), score(float(fine))[1]
    q, s, offsets = max(scored, key=lambda t: t[1])
    return q, offsets


def recover(a: np.ndarray, lo: float, hi: float, pitch: float | None = None) -> tuple[np.ndarray, float]:
    """Read the sprite in RGBA crop `a` at its true pixel size. Returns (small RGBA, pitch)."""
    profiles = [edge_profile(a, 1), edge_profile(a, 0)]
    if pitch is None:
        pitch, (ox, oy) = fit_grid(profiles, lo, hi)
    else:
        pitch, (ox, oy) = fit_grid(profiles, pitch * 0.985, pitch * 1.015)
    h, w = a.shape[:2]
    # Boundaries sit between source pixels: boundary index b separates pixel b and b + 1.
    xs = np.arange(ox + 1 - pitch * np.ceil((ox + 1) / pitch), w, pitch)
    ys = np.arange(oy + 1 - pitch * np.ceil((oy + 1) / pitch), h, pitch)
    out = np.zeros((len(ys), len(xs), 4), dtype=np.uint8)
    inset = pitch * 0.25
    for j, y in enumerate(ys):
        y0, y1 = int(np.floor(y + inset)), int(np.ceil(y + pitch - inset))
        y0, y1 = max(0, y0), min(h, y1)
        if y1 <= y0:
            continue
        for i, x in enumerate(xs):
            x0, x1 = int(np.floor(x + inset)), int(np.ceil(x + pitch - inset))
            x0, x1 = max(0, x0), min(w, x1)
            if x1 <= x0:
                continue
            cell = a[y0:y1, x0:x1].reshape(-1, 4)
            solid = cell[cell[:, 3] > 0]
            if len(solid) * 2 <= len(cell):
                continue
            out[j, i, :3] = np.median(solid[:, :3], axis=0)
            out[j, i, 3] = 255
    return trim(out), pitch


def shared_pitch(crops: list[np.ndarray], lo: float, hi: float) -> float:
    """Sprites on one sheet are drawn at one scale: fit a single pitch to all of them."""
    profiles = [edge_profile(c, axis) for c in crops for axis in (1, 0)]
    return fit_grid(profiles, lo, hi)[0]


def trim(a: np.ndarray) -> np.ndarray:
    ys, xs = np.nonzero(a[..., 3])
    return a[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]


def reduce_palette(sprites: list[np.ndarray], colours: int) -> list[np.ndarray]:
    """Give a set of sprites one shared palette of at most `colours` colours."""
    pixels = np.concatenate([s[s[..., 3] > 0][:, :3] for s in sprites])
    strip = Image.fromarray(pixels.reshape(1, -1, 3).astype(np.uint8), "RGB")
    pal_img = strip.quantize(colors=colours, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    palette = np.array(pal_img.getpalette()[: colours * 3]).reshape(-1, 3)
    used = np.unique(np.array(pal_img))
    palette = palette[used]
    out = []
    for s in sprites:
        s = s.copy()
        solid = s[..., 3] > 0
        rgb = s[solid][:, :3].astype(np.int32)
        nearest = ((rgb[:, None, :] - palette[None, :, :]) ** 2).sum(axis=2).argmin(axis=1)
        s[solid, :3] = palette[nearest]
        out.append(s)
    return out


def resize_nearest(a: np.ndarray, w: int, h: int) -> np.ndarray:
    return np.array(Image.fromarray(a, "RGBA").resize((w, h), Image.NEAREST))


def shrink_stack(stack: np.ndarray, w: int, h: int) -> np.ndarray:
    """Make sprites smaller the way a pixel artist would, instead of resampling.

    `stack` is (frames, height, width, 4). The lines to delete are spread evenly - one
    from each of as many equal bands as there are lines to lose - and within a band the
    line that carries the least is taken: one whose pixels mostly repeat the line before
    or after it. A pixel that differs from both neighbours (an eye, a one-pixel outline)
    makes its line expensive. The same lines go from every frame, so a walk cycle keeps
    one head shape.
    """
    for axis, want in ((1, h), (2, w)):
        n = stack.shape[axis]
        drop = n - want
        if drop <= 0:
            continue
        lines = np.moveaxis(stack, axis, 0).astype(np.int32)
        from_prev = (lines[1:-1] != lines[:-2]).any(axis=-1)
        from_next = (lines[1:-1] != lines[2:]).any(axis=-1)
        cost = np.full(n, np.inf)
        cost[1:-1] = (4 * (from_prev & from_next) + (from_prev ^ from_next)).sum(axis=(1, 2))
        edges = np.linspace(0, n, drop + 1)
        kill: list[int] = []
        for band in range(drop):
            lo, hi = int(round(edges[band])), int(round(edges[band + 1]))
            mid = (lo + hi - 1) / 2
            ranked = sorted(range(lo, hi), key=lambda i: (cost[i], abs(i - mid)))
            pick = next((i for i in ranked if not kill or i != kill[-1] + 1), ranked[0])
            kill.append(pick)
        stack = np.delete(stack, kill, axis=axis)
    return stack


def shrink(a: np.ndarray, w: int, h: int) -> np.ndarray:
    return shrink_stack(a[None], w, h)[0]


def head_centre(a: np.ndarray) -> float:
    """Column the head is centred on: the middle of the upper half of the sprite."""
    ys, xs = np.nonzero(a[..., 3])
    top = xs[ys < ys.min() + (ys.max() - ys.min() + 1) // 2]
    return float(top.mean()) + 0.5


def on_canvas(a: np.ndarray, w: int, h: int, cx: float | None = None) -> np.ndarray:
    """Place a sprite on a transparent w x h cell: bottom-aligned, centred (or with column cx at the middle)."""
    out = np.zeros((h, w, 4), dtype=np.uint8)
    sh, sw = a.shape[:2]
    x = round(w / 2 - (sw / 2 if cx is None else cx))
    x = min(max(x, 0), w - sw)
    out[h - sh :, x : x + sw] = a
    return out


def sheet(cells: list[list[np.ndarray]]) -> np.ndarray:
    return np.concatenate([np.concatenate(row, axis=1) for row in cells], axis=0)


def save(a: np.ndarray, name: str, cell: tuple[int, int]) -> None:
    path = OUT / f"{name}.png"
    Image.fromarray(a, "RGBA").save(path, optimize=True)
    colours = len(np.unique(a[a[..., 3] > 0][:, :3], axis=0))
    print(f"{path.relative_to(ROOT)}  {a.shape[1]}x{a.shape[0]}  cells {cell[0]}x{cell[1]}  {colours} colours  {path.stat().st_size} B")
    if "--preview" in sys.argv:
        PREVIEW.mkdir(parents=True, exist_ok=True)
        k = 8
        big = np.kron(a, np.ones((k, k, 1), dtype=np.uint8))
        bg = np.zeros_like(big)
        bg[..., :3] = (72, 136, 72)
        bg[..., 3] = 255
        shown = Image.alpha_composite(Image.fromarray(bg, "RGBA"), Image.fromarray(big, "RGBA"))
        shown.convert("RGB").save(PREVIEW / f"{name}.png")


# ----------------------------------------------------------------------------- sprites


def darken(a: np.ndarray, k: float) -> np.ndarray:
    out = a.copy()
    out[..., :3] = (out[..., :3].astype(np.float64) * k).astype(np.uint8)
    return out


# 4 x 4 ordered-dither thresholds, 0..15.
BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]])


# A strong crate's iron, drawn by rule: a bracket on each corner (this is the top-left one,
# from the crate's second pixel in; the others are it mirrored) and a band across the middle.
# R rivet, L light, M mid, E dark edge, . the crate shows.
IRON = {"R": (248, 248, 255), "L": (224, 232, 248), "M": (152, 160, 184), "D": (88, 96, 124), "E": (32, 32, 52)}
IRON_CORNER = ["RLLE", "LMEE", "LE..", "EE.."]
IRON_BAND = ["E", "L", "M", "E"]
IRON_BAND_TOP = 6
IRON_BAND_RIVETS = (3, 12)


def iron_bound(crate: np.ndarray) -> np.ndarray:
    """The strong crate of capture the flag: the crate in a darker wood, bound in iron."""
    out = darken(crate, 0.82)

    def put(y: int, x: int, key: str) -> None:
        if key != ".":
            out[y, x] = (*IRON[key], 255)

    for y, row in enumerate(IRON_CORNER):
        for x, key in enumerate(row):
            for yy, xx in ((1 + y, 1 + x), (1 + y, TILE - 2 - x), (TILE - 2 - y, 1 + x), (TILE - 2 - y, TILE - 2 - x)):
                put(yy, xx, key)
    for k, key in enumerate(IRON_BAND):
        y = IRON_BAND_TOP + k
        for x in range(1, TILE - 1):
            put(y, x, "D" if key in "LM" and x in IRON_BAND_RIVETS else key)
    return out


def tiles_and_bomb() -> None:
    a = load("tiles")
    boxes = in_reading_order(blobs(a[..., 3] > 0, grow=6), rows=1)[0]
    assert len(boxes) == 5, f"expected 5 sprites on the tile sheet, found {len(boxes)}"
    crops = [a[y0:y1, x0:x1] for x0, y0, x1, y1 in boxes]
    # The four tiles are known to be 16 squares across, which pins the pitch down exactly.
    pitch = float(np.mean([(c.shape[0] + c.shape[1]) / 2 for c in crops[:4]])) / TILE
    parts = [recover(c, 6, 30, pitch)[0] for c in crops]
    print(f"  tile sheet: pitch {pitch:.2f} px, sprites {[f'{q.shape[1]}x{q.shape[0]}' for q in parts]}")
    for p in parts[:4]:
        assert abs(p.shape[0] - TILE) <= 2 and abs(p.shape[1] - TILE) <= 2, f"tile came out {p.shape[1]}x{p.shape[0]}"
    floor, wall, pillar, crate = (resize_nearest(p, TILE, TILE) for p in parts[:4])
    floor, wall = reduce_palette([floor], 5)[0], reduce_palette([wall], 6)[0]
    # The model frames each tile. The lawn must repeat without a frame, so paint its rim in
    # the lawn's main colour; the wall keeps mortar on its top and left edge only.
    colours, counts = np.unique(floor.reshape(-1, 4), axis=0, return_counts=True)
    base = colours[counts.argmax()]
    floor[0, :], floor[-1, :], floor[:, 0], floor[:, -1] = base, base, base, base
    wall[-1, :] = wall[-2, :]
    wall[:, -1] = wall[:, -2]
    pillar, crate = reduce_palette([pillar], 7)[0], reduce_palette([crate], 8)[0]

    # The lawn right below a block lies in its shadow. A second lawn tile, the first one
    # turned round, keeps neighbouring tiles from repeating exactly.
    def shaded(tile: np.ndarray) -> np.ndarray:
        out = tile.copy()
        out[:3] = darken(tile[:3], 0.62)
        out[3] = darken(tile[3:4], 0.8)[0]
        return out

    floor_alt = floor[::-1, ::-1].copy()
    shade, shade_alt = shaded(floor), shaded(floor_alt)

    # A burning crate glows hotter and crumbles away.
    burning = []
    for step, (heat, gone) in enumerate([(0.35, 0), (0.6, 3), (0.8, 7), (0.95, 12)]):
        f = crate.astype(np.float64)
        hot = np.array([255, 232, 120]) if step >= 2 else np.array([255, 150, 40])
        f[..., :3] = f[..., :3] * (1 - heat) + hot * heat
        f = f.astype(np.uint8)
        f[BAYER[np.arange(TILE)[:, None] % 4, np.arange(TILE)[None, :] % 4] < gone] = 0
        burning.append(f)
    strong = iron_bound(crate)
    save(sheet([[floor, shade, wall, pillar, crate, *burning, floor_alt, shade_alt, strong]]), "tiles", (TILE, TILE))

    # Bomb: full size, then two slightly smaller frames for the pulse.
    bomb = reduce_palette([parts[4]], 10)[0]
    bh, bw = bomb.shape[:2]
    bomb = shrink(bomb, min(bw, BOMB_CELL[0]), min(bh, BOMB_CELL[1]))
    bh, bw = bomb.shape[:2]
    frames = [bomb, resize_nearest(bomb, bw - 1, bh - 1), resize_nearest(bomb, bw - 2, bh - 2)]
    save(sheet([[on_canvas(f, *BOMB_CELL) for f in frames]]), "bomb", BOMB_CELL)


# The playable characters, one sheet each, in seat order (CHARACTERS in src/render/sprites.ts).
CHARACTERS = ["hero_bear", "hero_duck", "hero_fox", "hero"]


def hero() -> None:
    for name in CHARACTERS:
        character(name)


def character(name: str) -> None:
    a = load(name)
    rows = in_reading_order(blobs(a[..., 3] > 0, grow=10), rows=3)
    assert [len(r) for r in rows] == [3, 3, 3], f"expected a 3 x 3 sheet for {name}, got {[len(r) for r in rows]}"
    crops = [a[y0:y1, x0:x1] for row in rows for x0, y0, x1, y1 in row]
    # A sprite is asked for 12 squares wide on a 1024 px sheet: a square is about 10 px.
    # Below 7 the search can lock on to half a square (it did, for the fox).
    pitch = shared_pitch(crops, 7, 24)
    frames = [recover(c, 7, 24, pitch)[0] for c in crops]
    print(f"  {name}: pitch {pitch:.2f} px, frames {[f'{f.shape[1]}x{f.shape[0]}' for f in frames]}")
    frames = reduce_palette(frames, 14)

    # Console size: at most 28 px tall, so a head on the top row stays clear of the status
    # bar. Only the height is reduced; the width keeps every column, and with it the eyes.
    # Each view's three frames are stacked with their heads lined up and shrunk as one, so
    # the walk cycle does not wobble.
    k = min(1.0, HERO_H / max(f.shape[0] for f in frames))
    views = []
    for v in range(3):
        trio = frames[v * 3 : v * 3 + 3]
        wide = max(f.shape[1] for f in trio) + 6
        tall = max(f.shape[0] for f in trio)
        stack = np.stack([on_canvas(f, wide, tall, head_centre(f)) for f in trio])
        stack = shrink_stack(stack, wide, round(tall * k))
        views.append(stack)
        print(f"  {name} view {v}: {wide}x{tall} -> {stack.shape[2]}x{stack.shape[1]}")
    cells = []
    for stack in views:
        cx = head_centre(stack[1])
        solid = np.nonzero(stack[..., 3].any(axis=0))
        stack = stack[:, solid[0].min() :]  # drop empty rows above the tallest frame
        cells.append([on_canvas(f, HERO_CELL_W, HERO_H, cx) for f in stack])
    save(sheet(cells), name, (HERO_CELL_W, HERO_H))
    flop(name, views)


def together(stack: np.ndarray) -> np.ndarray:
    """Crop a stack of frames to the box that holds all of them, so that they stay lined up."""
    solid = stack[..., 3].any(axis=0)
    ys, xs = np.nonzero(solid)
    return stack[:, ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]


def flop(name: str, views: list[np.ndarray]) -> None:
    """The character flat on its belly after a dive, by rule from its walk cycle.

    Face down, what shows is the back. Head up the screen: the back view as it is. Head
    down the screen: the back view turned upside down. Head to the right: the side view
    tipped over on to its face, a quarter turn (the game mirrors it for the left). A
    quarter turn and a half turn move whole pixels and blur nothing. Each is then made
    flatter (`FLOP_FLAT`), the way the walk cycle was made smaller. The three walk frames
    stay three frames: one foot, both, the other - legs going.
    """

    def flat(stack: np.ndarray) -> np.ndarray:
        stack = together(stack)
        return shrink_stack(stack, stack.shape[2], round(stack.shape[1] * FLOP_FLAT))

    back, side = views[1], views[2]
    up = flat(back)
    down = up[:, ::-1, ::-1]
    right = flat(np.rot90(side, k=-1, axes=(1, 2)))
    for row in (up, right, down):
        assert row.shape[1] <= FLOP_CELL and row.shape[2] <= FLOP_CELL, f"{name} lying down does not fit its cell: {row.shape}"
    print(f"  {name} lying: up and down {up.shape[2]}x{up.shape[1]}, across {right.shape[2]}x{right.shape[1]}")
    cells = [[on_canvas(f, FLOP_CELL, FLOP_CELL) for f in row] for row in (up, right, down)]
    save(sheet(cells), name.replace("hero", "flop"), (FLOP_CELL, FLOP_CELL))


def doomed() -> None:
    """Your character gives up first: each character's sheet with its eyes gone wide.

    Every eye in the front and side views (`EYES`) becomes a 3 x 3 white square with a
    one-pixel pupil in the middle, staring out of the screen; on a white face (`EYE_RIMMED`)
    a dark rim goes round it, where the face is light. The back view stays as it is. Made
    from the finished sheets, so run it after `hero`.
    """
    white, dark = (248, 248, 255, 255), (16, 16, 32, 255)
    ring = [(dx, dy) for dx in range(-2, 3) for dy in range(-2, 3) if max(abs(dx), abs(dy)) == 2 and abs(dx) + abs(dy) < 4]
    for name in CHARACTERS:
        a = np.array(Image.open(OUT / f"{name}.png").convert("RGBA"))
        h = a.shape[0] // 3
        out = a.copy()
        for row, columns in EYES[name].items():
            for col, eyes in enumerate(columns):
                for x, y in eyes:
                    cx, cy = col * HERO_CELL_W + x, row * h + y
                    around = a[cy - 1 : cy + 2, cx - 1 : cx + 2]
                    assert (around[..., 3] > 0).all(), f"{name}: an eye at {(x, y)} in row {row}, column {col} is off the face"
                    if name in EYE_RIMMED:
                        for dx, dy in ring:
                            p = a[cy + dy, cx + dx]
                            if p[3] > 0 and int(p[0]) + int(p[1]) + int(p[2]) > 540:
                                out[cy + dy, cx + dx] = dark
                    out[cy - 1 : cy + 2, cx - 1 : cx + 2] = white
                    out[cy, cx] = dark
        save(out, name.replace("hero", "doomed"), (HERO_CELL_W, h))


def items() -> None:
    a = load("powerups")
    rows = in_reading_order(blobs(a[..., 3] > 0, grow=14), rows=2)
    assert [len(r) for r in rows] == [5, 5], f"expected 2 x 5 icons, got {[len(r) for r in rows]}"
    cells = []
    boxes = rows[0] + rows[1]
    pitch = shared_pitch([a[y0:y1, x0:x1] for x0, y0, x1, y1 in boxes], 6, 30)
    found = {}
    for (x0, y0, x1, y1), name in zip(boxes, RAW_ITEMS):
        if name in ITEM_ORDER:
            found[name] = icon(a[y0:y1, x0:x1], name, pitch)
    for name in LONE_ITEMS:
        lone = load(name)
        x0, y0, x1, y1 = max(blobs(lone[..., 3] > 0, grow=14), key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
        crop = lone[y0:y1, x0:x1]
        found[name] = icon(crop, name, shared_pitch([crop], 6, 30))
    for name in ITEM_ORDER:
        cells.append(item_panel(found[name]))
    save(sheet([cells]), "items", (TILE, TILE))


def icon(crop: np.ndarray, name: str, pitch: float) -> np.ndarray:
    """One pickup's icon at its true size, at most 14 x 14, in a small palette."""
    sprite, _ = recover(crop, 6, 30, pitch)
    h, w = sprite.shape[:2]
    note = ""
    if w > 14 or h > 14:
        k = min(14 / w, 14 / h)
        sprite = shrink(sprite, max(1, round(w * k)), max(1, round(h * k)))
        note = f" -> {sprite.shape[1]}x{sprite.shape[0]}"
    print(f"  {name}: pitch {pitch:.2f} px, {w}x{h}{note}")
    return reduce_palette([sprite], 8)[0]


def item_panel(icon: np.ndarray) -> np.ndarray:
    """A pickup is a cream panel with a dark rim and the icon in the middle."""
    out = np.zeros((TILE, TILE, 4), dtype=np.uint8)
    out[:, :] = (56, 36, 20, 255)
    out[1:-1, 1:-1] = (248, 232, 168, 255)
    out[1, 1:-1] = (255, 250, 220, 255)
    out[-2, 1:-1] = (216, 184, 112, 255)
    for y, x in [(0, 0), (0, -1), (-1, 0), (-1, -1)]:
        out[y, x] = 0
    h, w = icon.shape[:2]
    y0, x0 = (TILE - h) // 2, (TILE - w) // 2
    region = out[y0 : y0 + h, x0 : x0 + w]
    region[icon[..., 3] > 0] = icon[icon[..., 3] > 0]
    return out


def flames() -> None:
    """Blast tiles, drawn by rule: a white-hot core inside yellow, orange and a dark red rim.

    Column = which neighbours the tile connects to (bit 0 up, 1 right, 2 down, 3 left);
    row = thickness level, 0 (thinnest) to 4 (full); the game steps through them over time.
    """
    core, yellow, orange, rim = (255, 255, 224), (255, 224, 64), (248, 120, 24), (168, 32, 16)
    # Half-widths in pixels of (core, yellow, orange) per thickness level, thinnest first.
    stages = [(0.0, 1.0, 2.2), (0.8, 2.0, 3.4), (1.4, 3.0, 4.6), (2.0, 3.9, 5.7), (2.6, 4.7, 6.6)]
    c = (TILE - 1) / 2
    rows = []
    for stage, widths in enumerate(stages):
        row = []
        for mask in range(16):
            arms = [d for d in range(4) if mask & (1 << d)]
            # The skeleton of the shape: from the centre out to each connected edge. A tile
            # at the end of an arm reaches a little past the centre and ends in a round tip.
            segs = []
            for d in arms:
                dx, dy = [(0, -1), (1, 0), (0, 1), (-1, 0)][d]
                tip = 3.0 if len(arms) == 1 else 0.0
                segs.append(((c - dx * tip, c - dy * tip), (c + dx * 9, c + dy * 9)))
            if not segs:
                segs.append(((c, c), (c, c)))
            tile = np.zeros((TILE, TILE, 4), dtype=np.uint8)
            for y in range(TILE):
                for x in range(TILE):
                    dist = min(seg_dist(x, y, s) for s in segs)
                    # A slow ripple along the edges so the blast does not look ruled.
                    ripple = 0.55 * np.sin((x + y) * np.pi / 4 + stage * 1.7)
                    w_core, w_yellow, w_orange = widths
                    if dist <= w_core:
                        tile[y, x] = (*core, 255)
                    elif dist <= w_yellow + ripple * 0.5:
                        tile[y, x] = (*yellow, 255)
                    elif dist <= w_orange + ripple:
                        tile[y, x] = (*orange, 255)
                    elif dist <= w_orange + ripple + 1.0:
                        tile[y, x] = (*rim, 255)
            row.append(tile)
        rows.append(row)
    save(sheet(rows), "flames", (TILE, TILE))


def angel() -> None:
    """Wings and a halo for a knocked-out player, drawn by rule: wings raised, wings lowered.

    Only the wings and the halo are here; the game draws the hero, in the player's colour,
    over each frame, standing with its feet on the bottom edge of the cell.
    """
    outline, white, shade = (24, 24, 48), (248, 248, 255), (168, 196, 248)
    gold, gold_dark = (248, 216, 56), (208, 152, 24)
    w, h = ANGEL_CELL
    # The left wing as an outline in cell pixels, from the shoulder out to the tips of
    # three feathers; the right wing is its mirror image.
    raised = [(18, 22), (15, 17), (10, 13), (5, 11), (2, 13), (5, 16), (3, 19), (7, 20), (6, 23), (10, 23), (11, 26), (18, 27)]
    lowered = [(18, 22), (13, 20), (8, 21), (4, 24), (2, 28), (6, 27), (5, 31), (9, 29), (10, 32), (14, 28), (18, 27)]
    frames = []
    for wing in (raised, lowered):
        feathers = Image.new("L", (w, h), 0)
        draw = ImageDraw.Draw(feathers)
        draw.polygon(wing, fill=255)
        draw.polygon([(w - 1 - x, y) for x, y in wing], fill=255)
        ring = Image.new("L", (w, h), 0)
        ImageDraw.Draw(ring).ellipse((18, 3, 29, 7), outline=255)
        wings = np.array(feathers) > 0
        halo = np.array(ring) > 0
        solid = wings | halo
        rim = ndimage.binary_dilation(solid, structure=np.ones((3, 3))) & ~solid
        cell = np.zeros((h, w, 4), dtype=np.uint8)
        cell[rim] = (*outline, 255)
        cell[wings] = (*white, 255)
        # The under-edge of each feather is in shadow.
        below = np.zeros_like(wings)
        below[:-1] = wings[1:]
        cell[wings & ~below] = (*shade, 255)
        cell[halo] = (*gold, 255)
        cell[halo & (np.arange(h)[:, None] >= 6)] = (*gold_dark, 255)
        frames.append(cell)
    save(sheet([frames]), "angel", ANGEL_CELL)


def stars() -> None:
    """Three stars circling a punched player's head, drawn by rule: two frames, the stars a
    sixth of a turn further round in the second, so that stepping between them spins the ring.

    Each star is five pixels across: five yellow points round a white heart, the lower two
    a deeper yellow.
    """
    white, yellow, orange = (255, 255, 240), (248, 224, 64), (240, 168, 32)
    star = ["..Y..", ".YYY.", "YYWYY", ".YYY.", ".O.O."]
    colours = {"W": white, "Y": yellow, "O": orange}
    w, h = STARS_CELL
    cx, cy, rx, ry = (w - 1) / 2, (h - 1) / 2, 9.0, 2.5
    frames = []
    for turn in (0, 1):
        cell = np.zeros((h, w, 4), dtype=np.uint8)
        # The star furthest back first, so the nearer ones are drawn over it.
        angles = sorted((np.pi / 2 + turn * np.pi / 3 + k * 2 * np.pi / 3) % (2 * np.pi) for k in range(3))
        for a in sorted(angles, key=lambda a: np.sin(a)):
            x0 = round(cx + rx * np.cos(a)) - 2
            y0 = round(cy + ry * np.sin(a)) - 2
            for dy, row in enumerate(star):
                for dx, ch in enumerate(row):
                    if ch != ".":
                        cell[y0 + dy, x0 + dx] = (*colours[ch], 255)
        frames.append(cell)
    save(sheet([frames]), "stars", STARS_CELL)


def held_shield() -> None:
    """The shield a player carries, drawn by rule: the Shield pickup's blue and white star on a
    small heater shield, lit from the top left like the pickup. Its colours are read off the
    pickup's icon in items.png, so the two stay alike.

    E edge, H highlight, L light, M mid, D dark, W the star.
    """
    shape = [
        ".EEEEEEE.",
        "EHLLLLLME",
        "ELLLWLMDE",
        "ELLWWWMDE",
        "ELWWWWWDE",
        "ELLWWWMDE",
        "ELLWMWMDE",
        ".ELMMMDE.",
        "..EMMDE..",
        "...EDE...",
        "....E....",
    ]
    assert (len(shape[0]), len(shape)) == SHIELD_CELL
    icon = np.array(Image.open(OUT / "items.png").convert("RGBA"))[:, ITEM_ORDER.index("shield") * TILE :][:, :TILE]
    # The pickup's blues, darkest to lightest, and its white.
    px = icon[icon[..., 3] > 0][:, :3].astype(int)
    blue = px[(px[:, 2] > 80) & (px[:, 2] > px[:, 0] + 60)]
    blues, counts = np.unique(blue, axis=0, return_counts=True)
    blues = blues[counts >= 5]
    blues = blues[np.argsort(blues.sum(axis=1))]
    white = px[px.min(axis=1) > 220]
    colours = {
        "E": (0, 0, 6),
        "D": tuple(blues[0]),
        "M": tuple(blues[len(blues) // 2]),
        "L": tuple(blues[-2]),
        "H": tuple(blues[-1]),
        "W": tuple(np.unique(white, axis=0)[0]),
    }
    cell = np.zeros((SHIELD_CELL[1], SHIELD_CELL[0], 4), dtype=np.uint8)
    for y, row in enumerate(shape):
        for x, ch in enumerate(row):
            if ch != ".":
                cell[y, x] = (*colours[ch], 255)
    save(cell, "shield", SHIELD_CELL)


def put_pattern(shape: list[str], colours: dict[str, tuple[int, int, int]]) -> np.ndarray:
    """A sprite drawn as rows of letters, one colour each; '.' is see-through."""
    cell = np.zeros((len(shape), len(shape[0]), 4), dtype=np.uint8)
    for y, row in enumerate(shape):
        for x, ch in enumerate(row):
            if ch != ".":
                cell[y, x] = (*colours[ch], 255)
    return cell


def ball() -> None:
    """Slow's iron ball, drawn by rule: round, lit from the top left like everything else.

    E edge, H highlight, L light, M mid, D dark.
    """
    shape = [
        "..EEE..",
        ".EHLME.",
        "EHLMMDE",
        "ELMMMDE",
        "EMMMDDE",
        ".EMDDE.",
        "..EEE..",
    ]
    assert (len(shape[0]), len(shape)) == BALL_CELL
    colours = {"E": (24, 24, 40), "H": (232, 236, 248), "L": (160, 168, 188), "M": (104, 112, 136), "D": (64, 68, 92)}
    save(put_pattern(shape, colours), "ball", BALL_CELL)


def moth() -> None:
    """The moth of No bombs, drawn by rule: seen from above, wings spread, then raised (and
    so seen edge on, narrower); stepping between the two makes it flutter.

    W wing, S a spot on the wing, B body, A antennae.
    """
    spread = [
        ".A.....A.",
        "..A...A..",
        "WWW.B.WWW",
        "WSWWBWWSW",
        ".WWWBWWW.",
        "..WW.WW..",
    ]
    raised = [
        "...A.A...",
        "....B....",
        "..WWBWW..",
        "..WSBSW..",
        "...WBW...",
        "....B....",
    ]
    for shape in (spread, raised):
        assert (len(shape[0]), len(shape)) == MOTH_CELL
    colours = {"W": (236, 220, 180), "S": (150, 118, 80), "B": (92, 68, 44), "A": (60, 44, 30)}
    save(sheet([[put_pattern(spread, colours), put_pattern(raised, colours)]]), "moth", MOTH_CELL)


def cap() -> None:
    """The travelling dunce cap, drawn by rule: a white cone 11 x 14 with a dark D on it and a
    band round the bottom. The band is the hero's poncho magenta, so the game re-dyes it in
    the wearer's colour as it does the poncho. Four frames: upright (its middle on the
    cell's seventh column), then a quarter turn clockwise at a time - whole pixels moved,
    nothing blurred - for when it tumbles off. And a small one, 7 x 8, for the status bar.

    E edge, W white, S the shaded side, D the letter, B band, b the band's shaded end.
    """
    cone = [
        ".....E.....",
        "....EWE....",
        "....EWE....",
        "...EWWSE...",
        "...EWWSE...",
        "..EWWWWSE..",
        "..EWDDWSE..",
        "..EWDWDSE..",
        ".EWWDWDWSE.",
        ".EWWDDWWSE.",
        ".EWWWWWWSE.",
        "EBBBBBBBBbE",
        "EBBBBBBBBbE",
        ".EEEEEEEEE.",
    ]
    small = [
        "...E...",
        "..EWE..",
        "..EWE..",
        ".EWWSE.",
        ".EWDSE.",
        "EWWWWSE",
        "EBBBBbE",
        ".EEEEE.",
    ]
    colours = {
        "E": (24, 24, 40),
        "W": (248, 248, 255),
        "S": (196, 200, 224),
        "D": (40, 44, 72),
        "B": (232, 0, 144),
        "b": (168, 0, 104),
    }
    assert (len(cone[0]), len(cone)) == (11, CAP_CELL[1])
    assert (len(small[0]), len(small)) == CAP_SMALL_CELL
    upright = np.zeros((CAP_CELL[1], CAP_CELL[0], 4), dtype=np.uint8)
    upright[:, 1:12] = put_pattern(cone, colours)
    frames = [np.rot90(upright, k=-turn).copy() for turn in range(4)]
    save(sheet([frames]), "cap", CAP_CELL)
    save(put_pattern(small, colours), "capsmall", CAP_SMALL_CELL)


def cushion() -> None:
    """Stop the music's cushion, drawn by rule as suggestion 100 drew it: a fat pink square
    seen from above and a little in front, a gold button in the middle and a gold tassel at
    each corner, on the bottom 12 rows of a tile. Then its front edge alone, the bottom four
    rows, to be drawn over the feet of whoever sits on it.

    E edge, H highlight, P pink, S shade, F the front, G gold.
    """
    shape = [
        "................",
        "................",
        "................",
        "................",
        "G.EEEEEEEEEEEE.G",
        ".EHHHHHHHHHHHHE.",
        "EHHPPPPPPPPPPPSE",
        "EHPPPPPPPPPPPPSE",
        "EPPPPPPPPPPPPPSE",
        "EPPPPPPGGPPPPPSE",
        "EPPPPPPGGPPPPSSE",
        "EPPPPPPPPPPPPSSE",
        "ESPPPPPPPPPPSSSE",
        ".EFFFFFFFFFFFFE.",
        ".EFFFFFFFFFFFFE.",
        "G.EEEEEEEEEEEE.G",
    ]
    assert (len(shape[0]), len(shape)) == CUSHION_CELL
    colours = {
        "E": (58, 16, 40),
        "H": (255, 216, 236),
        "P": (240, 112, 184),
        "S": (200, 72, 144),
        "F": (160, 48, 112),
        "G": (255, 210, 58),
    }
    whole = put_pattern(shape, colours)
    front = whole.copy()
    front[:12] = 0
    save(sheet([[whole, front]]), "cushion", CUSHION_CELL)


def unlit_bomb() -> None:
    """Powder keg's unlit bomb: bomb.png's three pulse frames in grey - each pixel the grey of
    its own lightness, a little lighter, so the shading stays - with the gold of the spark
    (right of `SPARK_FROM_X` in the cell) gone and the gold shine on the shell pale. Made
    from the finished bomb.png, so run it after `tiles`.
    """
    import colorsys

    a = np.array(Image.open(OUT / "bomb.png").convert("RGBA"))
    out = a.copy()
    for y in range(a.shape[0]):
        for x in range(a.shape[1]):
            r, g, b, alpha = (int(v) for v in a[y, x])
            if alpha == 0:
                continue
            hue, light, sat = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
            if 25 <= hue * 360 <= 60 and sat > 0.5:
                out[y, x] = (0, 0, 0, 0) if x % BOMB_CELL[0] >= SPARK_FROM_X else (208, 208, 216, 255)
                continue
            v = min(255, round(light * 255 * 1.5 + 12))
            out[y, x] = (v, v, min(255, v + 8), 255)
    save(out, "bomb_unlit", BOMB_CELL)


def flag() -> None:
    """The capture-the-flag flag: four frames, the pole in the same place in each."""
    a = load("flag")
    boxes = in_reading_order(blobs(a[..., 3] > 0, grow=10), rows=1)[0]
    assert len(boxes) == 4, f"expected 4 flag frames, found {len(boxes)}"
    crops = [a[y0:y1, x0:x1] for x0, y0, x1, y1 in boxes]
    pitch = shared_pitch(crops, 6, 30)
    frames = reduce_palette([recover(c, 6, 30, pitch)[0] for c in crops], 12)
    print(f"  flag: pitch {pitch:.2f} px, frames {[f'{f.shape[1]}x{f.shape[0]}' for f in frames]}")

    # The foot of the pole is the lowest thing in a frame: line the frames up on it, then
    # make them all smaller as one, so the pole stays put while the cloth moves.
    poles = [round(float(np.nonzero(f[-1, :, 3])[0].mean())) for f in frames]
    left = max(poles)
    wide = left + max(f.shape[1] - p for f, p in zip(frames, poles))
    tall = max(f.shape[0] for f in frames)
    stack = np.zeros((len(frames), tall, wide, 4), dtype=np.uint8)
    for n, (f, p) in enumerate(zip(frames, poles)):
        stack[n, tall - f.shape[0] :, left - p : left - p + f.shape[1]] = f
    k = FLAG_CELL[1] / tall
    stack = shrink_stack(stack, round(wide * k), FLAG_CELL[1])
    pole = round(float(np.nonzero(stack[0, -1, :, 3])[0].mean()))
    print(f"  flag: {wide}x{tall} -> {stack.shape[2]}x{stack.shape[1]}, pole at x={pole}")
    w, h = FLAG_CELL
    cells = []
    for f in stack:
        cell = np.zeros((h, w, 4), dtype=np.uint8)
        x = FLAG_POLE_X - pole
        assert x >= 0 and x + f.shape[1] <= w, "the flag does not fit its cell"
        cell[:, x : x + f.shape[1]] = f
        cells.append(cell)
    save(sheet([cells]), "flag", FLAG_CELL)


def logo() -> None:
    """The title: one picture, read at its own pixel size."""
    a = load("logo")
    ys, xs = np.nonzero(a[..., 3])
    crop = a[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    small, pitch = recover(crop, 6, 30)
    small = reduce_palette([small], 10)[0]
    print(f"  logo: pitch {pitch:.2f} px, {small.shape[1]}x{small.shape[0]}")
    # A title is big: every pixel twice, here, so that the game never has to scale it.
    big = np.kron(small, np.ones((2, 2, 1), dtype=np.uint8))
    save(big, "logo", (big.shape[1], big.shape[0]))


def favicon() -> None:
    """The browser-tab icon: the bomb sprite, fitted to 16 x 16 and doubled."""
    bomb = np.array(Image.open(OUT / "bomb.png").convert("RGBA"))[:, : BOMB_CELL[0]]
    bomb = trim(bomb)
    bomb = shrink(bomb, min(bomb.shape[1], 16), min(bomb.shape[0], 16))
    icon = on_canvas(bomb, 16, 16)
    save(np.kron(icon, np.ones((2, 2, 1), dtype=np.uint8)), "favicon", (32, 32))


def seg_dist(x: float, y: float, seg: tuple[tuple[float, float], tuple[float, float]]) -> float:
    (ax, ay), (bx, by) = seg
    vx, vy = bx - ax, by - ay
    length2 = vx * vx + vy * vy
    t = 0.0 if length2 == 0 else min(1.0, max(0.0, ((x - ax) * vx + (y - ay) * vy) / length2))
    return float(np.hypot(x - (ax + t * vx), y - (ay + t * vy)))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.webp"):
        old.unlink()
    only = [arg for arg in sys.argv[1:] if not arg.startswith("--")]
    steps = {
        "tiles": tiles_and_bomb,
        "unlit": unlit_bomb,
        "hero": hero,
        "doomed": doomed,
        "items": items,
        "flames": flames,
        "angel": angel,
        "stars": stars,
        "shield": held_shield,
        "ball": ball,
        "moth": moth,
        "cap": cap,
        "cushion": cushion,
        "flag": flag,
        "logo": logo,
        "favicon": favicon,
    }
    for name, step in steps.items():
        if not only or name in only:
            step()


if __name__ == "__main__":
    main()
