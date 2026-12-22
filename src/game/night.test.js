import { describe, expect, it } from 'vitest';
import { BODY, NIGHT, WEARY } from '../config.js';
import { BED, ROOM } from '../scene/layout.js';
import { Body } from './body.js';
import { around, Night, OPENINGS, OPENING_IDS, sees } from './night.js';
import { Weary } from './weary.js';

const DT = 1 / 60;
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const PILLOW = { x: 0, y: 1.28, z: 0.12 };
const SHUT = { door: 0, closet: 0, chair: [-1.45, -3.72], nightstand: [1.16, -1.5] };
const IDLE = { x: 0, z: -2.1, yaw: 0, inBed: false, shutting: null, eyesShut: false };

const make = (seed = 7) => {
  const log = { cues: [], tries: [], changes: [], caught: [] };
  const night = new Night({
    onCue: (name) => log.cues.push(name),
    onTry: (where) => log.tries.push(where),
    onChange: (which) => log.changes.push(which),
    onCaught: (c) => log.caught.push(c.how),
    random: seeded(seed * 7919),
  });
  night.start();
  return { night, log };
};
/** Tapping away at one thing, five times a second. */
const tapping = (id) => {
  let frame = 0;
  return () => ({ ...IDLE, shutting: frame++ % 12 === 0 ? id : null });
};
const run = (night, seconds, player = IDLE) => {
  for (let t = 0; t < seconds; t += DT) night.update(DT, typeof player === 'function' ? player() : player);
};
/** Puts it straight on one target. */
const at = (night, target) => {
  night.plan = [target];
  night.wait = 0;
  night.update(DT, IDLE);
};

