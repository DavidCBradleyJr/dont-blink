import '@fontsource/eb-garamond/latin-400.css';
import './style.css';
import { AudioEngine } from './audio/engine.js';
import { FACE_LOST, PHOTO } from './config.js';
import { Body } from './game/body.js';
import { Director } from './game/director.js';
import { Night } from './game/night.js';
import { Weary } from './game/weary.js';
import { Input } from './input.js';
import { JUMPSCARE_SECONDS } from './scene/jumpscares.js';
import { ModelLibrary } from './scene/models.js';
import { View } from './scene/view.js';
import { World } from './scene/world.js';
import { BlinkDetector } from './tracking/blinkDetector.js';
import { FaceTracker, TrackerError } from './tracking/faceTracker.js';
import { Portrait } from './tracking/portrait.js';
import { UI } from './ui/ui.js';

const LID_CLOSE = 0.055;
const LID_OPEN = 0.14;
/** Shortest blackout for a counted blink, so the room always changes in the dark. */
const MIN_BLACKOUT = 130;

const audio = new AudioEngine();
const detector = new BlinkDetector();
let world;
let view;
let tracker;
let wakeLock;
const portrait = new Portrait();
const weary = new Weary();
let body;

const state = {
  screen: 'loading',
  mode: 'space',
  /** 'out': get up and keep it out. 'still': lie there and don't blink. */
  game: 'out',
  paused: false,
  space: false,
  seconds: 0,
  blinks: 0,
  lid: 1,
  darkUntil: 0,
  jumpscareLeft: 0,
  photoDue: false,
  /** The lights cut out until this time, to hide it coming in or going. */
  cutUntil: 0,
  now: 0,
  /** Until this many seconds into the night, taps meant for a door that has just shut do nothing else. */
  busyUntil: 0,
  fade: 0,
};

const setScreen = (name) => {
  state.screen = name;
  ui.screen(name);
};

const ui = new UI({
  start: begin,
  retry: play,
  title: toTitle,
  recalibrate: () => calibrate(),
  teachStick() {
    if (input.pad) input.sticks.teach(input.pad, (step) => ui.lesson(step));
    else ui.lesson('none');
  },
  pause(on) {
    state.paused = on;
    input.release();
    input.sticks.cancel();
    ui.lesson('');
    if (on) {
      input.unlock();
      audio.suspend();
    } else {
      if (!document.hidden) audio.resume();
      if (walking()) input.lock();
    }
  },
  settings({ threshold, volume }) {
    detector.options.threshold = threshold;
    audio.setVolume(volume);
  },
});

const walking = () => state.screen === 'playing' && state.game === 'out' && !state.paused;
const input = new Input(ui.controls, { isWalking: walking, onUnlock: () => ui.toggleSettings(true), onMenu });

tracker = new FaceTracker(ui.video);
tracker.onEnded = () => {
  toTitle();
  ui.error('The camera stopped. Try again.');
};
// Calibration throws its own failures.
tracker.onFailed = (error) => {
  if (state.screen !== 'calibrating') fail(error);
};

const director = new Director({
  onStage(next) {
    world.setStage(next);
    audio.setStage(next.stage);
  },
  onCue(name, at) {
    audio.play(name, at ? world.anchor(at) : null);
  },
  onJumpscare: jumpscare,
});

const night = new Night({
  onCue(name, at) {
    audio.play(name, at ? world.anchor(at) : null);
  },
  onTry(where) {
    ui.warn(where);
  },
  onChange(which) {
    if (which === 'shove') {
      world.shock(night.target);
      return;
    }
    if (which === 'found') {
      world.shock();
      audio.play('sting');
      audio.play('gasp', world.anchor('her'));
      ui.warn('in');
      return;
    }
    // Long enough in the dark, mid-stare, to know it is moving.
    state.cutUntil = state.now + (which === 'cut' ? 420 : 240);
    audio.play('bulb', world.anchor('her'));
    if (which === 'cut') audio.play('croak', world.anchor('her'));
    else ui.warn(which);
  },
  onCaught({ how }) {
    jumpscare(how === 'under' ? 'floor' : 'loom');
    const { currentTime } = audio.ctx ?? { currentTime: 0 };
    audio.play('sting');
    audio.play('jaw');
    audio.play('scream', null, { time: currentTime + 0.1 });
  },
});

