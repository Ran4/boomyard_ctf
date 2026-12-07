/**
 * Every gameplay number lives here, so the feel can be tuned in one place.
 *
 * The simulation runs at a fixed 60 ticks per second and uses integers only:
 * distances are in sub-units, 256 to a tile, so 16 to a screen pixel.
 *
 * "Measured" below means: read frame by frame from the owner's own cartridge dump of the
 * 16-bit game this one is modelled on, running in an emulator (December 2026). Only these
 * mechanics numbers were taken from it. "Mine" means a choice made for this game.
 */

export const TICK_HZ = 60;
export const TILE = 256;
export const HALF = TILE / 2;

/** Arena size in tiles, including the one-tile border wall. Both must be odd. Mine. */
export const COLS = 17;
export const ROWS = 15;

export const TUNING = {
  /**
   * Walking speed in sub-units per tick, no acceleration: 1 px per frame. Mine, at the
   * owner's wish: one step under the measured 1.25 px, which felt too fast to start with.
   * The first speed pickup brings you to the measured walking speed.
   */
  baseSpeed: 16,
  /** Extra speed per speed pickup. Measured: 0.25 px per frame (1.25, 1.5, 1.75). */
  speedPerPickup: 4,
  /**
   * Speed pickups beyond this many do nothing. The top speed is the measured one, 1.75 px
   * per frame; starting a step lower, it takes three pickups to get there instead of two.
   */
  maxSpeedPickups: 3,

  /**
   * Lane snapping, as measured. With T the tile under the player's centre:
   *  - the tile ahead is open: walk on at full speed and, in the same tick, drift across
   *    towards T's centre line at full speed too - a diagonal cut round the corner;
   *  - the tile ahead is blocked: walk on only as far as T's centre, and still drift across
   *    to T's centre line (so pressing into a pillar off-centre lines you up, no more);
   *  - the tile ahead is the outer wall, a crate or a bomb: no drift at all (measured for
   *    all three). Only a pillar lines you up.
   *
   * Two directions held (measured with less certainty): the direction you are facing keeps
   * going until the other one's lane opens from the tile you are in, then that one takes
   * over - "turn at the first opening". This flag is the odd part: while the direction you
   * face is held and completely blocked, the other key is ignored until you let go.
   */
  blockedFacingKeyWins: true,

  /** Ticks from the button press to the first tick of the blast. Measured: 120 (2.0 s). */
  bombFuseTicks: 120,
  /** A bomb caught in a blast goes off this many ticks after that blast began. Measured: 7. */
  chainDelayTicks: 7,
  /** How long a blast is on screen and deadly, at full length from its first tick. Measured: 31. */
  flameTicks: 31,
  /**
   * Ticks from the blast until a crate is gone and its pickup shows. Measured: 44, so the
   * crate outlasts the blast by 13 ticks. It stays solid meanwhile (measured too).
   */
  crateBurnTicks: 44,

  /** Measured: one bomb, and a blast two tiles long each way. */
  startBombs: 1,
  startRange: 2,
  /** Measured: one more bomb per pickup, up to 10 out at once. */
  maxBombs: 10,
  /** Longest blast, in tiles each way. Measured: one more tile per pickup, up to 10. */
  maxRange: 10,

  /**
   * Kick, all measured. Push against a bomb in the next tile - lined up or not - for
   * `kickPushTicks` ticks in a row and on the last of them it starts to slide, at
   * `kickSpeed` (2 px per frame), with its fuse still running. It stops centred on the
   * tile before a wall, crate, bomb, player or lying pickup. The tile it leaves stays
   * taken until it is half-way out, so the kicker cannot follow at once. The fourth
   * button stops a bomb you kicked there and then, on the centre of the tile it is over.
   */
  kickSpeed: 32,
  kickPushTicks: 4,

  /**
   * Mitt, all measured: a punch. The second button sends the bomb in front of you - the
   * one on the tile `punchReach` (13.5 px) ahead of your centre - `punchTiles` tiles the
   * way you face, over whatever is in between, and holds you still for `punchLockTicks`
   * ticks, hit or miss. The flight takes `punchTicks` ticks (by direction: up, right,
   * down, left); the fuse stands still in the air and the bomb cannot be set off.
   * Coming down on a wall, crate, bomb, lying pickup or player it bounces one tile
   * further, as often as it takes, `bounceTicks` a bounce. (On the cartridge it lands at a
   * player's feet, seen in two runs; bouncing on is the owner's choice.) Through the outer
   * wall it comes in on the opposite side.
   */
  punchReach: 216,
  punchTiles: 3,
  punchTicks: [24, 17, 19, 17],
  punchLockTicks: 11,
  bounceTicks: 12,

  /**
   * The Mitt on a player. With no bomb on the tile `punchReach` ahead, a punch finds a
   * player whose centre is on it - rival or team-mate - and knocks them one tile on the way
   * the puncher faces: `punchKnockTicks` ticks at `kickSpeed`, as a kicked bomb goes,
   * along the lane by the rules of walking (a wall, crate, bomb, the flag or the end of a
   * chain stops them in the middle of their own tile). Then they see stars for
   * `punchDazeTicks`. All that time nothing they press counts - not even a jinx that lays
   * bombs - and for `punchProofTicks` from the hit no punch finds them again. A player in a
   * flop is under the punch and is not found. Mine, all of them as suggestion 24 of
   * `features/100_suggestions.html` has them; that team-mates can be punched is the owner's.
   */
  punchKnockTicks: 8,
  punchDazeTicks: 24,
  punchProofTicks: 90,

  /** Shield: the blast that would knock you out uses it up, and nothing hurts you for this long. Mine. */
  shieldTicks: 120,

  /**
   * The flop: a getaway that anybody has, with no pickup. Press the fourth button twice,
   * no more than `flopTapTicks` apart, and you throw yourself forward on your belly the way
   * you face: `flopDiveTicks` ticks at `flopSpeed` (4 px a tick), which is two tiles. It
   * goes along the lane as walking does, so it stops short of a wall, crate, bomb or the
   * flag, and at the end of a chain; it collects what it crosses, and a blast it crosses
   * gets you. Then you lie where you landed for `flopDownTicks`, legs going, and nothing
   * you press does anything: pressing more does not get you up sooner. A dive that comes
   * within `flopTouch` (15 px on both axes) of a player ahead of it ends there, and that
   * player is floored for as long.
   * The owner's: no pickup, the double press, the 48 ticks and no mashing. From suggestion
   * 23 of `features/100_suggestions.html`: two tiles in 8 ticks, and the tackle at 15 px.
   * Mine: how quick the double press has to be (a quarter of a second).
   */
  flopTapTicks: 15,
  flopDiveTicks: 8,
  flopSpeed: 64,
  flopDownTicks: 48,
  flopTouch: 240,

  /**
   * Jinx, measured: a handicap lasts 1022 ticks; the two walking speeds it can force are
   * 0.375 and 4 px per frame; and it is caught by coming within 15 px of a jinxed player
   * on both axes.
   */
  jinxTicks: 1022,
  jinxSlowSpeed: 6,
  jinxFastSpeed: 64,
  jinxTouch: 240,

  /**
   * Jinx football: a blast that reaches a lying jinx stops there as ever, but the jinx does
   * not burn. It jumps `jinxJumpTiles` tiles the way the blast was going, on the flag's
   * path - diagonally for two blasts at right angles, in from the far side over the outer
   * wall, off again if it comes down in a blast still burning - `jinxJumpTicks` in the air.
   * Coming down on a wall, crate, bomb, pickup or the flag it bounces on a tile at a time,
   * `jinxBounceTicks` a bounce; coming down within `jinxTouch` of a player, it is theirs.
   * With the Mitt, a punch sends a lying jinx `punchTiles` tiles, by the punch's rules.
   * Mine, as suggestion 25 of `features/100_suggestions.html` has them.
   */
  jinxJumpTiles: 2,
  jinxJumpTicks: 24,
  jinxBounceTicks: 12,

  /**
   * Cuffs: walk on to them and a chain closes between you and the nearest rival for
   * `cuffTicks` (10 s, mine). Neither of you can step on to a tile more than `cuffReach`
   * tiles from the other's tile on either axis, unless it is no further than the tile you
   * stand on: apart when the chain closes, you can only come closer. In cuff mode a team's
   * players are chained like this for the whole match. `cuffReach` is the length a chain
   * has unless the mutators page says otherwise (4, the owner's number; it was 5 at first).
   */
  cuffTicks: 600,
  cuffReach: 4,
  /**
   * The end of a chain does not stop you dead: walk on against it and you drag the other
   * along, at your walking speed less `chainDragSlow` (0.5 px a tick) while they stand or
   * go some other way, or less `chainTugSlow` (0.75 px) while they pull the other way - and
   * then they drag you back as well, so the faster walker wins the tug. The owner's
   * numbers. Mine: the chain still never gets longer (you wait at the edge of your tile for
   * them to come a tile nearer); a wall, crate or bomb in their lane, or a second chain on
   * either of you, holds you as before; nobody is dragged in a dive, a punch's knock or by
   * one; and the CPUs still take the end of their chain for a wall.
   */
  chainDragSlow: 8,
  chainTugSlow: 12,

  /**
   * A knocked-out player's pickups are scattered over free tiles of the arena, one for
   * each collected. Measured (there they appear over a few frames; here all at once).
   */
  pickupsReturn: true,
  /** A remote bomb whose owner is knocked out goes off by itself this much later. Measured: 148, in one set-up. */
  remoteOrphanTicks: 148,

  /** Ticks at the start of a round before anyone can move. Measured: about 152. */
  roundStartTicks: 152,
  /** Length of the knocked-out animation. Measured: about 118. */
  deathTicks: 118,
  /**
   * Ticks between the deciding knock-out and the end of the round. The owner's wish: just
   * after that player's angel has gone (`deathTicks`), where the measured wait was 256 and
   * left more than two seconds of nothing. A knock-out inside this window still counts
   * (mine; not measured).
   */
  roundEndDelayTicks: 130,

  /** The round clock. Measured: starts at 2:00 and counts once a second. */
  roundSeconds: 120,
  /**
   * The arena closes in, as measured: with this many seconds left "HURRY!" goes up;
   * `closeInDelayTicks` later the first wall block lands, then one every
   * `closeInTicksPerTile`. A block knocks out whoever is under it and removes whatever else
   * is. When the clock reaches 0:00 everyone still standing is knocked out and nobody wins
   * the round. The blocks go on until the very last tile of the arena is filled (about
   * 0:15), unless the round is decided first: at the owner's wish, where the cartridge
   * fills the two outer rings and no more. The order they come in is mine: a spiral from
   * the top-left, clockwise, ring by ring to the middle.
   * That is HURRY: BLOCKS on the join screen; HURRY: MUSIC is below.
   */
  closeInAtSeconds: 60,
  closeInDelayTicks: 256,
  closeInTicksPerTile: 16,

  /**
   * Stop the music: HURRY: MUSIC on the join screen, for battles. Nothing closes in.
   * Between `musicFirstTicks` after "HURRY!" (each tick as likely), and from then on every
   * `musicEveryTicks` (from one stop to the next), the music stops: "SIT!", and cushions
   * drop on free lawn, one fewer than there are players standing - none within `musicNear`
   * tiles' walk of anyone, and each player with one within `musicReach` (as far as the
   * arena allows). `musicSitTicks` later a wall block drops on everyone not sitting on one,
   * and stays; the cushions go and the music comes back. Whoever's centre reaches a cushion
   * first sits on it, and it is solid to everyone else until they step off or are knocked
   * out. A kicked bomb stops on a free cushion and keeps it until it goes off. All as
   * suggestion 100 of `features/100_suggestions.html` has them (mine, then).
   */
  musicFirstTicks: [240, 600] as const,
  musicEveryTicks: [600, 960] as const,
  musicSitTicks: 240,
  musicNear: 3,
  musicReach: 8,

  /**
   * Powder keg, the third mode: a battle in which a bomb is laid unlit. The round goes round
   * and round: `kegBuildTicks` of BUILD, when bombs can be laid (grey, no spark, the fuse
   * standing still, but kicked about as ever); then every bomb on the field is lit in the
   * same tick, with `kegFuseTicks` to go, counted out loud - 3 as they light, 2, 1 - and
   * right after the 1 they all go off together; then `kegRestTicks` after the blast before
   * the next BUILD: 11 s a turn. No bombs are laid but in BUILD. Everyone starts with
   * `kegStartBombs` bombs, the usual blast and the Kick; under the crates the Kick, the Mitt
   * and the remote are one more bomb each instead, so no bomb is ever in the air. "HURRY!"
   * as in a battle. From suggestion 97 of `features/100_suggestions.html`, but the count is
   * the fuse (the owner's wish: there it came before LIGHT!, and a 2 s fuse after it, 14 s a
   * turn). And 6 s of BUILD, so that the seconds to the blast start on 9: the owner's too.
   * The rest is mine, as the suggestion has it.
   */
  kegBuildTicks: 360,
  kegFuseTicks: 180,
  kegRestTicks: 120,
  kegStartBombs: 3,

  /**
   * Capture the flag: the owner's rules. A flag stands on the middle tile, solid like a
   * bomb. A blast that reaches its tile sends it `flagJumpTiles` tiles the way the blast
   * is travelling, `flagJumpTicks` in the air (longer than a blast lasts, so the blast
   * that launched it is over when it comes down); nothing touches it up there. Coming
   * down on a taken tile - wall, crate, bomb, pickup or player - it bounces on a tile at
   * a time, `flagBounceTicks` a bounce; through the outer wall it comes in on the opposite
   * side; out through a team's goal - or coming to rest on a team's corner tile - it is a
   * capture for that team and the round is over.
   * A knocked-out player is back `respawnTicks` later (10 s, the owner's number) on a free
   * tile picked at random within `respawnRadius` tiles of the team's corner, with no
   * pickups. The round clock is `ctfSeconds`; when it has run out nobody comes back, and
   * the last team standing takes the round. The arena does not close in. If that has
   * still not settled it `suddenDeathSeconds` later, everyone left is knocked out and the
   * round is a draw - so that every round ends.
   * The owner's: two tiles, 10 s, the corner tile. Mine: the other numbers, and the draw at
   * the very end.
   */
  ctfSeconds: 120,
  suddenDeathSeconds: 120,
  flagJumpTiles: 2,
  flagJumpTicks: 40,
  flagBounceTicks: 20,
  respawnTicks: 600,
  respawnRadius: 3,

  /** Share of the free tiles that start with a crate on them. Mine. */
  crateFill: 0.8,

  /**
   * Capture the flag only: more pillars, so the arena is not the same every time. A round
   * gets between none and `ctfExtraPillarsMax` of them, each number as likely, on bare lawn
   * (no crate), never within `ctfPillarMargin` rows or columns of the outer wall. They are
   * placed before the strong crates are picked. The owner's numbers. Mine: never on the
   * flag's tile or next to it (with one on either side no blast could ever reach it), never
   * one that would cut a piece of the arena off from the rest, and where there is no room
   * for as many as were thrown, fewer.
   */
  ctfExtraPillarsMax: 10,
  ctfPillarMargin: 2,

  /**
   * Capture the flag only: strong crates, bound in iron, picked at random from the
   * ordinary crates, pickups and all. How many: usually between none and
   * `ctfStrongCratesUsual`, each number as likely as the next; but `ctfStrongCratesRare`
   * rounds in 100 between one more than that and every crate in the arena, again each as
   * likely - so once in a long while every crate is a strong one. One takes
   * `strongCrateBlasts` blasts: each blast but the last knocks the iron off and stops
   * there; after the first it is an ordinary crate.
   * The owner's numbers: 0 to 20, in 5 rounds in 100 21 to all, and two blasts.
   */
  ctfStrongCratesUsual: 20,
  ctfStrongCratesRare: 5,
  strongCrateBlasts: 2,
};

