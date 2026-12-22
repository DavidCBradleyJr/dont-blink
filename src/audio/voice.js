/**
 * The Lidless's voice. A throat is a train of air pulses ringing through a mouth,
 * so that is what this builds: `glottis` writes the pulses one by one, because how
 * unevenly they fall is what makes a voice sound wrong, and `mouth` shapes them.
 */
import { chain, envelope, filter, noise, rand, saturate, thump } from './parts.js';

/** Resonances of a mouth: [frequency, Q, gain]. The jaw hangs lower from left to right. */
const MOUTH = {
  shut: [[380, 5, 1], [900, 8, 0.4], [2500, 10, 0.16]],
  slack: [[640, 6, 1], [1120, 9, 0.7], [2650, 11, 0.35], [3700, 12, 0.18]],
  unhinged: [[1050, 4, 1], [1650, 6, 0.85], [2950, 7, 0.7], [4300, 8, 0.4]],
};

/**
 * @param {(p: number) => number} pitch pulses per second, given progress 0..1
 * @param {{ jitter?: number, shimmer?: number, skip?: number, sharp?: number, air?: number }} feel
 *   jitter: uneven timing. shimmer: uneven loudness. skip: chance a pulse is missing.
 *   sharp: how fast each pulse dies, in 1/s. air: breath leaking through with each pulse.
 */
function glottis(ctx, t, duration, pitch, { jitter = 0.05, shimmer = 0.2, skip = 0, sharp = 900, air = 0.2 } = {}) {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.ceil(duration * rate), rate);
  const data = buffer.getChannelData(0);
  let next = 0;
  let age = 0;
  let level = 0;
  for (let i = 0; i < data.length; i++) {
    if (i >= next) {
      next = i + (rate / pitch(i / data.length)) * Math.max(0.3, 1 + rand(-jitter, jitter));
      level = Math.random() < skip ? 0 : 1 - Math.random() * shimmer;
      age = 0;
    }
    const pulse = Math.exp((-age * sharp) / rate) * level;
    data[i] = pulse * (1 + (Math.random() * 2 - 1) * air * 4) - 0.02 * level;
    age++;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.start(t);
  return source;
}

/** Runs `source` through a mouth that moves from one shape to another. */
function mouth(ctx, t, duration, source, from, to, out, size = 1) {
  MOUTH[from].forEach(([frequency, q, gain], i) => {
    const [endFrequency, , endGain] = MOUTH[to][i] ?? [frequency, q, 0];
    const band = filter(ctx, 'bandpass', frequency * size, q);
    band.frequency.setValueAtTime(frequency * size, t);
    band.frequency.linearRampToValueAtTime(endFrequency * size, t + duration);
    const level = ctx.createGain();
    level.gain.setValueAtTime(gain, t);
    level.gain.linearRampToValueAtTime(endGain, t + duration);
    chain(source, band, level, out);
  });
}

/** Spit moving in the throat: small bubbles that each rise in pitch as they burst. */
function bubbles(ctx, out, t, duration, count, level) {
  for (let i = 0; i < count; i++) {
    const at = t + Math.random() * duration;
    const length = rand(0.012, 0.04);
    const pitch = rand(260, 900);
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(pitch, at);
    osc.frequency.exponentialRampToValueAtTime(pitch * rand(1.5, 2.6), at + length);
    osc.start(at);
    osc.stop(at + length + 0.01);
    chain(osc, envelope(ctx, at, [[0.002, level * rand(0.3, 1)], [length, 0]]), out);
  }
}

/** One joint giving way: a snap with a hollow knock under it. */
function crack(ctx, out, t, level) {
  chain(noise(ctx, t, 0.03), filter(ctx, 'highpass', 1400), envelope(ctx, t, [[0.0006, level], [0.012, level * 0.12], [0.028, 0]]), out);
  chain(noise(ctx, t, 0.07), filter(ctx, 'bandpass', rand(520, 1100), 7), envelope(ctx, t, [[0.001, level * 3], [0.055, 0]]), out);
  thump(ctx, out, t, 210, 90, level * 0.5, 0.05);
}

