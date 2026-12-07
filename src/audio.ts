/**
 * Sound: effects and music, played with WebAudio. The files are inlined by the build like
 * the sprites. The simulation knows nothing of this: it lists what happened each tick, and
 * `playEvents` turns that list into sound.
 *
 * A browser lets a page make sound only after a key or button press, so nothing is set up
 * until `unlock` is called from one; whatever was asked for before that is remembered
 * (the music) or dropped (effects).
 */

import musicBattleUrl from './assets/audio/music_battle.mp3';
import musicMenuUrl from './assets/audio/music_menu.mp3';
import blastUrl from './assets/audio/sfx_blast.mp3';
import bombUrl from './assets/audio/sfx_bomb.mp3';
import beepUrl from './assets/audio/sfx_beep.mp3';
import bounceUrl from './assets/audio/sfx_bounce.mp3';
import captureUrl from './assets/audio/sfx_capture.mp3';
import clankUrl from './assets/audio/sfx_clank.mp3';
import crateUrl from './assets/audio/sfx_crate.mp3';
import cuffsUrl from './assets/audio/sfx_cuffs.mp3';
import drawUrl from './assets/audio/sfx_draw.mp3';
import flagJumpUrl from './assets/audio/sfx_flag_jump.mp3';
import flagLandUrl from './assets/audio/sfx_flag_land.mp3';
import goUrl from './assets/audio/sfx_go.mp3';
import hissUrl from './assets/audio/sfx_hiss.mp3';
import hurryUrl from './assets/audio/sfx_hurry.mp3';
import jinxUrl from './assets/audio/sfx_jinx.mp3';
import kickUrl from './assets/audio/sfx_kick.mp3';
import knockoutUrl from './assets/audio/sfx_knockout.mp3';
import matchUrl from './assets/audio/sfx_match.mp3';
import menuMoveUrl from './assets/audio/sfx_menu_move.mp3';
import menuPickUrl from './assets/audio/sfx_menu_pick.mp3';
import menuStartUrl from './assets/audio/sfx_menu_start.mp3';
import pickupUrl from './assets/audio/sfx_pickup.mp3';
import pomfUrl from './assets/audio/sfx_pomf.mp3';
import punchUrl from './assets/audio/sfx_punch.mp3';
import readyUrl from './assets/audio/sfx_ready.mp3';
import remoteUrl from './assets/audio/sfx_remote.mp3';
import respawnUrl from './assets/audio/sfx_respawn.mp3';
import scratchUrl from './assets/audio/sfx_scratch.mp3';
import shieldUrl from './assets/audio/sfx_shield.mp3';
import suddenUrl from './assets/audio/sfx_sudden.mp3';
import tickUrl from './assets/audio/sfx_tick.mp3';
import timeupUrl from './assets/audio/sfx_timeup.mp3';
import unlockUrl from './assets/audio/sfx_unlock.mp3';
import wallUrl from './assets/audio/sfx_wall.mp3';
import winUrl from './assets/audio/sfx_win.mp3';
import type { GameEvent } from './sim/world.ts';

const SOUNDS = {
  beep: beepUrl,
  blast: blastUrl,
  bomb: bombUrl,
  bounce: bounceUrl,
  capture: captureUrl,
  clank: clankUrl,
  crate: crateUrl,
  cuffs: cuffsUrl,
  draw: drawUrl,
  flagJump: flagJumpUrl,
  flagLand: flagLandUrl,
  go: goUrl,
  hiss: hissUrl,
  hurry: hurryUrl,
  jinx: jinxUrl,
  kick: kickUrl,
  knockout: knockoutUrl,
  match: matchUrl,
  menuMove: menuMoveUrl,
  menuPick: menuPickUrl,
  menuStart: menuStartUrl,
  pickup: pickupUrl,
  pomf: pomfUrl,
  punch: punchUrl,
  ready: readyUrl,
  remote: remoteUrl,
  respawn: respawnUrl,
  scratch: scratchUrl,
  shield: shieldUrl,
  sudden: suddenUrl,
  tick: tickUrl,
  timeup: timeupUrl,
  unlock: unlockUrl,
  wall: wallUrl,
  win: winUrl,
  musicMenu: musicMenuUrl,
  musicBattle: musicBattleUrl,
};

export type SoundName = keyof typeof SOUNDS;
export type MusicName = 'musicMenu' | 'musicBattle';

/** How loud things are, 0..1. Music sits under the effects. */
const MASTER = 0.8;
const MUSIC = 0.45;
/**
 * The length of each tune's loop, in seconds: 16 bars at 120 beats a minute, 32 bars at
 * 150. A new lap starts exactly this long after the last, so the beat never slips; the
 * file runs on a little past the loop and fades out, under the start of the next lap.
 * (Not read off the file: its length includes that tail, and a decoder may add a little.)
 */
const LOOP_SECONDS: Record<MusicName, number> = { musicMenu: 32, musicBattle: 51.2 };
/**
 * Seconds over which the player turns a lap down once the next has started. The file's own
 * tail fades too, but it begins at full level with the next bar's first beat in it, and
 * that beat would otherwise sound twice.
 */
