import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

const clamp01 = (t) => Math.min(1, Math.max(0, t));
const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3;
const smooth = (t) => clamp01(t) ** 2 * (3 - 2 * clamp01(t));

/** Seconds from the start of the jumpscare to the cut to black. */
export const JUMPSCARE_SECONDS = { loom: 1.55, drag: 1.9, drop: 1.95, floor: 1.9 };

const point = new Vector3();
const offset = new Vector3();
const turn = new Quaternion();
const twist = new Quaternion();

/** Holds the face in front of the lens: x right, y up, `distance` away, with roll in radians. */
function faceToCamera(world, x, y, distance, roll, exposure) {
  const { camera } = world.rig;
  point.set(x, y, -distance).applyQuaternion(camera.quaternion).add(camera.position);
  // The figure faces +Z and the camera looks down -Z, so sharing a rotation puts them face to face.
  turn.copy(camera.quaternion).multiply(twist.setFromEuler(new Euler(0, 0, roll)));
  world.placeFace(point, turn);
  world.faceLight.position.copy(point).lerp(camera.position, 0.6);
  // From below and to one side, like a torch under the chin.
  world.faceLight.position.add(offset.set(0.09, -0.1, 0).applyQuaternion(camera.quaternion));
  world.lightFace(point, exposure);
}

/** Hangs a moment too long as it was, then tears open. */
const unhinge = (t) => easeOut((t - 0.1) / 0.22) * 0.9 + smooth((t - 0.5) / 1) * 0.35;

const jitter = (t, amount) => Math.sin(t * 71) * amount + Math.sin(t * 113 + 1) * amount * 0.6;

/** Where it waits on the ceiling: belly down, feet over the player's head, face just under the plaster. */
const perch = { face: new Vector3(0.02, 2.17, -0.95), quaternion: new Quaternion().setFromEuler(new Euler(Math.PI / 2 + 0.05, 0, Math.PI)) };

/** Each runs every frame with seconds since stage 5 began. */
export const JUMPSCARES = {
  /** Straight at the player's face. */
  loom(world, t) {
    const hit = easeOut(t / 0.17);
    world.rig.override = { offset: new Vector3(0, 0, hit * 0.06), yaw: 0, pitch: 0.12 * hit, roll: 0 };
    world.setJaw(unhinge(t));
    if (t < 0.5) world.rig.shake = Math.max(world.rig.shake, 1.25);
    const distance = MathUtils.lerp(1.5, 0.36, hit) - smooth((t - 0.5) / 1.0) * 0.08;
    faceToCamera(world, jitter(t, 0.006), 0.03 + jitter(t + 3, 0.005), distance, 0.12 + jitter(t + 7, 0.03), 1.5 + hit * 2);
  },

  /** Seizes the player, then hauls them off the foot of the bed. */
  drag(world, t) {
    const hit = easeOut(t / 0.16);
    const pull = clamp01((t - 0.55) / 1.15) ** 2;
    world.rig.override = {
      offset: new Vector3(Math.sin(pull * 9) * 0.08 * pull, -0.12 * hit * (1 - pull) - 0.72 * smooth(pull * 1.15), -2.9 * pull),
      yaw: Math.sin(pull * 7) * 0.14,
      pitch: 0.05 * hit + pull * 0.42,
      roll: pull * 0.75,
    };
    world.setJaw(unhinge(t));
    if (t < 0.45) world.rig.shake = Math.max(world.rig.shake, 1.2);
    else world.rig.shake = Math.max(world.rig.shake, 0.55);
    faceToCamera(world, jitter(t, 0.007), 0.03 + jitter(t + 2, 0.005), MathUtils.lerp(1.0, 0.36, hit), -0.2 + jitter(t + 5, 0.03), 1.5 + hit * 1.6);
  },

  /** Has the player by the ankle: they hit the floor, and it comes up over them. */
  floor(world, t) {
    const down = clamp01(t / 0.34) ** 2;
    const hit = easeOut((t - 0.36) / 0.16);
    world.rig.override = { offset: new Vector3(0, -1.22 * down, 0.1 * down), yaw: 0, pitch: 0.32 * down, roll: 0.55 * down };
    world.setJaw(unhinge(t - 0.3));
    if (t > 0.3 && t < 0.9) world.rig.shake = Math.max(world.rig.shake, 1.25);
    faceToCamera(world, jitter(t, 0.006), 0.03 + jitter(t + 3, 0.005), MathUtils.lerp(1.3, 0.36, hit), -0.3 + jitter(t + 7, 0.03), hit * 3);
  },

  /** The player looks up a moment too late. It lies flat along the ceiling, then its head swings down. */
  drop(world, t) {
    const up = smooth(t / 0.3);
    const fall = clamp01((t - 0.32) / 0.2) ** 2;
    world.rig.override = { offset: new Vector3(0, 0, 0), yaw: 0.05 * up, pitch: up * 1.0, roll: 0 };
    world.setJaw(unhinge(t - 0.3));
    if (t > 0.42 && t < 0.95) world.rig.shake = Math.max(world.rig.shake, 1.25);
    const distance = MathUtils.lerp(1.55, 0.36, fall) - smooth((t - 0.9) / 1.0) * 0.08;
    const roll = Math.PI + 0.1 + jitter(t, 0.03) * fall;
    faceToCamera(world, jitter(t, 0.006) * fall, -0.05 * fall, distance, roll, 0.8 + fall * 2.6);
    if (fall === 1) return;
    const { face, quaternion } = perch;
    world.placeFace(face.clone().lerp(point, fall), quaternion.clone().slerp(turn, fall));
  },
};
