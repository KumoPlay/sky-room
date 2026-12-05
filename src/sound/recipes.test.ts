import { describe, expect, it } from 'vitest';
import { MATERIALS } from '../content/format';
import { makeRng } from './dice';
import {
  rollBack,
  rollBoxOpen,
  rollComplete,
  rollContainer,
  rollFlip,
  rollFold,
  rollKumo,
  rollLift,
  rollPlace,
  rollShimmer,
  rollTakeOut,
  rollTick,
  rollUndo,
  sizePitch,
  SOUND_LIMITS,
  soundLength,
  type Sound,
} from './recipes';

/** What is not gentle about a sound, in words (none = gentle). Copied from Bubble Pop. */
function harshness(name: string, sound: Sound): string[] {
  const problems: string[] = [];
  const check = (ok: boolean, what: string) => {
    if (!ok) problems.push(`${name}: ${what}`);
  };
  check(sound.length > 0, 'no layers');
  for (const layer of sound) {
    check(layer.gain > 0 && layer.gain <= SOUND_LIMITS.gain, `gain ${layer.gain}`);
    check(layer.attack >= SOUND_LIMITS.minAttack, `attack ${layer.attack} (clicks)`);
    check(layer.decay > layer.attack, `decay ${layer.decay}`);
    check(layer.at >= 0, `starts at ${layer.at}`);
    if (layer.source === 'noise') check(layer.freq === undefined, 'noise with a pitch');
    else {
      check(layer.freq !== undefined && layer.freq > 20 && layer.freq <= SOUND_LIMITS.toneFreq, `pitch ${layer.freq}`);
      check(layer.freqEnd === undefined || (layer.freqEnd > 20 && layer.freqEnd <= SOUND_LIMITS.toneFreq), `glide to ${layer.freqEnd}`);
    }
    if (layer.filter) {
      check(layer.filter.freq <= SOUND_LIMITS.filterFreq, `filter ${layer.filter.freq}`);
      check((layer.filter.freqEnd ?? 0) <= SOUND_LIMITS.filterFreq, `filter glide ${layer.filter.freqEnd}`);
      check(layer.filter.q <= 4, `filter q ${layer.filter.q}`);
    }
    if (layer.wobble) check(layer.wobble.rate <= 20 && layer.wobble.depth <= 0.1, 'wobble too fast or deep');
  }
  check(soundLength(sound) <= SOUND_LIMITS.maxLength, `length ${soundLength(sound)}`);
  return problems;
}

describe('sound recipes', () => {
  it('stay gentle however the dice roll', () => {
    const rng = makeRng(7);
    const problems: string[] = [];
    const check = (name: string, sound: Sound) => problems.push(...harshness(name, sound));
    for (let i = 0; i < 1500; i += 1) {
      for (const material of MATERIALS) for (const size of [20, 80, 320]) check(`${material} ${size}`, rollPlace(rng, material, size));
      check('box open', rollBoxOpen(rng));
      check('take out', rollTakeOut(rng));
      check('lift', rollLift(rng));
      check('flip', rollFlip(rng));
      check('open', rollContainer(rng, true));
      check('close', rollContainer(rng, false));
      check('back', rollBack(rng));
      check('undo', rollUndo(rng));
      check('shimmer', rollShimmer(rng));
      check('fold', rollFold(rng));
      check('tick', rollTick(rng));
    }
    check('complete', rollComplete());
    check('kumo', rollKumo());
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it('give every material its own sound', () => {
    const rng = makeRng(1);
    const shapes = MATERIALS.map((m) => rollPlace(rng, m, 80).map((l) => l.source + (l.filter?.type ?? '')).join(','));
    expect(new Set(shapes).size).toBeGreaterThanOrEqual(4);
  });

  it('make big things sound lower than small ones', () => {
    expect(sizePitch(300)).toBeLessThan(sizePitch(80));
    expect(sizePitch(30)).toBeGreaterThan(sizePitch(80));
  });
});
