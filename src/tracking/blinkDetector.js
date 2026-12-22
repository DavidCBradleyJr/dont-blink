import { BLINK, LESSON, LIGHT } from '../config.js';

/**
 * Turns an eye-closure score into game events. Pure logic, no DOM or camera, so
 * the webcam and the spacebar go through exactly the same rules.
 *
 * update() returns what happened since the last call:
 *   blinks:   0 or 1, a new blink was counted
 *   advances: how many stages the threat moves, counting one for the blink itself
 */
export class BlinkDetector {
  constructor(options = {}) {
    this.options = { ...BLINK, ...options };
    this.reset();
  }

  reset() {
    this.closed = false;
    this.closedAt = 0;
    this.counted = false;
    this.holdSteps = 0;
  }

  /**
   * @param {number} closure 0 (open) to 1 (shut)
   * @param {number} now timestamp in ms
   */
  update(closure, now) {
    const { threshold, hysteresis, blinkMs, holdMs, holdRepeatMs } = this.options;
    const result = { blinks: 0, advances: 0 };
    const wasClosed = this.closed;

    if (!wasClosed && closure >= threshold) {
      this.closed = true;
      this.closedAt = now;
      this.counted = false;
      this.holdSteps = 0;
      return result;
    }
    if (!wasClosed) return result;

    // Measured up to this sample even if the eyes just opened: on a slow webcam the
    // opening frame is often the first one to arrive after the 120 ms mark.
    const heldFor = now - this.closedAt;
    if (!this.counted && heldFor >= blinkMs) {
      this.counted = true;
      result.blinks = 1;
      result.advances += 1;
    }

    if (closure < Math.max(0.02, threshold - hysteresis)) {
      this.closed = false;
      return result;
    }

    if (heldFor >= holdMs) {
      const steps = 1 + Math.floor((heldFor - holdMs) / holdRepeatMs);
      result.advances += steps - this.holdSteps;
      this.holdSteps = steps;
    }
    return result;
  }
}

/**
 * Maps a raw blendshape score to 0 (this player's open eyes) .. 1 (shut).
 * `minRange` stops noise from reading as a blink when the two are close together.
 */
export function normalizeClosure(raw, baseline, closedScore = BLINK.closedScore, minRange = 0.25) {
  const top = Math.max(closedScore, baseline + minRange);
  return Math.min(1, Math.max(0, (raw - baseline) / (top - baseline)));
}

/** The score to expect from fully shut eyes at a given picture brightness, 0..1. */
export function closedScoreAt(brightness) {
  const [dim, bright] = LIGHT.dimRange;
  const t = Math.min(1, Math.max(0, (brightness - dim) / (bright - dim)));
  return LIGHT.dimClosedScore + (BLINK.closedScore - LIGHT.dimClosedScore) * t;
}

/** Open-eye baseline from calibration samples. The median shrugs off a blink mid-calibration. */
export function baselineFrom(samples) {
  if (!samples.length) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Watches the player blink a few times to learn what their shut eyes score. Each eye is
 * learned apart, so one hidden behind glare neither blocks the lesson nor drags the reading down.
 */
export class BlinkLesson {
  /** @param {{ left: number, right: number }} open each eye's score while open */
  constructor(open, options = {}) {
    this.options = { ...LESSON, ...options };
    this.open = open;
    this.peaks = [];
    this.bump = null;
  }

  get done() {
    return this.peaks.length >= this.options.blinks;
  }

  /** @param {{ left: number, right: number }} eyes @param {number} now timestamp in ms */
  add(eyes, now) {
    if (this.done) return;
    const { minRise, minMs, maxMs } = this.options;
    const rise = Math.max(eyes.left - this.open.left, eyes.right - this.open.right);
    if (!this.bump) {
      if (rise >= minRise) this.bump = { at: now, rise, left: eyes.left, right: eyes.right };
      return;
    }
    const { bump } = this;
    if (rise < Math.max(minRise * 0.6, bump.rise * 0.4)) {
      const took = now - bump.at;
      if (took >= minMs && took <= maxMs) this.peaks.push({ left: bump.left, right: bump.right });
      this.bump = null;
      return;
    }
    bump.rise = Math.max(bump.rise, rise);
    bump.left = Math.max(bump.left, eyes.left);
    bump.right = Math.max(bump.right, eyes.right);
  }

  /** Forgets a half-seen blink, for when the face goes missing. */
  interrupt() {
    this.bump = null;
  }

  /**
   * How to read this player: how far to trust each eye (adding up to 1), and the score of
   * their open and shut eyes when read that way.
   */
  get result() {
    const mean = (eye) => this.peaks.reduce((sum, peak) => sum + peak[eye], 0) / this.peaks.length;
    const shut = { left: mean('left'), right: mean('right') };
    // Squared, so an eye that barely moves hardly counts.
    const [l, r] = ['left', 'right'].map((eye) => Math.max(0, shut[eye] - this.open[eye]) ** 2);
    const weights = { left: l / (l + r), right: r / (l + r) };
    return { weights, open: readEyes(this.open, weights), shut: readEyes(shut, weights) };
  }
}

/** One score from both eyes. */
export function readEyes({ left, right }, weights) {
  return left * weights.left + right * weights.right;
}
