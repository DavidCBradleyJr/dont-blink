/**
 * The four scare paths, as data. `stages[n]` is what the room looks like at stage n.
 *
 *   state: the complete room state for that stage. Anything left out is calm, so
 *          stages can be skipped, replayed or reordered safely.
 *   ease:  seconds each property takes to get there. Everything else changes at once,
 *          because the change happens while the player's eyes are shut.
 *   cues:  [sound, delay in seconds, where it comes from]
 *   loop:  { cue, every: [min, max] seconds, at } repeats while the stage lasts.
 *          `cue` can be a list, to pick from at random each time.
 *
 * State properties:
 *   hall    light in the hallway, 0..1       feet    shadow under the door, 0..1
 *   door    0 shut .. 1 wide open            knob    true while the handle is being tried
 *   closet  0 shut .. 1 wide open            eyes    reflections in the closet gap, 0..1
 *   hands   fingers over the mattress, 0..1  look    [yaw, pitch] nudge toward the threat
 *   figure  { pose, feet: [x,y,z] | face: [x,y,z], yaw?, pitch?, roll? }
 *           Without a yaw the figure turns to the player.
 *           enter: { from: [x,y,z], during: [start, end] } slides it in from that offset, so a
 *           door can swing open before there is anything in its way.
 *           lit: 0 a shape with eyes .. 1 fully seen, the default. Hold the full look back until stage 4.
 *
 * Stage 5 is the jumpscare. Its motion lives in jumpscares.js, picked by `jumpscare`.
 */

/**
 * Small things that are different after a blink, and stay different. One is picked at random for each
 * of these stages. `not` lists paths where it would collide with the figure or give nothing away.
 */
export const WRONG_STAGES = [1, 2, 3];
export const WRONGS = {
  chair: { not: ['closet'] },
  coat: {},
  portrait: {},
  clock: {},
  closet: { not: ['closet'] },
};

const doorApproach = [
  {
    state: { hall: 0.7, feet: 1 },
    ease: { hall: 1.2, feet: 2.4 },
    cues: [['floorboard', 1.0, 'door']],
  },
  {
    state: { hall: 0.75, feet: 1, knob: true, look: [-0.06, 0] },
    cues: [['knob', 0.15, 'door'], ['knob', 1.5, 'door']],
    loop: { cue: 'knob', every: [3.2, 5.5], at: 'door' },
  },
  {
    state: { hall: 0.8, door: 0.36, look: [-0.07, 0], figure: { pose: 'peek', lit: 0, face: [0.6, 1.64, -4.14], enter: { from: [0.3, 0, -0.75], during: [1.5, 3.1] } } },
    ease: { door: 1.7 },
    cues: [['hinge', 0.0, 'door'], ['croak', 2.6, 'door']],
    loop: { cue: ['croak', 'breath'], every: [3.5, 5.5], at: 'door' },
  },
  {
    state: { hall: 1, door: 0.72, look: [-0.06, 0.01], figure: { pose: 'stand', feet: [0.6, 0, -3.45], lit: 0 } },
    cues: [['hinge', 0.0, 'door'], ['step', 0.25, 'door'], ['step', 0.95, 'door'], ['gasp', 1.7, 'door']],
    loop: { cue: ['croak', 'croak', 'gasp'], every: [3, 5], at: 'door' },
  },
];

/** The room after it backs off: everything shut, silent, and lit again. Too silent, if the player holds out. */
export const GONE = { state: {}, cues: [['whisper', 9, 'pillow']] };

