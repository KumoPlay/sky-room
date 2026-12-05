/**
 * Every sound in the game, as a recipe: plain numbers and [min, max] ranges.
 * Each time a sound plays, every range is rolled again, so no two placements
 * sound quite the same. No audio files: synth.ts (copied from Bubble Pop)
 * turns these layers into sound with the Web Audio API.
 *
 * Tweaking a sound: change the numbers below and listen (npm run dev).
 *   - freq: pitch in hertz. Higher = brighter. Phone speakers barely play below ~300 Hz.
 *   - gain: loudness of that layer, 0 to 1 (before the final soft limiter).
 *   - attack: seconds to reach full loudness. Very short = snappy.
 *   - decay: seconds to fade out. Longer = more ringing.
 *   - q: how narrow a filter is. Higher = more whistly; keep it low for soft sounds.
 * recipes.test.ts checks that nothing gets too loud, too sharp or too long.
 */
import type { Material } from '../content/format';
import { inRange, pickOne, type Rng } from './dice';

export type Range = readonly [number, number];

export interface Filter {
  type: 'lowpass' | 'bandpass' | 'highpass';
  freq: number;
  q: number;
  /** The filter glides here over the layer's length (for whooshes). */
  freqEnd?: number;
}

/** One part of a sound: a tone or a burst of noise, with a quick rise and a soft fade. */
export interface Layer {
  source: 'noise' | 'sine' | 'triangle';
  /** Seconds after the sound starts. */
  at: number;
  gain: number;
  attack: number;
  decay: number;
  /** Tone pitch in hertz (tones only). */
  freq?: number;
  /** The tone glides here over its length. */
  freqEnd?: number;
  filter?: Filter;
  /** A wobble in pitch: `rate` times a second, by `depth` (share of the pitch). */
  wobble?: { rate: number; depth: number };
}

export type Sound = Layer[];

/** A sound that keeps going while a finger is down (not used yet; kept for synth.ts). */
export interface HoldSpec {
  source: 'noise' | 'sine' | 'triangle';
  freq?: number;
  filter?: Filter;
  wobble?: { rate: number; depth: number };
  most: number;
}

/** Hard limits every rolled sound stays inside. Soft and pleasant, never harsh. */
export const SOUND_LIMITS = {
  gain: 0.5,
  toneFreq: 2800,
  filterFreq: 5000,
  minAttack: 0.001,
  maxLength: 2.5,
} as const;

/** Seconds from the start of a sound to the end of its last layer. */
export function soundLength(sound: Sound): number {
  return sound.reduce((end, layer) => Math.max(end, layer.at + layer.attack + layer.decay), 0);
}

const capTone = (freq: number) => Math.min(SOUND_LIMITS.toneFreq, freq);

// ─── Putting things down, by material ──────────────────────────────────────

/** Bigger things sound a little lower and fuller: pitch × (80 ÷ size) ^ this, within 0.75–1.3. */
export const SIZE_PITCH = 0.25;

export function sizePitch(size: number): number {
  return Math.min(1.3, Math.max(0.75, (80 / Math.max(10, size)) ** SIZE_PITCH));
}

export const placeRecipes = {
  /** A soft wooden knock with a little hollow ring. */
  wood: {
    knock: { freq: [300, 380] as Range, drop: 0.75, gain: [0.15, 0.19] as Range, decay: [0.07, 0.1] as Range },
    hollow: { ratio: 2.6, gain: 0.08, decay: 0.05 },
    tap: { freq: [900, 1300] as Range, q: 1.2, gain: [0.13, 0.18] as Range, decay: [0.02, 0.035] as Range },
  },
  /** A cushy thud and a whisper of cloth. */
  fabric: {
    thud: { cutoff: [450, 750] as Range, gain: [0.32, 0.42] as Range, decay: [0.08, 0.12] as Range },
    body: { freq: [170, 230] as Range, drop: 0.7, gain: 0.2, decay: 0.07 },
    rustle: { freq: [1400, 2000] as Range, q: 0.8, gain: 0.06, decay: 0.05 },
  },
  /** A tiny tick and a clear, quiet ring. */
  glass: {
    tick: { freq: [2600, 3600] as Range, q: 1.5, gain: [0.28, 0.36] as Range, decay: [0.008, 0.014] as Range },
    ring: { freq: [1700, 2200] as Range, gain: [0.1, 0.13] as Range, decay: [0.25, 0.4] as Range },
    overtone: { ratio: 1.5, gain: 0.04, decay: 0.2 },
  },
  /** A soft tap and a papery rustle. */
  paper: {
    tap: { cutoff: [700, 1000] as Range, gain: [0.38, 0.46] as Range, decay: [0.03, 0.05] as Range },
    rustle: { freq: [1800, 2600] as Range, q: 0.9, gain: [0.2, 0.26] as Range, decay: [0.04, 0.07] as Range },
    second: { delay: [0.03, 0.06] as Range, gain: 0.6 },
  },
  /** A small "tink" that rings a little. */
  metal: {
    tick: { freq: [2200, 3000] as Range, q: 1.4, gain: [0.28, 0.34] as Range, decay: [0.008, 0.012] as Range },
    ring: { freq: [1150, 1450] as Range, gain: [0.1, 0.12] as Range, decay: [0.3, 0.45] as Range },
    overtone: { ratio: 2.4, gain: 0.035, decay: 0.25 },
  },
  /** A gentle clack, like a mug set on a shelf. */
  ceramic: {
    clack: { freq: [1800, 2400] as Range, q: 1.3, gain: [0.19, 0.24] as Range, decay: [0.015, 0.025] as Range },
    tone: { freq: [850, 1100] as Range, gain: [0.12, 0.16] as Range, decay: [0.1, 0.16] as Range },
    overtone: { ratio: 1.6, gain: 0.05, decay: 0.08 },
  },
};