function jumpscare(type) {
  world.startJumpscare(type);
  audio.stopRoom();
  state.jumpscareLeft = JUMPSCARE_SECONDS[type];
  state.photoDue = state.mode === 'camera' && ui.settings.photo;
  state.photoAt = state.jumpscareLeft - PHOTO.after;
  // In case the player is out of the frame by the time they have reacted.
  if (state.photoDue) takePhoto();
  setScreen('jumpscare');
  ui.notice('');
  ui.warn('');
  ui.prompt(null);
}

function takePhoto() {
  if (tracker.hasFace && tracker.box) portrait.capture(tracker.video, tracker.box);
}

async function begin(mode) {
  ui.error();
  // Both need the click that got us here, so neither waits for the other.
  audio.unlock().catch((error) => console.warn('Audio is unavailable.', error));
  state.mode = mode;
  if (mode === 'space') {
    tracker.stop();
    play();
    return;
  }
  ui.busy(true);
  try {
    await tracker.start();
    await calibrate();
  } catch (error) {
    fail(error);
  } finally {
    ui.busy(false);
  }
}

async function calibrate() {
  director.stop();
  night.stop();
  audio.stopRoom();
  world.reset();
  state.fade = 0;
  ui.notice('');
  ui.warn('');
  ui.prompt(null);
  ui.calibration({ progress: 0, hasFace: true });
  setScreen('calibrating');
  try {
    await tracker.calibrate({ onProgress: (p) => ui.calibration(p), isPaused: () => state.paused, isCurrent: () => state.screen === 'calibrating' });
    if (state.screen === 'calibrating') play();
  } catch (error) {
    fail(error);
  }
}

function fail(error) {
  if (!(error instanceof TrackerError)) console.error(error);
  toTitle();
  const known = error instanceof TrackerError;
  ui.error(known ? error.message : 'Something went wrong with the camera. Try again.', known ? error.cause : error);
}

function play() {
  state.game = ui.settings.game;
  Object.assign(state, { busyUntil: 0, cutUntil: 0, seconds: 0, blinks: 0, fade: 0, lid: 1, darkUntil: performance.now() + 350 });
  detector.reset();
  portrait.clear();
  // During the calm at the start, so nothing waits for it.
  if (state.mode === 'camera' && ui.settings.photo) portrait.load();
  tracker.lastFaceAt = performance.now();
  world.reset();
  world.room.clock.set(0);
  ui.blinks(0);
  setScreen('playing');
  stayAwake();
  audio.startRoom();
  weary.reset();
  input.release();
  if (state.game === 'still') {
    director.start(ui.settings.path);
    return;
  }
  director.stop();
  body.reset();
  night.start();
  world.setNight(night, body);
  input.lock();
  ui.newNight(state.mode);
}

/** Stops a phone dimming mid-run, since a webcam player never touches the screen. */
async function stayAwake() {
  if (!navigator.wakeLock || (wakeLock && !wakeLock.released)) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    // Refused on low battery. The game still works.
  }
}

function toTitle() {
  wakeLock?.release();
  input.unlock();
  director.stop();
  night.stop();
  audio.stopRoom();
  world.reset();
  world.room.clock.set(0);
  state.fade = 0;
  tracker.stop();
  ui.notice('');
  ui.warn('');
  ui.prompt(null);
  setScreen('title');
}

function gameOver() {
  state.fade = 1;
  input.unlock();
  setScreen('over');
  const out = state.game === 'out';
  ui.over({ seconds: state.seconds, blinks: state.blinks, epitaph: out ? night.epitaph : director.path.epitaph, shuts: out ? night.shuts : null, clock: world.room.clock.canvas, photo: portrait.develop() });
}

/** How shut the player's eyes are, 0..1, from whichever input is in use. */
function readEyes(now) {
  if (state.mode === 'space') return state.space || state.nodding ? 1 : 0;
  // Calibration samples the camera itself.
  if (state.screen !== 'calibrating') tracker.sample(now);
  const missing = now - tracker.lastFaceAt;
  if (state.screen !== 'playing' || missing < FACE_LOST.warnMs) return tracker.closure;
  return FACE_LOST.mode === 'closed' && missing > FACE_LOST.graceMs ? 1 : 0;
}

