/**
 * Procedural sounds. Each function schedules one sound on `ctx` into `out`, starting
 * at time `t`, and returns its length in seconds. They work the same on an
 * OfflineAudioContext, which is how levels are checked.
 */

const rand = (min, max) => min + Math.random() * (max - min);

const noiseBuffers = new WeakMap();
function noiseBuffer(ctx) {
  if (!noiseBuffers.has(ctx)) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  return noiseBuffers.get(ctx);
}

export function noise(ctx, t, duration) {
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx);
  source.loop = true;
  source.start(t, Math.random() * 2);
  if (duration) source.stop(t + duration);
  return source;
}

export function filter(ctx, type, frequency, q = 1) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  return node;
}

/** A gain that follows [time offset, level] points from silence. */
function envelope(ctx, t, points) {
  const node = ctx.createGain();
  node.gain.setValueAtTime(0, t);
  for (const [at, level] of points) node.gain.linearRampToValueAtTime(level, t + at);
  return node;
}

function tone(ctx, t, duration, type, from, to = from) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + duration);
  osc.start(t);
  osc.stop(t + duration + 0.05);
  return osc;
}

const chain = (...nodes) => nodes.reduce((a, b) => (a.connect(b), b));

function saturate(ctx, amount) {
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / 511.5) - 1) * amount);
  shaper.curve = curve;
  return shaper;
}

function click(ctx, out, t, frequency, level, decay = 0.03, q = 9) {
  chain(noise(ctx, t, decay + 0.02), filter(ctx, 'bandpass', frequency, q), envelope(ctx, t, [[0.001, level], [decay, 0]]), out);
}

function thump(ctx, out, t, from, to, level, decay) {
  chain(tone(ctx, t, decay, 'sine', from, to), envelope(ctx, t, [[0.006, level], [decay, 0]]), out);
}

/**
 * Wood or metal sticking and slipping: a burst of tiny impulses through resonances.
 * The impulse rate wanders, which is what makes a creak sound like a creak.
 */
function creak(ctx, out, t, duration, { rate, resonances, level }) {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  const steps = Math.ceil(duration / 0.06);
  osc.frequency.setValueAtTime(rate[0], t);
  for (let i = 1; i <= steps; i++) {
    const p = i / steps;
    const target = rate[0] + (rate[1] - rate[0]) * Math.sin(p * Math.PI);
    osc.frequency.linearRampToValueAtTime(target * rand(0.82, 1.2), t + p * duration);
  }
  osc.start(t);
  osc.stop(t + duration + 0.05);
  const body = envelope(ctx, t, [[duration * 0.12, level], [duration * 0.45, level * 0.55], [duration * 0.7, level * 0.9], [duration, 0]]);
  const edge = filter(ctx, 'highpass', 180);
  chain(osc, saturate(ctx, 3), edge);
  for (const [frequency, q, gain] of resonances) {
    const g = ctx.createGain();
    g.gain.value = gain;
    chain(edge, filter(ctx, 'bandpass', frequency * rand(0.95, 1.05), q), g, body);
  }
  body.connect(out);
  return duration;
}

/** Air shaped by two moving mouth formants. */
function breathe(ctx, out, t, { duration, formants, level, rasp = 0 }) {
  const air = noise(ctx, t, duration);
  const shape = envelope(ctx, t, [[duration * 0.35, level], [duration * 0.6, level * 0.8], [duration, 0]]);
  for (const [from, to, q, gain] of formants) {
    const band = filter(ctx, 'bandpass', from, q);
    band.frequency.linearRampToValueAtTime(to, t + duration);
    const g = ctx.createGain();
    g.gain.value = gain;
    chain(air, band, g, shape);
  }
  if (rasp) {
    const osc = tone(ctx, t, duration, 'sawtooth', 27, 19);
    chain(osc, filter(ctx, 'lowpass', 320), envelope(ctx, t, [[duration * 0.3, rasp], [duration, 0]]), out);
  }
  shape.connect(out);
  return duration;
}