const noise = (at: number, gain: number, decay: number, filter: Filter, attack = 0.002): Layer => ({ source: 'noise', at, gain, attack, decay, filter });
const tone = (at: number, gain: number, decay: number, freq: number, freqEnd?: number, attack = 0.003): Layer => ({
  source: 'sine',
  at,
  gain,
  attack,
  decay,
  freq: capTone(freq),
  ...(freqEnd ? { freqEnd: capTone(freqEnd) } : {}),
});

/** The sound of a thing settling into place. `size` is its longest side in room units. */
export function rollPlace(rng: Rng, material: Material, size: number): Sound {
  const p = sizePitch(size);
  switch (material) {
    case 'wood': {
      const r = placeRecipes.wood;
      const f = inRange(rng, r.knock.freq) * p;
      return [
        tone(0, inRange(rng, r.knock.gain), inRange(rng, r.knock.decay), f, f * r.knock.drop, 0.002),
        tone(0, r.hollow.gain, r.hollow.decay, f * r.hollow.ratio),
        noise(0, inRange(rng, r.tap.gain), inRange(rng, r.tap.decay), { type: 'bandpass', freq: inRange(rng, r.tap.freq) * p, q: r.tap.q }, 0.001),
      ];
    }
    case 'fabric': {
      const r = placeRecipes.fabric;
      const f = inRange(rng, r.body.freq) * p;
      return [
        noise(0, inRange(rng, r.thud.gain), inRange(rng, r.thud.decay), { type: 'lowpass', freq: inRange(rng, r.thud.cutoff) * p, q: 0.7 }, 0.004),
        tone(0, r.body.gain, r.body.decay, f, f * r.body.drop, 0.004),
        noise(0.012, r.rustle.gain, r.rustle.decay, { type: 'bandpass', freq: inRange(rng, r.rustle.freq), q: r.rustle.q }, 0.004),
      ];
    }
    case 'glass': {
      const r = placeRecipes.glass;
      const f = inRange(rng, r.ring.freq) * p;
      return [
        noise(0, inRange(rng, r.tick.gain), inRange(rng, r.tick.decay), { type: 'bandpass', freq: Math.min(SOUND_LIMITS.filterFreq, inRange(rng, r.tick.freq)), q: r.tick.q }, 0.001),
        tone(0, inRange(rng, r.ring.gain), inRange(rng, r.ring.decay), f, undefined, 0.002),
        tone(0.004, r.overtone.gain, r.overtone.decay, f * r.overtone.ratio, undefined, 0.002),
      ];
    }
    case 'paper': {
      const r = placeRecipes.paper;
      const rustle = inRange(rng, r.rustle.freq);
      return [
        noise(0, inRange(rng, r.tap.gain), inRange(rng, r.tap.decay), { type: 'lowpass', freq: inRange(rng, r.tap.cutoff) * p, q: 0.7 }, 0.002),
        noise(0.004, inRange(rng, r.rustle.gain), inRange(rng, r.rustle.decay), { type: 'bandpass', freq: rustle, q: r.rustle.q }, 0.004),
        noise(inRange(rng, r.second.delay), inRange(rng, r.rustle.gain) * r.second.gain, inRange(rng, r.rustle.decay), { type: 'bandpass', freq: rustle * 1.15, q: r.rustle.q }, 0.004),
      ];
    }
    case 'metal': {
      const r = placeRecipes.metal;
      const f = inRange(rng, r.ring.freq) * p;
      return [
        noise(0, inRange(rng, r.tick.gain), inRange(rng, r.tick.decay), { type: 'bandpass', freq: inRange(rng, r.tick.freq), q: r.tick.q }, 0.001),
        { ...tone(0, inRange(rng, r.ring.gain), inRange(rng, r.ring.decay), f, undefined, 0.002), wobble: { rate: 5, depth: 0.004 } },
        tone(0.003, r.overtone.gain, r.overtone.decay, f * r.overtone.ratio, undefined, 0.002),
      ];
    }
    case 'ceramic': {
      const r = placeRecipes.ceramic;
      const f = inRange(rng, r.tone.freq) * p;
      return [
        noise(0, inRange(rng, r.clack.gain), inRange(rng, r.clack.decay), { type: 'bandpass', freq: inRange(rng, r.clack.freq), q: r.clack.q }, 0.001),
        tone(0, inRange(rng, r.tone.gain), inRange(rng, r.tone.decay), f, f * 0.97, 0.002),
        tone(0.002, r.overtone.gain, r.overtone.decay, f * r.overtone.ratio, undefined, 0.002),
      ];
    }
  }
}

