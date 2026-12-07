# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx"]
# ///
"""Generate the sound effects and the music with the ElevenLabs API.

    uv run tools/gen_sound.py                    # generate everything that is missing
    uv run tools/gen_sound.py sfx_bomb sfx_go    # only these (still skips existing)
    uv run tools/gen_sound.py --force sfx_bomb   # regenerate (a new API call)
    uv run tools/gen_sound.py --process          # redo the ffmpeg step from the kept raw files
    uv run tools/gen_sound.py --check            # only measure the game-ready files

The untouched API output is kept in sound/raw/<name>.mp3. ffmpeg then trims the silence in
front, cuts to length, fades the end, levels it and writes the small mono file the build
inlines: src/assets/audio/<name>.mp3. Every run ends with a table of measurements of what it
wrote. They show that a file is not silent, has the right length and level and is not all
bass; they do not show that it sounds right. Listen before trusting a new one.
"""

import concurrent.futures
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import time

import httpx

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "sound" / "raw"
OUT = ROOT / "src" / "assets" / "audio"
API = "https://api.elevenlabs.io"
SFX_MODEL = os.environ.get("SFX_MODEL", "eleven_text_to_sound_v3")
MUSIC_MODEL = os.environ.get("MUSIC_MODEL", "music_v2_5")
RAW_FORMAT = "mp3_44100_128"  # the best the Starter plan gives
RATE = 22050  # game-ready files: mono, this sample rate

# The API takes at most 450 characters of text for an effect, style line included.
SFX_STYLE = (
    "Retro 16-bit console video game sound effect, early 1990s: synthesised, bright, punchy, "
    "cartoonish. A single sound that starts instantly. Dry: no reverb, no echo, no ambience, "
    "no voice."
)
MUSIC_STYLE = (
    "Instrumental only. Original background music for an early-1990s 16-bit console game, as "
    "played by that era's sample-based sound chip: a bright chiptune synth lead with simple "
    "sampled bass and drums. A clear, catchy melody all the way through. Dry, tight mix. The "
    "tempo is strict and steady from the first beat to the last. It is a loop that just keeps "
    "going: no intro, no build-up, no breakdown, no ending, no fade-out."
)

# Settings by kind; a cue may override any of them.
#   peak       level of the finished file, dBFS
#   bitrate    of the finished MP3
#   attack     seconds of fade-in: many raw files begin mid-wave at full level, which clicks
#   fade       seconds of fade-out at the cut
#   influence  how literally an effect follows its prompt, 0 to 1 (the API's default is 0.3)
#   gap        a quieter stretch than -50 dBFS of this many seconds is reported by --check
#   tail       music only: seconds kept after the loop's last bar line, and the whole of the
#              fade-out. The player starts every lap one loop length after the last, at full
#              level, and lets the old lap run out underneath; nothing fades before the line.
KINDS = {
    "sfx": {"peak": -2.0, "bitrate": "48k", "attack": 0.002, "fade": 0.02, "influence": 0.6, "gap": 0.1},
    "music": {"peak": -8.0, "bitrate": "40k", "attack": 0.002, "tail": 0.5, "gap": 0.5},
}
BUDGET = {"sfx": 200_000, "music": 600_000}  # bytes, all files of the kind together

