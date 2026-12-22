import { BODY } from '../config.js';
import { BED, CLOSET, DOOR, ROOM, SWING } from '../scene/layout.js';
import { OPENINGS, OPENING_IDS, sees } from './night.js';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const smooth = (t) => t * t * (3 - 2 * t);
/** Propped on a pillow, looking down the bed. */
const RESTING = -0.17;
/** Where the player's feet land after sliding off the end of the bed. */
const FOOT = [0, BED.foot - 0.4];

/**
 * The player: lying in bed or on their feet, where they are and which way they look.
 * Yaw 0 looks along -Z, toward the foot of the bed, and grows to the left.
 */
export class Body {
  /** @param {{ x: number, y: number, z: number }} pillow where their eyes are when lying down */
  constructor(pillow) {
    this.pillow = pillow;
    this.reset();
  }

  reset() {
    this.x = this.pillow.x;
    this.z = this.pillow.z;
    this.y = this.pillow.y;
    this.yaw = 0;
    this.pitch = RESTING;
    this.inBed = true;
    /** Set while climbing out or in: { from, to, t, seconds }. */
    this.climb = null;
    this.walked = 0;
    this.moving = 0;
  }

  /**
   * @param {{ move: { x: number, y: number }, look: { x: number, y: number } }} input
   *   move: -1..1, x right and y forward. look: radians to turn this frame, x left and y up.
   * @param {{ door: number, closet: number, chair: number[], nightstand: number[] }} room how far things are open, and where the furniture is
   * @returns {boolean} whether a foot came down
   */
  update(dt, { move, look }, room) {
    this.yaw += look.x;
    this.pitch = clamp(this.pitch + look.y, -1.2, 1.1);
    if (this.inBed && !this.climb) this.yaw = clamp(this.yaw, -1.25, 1.25);
    const push = Math.hypot(move.x, move.y);
    if (this.climb) {
      this.#climb(dt);
      return false;
    }
    if (this.inBed) {
      if (push > 0.5) this.getUp();
      return false;
    }
    const scale = push > 1 ? 1 / push : 1;
    const speed = BODY.speed * scale * dt;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const [fromX, fromZ] = [this.x, this.z];
    this.x += (move.x * cos - move.y * sin) * speed;
    this.z += (-move.x * sin - move.y * cos) * speed;
    this.#collide(room);
    const step = Math.hypot(this.x - fromX, this.z - fromZ);
    this.moving += ((step > 0.001 ? 1 : 0) - this.moving) * Math.min(1, dt * 8);
    const before = Math.floor(this.walked / 0.68);
    this.walked += step;
    return Math.floor(this.walked / 0.68) !== before;
  }

  getUp() {
    if (!this.inBed || this.climb) return;
    this.inBed = false;
    this.climb = { from: [this.x, this.y, this.z], to: [FOOT[0], BODY.eyeHeight, FOOT[1]], t: 0, seconds: BODY.getUp };
  }

  /** Off the floor at once, so a last-moment dive still counts. */
  getIn() {
    if (this.inBed || this.climb) return;
    this.inBed = true;
    // Unwind any full turns, then come to rest facing the room.
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    const { x, y, z } = this.pillow;
    this.climb = { from: [this.x, this.y, this.z], to: [x, y, z], t: 0, seconds: BODY.getIn, yaw: this.yaw, pitch: this.pitch };
  }

  #climb(dt) {
    const { climb } = this;
    climb.t = Math.min(1, climb.t + dt / climb.seconds);
    const t = smooth(climb.t);
    const [x, y, z] = climb.from.map((v, i) => v + (climb.to[i] - v) * t);
    // A dip in the middle, for the weight going over.
    Object.assign(this, { x, z, y: y - Math.sin(climb.t * Math.PI) * 0.12 });
    if (climb.yaw !== undefined) {
      this.yaw = climb.yaw * (1 - t);
      this.pitch = climb.pitch + (RESTING - climb.pitch) * t;
    }
    if (climb.t === 1) this.climb = null;
  }

  /** What the Use button would do now: shut an opening, get into bed, or get up. */
  target(open) {
    if (this.climb) return null;
    if (this.inBed) return 'up';
    const reachable = OPENING_IDS.filter((id) => open[id] > 0 && this.#reaches(OPENINGS[id]));
    if (reachable.length) return reachable[0];
    // Any side of the bed will do.
    const near = [clamp(this.x, -BED.halfWidth, BED.halfWidth), clamp(this.z, BED.foot, BED.head)];
    const close = Math.hypot(near[0] - this.x, near[1] - this.z) < 0.9;
    return close && sees(this, [0, -0.9], BODY.facing) ? 'bed' : null;
  }

  /** Judged by its nearest edge, so standing right up against one end of it still counts. */
  #reaches({ at, half }) {
    const near = [clamp(this.x, at[0] - half[0], at[0] + half[0]), clamp(this.z, at[1] - half[1], at[1] + half[1])];
    return Math.hypot(near[0] - this.x, near[1] - this.z) < BODY.reach && (sees(this, at, BODY.facing) || sees(this, near, BODY.facing));
  }

  #collide({ door, closet, chair, nightstand }) {
    const r = BODY.radius;
    // Twice, so that being pushed off one thing cannot leave the player inside another.
    for (let i = 0; i < 2; i++) {
      this.#outOfBox(-BED.halfWidth - 0.06, BED.halfWidth + 0.06, BED.foot - 0.06, ROOM.back, r);
      // The nightstand closes off the gap beside the bed.
      this.#outOfBox(BED.halfWidth, ROOM.x, nightstand[1] - 0.25, ROOM.back, r);
      this.#outOfCircle(chair[0], chair[1], 0.27 + r);
      const swing = door * SWING.door;
      const width = DOOR.right - DOOR.left;
      if (door > 0) this.#outOfLeaf(DOOR.right, ROOM.front, -Math.cos(swing) * width, Math.sin(swing) * width, r);
      const turn = closet * SWING.closet;
      const wide = CLOSET.near - CLOSET.far;
      if (closet > 0) this.#outOfLeaf(-ROOM.x, CLOSET.far, Math.sin(turn) * wide, Math.cos(turn) * wide, r);
      this.x = clamp(this.x, -ROOM.x + r, ROOM.x - r);
      this.z = clamp(this.z, ROOM.front + r, ROOM.back - r);
    }
  }

  #outOfBox(x0, x1, z0, z1, r) {
    const dx = [this.x - (x0 - r), x1 + r - this.x];
    const dz = [this.z - (z0 - r), z1 + r - this.z];
    if (Math.min(...dx, ...dz) <= 0) return;
    const least = Math.min(...dx, ...dz);
    if (least === dz[0]) this.z = z0 - r;
    else if (least === dx[0]) this.x = x0 - r;
    else if (least === dx[1]) this.x = x1 + r;
    else this.z = z1 + r;
  }

  #outOfCircle(cx, cz, r) {
    const dx = this.x - cx;
    const dz = this.z - cz;
    const d = Math.hypot(dx, dz);
    if (d >= r || d === 0) return;
    this.x = cx + (dx / d) * r;
    this.z = cz + (dz / d) * r;
  }

  /** A door leaf, from its hinge along [dx, dz]. */
  #outOfLeaf(hx, hz, dx, dz, r) {
    const t = clamp(((this.x - hx) * dx + (this.z - hz) * dz) / (dx * dx + dz * dz), 0, 1);
    this.#outOfCircle(hx + dx * t, hz + dz * t, r);
  }
}