const LAP_FADE = 0.2;
/** A sample this far from zero counts as sound, when looking for where a file really starts. */
const SILENCE = 0.003;
/** The same effect is not started twice within this many seconds: ten blasts in a tick are one bang. */
const SAME_SOUND_GAP = 0.04;
/** How much faster the music plays when time is short. */
export const HURRY_RATE = 1.12;

export interface Audio {
  /** Call from a key or button press: sets everything up the first time. */
  unlock(): void;
  /** Play an effect once. `volume` is 0..1. */
  play(name: SoundName, volume?: number): void;
  /** Loop this track (or silence, for null). Asking for the track already playing changes nothing. */
  music(name: MusicName | null): void;
  /** How fast the music plays: 1, or more when time is short. */
  musicRate(rate: number): void;
  /** The sounds for what happened in the simulation this tick. */
  playEvents(events: readonly GameEvent[]): void;
  /** Everything off, or on again. Returns the new state. */
  toggleMute(): boolean;
  /** How many of the sounds are decoded and ready, and how many there are. */
  loaded(): [number, number];
}

function bytesOf(dataUrl: string): ArrayBuffer {
  const raw = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}

/** @param muted start with everything off (M, as it was left last visit) */
export function createAudio(muted = false): Audio {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let musicGain: GainNode | null = null;
  const buffers = new Map<SoundName, AudioBuffer>();
  /** Seconds of silence at the front of each decoded file. None, if the decoder trims what the MP3 encoder padded; some, if it does not. */
  const leads = new Map<SoundName, number>();
  const lastPlayed = new Map<SoundName, number>();

  /** The track that should be playing, what is playing, and the timer that queues its next lap. */
  let wanted: MusicName | null = null;
  let playing: MusicName | null = null;
  let voices: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
  let lapTimer = 0;
  let rate = 1;

  const stopMusic = (): void => {
    window.clearTimeout(lapTimer);
    for (const v of voices) {
      v.gain.gain.cancelScheduledValues(ctx!.currentTime);
      v.gain.gain.setValueAtTime(v.gain.gain.value, ctx!.currentTime);
      v.gain.gain.linearRampToValueAtTime(0, ctx!.currentTime + 0.25);
      v.source.stop(ctx!.currentTime + 0.3);
    }
    voices = [];
    playing = null;
  };

  /** Start one lap of the track at `when` (fading in over `fade` seconds, if given) and book the next. */
  const lap = (name: MusicName, when: number, fade: number): void => {
    const buffer = buffers.get(name);
    const c = ctx;
    if (!c || !musicGain || !buffer) return;
    const source = c.createBufferSource();
    const gain = c.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(gain).connect(musicGain);
    gain.gain.setValueAtTime(fade > 0 ? 0 : 1, when);
    if (fade > 0) gain.gain.linearRampToValueAtTime(1, when + fade);
    // From where the sound really starts, to the end of the file: the loop and its tail.
    source.start(when, leads.get(name) ?? 0);
    const voice = { source, gain };
    voices.push(voice);
    source.onended = () => {
      voices = voices.filter((v) => v !== voice);
    };
    // The next lap comes in on the bar line, at full level, while this one's tail dies away.
    const next = when + LOOP_SECONDS[name] / rate;
    gain.gain.setValueAtTime(1, next);
    gain.gain.linearRampToValueAtTime(0, next + LAP_FADE);
    lapTimer = window.setTimeout(() => {
      if (playing === name) lap(name, next, 0);
    }, Math.max(0, (next - c.currentTime - 0.3) * 1000));
  };

  const startMusic = (): void => {
    if (!ctx || wanted === playing) return;
    stopMusic();
    if (wanted === null || !buffers.has(wanted)) return;
    playing = wanted;
    lap(wanted, ctx.currentTime + 0.05, 0.3);
  };

  const audio: Audio = {
    unlock() {
      if (ctx) {
        if (ctx.state === 'suspended') void ctx.resume();
        return;
      }
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return; // no sound in this browser: the game plays on without
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : MASTER;
      master.connect(ctx.destination);
      musicGain = ctx.createGain();
      musicGain.gain.value = MUSIC;
      musicGain.connect(master);
      for (const name of Object.keys(SOUNDS) as SoundName[]) {
        void ctx
          .decodeAudioData(bytesOf(SOUNDS[name]))
          .then((buffer) => {
            const samples = buffer.getChannelData(0);
            let first = 0;
            while (first < samples.length && Math.abs(samples[first]!) < SILENCE) first++;
            // More than a fifth of a second of nothing is not padding: leave such a file alone.
            leads.set(name, first < buffer.sampleRate / 5 ? first / buffer.sampleRate : 0);
            buffers.set(name, buffer);
            if (name === wanted) startMusic();
          })
          .catch(() => {
            // A file this browser cannot decode: that one sound stays silent.
          });
      }
    },

    play(name, volume = 1) {
      const buffer = buffers.get(name);
      if (!ctx || !master || !buffer || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      if (now - (lastPlayed.get(name) ?? -1) < SAME_SOUND_GAP) return;
      lastPlayed.set(name, now);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      if (volume === 1) {
        source.connect(master);
      } else {
        const gain = ctx.createGain();
        gain.gain.value = volume;
        source.connect(gain).connect(master);
      }
      source.start(0, leads.get(name) ?? 0);
    },

    music(name) {
      wanted = name;
      startMusic();
    },

    musicRate(next) {
      if (next === rate) return;
      rate = next;
      // Simplest and click-free: start the track again at the new speed.
      if (ctx && playing !== null) {
        const name = playing;
        stopMusic();
        playing = name;
        lap(name, ctx.currentTime + 0.05, 0.3);
      }
    },

    playEvents(events) {
      for (const e of events) {
        switch (e.type) {
          case 'bombPlaced':
            audio.play('bomb');
            break;
          case 'explosion':
            audio.play('blast');
            break;
          case 'crateGone':
            audio.play('crate', 0.7);
            break;
          case 'pickup':
            // A jinx has its own sound, on 'jinxed', and cuffs theirs on 'cuffed'.
            if (e.kind !== 'jinx' && e.kind !== 'cuffs') audio.play('pickup');
            break;
          case 'cuffed':
            audio.play('cuffs');
            break;
          case 'chainTaut':
            audio.play('clank', 0.8);
            break;
          case 'uncuffed':
            audio.play('unlock', 0.7);
            break;
          case 'jinxed':
            audio.play('jinx');
            break;
          case 'kick':
            audio.play('kick');
            break;
          case 'punch':
            audio.play('punch', e.hit ? 1 : 0.4);
            break;
          case 'bounce':
            audio.play('bounce');
            break;
          // The flop has no sounds of its own yet. Off the ground: the punch's rising
          // whoosh, quieter. Down on the belly: the flag's soft thump on the grass. Into
          // somebody: the wall block's thud, quieter.
          case 'dive':
            audio.play('punch', 0.5);
            break;
          case 'flop':
            audio.play('flagLand');
            break;
          case 'tackle':
            audio.play('wall', 0.5);
            break;
          // The Mitt finding a player has no 'thwock' of its own yet: the wall block's
          // thud, as well as the punch's whoosh.
          case 'punched':
            audio.play('wall', 0.9);
            break;
          case 'bombLanded':
            audio.play('bounce', 0.6);
            break;
          case 'detonate':
            audio.play('remote');
            break;
          case 'shieldUsed':
            audio.play('shield');
            break;
          case 'shieldBlocked':
            audio.play('shield', 0.6);
            break;
          case 'hurry':
            audio.play('hurry');
            audio.musicRate(HURRY_RATE);
            break;
          case 'suddenDeath':
            audio.play('sudden');
            audio.musicRate(HURRY_RATE);
            break;
          // Stop the music: a record scratch as the tune stops (main.ts stops it, and ticks
          // the clock through the silence), and a soft pomf as somebody sits down.
          case 'musicStop':
            audio.play('scratch');
            break;
          case 'cushionTaken':
            audio.play('pomf');
            break;
          // Powder keg: as the bombs light, the hiss of every fuse burning (main.ts stops the
          // tune until the blast), and a beep for each second of it counted out loud.
          case 'kegCount':
            audio.play('beep');
            break;
          case 'kegLight':
            audio.play('hiss');
            break;
          case 'timeUp':
            audio.play('timeup');
            break;
          case 'wallDrop':
            audio.play('wall', 0.7);
            break;
          case 'crateCracked':
            // No sound of its own yet: the wall block's thud, quieter.
            audio.play('wall', 0.5);
            break;
          case 'flagJump':
            audio.play('flagJump');
            break;
          case 'flagLand':
            audio.play('flagLand');
            break;
          // Jinx football borrows the flag's: the jump, and a softer thump coming down.
          case 'jinxJump':
            audio.play('flagJump');
            break;
          case 'jinxLand':
            audio.play('flagLand', 0.6);
            break;
          case 'respawn':
            audio.play('respawn');
            break;
          case 'death':
            audio.play('knockout');
            break;
          // The dunce cap: on to somebody's head (the sad trombone it should have is not
          // made yet: the shrugging jingle of a drawn round stands in), and off again (the
          // party toot likewise: the pop of coming back).
          case 'capOn':
            audio.play('draw', 0.8);
            break;
          case 'capOff':
            audio.play('respawn');
            break;
          // Too quiet a thing for a sound of its own, or (a capture, the end of a round)
          // played by whoever knows the score, as the one jingle that ends the round.
          case 'capture':
          case 'noBomb': // the moth that flutters out says it all
          case 'crateBurning':
          case 'itemBurned':
          case 'itemDropped':
          case 'jinxOver':
          case 'roundOver':
          case 'cushionFreed': // getting up makes no sound
          case 'musicOn': // the tune itself comes back
            break;
          default:
            e satisfies never;
        }
      }
    },

    toggleMute() {
      muted = !muted;
      if (ctx && master) master.gain.setTargetAtTime(muted ? 0 : MASTER, ctx.currentTime, 0.02);
      return muted;
    },

    loaded: () => [buffers.size, Object.keys(SOUNDS).length],
  };
  return audio;
}