# Every cue. `length` is what the finished file lasts, `ask` what the API is asked for: it
# gives no less than half a second, the sound may begin a few milliseconds in and usually
# ends well before the time asked for, so each is generated longer and cut. Music is asked
# for at a tempo that makes the loop a whole number of bars (bars * 4 * 60 / bpm seconds),
# and for more of it than is kept, so the loop ends on a bar line before whatever ending the
# model writes. Its file is the loop and then the tail; the game has the loop lengths as
# constants, so a change of bpm or bars here is a change there.
CUES: dict[str, dict] = {
    "sfx_bomb": {
        "length": 0.2,
        "ask": 0.5,
        "prompt": "A round bomb set down on the ground: one short, low, soft plop.",
    },
    "sfx_blast": {
        "length": 0.6,
        "ask": 0.8,
        "prompt": (
            "A firework bomb going off: one punchy burst of synthesised noise with a quick "
            "downward pitch drop, sharp attack, fast decay."
        ),
    },
    "sfx_crate": {
        "length": 0.3,
        "ask": 0.5,
        "prompt": "A wooden crate crumbling to bits: one short crunchy burst of noise.",
    },
    "sfx_pickup": {
        "length": 0.3,
        "ask": 0.5,
        "prompt": (
            "Collecting a power-up: a bright, quick rising chime of three fast ascending "
            "square-wave notes."
        ),
    },
    "sfx_jinx": {
        "length": 0.6,
        "ask": 0.8,
        "prompt": (
            "Catching a curse: a sour descending wobble, one detuned synth tone that warbles "
            "as it slides down in pitch."
        ),
    },
    "sfx_shield": {
        "length": 0.4,
        "ask": 0.6,
        "prompt": (
            "A shield soaking up a blast: one bright, high-pitched metallic ting, like a "
            "small bell struck once, with a fast decay."
        ),
    },
    "sfx_kick": {
        "length": 0.2,
        "ask": 0.5,
        "prompt": (
            "Kicking a ball so that it slides away: one short, snappy, mid-pitched synth "
            "blip with a quick upward pitch sweep, like a cartoon kick."
        ),
    },
    "sfx_punch": {
        "length": 0.25,
        "ask": 0.5,
        "prompt": "Punching a ball up into the air: a very quick rising whoosh ending in a pop.",
    },
    "sfx_bounce": {
        "length": 0.15,
        "ask": 0.5,
        "fade": 0.015,
        "prompt": (
            "A rubber ball bouncing once: one very short, springy, mid-pitched boing, a "
            "square-wave tone that bends quickly upward."
        ),
    },
    "sfx_remote": {
        "length": 0.12,
        "ask": 0.5,
        "fade": 0.015,
        "prompt": "Pressing a detonator button: one tiny, very short, high electronic click-beep.",
    },
    "sfx_knockout": {
        "length": 0.8,
        "ask": 1.0,
        "prompt": (
            "A cartoon character knocked out: one comic synth tone sliding steadily down in "
            "pitch, like a falling slide whistle played on a square wave."
        ),
    },
    "sfx_respawn": {
        "length": 0.4,
        "ask": 0.6,
        "prompt": (
            "A character popping back into the game: a quick sparkly pop, a bright upward "
            "shimmer of fast high notes."
        ),
    },
    "sfx_hurry": {
        "length": 1.2,
        "ask": 1.4,
        "fade": 0.03,
        "prompt": (
            "Hurry-up alarm jingle: an urgent two-tone siren, a high and a low square-wave "
            "note alternating quickly four times."
        ),
    },
    "sfx_wall": {
        "length": 0.25,
        "ask": 0.5,
        "prompt": "A heavy stone block dropping onto the ground: one deep, short, solid thud.",
    },
    "sfx_timeup": {
        "length": 1.5,
        "ask": 1.7,
        "fade": 0.03,
        "prompt": (
            "Time-is-up jingle: a short, final-sounding melody of four falling notes on a "
            "square-wave lead, ending on a low note."
        ),
    },
    "sfx_sudden": {
        "length": 1.2,
        "ask": 1.4,
        "fade": 0.03,
        "prompt": (
            "Dramatic sting as sudden death begins: one tense, loud minor-key synth brass "
            "stab over a low drum hit."
        ),
    },
    "sfx_ready": {
        "length": 1.2,
        "ask": 1.4,
        "fade": 0.03,
        "prompt": (
            "A short fanfare before a round starts: four bright rising staccato notes on a "
            "chip-synth trumpet, the last one held, expectant."
        ),
    },
    "sfx_go": {
        "length": 0.3,
        "ask": 0.5,
        "prompt": "Start signal: one single bright, high square-wave beep.",
    },
    "sfx_win": {
        "length": 1.8,
        "ask": 2.0,
        "fade": 0.03,
        "prompt": (
            "Round-won fanfare: a cheerful major-key chiptune fanfare, quick rising notes "
            "ending on a bright held chord."
        ),
    },
    "sfx_draw": {
        "length": 1.0,
        "ask": 1.2,
        "fade": 0.03,
        "prompt": (
            "A neutral, shrugging jingle for a round nobody won: three plain mid-pitched "
            "chip-synth notes, down and back up."
        ),
    },
    "sfx_match": {
        "length": 3.0,
        "ask": 3.2,
        "fade": 0.03,
        "prompt": (
            "Match-won fanfare: a longer triumphant major-key chiptune fanfare with synth "
            "trumpets and a snare roll, a rising melody ending on a big bright chord."
        ),
    },
    "sfx_menu_move": {
        "length": 0.08,
        "ask": 0.5,
        "fade": 0.015,
        "prompt": "Menu cursor: one tiny, very short, soft, high square-wave blip.",
    },
    "sfx_menu_pick": {
        "length": 0.15,
        "ask": 0.5,
        "fade": 0.015,
        "prompt": "Menu choice: two very quick square-wave blips, the second higher than the first.",
    },
    "sfx_menu_start": {
        "length": 0.5,
        "ask": 0.7,
        "prompt": (
            "A game starting: one rising arpeggio of six bright square-wave notes, evenly "
            "spaced, filling half a second."
        ),
    },
    "sfx_flag_jump": {
        "length": 0.4,
        "ask": 0.6,
        "prompt": "A flag flung up into the air: a springy boing running into a short upward whoosh.",
    },
    "sfx_flag_land": {
        "length": 0.2,
        "ask": 0.5,
        "prompt": "A cloth flag landing on grass: one soft low thump with a brief flutter.",
    },
    "sfx_capture": {
        "length": 1.5,
        "ask": 1.7,
        "fade": 0.03,
        "prompt": (
            "Point-scored jingle: a bright, victorious rising major arpeggio of sparkling "
            "chip-synth notes, ending on a high held note."
        ),
    },
    "sfx_cuffs": {
        "length": 0.3,
        "ask": 0.5,
        "prompt": (
            "Handcuffs snapping shut: two quick bright metallic clicks and a short rattle of a "
            "small steel chain."
        ),
    },
    "sfx_clank": {
        "length": 0.2,
        "ask": 0.5,
        "fade": 0.015,
        "prompt": "A steel chain yanked tight: one short, hard, mid-pitched metallic clank.",
    },
    "sfx_unlock": {
        "length": 0.25,
        "ask": 0.5,
        "fade": 0.015,
        "prompt": (
            "A small padlock springing open: one light metallic click followed by a tiny "
            "rising two-note chime."
        ),
    },
    # Stop the music: the record scratch that cuts the tune, the clock that ticks through
    # the silence, and a soft landing on a cushion.
    "sfx_scratch": {
        "length": 0.6,
        "ask": 0.8,
        "fade": 0.03,
        "prompt": (
            "A vinyl record scratch that stops the music dead: one quick, comic, rubbery "
            "back-and-forth scratch, then nothing."
        ),
    },
    "sfx_tick": {
        "length": 0.1,
        "ask": 0.5,
        "fade": 0.015,
        "prompt": "A clock ticking once: one tiny, dry, crisp wooden tick, very short.",
    },
    "sfx_pomf": {
        "length": 0.25,
        "ask": 0.5,
        "prompt": "Sitting down hard on a big soft cushion: one soft, puffy, low pomf of air.",
    },
    # Powder keg: the hiss of every fuse on the field burning at once, the three seconds from
    # their lighting to the blast, and a beep for each of those seconds.
    "sfx_beep": {
        "length": 0.15,
        "ask": 0.5,
        "fade": 0.015,
        "prompt": "Countdown beep: one short, clean, mid-pitched square-wave beep.",
    },
    "sfx_hiss": {
        "length": 3.0,
        "ask": 3.2,
        "fade": 0.1,
        "prompt": (
            "Many firework fuses lit at once and burning down: a steady, crackling, "
            "sparkling hiss that grows a little louder, with no bang at the end."
        ),
    },
    "music_menu": {
        "bpm": 120,
        "bars": 16,  # 32.0 s
        "ask": 44,
        "prompt": (
            "Title-screen tune for a cheerful cartoon game about raccoons in a walled garden: "
            "relaxed, friendly, catchy and hummable. A bouncy square-wave lead melody, plucky "
            "bass, light shuffling drums, soft marimba chords. 120 BPM, 4/4 time, C major."
        ),
    },
    "music_battle": {
        "bpm": 150,
        "bars": 32,  # 51.2 s
        "ask": 62,
        "prompt": (
            "Arena battle tune for the same game: driving, upbeat, energetic and fun, never "
            "dark. A fast, heroic lead melody on a bright synth, pumping octave bass, tight "
            "driving drums with a snappy snare, brassy synth stabs. 150 BPM, 4/4 time, D major."
        ),
    },
}

