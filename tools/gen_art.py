# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx"]
# ///
"""Generate the raw art with OpenAI's image API.

    uv run tools/gen_art.py                 # generate everything that is missing
    uv run tools/gen_art.py hero bomb       # only these (still skips existing)
    uv run tools/gen_art.py --force hero    # regenerate

Raw images land in art/raw/<name>.png. `tools/process_art.py` turns them into the
game-ready sprites in src/assets/.

An asset with a "reference" is drawn from another raw image (the image API's edit call):
the other characters are drawn from the raccoon's sheet, so that the layout, the poses
and the style match.
"""

import base64
import concurrent.futures
import os
import pathlib
import sys
import time

import httpx

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "art" / "raw"
MODEL = os.environ.get("IMAGE_MODEL", "gpt-image-2.5-sunburst")

PIXEL = (
    "Authentic early-1990s 16-bit console pixel art, the look of a Super Nintendo game. Hard "
    "square pixels on a strict grid, shown enlarged so every pixel is a big uniform square. "
    "Flat colours only, three-step shading ramps, about twelve colours in total. No "
    "anti-aliasing, no gradients, no blur, no glow, no drop shadow, no text, no watermark."
)
ISOLATED = "Fully transparent background with nothing else in the image."

ASSETS: dict[str, dict] = {
    "hero": {
        "size": "1024x1536",
        "transparent": True,
        "prompt": (
            "Walk-cycle sprite sheet for a top-down 16-bit game: exactly nine separate sprites "
            "of one character, in a tidy grid of three rows and three columns with wide empty "
            "gaps so that none of them touch. Every sprite is tiny and very low resolution: it "
            "is drawn on its own grid of exactly 12 pixels wide by 18 pixels tall, so the "
            "pixels are large and chunky and detail is minimal - each eye is a single pixel. "
            "Row one: front view, walking towards the viewer. Row two: back view, walking away. "
            "Row three: side view, walking to the right. In every row the columns are: left "
            "foot forward, standing still, right foot forward. The character is a chubby chibi "
            "raccoon with a big round head that is half its height: charcoal-grey fur, cream "
            "muzzle, a dark mask band across the eyes, two small ears, small grey feet and a "
            "short striped tail. It wears a vivid pure magenta hood and poncho; nothing else in "
            f"the image is magenta. One-pixel dark outline round each sprite. {PIXEL} {ISOLATED}"
        ),
    },
    "tiles": {
        "size": "1536x1024",
        "transparent": True,
        "prompt": (
            "A sprite sheet of exactly five separate sprites for a top-down 16-bit game, in one "
            "row with wide empty gaps so that none of them touch. Each sprite is drawn on its "
            "own grid of exactly 16 by 16 pixels. From left to right: (1) a square lawn tile: "
            "flat mid-green with only a few small darker-green grass tufts, calm and low "
            "contrast; (2) a square wall tile of dark slate-blue stone bricks in two staggered "
            "courses with darker mortar lines; (3) a square block of light grey carved stone: "
            "top face with a bright bevel along its top and left edges, a darker front face "
            "along the bottom three pixel rows, one-pixel dark outline; (4) a square wooden "
            "crate in warm orange-brown: plank frame, one diagonal brace, a darker front face "
            "along the bottom three pixel rows, one-pixel dark outline; (5) a round indigo-blue "
            "bomb with a bright highlight, a tiny yellow star and a short fuse with a spark, "
            "one-pixel dark outline. The four tiles are complete squares with no transparent "
            f"pixels inside them. {PIXEL} {ISOLATED}"
        ),
    },
    "powerups": {
        "size": "1536x1024",
        "transparent": True,
        "prompt": (
            "A sheet of exactly ten separate pickup icons for a 16-bit game, arranged in a tidy "
            "grid of two rows and five columns with wide empty gaps so that no two icons touch. "
            "Every icon is tiny and very low resolution: it is drawn on its own grid of exactly "
            "12 by 12 pixels, so the pixels are large and chunky and detail is minimal. Each is "
            "one simple bold shape with a one-pixel dark outline that reads at a glance. Row "
            "one, left to right: (1) a round indigo bomb with a short lit fuse; (2) an "
            "orange-and-yellow flame; (3) a red sneaker with a small white wing; (4) a brown "
            "boot; (5) a yellow catcher's mitt. Row two, left to right: (6) a small red remote "
            "control with one button and a short antenna; (7) a grey steel drill bit; (8) a "
            "round blue shield with a white star; (9) a pale blue ghost with two dot eyes; "
            f"(10) a round purple potion bottle with a cork. {PIXEL} {ISOLATED}"
        ),
    },
    # A pickup added after the sheet above was drawn: one icon on its own, in the same style.
    "cuffs": {
        "size": "1024x1024",
        "transparent": True,
        "prompt": (
            "One single pickup icon for a 16-bit game, alone in the middle of the picture. It "
            "is tiny and very low resolution: the whole icon is exactly 13 pixels wide and 10 "
            "pixels tall, each pixel a big square about 40 px across, so detail is minimal. A "
            "pair of handcuffs seen from the front: two thick round rings side by side, each "
            "5 pixels across with a 1-pixel hole, joined in the middle by one short link. "
            "Bright steel grey with one white highlight pixel on each ring. One simple bold "
            f"shape with a one-pixel black outline that reads at a glance. {PIXEL} {ISOLATED}"
        ),
    },
    "flag": {
        "size": "1536x1024",
        "transparent": True,
        "prompt": (
            "A sprite sheet of exactly four separate sprites for a top-down 16-bit game, in one "
            "row with wide empty gaps so that none of them touch: four animation frames of the "
            "same small flag fluttering in the wind. Each sprite is tiny and very low "
            "resolution: it is drawn on its own grid of exactly 16 pixels wide by 22 pixels "
            "tall, so the pixels are large and chunky. The flag is a thin pale wooden pole with "
            "a small round gold knob on top, standing upright on a tiny dark stone foot, with a "
            "swallow-tailed pennant flying from the top of the pole to the right. The pennant is "
            "bright white with one bold hot-pink band along its middle. From frame to frame only "
            "the cloth changes: it ripples, its tail up, level, down, level. The pole is in the "
            f"same place in every frame. One-pixel dark outline round each sprite. {PIXEL} {ISOLATED}"
        ),
    },
    "logo": {
        "size": "1536x1024",
        "transparent": True,
        "prompt": (
            "The title logo of a 16-bit console game: the single word BOOMYARD, spelled "
            "B-O-O-M-Y-A-R-D, eight letters, in one line of fat, chunky, slightly bouncy block "
            "capitals. It is very low resolution pixel art: the whole logo is drawn on a grid "
            "of exactly 112 pixels wide by 28 pixels tall, so the pixels are large and chunky "
            "and each letter is about 12 pixels wide. The letters are warm yellow with an "
            "orange lower half and a two-pixel dark navy outline. The first letter O is a round "
            "indigo-blue bomb with a short fuse and a yellow spark instead of a plain letter. "
            "Nothing else: no subtitle, no characters, no frame, no background shapes. "
            "Flat colours only, about six colours in total. Hard square pixels on a strict "
            "grid, shown enlarged so every pixel is a big uniform square. No anti-aliasing, no "
            f"gradients, no blur, no glow, no drop shadow, no watermark. {ISOLATED}"
        ),
    },
}


