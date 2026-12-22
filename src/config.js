/** Every number worth tuning lives here. Times are in milliseconds unless noted. */

export const BLINK = {
  /** Eyes closed for this long counts as one blink. */
  blinkMs: 120,
  /** Still closed after this long: the threat starts advancing on its own... */
  holdMs: 600,
  /** ...and advances again every this many ms until the eyes open. */
  holdRepeatMs: 500,
  /** Default closed threshold, 0..1, on the calibrated scale (0 = your open eyes). */
  threshold: 0.5,
  /** Eyes must open this far back past the threshold before they count as open. */
  hysteresis: 0.12,
  /** Raw blendshape score treated as fully closed. */
  closedScore: 0.75,
};

export const CALIBRATION = {
  durationMs: 2000,
  /** Give up and explain if no usable face appears in this time. */
  timeoutMs: 12000,
  /** Try the CPU tracker if the GPU one has hardly seen a face by now. */
  gpuPatienceMs: 4000,
  /** An "open eyes" score above this means glare, or eyes that were closed. */
  maxBaseline: 0.55,
};

/**
 * Learning what the player's own blink scores. Glare and frames on glasses can hold a real
 * blink under half of BLINK.closedScore, and it would never count on the standard scale.
 */
export const LESSON = {
  blinks: 2,
  /** An eye must score this far above its open level to be blinking, for at least this long. */
  minRise: 0.1,
  /** Where the player's own blink lands on the 0..1 scale. Under 1 leaves more room for squinting. */
  blinkReads: 0.85,
  minMs: 60,
  /** Longer than this is a look down or a rest, not a blink. */
  maxMs: 1500,
  /** Suggest a fix after this long without one, and carry on with the standard scale after `timeoutMs`. */
  hintMs: 4000,
  timeoutMs: 12000,
};

export const LIGHT = {
  /** Average brightness, 0..1, that a dark webcam picture is lifted toward before tracking. */
  target: 0.4,
  maxGain: 5,
  /** Below this, blame the light when the face goes missing. */
  tooDark: 0.13,
  /** Below this, a face may be found but its blinks can't be, so it doesn't count as seen. */
  blind: 0.03,
  /** Shut eyes score lower in dim light: about `dimClosedScore` at the first brightness, BLINK.closedScore at the second. */
  dimRange: [0.05, 0.35],
  dimClosedScore: 0.38,
};

export const FACE_LOST = {
  /** 'closed': losing the face counts as closed eyes after the grace time. 'pause': freeze the run. */
  mode: 'closed',
  /** Show the warning after this long without a face. */
  warnMs: 400,
  graceMs: 1500,
};

export const GAME = {
  /** Beats per path: stage 0 to stage 5. Reaching the last one is the jumpscare. */
  lastStage: 5,
  /** Seconds of true calm before the stage 0 beat fades in. Set `null` to keep stage 0 empty. */
  firstBeatDelay: 4,
};

/** What keeps the player from learning the pattern. Holding the eyes shut always brings it closer. */
export const NERVE = {
  /** Chance that a blink changes nothing, and the most times that happens in one run. */
  spare: 0.22,
  maxSpares: 2,
  /** Chance that a blink finds it gone and the lights back on, and the most times per run. */
  retreat: 0.3,
  maxRetreats: 1,
  /** It only backs off from these stages. */
  retreatFrom: [2, 3, 4],
};

/** The game over picture: a webcam still of the player with the Lidless behind them. */
export const PHOTO = {
  /** Seconds into the jumpscare to take it, once the player has had time to react. */
  after: 0.55,
  /** Brightness of the player's face, 0..1, and of the room and of her compared with it. */
  exposure: 0.36,
  room: 0.42,
  her: 0.62,
  /** Where her eyes are in public/images/behind.webp, and how tall her face is, as fractions of it. */
  face: { x: 0.5, y: 0.31, height: 0.47 },
};

/** Light levels as [calm, worst]. The room slides from one to the other as the stages pass. */
export const ROOM_LIGHT = {
  ambient: [0.8, 0.42],
  moon: [9, 3.4],
  bounce: [6.5, 2.4],
  beams: [0.075, 0.026],
  clock: [0.5, 1.15],
  nightlight: [0.55, 0.55],
};

/**
 * Lights that go out as it gets closer. `after` is seconds into the stage, so the player watches it
 * happen. 'fail' stutters and pops like a bulb, 'fade' is a cloud over the moon.
 */
export const LIGHTS_OUT = {
  nightlight: { stage: 2, after: 0.7, how: 'fail' },
  moon: { stage: 3, after: 0.5, how: 'fade' },
  hall: { stage: 4, after: 1.8, how: 'fail' },
};

/** How far the view closes in by the last stage, as a fraction of the lens angle. */
export const LENS_PUSH = 0.1;