export const VOICE = {
  /** A death rattle: single clicks of the throat, slow enough to count, that never become a word. */
  croak(ctx, out, t) {
    const duration = rand(1.9, 2.7);
    const start = rand(24, 32);
    // It slows until each click stands alone, then hurries again.
    const pitch = (p) => start * (1 - 0.62 * Math.sin(p * Math.PI) ** 2) + p * 5;
    const source = glottis(ctx, t, duration, pitch, { jitter: 0.32, shimmer: 0.6, skip: 0.07, sharp: 420, air: 0.35 });
    const shape = envelope(ctx, t, [[0.12, 0.7], [duration * 0.4, 1], [duration * 0.8, 0.8], [duration, 0]]);
    const throat = saturate(ctx, 2.2);
    mouth(ctx, t, duration, source, 'shut', 'slack', throat, rand(0.9, 1.05));
    chain(throat, shape, out);
    bubbles(ctx, out, t + 0.2, duration - 0.3, 16, 0.12);
    // The breath it is spending on this.
    chain(noise(ctx, t, duration), filter(ctx, 'bandpass', 1500, 1.4), envelope(ctx, t, [[duration * 0.5, 0.07], [duration, 0]]), out);
    return duration;
  },

  /** Breathing with its mouth against your ear. Starts at full strength, since a blink only lets out a moment of it. */
  ear(ctx, out, t) {
    let at = t;
    for (const [duration, from, to, level] of [[0.75, 'slack', 'shut', 1], [1.05, 'shut', 'slack', 0.8], [0.7, 'slack', 'shut', 1.1], [1.5, 'shut', 'slack', 1]]) {
      const shape = envelope(ctx, at, [[0.05, level], [duration * 0.55, level * 0.75], [duration, 0]]);
      mouth(ctx, at, duration, noise(ctx, at, duration), from, to, shape);
      // The catch in its throat.
      const rasp = envelope(ctx, at, [[0.04, 0.5 * level], [duration * 0.6, 0.3 * level], [duration, 0]]);
      mouth(ctx, at, duration, glottis(ctx, at, duration, (p) => 34 - 12 * p, { jitter: 0.4, shimmer: 0.7, skip: 0.15, sharp: 700, air: 0.6 }), from, to, rasp);
      shape.connect(out);
      rasp.connect(out);
      at += duration + 0.04;
    }
    bubbles(ctx, out, t, at - t, 18, 0.08);
    return at - t;
  },

  /** Breath dragged in past something wet, with a thin note caught in it. */
  gasp(ctx, out, t) {
    const duration = rand(0.9, 1.2);
    const air = noise(ctx, t, duration);
    const shape = envelope(ctx, t, [[duration * 0.25, 0.35], [duration * 0.8, 1], [duration * 0.93, 0.8], [duration, 0]]);
    mouth(ctx, t, duration, air, 'shut', 'unhinged', shape);
    shape.connect(out);
    const note = glottis(ctx, t, duration, (p) => 330 + 420 * p * p, { jitter: 0.09, shimmer: 0.7, skip: 0.12, sharp: 2600, air: 0.4 });
    const thin = envelope(ctx, t, [[duration * 0.35, 0.1], [duration * 0.85, 0.55], [duration, 0]]);
    mouth(ctx, t, duration, note, 'slack', 'unhinged', thin);
    thin.connect(out);
    bubbles(ctx, out, t, duration, 9, 0.09);
    return duration;
  },

  /** Someone crying in another room, except the pitch bends where a voice can't. */
  moan(ctx, out, t) {
    const duration = rand(2.4, 3.1);
    const base = rand(205, 235);
    const pitch = (p) => base * (1 + 0.16 * Math.sin(p * Math.PI) - 0.34 * p ** 4) * (1 + 0.022 * Math.sin(p * duration * 34));
    const shape = envelope(ctx, t, [[duration * 0.3, 0.8], [duration * 0.65, 1], [duration, 0]]);
    for (const [ratio, level] of [[1, 1], [0.503, 0.55]]) {
      const source = glottis(ctx, t, duration, (p) => pitch(p) * ratio, { jitter: 0.03, shimmer: 0.25, sharp: 1500, air: 0.12 });
      const part = ctx.createGain();
      part.gain.value = level;
      mouth(ctx, t, duration, source, 'shut', 'slack', part);
      part.connect(shape);
    }
    shape.connect(out);
    return duration;
  },

  /** The jaw letting go, joint by joint. */
  jaw(ctx, out, t) {
    let at = t;
    for (const [level, gap] of [[0.5, 0.34], [0.35, 0.09], [0.7, 0.42], [0.45, 0.07], [0.55, 0.06], [1, 0.1]]) {
      crack(ctx, out, at, level);
      at += gap * rand(0.8, 1.25);
    }
    // Skin stretching between the cracks.
    const stretch = glottis(ctx, t, at - t, (p) => 48 + 60 * p, { jitter: 0.4, shimmer: 0.8, skip: 0.2, sharp: 1600, air: 0.5 });
    const shape = envelope(ctx, t, [[0.3, 0.25], [at - t - 0.05, 0.5], [at - t, 0]]);
    mouth(ctx, t, at - t, stretch, 'slack', 'unhinged', shape);
    shape.connect(out);
    bubbles(ctx, out, t, at - t, 12, 0.12);
    return at - t;
  },

  /**
   * The scream. Two throats a broken octave apart, beating at 40 to 90 Hz: the
   * roughness that separates a scream from a shout, and the part the body reacts to.
   */
  scream(ctx, out, t) {
    const duration = 1.75;
    const drive = saturate(ctx, 2.4);
    const pitch = (p) => (p < 0.09 ? 420 + 7600 * p : 1104 - 330 * p ** 1.6) * (1 + 0.03 * Math.sin(p * 61) + 0.02 * Math.sin(p * 143));
    for (const [ratio, level, size] of [[1, 1.3, 1], [0.487, 0.7, 0.86], [0.113, 0.6, 0.7]]) {
      const source = glottis(ctx, t, duration, (p) => pitch(p) * ratio, { jitter: ratio === 1 ? 0.02 : 0.09, shimmer: 0.35, sharp: 2800 * Math.max(0.3, ratio), air: 0.07 });
      const part = ctx.createGain();
      part.gain.value = level;
      mouth(ctx, t, duration, source, 'slack', 'unhinged', part, size);
      part.connect(drive);
    }
    const rough = ctx.createGain();
    rough.gain.value = 0.72;
    const flutter = ctx.createOscillator();
    flutter.type = 'triangle';
    flutter.frequency.setValueAtTime(88, t);
    flutter.frequency.linearRampToValueAtTime(41, t + duration);
    const depth = ctx.createGain();
    depth.gain.value = 0.28;
    chain(flutter, depth, rough.gain);
    flutter.start(t);
    flutter.stop(t + duration);
    chain(drive, rough, envelope(ctx, t, [[0.012, 0.9], [0.2, 1], [1.2, 0.85], [duration, 0]]), out);
    chain(noise(ctx, t, duration), filter(ctx, 'bandpass', 3300, 1.2), envelope(ctx, t, [[0.02, 0.2], [0.8, 0.14], [duration, 0]]), out);
    return duration;
  },
};