def character(looks: str) -> dict:
    """Another playable character: the raccoon's sheet redrawn with a different animal in it."""
    return {
        "size": "1024x1536",
        "transparent": True,
        "reference": "hero",
        "prompt": (
            "This is a walk-cycle sprite sheet for a top-down 16-bit game: nine separate "
            "sprites of one character in a grid of three rows and three columns with wide "
            "empty gaps. Row one: front view, walking towards the viewer. Row two: back view, "
            "walking away. Row three: side view, walking to the right. In every row the "
            "columns are: left foot forward, standing still, right foot forward. Draw a new "
            "sheet with exactly the same layout, the same poses, the same sprite sizes, the "
            "same large chunky pixel grid (each sprite about 12 pixels wide by 18 tall, each "
            "eye a single pixel), the same one-pixel dark outline and the same vivid pure "
            "magenta hood and poncho - but a different character wearing it. The character "
            f"is {looks} Nothing else in the image is magenta, pink or purple. {PIXEL} {ISOLATED}"
        ),
    }


# The other playable characters, drawn from the raccoon's sheet (CHARACTERS in src/render/sprites.ts).
ASSETS["hero_duck"] = character(
    "a chubby chibi duck with a big round head that is half its height: white feathers, a "
    "short flat orange bill, small orange webbed feet and a little white tail. No ears."
)
ASSETS["hero_fox"] = character(
    "a chubby chibi fox with a big round head that is half its height: bright orange fur, a "
    "white muzzle and chest, a pointed snout with a black nose, two tall pointed ears with "
    "black tips poking out of the hood, small black feet and a bushy orange tail with a "
    "white tip."
)
ASSETS["hero_bear"] = character(
    "a chubby chibi bear cub with a big round head that is half its height: warm "
    "chocolate-brown fur, a round light-tan muzzle with a black nose, two small round ears "
    "poking out of the hood, and small brown paws and feet. A tiny stub of a tail."
)


