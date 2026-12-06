import { TICK_HZ } from './config.ts';
import { createKeyboard } from './input.ts';
import { Renderer } from './render/renderer.ts';
import { loadSprites } from './render/sprites.ts';
import { createWorld, step } from './sim/world.ts';
import type { World } from './sim/world.ts';

const TICK = 1 / TICK_HZ;
/** Ignore presses for a moment after the result appears, so mashing the bomb key does not skip it. */
const RESTART_GRACE_MS = 600;

async function boot(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const renderer = new Renderer(canvas, await loadSprites());
  const keyboard = createKeyboard(window);
  window.addEventListener('resize', () => renderer.resize());

  // `?seed=123` replays one particular arena; otherwise every round is different.
  const seedParam = new URLSearchParams(location.search).get('seed');
  const newSeed = (): number => (seedParam !== null ? Number(seedParam) >>> 0 : (Math.random() * 2 ** 32) >>> 0);

  let world: World = createWorld(newSeed());
  let overSince = 0;

  const restart = (): void => {
    world = createWorld(newSeed());
    renderer.reset();
    keyboard.clearPresses();
  };

  keyboard.onAnyPress = () => {
    if (world.phase === 'over' && performance.now() - overSince > RESTART_GRACE_MS) restart();
  };

  let last = performance.now();
  let owed = 0;
  const frame = (now: number): void => {
    // Fixed 60 Hz simulation, however fast the screen refreshes.
    owed += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (owed >= TICK) {
      owed -= TICK;
      if (world.phase === 'over') continue;
      step(world, [keyboard.take()]);
      renderer.handleEvents(world);
      if (world.events.some((e) => e.type === 'roundOver')) overSince = now;
    }
    // The result window is drawn by the renderer, on the game screen itself.
    renderer.draw(world, world.phase === 'over' ? 1 : owed / TICK, now / 1000);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // Handy from the browser console, and used by the smoke test.
  Object.assign(window, {
    game: {
      get world(): World {
        return world;
      },
      restart,
    },
  });
}

void boot();