/** Moves the player, works out what Use would do, and lets the night get on with it. */
function walk(dt, held) {
  if (body.update(dt, held, world.obstacles)) audio.play('footstep');
  const target = body.target(night.open);
  const shuts = night.open[target] > 0;
  const busy = state.seconds < state.busyUntil;
  if (held.taps && (shuts || busy)) state.busyUntil = state.seconds + 0.6;
  if (held.taps && !shuts && !busy) {
    if (target === 'up') body.getUp();
    else if (target === 'bed') body.getIn();
  }
  const shutting = held.taps && shuts ? target : null;
  if (shutting) {
    world.thump();
    const thud = audio.play('slam', world.anchor(target));
    if (thud) thud.gain.value *= 0.22;
    if (input.device === 'touch') navigator.vibrate?.(12);
  }
  // Out of the way while they push, since that is when it shows its face. A finger still needs its button.
  ui.prompt(busy && !(shuts && input.device === 'touch') ? null : target, input.device);
  night.update(dt, { x: body.x, z: body.z, yaw: body.yaw, inBed: body.inBed, shutting, taps: held.taps, eyesShut: detector.closed });
  const stage = Math.round(night.danger * 5);
  if (night.running && stage !== audio.stage) audio.setStage(stage);
}

/** Swings the player's head round to whatever has caught them. */
function turnToFace(dt) {
  const [x, z] = night.target === 'under' ? [0, -1] : night.her;
  const wanted = Math.atan2(body.x - x, body.z - z);
  const turn = Math.atan2(Math.sin(wanted - body.yaw), Math.cos(wanted - body.yaw));
  const t = 1 - Math.exp(-dt * 26);
  body.yaw += turn * t;
  body.pitch *= 1 - t;
}

function tick(now, dt) {
  state.now = now;
  const held = input.read(dt, ui.settings.look);
  ui.controller(input.padState, input.pad);
  state.nodding = walking() && state.mode === 'space' && weary.update(dt, held.blink || state.space);
  const closure = readEyes(now);
  const playing = state.screen === 'playing' && !state.paused;

  if (playing) {
    const lost = state.mode === 'camera' && now - tracker.lastFaceAt > FACE_LOST.warnMs;
    ui.notice(!lost ? '' : tracker.tooDark ? 'I can’t see you. Find some light.' : 'I can’t see you. Look at me.');
    const frozen = lost && FACE_LOST.mode === 'pause';
    if (frozen) detector.reset();
    else {
      state.seconds += dt;
      const { blinks, advances } = detector.update(closure, now);
      if (blinks) {
        state.blinks += blinks;
        state.darkUntil = now + MIN_BLACKOUT;
        ui.blinks(state.blinks);
        if (state.game === 'out' && state.blinks % 6 === 0) world.goWrong();
      }
      if (state.game === 'out') {
        walk(dt, held);
        night.blink(advances);
      } else {
        for (let i = 0; i < blinks; i++) director.blink();
        director.advance(advances - blinks);
      }
      if (state.screen === 'playing') world.room.clock.set(state.seconds);
    }
  }

  // Losing track of the face is not a blink, so it leaves the screen visible.
  const seen = state.mode === 'space' || now - tracker.lastFaceAt < FACE_LOST.graceMs;
  const shut = playing && ((detector.closed && seen) || now < state.darkUntil);
  audio.setDark(state.screen === 'playing' && playing && detector.closed && seen, world.rig.camera.position);
  state.lid = shut ? Math.min(1, state.lid + dt / LID_CLOSE) : Math.max(0, state.lid - dt / LID_OPEN);
  ui.eyes({ closure, shut: state.screen === 'playing' ? detector.closed : closure >= ui.settings.threshold, mode: state.mode, tracker, director, night: state.game === 'out' ? night : null });

  if (!state.paused) {
    const step = Math.min(dt, 0.05);
    if (state.screen === 'playing' || state.screen === 'jumpscare') director.update(dt);
    if (state.screen === 'jumpscare' && state.game === 'out') turnToFace(dt);
    world.update(step);
    audio.listen(world.rig.camera);
    audio.update();
    if (state.screen === 'jumpscare') {
      state.jumpscareLeft -= dt;
      if (state.photoDue && state.jumpscareLeft <= state.photoAt) {
        state.photoDue = false;
        takePhoto();
      }
      if (state.jumpscareLeft <= 0) gameOver();
    }
  }
}

function render(now) {
  // On the title the player is already half asleep.
  const drowsy = state.screen === 'title' ? 0.1 + Math.sin(now * 0.0004) * 0.05 : 0;
  const heavy = walking() && state.mode === 'space' ? weary.droop ** 2 * 0.42 : 0;
  // Two quick stutters, not a clean cut.
  const cut = now < state.cutUntil && Math.sin(now * 0.05) > -0.6 ? 1 : 0;
  const dread = night.running ? night.danger : director.path ? director.stage / 5 : 0;
  view.render({ lid: Math.max(state.lid, drowsy, heavy), fade: Math.max(state.fade, cut), dread, time: now / 1000 });
}

