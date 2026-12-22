import { describe, expect, it } from 'vitest';
import { GAME } from '../config.js';
import { Director } from './director.js';
import { PATHS, PATH_IDS, WRONGS } from './paths.js';

const make = () => {
  const log = { stages: [], cues: [], jumpscares: [] };
  const director = new Director({
    onStage: (s) => log.stages.push(s.stage) && (log.wrongs = s.wrongs),
    onCue: (name) => log.cues.push(name),
    onJumpscare: (type) => log.jumpscares.push(type),
  });
  return { director, log };
};

describe('paths', () => {
  it.each(PATH_IDS)('%s has six stages and ends with a sting', (id) => {
    expect(PATHS[id].stages).toHaveLength(GAME.lastStage + 1);
    expect(PATHS[id].stages.at(-1).cues.map((c) => c[0])).toContain('sting');
  });

  it.each(PATH_IDS)('%s holds back a full look at the figure until stage 4', (id) => {
    for (const { state } of PATHS[id].stages.slice(0, 4)) if (state.figure) expect(state.figure.lit).toBeLessThan(0.1);
  });

  it('plays the ceiling path exactly like the door until the empty doorway', () => {
    expect(PATHS.ceiling.stages.slice(0, 4)).toEqual(PATHS.door.stages.slice(0, 4));
    expect(PATHS.ceiling.stages[4].state.figure).toBeUndefined();
  });
});

describe('Director', () => {
  it.each(PATH_IDS)('%s reaches its jumpscare on the fifth blink', (id) => {
    const { director, log } = make();
    director.start(id);
    for (let i = 0; i < 5; i++) {
      expect(log.jumpscares).toHaveLength(0);
      director.advance();
    }
    expect(log.jumpscares).toEqual([PATHS[id].jumpscare]);
    director.advance();
    expect(log.jumpscares).toHaveLength(1);
  });

  it('stays calm first, then fades the opening beat in by itself', () => {
    const { director, log } = make();
    director.start('bed');
    director.update(GAME.firstBeatDelay - 0.1);
    expect(log.cues).toEqual([]);
    director.update(0.2);
    expect(log.cues).toEqual(['scratch']);
    expect(director.stage).toBe(0);
  });

  it('never overshoots the last stage when eyes stay shut', () => {
    const { director } = make();
    director.start('closet');
    director.advance(9);
    expect(director.stage).toBe(5);
  });

  it.each(PATH_IDS)('%s changes one new thing on each of the first three blinks', (id) => {
    const { director, log } = make();
    for (let run = 0; run < 20; run++) {
      director.start(id);
      for (const count of [1, 2, 3, 3]) {
        director.advance();
        expect(new Set(log.wrongs).size).toBe(count);
        for (const name of log.wrongs) expect(WRONGS[name].not ?? []).not.toContain(id);
      }
    }
  });

  it('keeps the changes when stages are skipped, and forgets them on a new run', () => {
    const { director, log } = make();
    director.start('door');
    director.advance(3);
    expect(log.wrongs).toHaveLength(3);
    director.start('bed');
    director.advance();
    expect(log.wrongs).toHaveLength(1);
  });

  it('does not repeat a random path twice in a row', () => {
    const { director } = make();
    let previous = null;
    for (let i = 0; i < 60; i++) {
      director.start('random');
      expect(director.pathId).not.toBe(previous);
      previous = director.pathId;
    }
  });
});