describe('Night', () => {
  it('starts quiet, then tries each way in once before the bed', () => {
    const { night, log } = make();
    run(night, NIGHT.firstWait - 0.1);
    expect(log.cues).toEqual([]);
    run(night, 60, () => ({ ...IDLE, shutting: night.target === 'under' ? null : night.target, inBed: night.target === 'under' }));
    expect([...log.tries.slice(0, 3)].sort()).toEqual([...OPENING_IDS].sort());
    expect(log.tries[3]).toBe('under');
    expect(log.caught).toEqual([]);
  });

  it.each(OPENING_IDS)('gets in by the %s if nobody shuts it, and is stopped if they do', (id) => {
    const ignored = make().night;
    at(ignored, id);
    run(ignored, NIGHT.openSeconds[0] * 0.9);
    expect(ignored.phase).toBe('trying');
    run(ignored, NIGHT.openSeconds[0] * 0.2, { ...IDLE, eyesShut: false });
    expect(ignored.entries).toBe(1);

    const { night, log } = make();
    at(night, id);
    run(night, 8);
    const before = night.open[id];
    run(night, 0.5, { ...IDLE, shutting: null });
    expect(night.open[id]).toBeGreaterThan(before);
    run(night, 2.5, tapping(id));
    expect(night.open[id]).toBe(0);
    expect(night.shuts).toBe(1);
    expect(log.cues).toContain('slam');
  });

  it('lets it push further on every blink', () => {
    const { night } = make();
    at(night, 'door');
    const before = night.open.door;
    night.blink();
    expect(night.open.door - before).toBeCloseTo(NIGHT.blinkPush);
  });

  const inside = () => {
    const made = make();
    at(made.night, 'door');
    made.night.blink(10);
    expect(made.night.phase).toBe('inside');
    return made;
  };
  const watching = { ...IDLE, x: -1.2, z: -3.1, yaw: -Math.PI / 2 };

  it('stands still while it is watched, and leaves after an unbroken stare', () => {
    const { night, log } = inside();
    const where = [...night.her];
    run(night, night.stareNeed - 0.2, watching);
    expect(night.her).toEqual(where);
    run(night, 0.4, watching);
    expect(log.changes).toEqual(['in', 'out']);
    expect(night.phase).toBe('away');
  });

  it('comes closer on each blink, which also breaks the stare', () => {
    const { night, log } = inside();
    run(night, 2, watching);
    const gap = () => Math.hypot(night.her[0] - watching.x, night.her[1] - watching.z);
    const before = gap();
    night.blink();
    expect(night.stare).toBe(0);
    expect(before - gap()).toBeCloseTo(NIGHT.inside.blinkStep);
    for (let i = 0; i < 4; i++) night.blink();
    expect(log.caught).toEqual(['door']);
  });

  it('comes for a player who looks away, on their feet or in bed', () => {
    for (const player of [{ ...watching, yaw: Math.PI / 2 }, { x: 0, z: 0.12, yaw: -1.2, inBed: true, shutting: null }]) {
      const { night, log } = inside();
      run(night, 15, player);
      expect(log.caught).toEqual(['door']);
    }
  });

  it('moves nearer when the lights cut out mid-stare, but never takes a player who keeps looking', () => {
    const { night, log } = inside();
    night.cuts = [1, 2, 3];
    const gap = () => Math.hypot(night.her[0] - watching.x, night.her[1] - watching.z);
    const before = gap();
    run(night, 1.1, watching);
    expect(log.changes).toEqual(['in', 'cut']);
    expect(before - gap()).toBeCloseTo(NIGHT.inside.cutStep);
    run(night, night.stareNeed - 1.2, watching);
    expect(gap()).toBeGreaterThanOrEqual(NIGHT.inside.cutStop - 1e-6);
    expect(log.caught).toEqual([]);
  });

  /** Late enough for its tricks, with the dice always falling its way. */
  const cruel = (target) => {
    const made = make();
    made.night.time = NIGHT.slip.after + 1;
    made.night.lastSlip = -Infinity;
    made.night.random = () => 0;
    if (target) at(made.night, target);
    else made.night.update(DT, IDLE);
    return made;
  };

  it('can start without a sound, then is heard once the gap is wide', () => {
    const { night, log } = cruel('door');
    night.leaving = Infinity;
    while (night.open.door < NIGHT.quietUntil - 0.02) night.update(DT, IDLE);
    expect([log.cues, log.tries]).toEqual([[], []]);
    run(night, 1);
    expect(log.cues.length).toBeGreaterThan(0);
  });

  it('bursts a door open once as it is about to shut', () => {
    const { night, log } = cruel('door');
    run(night, 0.3, tapping('door'));
    expect(log.changes).toEqual(['shove']);
    expect(night.shuts).toBe(0);
    expect(night.open.door).toBeGreaterThan(0.1);
    run(night, 3, tapping('door'));
    expect(log.changes).toEqual(['shove']);
    expect(night.shuts).toBe(1);
  });

  it('slips in behind a blinking player, and can be found or not', () => {
    const { night, log } = cruel();
    night.blink();
    expect(night.phase).toBe('inside');
    expect(sees(IDLE, night.her, 1.2)).toBe(false);
    expect(log.changes).toEqual([]);
    const yaw = Math.atan2(IDLE.x - night.her[0], IDLE.z - night.her[1]);
    run(night, NIGHT.slip.grace - 0.2);
    expect(log.caught).toEqual([]);
    const found = { ...IDLE, yaw };
    run(night, night.stareNeed + 0.2, found);
    expect(log.changes).toEqual(['found', 'out']);

    const ignored = cruel();
    ignored.night.blink();
    run(ignored.night, 8);
    expect(ignored.log.caught.length).toBe(1);
    expect(ignored.night.epitaph).toContain('behind you');
  });

  it('never slips in on a player in bed', () => {
    const { night } = cruel();
    night.update(DT, { ...IDLE, inBed: true });
    night.blink();
    expect(night.phase).toBe('away');
  });

  it('takes a player still on the floor, and gives up on one in bed', () => {
    const slow = make();
    at(slow.night, 'under');
    run(slow.night, NIGHT.under.deadline[0] + 0.2);
    expect(slow.log.caught).toEqual(['under']);
    const quick = make();
    at(quick.night, 'under');
    run(quick.night, 4);
    run(quick.night, NIGHT.under.leaves + 0.2, { ...IDLE, inBed: true });
    expect(quick.night.phase).toBe('away');
    expect(quick.log.caught).toEqual([]);
  });

  it('walks round the bed, never through it', () => {
    let her = [1.2, -3];
    const goal = [-1.16, 0.12];
    for (let i = 0; i < 400; i++) {
      const to = around(her, goal);
      const gap = Math.hypot(to[0] - her[0], to[1] - her[1]);
      if (gap > 0.001) her = her.map((v, k) => v + ((to[k] - v) * Math.min(0.02, gap)) / gap);
      expect(Math.abs(her[0]) < BED.halfWidth && her[1] > BED.foot).toBe(false);
    }
    expect(Math.hypot(her[0] - goal[0], her[1] - goal[1])).toBeLessThan(0.05);
  });
});