// ─── Boxes, hands and little moments ───────────────────────────────────────

/** Opening a box: a soft tape peel and two cardboard flaps. */
export function rollBoxOpen(rng: Rng): Sound {
  return [
    noise(0, 0.08, 0.16, { type: 'bandpass', freq: inRange(rng, [2200, 2600]), q: 0.8, freqEnd: inRange(rng, [900, 1100]) }, 0.02),
    noise(0.17, inRange(rng, [0.26, 0.32]), 0.07, { type: 'lowpass', freq: inRange(rng, [700, 900]), q: 0.8 }, 0.004),
    noise(0.26, inRange(rng, [0.22, 0.28]), 0.07, { type: 'lowpass', freq: inRange(rng, [600, 800]), q: 0.8 }, 0.004),
  ];
}

/** A thing popping up out of its box. */
export function rollTakeOut(rng: Rng): Sound {
  const f = inRange(rng, [480, 560]);
  return [
    tone(0, 0.14, 0.09, f, f * 1.5, 0.006),
    noise(0, 0.06, 0.08, { type: 'bandpass', freq: 1200, q: 0.7, freqEnd: 2000 }, 0.01),
  ];
}

/** Picking a thing up: a tiny lift. */
export function rollLift(rng: Rng): Sound {
  return [noise(0, inRange(rng, [0.07, 0.09]), 0.11, { type: 'bandpass', freq: inRange(rng, [600, 750]), q: 0.9, freqEnd: 1500 }, 0.015)];
}

/** Turning a thing around. */
export function rollFlip(rng: Rng): Sound {
  return [
    noise(0, 0.1, 0.13, { type: 'bandpass', freq: inRange(rng, [1300, 1500]), q: 0.9, freqEnd: 700 }, 0.01),
    tone(0.06, 0.05, 0.06, inRange(rng, [700, 800]), undefined, 0.004),
  ];
}

/** A lid or door opening (up) or closing (down). */
export function rollContainer(rng: Rng, open: boolean): Sound {
  const f = inRange(rng, [240, 290]);
  return open
    ? [tone(0, 0.08, 0.14, f, f * 1.25, 0.02), noise(0.1, 0.18, 0.05, { type: 'bandpass', freq: 1000, q: 1 }, 0.003)]
    : [tone(0, 0.08, 0.1, f * 1.2, f, 0.01), tone(0.08, 0.26, 0.08, f * 1.1, f * 0.8, 0.002), noise(0.08, 0.2, 0.04, { type: 'bandpass', freq: 900, q: 1 }, 0.002)];
}

/** "Not there": a soft low boop as a thing floats back. */
export function rollBack(rng: Rng): Sound {
  const f = inRange(rng, [300, 330]);
  return [tone(0, 0.12, 0.12, f, f * 0.8, 0.008)];
}

/** Undo: a whoosh going backwards. */
export function rollUndo(rng: Rng): Sound {
  return [noise(0, 0.09, 0.15, { type: 'bandpass', freq: inRange(rng, [1400, 1600]), q: 0.8, freqEnd: 600 }, 0.02)];
}

/** A soft shimmer: the hint, or things glowing at the end. */
export function rollShimmer(rng: Rng): Sound {
  const chords = [[1568, 1976, 2349], [1397, 1760, 2093], [1319, 1568, 1976]] as const;
  return pickOne(rng, chords).map((freq, i) => ({ source: 'triangle', at: i * 0.07, gain: 0.04, attack: 0.01, decay: 0.5, freq }));
}

/** The room is done: a little music-box tune. */
export function rollComplete(): Sound {
  const notes = [1047, 1319, 1568, 2093, 1568, 2093];
  const at = [0, 0.12, 0.24, 0.36, 0.56, 0.68];
  return notes.map((freq, i) => ({ source: 'triangle', at: at[i]!, gain: 0.07 * (i === 5 ? 1.1 : 1), attack: 0.004, decay: i === 5 ? 1.2 : 0.6, freq }));
}

/** Kumo popping out: the same tiny giggle as in Peek-a-Kumo and Bubble Pop. */
export function rollKumo(): Sound {
  return ([[880, 1175], [988, 1319], [1109, 1480]] as const).map(([from, to], i) => ({
    source: 'sine',
    at: i * 0.1,
    gain: 0.07,
    attack: 0.005,
    decay: 0.08,
    freq: from,
    freqEnd: to,
  }));
}

/** A box folding away. */
export function rollFold(rng: Rng): Sound {
  return [
    noise(0, 0.18, 0.08, { type: 'lowpass', freq: inRange(rng, [500, 650]), q: 0.8 }, 0.006),
    noise(0.09, 0.14, 0.1, { type: 'lowpass', freq: inRange(rng, [400, 520]), q: 0.8 }, 0.006),
  ];
}

/** A soft tick for buttons. */
export function rollTick(rng: Rng): Sound {
  return [tone(0, 0.06, 0.04, inRange(rng, [900, 1000]), undefined, 0.002)];
}
