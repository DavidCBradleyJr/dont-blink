import { Color, FogExp2, Group, MathUtils, Mesh, MeshBasicMaterial, PointLight, Quaternion, Scene, SphereGeometry, Vector3 } from 'three';
import { LENS_PUSH, LIGHTS_OUT } from '../config.js';
import { ANCHORS, Bedroom, CLOSET, ROOM } from './bedroom.js';
import { CameraRig } from './cameraRig.js';
import { buildFigure, buildHand } from './figure.js';
import { JUMPSCARES } from './jumpscares.js';
import { findNode } from './models.js';

const CALM = { hall: 0, feet: 0, door: 0, closet: 0, eyes: 0, hands: 0, shudder: 0, rattle: 0, knob: false, plaster: false, figure: null, look: [0, 0] };
const EASED = ['hall', 'feet', 'door', 'closet', 'eyes', 'hands'];
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 16));
const smooth = (t) => t * t * (3 - 2 * t);

/** A light going out, `t` seconds after it starts to. */
const DYING = {
  fade: (t) => 1 - MathUtils.smoothstep(t, 0, 1.6),
  /** Stutters twice, flares, and is gone. */
  fail(t) {
    if (t <= 0) return 1;
    if (t < 0.55) return Math.sin(t * 61) * Math.sin(t * 23) > 0.1 ? 0.12 : 0.85;
    return t < 0.63 ? 1.7 : 0;
  },
};

/** Everything in 3D: turns stage states from paths.js into a room that moves. */
export class World {
  /** @param {object} models @param {(light: string) => void} [onBulbFail] called as each bulb starts to fail */
  constructor(models, onBulbFail) {
    this.onBulbFail = onBulbFail;
    this.models = models;
    this.scene = new Scene();
    this.scene.background = new Color(0x010204);
    this.scene.fog = new FogExp2(0x02040a, 0.06);
    this.rig = new CameraRig();
    this.room = new Bedroom(models);
    this.scene.add(this.room.root);
    this.figures = {};
    this.time = 0;

    this.eyes = new Group();
    const glow = new MeshBasicMaterial({ color: new Color(1.9, 1.75, 1.3), transparent: true, fog: false });
    for (const x of [-0.04, 0.04]) {
      const eye = new Mesh(new SphereGeometry(0.0145, 12, 10), glow);
      eye.position.x = x;
      this.eyes.add(eye);
    }
    this.eyeGlow = glow;
    this.eyes.position.set(-ROOM.x + 0.05, 1.56, CLOSET.near - 0.36);
    this.scene.add(this.eyes);

    this.hands = new Group();
    for (const side of [-1, 1]) {
      const hand = buildHand(0.75, side < 0);
      hand.position.set(side * 0.42, 0, 0);
      hand.rotation.set(-0.3, side * 0.12, 0);
      hand.scale.setScalar(1.45);
      this.hands.add(hand);
    }
    this.scene.add(this.hands);

    // Follows the figure so its face is just readable against the dark.
    this.faceLight = new PointLight(0xa9c4ff, 0, 3.2, 1.6);
    this.scene.add(this.faceLight);
    // Red from behind and beside, to cut the figure out of the dark.
    this.rimLight = new PointLight(0xff2410, 0, 2.6, 1.4);
    this.scene.add(this.rimLight);
    this.reset();
  }

  /** Sculpts the figures one per frame, so the title screen keeps drawing. */
  async prepareFigures(onProgress) {
    const poses = ['stand', 'peek', 'crawl', 'lunge'];
    for (const [i, pose] of poses.entries()) {
      const figure = new Group();
      const body = this.models.figure(pose) ?? buildFigure(pose === 'crawl' ? 'lunge' : pose);
      figure.add(body);
      figure.visible = false;
      const { face, tilt = new Vector3(0, 0, 1), mesh, jaw = 0, isModel } = body.userData;
      figure.userData = { face, tilt, mesh, jaw, head: body.userData.head ?? (isModel ? null : findNode(body, 'head')) };
      if (figure.userData.head) figure.userData.headRest = figure.userData.head.quaternion.clone();
      this.figures[pose] = figure;
      this.scene.add(figure);
      onProgress?.((i + 1) / poses.length);
      await nextFrame();
    }
  }

  reset() {
    this.values = { ...CALM };
    this.tweens = {};
    this.stage = 0;
    this.stageTime = 0;
    this.dread = 0;
    this.dying = new Set();
    this.jumpscare = null;
    this.rig.reset();
    this.#show(null);
    this.room.dropPlaster(false);
    this.room.setWrongs([]);
    this.#apply(0);
  }

