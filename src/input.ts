/**
 * Keyboards and gamepads. Each device keeps its held directions (most recent first) and
 * its four buttons; `take` turns the devices of each human seat into simulation input,
 * and every press is also offered to the join screen.
 */

import { SEATS } from './config.ts';
import { assignControls } from './controls.ts';
import type { MenuPress } from './menu.ts';
import { DOWN, LEFT, RIGHT, UP } from './sim/world.ts';
import type { Dir, PlayerInput, SeatKind } from './sim/world.ts';

/**
 * The four buttons, in this order everywhere: lay a bomb, mitt (punch the bomb in front of
 * you), remote (set off a bomb), stop a kicked bomb.
 */
const BUTTONS = 4;

interface KeySet {
  move: Record<string, Dir>;
  buttons: readonly string[];
}

/** Player one: arrow keys and Z X C V. The second set sits clear of both of player one's hands. */
const KEY_SETS: readonly KeySet[] = [
  { move: { ArrowUp: UP, ArrowRight: RIGHT, ArrowDown: DOWN, ArrowLeft: LEFT }, buttons: ['KeyZ', 'KeyX', 'KeyC', 'KeyV'] },
  { move: { KeyI: UP, KeyL: RIGHT, KeyK: DOWN, KeyJ: LEFT }, buttons: ['KeyQ', 'KeyW', 'KeyE', 'KeyR'] },
];

/**
 * Gamepads, standard mapping: d-pad or left stick to move; the bottom face button lays a
 * bomb, the left one is the mitt, the top one the remote, the right one stops a kick.
 */
const PAD_BUTTONS = [0, 2, 3, 1] as const;
const PAD_DPAD = [12, 15, 13, 14] as const; // up, right, down, left
const PAD_START = 9;
const STICK_THRESHOLD = 0.5;
const MAX_PADS = 4;

const MENU_DIRS: Record<Dir, MenuPress> = { [UP]: 'up', [RIGHT]: 'right', [DOWN]: 'down', [LEFT]: 'left' };

class Device {
  /** Held directions, most recently pressed first. */
  readonly dirs: Dir[] = [];
  readonly down: boolean[] = new Array<boolean>(BUTTONS).fill(false);
  /** Buttons that went down since the last `take`. */
  readonly pressed: boolean[] = new Array<boolean>(BUTTONS).fill(false);

  /** Returns true if this is a fresh press. */
  setDir(dir: Dir, on: boolean): boolean {
    const at = this.dirs.indexOf(dir);
    if (on && at < 0) {
      this.dirs.unshift(dir);
      return true;
    }
    if (!on && at >= 0) this.dirs.splice(at, 1);
    return false;
  }

  /** Returns true if this is a fresh press. */
  setButton(n: number, on: boolean): boolean {
    const fresh = on && !this.down[n];
    this.down[n] = on;
    if (fresh) this.pressed[n] = true;
    return fresh;
  }

  clearPresses(): void {
    this.pressed.fill(false);
  }

  release(): void {
    this.dirs.length = 0;
    this.down.fill(false);
    this.pressed.fill(false);
  }
}

export interface Controls {
  /** Read the gamepads. Call once a frame, before `take` or `takeMenu`. */
  poll(): void;
  /** Input for the next tick, by seat; undefined for seats without a human. Presses are reported once. */
  take(seats: readonly SeatKind[]): (PlayerInput | undefined)[];
  /** By seat: one of the four buttons is held down right now (false for seats without a human). */
  held(seats: readonly SeatKind[]): boolean[];
  /** Presses for the join screen since the last call, from every device. */
  takeMenu(): MenuPress[];
  /** Forget presses that have not been taken yet. */
  clearPresses(): void;
  /** Indices of the connected gamepads. */
  pads(): number[];
  /** Called on every fresh key press, button press or mouse click. */
  onAnyPress: (() => void) | null;
}

