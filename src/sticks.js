/** Below this a stick is just resting. */
const DEAD_ZONE = 0.16;
/** Where controllers put the right stick, as [x, y] axis numbers, most likely first. */
const USUAL = [[2, 3], [4, 5], [2, 5], [3, 4]];
const STORE = 'dont-blink-sticks';
/** How far an axis has to travel to count as pushed, and how close it has to come back to count as let go. */
const PUSHED = 0.6;
const LET_GO = 0.3;
/** Seconds to wait for each push. */
const PATIENCE = 10;

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}');
  } catch {
    return {};
  }
}

/** Trims the slack in the middle and squares off the edge. */
export function tilt(x = 0, y = 0) {
  const length = Math.hypot(x, y);
  if (length < DEAD_ZONE) return [0, 0];
  const scale = Math.min(1, (length - DEAD_ZONE) / (1 - DEAD_ZONE)) / length;
  return [x * scale, y * scale];
}

/**
 * Works out which axes are the right stick. Browsers promise an order only for controllers they
 * recognize. For the rest it is guessed from how the axes behave, and the player can show it instead.
 */
export class Sticks {
  constructor() {
    /** What players have shown, by controller id: [[axis, sign], [axis, sign]]. */
    this.taught = load();
    this.habits = new Map();
    this.lesson = null;
  }

  /** @param {{ id: string, mapping: string, axes: readonly number[] }} pad @returns {number[][]} left and right stick, each [x, y] */
  read(pad) {
    const left = tilt(pad.axes[0], pad.axes[1]);
    const taught = this.taught[pad.id];
    if (taught) return [left, tilt(...taught.map(([axis, sign]) => (pad.axes[axis] ?? 0) * sign))];
    const [x, y] = pad.mapping === 'standard' ? USUAL[0] : this.#guess(pad);
    return [left, tilt(pad.axes[x], pad.axes[y])];
  }

  /** Sticks spend their time in the middle, triggers at one end. Judged over time, since either can be held at first. */
  #guess({ id, axes }) {
    if (!this.habits.has(id)) this.habits.set(id, axes.map(() => 0));
    const habit = this.habits.get(id);
    axes.forEach((value, i) => {
      if (Math.abs(value) < 0.3) habit[i]++;
      else if (Math.abs(value) > 0.9) habit[i]--;
    });
    return USUAL.find((pair) => pair.every((i) => i < axes.length && habit[i] > 0)) ?? USUAL[0];
  }

  /**
   * Asks the player to push the right stick right, then up.
   * @param {(step: 'right'|'release'|'up'|'done'|'failed') => void} onStep
   */
  teach(pad, onStep) {
    this.lesson = { id: pad.id, rest: [...pad.axes], found: [], waited: 0, step: 'right', onStep };
    onStep('right');
  }

  cancel() {
    this.lesson = null;
  }

  /** Moves the lesson along. Call once a frame while there is one. */
  learn(pad, dt) {
    const { lesson } = this;
    if (!lesson || pad?.id !== lesson.id) return;
    lesson.waited += dt;
    const go = (step) => {
      Object.assign(lesson, { step, waited: 0 });
      lesson.onStep(step);
    };
    // Axes 0 and 1 are the left stick everywhere.
    const moved = pad.axes.map((value, i) => (i < 2 ? 0 : value - lesson.rest[i]));
    const most = moved.reduce((best, value, i) => (Math.abs(value) > Math.abs(moved[best]) ? i : best), 0);
    if (lesson.step === 'release') {
      if (Math.abs(moved[most]) < LET_GO) go('up');
    } else if (Math.abs(moved[most]) > PUSHED && most !== lesson.found[0]?.[0]) {
      // Up is negative on every stick, so a push up that reads positive is upside down.
      const sign = Math.sign(moved[most]) * (lesson.step === 'up' ? -1 : 1);
      lesson.found.push([most, sign]);
      if (lesson.step === 'right') go('release');
      else {
        this.taught[lesson.id] = lesson.found;
        this.lesson = null;
        try {
          localStorage.setItem(STORE, JSON.stringify(this.taught));
        } catch {
          // Private browsing can refuse storage. It still applies to this visit.
        }
        lesson.onStep('done');
      }
    }
    if (this.lesson && lesson.waited > PATIENCE) {
      this.lesson = null;
      lesson.onStep('failed');
    }
  }
}