export const SYNTH = {
  heartbeat(ctx, out, t, { intensity = 0 } = {}) {
    const level = 0.42 + intensity * 0.5;
    const pitch = 62 + intensity * 14;
    const gap = 0.24 - intensity * 0.09;
    thump(ctx, out, t, pitch * 1.5, pitch * 0.62, level, 0.17);
    thump(ctx, out, t + gap, pitch * 1.25, pitch * 0.55, level * 0.72, 0.2);
    // A little upper harmonic, or laptop speakers would play nothing at all.
    for (const [at, l] of [[0, 0.13], [gap, 0.08]]) {
      chain(tone(ctx, t + at, 0.09, 'triangle', 190, 90), envelope(ctx, t + at, [[0.004, l * (1 + intensity)], [0.09, 0]]), out);
    }
    return 0.6;
  },

  knob(ctx, out, t) {
    creak(ctx, out, t, 0.5, { rate: [60, 130], level: 0.5, resonances: [[1450, 14, 1], [2600, 16, 0.6], [620, 8, 0.5]] });
    for (const [at, f, l] of [[0.02, 2100, 1.6], [0.31, 1500, 1.1], [0.52, 2700, 2], [0.56, 900, 1.6], [0.95, 1700, 1.3]]) click(ctx, out, t + at, f, l, 0.045, 12);
    return 1.1;
  },

  hinge(ctx, out, t) {
    const duration = rand(1.5, 1.9);
    creak(ctx, out, t, duration, { rate: [70, 270], level: 0.75, resonances: [[880, 16, 1], [1720, 22, 0.8], [2950, 20, 0.35], [410, 7, 0.4]] });
    return duration;
  },

  floorboard(ctx, out, t) {
    creak(ctx, out, t, 0.55, { rate: [38, 85], level: 1.0, resonances: [[290, 9, 1], [520, 12, 0.8], [1150, 14, 0.25]] });
    thump(ctx, out, t, 95, 52, 0.35, 0.16);
    return 0.6;
  },

  step(ctx, out, t) {
    thump(ctx, out, t, 88, 38, 0.95, 0.24);
    chain(noise(ctx, t, 0.12), filter(ctx, 'lowpass', 420), envelope(ctx, t, [[0.004, 0.6], [0.11, 0]]), out);
    creak(ctx, out, t + 0.07, 0.3, { rate: [30, 60], level: 0.35, resonances: [[340, 10, 1], [640, 12, 0.5]] });
    return 0.4;
  },

  scratch(ctx, out, t) {
    const muffle = filter(ctx, 'lowpass', 1500, 0.8);
    muffle.connect(out);
    let at = t;
    for (let drag = 0, drags = Math.round(rand(3, 5)); drag < drags; drag++) {
      const length = rand(0.14, 0.34);
      for (let nail = 0; nail < 3; nail++) {
        const s = at + nail * 0.017;
        const ticks = 9;
        const points = [];
        for (let i = 0; i < ticks; i++) {
          points.push([(i + 0.35) * (length / ticks), rand(0.5, 1.1)], [(i + 0.95) * (length / ticks), 0.12]);
        }
        points.push([length + 0.02, 0]);
        const band = filter(ctx, 'bandpass', rand(620, 900), 2.2);
        band.frequency.linearRampToValueAtTime(rand(1000, 1500), s + length);
        chain(noise(ctx, s, length + 0.05), band, envelope(ctx, s, points), muffle);
      }
      at += length + rand(0.05, 0.22);
    }
    return at - t;
  },

  shudder(ctx, out, t) {
    for (let i = 0; i < 7; i++) {
      const at = t + i * 0.085 + rand(0, 0.02);
      thump(ctx, out, at, 120, 44, 0.8 * (1 - i * 0.1), 0.15);
      click(ctx, out, at, rand(300, 620), 1.6 * (1 - i * 0.1), 0.06, 5);
    }
    creak(ctx, out, t + 0.1, 0.8, { rate: [45, 110], level: 0.6, resonances: [[390, 10, 1], [760, 12, 0.7]] });
    return 1;
  },

  rustle(ctx, out, t) {
    for (const at of [0, 0.22, 0.4]) {
      const band = filter(ctx, 'bandpass', rand(1300, 2300), 0.7);
      chain(noise(ctx, t + at, 0.4), band, envelope(ctx, t + at, [[rand(0.05, 0.12), 0.3], [0.2, 0.09], [0.26, 0.2], [0.38, 0]]), out);
    }
    return 0.8;
  },

  rattle(ctx, out, t) {
    let at = t;
    for (let i = 0; i < 9; i++) {
      const fade = 1 - i / 11;
      click(ctx, out, at, rand(480, 760), 2.4 * fade, 0.05, 6);
      click(ctx, out, at + 0.012, rand(1500, 2300), 0.8 * fade, 0.03, 9);
      thump(ctx, out, at, 150, 85, 0.35 * fade, 0.07);
      at += rand(0.05, 0.1);
    }
    return at - t;
  },

  breath(ctx, out, t) {
    breathe(ctx, out, t, { duration: 1.0, level: 0.75, formants: [[620, 950, 3, 1], [1700, 2300, 4, 0.5]] });
    return 1.1 + breathe(ctx, out, t + 1.1, { duration: 1.7, level: 1.0, rasp: 0.4, formants: [[900, 420, 3, 1], [1900, 1150, 4, 0.55]] });
  },

  whisper(ctx, out, t) {
    let at = t;
    for (const [from, to, length] of [[700, 1200, 0.16], [1500, 900, 0.13], [500, 1700, 0.22], [2400, 2600, 0.12], [800, 420, 0.42]]) {
      breathe(ctx, out, at, { duration: length, level: 1.2, formants: [[from, to, 6, 1], [from * 2.2, to * 1.9, 7, 0.6]] });
      at += length * rand(0.95, 1.2);
    }
    return at - t;
  },

  ceiling(ctx, out, t) {
    thump(ctx, out, t, 70, 33, 1.1, 0.4);
    creak(ctx, out, t + 0.05, 1.5, { rate: [24, 72], level: 1.7, resonances: [[230, 9, 1], [430, 12, 1], [840, 14, 0.5], [1600, 16, 0.2]] });
    click(ctx, out, t + 1.35, 520, 3, 0.09, 4);
    return 1.7;
  },

  drag(ctx, out, t) {
    const band = filter(ctx, 'bandpass', 380, 0.8);
    band.frequency.exponentialRampToValueAtTime(1300, t + 1.1);
    chain(noise(ctx, t, 1.3), band, envelope(ctx, t, [[0.08, 1.0], [0.9, 0.9], [1.2, 0]]), out);
    for (const at of [0, 0.3, 0.55, 0.78, 1.1]) thump(ctx, out, t + at, 110, 40, 1, 0.22);
    return 1.3;
  },

  /** The jumpscare: a dissonant cluster, a shriek, and the floor dropping out. */
  sting(ctx, out, t) {
    const drive = saturate(ctx, 2.6);
    const body = envelope(ctx, t, [[0.004, 0.85], [0.5, 0.62], [1.1, 0.4], [1.9, 0]]);
    chain(drive, body, out);
    for (const [i, f] of [466, 494, 659, 698, 932, 988, 1397, 1480].entries()) {
      const osc = tone(ctx, t, 1.9, 'sawtooth', f * 0.92, f * (1.06 + i * 0.012));
      const wobble = ctx.createOscillator();
      wobble.frequency.value = 17 + i * 2.3;
      const depth = ctx.createGain();
      depth.gain.value = f * 0.02;
      chain(wobble, depth, osc.frequency);
      wobble.start(t);
      wobble.stop(t + 2);
      const g = ctx.createGain();
      g.gain.value = 0.17;
      chain(osc, g, drive);
    }
    const shriek = filter(ctx, 'bandpass', 2300, 2.5);
    shriek.frequency.exponentialRampToValueAtTime(3600, t + 0.25);
    shriek.frequency.exponentialRampToValueAtTime(1300, t + 1.5);
    chain(noise(ctx, t, 1.7), shriek, envelope(ctx, t, [[0.003, 1.3], [0.35, 0.8], [1.6, 0]]), drive);
    chain(tone(ctx, t, 1.4, 'sine', 130, 27), envelope(ctx, t, [[0.004, 1.1], [0.5, 0.8], [1.4, 0]]), out);
    return 2;
  },
};