def load_key() -> str:
    key = os.environ.get("OPENAI_API_KEY")
    if key:
        return key
    for line in (ROOT / ".env").read_text().splitlines():
        if line.startswith("OPENAI_API_KEY="):
            return line.split("=", 1)[1].strip().strip("\"'")
    sys.exit("OPENAI_API_KEY not found in environment or .env")


def generate(name: str, spec: dict, key: str, out: pathlib.Path) -> str:
    body = {
        "model": MODEL,
        "prompt": spec["prompt"],
        "size": spec["size"],
        "quality": "high",
        "output_format": "png",
        "n": 1,
    }
    if spec["transparent"]:
        body["background"] = "transparent"
    t0 = time.time()
    headers = {"Authorization": f"Bearer {key}"}
    if "reference" in spec:
        ref = RAW / f"{spec['reference']}.png"
        files = [("image[]", (ref.name, ref.read_bytes(), "image/png"))]
        data = {k: str(v) for k, v in body.items()}
        r = httpx.post("https://api.openai.com/v1/images/edits", headers=headers, data=data, files=files, timeout=600)
    else:
        r = httpx.post("https://api.openai.com/v1/images/generations", headers=headers, json=body, timeout=600)
    if r.status_code != 200:
        return f"{name}: HTTP {r.status_code} {r.text[:600]}"
    out.write_bytes(base64.b64decode(r.json()["data"][0]["b64_json"]))
    return f"{name}: ok ({time.time() - t0:.0f}s) -> {out.relative_to(ROOT)}"


def main() -> None:
    args = sys.argv[1:]
    force = "--force" in args
    names = [a for a in args if not a.startswith("--")] or list(ASSETS)
    unknown = [n for n in names if n not in ASSETS]
    if unknown:
        sys.exit(f"unknown asset(s): {unknown}; known: {list(ASSETS)}")
    suffix = os.environ.get("OUT_SUFFIX", "")
    RAW.mkdir(parents=True, exist_ok=True)
    key = load_key()
    jobs = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for n in names:
            out = RAW / f"{n}{suffix}.png"
            if out.exists() and not force:
                print(f"{n}: exists, skipping")
                continue
            jobs[pool.submit(generate, n, ASSETS[n], key, out)] = n
        for fut in concurrent.futures.as_completed(jobs):
            print(fut.result(), flush=True)


if __name__ == "__main__":
    main()
