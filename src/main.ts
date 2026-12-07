import { createAudio } from './audio.ts';
import { CHAIN_LENGTH_MAX, CHAIN_LENGTH_MIN, FAST_FORWARD, SEATS, TICK_HZ, TUNING } from './config.ts';
import { assignControls, controlsLabel } from './controls.ts';
import { createDoomWatch, watchDoom } from './doom.ts';
import { fastForward } from './fastforward.ts';
import { createControls } from './input.ts';
import { DEFAULT_MUTATORS, carryCap, createMatch, isCuffMode, recordRound } from './match.ts';
import type { Match, Mutators } from './match.ts';
import { createMenu, pressMenu, teamGroups } from './menu.ts';
import { RESULT_KEY_SECONDS, Renderer } from './render/renderer.ts';
import { loadSprites } from './render/sprites.ts';
import { SETTINGS_KEY, restoreSettings, settingsText } from './settings.ts';
import { cpuInput, createCpu } from './sim/ai.ts';
import type { Cpu } from './sim/ai.ts';
import { createWorld, isLit, isSitting, step } from './sim/world.ts';
import type { GameMode, HurryKind, SeatKind, World } from './sim/world.ts';

const TICK = 1 / TICK_HZ;
/** Stop the music: the clock ticks every this many ticks while everyone runs for a cushion. */
const TICK_STOP_CLOCK = 30;