/**
 * How dropped-in .glb files are placed. Tripo exports vary in size and facing,
 * so each model is centred, stood on the floor and scaled to fit its slot.
 * Fix a model that faces the wrong way with `rotationY` (radians).
 *
 *   fit:  'height' matches size[1]; 'contain' fits inside size without distortion;
 *         'footprint' matches width and depth.
 *   face: where the face is, as fractions of the bounding box (x, y, z from its min
 *         corner). Jumpscares aim this point at the camera. A node named "head" wins.
 */
export const MODELS = {
  /**
   * One rigged figure, posed in code for every scare (see src/scene/rig.js). The three files below replace it.
   * `eyes` and `jaw` are measured in metres on the fitted figure: x its left, y up, z forward.
   */
  figure: {
    fit: 'height', size: [1, 2.0, 1], rotationY: -Math.PI / 2,
    eyes: [[-0.048, 1.842, 0.115], [0.035, 1.842, 0.115]],
    jaw: { mouth: 1.768, stretch: 0.03, throat: [1.6, 1.66], depth: [0.02, 0.1], halfWidth: 0.09, drop: 0.09 },
  },
  figure_peek: { fit: 'height', size: [1, 1.95, 1], rotationY: 0, face: [0.5, 0.91, 0.75] },
  figure_stand: { fit: 'height', size: [1, 2.0, 1], rotationY: 0, face: [0.5, 0.92, 0.75] },
  figure_lunge: { fit: 'height', size: [1, 1.75, 1.6], rotationY: 0, face: [0.5, 0.88, 0.7] },
  bed: { fit: 'footprint', size: [1.55, 0.8, 2.35], rotationY: 0 },
  nightstand: { fit: 'contain', size: [0.5, 0.56, 0.44], rotationY: 0 },
  chair: { fit: 'contain', size: [0.62, 1.05, 0.62], rotationY: 0 },
  wardrobe: { fit: 'contain', size: [1.3, 2.1, 0.62], rotationY: 0 },
};

/** The get-up game. Times are in seconds, distances in metres. Opening amounts run from 0 shut to 1, when it gets in. */
export const NIGHT = {
  /** Everything marked [first, worst] slides from one to the other over this long. */
  rampSeconds: 110,
  /** After that, how much faster it gets over each further stretch that long. */
  haste: 0.7,
  /** Light in the hallway behind the door, 0 off to 1 lit. Enough to show feet under it, and no more. */
  hallLight: 0.04,
  /** Quiet before the first try, and between tries. */
  firstWait: 4,
  wait: [3.4, 0.7],
  /** How long it takes to get a door, a window or the closet open if nobody stops it. */
  openSeconds: [12.5, 4.8],
  /** How far each tap of Use shuts one, and how much of that it takes back by pushing. */
  tap: 0.13,
  resist: [0, 0.3],
  /** How far each blink lets it push. */
  blinkPush: 0.12,
  /** From this time on it may leave something half open and try somewhere else. */
  feintAfter: 25,
  feintChance: 0.35,
  /** From this time on it may start without a sound, and is only heard once the gap is this wide. */
  quietAfter: 40,
  quietChance: 0.4,
  quietUntil: 0.35,
  /** From this time on it may throw itself at a door just before it shuts, bursting it open by this much. */
  shoveAfter: 15,
  shoveChance: 0.35,
  shove: 0.75,
  /**
   * From this time on a blink on the player's feet may find it already in the room, somewhere they aren't
   * looking, at least `far` away. It waits `grace` seconds, then comes at `pace` times its speed until seen.
   */
  slip: { after: 50, every: 35, chance: 0.4, far: 1.4, grace: 2, pace: 0.7 },
  /** Under the bed: seconds to get off the floor, how long it stays once the player has, and what a blink costs. */
  under: { chance: 0.2, deadline: [6.5, 3.8], leaves: 3.2, blinkCost: 0.7 },
  /**
   * Inside the room it only moves while it isn't being looked at. Staring without a break for
   * `stare` seconds drives it out, and that takes `stareMore` longer each time, up to `stareMax`.
   * From its second visit the lights cut out mid-stare, up to `cuts` times, and it is `cutStep` nearer
   * when they return. That alone never brings it closer than `cutStop`.
   */
  inside: { stare: 4, stareMore: 1.5, stareMax: 10, grace: 0.7, speed: [0.7, 1.3], blinkStep: 0.6, reach: 0.8, view: 0.5, cuts: 2, cutStep: 0.7, cutStop: 1.15 },
};

/** The player on their feet. */
export const BODY = {
  speed: 1.75,
  radius: 0.24,
  eyeHeight: 1.58,
  /** Seconds to slide off the foot of the bed, and to dive back in. */
  getUp: 0.95,
  getIn: 0.7,
  /** How close, and how squarely facing (radians), the player must be to shut something. */
  reach: 1.2,
  facing: 1.1,
};

/** With no camera to blink for real, the player's eyes get heavy and shut by themselves. */
export const WEARY = {
  seconds: [7, 10],
  /** They start to droop this far through, and stay shut this many ms. One blink by hand is shorter. */
  droopFrom: 0.6,
  shutMs: 260,
  blinkMs: 170,
};