/**
 * How strong the CPU players are: level 1 (easiest) upwards. Level 5 is a place kept for a
 * stronger player still to be written; until then the scale stops at `CPU_LEVELS.length`.
 * All mine.
 */
export interface CpuLevel {
  /** Ticks before it notices a bomb somebody else has laid. */
  notice: number;
  /** Does it work out chain reactions, or take every bomb at its own fuse? */
  chains: boolean;
  /** Does it look for the bomb that leaves a rival nowhere to go? */
  traps: boolean;
  /** Chance in 100, each time it looks, that a rival in reach of a bomb makes it lay one. */
  attack: number;
  /** With nothing to collect or burn: close in on the nearest rival (true) or just wander. */
  stalks: boolean;
  /** Up to this many ticks of standing about after getting where it was going. */
  dawdle: number;
  /** How far off its choice of where to go can be: up to this many hundredths knocked off a score. */
  whim: number;
  /** With the Mitt: does it punch a rival on the tile ahead into a blast that is coming? */
  punchesPlayers: boolean;
}

export const CPU_LEVELS: readonly CpuLevel[] = [
  { notice: 50, chains: false, traps: false, attack: 10, stalks: false, dawdle: 90, whim: 50, punchesPlayers: false },
  { notice: 30, chains: false, traps: false, attack: 35, stalks: true, dawdle: 45, whim: 30, punchesPlayers: false },
  { notice: 12, chains: true, traps: false, attack: 100, stalks: true, dawdle: 10, whim: 10, punchesPlayers: true },
  { notice: 0, chains: true, traps: true, attack: 100, stalks: true, dawdle: 0, whim: 0, punchesPlayers: true },
];

