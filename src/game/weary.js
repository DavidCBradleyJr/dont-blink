import { WEARY } from '../config.js';

/** Heavy eyelids, for playing without a camera. They shut on their own unless the player picks the moment. */
export class Weary {
  constructor(random = Math.random) {
    this.random = random;
    this.reset();
  }

  reset() {
    this.shutFor = 0;
    this.#wake();
  }

  #wake() {
    const [min, max] = WEARY.seconds;
    this.limit = min + this.random() * (max - min);
    this.awake = 0;
  }

  /** @param {boolean} shut whether the player is closing their eyes @returns {boolean} whether they are closed */
  update(dt, shut) {
    this.shutFor -= dt * 1000;
    // However short the tap, it is a whole blink. Otherwise tapping would be free rest.
    if (shut && this.shutFor <= 0) this.shutFor = WEARY.blinkMs;
    if (this.shutFor > 0) {
      this.#wake();
      return true;
    }
    this.awake += dt;
    if (this.awake < this.limit) return false;
    this.shutFor = WEARY.shutMs;
    return true;
  }

  /** 0 wide awake .. 1 about to go. */
  get droop() {
    return Math.max(0, (this.awake / this.limit - WEARY.droopFrom) / (1 - WEARY.droopFrom));
  }
}
