# Boomyard

An original grid-bomber arena game in 16-bit console style: a bear cub, a duck, a fox and a
raccoon in ponchos lay firework bombs in a walled garden. Two to four players share one
screen, on keyboards and gamepads, and any empty seat can be a CPU player. Three modes:
**battle**, last one standing (or last team standing); **capture the flag**, in teams; and
**powder keg**, a battle in which every bomb is laid unlit and they all go off together.

The whole game is one self-contained HTML file of about 0.8 MB: no installing, no network.

<table>
  <tr>
    <td><img src="docs/readme/title.png" width="512" alt="The title screen: the BOOMYARD logo over the garden, a red bear cub, a blue duck, a yellow fox and a green raccoon with bombs between them."></td>
    <td><img src="docs/readme/battle.png" width="512" alt="Four CPU players in a battle: bombs laid, a blast burning, crates everywhere."></td>
  </tr>
  <tr>
    <td><img src="docs/readme/flag-start.png" width="512" alt="Capture the flag at the start: two teams in opposite corners by gates in their team colours, the flag in the middle, iron-bound crates and extra pillars about the arena."></td>
    <td><img src="docs/readme/flag-jump.png" width="512" alt="A blast has reached the flag, which is in the air on its way two tiles on."></td>
  </tr>
</table>

## Playing

```
make build      # writes out/index.html
```

Open `out/index.html` in a browser. Press any key on the title screen, pick who sits where
on the join screen, and start.

| Player | Move | Bomb | Mitt (punch) | Remote | Stop a kick |
|---|---|---|---|---|---|
| One | arrow keys | Z | X | C | V |
| Two | I J K L | Q | W | E | R |
| Three, four | gamepad | first button | second | third | fourth |

Press the fourth button twice in quick succession for **the flop**: you throw yourself two
tiles forward on your belly, then lie there for most of a second with your legs going. It
gets you clear of a blast, or flat on your face at its very tip. Dive into somebody and you
both go down.

With the **Mitt**, the second button punches the bomb in front of you three tiles on. With
no bomb there, it punches whoever stands there instead - a team-mate too - one tile on,
where they see stars for half a second, unable to do a thing. Time it so that tile is about
to burn.

A blast does not burn a jinx lying about: it sends it two tiles on, and whoever it comes
down on catches it. **Jinx football.** (The Mitt punches a lying jinx, too.)

A **shield** is carried in plain sight, and a blast stops at whoever holds one: anybody
queueing behind them is safe - until they step aside just before the bang.

When walking can no longer get you clear of a blast, your character knows first: its
**eyes go wide** while you are still steering. Kick, punch or flop your way out after all
and they are as ever again.

Each **jinx** shows: Slow drags an iron ball on a chain, Hasty runs with speed lines,
bombs fall out of a Dropsy poncho, Weak's bombs stay small, and with No bombs the bomb
button lets a moth out.

Knock yourself out (or a team-mate) with your own blast and you wear the match's one
**dunce cap**, into the next round, until somebody else blunders, your blast gets a rival,
or you take a round.

<kbd>M</kbd> mutes. The join screen comes back as you left it, and so does mute: the
browser keeps them (in localStorage).

### Battle

Burn crates to find pickups - more bombs, a longer blast, speed, kick, the mitt, the remote,
a shield, the jinx, which you would rather not have, and the cuffs, which chain you to the
nearest rival for ten seconds. Knock the others out; the last one standing takes the round.
With teams chosen on the join screen it is a team battle. With a minute left "HURRY!": the
arena closes in with wall blocks, ring by ring, until the last tile is filled. Or, with
HURRY: MUSIC on the join screen, **stop the music**: every so often the music stops and
cushions drop, one too few, and four seconds later a wall block lands on everyone not
sitting on one.

### Powder keg

A battle in turns of 12 seconds: seven of BUILD, when bombs are laid grey and unlit and can
be kicked about; then every fuse on the field is lit in the same tick and counted out loud -
3, 2, 1 - and right after the 1 the lot goes off. Two seconds' rest, and BUILD again. Everyone starts with three bombs and the Kick; under the crates there
are more bombs instead of kicks, mitts and remotes.

### Mutators

The join screen's MUTATORS page switches rules on for a whole match. **Cuff mode** chains
each team's players together. **Chain length** says how many tiles apart a chain allows,
from 1 to 8 (4 to begin with), in cuff mode and for the cuffs pickup. **Random events** (on to
begin with) can surprise you: two capture-the-flag matches in a hundred with a team of two
turn out to be in cuff mode. **Dunce cap** (on to begin with) is the travelling dunce cap.

### Capture the flag

A flag stands in the middle of the arena. A blast that reaches it sends it two tiles the way
the blast was going. Send it out through your team's gate, or have it come to rest on your
corner tile, and the round is yours. Knocked out, you are back ten seconds later, with
nothing. Every round the arena is a little different: up to ten extra pillars, and some
crates bound in iron that take two blasts - usually up to 20 of them, once in a while every
single crate.

### Address options

Add these to the page's address to skip the menus:

| Option | Meaning |
|---|---|
| `?seats=hcco` | who sits where: `h` human, `c` CPU, `o` off |
| `&rounds=2` | rounds (or captures) to win the match |
| `&level=4` | CPU level, 1 to 4 |
| `&mode=ctf&teams=0101` | capture the flag, and who is with whom |
| `&mode=keg` | powder keg |
| `&hurry=music` | stop the music, instead of the closing arena |
| `&cuffs=1` | cuff mode |
| `&event=cuffs` / `&events=0` | the cuff mode random event for certain / no random events |
| `&cap=0` | no dunce cap |
| `?seed=7` | a fixed arena |

## How it is made

- **TypeScript**, built into one HTML file with every sprite and sound inlined.
- **The simulation** (`src/sim/`) is pure and deterministic: integers only, 60 ticks a
  second, seeded. Rendering, input, sound and the CPU players only read it, and a CPU player
  presses the same buttons a human does.
- **The feel** - walking speed, lane snapping, fuses, blast lengths, kicks and punches - is
  measured frame by frame from the 16-bit game it is modelled on. Only those numbers were
  taken; the name, characters, art, arena and sound are this game's own.
- **The art** is drawn by an image model as large "pixel art" and turned into real 16 x 16
  sprites by `tools/process_art.py`; the sound and music are generated with ElevenLabs by
  `tools/gen_sound.py`.

`docs/gdd.html` is the design document: every rule, with drawings and screenshots.
`PLAN.md` has the order of work and where it stands.

## Development

```
make build   out/index.html, everything inlined
make run     hot-reloading dev server on port 47816, opens Firefox
make test    simulation, CPU, menu and match tests (node), a few hundred CPU rounds included
make soak    5000 CPU-against-CPU rounds (about two minutes)
make check   type-check
make smoke   plays the built page in headless Chrome, screenshots to out/shots/
make art     generate missing raw art, then slice it into sprite sheets
make sound   generate missing sound effects and music
```

Node 24 or later runs the TypeScript tests directly. `make smoke` drives Google Chrome
(`CHROME=/path/to/browser` for another). The art and sound tools run with
[uv](https://docs.astral.sh/uv/) and need `OPENAI_API_KEY` and `ELEVENLABS_API_KEY` in `.env`.