export const PATHS = {
  door: {
    name: 'The Door',
    epitaph: 'It came through the door.',
    jumpscare: 'loom',
    stages: [
      ...doorApproach,
      {
        state: { hall: 1, door: 0.85, look: [0, 0.07], figure: { pose: 'stand', feet: [0.1, 0, -2.08] } },
        cues: [['step', 0.0, 'foot'], ['floorboard', 0.12, 'foot'], ['croak', 0.6, 'foot'], ['jaw', 3.4, 'foot']],
        loop: { cue: ['croak', 'gasp'], every: [2.8, 4], at: 'foot' },
      },
      { state: { hall: 0.5, door: 0.85 }, cues: [['sting', 0, null], ['jaw', 0, null], ['scream', 0.1, null]] },
    ],
  },

  bed: {
    name: 'Under the Bed',
    epitaph: 'It was under the bed.',
    jumpscare: 'drag',
    stages: [
      {
        state: {},
        cues: [['scratch', 0, 'under']],
        loop: { cue: 'scratch', every: [2.4, 4.4], at: 'under' },
      },
      {
        state: { shudder: 1 },
        cues: [['shudder', 0, 'under'], ['scratch', 1.4, 'under'], ['moan', 2.6, 'under']],
        loop: { cue: ['scratch', 'scratch', 'moan'], every: [1.8, 3.2], at: 'under' },
      },
      {
        state: { hands: 1, look: [0, -0.05] },
        ease: { hands: 0.7 },
        cues: [['rustle', 0, 'foot'], ['floorboard', 0.6, 'foot'], ['croak', 1.4, 'under']],
        loop: { cue: ['rustle', 'croak'], every: [3, 5], at: 'foot' },
      },
      {
        state: { hands: 1, look: [0, -0.04], figure: { pose: 'stand', face: [-0.1, 0.8, -1.98], roll: 0.12, lit: 0.06 } },
        cues: [['rustle', 0, 'foot'], ['gasp', 0.6, 'foot'], ['croak', 2.2, 'foot']],
        loop: { cue: ['croak', 'gasp'], every: [2.8, 4.2], at: 'foot' },
      },
      {
        state: { look: [0, -0.02], figure: { pose: 'crawl', face: [0.04, 1.14, -1.1], roll: -0.1 } },
        cues: [['rustle', 0, 'foot'], ['shudder', 0.1, 'foot'], ['croak', 0.7, 'foot'], ['jaw', 3.3, 'foot']],
        loop: { cue: ['croak', 'gasp', 'whisper'], every: [2.6, 3.6], at: 'foot' },
      },
      { state: {}, cues: [['sting', 0, null], ['jaw', 0, null], ['scream', 0.1, null], ['drag', 0.55, 'foot']] },
    ],
  },

  closet: {
    name: 'The Closet',
    epitaph: 'It was in the closet.',
    jumpscare: 'loom',
    stages: [
      {
        state: { closet: 0.07 },
        ease: { closet: 2.6 },
        cues: [['hinge', 0, 'closet']],
      },
      {
        state: { closet: 0.13, rattle: 1, look: [0.09, 0] },
        cues: [['rattle', 0.1, 'closet'], ['rattle', 1.6, 'closet']],
        loop: { cue: 'rattle', every: [2.6, 4.2], at: 'closet' },
      },
      {
        state: { closet: 0.3, eyes: 1, look: [0.1, 0] },
        ease: { closet: 0.9, eyes: 1.8 },
        cues: [['hinge', 0, 'closet'], ['moan', 1.6, 'closet']],
        loop: { cue: ['croak', 'moan'], every: [3, 5], at: 'closet' },
      },
      {
        state: { closet: 0.8, look: [0.08, 0.01], figure: { pose: 'stand', feet: [-0.95, 0, -2.62], lit: 0.06 } },
        cues: [['hinge', 0, 'closet'], ['step', 0.2, 'closet'], ['step', 0.85, 'closet'], ['croak', 1.5, 'closet']],
        loop: { cue: ['croak', 'gasp'], every: [3, 4.4], at: 'closet' },
      },
      {
        state: { closet: 0.8, look: [0.17, 0.09], figure: { pose: 'stand', face: [-0.78, 1.5, -0.85], pitch: 0.42, roll: 0.12 } },
        cues: [['floorboard', 0, 'pillow'], ['gasp', 0.5, 'pillow'], ['croak', 1.9, 'pillow'], ['jaw', 4.6, 'pillow']],
        loop: { cue: ['croak', 'whisper'], every: [2.6, 3.8], at: 'pillow' },
      },
      { state: { closet: 0.8 }, cues: [['sting', 0, null], ['jaw', 0, null], ['scream', 0.1, null]] },
    ],
  },

  ceiling: {
    name: 'The Ceiling',
    epitaph: 'It was never in the doorway.',
    jumpscare: 'drop',
    stages: [
      ...doorApproach,
      {
        state: { hall: 1, door: 0.85, plaster: true, look: [-0.05, 0.03] },
        cues: [['ceiling', 0.7, 'ceiling'], ['ceiling', 2.6, 'ceiling'], ['croak', 4.4, 'ceiling']],
        loop: { cue: ['ceiling', 'croak'], every: [3.2, 5], at: 'ceiling' },
      },
      { state: { hall: 1, door: 0.85 }, cues: [['sting', 0.32, null], ['ceiling', 0, 'ceiling'], ['jaw', 0.3, null], ['scream', 0.42, null]] },
    ],
  },
};

export const PATH_IDS = Object.keys(PATHS);