# Trimming and checking.
# Mono at the game's rate. rematrix_maxval makes the downmix (L+R)/2; without it ffmpeg
# mixes float audio 3 dB hotter than it measures it.
PREP = f"aresample=rematrix_maxval=1.0,aformat=sample_rates={RATE}:channel_layouts=mono"
ONSET_DB = -36  # the sound starts where it first comes within this of its peak
KEEP_BEFORE = 0.002  # seconds left in front of that point
SILENT_DB = -60  # a file whose peak is below this is silent
QUIET_DB = -50  # --check: a stretch below this is quiet
BASS_ONLY_DB = -10  # --check: an effect that loses more than this above 300 Hz is all bass


def cue(name: str) -> dict:
    kind = name.split("_", 1)[0]
    spec = {"kind": kind, **KINDS[kind], **CUES[name]}
    if kind == "music":
        spec["fade"] = spec["tail"]
        spec["length"] = spec["bars"] * 4 * 60 / spec["bpm"] + spec["tail"]
        spec["prompt"] = f"{spec['prompt']} {MUSIC_STYLE}"
    else:
        spec["prompt"] = f"{spec['prompt']} {SFX_STYLE}"
    return spec


def load_key() -> str:
    key = os.environ.get("ELEVENLABS_API_KEY")
    if key:
        return key
    env = ROOT / ".env"
    for line in env.read_text().splitlines() if env.exists() else []:
        if line.startswith("ELEVENLABS_API_KEY="):
            return line.split("=", 1)[1].strip().strip("\"'")
    sys.exit("ELEVENLABS_API_KEY not found in environment or .env")