/** The level the join screen starts on. */
export const CPU_LEVEL_DEFAULT = 2;

/** What every CPU player has in common, whatever its level. All mine. */
export const CPU = {
  /** Ticks between looks at the arena when nothing has happened. */
  thinkEvery: 8,
  /** Ticks before reacting to a bomb, a blast or a wall block. */
  reaction: 6,
  /** Ticks kept clear on either side of a blast when timing a walk past it. */
  safety: 8,
  /** Extra ticks of margin demanded of the way out before laying a bomb. */
  bombCaution: 6,
  /** A tile is somewhere to stand only if no wall block lands on it for this long. */
  restTicks: 150,
  /** When a remote bomb will go off is anyone's guess: the CPU assumes this many ticks, for its own and for others'. */
  ownRemoteTicks: 40,
  otherRemoteTicks: 25,
  /** How long a CPU waits before setting off its remote bomb with nobody in reach. */
  remoteWaitTicks: 45,
  /** A remote bomb this old gets set off even if its owner cannot get clear of it: better that than sit there for ever. */
  remoteGiveUpTicks: 900,
  /**
   * From "HURRY!" on every CPU goes looking for a fight: it is in the mood at least this
   * often (chance in 100, each time it looks), and will walk this many tiles to a spot
   * from which a bomb reaches a rival. Otherwise careful players just wait for time up.
   */
  rushAttack: 70,
  rushReach: 4,
  /**
   * Capture the flag: what a bomb is worth for each tile it moves the flag nearer the
   * team's own corner (and costs for each tile further away), and for sending it out
   * through the team's own goal (or costs, through somebody else's).
   */
  flagValue: 20,
  captureValue: 400,
  /**
   * The flop, as a last way out when no walk gets clear in time: the two presses come this
   * many ticks apart (a human's double press, not a machine's), and the dive may pass this
   * close in time to a blast - as close as the tightest walk is cut.
   */
  flopTapGap: 5,
  flopMargin: 2,
  /**
   * The Mitt on a rival (levels with `punchesPlayers`): worth it when the tile the rival
   * would be knocked on to has a blast on it between this many ticks from now - half-way
   * through the knock - and `punchWithin`, while they are still seeing stars or just up.
   */
  punchFrom: 4,
  punchWithin: 40,
  /**
   * Jinx football: what a bomb is worth for sending a lying jinx on to a rival (and costs,
   * for sending it on to the CPU's own team).
   */
  jinxShotValue: 30,
  /** What things are worth when choosing where to go; divided by the distance in tiles plus `nearness`. */
  itemValue: 50,
  crateValue: 12,
  rivalValue: 45,
  nearness: 3,
};