/** Controller buttons outside the game: move between controls, change them, press them. */
function onMenu(button) {
  // A controller press may not count as a gesture, so this can need one real tap or key first.
  if (!state.paused) audio.resume();
  if (button === 'start' && ['title', 'playing', 'over'].includes(state.screen)) ui.toggleSettings();
  else if (walking() || (state.screen === 'playing' && !state.paused)) return;
  else if (button === 'b' && ui.settingsOpen) ui.toggleSettings(false);
  else if (button === 'a') ui.press();
  else if (button === 'up' || button === 'down') ui.moveFocus(button === 'up' ? -1 : 1);
  else if (button === 'left' || button === 'right') ui.adjust(button === 'left' ? -1 : 1);
}

addEventListener('keydown', (event) => {
  if (!state.paused) audio.resume();
  const typing = event.target.closest?.('input, select');
  if (event.code === 'Space' && state.screen !== 'title' && state.screen !== 'over' && !ui.settingsOpen) {
    event.preventDefault();
    state.space = true;
  } else if (event.repeat || typing && event.code !== 'Escape') {
    return;
  } else if (event.code === 'Escape') {
    ui.toggleSettings();
  } else if (event.code === 'KeyC' && !event.metaKey && !event.ctrlKey) {
    ui.set('clip', !ui.settings.clip);
  }
});
addEventListener('keyup', (event) => {
  if (event.code !== 'Space') return;
  // A Space held through the jumpscare must not press Try Again on release.
  if (state.space) event.preventDefault();
  state.space = false;
});
addEventListener('blur', () => (state.space = false));

// Touch: hold anywhere on the room to close your eyes.
let finger = null;
addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse' || finger !== null || event.target.closest('button, aside')) return;
  if (state.screen !== 'playing' || state.game === 'out' || ui.settingsOpen) return;
  finger = event.pointerId;
  state.space = true;
});
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, (event) => {
    if (event.pointerId !== finger) return;
    finger = null;
    state.space = false;
  });
}
addEventListener('contextmenu', (event) => {
  if (finger !== null) event.preventDefault();
});
addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'mouse') return;
  world?.rig.pointer((event.clientX / innerWidth) * 2 - 1, (event.clientY / innerHeight) * 2 - 1);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio.suspend();
  else {
    if (!state.paused) audio.resume();
    // Hiding the tab drops the lock.
    if (state.screen === 'playing') stayAwake();
  }
});

async function boot() {
  const models = new ModelLibrary();
  await models.load();
  world = new World(models, (light) => audio.play('bulb', world.anchor(light === 'hall' ? 'door' : light)), (where) => {
    // It gives nothing away when it is trying to be quiet.
    if (night.quiet) return;
    const thud = audio.play('slam', world.anchor(where));
    if (thud) thud.gain.value *= 0.16;
  });
  view = new View(document.getElementById('view'), world.scene, world.rig.camera);
  const resize = () => {
    view.resize(innerWidth, innerHeight);
    world.rig.resize(innerWidth / innerHeight);
    world.room.setUpright(world.rig.upright);
  };
  resize();
  addEventListener('resize', resize);
  body = new Body(world.rig.home);
  await world.prepareFigures();

  // Compile every shader now, with all figures and lights present, so the first scare does not stutter.
  for (const figure of Object.values(world.figures)) figure.visible = true;
  view.renderer.compile(world.scene, world.rig.camera);
  render(performance.now());
  world.reset();
  setScreen('title');

  let last = performance.now();
  const loop = (now) => {
    requestAnimationFrame(loop);
    // A hidden tab stops the loop, so the gap must not count as time survived.
    const dt = Math.min(Math.max(0, (now - last) / 1000), 0.25);
    last = now;
    view.adapt(dt);
    const { look, hasFace } = tracker;
    world.rig.head = state.mode === 'camera' && hasFace ? { x: look.x * 2, y: look.y * 2 } : { x: 0, y: 0 };
    tick(now, dt);
    render(now);
  };
  if (import.meta.env.DEV) window.__game = { state, world, view, director, audio, tracker, detector, ui, night, body, input, weary, play, tick, render };
  requestAnimationFrame(loop);
}

boot().catch((error) => {
  console.error(error);
  document.body.dataset.screen = 'title';
  ui.busy(false);
  ui.error('The bedroom could not be drawn. This game needs a browser with WebGL 2 and hardware acceleration on.');
});
