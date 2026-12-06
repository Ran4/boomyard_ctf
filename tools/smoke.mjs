// Plays the built page in headless Chrome: walks, bombs a crate, wins, restarts, loses.
// Saves screenshots to out/shots/ and exits non-zero if anything is off.
//
//   make smoke            (CHROME=/path/to/chrome to pick another browser)

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'out', 'shots');
await mkdir(shots, { recursive: true });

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

try {
  const page = await browser.newPage();
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
  });

  await page.goto(`${pathToFileURL(path.join(root, 'out', 'index.html'))}?seed=7`);
  await page.waitForFunction(() => 'game' in window, { timeout: 15000 });

  const shot = (name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
  const state = () =>
    page.evaluate(() => {
      const w = window.game.world;
      const p = w.players[0];
      return {
        tick: w.tick,
        phase: w.phase,
        result: w.result,
        tx: Math.floor(p.x / 256),
        ty: Math.floor(p.y / 256),
        alive: p.alive,
        maxBombs: p.maxBombs,
        bombs: w.bombs.length,
        flames: w.flameTtl.reduce((n, t) => n + (t > 0 ? 1 : 0), 0),
        crates: w.tiles.reduce((n, t) => n + (t === 2 ? 1 : 0), 0),
      };
    });
  const holdUntil = async (key, predicate, arg) => {
    await page.keyboard.down(key);
    await page.waitForFunction(predicate, { timeout: 5000, polling: 'raf' }, arg);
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
  const bombCount = (n) =>
    page
      .waitForFunction((want) => window.game.world.bombs.length === want, { timeout: 1000, polling: 'raf' }, n)
      .then(() => true, () => false);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  await sleep(300);
  await shot('1-start');
  const start = await state();
  check(start.phase === 'playing' && start.tx === 1 && start.ty === 1, 'starts straight in the arena, top-left');
  check(start.result === null, 'no result at the start');

  // Nobody moves during the two and a half seconds of "READY".
  await page.keyboard.down('ArrowRight');
  await sleep(500);
  await page.keyboard.up('ArrowRight');
  const waiting = await state();
  check(waiting.tx === 1 && waiting.tick < 152, 'no moving before the round starts');
  await page.waitForFunction(() => window.game.world.tick > 152, { timeout: 5000, polling: 'raf' });

  // Bomb the crate east of the spawn from (2,1), then duck round the corner to (1,2).
  await holdUntil('ArrowRight', atTile, [2, 1]);
  await page.keyboard.press('Space');
  await sleep(120);
  check((await state()).bombs === 0, 'space does nothing');
  await page.keyboard.press('KeyZ');
  check(await bombCount(1), 'Z puts down a bomb');
  await shot('2-bomb');
  await holdUntil('ArrowLeft', atTile, [1, 1]);
  await holdUntil('ArrowDown', atTile, [1, 2]);
  await page.waitForFunction(() => window.game.world.bombs.length === 0, { timeout: 5000, polling: 'raf' });
  const blast = await state(); // read it at once: the blast only lasts half a second
  await sleep(100);
  await shot('3-blast');
  check(blast.flames > 0, 'the bomb goes off');
  check(blast.alive, 'round the corner is safe');
  await sleep(1000);
  const after = await state();
  check(after.crates === start.crates - 1, 'the blast destroyed one crate');

  // Lay out one of every pickup next to the player and walk over them.
  await page.evaluate(() => {
    const w = window.game.world;
    for (let k = 0; k < 10; k++) {
      const i = 1 * 17 + (1 + k);
      w.tiles[i] = 0;
      w.hidden[i] = -1;
      w.items[i] = k;
    }
  });
  await holdUntil('ArrowUp', atTile, [1, 1]);
  await shot('4-pickups');
  await holdUntil('ArrowRight', inTile, [6, 1]);
  await shot('5-collected');
  const collected = await state();
  check(collected.maxBombs === 2, '"one more bomb" raises the bomb limit');
  await page.keyboard.press('KeyZ');
  await holdUntil('ArrowRight', inTile, [7, 1]);
  await page.keyboard.press('KeyZ');
  check(await bombCount(2), 'two bombs out at once after the pickup');
  await holdUntil('ArrowRight', inTile, [10, 1]);
  await page.waitForFunction(() => window.game.world.flameTtl.some((t) => t > 0), { timeout: 5000, polling: 'raf' });
  await sleep(100);
  await shot('6-chain');

  // Knock out the three rivals: the round should end in a win.
  await page.evaluate(() => {
    const w = window.game.world;
    for (const p of w.players.slice(1)) w.flameTtl[Math.floor(p.y / 256) * 17 + Math.floor(p.x / 256)] = 3;
  });
  await sleep(350);
  await shot('7-rivals-out');
  await page.waitForFunction(() => window.game.world.phase === 'over', { timeout: 9000, polling: 'raf' });
  // A key press right away is ignored (so mashing the bomb key cannot skip the result); a later one restarts.
  await page.keyboard.press('KeyK');
  await sleep(100);
  check((await state()).phase === 'over', 'a press straight after the result is ignored');
  await sleep(700);
  await shot('8-win');
  const won = await state();
  check(won.result === 'win', 'the round is won');
  await page.keyboard.press('KeyK');
  await sleep(200);
  const again = await state();
  check(again.phase === 'playing' && again.result === null && again.tick < 60, 'any key restarts the round');

  // Stand on your own bomb: knocked out.
  await page.waitForFunction(() => window.game.world.tick > 152, { timeout: 5000, polling: 'raf' });
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.game.world.phase === 'over', { timeout: 12000 });
  await sleep(400);
  await shot('9-lose');
  const lost = await state();
  check(lost.result === 'lose', 'standing on your own bomb loses the round');
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`\nAll good. Screenshots in ${path.relative(root, shots)}/`);