def fetch(name: str, spec: dict, key: str) -> tuple[bool, str]:
    """One API call; the answer goes to sound/raw untouched. Returns success and a log line."""
    if spec["kind"] == "music":
        url = f"{API}/v1/music"
        body = {
            "prompt": spec["prompt"],
            "music_length_ms": round(spec["ask"] * 1000),
            "model_id": MUSIC_MODEL,
            "force_instrumental": True,
        }
    else:
        url = f"{API}/v1/sound-generation"
        body = {
            "text": spec["prompt"],
            "duration_seconds": spec["ask"],
            "prompt_influence": spec["influence"],
            "model_id": SFX_MODEL,
        }
    t0 = time.time()
    for attempt in range(4):
        r = httpx.post(
            url,
            params={"output_format": RAW_FORMAT},
            headers={"xi-api-key": key},
            json=body,
            timeout=600,
        )
        if r.status_code not in (429, 500, 502, 503):
            break
        time.sleep(5 * (attempt + 1))
    if r.status_code != 200:
        return False, f"{name}: HTTP {r.status_code} {r.text[:600]}"
    raw = RAW / f"{name}.mp3"
    raw.write_bytes(r.content)
    cost = r.headers.get("character-cost", "?")
    return True, f"{name}: ok ({time.time() - t0:.0f}s, {cost} credits) -> {raw.relative_to(ROOT)}"


