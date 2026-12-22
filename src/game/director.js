import { GAME, NERVE } from '../config.js';
import { GONE, PATHS, PATH_IDS, WRONG_STAGES, WRONGS } from './paths.js';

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
    this.spares = 0;
    this.retreats = 0;
    /** Set while it is hiding: the stage it comes back to. */
    this.returnTo = null;
    this.lastBlink = null;
    this.pending = [];
    this.loop = null;
    this.nextLoop = Infinity;
    this.running = true;
    this.waiting = true;
    this.onStage({ stage: 0, state: {}, ease: {} });
  }

  /**
   * One counted blink. Usually it comes closer, sometimes it doesn't, and once in a while it
   * leaves, to come back closer than it was. Never two reprieves in a row.
   * @returns {'advance'|'spare'|'retreat'|undefined}
   */
  blink() {
    if (!this.running) return undefined;
    this.lastBlink = this.#decide();
    if (this.lastBlink === 'advance') this.advance();
    else if (this.lastBlink === 'retreat') this.#retreat();
    return this.lastBlink;
  }

  #decide() {
    // The first blink always counts, so the player learns the rule before it bends.
    if (this.stage === 0 || this.lastBlink !== 'advance') return 'advance';
    if (this.retreats < NERVE.maxRetreats && NERVE.retreatFrom.includes(this.stage) && this.random() < NERVE.retreat) return 'retreat';
    if (this.spares < NERVE.maxSpares && this.random() < NERVE.spare) {
      this.spares++;
      return 'spare';
    }
    return 'advance';
  }

  #retreat() {
    this.retreats++;
    this.returnTo = Math.min(GAME.lastStage - 1, this.stage + 1);
    this.stage = 0;
    this.#enter(GONE);
  }

  /** Moves the threat closer. Skipped stages still leave the room in the right state. */
  advance(steps = 1) {
    if (!this.running || steps <= 0) return;
    const from = this.stage;
    // Out of hiding, it makes up all the ground it gave.
    const next = this.returnTo === null ? this.stage + steps : this.returnTo + steps - 1;
    this.returnTo = null;
    this.stage = Math.min(GAME.lastStage, next);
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

  #enter(beat = this.path.stages[this.stage]) {
    const { state, ease = {}, cues = [], loop } = beat;
    this.loop = loop;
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
    const { loop } = this;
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
