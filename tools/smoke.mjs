// Plays the built page in headless Chrome: title, then a two-player match set up on the
// join screen and played for three rounds with player one's keys (bombs, pickups, remote,
// kick, mitt, the flop); then the page opened again, to see that the join screen and sound off are
// remembered; then four CPU players, the arena closing in and the clock running out; then
// capture the flag: a jump, a knock-out and return, sudden death, a capture; then cuff mode
// as a random event; further on, the blocks going on to the last tile, stop the music and
// powder keg; and fast forward (a button held once the last human is out).
// Saves screenshots to out/shots/ and exits non-zero if anything is off.
//
//   make smoke            (CHROME=/path/to/chrome to pick another browser)

import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'out', 'shots');
await mkdir(shots, { recursive: true });
for (const old of await readdir(shots)) await rm(path.join(shots, old));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--mute-audio'],
  defaultViewport: { width: 1600, height: 1000 },
});

const problems = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`);
  if (!ok) problems.push(what);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pageUrl = (query) => `${pathToFileURL(path.join(root, 'out', 'index.html'))}?${query}`;

try {
  const page = await browser.newPage();
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
  });

  // The canvas is called "game" as well, and a page answers to an element's name: wait
  // for the game's own object, which is there once everything has loaded.
  const open = async (query) => {
    await page.goto(pageUrl(query));
    await page.waitForFunction(() => typeof window.game?.screen === 'string', { timeout: 15000 });
  };
  await open('seed=7');

  let shotNo = 0;
  const shot = (name) => page.screenshot({ path: path.join(shots, `${String(++shotNo).padStart(2, '0')}-${name}.png`) });
  const press = async (...keys) => {
    for (const key of keys) {
      await page.keyboard.press(key);
      await sleep(40);
    }
  };
  const menu = () => page.evaluate(() => ({ screen: window.game.screen, ...window.game.menu }));
  const state = () =>
    page.evaluate(() => {
      const g = window.game;
      const w = g.world;
      const p = w.players[0];
      return {
        screen: g.screen,
        tick: w.tick,
        phase: w.phase,
        winner: w.result ? w.result.winner : undefined,
        wins: g.match.wins,
        champion: g.match.champion,
        seats: w.players.map((q) => q.id),
        tx: Math.floor(p.x / 256),
        ty: Math.floor(p.y / 256),
        x: p.x,
        down: p.downTicks,
        alive: p.alive,
        maxBombs: p.maxBombs,
        range: p.range,
        pickups: p.pickups,
        bombs: w.bombs.map((b) => ({ tx: b.tx, ty: b.ty, state: b.state, remote: b.remote, slide: b.slide })),
        flames: w.flameTtl.reduce((n, t) => n + (t > 0 ? 1 : 0), 0),
        crates: w.tiles.reduce((n, t) => n + (t === 2 ? 1 : 0), 0),
      };
    });
  const until = (predicate, arg, timeout = 5000) => page.waitForFunction(predicate, { timeout, polling: 'raf' }, arg);
  const holdUntil = async (key, predicate, arg) => {
    await page.keyboard.down(key);
    await until(predicate, arg);
    await page.keyboard.up(key);
  };
  const atTile = ([tx, ty]) => {
    const p = window.game.world.players[0];
    return p.x === tx * 256 + 128 && p.y === ty * 256 + 128;
  };
  // Walking only stops dead centre when something blocks the way; otherwise ask for the tile.
  const inTile = ([tx, ty]) => {
    const p = window.game.world.players[0];
    return Math.floor(p.x / 256) === tx && Math.floor(p.y / 256) === ty;
  };
  const started = () => until(() => window.game.world.tick > 152);
  const bombCount = (n) => until((want) => window.game.world.bombs.length === want, n, 1500).then(() => true, () => false);
  const roundOver = () => until(() => window.game.world.phase === 'over', undefined, 12000);
  /** A blast under everyone but player one. */
  const knockOutRivals = () =>
    page.evaluate(() => {
      const w = window.game.world;
      for (const p of w.players.slice(1)) w.flameTtl[Math.floor(p.y / 256) * 17 + Math.floor(p.x / 256)] = 3;
    });

  // ------------------------------------------------------------ title, join screen
  await sleep(400);
  await shot('title');
  check((await menu()).screen === 'title', 'starts on the title screen');
  await press('KeyZ');
  await sleep(300);
  await shot('menu');
  const first = await menu();
  check(first.screen === 'menu', 'any key goes on to the join screen');
  // That key press also allowed sound: every effect and both tunes should decode.
  const sounds = await until(() => window.game.sounds[0] === window.game.sounds[1], undefined, 8000).then(
    () => page.evaluate(() => window.game.sounds),
    () => page.evaluate(() => window.game.sounds),
  );
  check(sounds[0] === sounds[1] && sounds[1] === 37, `all ${sounds[1]} sounds decoded (${sounds[0]})`);
  check(first.cursor === 10 && first.seats.join() === 'human,cpu,cpu,cpu', 'cursor on START; one player and three CPUs to begin with');
  check(first.cpuLevel === 2 && first.mode === 'battle', 'CPU level 2 and a battle to begin with');

  await press('ArrowDown');
  check((await menu()).cursor === 0, 'down from the last row wraps to the first');
  await press('ArrowLeft', 'ArrowLeft', 'ArrowLeft');
  check((await menu()).seats[0] === 'off', 'left stops at OFF: no wrapping round');
  await press('ArrowRight', 'ArrowRight', 'ArrowRight');
  check((await menu()).seats[0] === 'cpu', 'right stops at CPU');
  await press('ArrowLeft');
  await press('ArrowUp');
  check((await menu()).cursor === 10, 'up from the first row wraps to the last');
  // The second keyboard set moves the same cursor.
  await press('KeyK', 'KeyK', 'KeyJ');
  const second = await menu();
  check(second.cursor === 1 && second.seats[1] === 'human', 'the second key set (I J K L) moves the same cursor');
  await press('ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowDown', 'ArrowLeft', 'ArrowLeft');
  // Mode: capture the flag brings the teams row with it.
  await press('ArrowDown', 'ArrowRight', 'ArrowDown');
  const flagMenu = await menu();
  check(flagMenu.mode === 'ctf' && flagMenu.cursor === 5, 'capture the flag has a teams row');
  await press('ArrowRight', 'ArrowRight');
  await sleep(100);
  await shot('menu-flag');
  await press('ArrowUp', 'ArrowLeft', 'ArrowDown');
  check((await menu()).cursor === 5, 'a battle has the teams row too: a team battle');
  await press('ArrowLeft', 'ArrowLeft', 'ArrowDown');
  const hurryRow = await menu();
  check(hurryRow.teams === 0 && hurryRow.cursor === 6 && hurryRow.hurry === 'blocks', 'back to everyone alone; under it HURRY, on blocks');
  await press('ArrowRight', 'ArrowRight');
  check((await menu()).hurry === 'music', 'right: stop the music, and no further');
  await sleep(100);
  await shot('menu-hurry-music');
  await press('ArrowLeft', 'ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowRight');
  const kegMenu = await menu();
  check(kegMenu.mode === 'keg' && kegMenu.hurry === 'blocks', 'mode: powder keg, at the far end');
  await sleep(100);
  await shot('menu-keg');
  await press('ArrowLeft', 'ArrowLeft', 'ArrowDown', 'ArrowDown', 'ArrowDown');
  await press('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight');
  check((await menu()).cpuLevel === 4, 'the CPU level goes up to 4 and stops there');
  await press('ArrowLeft', 'ArrowDown', 'ArrowLeft');
  const set = await menu();
  check(set.seats.join() === 'human,human,off,off' && set.roundsToWin === 2 && set.cpuLevel === 3 && set.mode === 'battle', 'two players, a battle, CPU level 3, two rounds to win');
  await shot('menu-two-players');

  // The mutators page, and back.
  await press('ArrowDown', 'Enter');
  const mutators = await menu();
  check(
    mutators.page === 'mutators' && !mutators.mutators.cuffMode && mutators.mutators.chainLength === 4 && mutators.mutators.randomEvents && mutators.mutators.dunceCap,
    'the mutators page: cuff mode off, a chain of 4, random events and the dunce cap on',
  );
  await sleep(100);
  await shot('menu-mutators');
  // The chain's length: 1 to 8, and the button leaves it alone.
  await press('ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter');
  check((await menu()).mutators.chainLength === 8, 'the chain can be up to 8 tiles long');
  await press('ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft');
  check((await menu()).mutators.chainLength === 1, 'and as short as 1');
  await press('ArrowRight', 'ArrowRight', 'ArrowRight');
  await press('ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter');
  const backAgain = await menu();
  check(backAgain.page === 'join' && backAgain.cursor === 9 && backAgain.screen === 'menu', 'BACK goes back to the join screen, without starting');
  check(backAgain.mutators.chainLength === 4 && backAgain.mutators.randomEvents && backAgain.mutators.dunceCap, 'with the chain back on 4');

  await press('ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowLeft');
  await sleep(100);
  await shot('menu-needs-two');
  await press('Enter');
  check((await menu()).screen === 'menu', 'a match cannot start with one seat taken');
  await press('ArrowRight', 'Enter');

  // ------------------------------------------------- round one: the pickups
  await sleep(300);
  await shot('round-start');
  const start = await state();
  check(start.screen === 'round' && start.phase === 'playing' && start.tx === 1 && start.ty === 1, 'the match starts, player one top-left');
  check(start.seats.join() === '0,1', 'two players in the arena');

  // Nobody moves during the two and a half seconds of "READY".
  await page.keyboard.down('ArrowRight');
  await sleep(500);
  await page.keyboard.up('ArrowRight');
  const waiting = await state();
  check(waiting.tx === 1 && waiting.tick < 152, 'no moving before the round starts');
  await started();

  // Bomb the crate east of the spawn from (2,1), then duck round the corner to (1,2).
  await holdUntil('ArrowRight', atTile, [2, 1]);
  await press('Space');
  await sleep(120);
  check((await state()).bombs.length === 0, 'space does nothing');
  await press('KeyZ');
  check(await bombCount(1), 'Z puts down a bomb');
  await shot('bomb');
  await holdUntil('ArrowLeft', atTile, [1, 1]);
  await holdUntil('ArrowDown', atTile, [1, 2]);
  await until(() => window.game.world.bombs.length === 0);
  const blast = await state(); // read it at once: the blast only lasts half a second
  await sleep(100);
  await shot('blast');
  check(blast.flames > 0, 'the bomb goes off');
  check(blast.alive, 'round the corner is safe');
  await sleep(1000);
  check((await state()).crates === start.crates - 1, 'the blast destroyed one crate');

  // Lay out one of every pickup but the jinx along the top row and walk over them.
  await page.evaluate(() => {
    const w = window.game.world;
    for (let x = 1; x <= 12; x++) {
      const i = 1 * 17 + x;
      w.tiles[i] = 0;
      w.hidden[i] = -1;
      w.items[i] = x >= 2 && x <= 8 ? x - 2 : -1;
    }
  });
  await holdUntil('ArrowUp', atTile, [1, 1]);
  await shot('pickups');
  await holdUntil('ArrowRight', inTile, [9, 1]);
  const collected = await state();
  check(collected.maxBombs === 2 && collected.range === 3, '"one more bomb" and "blast" raise the limits');
  check(['speed', 'kick', 'mitt', 'remote', 'shield'].every((k) => collected.pickups[k] === 1), 'the other pickups are held');

  // Remote: the bomb waits for C.
  await holdUntil('ArrowLeft', inTile, [8, 1]);
  await press('KeyZ');
  check(await bombCount(1), 'a bomb laid with the remote');
  await holdUntil('ArrowRight', inTile, [9, 1]);
  await sleep(2400);
  const waitingBomb = await state();
  check(waitingBomb.bombs.length === 1 && waitingBomb.bombs[0].remote, 'it has no fuse');

  // Kick: push back against it and it slides away down the row.
  await page.keyboard.down('ArrowLeft');
  await until(() => window.game.world.bombs[0]?.slide === 3);
  await sleep(60);
  await shot('kick');
  await until(() => window.game.world.bombs[0].slide === -1);
  await page.keyboard.up('ArrowLeft');
  const kicked = await state();
  check(kicked.bombs[0].tx === 1, 'kicked, the bomb slides to the end of the row');
  await holdUntil('ArrowRight', inTile, [10, 1]);
  await press('KeyC');
  await until(() => window.game.world.flameTtl.some((t) => t > 0));
  check((await state()).bombs.length === 0, 'C sets the remote bomb off');
  await sleep(100);
  await shot('remote-blast');
  await sleep(700);

  // Mitt: lay a bomb, step off it, turn to face it, and X punches it three tiles on.
  // (Without the kick for a moment, so that turning to face it cannot set it sliding.)
  await page.evaluate(() => {
    window.game.world.players[0].pickups.kick = 0;
  });
  await holdUntil('ArrowLeft', inTile, [9, 1]);
  await press('KeyZ');
  check(await bombCount(1), 'a bomb to punch');
  await holdUntil('ArrowRight', inTile, [10, 1]);
  await holdUntil('ArrowLeft', () => window.game.world.players[0].facing === 3);
  await press('KeyX');
  await until(() => window.game.world.bombs[0]?.state === 'air');
  await sleep(80);
  await shot('mitt-punch');
  await until(() => window.game.world.bombs[0]?.state === 'ground');
  check((await state()).bombs[0].tx === 6, 'punched, the bomb comes down three tiles on');
  await press('KeyC');
  await sleep(700);

  // The flop: the fourth button twice, and player one - facing left still, along the cleared
  // row - is thrown two tiles on and lies there, whatever is held, for 48 ticks.
  const upright = await state();
  await press('KeyV', 'KeyV');
  await until(() => window.game.world.players[0].downTicks > 0, undefined, 2000);
  const flat = await state();
  check(upright.x - flat.x === 2 * 256 && flat.down > 0, `V twice: a flop, two tiles on (${(upright.x - flat.x) / 256}) and flat on the ground`);
  await page.keyboard.down('ArrowRight');
  await sleep(200);
  const lying = await state();
  check(lying.x === flat.x && lying.down > 0 && lying.down < flat.down, 'lying there, holding a direction does nothing');
  await shot('flop');
  await until(() => window.game.world.players[0].downTicks === 0, undefined, 2000);
  const up = await state();
  check(Math.abs(up.tick - flat.tick - flat.down) <= 2, `up again ${up.tick - flat.tick} ticks after landing with ${flat.down} to go`);
  await until((x) => window.game.world.players[0].x > x, flat.x, 2000);
  await page.keyboard.up('ArrowRight');
  check((await state()).down === 0, 'and walking');

  // The Mitt on a player: the rival, put on the tile ahead, is knocked a tile on and sees stars.
  await page.evaluate(() => {
    const w = window.game.world;
    const [p, q] = w.players;
    p.x = p.prevX = Math.floor(p.x / 256) * 256 + 128;
    q.x = q.prevX = p.x + [0, 256, 0, -256][p.facing];
    q.y = q.prevY = p.y + [-256, 0, 256, 0][p.facing];
  });
  const before = await page.evaluate(() => window.game.world.players[1].x);
  await press('KeyX');
  await until(() => window.game.world.players[1].knockTicks === 0 && window.game.world.players[1].dazedTicks > 0, undefined, 2000);
  await sleep(60);
  await shot('mitt-player');
  const knocked = await page.evaluate(() => window.game.world.players[1].x);
  check(Math.abs(knocked - before) >= 200, `X with a player ahead: knocked a tile on (${((knocked - before) / 256).toFixed(2)})`);

  // Knock out the rival: the round is won, the match is not yet. (Still seeing stars, which go up with the angel.)
  await knockOutRivals();
  await sleep(700);
  await shot('angel');
  await roundOver();
  // For two seconds a key press is ignored (so mashing the bomb key cannot skip the score); then one goes on.
  await press('KeyK');
  await sleep(100);
  check((await state()).phase === 'over', 'a press straight after the result is ignored');
  await sleep(500);
  await shot('round-won-early');
  await sleep(900);
  await press('KeyK');
  await sleep(100);
  check((await state()).phase === 'over', 'and so is one a second and a half later');
  await sleep(700);
  await shot('round-won');
  const won = await state();
  check(won.winner === 0 && won.wins.join() === '1,0,0,0' && won.champion === null, 'round one to player one; the match goes on');
  await press('KeyK');
  await sleep(200);
  const again = await state();
  check(again.screen === 'round' && again.phase === 'playing' && again.tick < 60, 'any key starts the next round');

  // -------------------------------------- round two: lost to your own bomb
  await started();
  await press('KeyZ');
  await roundOver();
  await sleep(2100);
  await shot('round-lost');
  const lost = await state();
  check(lost.winner === 1 && lost.wins.join() === '1,1,0,0', 'standing on your own bomb gives the round to the other player');
  await press('KeyK');

  // ------------------------------------------- round three: match decided
  await started();
  await knockOutRivals();
  await roundOver();
  await sleep(2100);
  await shot('match-won');
  const champion = await state();
  check(champion.champion === 0 && champion.wins[0] === 2, 'two rounds won: the match is over');
  await press('KeyK');
  await sleep(200);
  check((await menu()).screen === 'menu', 'and any key goes back to the join screen');

  // ------------------------------------------------- settings are remembered
  // Every change on the join screen is in localStorage as it is made (a fresh browser
  // each run, so nothing was there before).
  const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem('boomyard.settings') ?? 'null'));
  const kept = await settings();
  check(kept !== null && kept.seats.join() === 'human,human,off,off' && kept.roundsToWin === 2 && kept.cpuLevel === 3, 'the join screen was stored as it was changed');
  // Capture the flag, 1+3 against 2+4, cuff mode, a chain of 3, and sound off with M.
  await press('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowRight');
  await press('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter', 'Enter', 'ArrowDown', 'ArrowLeft');
  await sleep(100);
  await shot('menu-mutators-set');
  await press('ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter', 'KeyM');
  const asLeft = await menu();
  const leftStored = await settings();
  check(
    asLeft.mode === 'ctf' && asLeft.teams === 2 && asLeft.mutators.cuffMode && asLeft.mutators.chainLength === 3 && asLeft.page === 'join',
    'set to capture the flag, 1+3 v 2+4, cuff mode, a chain of 3',
  );
  check(
    leftStored.mode === 'ctf' && leftStored.teams.join('') === '0101' && leftStored.mutators.cuffMode && leftStored.mutators.chainLength === 3 && leftStored.muted === true,
    'and that is stored, with sound off',
  );

  await open('seed=7');
  check((await menu()).screen === 'title', 'opened again: the title screen first, as ever');
  await press('KeyZ');
  await sleep(300);
  await shot('menu-remembered');
  const reopened = await menu();
  check(
    reopened.seats.join() === 'human,human,off,off' &&
      reopened.mode === 'ctf' &&
      reopened.teams === 2 &&
      reopened.cpuLevel === 3 &&
      reopened.roundsToWin === 2 &&
      reopened.mutators.cuffMode &&
      reopened.mutators.chainLength === 3 &&
      reopened.mutators.randomEvents,
    'the join screen is as it was left',
  );
  check(reopened.cursor === 10 && reopened.page === 'join', 'with the cursor on START');
  check(await page.evaluate(() => window.game.muted), 'and the sound still off');
  await press('KeyM');
  check((await settings()).muted === false, 'M again: sound on, and stored');

  // A match from the join screen plays with the chain chosen there.
  await press('Enter');
  await sleep(300);
  const chained = await page.evaluate(() => ({ screen: window.game.screen, reach: window.game.world.cuffReach, cuffs: window.game.world.cuffs.length }));
  check(chained.screen === 'round' && chained.reach === 3 && chained.cuffs === 0, 'a match started there has the 3-tile chain (two players, a team each: nobody chained)');

  // ------------------------------------------------------------ CPU players
  await open('seed=11&seats=cccc&rounds=1&level=4');
  const cpuStart = await state();
  check(cpuStart.screen === 'round' && cpuStart.seats.join() === '0,1,2,3', '?seats=cccc goes straight to a round of four CPUs');
  check((await page.evaluate(() => window.game.match.cpuLevel)) === 4, '&level=4 sets the CPU level');
  await until(() => window.game.world.tick > 152 + 9 * 60, undefined, 20000);
  await shot('cpu-9s');
  const cpuLater = await state();
  check(cpuLater.crates < cpuStart.crates - 3, `the CPUs are clearing crates (${cpuStart.crates} down to ${cpuLater.crates})`);
  await until(() => window.game.world.bombs.length > 0 && window.game.world.flameTtl.some((t) => t > 0), undefined, 15000).catch(() => {});
  await shot('cpu-action');

  // Run the clock down to a minute: "HURRY!", and the arena closes in.
  await page.evaluate(() => {
    window.game.world.clock = 60 * 60 + 30;
  });
  await sleep(1200);
  await shot('hurry');
  await until(() => window.game.world.closeNext >= 12 || window.game.world.phase !== 'playing', undefined, 20000);
  await shot('closing-in');
  const closing = await page.evaluate(() => {
    const w = window.game.world;
    return { dropped: w.closeNext, wallAtCorner: w.tiles[1 * 17 + 1] === 1, playing: w.phase === 'playing' };
  });
  check(closing.dropped >= 3 && closing.wallAtCorner, 'wall blocks drop from the top-left once the clock is under a minute');

  // And out: time up, nobody wins.
  if (closing.playing) {
    await page.evaluate(() => {
      window.game.world.clock = 90;
    });
    await until(() => window.game.world.clock === 0 || window.game.world.phase !== 'playing', undefined, 8000);
    await sleep(500);
    await shot('time-up');
  }
  await until(() => window.game.world.phase === 'over', undefined, 20000);
  await sleep(700);
  await shot('cpu-result');
  const cpuEnd = await state();
  check(cpuEnd.phase === 'over', 'the CPU round ends');

  // ------------------------------------------------------- capture the flag
  await open('seed=5&seats=cccc&mode=ctf&teams=0101&rounds=2&level=3');
  const flagStart = await page.evaluate(() => {
    const w = window.game.world;
    return {
      mode: w.mode,
      flag: [w.flag.tx, w.flag.ty, w.flag.state],
      teams: w.players.map((p) => p.team),
      goals: w.goals.filter((g) => g >= 0).length,
      strong: w.armour.filter((a) => a > 0).length,
    };
  });
  check(flagStart.mode === 'ctf' && flagStart.flag.join() === '8,7,ground', 'capture the flag: the flag stands in the middle');
  check(flagStart.teams.join() === '0,1,0,1' && flagStart.goals === 6, 'two teams of two, a goal each');
  check(flagStart.strong > 0, `capture the flag: ${flagStart.strong} strong crates`);
  await sleep(500);
  await shot('flag-start');

  // The CPUs get to the flag by themselves.
  const jumped = await until(() => window.game.world.flag.state === 'air', undefined, 100000).then(() => true, () => false);
  check(jumped, 'a CPU sends the flag flying');
  await sleep(120);
  await shot('flag-jump');
  const strongLeft = await page.evaluate(() => window.game.world.armour.filter((a) => a > 0).length);
  check(strongLeft < flagStart.strong, `blasts knock the iron off strong crates (${flagStart.strong} to ${strongLeft})`);

  // Knocked out, and back ten seconds later. (Player one may be out already: wait for the return.)
  await until(() => window.game.world.players[0].alive && window.game.world.phase === 'playing', undefined, 15000);
  await page.evaluate(() => {
    const w = window.game.world;
    const p = w.players[0];
    p.invulnTicks = 0;
    p.pickups.shield = 0;
    w.flameTtl[Math.floor(p.y / 256) * 17 + Math.floor(p.x / 256)] = 3;
  });
  await until(() => !window.game.world.players[0].alive);
  await sleep(1500);
  await shot('flag-knocked-out');
  const comingBack = await page.evaluate(() => window.game.world.players[0].respawnIn);
  check(comingBack > 0, 'knocked out in capture the flag: counting down to come back');
  const back = await until(() => window.game.world.players[0].alive || window.game.world.phase !== 'playing', undefined, 12000).then(() => true, () => false);
  check(back, 'and back after ten seconds');

  // Everyone out at once: the flag has the arena to itself, and says something about it.
  await page.evaluate(() => {
    const w = window.game.world;
    for (const p of w.players) {
      if (!p.alive) continue;
      p.invulnTicks = 0;
      p.pickups.shield = 0;
      w.flameTtl[Math.floor(p.y / 256) * 17 + Math.floor(p.x / 256)] = 3;
    }
  });
  const allOut = await until(() => window.game.world.players.every((p) => !p.alive), undefined, 3000).then(() => true, () => false);
  check(allOut, 'capture the flag: everyone knocked out at once');
  await sleep(1000);
  await shot('flag-alone');
  await sleep(4200);
  await shot('flag-alone-later');
  // They come back, and play goes on.
  await until(() => window.game.world.players.some((p) => p.alive) || window.game.world.phase !== 'playing', undefined, 12000);

  // Sudden death when the clock runs out.
  if (await page.evaluate(() => window.game.world.phase === 'playing')) {
    await page.evaluate(() => {
      window.game.world.clock = 30;
    });
    await sleep(1200);
    await shot('flag-sudden-death');
    check(await page.evaluate(() => window.game.world.clock === 0 && window.game.world.players.every((p) => p.respawnIn === 0)), 'at 0:00 nobody comes back any more');
  }

  // A capture: stand the flag by the top-left goal and strike it upwards.
  if (await page.evaluate(() => window.game.world.phase === 'playing')) {
    await until(() => window.game.world.flag.state === 'ground', undefined, 8000);
    await page.evaluate(() => {
      const f = window.game.world.flag;
      f.tx = 1;
      f.ty = 2;
      f.x = f.prevX = 1 * 256 + 128;
      f.y = f.prevY = 2 * 256 + 128;
      f.hit = 1; // a blast travelling up
      f.struck = true;
    });
    await until(() => window.game.world.scored >= 0, undefined, 5000);
    const atCapture = await page.evaluate(() => window.game.world.phase);
    await sleep(300);
    await shot('flag-capture');
    check(await page.evaluate(() => window.game.world.scored === 0), 'out through the top-left goal: a capture for that team');
    check(atCapture === 'over', 'and the score window goes up at once');
  }
  await until(() => window.game.world.phase === 'over', undefined, 20000);
  await sleep(700);
  await shot('flag-result');
  const flagEnd = await page.evaluate(() => ({ wins: window.game.match.wins, winner: window.game.world.result.winner }));
  check(flagEnd.winner === null || flagEnd.wins[flagEnd.winner] === 1, 'the round goes to the team that scored');

  // ------------------------------------------------------------- cuff mode
  await open('seed=5&seats=cccc&mode=ctf&teams=0101&level=3&event=cuffs');
  await sleep(600);
  await shot('cuff-mode-ready');
  const cuffed = await page.evaluate(() => ({ event: window.game.match.event, cuffs: window.game.world.cuffs.map((c) => [c.a, c.b, c.ticks].join()) }));
  check(cuffed.event === 'cuffMode', 'random event: cuff mode');
  // Two rounds to win and a chain of 3 are remembered from the join screen; the address says nothing about either.
  check(
    await page.evaluate(() => window.game.match.roundsToWin === 3 && window.game.world.cuffReach === 4),
    'what an address leaves out is the usual choice, not the remembered one: three rounds, a chain of 4',
  );
  check(cuffed.cuffs.join(' ') === '0,2,-1 1,3,-1', `each team chained together for good (${cuffed.cuffs.join(' ')})`);
  await until(() => window.game.world.tick > 152 + 6 * 60, undefined, 15000);
  await shot('cuff-mode');
  const apart = await page.evaluate(() => {
    const w = window.game.world;
    return w.cuffs
      .filter((c) => c.ticks < 0)
      .map((c) => {
        const a = w.players.find((p) => p.id === c.a);
        const b = w.players.find((p) => p.id === c.b);
        return a.alive && b.alive ? Math.max(Math.abs(Math.floor(a.x / 256) - Math.floor(b.x / 256)), Math.abs(Math.floor(a.y / 256) - Math.floor(b.y / 256))) : 0;
      });
  });
  check(apart.every((n) => n <= 4), `team-mates no more than 4 tiles apart (${apart.join(', ')})`);

  // A longer and a shorter chain from the address.
  await open('seed=5&seats=cccc&mode=ctf&teams=0101&level=3&cuffs=1&chain=1');
  check(await page.evaluate(() => window.game.world.cuffReach === 1 && window.game.match.mutators.chainLength === 1), '&chain=1: a one-tile chain');
  await until(() => window.game.world.tick > 152 + 6 * 60, undefined, 15000);
  await shot('cuff-mode-chain-1');
  await open('seed=5&seats=cccc&mode=ctf&teams=0101&level=3&cuffs=1&chain=8');
  check(await page.evaluate(() => window.game.world.cuffReach === 8), '&chain=8: an eight-tile chain');
  await open('seed=5&seats=cccc&mode=ctf&teams=0101&level=3&cuffs=1&chain=9');
  check(await page.evaluate(() => window.game.world.cuffReach === 4), '&chain=9 is not a length: the usual 4');

  // ---------------------------------------------------------- jinx football
  // Player one's bomb at (4,5), a jinx two tiles to the right: the blast sends it two tiles on.
  await open('seed=7&seats=hh&events=0');
  await started();
  await page.evaluate(() => {
    const w = window.game.world;
    for (let x = 1; x <= 15; x++) w.tiles[5 * 17 + x] = 0;
    w.tiles[7 * 17 + 4] = 0;
    w.items.fill(-1);
    w.items[5 * 17 + 6] = 7;
    const [p, q] = w.players;
    p.x = p.prevX = 4 * 256 + 128;
    p.y = p.prevY = 5 * 256 + 128;
    q.x = q.prevX = 15 * 256 + 128;
    q.y = q.prevY = 13 * 256 + 128;
  });
  await press('KeyZ');
  check(await bombCount(1), 'a bomb next to the jinx');
  await page.evaluate(() => {
    const w = window.game.world;
    w.bombs[0].fuse = 20;
    const p = w.players[0];
    p.y = p.prevY = 7 * 256 + 128; // out of the way, below the pillar
  });
  await until(() => window.game.world.jinxes.length > 0, undefined, 3000);
  await sleep(180);
  await shot('jinx-football');
  await until(() => window.game.world.jinxes.length === 0, undefined, 3000);
  check(await page.evaluate(() => window.game.world.items[5 * 17 + 8] === 7), 'the blast sent the jinx two tiles on, unburned');

  // ---------------------------------------------------------- shield cover
  // Player one's bomb at (3,5), a blast four tiles long; player two holds a shield on (5,5),
  // player three queues behind on (6,5). The blast ends under the shield.
  await open('seed=7&seats=hhh&events=0');
  await started();
  await page.evaluate(() => {
    const w = window.game.world;
    for (let x = 1; x <= 15; x++) w.tiles[5 * 17 + x] = 0;
    w.tiles[7 * 17 + 3] = 0;
    w.items.fill(-1);
    const [p, q, r] = w.players;
    const put = (who, tx, ty, facing) => {
      who.x = who.prevX = tx * 256 + 128;
      who.y = who.prevY = ty * 256 + 128;
      who.facing = facing;
    };
    put(p, 3, 5, 2);
    p.range = 4;
    put(q, 5, 5, 3);
    q.pickups.shield = 1;
    put(r, 6, 5, 3);
  });
  // Once the P1, P2, P3 over their heads are gone.
  await until(() => window.game.world.tick > 245, undefined, 3000);
  await shot('shield-held');
  await press('KeyZ');
  check(await bombCount(1), 'a bomb in front of the shield');
  await page.evaluate(() => {
    const w = window.game.world;
    w.bombs[0].fuse = 20;
    const p = w.players[0];
    p.y = p.prevY = 7 * 256 + 128; // out of the way, below the pillar
  });
  await until(() => window.game.world.flameTtl.some((t) => t > 0), undefined, 3000);
  await sleep(120);
  await shot('shield-cover');
  const cover = await page.evaluate(() => {
    const w = window.game.world;
    return { flame: [4, 5, 6, 7].map((x) => w.flameTtl[5 * 17 + x] > 0), shield: w.players[1].pickups.shield, alive: w.players.map((p) => p.alive) };
  });
  check(cover.flame.join() === 'true,true,false,false', `the blast ends under the shield (${cover.flame.join()})`);
  check(cover.shield === 0 && cover.alive[1] && cover.alive[2], 'the shield is used up, and the one behind is safe');

  // ---------------------------------------------------------- your character gives up first
  // Player one shut in the top-left corner - crates on (4,1), (1,2) and (3,2) - and player
  // two's bomb at the mouth, on (3,1): walking cannot get the bear clear, and its eyes go wide.
  await open('seed=7&seats=hh&events=0');
  await started();
  await page.evaluate(() => {
    const w = window.game.world;
    for (const x of [1, 2, 3]) w.tiles[17 + x] = 0;
    for (const i of [17 + 4, 2 * 17 + 1, 2 * 17 + 3]) w.tiles[i] = 2;
    w.items.fill(-1);
    const [p, q] = w.players;
    p.x = p.prevX = 1 * 256 + 128;
    p.y = p.prevY = 1 * 256 + 128;
    p.facing = 2;
    q.x = q.prevX = 3 * 256 + 128;
    q.y = q.prevY = 1 * 256 + 128;
  });
  await until(() => window.game.world.tick > 245, undefined, 3000);
  await press('KeyQ');
  check(await bombCount(1), 'a bomb at the mouth of the dead end');
  await page.evaluate(() => {
    const w = window.game.world;
    w.bombs[0].fuse = 60;
    const q = w.players[1];
    w.tiles[7 * 17 + 9] = 0;
    q.x = q.prevX = 9 * 256 + 128;
    q.y = q.prevY = 7 * 256 + 128;
  });
  const gaveUp = await until(() => window.game.doomed[0], undefined, 1000).then(() => true, () => false);
  check(gaveUp, 'shut in with the bomb, player one is doomed');
  check(await page.evaluate(() => !window.game.doomed[1]), 'and player two, out in the open, is not');
  await shot('doomed');
  await until(() => !window.game.world.players[0].alive, undefined, 3000);
  await sleep(30);
  await shot('doomed-out');

  // ---------------------------------------------------------- each jinx's own look
  // Four players on open lawn: the bear Weak (its bomb stays small), the duck Hasty (speed
  // lines, bombs falling out of its poncho as it runs), the fox Slow (an iron ball on a
  // chain), the raccoon Dropsy. Then the bear gets No bombs, and a press lets a moth out.
  await open('seed=7&seats=hhhh&events=0');
  await until(() => window.game.world.tick > 245, undefined, 6000);
  await page.evaluate(() => {
    const w = window.game.world;
    for (const y of [3, 5, 7, 9, 11]) for (let x = 1; x <= 15; x++) w.tiles[y * 17 + x] = 0;
    for (let y = 3; y <= 11; y++) w.tiles[y * 17 + 3] = 0;
    w.items.fill(-1);
    const put = (p, tx, ty, facing, jinx) => {
      p.x = p.prevX = tx * 256 + 128;
      p.y = p.prevY = ty * 256 + 128;
      p.facing = facing;
      p.jinx = jinx;
      p.jinxTicks = 2000;
    };
    const [bear, duck, fox, raccoon] = w.players;
    put(bear, 3, 7, 1, 'weak');
    put(duck, 1, 9, 1, 'hasty');
    duck.maxBombs = 6;
    put(fox, 9, 5, 1, 'slow');
    put(raccoon, 13, 3, 2, 'dropsy');
  });
  await press('KeyZ');
  check(await page.evaluate(() => window.game.world.bombs.some((b) => b.owner === 0 && b.range === 1)), 'Weak: a bomb with a one-tile blast');
  await page.keyboard.down('ArrowDown');
  await page.keyboard.down('KeyL');
  await sleep(150);
  // Between two purple flickers.
  await until(() => (window.game.world.tick >> 2) % 2 === 1, undefined, 1000);
  await shot('jinx-looks');
  await page.keyboard.up('KeyL');
  await page.keyboard.up('ArrowDown');
  const looks = await page.evaluate(() => {
    const w = window.game.world;
    return { duckBombs: w.bombs.filter((b) => b.owner === 1).length, raccoonBombs: w.bombs.filter((b) => b.owner === 3).length };
  });
  check(looks.duckBombs >= 2 && looks.raccoonBombs >= 1, `Hasty and Dropsy lay bombs by themselves (${looks.duckBombs}, ${looks.raccoonBombs})`);
  await page.evaluate(() => {
    const bear = window.game.world.players[0];
    bear.jinx = 'noBombs';
  });
  const before61 = await page.evaluate(() => window.game.world.bombs.filter((b) => b.owner === 0).length);
  await press('KeyZ');
  await sleep(250);
  await press('KeyZ');
  await sleep(200);
  await until(() => (window.game.world.tick >> 2) % 2 === 1, undefined, 1000);
  await shot('jinx-moth');
  check((await page.evaluate(() => window.game.world.bombs.filter((b) => b.owner === 0).length)) === before61, 'No bombs: the press lays nothing');

  // ---------------------------------------------------------- the travelling dunce cap
  // Round one: the bear's own bomb gets the bear - OOPS! - and the cap is the bear's. It is
  // still on at the next round's READY. Then the bear's blast gets the duck, and off it comes.
  await open('seed=7&seats=hh&events=0&rounds=2');
  await until(() => window.game.world.tick > 245, undefined, 6000);
  const openLawn = () =>
    page.evaluate(() => {
      const w = window.game.world;
      for (let x = 1; x <= 15; x++) w.tiles[5 * 17 + x] = 0;
      w.items.fill(-1);
      const [p, q] = w.players;
      p.x = p.prevX = 5 * 256 + 128;
      p.y = p.prevY = 5 * 256 + 128;
      p.facing = 2;
      q.x = q.prevX = 13 * 256 + 128;
      q.y = q.prevY = 5 * 256 + 128;
      q.facing = 3;
    });
  await openLawn();
  await press('KeyZ');
  check(await bombCount(1), 'the bear lays a bomb, and stays on it');
  await page.evaluate(() => {
    window.game.world.bombs[0].fuse = 6;
  });
  await until(() => window.game.world.cap === 0, undefined, 2000);
  await sleep(120);
  await shot('cap-oops');
  check(await page.evaluate(() => !window.game.world.players[0].alive && window.game.world.cap === 0), 'out by its own blast: the bear wears the dunce cap');
  await roundOver();
  await sleep(2200);
  await shot('cap-result');
  await press('KeyK');
  await until(() => window.game.world.tick > 20 && window.game.world.phase === 'playing', undefined, 3000);
  await shot('cap-ready');
  check(await page.evaluate(() => window.game.match.cap === 0 && window.game.world.cap === 0), 'and still wears it at the next READY');
  await until(() => window.game.world.tick > 245, undefined, 6000);
  await openLawn();
  await press('KeyZ');
  check(await bombCount(1), 'the bear, capped, lays a bomb');
  await page.evaluate(() => {
    const w = window.game.world;
    w.bombs[0].fuse = 6;
    const [p, q] = w.players;
    p.x = p.prevX = 1 * 256 + 128;
    p.y = p.prevY = 7 * 256 + 128;
    q.x = q.prevX = 6 * 256 + 128;
  });
  await until(() => window.game.world.cap === -1, undefined, 2000);
  await sleep(250);
  await shot('cap-off');
  check(await page.evaluate(() => !window.game.world.players[1].alive && window.game.world.cap === -1), 'its blast gets the duck, a rival: the cap comes off');

  // ---------------------------------------------------------- the blocks go on to the last tile
  // Two players, everything but the last three tiles of the spiral (7,7) (8,7) (9,7) filled
  // already, the bear on (8,7) and the duck on (9,7): the next block lands beside them, the
  // one after on the bear, and with the duck alone the blocks stop.
  await open('seed=7&seats=hh&events=0');
  await started();
  await page.evaluate(() => {
    const w = window.game.world;
    w.clock = 50 * 60;
    w.closeNext = w.closeOrder.length - 3;
    w.closeWait = 40;
    for (let k = 0; k < w.closeNext; k++) w.tiles[w.closeOrder[k]] = 1;
    w.items.fill(-1);
    const [p, q] = w.players;
    p.x = p.prevX = 8 * 256 + 128;
    p.y = p.prevY = 7 * 256 + 128;
    q.x = q.prevX = 9 * 256 + 128;
    q.y = q.prevY = 7 * 256 + 128;
  });
  check(await page.evaluate(() => window.game.world.closeOrder.slice(-3).join() === [7 * 17 + 7, 7 * 17 + 8, 7 * 17 + 9].join()), 'the spiral ends on the middle row');
  await sleep(200);
  await shot('closing-in-last');
  await until(() => window.game.world.phase !== 'playing', undefined, 4000);
  await sleep(300);
  await shot('closing-in-last-block');
  const lastBlocks = await page.evaluate(() => {
    const w = window.game.world;
    return { tiles: [7, 8, 9].map((x) => w.tiles[7 * 17 + x]), alive: w.players.map((p) => p.alive) };
  });
  check(lastBlocks.tiles.join() === '1,1,0' && lastBlocks.alive.join() === 'false,true', `a block on the bear, and then they stop: the duck's tile is still open (${lastBlocks.tiles.join()})`);

  // ---------------------------------------------------------- stop the music
  // The bear against three CPUs, with HURRY: MUSIC. A minute on the clock: "HURRY!", and a
  // few seconds later the music stops. The CPUs run for the cushions; the bear, standing
  // still (with shields, so that no bomb gets it first), gets the block.
  await open('seed=7&seats=hccc&hurry=music&level=4&events=0');
  check(
    await page.evaluate(() => window.game.match.hurry === 'music' && window.game.world.hurry === 'music' && window.game.world.closeOrder.length === 0),
    '&hurry=music: stop the music, and no closing arena',
  );
  await started();
  await page.evaluate(() => {
    const w = window.game.world;
    w.clock = 60 * 60 + 2;
    w.players[0].pickups.shield = 9;
  });
  await until(() => window.game.world.sitTicks > 0, undefined, 15000);
  await sleep(150);
  await shot('music-stop');
  const stop = await page.evaluate(() => {
    const w = window.game.world;
    return { cushions: w.cushions.length, standing: w.players.filter((p) => p.alive).length, clock: w.clock };
  });
  check(stop.cushions === stop.standing - 1, `SIT!: ${stop.cushions} cushions for ${stop.standing} standing`);
  check(stop.clock <= 56 * 60 && stop.clock >= 50 * 60 - 30, `4 to 10 s after "HURRY!" (at ${(stop.clock / 60).toFixed(1)} s)`);
  await until(() => window.game.world.sitTicks < 100, undefined, 5000);
  await shot('music-sit');
  await until(() => window.game.world.sitTicks > 0 && window.game.world.sitTicks <= 6, undefined, 5000);
  await shot('music-drop');
  const bearAt = await page.evaluate(() => {
    const p = window.game.world.players[0];
    return Math.floor(p.y / 256) * 17 + Math.floor(p.x / 256);
  });
  await until(() => window.game.world.sitTicks === 0, undefined, 2000);
  await sleep(400);
  await shot('music-blocks');
  const dropped = await page.evaluate(
    (at) => ({ bear: window.game.world.players[0].alive, block: window.game.world.tiles[at], cushions: window.game.world.cushions.length }),
    bearAt,
  );
  check(!dropped.bear && dropped.block === 1 && dropped.cushions === 0, 'the bear, on no cushion, gets a block where it stood; the cushions are gone');

  // ---------------------------------------------------------- powder keg
  // The bear and three CPUs. In BUILD the bear lays a bomb: grey, unlit. After seven seconds
  // every bomb is lit at once, the fuse counted 3, 2, 1, and right after the 1 they all go off.
  await open('seed=7&seats=hccc&mode=keg&level=3&events=0');
  const kegStart = await page.evaluate(() => ({ mode: window.game.world.mode, bombs: window.game.world.players.map((p) => p.maxBombs) }));
  check(kegStart.mode === 'keg' && kegStart.bombs.join() === '3,3,3,3', '&mode=keg: powder keg, everyone with three bombs');
  await started();
  await press('KeyZ');
  check(await page.evaluate(() => window.game.world.bombs.some((b) => b.owner === 0 && b.unlit && b.fuse === 180)), 'a bomb laid in BUILD is unlit');
  await page.evaluate(() => {
    window.game.world.players[0].pickups.shield = 9;
  });
  const kegTick = () => (window.game.world.tick - 153) % 720;
  await until(`(${kegTick})() > 240`, undefined, 10000);
  await shot('keg-build');
  await until(`(${kegTick})() >= 420`, undefined, 6000);
  await sleep(150);
  await shot('keg-light');
  const lit = await page.evaluate(() => window.game.world.bombs.map((b) => b.unlit));
  check(lit.length > 1 && lit.every((u) => !u), `at "3": all ${lit.length} bombs lit at once`);
  await until(`(${kegTick})() >= 420 + 130`, undefined, 4000);
  await shot('keg-count');
  check(await page.evaluate(() => window.game.world.bombs.length > 1 && window.game.world.flameTtl.every((t) => t === 0)), 'at "1" they are still lit, not gone off');
  await until(() => window.game.world.flameTtl.some((t) => t > 0), undefined, 4000);
  await sleep(80);
  await shot('keg-blast');
  check(await page.evaluate(() => window.game.world.bombs.length === 0 && (window.game.world.tick - 153) % 720 < 600 + 10), 'and right after the 1 they all go off together');

  // ------------------------------------------------------------------ fast forward
  // The bear alone against two CPUs, and out: the CPUs fight on. A button held while going
  // down does nothing; held a moment later, the round runs three times as fast, "X3" by
  // the clock, and at its own pace again once it is let go.
  await open('seed=7&seats=hcc&events=0&level=1');
  await started();
  await page.evaluate(() => {
    const w = window.game.world;
    const p = w.players[0];
    w.flameTtl[Math.floor(p.y / 256) * 17 + Math.floor(p.x / 256)] = 3;
  });
  await until(() => !window.game.world.players[0].alive, undefined, 1000);
  await page.keyboard.down('KeyZ');
  await sleep(100);
  check((await page.evaluate(() => window.game.speed)) === 1, 'the last human out: a button held while going down does not fast-forward');
  await page.keyboard.up('KeyZ');
  await sleep(600);
  const ticksIn = async (ms) => {
    const from = await page.evaluate(() => window.game.world.tick);
    await sleep(ms);
    return (await page.evaluate(() => window.game.world.tick)) - from;
  };
  const atOwnPace = await ticksIn(600);
  await page.keyboard.down('KeyX');
  await sleep(100);
  const fast = await page.evaluate(() => ({ speed: window.game.speed, phase: window.game.world.phase }));
  check(fast.speed === 3 && fast.phase === 'playing', 'a button held a moment later: the round at 3x');
  const fastForwarded = await ticksIn(600);
  await shot('fast-forward');
  check(fastForwarded >= 2 * atOwnPace, `the clock runs faster while it is held (${atOwnPace} ticks, then ${fastForwarded}, in 0.6 s)`);
  await page.keyboard.up('KeyX');
  await sleep(100);
  const letGo = await page.evaluate(() => window.game.speed);
  const afterwards = await ticksIn(600);
  check(letGo === 1 && afterwards * 2 <= fastForwarded, `let go: at its own pace again (${afterwards} ticks in 0.6 s)`);
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`\nAll good. Screenshots in ${path.relative(root, shots)}/`);