def ffmpeg(*args: object) -> str:
    cmd = ["ffmpeg", "-hide_banner", "-nostats", "-y", *map(str, args)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr[-800:])
    return r.stderr


def seconds(path: pathlib.Path) -> float:
    cmd = ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)]
    return float(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)


def levels(path: pathlib.Path, chain: str = "") -> tuple[float, float, int]:
    """Peak dBFS, mean dBFS and sample count of the file after `chain`."""
    log = ffmpeg("-i", path, "-af", f"{chain}volumedetect", "-f", "null", "-")
    found = [re.search(rf"{k}: (-?[\d.]+)", log) for k in ("max_volume", "mean_volume", "n_samples")]
    if not all(found):
        return -91.0, -91.0, 0
    return float(found[0][1]), float(found[1][1]), int(found[2][1])


def quiet(path: pathlib.Path, below_db: float, at_least: float) -> list[tuple[float, float]]:
    """(start, end) of every stretch that stays below `below_db` for `at_least` seconds."""
    log = ffmpeg("-i", path, "-af", f"silencedetect=noise={below_db:.1f}dB:d={at_least}", "-f", "null", "-")
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", log)]
    ends = [float(x) for x in re.findall(r"silence_end: (-?[\d.]+)", log)]
    return list(zip(starts, ends))


def process(name: str, spec: dict) -> str:
    """sound/raw/<name>.mp3 -> src/assets/audio/<name>.mp3. Returns a line for the log."""
    raw, out = RAW / f"{name}.mp3", OUT / f"{name}.mp3"
    length, fade, target = spec["length"], spec["fade"], spec["peak"]
    with tempfile.TemporaryDirectory() as tmp:
        mono, trimmed = pathlib.Path(tmp) / "mono.wav", pathlib.Path(tmp) / "trimmed.wav"
        ffmpeg("-i", raw, "-af", PREP, "-c:a", "pcm_f32le", mono)
        raw_peak = levels(mono)[0]
        if raw_peak < SILENT_DB:
            return f"{name}: the raw file is silent, nothing written"
        # Drop everything in front of the onset.
        ffmpeg(
            "-i", mono,
            "-af",
            f"silenceremove=start_periods=1:start_threshold={raw_peak + ONSET_DB:.1f}dB:"
            f"start_silence={KEEP_BEFORE}:detection=peak",
            "-c:a", "pcm_f32le", trimmed,
        )  # fmt: skip
        have = seconds(trimmed)
        end = min(length, have)
        cut = (
            f"atrim=end={end:.4f},afade=t=in:d={spec['attack']},"
            f"afade=t=out:st={end - fade:.4f}:d={fade}"
        )
        gain = target - levels(trimmed, f"{cut},")[0]
        # The encoder moves the peak a little; measure the result and correct it.
        for _ in range(3):
            ffmpeg(
                "-i", trimmed,
                "-af", f"{cut},volume={gain:.2f}dB",
                "-c:a", "libmp3lame", "-b:a", spec["bitrate"],
                "-map_metadata", "-1", "-id3v2_version", "0", out,
            )  # fmt: skip
            miss = target - levels(out)[0]
            if abs(miss) < 0.25:
                break
            gain += miss
    short = f", only {have:.2f}s of sound in the raw file" if have < length - 0.005 else ""
    return f"{name}: processed -> {out.relative_to(ROOT)}{short}"