async function boot(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const renderer = new Renderer(canvas, await loadSprites());
  const controls = createControls(window);

  // The join screen comes back as it was left on this machine, and so does sound off or on:
  // both are written to localStorage whenever they change. A browser may refuse to store
  // anything (a private window, storage switched off); then every visit starts afresh.
  const defaults = createMenu();
  const menu = createMenu();
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(SETTINGS_KEY);
  } catch {
    // Nothing remembered.
  }
  let muted = restoreSettings(menu, stored);
  let saved = settingsText(menu, muted);
  const saveSettings = (): void => {
    const text = settingsText(menu, muted);
    if (text === saved) return;
    saved = text;
    try {
      localStorage.setItem(SETTINGS_KEY, text);
    } catch {
      // Nothing to remember it in.
    }
  };

  const audio = createAudio(muted);
  window.addEventListener('resize', () => renderer.resize());
  // M: sound off and on.
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    muted = audio.toggleMute();
    saveSettings();
  });

  // `?seed=123` replays one particular arena; otherwise every round is different.
  // `?seats=hcco` skips the title and the join screen: one letter a seat, h human, c CPU,
  // o off. With it: `&rounds=2` the rounds to win, `&level=4` the CPU level, `&mode=ctf`
  // capture the flag and `&mode=keg` powder keg, `&hurry=music` stop the music instead of
  // the closing arena, `&teams=0101` who is with whom (a group number a seat), `&cuffs=1`
  // the cuff mode mutator, `&chain=3` how many tiles long a chain is, `&events=0` no random
  // events, `&event=cuffs` the cuff mode random event for certain (where it can happen at
  // all), and `&cap=0` no dunce cap. What the address leaves out is the game's own choice, not the remembered one:
  // an address plays the same for everyone.
  const params = new URLSearchParams(location.search);
  const seedParam = params.get('seed');
  const newSeed = (): number => (seedParam !== null ? Number(seedParam) >>> 0 : (Math.random() * 2 ** 32) >>> 0);

  let screen: 'title' | 'menu' | 'round' = 'title';
  let match: Match = createMatch(defaults.seats, defaults.roundsToWin, defaults.cpuLevel);
  let world: World = createWorld(0, match.seats);
  let cpus: Cpu[] = [];
  // Who looks doomed (their eyes gone wide): for the screen, kept outside the world.
  let doom = createDoomWatch();
  // Fast forward: FAST_FORWARD.speed while every human is out and one of them holds a
  // button down, otherwise 1 (src/fastforward.ts). Decided afresh every frame.
  let speed = 1;
  let overSince = 0;
  // The title's tune, for when sound is allowed; a round started from the address bar changes it.
  audio.music('musicMenu');

  const startRound = (): void => {
    const seed = newSeed();
    world = createWorld(seed, match.seats, {
      mode: match.mode,
      hurry: match.hurry,
      teams: match.teams,
      cuffMode: isCuffMode(match),
      cuffReach: match.mutators.chainLength,
      dunceCap: match.mutators.dunceCap,
      cap: match.cap,
    });
    cpus = world.players.filter((p) => p.cpu).map((p) => createCpu(seed, p.id, match.cpuLevel));
    doom = createDoomWatch();
    renderer.reset();
    controls.clearPresses();
    audio.musicRate(1);
    audio.music('musicBattle');
  };

  const startMatch = (
    seats: readonly SeatKind[],
    roundsToWin: number,
    cpuLevel: number,
    mode: GameMode = 'battle',
    teams: readonly number[] = [0, 1, 2, 3],
    mutators: Readonly<Mutators> = DEFAULT_MUTATORS,
    hurry: HurryKind = 'blocks',
    roll: number = Math.random() * 100,
  ): void => {
    match = createMatch(seats, roundsToWin, cpuLevel, mode, teams, mutators, roll, hurry);
    screen = 'round';
    startRound();
  };

  const seatsParam = params.get('seats');
  if (seatsParam !== null) {
    const kinds: Record<string, SeatKind> = { h: 'human', c: 'cpu' };
    const seats = Array.from({ length: SEATS }, (_, n) => kinds[seatsParam[n] ?? 'o'] ?? 'off');
    const teamsParam = params.get('teams') ?? '0123';
    const teams = Array.from({ length: SEATS }, (_, n) => Number(teamsParam[n] ?? n) || 0);
    if (seats.filter((s) => s !== 'off').length >= 2) {
      const modeParam = params.get('mode');
      const mode: GameMode = modeParam === 'ctf' || modeParam === 'keg' ? modeParam : 'battle';
      const hurry: HurryKind = params.get('hurry') === 'music' ? 'music' : 'blocks';
      const chain = Number(params.get('chain'));
      const mutators: Mutators = {
        cuffMode: params.get('cuffs') === '1',
        chainLength: Number.isInteger(chain) && chain >= CHAIN_LENGTH_MIN && chain <= CHAIN_LENGTH_MAX ? chain : DEFAULT_MUTATORS.chainLength,
        randomEvents: params.get('events') !== '0',
        dunceCap: params.get('cap') !== '0',
      };
      const roll = params.get('event') === 'cuffs' ? 0 : Math.random() * 100;
      startMatch(seats, Number(params.get('rounds')) || defaults.roundsToWin, Number(params.get('level')) || defaults.cpuLevel, mode, teams, mutators, hurry, roll);
    }
  }

  // Any key or button: on from the title; and on from the result window to the next
  // round, or back to the join screen once the match is won.
  controls.onAnyPress = () => {
    // A browser allows sound only once a key or button has been pressed: this is it.
    audio.unlock();
    if (screen === 'title') {
      screen = 'menu';
      controls.clearPresses();
      audio.play('menuPick');
      return;
    }
    // Until "PRESS ANY KEY" shows, a press does nothing: mashing the bomb key does not skip the score.
    if (screen !== 'round' || world.phase !== 'over' || performance.now() - overSince < RESULT_KEY_SECONDS * 1000) return;
    if (match.champion === null) {
      startRound();
    } else {
      screen = 'menu';
      controls.clearPresses();
      audio.music('musicMenu');
    }
  };

  let last = performance.now();
  let owed = 0;
  const frame = (now: number): void => {
    controls.poll();
    speed = screen === 'round' && fastForward(world, controls.held(match.seats)) ? FAST_FORWARD.speed : 1;
    owed += Math.min(0.1, (now - last) / 1000) * speed;
    last = now;

    if (screen === 'menu') {
      owed = 0;
      for (const press of controls.takeMenu()) {
        const start = pressMenu(menu, press);
        saveSettings();
        if (start) {
          audio.play('menuStart');
          startMatch(menu.seats, menu.roundsToWin, menu.cpuLevel, menu.mode, teamGroups(menu), menu.mutators, menu.hurry);
          break;
        }
        audio.play(press === 'up' || press === 'down' ? 'menuMove' : 'menuPick');
      }
    }
    if (screen === 'title') {
      owed = 0;
      renderer.drawTitle(now / 1000);
    } else if (screen === 'menu') {
      const labels = assignControls(menu.seats, controls.pads()).map((c) => (c ? controlsLabel(c) : null));
      renderer.drawMenu(menu, labels, now / 1000);
    } else {
      // Fixed 60 Hz simulation, however fast the screen refreshes (180 Hz in fast forward).
      while (owed >= TICK) {
        owed -= TICK;
        if (world.phase === 'over') continue;
        const inputs = controls.take(match.seats);
        for (const cpu of cpus) inputs[cpu.seat] = cpuInput(world, cpu);
        step(world, inputs);
        watchDoom(doom, world);
        renderer.handleEvents(world);
        audio.playEvents(world.events);
        // "READY" as the round opens, "GO!" as the word comes up. Cuff mode, first shown
        // over "READY" as the match opens, clinks.
        if (world.tick === 1) audio.play('ready');
        if (world.tick === 1 && match.rounds === 0 && isCuffMode(match)) audio.play('cuffs');
        if (world.tick === TUNING.roundStartTicks - 31) audio.play('go');
        // The round's tune stops while the music is stopped, with a clock ticking twice a
        // second, and in powder keg while the fuses burn, for their hiss.
        audio.music(isSitting(world) || isLit(world) ? null : 'musicBattle');
        if (isSitting(world) && world.sitTicks < TUNING.musicSitTicks && world.sitTicks % TICK_STOP_CLOCK === 0) {
          audio.play('tick', (world.sitTicks / TICK_STOP_CLOCK) % 2 === 0 ? 1 : 0.6);
        }
        for (const e of world.events) {
          if (e.type !== 'roundOver') continue;
          recordRound(match, e.winner);
          carryCap(match, world.cap);
          overSince = now;
          // The round's music stops for one jingle: match won, flag captured, round won, or nobody's.
          audio.music(null);
          audio.play(match.champion !== null ? 'match' : world.scored >= 0 ? 'capture' : e.winner === null ? 'draw' : 'win');
        }
      }
      // The result window is drawn by the renderer, on the game screen itself.
      renderer.draw(world, match, doom.doomed, world.phase === 'over' ? 1 : owed / TICK, now / 1000, speed);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // Handy from the browser console, and used by the smoke test.
  Object.assign(window, {
    game: {
      get screen(): string {
        return screen;
      },
      get menu() {
        return menu;
      },
      get match(): Match {
        return match;
      },
      get world(): World {
        return world;
      },
      /** By seat: who looks doomed. */
      get doomed(): readonly boolean[] {
        return doom.doomed;
      },
      /** 1, or FAST_FORWARD.speed while the round is fast-forwarded (a button held down). */
      get speed(): number {
        return speed;
      },
      /** [decoded, in all]. */
      get sounds(): [number, number] {
        return audio.loaded();
      },
      get muted(): boolean {
        return muted;
      },
      startMatch,
    },
  });
}

void boot();