describe('Body', () => {
  const still = { move: { x: 0, y: 0 }, look: { x: 0, y: 0 } };
  const up = () => {
    const body = new Body(PILLOW);
    body.getUp();
    for (let t = 0; t < BODY.getUp + 0.05; t += DT) body.update(DT, still, SHUT);
    return body;
  };

  it('gets up by walking, and back in', () => {
    const body = new Body(PILLOW);
    body.update(DT, { ...still, move: { x: 0, y: 1 } }, SHUT);
    expect(body.inBed).toBe(false);
    for (let i = 0; i < 90; i++) body.update(DT, still, SHUT);
    expect(body.y).toBeCloseTo(BODY.eyeHeight);
    body.yaw = Math.PI;
    expect(body.target({ door: 0, window: 0, closet: 0 })).toBe('bed');
    body.getIn();
    for (let i = 0; i < 90; i++) body.update(DT, still, SHUT);
    expect(body.inBed).toBe(true);
    [body.x, body.y, body.z, body.yaw].forEach((v, i) => expect(v).toBeCloseTo([0, 1.28, 0.12, 0][i]));
  });

  it('never ends up inside the walls, the bed or a door', () => {
    const random = seeded(99);
    const body = up();
    for (let i = 0; i < 40000; i++) {
      const turn = i % 40 === 0 ? (random() - 0.5) * 3 : 0;
      const room = { ...SHUT, door: 0.36 * Math.abs(Math.sin(i / 700)), closet: 0.5 * Math.abs(Math.sin(i / 900)) };
      body.update(DT, { move: { x: 0, y: 1 }, look: { x: turn, y: 0 } }, room);
      expect(Math.abs(body.x)).toBeLessThanOrEqual(ROOM.x - BODY.radius + 1e-6);
      expect(body.z).toBeGreaterThanOrEqual(ROOM.front + BODY.radius - 1e-6);
      expect(Math.abs(body.x) < BED.halfWidth && body.z > BED.foot).toBe(false);
    }
  });

  it.each(OPENING_IDS)('can walk from the bed to the %s and reach it', (id) => {
    const body = up();
    const open = { door: 0, window: 0, closet: 0, [id]: 0.9 };
    const [x, z] = OPENINGS[id].at;
    let t = 0;
    while (body.target(open) !== id && t < 4) {
      body.yaw = Math.atan2(body.x - x, body.z - z);
      body.update(DT, { ...still, move: { x: 0, y: 1 } }, { ...SHUT, door: open.door * 0.36, closet: open.closet * 0.5 });
      t += DT;
    }
    expect(t).toBeLessThan(2.5);
  });

  it('sees what is in front and not what is behind', () => {
    expect(sees({ x: 0, z: 0, yaw: 0 }, [0, -2])).toBe(true);
    expect(sees({ x: 0, z: 0, yaw: Math.PI }, [0, -2])).toBe(false);
    expect(sees({ x: 0, z: 0, yaw: Math.PI / 2 }, [-2, 0])).toBe(true);
  });
});

