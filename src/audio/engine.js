import { audio as available } from 'virtual:asset-manifest';
import { filter, noise } from './parts.js';
import { SYNTH } from './synth.js';

/** Loudness of each sound in the mix. */
const LEVELS = {
  heartbeat: 0.55, knob: 1.0, hinge: 1.3, floorboard: 0.8, step: 0.8, scratch: 1.2, shudder: 0.8, rustle: 1.2,
  rattle: 0.9, breath: 0.75, whisper: 1.4, ceiling: 0.95, drag: 0.7, sting: 0.6,
  ear: 2.2, croak: 1.9, gasp: 1.6, moan: 1.3, jaw: 0.9, scream: 2.4, bulb: 1.8,
  slam: 1.0, tap: 1.1, sash: 1.0, footstep: 0.45,
};
const LOOKAHEAD = 0.15;
/** The room as heard with eyes open, and through the dark of closed ones. */
const OPEN_HZ = 20000;
const DARK_HZ = 700;

/**
 * Plays every sound in the game. A file in public/audio named after a sound
 * (`hinge.mp3`) replaces the synthesized one. No other code has to change.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.samples = new Map();
    this.volume = 0.8;
    this.stage = 0;
    this.beating = false;
  }

  /** Must be called from a click or key press, or the browser keeps it silent. */
  async unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.#build();
      this.#loadSamples();
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  #build() {
    const { ctx } = this;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -7;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.16;
    this.master.connect(limiter).connect(ctx.destination);
    // Everything but the breath at your ear, so shutting your eyes can push the room away.
    this.world = filter(ctx, 'lowpass', OPEN_HZ, 0.5);
    this.worldLevel = ctx.createGain();
    this.world.connect(this.worldLevel).connect(this.master);

    // A small wooden room.
    const length = Math.floor(ctx.sampleRate * 1.1);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = impulse.getChannelData(c);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3.4;
    }
    const reverb = ctx.createConvolver();
    reverb.buffer = impulse;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.32;
    this.reverbSend.connect(filter(ctx, 'lowpass', 2600)).connect(reverb).connect(this.world);
  }

  async #loadSamples() {
    await Promise.all(
      available.map(async (file) => {
        const name = file.replace(/\.[^.]+$/, '').toLowerCase();
        try {
          const response = await fetch(`${import.meta.env.BASE_URL}audio/${encodeURIComponent(file)}`);
          this.samples.set(name, await this.ctx.decodeAudioData(await response.arrayBuffer()));
          if (name === 'drone' && this.drone) this.#startDrone();
        } catch (error) {
          console.warn(`public/audio/${file} could not be loaded, using the synthesized sound.`, error);
        }
      }),
    );
  }

  setVolume(value) {
    this.volume = value;
    this.master?.gain.setTargetAtTime(value, this.ctx.currentTime, 0.03);
  }

  /** Moves the listener's ears with the camera. */
  listen(camera) {
    if (!this.ctx) return;
    const { listener } = this.ctx;
    const e = camera.matrixWorld.elements;
    if (listener.forwardX) {
      const t = this.ctx.currentTime;
      const set = (param, value) => param.setTargetAtTime(value, t, 0.02);
      set(listener.positionX, e[12]);
      set(listener.positionY, e[13]);
      set(listener.positionZ, e[14]);
      set(listener.forwardX, -e[8]);
      set(listener.forwardY, -e[9]);
      set(listener.forwardZ, -e[10]);
      set(listener.upX, e[4]);
      set(listener.upY, e[5]);
      set(listener.upZ, e[6]);
    } else {
      listener.setPosition(e[12], e[13], e[14]);
      listener.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]);
    }
  }

  /**
   * @param {string} name a key of SYNTH, or a file in public/audio
   * @param {{x:number,y:number,z:number}|null} at where it comes from, or null for inside your head
   * @returns {GainNode|undefined} its level, to cut it short with
   */
  play(name, at = null, options = {}) {
    if (!this.ctx) return undefined;
    const { ctx } = this;
    const t = options.time ?? ctx.currentTime + 0.005;
    const out = ctx.createGain();
    out.gain.value = LEVELS[name] ?? 0.7;

    let tail = out;
    if (at) {
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 1.6;
      panner.rolloffFactor = 0.7;
      panner.positionX.value = at.x;
      panner.positionY.value = at.y;
      panner.positionZ.value = at.z;
      out.connect(panner);
      tail = panner;
      tail.connect(this.reverbSend);
    }
    tail.connect(name === 'ear' ? this.master : this.world);

    let seconds;
    const sample = this.samples.get(name);
    if (sample) {
      const source = ctx.createBufferSource();
      source.buffer = sample;
      source.connect(out);
      source.start(t);
      seconds = sample.duration;
    } else if (SYNTH[name]) {
      seconds = SYNTH[name](ctx, out, t, options);
    } else {
      console.warn(`Unknown sound "${name}"`);
      return undefined;
    }
    // Drop the finished sound's nodes from the graph.
    setTimeout(() => {
      out.disconnect();
      tail.disconnect();
    }, (t - ctx.currentTime + seconds + 0.5) * 1000);
    return out;
  }

  startRoom() {
    if (!this.ctx) return;
    this.#startDrone();
    this.setStage(0);
    this.beating = true;
    this.nextBeat = this.ctx.currentTime + 1.2;
  }

  #startDrone() {
    this.#stopDrone(0.1);
    const { ctx } = this;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, ctx.currentTime);
    out.gain.linearRampToValueAtTime(1, ctx.currentTime + 2.5);
    out.connect(this.world);
    const drone = { out, nodes: [], lowpass: filter(ctx, 'lowpass', 260, 0.6), sour: ctx.createGain() };
    drone.lowpass.connect(out);
    drone.sour.gain.value = 0;
    drone.sour.connect(out);
    this.drone = drone;

    const sample = this.samples.get('drone');
    if (sample) {
      const source = ctx.createBufferSource();
      source.buffer = sample;
      source.loop = true;
      source.connect(drone.lowpass);
      source.start();
      drone.nodes.push(source);
      return;
    }

    const osc = (type, frequency, level, to) => {
      const node = ctx.createOscillator();
      node.type = type;
      node.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.value = level;
      node.connect(gain).connect(to);
      node.start();
      drone.nodes.push(node);
      return node;
    };
    // The slow beating between these pairs is the unease.
    drone.bass = [osc('sine', 41, 0.3, drone.lowpass), osc('sine', 41.7, 0.3, drone.lowpass), osc('sawtooth', 55, 0.07, drone.lowpass), osc('sawtooth', 55.4, 0.07, drone.lowpass)];
    // Barely there at first, sour by the end.
    osc('sine', 311, 0.05, drone.sour);
    osc('sine', 329, 0.05, drone.sour);
    osc('sine', 466, 0.02, drone.sour);
    const air = noise(ctx, ctx.currentTime);
    const airGain = ctx.createGain();
    airGain.gain.value = 0.05;
    air.connect(filter(ctx, 'lowpass', 420)).connect(airGain).connect(out);
    drone.nodes.push(air);
  }

  #stopDrone(fade) {
    if (!this.drone) return;
    const { out, nodes } = this.drone;
    const t = this.ctx.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setTargetAtTime(0, t, fade);
    nodes.forEach((node) => node.stop(t + fade * 6));
    this.drone = null;
  }

  /** Darkens the room tone and quickens the heart. */
  setStage(stage) {
    this.stage = stage;
    if (!this.drone) return;
    const t = this.ctx.currentTime;
    const { bass, lowpass, sour } = this.drone;
    bass?.forEach((osc, i) => osc.frequency.setTargetAtTime([41, 41.7, 55, 55.4][i] * (1 - stage * 0.035) + i * stage * 0.22, t, 1.2));
    lowpass.frequency.setTargetAtTime(260 - stage * 30, t, 1);
    lowpass.Q.setTargetAtTime(0.6 + stage * 0.9, t, 1);
    sour.gain.setTargetAtTime(stage * stage * 0.045, t, 1.4);
  }

  /**
   * While the player's eyes are shut the room goes dull, and something breathes right beside them.
   * It stops the moment they look.
   * @param {boolean} on @param {import('three').Vector3} head
   */
  setDark(on, head) {
    if (!this.ctx || on === Boolean(this.breathing)) return;
    const t = this.ctx.currentTime;
    this.world.frequency.setTargetAtTime(on ? DARK_HZ : OPEN_HZ, t, on ? 0.04 : 0.02);
    this.worldLevel.gain.setTargetAtTime(on ? 0.55 : 1, t, 0.03);
    if (on) {
      this.side = -(this.side ?? 1);
      this.breathing = this.play('ear', { x: head.x + this.side * 0.16, y: head.y, z: head.z + 0.05 });
      // Faint while it is still outside the room.
      this.breathing.gain.value *= 0.3 + Math.min(1, this.stage / 4) * 0.7;
    } else {
      this.breathing.gain.setTargetAtTime(0, t, 0.025);
      this.breathing = null;
    }
  }

  update() {
    if (!this.beating || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.nextBeat < now - 1) this.nextBeat = now;
    while (this.nextBeat < now + LOOKAHEAD) {
      const intensity = Math.min(1, this.stage / 4);
      this.play('heartbeat', null, { time: Math.max(now, this.nextBeat), intensity });
      this.nextBeat += 60 / (54 + intensity * 84);
    }
  }

  /** Cuts the room dead for the jumpscare, so nothing masks the sting. */
  stopRoom(fade = 0.05) {
    this.beating = false;
    if (this.ctx) this.#stopDrone(fade);
  }

  suspend() {
    this.ctx?.suspend();
  }

  resume() {
    this.ctx?.resume();
  }
}
