/**
 * Calm background music, off unless chosen in Settings: a slow, soft music
 * box that wanders through a pentatonic scale (so any notes sound nice
 * together), with a quiet low note now and then and a soft echo. Made on the
 * spot with the Web Audio API, no audio files. Adapted from Bubble Pop's
 * ambience. It stops completely when the tab is hidden and starts again
 * with the next tap.
 */
import { ambienceInput, audioContext, onAudioRunning, setKeepAwake } from './synth';

/** Overall loudness of the music (the effects are louder). */
const LEVEL = 0.9;
/** C major pentatonic, around the middle of a music box. */
const SCALE = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568];
const BASS = [131, 147, 165, 196, 220];
/** Seconds between notes. */
const STEP: readonly [number, number] = [0.55, 1.1];

interface Playing {
  stop(): void;
}

let wanted = false;
let paused = false;
let playing: Playing | null = null;

onAudioRunning(() => {
  if (!playing) restart();
});

export function setMusic(on: boolean): void {
  if (on === wanted) return;
  wanted = on;
  restart();
}

export function pauseMusic(): void {
  paused = true;
  restart();
}

export function resumeMusic(): void {
  paused = false;
  restart();
}

function restart(): void {
  playing?.stop();
  playing = null;
  const on = wanted && !paused;
  setKeepAwake(on);
  const ctx = audioContext();
  const bus = ambienceInput();
  if (!on || !ctx || !bus || ctx.state !== 'running') return;
  try {
    playing = start(ctx, bus);
  } catch {
    playing = null;
  }
}

function start(ctx: AudioContext, bus: AudioNode): Playing {
  const level = ctx.createGain();
  level.gain.value = 0;
  level.gain.setTargetAtTime(LEVEL, ctx.currentTime, 1.2);
  level.connect(bus);
  // A soft echo.
  const input = ctx.createGain();
  const delay = ctx.createDelay(1);
  delay.delayTime.value = 0.42;
  const darker = ctx.createBiquadFilter();
  darker.type = 'lowpass';
  darker.frequency.value = 2200;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.28;
  input.connect(level);
  input.connect(delay);
  delay.connect(darker);
  darker.connect(level);
  darker.connect(feedback);
  feedback.connect(delay);

  const note = (freq: number, at: number, gain: number, length: number) => {
    // A music-box tine: the note and a soft, bright overtone.
    for (const [ratio, g] of [
      [1, gain],
      [3, gain * 0.12],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * ratio;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(g, at + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, at + length);
      osc.connect(env).connect(input);
      osc.start(at);
      osc.stop(at + length + 0.05);
      osc.onended = () => {
        osc.disconnect();
        env.disconnect();
      };
    }
  };

  let index = 4;
  let count = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = () => {
    const t = ctx.currentTime + 0.05;
    // Small steps up and down the scale, sometimes a little leap; a rest now and then.
    if (Math.random() > 0.18) {
      index = Math.max(0, Math.min(SCALE.length - 1, index + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)]!));
      note(SCALE[index]!, t, 0.045, 1.8);
    }
    if (count % 8 === 0) note(BASS[Math.floor(Math.random() * BASS.length)]! * 2, t, 0.03, 3.2);
    count += 1;
    timer = setTimeout(next, (STEP[0] + Math.random() * (STEP[1] - STEP[0])) * 1000);
  };
  timer = setTimeout(next, 400);
  return {
    stop() {
      if (timer !== undefined) clearTimeout(timer);
      const now = ctx.currentTime;
      level.gain.cancelScheduledValues(now);
      level.gain.setTargetAtTime(0, now, 0.3);
      setTimeout(() => [input, delay, darker, feedback, level].forEach((n) => n.disconnect()), 1800);
    },
  };
}
