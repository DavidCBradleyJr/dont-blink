import { describe, expect, it } from 'vitest';
import { BlinkDetector, BlinkLesson, baselineFrom, closedScoreAt, normalizeClosure } from './blinkDetector.js';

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

describe('BlinkLesson', () => {
  const open = { left: 0.09, right: 0.05 };
  /** Feeds [left, right] scores at 30 fps. */
  const watch = (frames) => {
    const lesson = new BlinkLesson(open);
    frames.forEach(([left, right], i) => lesson.add({ left, right }, i * 33));
    return lesson;
  };
  const rest = Array(5).fill([0.09, 0.05]);
  const blink = (left, right) => [[left * 0.6, right * 0.6], ...Array(3).fill([left, right]), ...rest];

  it('learns a blink that glare keeps too weak for the standard scale', () => {
    const lesson = watch([...rest, ...blink(0.39, 0.35), ...blink(0.39, 0.35)]);
    expect(lesson.done).toBe(true);
    const { open: baseline, shut } = lesson.result;
    expect(normalizeClosure(shut, baseline)).toBeLessThan(0.5);
    expect(normalizeClosure(shut, baseline, shut, 0.1)).toBe(1);
    expect(normalizeClosure(baseline, baseline, shut, 0.1)).toBe(0);
  });

  it('leans on the eye it can see when the other is hidden by glare', () => {
    const { weights, open: baseline, shut } = watch([...rest, ...blink(0.5, 0.06), ...blink(0.5, 0.06)]).result;
    expect(weights.left).toBeGreaterThan(0.95);
    expect(shut - baseline).toBeGreaterThan(0.35);
  });

  it('ignores noise, a one-frame spike, a long look down, and a blink cut off by a lost face', () => {
    expect(watch(Array.from({ length: 60 }, (_, i) => (i % 2 ? [0.16, 0.12] : [0.05, 0.02]))).peaks).toEqual([]);
    expect(watch([...rest, [0.5, 0.5], ...rest]).peaks).toEqual([]);
    expect(watch([...rest, ...Array(60).fill([0.4, 0.4]), ...rest]).peaks).toEqual([]);
    const lesson = watch([...rest, [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]]);
    lesson.interrupt();
    lesson.add(open, 9999);
    expect(lesson.peaks).toEqual([]);
  });
});
