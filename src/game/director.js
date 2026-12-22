import { GAME } from '../config.js';
import { PATHS, PATH_IDS, WRONG_STAGES, WRONGS } from './paths.js';

/**
 * The scare state machine. Holds which path is running and which stage it is at,
 * and tells the world and the audio when either changes. It knows nothing about
 * eyelids or rendering.
 */
export class Director {
  /** @param {{ onStage: Function, onCue: Function, onJumpscare: Function, random?: () => number }} hooks */
  constructor({ onStage, onCue, onJumpscare, random = Math.random }) {
    Object.assign(this, { onStage, onCue, onJumpscare, random });
    this.lastPath = null;
    this.running = false;
  }

  /** @param {'random'|string} choice a path id, or 'random' */
  start(choice = 'random') {
    const options = PATH_IDS.filter((id) => id !== this.lastPath);
    this.pathId = PATHS[choice] ? choice : options[Math.floor(this.random() * options.length)];
    this.lastPath = this.pathId;
    this.path = PATHS[this.pathId];
    this.stage = 0;
    this.stageTime = 0;
    this.wrongs = [];
    this.pending = [];
    this.nextLoop = Infinity;
    this.running = true;
    this.waiting = true;
    this.onStage({ stage: 0, state: {}, ease: {} });
  }

  /** Moves the threat closer. Skipped stages still leave the room in the right state. */
  advance(steps = 1) {
    if (!this.running || steps <= 0) return;
    const from = this.stage;
    this.stage = Math.min(GAME.lastStage, this.stage + steps);
    for (const stage of WRONG_STAGES) if (stage > from && stage <= this.stage) this.#goWrong();
    this.#enter();
    if (this.stage === GAME.lastStage) {
      this.running = false;
      this.onJumpscare(this.path.jumpscare);
    }
  }

  /** Changes one more thing in the room. */
  #goWrong() {
    const left = Object.keys(WRONGS).filter((name) => !this.wrongs.includes(name) && !WRONGS[name].not?.includes(this.pathId));
    if (left.length) this.wrongs.push(left[Math.floor(this.random() * left.length)]);
  }

  #enter() {
    const { state, ease = {}, cues = [], loop } = this.path.stages[this.stage];
    this.waiting = false;
    this.stageTime = 0;
    this.pending = cues.map(([name, delay, at]) => ({ name, delay, at }));
    const lastCue = Math.max(0, ...cues.map((c) => c[1]));
    this.nextLoop = loop ? lastCue + this.#between(loop.every) : Infinity;
    this.onStage({ stage: this.stage, state, ease, wrongs: [...this.wrongs] });
    this.#flush();
  }

  update(dt) {
    if (!this.path) return;
    this.stageTime += dt;
    if (this.waiting && GAME.firstBeatDelay !== null && this.stageTime >= GAME.firstBeatDelay) this.#enter();
    this.#flush();
    const { loop } = this.path.stages[this.stage];
    if (this.running && !this.waiting && loop && this.stageTime >= this.nextLoop) {
      this.nextLoop = this.stageTime + this.#between(loop.every);
      const { cue } = loop;
      this.onCue(Array.isArray(cue) ? cue[Math.floor(this.random() * cue.length)] : cue, loop.at);
    }
  }

  #flush() {
    this.pending = this.pending.filter((cue) => {
      if (cue.delay > this.stageTime) return true;
      this.onCue(cue.name, cue.at);
      return false;
    });
  }

  #between([min, max]) {
    return min + this.random() * (max - min);
  }

  stop() {
    this.running = false;
    this.path = null;
  }
}