def check(names: list[str]) -> bool:
    """Measure the game-ready files and print the table. False if one of them looks wrong."""
    print(
        f"\n{'file':<19}{'s':>7}{'ffprobe':>9}{'bytes':>8}{'peak':>7}{'mean':>7}{'>300Hz':>8}"
        f"{'lead ms':>9}  quiet stretches"
    )
    total = {kind: 0 for kind in KINDS}
    good = True
    for name in names:
        spec, out = cue(name), OUT / f"{name}.mp3"
        if not out.exists():
            print(f"{name:<19}missing")
            good = False
            continue
        peak, mean, samples = levels(out)
        lasts = samples / RATE
        total[spec["kind"]] += out.stat().st_size
        # How much of the level is left without the bass, which small speakers do not play.
        treble = levels(out, "highpass=f=300,")[1] - mean
        # How long until the sound is within 30 dB of its peak.
        lead = next((e for s, e in quiet(out, peak - 30, 0.001) if s <= 0.001), 0.0)
        gaps = quiet(out, QUIET_DB, spec["gap"])
        wrong = []
        if peak < SILENT_DB:
            wrong.append("SILENT")
        if treble < BASS_ONLY_DB and spec["kind"] == "sfx":
            wrong.append("ALL BASS")
        if abs(lasts - spec["length"]) > 0.03:
            wrong.append(f"LENGTH (wanted {spec['length']:g})")
        if lead > 0.012:
            wrong.append("LATE START")
        if sum(e - s for s, e in gaps) > 0.4 * lasts:
            wrong.append("MOSTLY QUIET")
        good = good and not wrong
        notes = " ".join(f"{s:.2f}-{e:.2f}" for s, e in gaps) or "-"
        print(
            f"{name:<19}{lasts:>7.3f}{seconds(out):>9.3f}{out.stat().st_size:>8}{peak:>7.1f}"
            f"{mean:>7.1f}{treble:>8.1f}{lead * 1000:>9.1f}  {notes}"
            f"{'  <- ' + ', '.join(wrong) if wrong else ''}"
        )
    for kind, size in total.items():
        if size:
            over = "" if size <= BUDGET[kind] else "  <- OVER"
            print(f"{kind} total: {size} bytes of the {BUDGET[kind]} allowed in a full set{over}")
            good = good and not over
    return good


def main() -> None:
    args = sys.argv[1:]
    flags = {a for a in args if a.startswith("--")}
    if flags - {"--force", "--process", "--check"}:
        sys.exit(f"unknown option(s): {sorted(flags - {'--force', '--process', '--check'})}")
    names = [a for a in args if not a.startswith("--")] or list(CUES)
    unknown = [n for n in names if n not in CUES]
    if unknown:
        sys.exit(f"unknown cue(s): {unknown}; known: {list(CUES)}")
    if "--check" in flags:
        sys.exit(0 if check(names) else 1)
    RAW.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)

    todo = []  # cues whose game-ready file is to be (re)made
    jobs = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        key = None
        for n in names:
            have_raw = (RAW / f"{n}.mp3").exists()
            if "--process" in flags:
                if have_raw:
                    todo.append(n)
                else:
                    print(f"{n}: no raw file, skipping")
            elif have_raw and "--force" not in flags:
                if (OUT / f"{n}.mp3").exists():
                    print(f"{n}: exists, skipping")
                else:
                    todo.append(n)
            else:
                key = key or load_key()
                jobs[pool.submit(fetch, n, cue(n), key)] = n
        for fut in concurrent.futures.as_completed(jobs):
            ok, line = fut.result()
            print(line, flush=True)
            if ok:
                todo.append(jobs[fut])
    todo.sort(key=list(CUES).index)
    for n in todo:
        print(process(n, cue(n)), flush=True)
    if todo and not check(todo):
        sys.exit(1)


if __name__ == "__main__":
    main()