export function createControls(target: Window): Controls {
  const keyboards = KEY_SETS.map(() => new Device());
  const gamepads = Array.from({ length: MAX_PADS }, () => new Device());
  const padStart = new Array<boolean>(MAX_PADS).fill(false);
  let connected: number[] = [];
  let menu: MenuPress[] = [];

  /** By seat: the keyboard set and gamepad it plays with (none for seats without a human). */
  const devicesBySeat = (seats: readonly SeatKind[]): Device[][] =>
    assignControls(seats, connected).map((c) => {
      const devices: Device[] = [];
      if (c?.keys != null) devices.push(keyboards[c.keys]!);
      if (c?.pad != null) devices.push(gamepads[c.pad]!);
      return devices;
    });

  const controls: Controls = {
    poll() {
      const found: number[] = [];
      let list: ReturnType<Navigator['getGamepads']> = [];
      try {
        if (typeof navigator.getGamepads === 'function') list = navigator.getGamepads();
      } catch {
        // Not allowed here (a page policy, an insecure context): play with the keys.
      }
      for (const pad of list) {
        if (!pad || !pad.connected || pad.index >= MAX_PADS) continue;
        found.push(pad.index);
        const device = gamepads[pad.index]!;
        const pressed = (n: number): boolean => pad.buttons[n]?.pressed === true;
        const x = pad.axes[0] ?? 0;
        const y = pad.axes[1] ?? 0;
        const want = [y < -STICK_THRESHOLD, x > STICK_THRESHOLD, y > STICK_THRESHOLD, x < -STICK_THRESHOLD];
        let fresh = false;
        for (const dir of [UP, RIGHT, DOWN, LEFT] as const) {
          if (device.setDir(dir, want[dir]! || pressed(PAD_DPAD[dir]))) {
            menu.push(MENU_DIRS[dir]);
            fresh = true;
          }
        }
        for (let n = 0; n < BUTTONS; n++) {
          if (device.setButton(n, pressed(PAD_BUTTONS[n]!))) {
            if (n === 0) menu.push('confirm');
            fresh = true;
          }
        }
        const start = pressed(PAD_START);
        if (start && !padStart[pad.index]) {
          menu.push('confirm');
          fresh = true;
        }
        padStart[pad.index] = start;
        if (fresh) controls.onAnyPress?.();
      }
      // A gamepad that has gone away lets go of everything.
      for (const index of connected) if (!found.includes(index)) gamepads[index]!.release();
      connected = found;
    },

    take(seats) {
      const assigned = assignControls(seats, connected);
      const bySeat = devicesBySeat(seats);
      const inputs: (PlayerInput | undefined)[] = [];
      for (let seat = 0; seat < SEATS; seat++) {
        if (!assigned[seat]) {
          inputs.push(undefined);
          continue;
        }
        const devices = bySeat[seat]!;
        const dirs: Dir[] = [];
        for (const d of devices) for (const dir of d.dirs) if (!dirs.includes(dir)) dirs.push(dir);
        inputs.push({
          dirs,
          bomb: devices.some((d) => d.pressed[0]),
          punch: devices.some((d) => d.pressed[1]),
          detonate: devices.some((d) => d.pressed[2]),
          stop: devices.some((d) => d.pressed[3]),
        });
      }
      controls.clearPresses();
      return inputs;
    },

    held(seats) {
      return devicesBySeat(seats).map((devices) => devices.some((d) => d.down.some(Boolean)));
    },

    takeMenu() {
      const presses = menu;
      menu = [];
      return presses;
    },

    clearPresses() {
      for (const d of keyboards) d.clearPresses();
      for (const d of gamepads) d.clearPresses();
      menu = [];
    },

    pads: () => connected,
    onAnyPress: null,
  };

  target.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    let ours = e.code === 'Enter';
    KEY_SETS.forEach((set, n) => {
      const device = keyboards[n]!;
      const dir = set.move[e.code];
      const button = set.buttons.indexOf(e.code);
      if (dir === undefined && button < 0) return;
      ours = true;
      if (e.repeat) return;
      if (dir !== undefined && device.setDir(dir, true)) menu.push(MENU_DIRS[dir]);
      if (button >= 0 && device.setButton(button, true) && button === 0) menu.push('confirm');
    });
    if (ours) e.preventDefault(); // no page scrolling, no find-as-you-type
    if (e.repeat) return;
    if (e.code === 'Enter') menu.push('confirm');
    controls.onAnyPress?.();
  });

  target.addEventListener('keyup', (e) => {
    KEY_SETS.forEach((set, n) => {
      const dir = set.move[e.code];
      if (dir !== undefined) keyboards[n]!.setDir(dir, false);
      const button = set.buttons.indexOf(e.code);
      if (button >= 0) keyboards[n]!.setButton(button, false);
    });
  });

  // Keys released while the window is in the background never send keyup.
  target.addEventListener('blur', () => {
    for (const d of keyboards) d.release();
  });

  target.addEventListener('pointerdown', () => controls.onAnyPress?.());

  return controls;
}
