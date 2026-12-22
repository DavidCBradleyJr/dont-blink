/** Building blocks shared by the synthesized sounds. */

export const rand = (min, max) => min + Math.random() * (max - min);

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
export function envelope(ctx, t, points) {
  const node = ctx.createGain();
  node.gain.setValueAtTime(0, t);
  for (const [at, level] of points) node.gain.linearRampToValueAtTime(level, t + at);
  return node;
}

export function tone(ctx, t, duration, type, from, to = from) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + duration);
  osc.start(t);
  osc.stop(t + duration + 0.05);
  return osc;
}

export const chain = (...nodes) => nodes.reduce((a, b) => (a.connect(b), b));

export function saturate(ctx, amount) {
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / 511.5) - 1) * amount);
  shaper.curve = curve;
  return shaper;
}

export function click(ctx, out, t, frequency, level, decay = 0.03, q = 9) {
  chain(noise(ctx, t, decay + 0.02), filter(ctx, 'bandpass', frequency, q), envelope(ctx, t, [[0.001, level], [decay, 0]]), out);
}

export function thump(ctx, out, t, from, to, level, decay) {
  chain(tone(ctx, t, decay, 'sine', from, to), envelope(ctx, t, [[0.006, level], [decay, 0]]), out);
}