/**
 * Your character gives up first: every `checkEvery` ticks each player standing is checked
 * for whether walking can still get them clear of the blast coming to their tile; found
 * doomed `inARow` checks running, their eyes go wide. Mine, as suggestion 61 of
 * `features/100_suggestions.html` has them.
 */
export const DOOM = {
  checkEvery: 4,
  inARow: 2,
};

/**
 * Fast forward: once every human is out for good and the CPUs fight on, the round runs
 * `speed` times as fast while a human holds a button down. The owner's 3, and the holding.
 * For the first `afterTicks` after the last human went down a held button does not count:
 * that is the bomb button mashed while being knocked out, not a wish to watch less. Mine.
 */
export const FAST_FORWARD = {
  speed: 3,
  afterTicks: 30,
};

/** Number of seats. Each is off, a human or a CPU player. */
export const SEATS = 4;

export const POWERUPS = [
  'bomb', // one more bomb at a time
  'fire', // longer blast
  'speed', // walk faster
  'kick', // kick bombs along the lane
  'mitt', // punch bombs through the air
  'remote', // set bombs off by hand
  'shield', // survive one blast
  'jinx', // random handicap
  'cuffs', // chained to the nearest rival for a while
] as const;

export type PowerupKind = (typeof POWERUPS)[number];

