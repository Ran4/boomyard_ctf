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
              second floor, second floor in shadow
  bomb.png    16x20: three pulse frames
  flames.png  16x16: rows = blast thickness 0..4, columns = connection mask 0..15
  hero.png    32x28: rows = front, back, side; columns = left foot, standing, right foot
  items.png   16x16: the ten pickups, in POWERUPS order
"""

import pathlib
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "art" / "raw"
OUT = ROOT / "src" / "assets"
PREVIEW = ROOT / "art" / "preview"

TILE = 16
HERO_CELL_W = 32
HERO_H = 28
BOMB_CELL = (16, 20)

# Order of the icons on the generated sheet (two rows of five) = POWERUPS order in config.ts.
ITEM_ORDER = ["bomb", "fire", "speed", "kick", "mitt", "remote", "pierce", "shield", "ghost", "jinx"]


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
    save(sheet([[floor, shade, wall, pillar, crate, *burning, floor_alt, shade_alt]]), "tiles", (TILE, TILE))

    # Bomb: full size, then two slightly smaller frames for the pulse.
    bomb = reduce_palette([parts[4]], 10)[0]
    bh, bw = bomb.shape[:2]
    bomb = shrink(bomb, min(bw, BOMB_CELL[0]), min(bh, BOMB_CELL[1]))
    bh, bw = bomb.shape[:2]
    frames = [bomb, resize_nearest(bomb, bw - 1, bh - 1), resize_nearest(bomb, bw - 2, bh - 2)]
    save(sheet([[on_canvas(f, *BOMB_CELL) for f in frames]]), "bomb", BOMB_CELL)


def hero() -> None:
    a = load("hero")
    rows = in_reading_order(blobs(a[..., 3] > 0, grow=10), rows=3)
    assert [len(r) for r in rows] == [3, 3, 3], f"expected a 3 x 3 hero sheet, got {[len(r) for r in rows]}"
    crops = [a[y0:y1, x0:x1] for row in rows for x0, y0, x1, y1 in row]
    pitch = shared_pitch(crops, 5, 24)
    frames = [recover(c, 5, 24, pitch)[0] for c in crops]
    print(f"  hero: pitch {pitch:.2f} px, frames {[f'{f.shape[1]}x{f.shape[0]}' for f in frames]}")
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
        print(f"  hero view {v}: {wide}x{tall} -> {stack.shape[2]}x{stack.shape[1]}")
    cells = []
    for stack in views:
        cx = head_centre(stack[1])
        solid = np.nonzero(stack[..., 3].any(axis=0))
        stack = stack[:, solid[0].min() :]  # drop empty rows above the tallest frame
        cells.append([on_canvas(f, HERO_CELL_W, HERO_H, cx) for f in stack])
    save(sheet(cells), "hero", (HERO_CELL_W, HERO_H))


def items() -> None:
    a = load("powerups")
    rows = in_reading_order(blobs(a[..., 3] > 0, grow=14), rows=2)
    assert [len(r) for r in rows] == [5, 5], f"expected 2 x 5 icons, got {[len(r) for r in rows]}"
    cells = []
    boxes = rows[0] + rows[1]
    pitch = shared_pitch([a[y0:y1, x0:x1] for x0, y0, x1, y1 in boxes], 6, 30)
    for (x0, y0, x1, y1), name in zip(boxes, ITEM_ORDER):
        sprite, _ = recover(a[y0:y1, x0:x1], 6, 30, pitch)
        h, w = sprite.shape[:2]
        note = ""
        if w > 14 or h > 14:
            k = min(14 / w, 14 / h)
            sprite = shrink(sprite, max(1, round(w * k)), max(1, round(h * k)))
            note = f" -> {sprite.shape[1]}x{sprite.shape[0]}"
        print(f"  {name}: pitch {pitch:.2f} px, {w}x{h}{note}")
        sprite = reduce_palette([sprite], 8)[0]
        cells.append(item_panel(sprite))
    save(sheet([cells]), "items", (TILE, TILE))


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
    steps = {"tiles": tiles_and_bomb, "hero": hero, "items": items, "flames": flames}
    for name, step in steps.items():
        if not only or name in only:
            step()


if __name__ == "__main__":
    main()
