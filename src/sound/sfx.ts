import type { Material } from '../content/format';
import * as r from './recipes';
import { playSound, setEffectsVolume, sleepAudio, wakeAudio } from './synth';

/** The game's sounds by name. Everything goes through here, so the sound switch is in one place. */
const rng = () => Math.random();
let on = true;

export function setSoundOn(value: boolean): void {
  on = value;
  setEffectsVolume(value ? 0.8 : 0);
}

/** Call on every tap: starts the audio on the first one (browsers require a tap first). */
export function wake(): void {
  if (on) wakeAudio();
}

export function rest(): void {
  sleepAudio();
}

const play = (sound: r.Sound, delay = 0) => {
  if (on) playSound(sound, delay);
};

export const sfx = {
  place: (material: Material, size: number) => play(r.rollPlace(rng, material, size)),
  boxOpen: () => play(r.rollBoxOpen(rng)),
  takeOut: () => play(r.rollTakeOut(rng)),
  lift: () => play(r.rollLift(rng)),
  flip: () => play(r.rollFlip(rng)),
  container: (open: boolean) => play(r.rollContainer(rng, open)),
  back: () => play(r.rollBack(rng)),
  undo: () => play(r.rollUndo(rng)),
  shimmer: () => play(r.rollShimmer(rng)),
  complete: () => play(r.rollComplete(), 0.15),
  kumo: () => play(r.rollKumo()),
  fold: () => play(r.rollFold(rng), 0.1),
  tick: () => play(r.rollTick(rng)),
};