/** How many of each pickup are hidden under the crates each round. Mine. */
export const POWERUP_COUNTS: Record<PowerupKind, number> = {
  bomb: 10,
  fire: 10,
  speed: 6,
  kick: 3,
  mitt: 2,
  remote: 1,
  shield: 2,
  jinx: 3,
  cuffs: 2,
};

/**
 * Random events: the chance, in percent, that a capture-the-flag match with at least one
 * team of two or more turns out to be in cuff mode (the owner's number). Rolled once, as
 * the match starts; switched off with the RANDOM EVENTS mutator on the join screen.
 */
export const CUFF_MODE_PERCENT = 2;

/**
 * The chain's length, in tiles, can be set for a match on the mutators page: from this to
 * this (the owner's numbers). It starts on `TUNING.cuffReach`.
 */
export const CHAIN_LENGTH_MIN = 1;
export const CHAIN_LENGTH_MAX = 8;

/**
 * What a jinx can do to you; one is picked at random, all equally likely. The effects are
 * the measured ones, but for one thing: there, walking too fast comes both with and
 * without laying bombs by itself; here, at the owner's wish, always with.
 */
export const JINXES = [
  'weak', // blast one tile long, and one bomb at a time
  'unseen', // hard to see: drawn only in flickers
  'slow', // walk at a crawl
  'hasty', // walk far too fast, laying a bomb whenever it can
  'dropsy', // lays a bomb whenever it can
  'noBombs', // cannot lay bombs
] as const;

export type JinxKind = (typeof JINXES)[number];

export const JINX_LABELS: Record<JinxKind, string> = {
  weak: 'Weak',
  unseen: 'Unseen',
  slow: 'Slow',
  hasty: 'Hasty',
  dropsy: 'Dropsy',
  noBombs: 'No bombs',
};