describe('a whole night', () => {
  const STEP = 1 / 30;
  /** A competent player: hears it, walks over, shuts it, dives for the bed, and holds a stare for as long as `hold`. */
  const play = (seed, { blinkEvery = 8, reaction = 0.8, hold = 8, taps = 5 } = {}) => {
    const { night, log } = make(seed);
    const body = new Body(PILLOW);
    let sinceBlink = 0;
    let noticed = 0;
    let sinceTap = 0;
    let was = '';
    const head = (dx, dz) => Math.atan2(-dx, -dz);
    while (night.running && night.time < 600) {
      const goal = night.phase === 'under' ? 'bed' : night.phase === 'trying' ? night.target : OPENING_IDS.find((id) => night.open[id] > 0) ?? null;
      const key = `${night.phase}${goal}`;
      noticed = key === was ? noticed + STEP : 0;
      was = key;
      const input = { move: { x: 0, y: 0 }, look: { x: 0, y: 0 } };
      let shutting = null;
      sinceTap += STEP;
      if (night.phase === 'inside') {
        if (noticed > reaction) body.yaw = head(night.her[0] - body.x, night.her[1] - body.z);
      } else if (goal && noticed > reaction) {
        if (goal === 'bed') {
          if (!body.inBed && !body.climb) {
            body.yaw = head(0 - body.x, -0.9 - body.z);
            if (body.target(night.open) === 'bed') body.getIn();
            else input.move.y = 1;
          }
        } else {
          if (body.inBed) body.getUp();
          if (!body.climb) body.yaw = head(OPENINGS[goal].at[0] - body.x, OPENINGS[goal].at[1] - body.z);
          if (body.target(night.open) === goal) {
            if (sinceTap >= 1 / taps) {
              shutting = goal;
              sinceTap = 0;
            }
          }
          else input.move.y = 1;
        }
      }
      body.update(STEP, input, { ...SHUT, door: night.open.door * 0.36, closet: night.open.closet * 0.5 });
      night.update(STEP, { x: body.x, z: body.z, yaw: body.yaw, inBed: body.inBed, shutting, eyesShut: false });
      sinceBlink += STEP;
      if (sinceBlink > (night.phase === 'inside' ? hold : blinkEvery)) {
        sinceBlink = 0;
        night.blink();
      }
    }
    return { time: night.time, how: log.caught[0], shuts: night.shuts, entries: night.entries };
  };

  it('lasts a fair while for a good player, and longer than for a slow one', () => {
    const median = (options) => Array.from({ length: 25 }, (_, i) => play(i + 1, options).time).sort((a, b) => a - b)[12];
    const good = median({});
    const slow = median({ blinkEvery: 3, reaction: 3 });
    if (process.env.SHOW) for (const o of [{}, { blinkEvery: 3 }, { blinkEvery: 3, reaction: 2 }, { blinkEvery: 3, reaction: 3 }, { reaction: 4 }, { taps: 3 }, { taps: 7 }]) console.log(o, Array.from({ length: 12 }, (_, i) => play(i + 1, o)).map((r) => `${r.time.toFixed(0)}${r.how?.[0]}${r.entries}`).join(' '));
    expect(slow).toBeGreaterThan(60);
    expect(good).toBeLessThan(600);
    expect(good).toBeGreaterThan(slow);
  });
});

describe('Weary', () => {
  it('shuts the eyes by itself, and a tap counts as a whole blink', () => {
    const weary = new Weary(() => 0);
    let t = 0;
    while (!weary.update(DT, false)) t += DT;
    expect(t).toBeCloseTo(WEARY.seconds[0], 1);
    while (weary.update(DT, false));
    let shut = 1;
    weary.update(DT, true);
    while (weary.update(DT, false)) shut++;
    expect(shut * DT * 1000).toBeGreaterThan(140);
    expect(weary.awake).toBeLessThan(0.1);
  });
});
