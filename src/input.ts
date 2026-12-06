import { DOWN, LEFT, RIGHT, UP } from './sim/world.ts';
import type { Dir, PlayerInput } from './sim/world.ts';

/** Player one: arrow keys to move, Z X C V as the four action buttons. */
const MOVE_KEYS: Record<string, Dir> = {
  ArrowUp: UP,
  ArrowRight: RIGHT,
  ArrowDown: DOWN,
  ArrowLeft: LEFT,
};

/**
 * Z lays a bomb. X, C and V are player one's other three buttons; nothing uses them
 * yet (they are for kicking, throwing and remote detonation once those pickups work),
 * but they are already claimed so the browser does not act on them.
 */
const BOMB_KEY = 'KeyZ';
const SPARE_KEYS = new Set(['KeyX', 'KeyC', 'KeyV']);

export interface Keyboard {
  /** The input for the next tick. A bomb press is reported once, then cleared. */
  take(): PlayerInput;
  /** Forget a bomb press that has not been taken yet. */
  clearPresses(): void;
  /** Called on every fresh key press or mouse click. */
  onAnyPress: (() => void) | null;
}

export function createKeyboard(target: Window): Keyboard {
  /** Held movement keys, most recently pressed first. */
  const held: string[] = [];
  let bombPressed = false;

  const keyboard: Keyboard = {
    take() {
      const dirs = held.map((code) => MOVE_KEYS[code]!);
      const input = { dirs, bomb: bombPressed };
      bombPressed = false;
      return input;
    },
    clearPresses() {
      bombPressed = false;
    },
    onAnyPress: null,
  };

  target.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const isMove = e.code in MOVE_KEYS;
    const isButton = e.code === BOMB_KEY || SPARE_KEYS.has(e.code);
    if (isMove || isButton) e.preventDefault(); // no page scrolling, no find-as-you-type
    if (e.repeat) return;
    if (isMove && !held.includes(e.code)) held.unshift(e.code);
    if (e.code === BOMB_KEY) bombPressed = true;
    keyboard.onAnyPress?.();
  });

  target.addEventListener('keyup', (e) => {
    const i = held.indexOf(e.code);
    if (i >= 0) held.splice(i, 1);
  });

  // Keys released while the window is in the background never send keyup.
  target.addEventListener('blur', () => {
    held.length = 0;
    bombPressed = false;
  });

  target.addEventListener('pointerdown', () => keyboard.onAnyPress?.());

  return keyboard;
}
