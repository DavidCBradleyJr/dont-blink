import { NIGHT } from '../config.js';
import { BED, CLOSET, DOOR, ROOM, WINDOW } from '../scene/layout.js';

const middle = (a, b) => (a + b) / 2;
const clamp01 = (t) => Math.min(1, Math.max(0, t));

/**
 * The ways in. `at` is what the player reaches for, `inside` is where it stands once it is through.
 * Both are [x, z] on the floor plan. `half` is half its width, along x or z.
 */
export const OPENINGS = {
  door: {
    at: [middle(DOOR.left, DOOR.right), ROOM.front], half: [(DOOR.right - DOOR.left) / 2, 0], inside: [0.72, -3.1],
    tries: 'knob', moves: 'hinge', epitaph: 'You left the door too long.',
  },
  window: {
    at: [ROOM.x, middle(WINDOW.near, WINDOW.far)], half: [0, (WINDOW.near - WINDOW.far) / 2], inside: [1.45, -2.75],
    tries: 'tap', moves: 'sash', epitaph: 'It climbed in through the window.',
  },
  closet: {
    at: [-ROOM.x, middle(CLOSET.near, CLOSET.far)], half: [0, (CLOSET.near - CLOSET.far) / 2], inside: [-1.35, -2.5],
    tries: 'rattle', moves: 'hinge', epitaph: 'You forgot the closet.',
  },
};
export const OPENING_IDS = Object.keys(OPENINGS);
/** Where it can turn up without coming through anything, besides just inside each opening. */
const LURKS = [...OPENING_IDS.map((id) => OPENINGS[id].inside), [-1.3, -1.1], [0, -3.3]];
const SLIP_EPITAPH = 'It was already behind you.';
const UNDER_EPITAPH = 'It was under the bed, and you weren’t in it.';