  /** @param {{ stage: number, state: object, ease: object, wrongs?: string[] }} next */
  setStage({ stage, state, ease = {}, wrongs = [] }) {
    const target = { ...CALM, ...state };
    if (wrongs.includes('closet')) target.closet = Math.max(target.closet, 0.11);
    this.room.setWrongs(wrongs);
    this.stage = stage;
    this.stageTime = 0;
    for (const key of EASED) {
      if (ease[key]) this.tweens[key] = { from: this.values[key], to: target[key], seconds: ease[key], t: 0 };
      else {
        delete this.tweens[key];
        this.values[key] = target[key];
      }
    }
    for (const key of ['knob', 'shudder', 'rattle']) this.values[key] = target[key];
    this.rig.bias = { yaw: target.look[0], pitch: target.look[1] };
    this.room.dropPlaster(target.plaster);
    this.#show(target.figure);
  }

  startJumpscare(type) {
    this.jumpscare = { run: JUMPSCARES[type], t: 0 };
    this.#show({ pose: 'lunge', face: [0, 1, -3] });
  }

  #show(spec) {
    for (const [pose, figure] of Object.entries(this.figures)) figure.visible = pose === spec?.pose;
    this.active = spec ? this.figures[spec.pose] : null;
    if (!this.active) return;
    const { face, jaw } = this.active.userData;
    this.setJaw(jaw);
    const at = new Vector3(...(spec.face ?? spec.feet));
    const eye = this.rig.home;
    const yaw = spec.yaw ?? Math.atan2(eye.x - at.x, eye.z - at.z);
    this.active.rotation.set(spec.pitch ?? 0, yaw, spec.roll ?? 0, 'YXZ');
    this.active.position.copy(at);
    if (spec.face) this.active.position.sub(face.clone().applyQuaternion(this.active.quaternion));
    this.enter = spec.enter ?? null;
    this.lit = spec.lit ?? 1;
    this.basePosition = this.active.position.clone();
    this.baseRotation = this.active.quaternion.clone();
  }

  /** Puts the figure's face at `position`, turned to `quaternion`. Used by jumpscares. */
  placeFace(position, quaternion) {
    if (!this.active) return;
    this.active.quaternion.copy(quaternion);
    this.active.position.copy(position).sub(this.active.userData.face.clone().applyQuaternion(quaternion));
    this.active.updateMatrixWorld(true);
  }

  update(dt) {
    this.time += dt;
    this.stageTime += dt;
    for (const [key, tween] of Object.entries(this.tweens)) {
      tween.t = Math.min(1, tween.t + dt / tween.seconds);
      this.values[key] = MathUtils.lerp(tween.from, tween.to, smooth(tween.t));
      if (tween.t === 1) delete this.tweens[key];
    }
    this.dread = MathUtils.damp(this.dread, this.jumpscare ? 1 : this.stage / 5, this.jumpscare ? 12 : 1.6, dt);
    const beat = (this.time * (1 + this.dread * 0.9)) % 1;
    const pulse = Math.exp(-beat * 9) + Math.exp(-(((beat - 0.28) * 14) ** 2)) * 0.6;
    this.#killLights();
    this.rig.push = this.dread * LENS_PUSH;
    this.room.setDread(this.dread, Math.min(1, pulse));
    this.#apply(dt);
    this.room.update(dt);
    this.models.update(dt);

    if (this.jumpscare) {
      this.jumpscare.t += dt;
      this.jumpscare.run(this, this.jumpscare.t);
      this.rig.update(dt, this.stage);
      this.jumpscare.run(this, this.jumpscare.t);
    } else {
      this.#idle();
      this.rig.update(dt, this.stage);
    }
  }

  #killLights() {
    for (const [name, { stage, after, how }] of Object.entries(LIGHTS_OUT)) {
      // A stage that was skipped, or blinked through, takes its light with it.
      const t = this.stage < stage ? -1 : this.stage > stage ? Infinity : this.stageTime - after;
      this.room.power[name] = DYING[how](t);
      // Back on, so it can fail again.
      if (t < 0) this.dying.delete(name);
      if (t > 0 && !this.dying.has(name)) {
        this.dying.add(name);
        if (how === 'fail' && t !== Infinity && (name !== 'hall' || this.values.hall > 0)) this.onBulbFail?.(name);
      }
    }
  }

  #apply() {
    const { room, values, time } = this;
    const t = this.stageTime;
    room.setDoor(values.door);
    // A failing bulb: a constant shiver, and every few seconds it nearly dies.
    const dip = Math.max(0, Math.sin(time * 0.9) * Math.sin(time * 2.3) - 0.72) * 3;
    room.setHall(values.hall * (0.95 + Math.sin(time * 13) * Math.sin(time * 5.3) * 0.05) * (1 - Math.min(0.75, dip)), values.feet);

    // The handle is tried, released, then tried again.
    const cycle = (t % 2.6) / 2.6;
    const turn = values.knob ? Math.max(0, Math.sin(Math.min(1, cycle / 0.5) * Math.PI)) : 0;
    room.knob.rotation.z = -turn * 0.75 + (turn > 0.9 ? Math.sin(time * 60) * 0.03 : 0);

    const burst = Math.exp(-(t % 3.1) * 3.2);
    room.setCloset(values.closet, values.rattle ? Math.sin(time * 47) * burst : 0);
    const shake = values.shudder * Math.exp(-(t % 3.4) * 2.6);
    room.bed.position.set(Math.sin(time * 41) * 0.008 * shake, Math.abs(Math.sin(time * 33)) * 0.018 * shake, 0);
    if (shake > 0.3) this.rig.shake = Math.max(this.rig.shake, shake * 0.22);

    // Now and then the eyes in the closet blink too.
    const blink = time % 4.3 < 0.13 ? 0.05 : 1;
    this.eyes.visible = values.eyes > 0.01;
    this.eyeGlow.opacity = values.eyes;
    this.eyes.scale.set(1, blink, 1);
    this.eyes.lookAt(this.rig.home);

    this.hands.visible = values.hands > 0.01;
    this.hands.position.set(0, 0.665 - (1 - values.hands) * 0.3, -1.8);
    this.hands.children.forEach((hand, i) => {
      const tap = Math.max(0, Math.sin(time * 1.3 + i * 2.2) - 0.9) * 10;
      hand.position.y = tap * 0.012;
    });
  }

  /** It is standing still. Mostly. */
  #idle() {
    const { active, time } = this;
    if (!active) {
      this.faceLight.intensity = 0;
      this.rimLight.intensity = 0;
      return;
    }
    active.position.copy(this.basePosition);
    if (this.enter) {
      const { from, during } = this.enter;
      active.position.addScaledVector(new Vector3(...from), 1 - MathUtils.smoothstep(this.stageTime, ...during));
    }
    active.position.y += Math.sin(time * 1.1) * 0.004;
    active.quaternion.copy(this.baseRotation).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.sin(time * 0.5) * 0.008));
    const { head, headRest, face, tilt, jaw } = active.userData;
    if (head) {
      const twitch = time % 5.7 < 0.09 ? 0.16 : 0;
      head.quaternion.copy(headRest).multiply(new Quaternion().setFromAxisAngle(tilt, Math.sin(time * 0.37) * 0.05 + twitch));
    }
    // Once it is close, its mouth starts to come open, too slowly to be sure of.
    if (this.stage === 4) this.setJaw(jaw + MathUtils.smoothstep(this.stageTime, 1, 9) * 0.45);
    const facePosition = face.clone().applyQuaternion(active.quaternion).add(active.position);
    this.faceLight.position.copy(facePosition).lerp(this.rig.home, 0.28).add(new Vector3(0.42, -0.34, 0));
    // Down at the foot of the bed that would put it inside the duvet.
    this.faceLight.position.y = Math.max(this.faceLight.position.y, 0.92);
    this.lightFace(facePosition, 0.75 * this.lit);
  }

  /** @param {number} open 0 as sculpted, 1 unhinged. Only the rigged figure has a jaw to open. */
  setJaw(open) {
    const mesh = this.active?.userData.mesh;
    if (mesh) mesh.morphTargetInfluences[0] = open;
  }

  /** Keeps the face equally exposed however close the light is to it. */
  lightFace(facePosition, exposure) {
    this.faceLight.intensity = exposure * this.faceLight.position.distanceTo(facePosition) ** this.faceLight.decay;
    this.rimLight.position.set(0.5, 0.12, -0.32).applyQuaternion(this.rig.camera.quaternion).add(facePosition);
    // Fades near the ceiling, where it would show up as a lamp instead of an edge.
    this.rimLight.intensity = exposure * 1.1 * this.dread * MathUtils.smoothstep(ROOM.height - this.rimLight.position.y, 0.15, 0.9);
  }

  anchor(name) {
    return ANCHORS[name] ?? null;
  }
}
