import { Color, FogExp2, Group, MathUtils, Mesh, MeshBasicMaterial, PointLight, Quaternion, Scene, SphereGeometry, Vector3 } from 'three';
import { LENS_PUSH, LIGHTS_OUT, NIGHT } from '../config.js';
import { ANCHORS, Bedroom } from './bedroom.js';
import { CameraRig } from './cameraRig.js';
import { buildFigure, buildHand } from './figure.js';
import { JUMPSCARES } from './jumpscares.js';
import { CLOSET, ROOM } from './layout.js';
import { GRIPS } from './grips.js';
import { findNode } from './models.js';
import { reach } from './rig.js';

const CALM = { hall: 0, feet: 0, door: 0, closet: 0, window: 0, eyes: 0, hands: 0, shudder: 0, rattle: 0, knob: false, plaster: false, figure: null, look: [0, 0] };
const EASED = ['hall', 'feet', 'door', 'closet', 'eyes', 'hands'];
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 16));
/** How much more there is to see by when the player has to find their way around, early in the night and late. */
const NIGHT_GLOW = [2.6, 1.7];
/** It throws its weight at whatever it is opening this often, and moves it this far beyond where it had got to. */
const HEAVE = { seconds: 1.35, door: 0.02, closet: 0.02, window: 0.035 };
/** How far its head tips over while it pushes. */
const LEAN = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.48);
const damp = MathUtils.damp;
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
  /** @param {object} models @param {(light: string) => void} [onBulbFail] called as each bulb starts to fail
   * @param {(where: string) => void} [onHeave] called each time it throws its weight at something */
  constructor(models, onBulbFail, onHeave) {
    this.onBulbFail = onBulbFail;
    this.onHeave = onHeave;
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
    // Only the rigged figure has arms that can hold on to something.
    const poses = ['stand', 'peek', 'crawl', 'lunge', ...(this.models.get('figure') ? ['push'] : [])];
    for (const [i, pose] of poses.entries()) {
      const figure = new Group();
      const body = this.models.figure(pose) ?? buildFigure(pose === 'crawl' ? 'lunge' : pose);
      figure.add(body);
      figure.visible = false;
      const { face, tilt = new Vector3(0, 0, 1), mesh, jaw = 0, isModel } = body.userData;
      figure.userData = { face, tilt, mesh, jaw, arms: body.userData.arms, head: body.userData.head ?? (isModel ? null : findNode(body, 'head')) };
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
    this.heave = 0;
    this.grip = null;
    this.facePosition = new Vector3();
    this.dying = new Set();
    this.jumpscare = null;
    this.night = null;
    this.shocked = { t: Infinity, at: null };
    this.rig.body = null;
    this.room.glow = 1;
    this.eyes.position.set(-ROOM.x + 0.05, 1.56, CLOSET.near - 0.36);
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

  /** Hands the room to the get-up game. From here on it follows `night` and `body`, not setStage. */
  setNight(night, body) {
    this.night = night;
    this.rig.body = body;
    this.wrongs = [];
    // Close to the gap, where someone standing in front of it can meet them.
    this.eyes.position.set(-ROOM.x + 0.04, 1.6, CLOSET.near - 0.17);
  }

  /** One more small thing is different. Only things nobody can walk into. */
  goWrong() {
    const left = ['coat', 'portrait', 'clock'].filter((name) => !this.wrongs.includes(name));
    if (!left.length) return;
    this.wrongs.push(left[Math.floor(Math.random() * left.length)]);
    this.room.setWrongs(this.wrongs);
  }

  /** The player puts their weight against something. */
  thump() {
    this.rig.shake = Math.max(this.rig.shake, 0.14);
  }

  /** It is right there for a moment. @param {string} [at] the opening it threw itself at, if any */
  shock(at = null) {
    this.shocked = { t: 0, at };
    this.rig.shake = Math.max(this.rig.shake, 1);
    if (at) this.values[at] = this.night.open[at] * { door: 0.36, closet: 0.5, window: 1 }[at];
  }

  /** What the player's body can bump into. */
  get obstacles() {
    const { chair, nightstand } = this.room;
    return { door: this.values.door, closet: this.values.closet, chair: [chair.position.x, chair.position.z], nightstand: [nightstand.position.x, nightstand.position.z] };
  }

  /** Turns the rules' idea of the night into the same values the scare paths use. */
  #followNight(dt) {
    const { night, values } = this;
    const { phase, target, open, phaseTime } = night;
    if (phase === 'caught') return;
    this.shocked.t += dt;
    this.room.glow = MathUtils.lerp(...NIGHT_GLOW, night.pressure);
    const ease = (key, to, speed = 9) => (values[key] = damp(values[key], to, speed, dt));
    const trying = phase === 'trying' ? target : null;
    ease('door', open.door * 0.36);
    ease('closet', open.closet * 0.5);
    ease('window', open.window, 7);
    ease('hall', trying === 'door' || open.door > 0 ? NIGHT.hallLight : 0, 2.5);
    ease('feet', trying === 'door' ? 1 : 0, 3);
    ease('eyes', trying === 'closet' ? this.#closetEyes(open.closet) : 0, 6);
    ease('hands', phase === 'under' ? MathUtils.smoothstep(phaseTime, 1.5, 4.5) : 0, 4);
    const beat = phaseTime % HEAVE.seconds;
    this.pushing = trying;
    this.heave = trying ? Math.exp(-beat * 4.5) * MathUtils.smoothstep(beat, 0, 0.07) : 0;
    if (trying && beat < dt && phaseTime > dt) this.onHeave?.(trying);
    values.knob = trying === 'door' && open.door < 0.25;
    values.rattle = trying === 'closet' && open.closet < 0.4 ? 1 : 0;
    values.shudder = phase === 'under' ? 1 : 0;

    const stage = phase === 'inside' && !night.hidden ? 3 : night.danger > 0.3 ? 2 : 1;
    if (stage !== this.stage) {
      this.stage = stage;
      this.stageTime = 0;
    }
    this.#show(this.#whereabouts(trying, open));
  }

  /** Two points of light behind the slats, until there is a face to see instead. */
  #closetEyes(open) {
    return MathUtils.smoothstep(open, 0.12, 0.3) * (this.figures.push ? 1 - MathUtils.smoothstep(open, 0.4, 0.6) : 1);
  }

  /** Where it can be seen from, if anywhere. */
  #whereabouts(trying, open) {
    const { night } = this;
    const flash = 1 - MathUtils.smoothstep(this.shocked.t, 0.15, 0.9);
    const burst = this.shocked.at === trying ? flash : 0;
    if (trying && this.figures.push && open[trying] > 0.06) {
      const { face, yaw } = GRIPS[trying](Math.max(open[trying], burst), this.#moved(trying), this.heave);
      return { pose: 'push', face, yaw, lit: { door: 0.05, closet: 0.03, window: 0.12 }[trying] + burst * 0.3, grip: trying };
    }
    if (night.phase === 'inside') {
      const [x, z] = night.her;
      const { eye } = this.rig;
      const near = 1 - MathUtils.smoothstep(Math.hypot(x - eye.x, z - eye.z), 1, 2.4);
      return { pose: 'stand', feet: [x, 0, z], lit: 0.1 + near * 0.5 + flash * 0.5 };
    }
    if (trying === 'door' && (open.door > 0.35 || burst)) {
      const back = (1 - MathUtils.smoothstep(open.door, 0.4, 0.75)) * (1 - burst);
      return { pose: 'peek', face: [0.6 + back * 0.3, 1.64, -4.14 - back * 0.75], yaw: 0, lit: 0.05 + burst * 0.3 };
    }
    if (trying === 'window' && open.window > 0.12) {
      const back = (1 - MathUtils.smoothstep(open.window, 0.2, 0.8)) * (1 - burst);
      return { pose: 'stand', face: [ROOM.x + 0.24 + back * 0.4, 1.32 - back * 0.25, -2.75], yaw: -Math.PI / 2, lit: 0.12 + burst * 0.6 };
    }
    return null;
  }

  /** Where an opening really is this frame, with the last heave on top. */
  #moved(id) {
    return this.values[id] + (this.pushing === id ? this.heave * HEAVE[id] : 0);
  }

  startJumpscare(type) {
    this.pushing = null;
    this.jumpscare = { run: JUMPSCARES[type], t: 0 };
    this.#show({ pose: 'lunge', face: [0, 1, -3] });
  }

  #show(spec) {
    for (const [pose, figure] of Object.entries(this.figures)) figure.visible = pose === spec?.pose;
    this.active = spec ? this.figures[spec.pose] : null;
    this.grip = spec?.grip ?? null;
    if (!this.active) return;
    const { face, jaw } = this.active.userData;
    this.setJaw(jaw);
    const at = new Vector3(...(spec.face ?? spec.feet));
    const { eye } = this.rig;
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
    if (this.night) this.#followNight(dt);
    const dread = this.night ? this.night.danger : this.stage / 5;
    this.dread = MathUtils.damp(this.dread, this.jumpscare ? 1 : dread, this.jumpscare ? 12 : 1.6, dt);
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
    room.setDoor(this.#moved('door'));
    room.setWindow(values.window < 0.002 ? 0 : this.#moved('window'));
    // A failing bulb: a constant shiver, and every few seconds it nearly dies.
    const dip = Math.max(0, Math.sin(time * 0.9) * Math.sin(time * 2.3) - 0.72) * 3;
    room.setHall(values.hall * (0.95 + Math.sin(time * 13) * Math.sin(time * 5.3) * 0.05) * (1 - Math.min(0.75, dip)), values.feet);

    // The handle is tried, released, then tried again.
    const cycle = (t % 2.6) / 2.6;
    const turn = values.knob ? Math.max(0, Math.sin(Math.min(1, cycle / 0.5) * Math.PI)) : 0;
    room.knob.rotation.z = -turn * 0.75 + (turn > 0.9 ? Math.sin(time * 60) * 0.03 : 0);

    const burst = Math.exp(-(t % 3.1) * 3.2);
    room.setCloset(this.#moved('closet'), values.rattle ? Math.sin(time * 47) * burst : 0);
    const shake = values.shudder * Math.exp(-(t % 3.4) * 2.6);
    room.bed.position.set(Math.sin(time * 41) * 0.008 * shake, Math.abs(Math.sin(time * 33)) * 0.018 * shake, 0);
    // Felt through the mattress, so only while lying on it.
    if (shake > 0.3 && (this.rig.body?.inBed ?? true)) this.rig.shake = Math.max(this.rig.shake, shake * 0.22);

    // Now and then the eyes in the closet blink too.
    const blink = time % 4.3 < 0.13 ? 0.05 : 1;
    this.eyes.visible = values.eyes > 0.01;
    this.eyeGlow.opacity = values.eyes;
    this.eyes.scale.set(1, blink, 1);
    if (this.grip === 'closet') {
      // In its own head, leaning with it.
      this.eyes.quaternion.copy(this.active.quaternion).multiply(LEAN);
      this.eyes.position.set(0, 0.02, 0.012).applyQuaternion(this.eyes.quaternion).add(this.facePosition);
    } else this.eyes.lookAt(this.rig.eye.x, this.rig.eye.y, this.rig.eye.z);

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
    if (this.grip) {
      active.updateMatrixWorld(true);
      const { hands } = GRIPS[this.grip](this.night.open[this.grip], this.#moved(this.grip), this.heave);
      for (const side of ['left', 'right']) reach(active.userData.arms[side], hands[side]);
      this.setJaw(jaw + 0.15 + this.heave * 0.35);
    }
    // Once it is close, its mouth starts to come open, too slowly to be sure of.
    if (this.stage === 4 || this.night?.phase === 'inside') this.setJaw(jaw + MathUtils.smoothstep(this.stageTime, 1, 9) * 0.45);
    const facePosition = face.clone().applyQuaternion(active.quaternion).add(active.position);
    this.facePosition = facePosition.clone();
    this.faceLight.position.copy(facePosition).lerp(this.rig.eye, 0.28).add(new Vector3(this.grip === 'door' ? -0.14 : 0.42, -0.34, 0));
    // Down at the foot of the bed that would put it inside the duvet.
    this.faceLight.position.y = Math.max(this.faceLight.position.y, 0.92);
    if (this.grip && this.grip !== 'window') {
      // Until its face is in the gap, the hand round the edge is all there is to see.
      const hidden = 1 - MathUtils.smoothstep(this.night.open[this.grip], 0.35, 0.6);
      const knuckles = active.userData.arms.right.fingers[1][0].getWorldPosition(new Vector3());
      const beside = knuckles.clone().lerp(this.rig.eye, 0.3);
      facePosition.lerp(knuckles, hidden);
      this.faceLight.position.lerp(beside, hidden);
      this.lit = Math.max(this.lit, hidden * 0.26);
    }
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
    if (name === 'her' && this.night) return new Vector3(this.night.her[0], 1.6, this.night.her[1]);
    return ANCHORS[name] ?? null;
  }
}
