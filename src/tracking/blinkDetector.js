import { BLINK, LIGHT } from '../config.js';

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

/** Maps a raw blendshape score to 0 (this player's open eyes) .. 1 (shut). */
export function normalizeClosure(raw, baseline, closedScore = BLINK.closedScore) {
  const top = Math.max(closedScore, baseline + 0.25);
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
