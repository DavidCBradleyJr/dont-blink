import { describe, expect, it } from 'vitest';
import { BlinkDetector, baselineFrom, closedScoreAt, normalizeClosure } from './blinkDetector.js';

/** Runs a closure of `ms` sampled every `step` ms and totals the events. */
function close(detector, ms, step = 1000 / 60, start = 0) {
  const total = { blinks: 0, advances: 0 };
  const add = (r) => {
    total.blinks += r.blinks;
    total.advances += r.advances;
  };
  let t = start;
  for (; t < start + ms; t += step) add(detector.update(1, t));
  add(detector.update(0, t));
  return total;
}

describe('BlinkDetector', () => {
  it('ignores a flicker shorter than 120 ms', () => {
    expect(close(new BlinkDetector(), 80)).toEqual({ blinks: 0, advances: 0 });
  });

  it('counts a normal blink once', () => {
    expect(close(new BlinkDetector(), 200)).toEqual({ blinks: 1, advances: 1 });
  });

  it('counts a normal blink on a 15 fps webcam', () => {
    expect(close(new BlinkDetector(), 130, 1000 / 15)).toEqual({ blinks: 1, advances: 1 });
  });

  it('keeps advancing every 500 ms once held past 600 ms', () => {
    expect(close(new BlinkDetector(), 590).advances).toBe(1);
    expect(close(new BlinkDetector(), 700)).toEqual({ blinks: 1, advances: 2 });
    expect(close(new BlinkDetector(), 1150).advances).toBe(3);
    expect(close(new BlinkDetector(), 2150)).toEqual({ blinks: 1, advances: 5 });
  });

  it('catches up on hold steps after a dropped frame', () => {
    const d = new BlinkDetector();
    d.update(1, 0);
    expect(d.update(1, 1700)).toEqual({ blinks: 1, advances: 4 });
  });

  it('does not re-trigger while the score hovers at the threshold', () => {
    const d = new BlinkDetector({ threshold: 0.5, hysteresis: 0.12 });
    let blinks = 0;
    for (let i = 0; i < 30; i++) blinks += d.update(i % 2 ? 0.52 : 0.44, i * 16).blinks;
    expect(blinks).toBe(1);
  });
});

describe('calibration', () => {
  it('ignores a blink during calibration', () => {
    const samples = [...Array(50).fill(0.12), ...Array(8).fill(0.8)];
    expect(baselineFrom(samples)).toBe(0.12);
  });

  it('expects a weaker blink score in a dim room', () => {
    expect(closedScoreAt(0.6)).toBe(0.75);
    // Measured: shut eyes score about 0.42 at brightness 0.05.
    expect(normalizeClosure(0.42, 0.04, closedScoreAt(0.05))).toBe(1);
    expect(normalizeClosure(0.42, 0.04)).toBeLessThan(0.6);
  });

  it('rescales so glasses with a high resting score still read as open', () => {
    expect(normalizeClosure(0.35, 0.35)).toBe(0);
    expect(normalizeClosure(0.75, 0.35)).toBe(1);
    expect(normalizeClosure(0.1, 0.35)).toBe(0);
  });
});