/** Whether something at [x, z] is in front of the player's eyes. Yaw 0 looks along -Z. */
export function sees({ x, z, yaw }, [tx, tz], within = NIGHT.inside.view) {
  const dx = tx - x;
  const dz = tz - z;
  const length = Math.hypot(dx, dz) || 1;
  return (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / length > Math.cos(within);
}

/** Where to head next to get from one point to another without walking through the bed. */
export function around([x, z], [tx, tz]) {
  const side = BED.halfWidth + 0.35;
  const foot = BED.foot - 0.35;
  const crosses = [0.1, 0.3, 0.5, 0.7, 0.9].some((t) => Math.abs(x + (tx - x) * t) < side - 0.05 && z + (tz - z) * t > foot + 0.05);
  if (!crosses) return [tx, tz];
  const corner = Math.sign(z > foot + 0.05 ? x : tx) * side || -side;
  return [corner, foot];
}

/**
 * The rules of the get-up game: what it tries next, how far it has got, and how it is stopped.
 * Knows nothing about rendering or input devices. The player is passed in each frame.
 */
export class Night {
  /**
   * @param {{ onCue: Function, onTry: Function, onChange: Function, onCaught: Function, random?: () => number }} hooks
   *   onTry(where) as it starts on something, onChange(what) as it comes 'in', is driven 'out', is 'found'
   *   already inside, moves in a 'cut' of the lights, or gives a door a 'shove'
   */
  constructor({ onCue, onTry, onChange, onCaught, random = Math.random }) {
    Object.assign(this, { onCue, onTry, onChange, onCaught, random });
    this.running = false;
  }

  start() {
    this.time = 0;
    this.open = { door: 0, window: 0, closet: 0 };
    /** 'away' | 'trying' | 'under' | 'inside' | 'caught' */
    this.phase = 'away';
    this.target = null;
    this.phaseTime = 0;
    this.wait = NIGHT.firstWait;
    this.shuts = 0;
    this.entries = 0;
    this.her = [0, 0];
    this.stare = 0;
    this.stareNeed = 0;
    this.calm = 0;
    this.nextCue = Infinity;
    this.lastSlip = 0;
    this.#forget();
    // Every way in is met once, in any order, before it stops playing fair.
    this.plan = this.#shuffle(OPENING_IDS);
    this.plan.push('under');
    this.running = true;
  }

  stop() {
    this.running = false;
  }

  /** 0 at the start of the night .. 1 at its worst. */
  get pressure() {
    return clamp01(this.time / NIGHT.rampSeconds);
  }

  /** Past its worst it only gets faster, so no night lasts for ever. */
  get haste() {
    return 1 + Math.max(0, this.time / NIGHT.rampSeconds - 1) * NIGHT.haste;
  }

  /** How close it is to having the player, 0..1, for the lights, the heart and the lens. */
  get danger() {
    if (this.phase === 'caught') return 1;
    // Nothing gives it away until the player turns round.
    if (this.phase === 'inside') return this.hidden ? 0.25 : 0.8;
    if (this.phase === 'under') return 0.35 + 0.35 * clamp01(this.phaseTime / this.#ramp(NIGHT.under.deadline));
    const worst = Math.max(...OPENING_IDS.map((id) => this.open[id]));
    return Math.min(0.6, worst * 0.55 + this.pressure * 0.15);
  }

  /**
   * @param {number} dt
   * @param {{ x: number, z: number, yaw: number, inBed: boolean, shutting: string|null, taps?: number, eyesShut: boolean }} player
   *   shutting: what they shoved at this frame, if anything, and taps: how many times
   */
  update(dt, player) {
    if (!this.running) return;
    this.time += dt;
    this.phaseTime += dt;
    this.player = player;
    this.#shut(player.shutting, player.taps);
    if (this.phase === 'away') {
      this.wait -= dt;
      if (this.wait <= 0) this.#next();
    } else if (this.phase === 'trying') this.#try(dt);
    else if (this.phase === 'under') this.#under(dt, player);
    else if (this.phase === 'inside') this.#inside(dt, player);
    if (this.running && this.phaseTime >= this.nextCue) this.#murmur();
  }

  /** The player's eyes closed, for one blink or for each step of holding them shut. */
  blink(steps = 1) {
    if (!this.running || steps <= 0) return;
    if (this.phase === 'away') {
      this.wait -= steps * 0.4;
      this.#slip();
    }
    else if (this.phase === 'trying') this.#push(NIGHT.blinkPush * steps);
    else if (this.phase === 'under') {
      if (!this.player?.inBed) this.phaseTime += NIGHT.under.blinkCost * steps;
    } else if (this.phase === 'inside') {
      this.stare = 0;
      this.#approach(NIGHT.inside.blinkStep * steps);
    }
  }

  #next() {
    const to = this.plan.shift() ?? this.#choose();
    this.target = to;
    this.#enter(to === 'under' ? 'under' : 'trying');
    this.calm = 0;
    this.quiet = to !== 'under' && this.time > NIGHT.quietAfter && this.random() < NIGHT.quietChance;
    this.shoves = this.time > NIGHT.shoveAfter && this.random() < NIGHT.shoveChance;
    if (to === 'under') this.onCue('scratch', 'under');
    else {
      this.open[to] = Math.max(this.open[to], 0.02);
      this.leaving = this.#leavesEarly(this.open[to]);
      if (!this.quiet) this.onCue(OPENINGS[to].tries, to);
    }
    if (!this.quiet) this.onTry(to);
  }

  #choose() {
    if (this.target !== 'under' && this.random() < NIGHT.under.chance) return 'under';
    // What the player left open is the easy way in.
    const ajar = OPENING_IDS.filter((id) => this.open[id] > 0 && id !== this.target);
    if (ajar.length && this.random() < 0.6) return this.#pick(ajar);
    return this.#pick(OPENING_IDS.filter((id) => id !== this.target));
  }

  /** How far it opens this one before leaving it like that, or Infinity to see it through. */
  #leavesEarly(from) {
    if (from > 0.4 || this.time < NIGHT.feintAfter || this.random() > NIGHT.feintChance) return Infinity;
    return from + 0.25 + this.random() * 0.25;
  }

  #shut(id, taps = 1) {
    if (!id || !(this.open[id] > 0) || this.phase === 'inside') return;
    const here = this.phase === 'trying' && this.target === id;
    const resist = here ? this.#ramp(NIGHT.resist) : 0;
    this.open[id] -= NIGHT.tap * taps * (1 - resist);
    if (this.open[id] > 0) return;
    if (here && this.shoves) {
      this.shoves = false;
      this.quiet = false;
      this.open[id] = NIGHT.shove;
      this.leaving = Infinity;
      this.onCue('slam', id);
      this.onCue('croak', id);
      this.onChange('shove');
      return;
    }
    this.open[id] = 0;
    this.shuts++;
    this.onCue('slam', id);
    if (here) this.#leave();
  }

  #try(dt) {
    const { target } = this;
    this.#push((dt / this.#ramp(NIGHT.openSeconds)) * this.haste);
    if (this.phase === 'trying' && this.open[target] > this.leaving) {
      this.#leave();
      this.wait = 0.8;
    }
  }

  #push(amount) {
    const { target } = this;
    this.open[target] = Math.min(1, this.open[target] + amount);
    if (this.open[target] < 1) return;
    this.#comeIn(OPENINGS[target].inside);
    // It shuts the way out behind it.
    this.open[target] = 0;
    this.onCue('gasp', target);
    this.onChange('in');
  }

  #comeIn(where) {
    const { stare, stareMore, stareMax, cuts } = NIGHT.inside;
    this.entries++;
    this.her = [...where];
    this.stare = 0;
    this.stareNeed = Math.min(stareMax, stare + stareMore * (this.entries - 1));
    this.#forget();
    // Moments in the stare, soonest first, when the lights will go.
    this.cuts = Array.from({ length: Math.min(cuts, this.entries - 1) }, () => this.stareNeed * (0.25 + this.random() * 0.55)).sort((a, b) => a - b);
    this.#enter('inside');
  }

  /** What was true only of the last visit. */
  #forget() {
    this.hidden = false;
    this.slipped = false;
    this.cuts = [];
  }

  /** The player's eyes were shut, and now it is in here with them. */
  #slip() {
    const { after, every, chance, far } = NIGHT.slip;
    const { player } = this;
    if (!player || player.inBed || this.time < after || this.time - this.lastSlip < every || this.random() > chance) return;
    const gap = ([x, z]) => Math.hypot(x - player.x, z - player.z);
    // Well out of sight, so it is never caught appearing.
    const [spot] = LURKS.filter((at) => gap(at) > far && !sees(player, at, 1.2)).sort((a, b) => gap(a) - gap(b));
    if (!spot) return;
    this.lastSlip = this.time;
    this.#comeIn(spot);
    this.hidden = true;
    this.slipped = true;
    this.target = this.#nearest(spot);
    this.nextCue = 1;
    this.onCue('floorboard', 'her');
  }

  #nearest([x, z]) {
    const gap = (id) => Math.hypot(OPENINGS[id].inside[0] - x, OPENINGS[id].inside[1] - z);
    return OPENING_IDS.reduce((best, id) => (gap(id) < gap(best) ? id : best));
  }

  #under(dt, player) {
    if (player.inBed) {
      this.phaseTime -= dt;
      this.calm += dt;
      if (this.calm >= NIGHT.under.leaves) {
        this.onCue('shudder', 'under');
        this.#leave();
      }
    } else if (this.phaseTime * this.haste >= this.#ramp(NIGHT.under.deadline)) this.#catch();
  }

  #inside(dt, player) {
    const { grace, speed, cutStep, cutStop } = NIGHT.inside;
    this.watched = !player.eyesShut && sees(player, this.her);
    if (this.watched) {
      if (this.hidden) {
        this.hidden = false;
        this.onChange('found');
      }
      this.stare += dt;
      if (this.stare >= this.cuts[0]) {
        this.cuts.shift();
        this.#approach(cutStep, cutStop);
        this.onChange('cut');
      }
      if (this.stare >= this.stareNeed) {
        this.onChange('out');
        this.onCue('slam', this.target);
        this.#leave();
        this.wait += 1.5;
      }
      return;
    }
    this.stare = Math.max(0, this.stare - dt * 2);
    const [waits, pace] = this.hidden ? [NIGHT.slip.grace, NIGHT.slip.pace] : [grace, 1];
    if (this.phaseTime > waits) this.#approach(this.#ramp(speed) * pace * dt);
  }

  /** @param {number} [stop] how near it may get, or 0 to come all the way and take them */
  #approach(distance, stop = 0) {
    const { x, z, inBed } = this.player;
    // In bed the player is out of reach from the foot, so it comes round the side without the nightstand.
    const goal = inBed ? [-BED.halfWidth - 0.4, z] : [x, z];
    while (distance > 0) {
      if (stop) distance = Math.min(distance, Math.hypot(goal[0] - this.her[0], goal[1] - this.her[1]) - stop);
      if (distance <= 0) return;
      const to = around(this.her, goal);
      const gap = Math.hypot(to[0] - this.her[0], to[1] - this.her[1]);
      const step = Math.min(distance, gap);
      if (gap > 1e-4) this.her = this.her.map((v, i) => v + ((to[i] - v) * step) / gap);
      distance = step < 1e-3 ? 0 : distance - step;
      if (Math.hypot(goal[0] - this.her[0], goal[1] - this.her[1]) < (inBed ? 0.15 : NIGHT.inside.reach)) {
        this.#catch();
        return;
      }
    }
  }

  #catch() {
    this.#enter('caught');
    this.running = false;
    this.epitaph = this.slipped ? SLIP_EPITAPH : this.target === 'under' ? UNDER_EPITAPH : OPENINGS[this.target].epitaph;
    this.onCaught({ how: this.target });
  }

  #leave() {
    this.#forget();
    this.#enter('away');
    this.wait = (this.#ramp(NIGHT.wait) / this.haste) * (0.75 + this.random() * 0.5);
  }

  #enter(phase) {
    this.phase = phase;
    this.phaseTime = 0;
    this.watched = false;
    this.nextCue = phase === 'away' ? Infinity : 1.4 + this.random();
  }

  /** The sounds that tell the player where it is. */
  #murmur() {
    this.nextCue = this.phaseTime + 1.8 + this.random() * 1.6;
    if (this.quiet && this.phase === 'trying') {
      if (this.open[this.target] < NIGHT.quietUntil) return;
      this.quiet = false;
    }
    if (this.phase === 'under') this.onCue(this.#pick(['scratch', 'scratch', 'moan']), 'under');
    else if (this.phase === 'inside') this.onCue(this.#pick(['croak', 'gasp', 'croak']), 'her');
    else {
      const { tries, moves } = OPENINGS[this.target];
      const how = this.open[this.target];
      this.onCue(how < 0.2 ? tries : how < 0.55 ? moves : this.#pick([moves, 'croak']), this.target);
    }
  }

  #ramp([first, worst]) {
    return first + (worst - first) * this.pressure;
  }

  #pick(list) {
    return list[Math.min(list.length - 1, Math.floor(this.random() * list.length))];
  }

  #shuffle(list) {
    const left = [...list];
    const out = [];
    while (left.length) out.push(...left.splice(Math.min(left.length - 1, Math.floor(this.random() * left.length)), 1));
    return out;
  }
}
