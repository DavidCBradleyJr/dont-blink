import { GAME } from '../config.js';
import { PATHS } from '../game/paths.js';

const $ = (id) => document.getElementById(id);
const STORE = 'dont-blink';

const DEFAULTS = { game: 'out', look: 1, captions: false, longest: 0, path: 'random', threshold: 0.5, volume: 0.8, clip: false, photo: true };

function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

const isTouch = matchMedia('(pointer: coarse)').matches;
const HOLD = isTouch ? 'hold the screen' : 'hold Space';

const LEDES = {
  out: 'It’s 3:00 AM. Something wants to get in. Get up and keep it out for as long as you can.',
  still: 'It’s 3:00 AM. Every time your eyes close, it gets closer.',
};

/** Said the first time each thing happens in a visit, or every time with the setting on. */
const WARNINGS = {
  door: 'Something is at the door. Shut it out.',
  window: 'Something is at the window. Shut it out.',
  closet: 'The closet is opening. Shut it.',
  under: 'It’s under the bed. Get off the floor.',
  in: 'It’s inside. Stare at it. Don’t blink.',
  out: 'It’s gone. It will be back.',
};
const PROMPTS = { up: 'Get up', bed: 'Get in bed', door: 'Tap to push the door shut', window: 'Tap to pull the window down', closet: 'Tap to push the closet shut' };
const HOLDS = ['door', 'window', 'closet'];
const CONTROLS = {
  keys: 'WASD to walk, mouse or arrows to turn. Tap E fast to shut things.',
  pad: 'Left stick to walk, right stick to turn. Tap A fast to shut things.',
  touch: 'Left thumb to walk, right thumb to turn. Tap the button fast to shut things.',
};
const BLINKS = { keys: 'Space to blink before your eyes do it for you.', pad: 'B to blink before your eyes do it for you.', touch: 'Blink before your eyes do it for you.' };

const LESSON = {
  right: 'Push the right stick to the right.',
  release: 'Good. Now let go of it.',
  up: 'Push the right stick up.',
  done: 'Done. The right stick is set up.',
  failed: 'That stick isn’t getting through to the browser. Turn with the d-pad instead.',
  none: 'No controller found. Press any button on it, then try again.',
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function duration(seconds) {
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  return minutes ? `${plural(minutes, 'minute')} ${plural(whole % 60, 'second')}` : plural(whole, 'second');
}

/** All DOM. The game talks to it through methods and gets player intent back through `on`. */
export class UI {
  constructor(on) {
    this.on = on;
    this.settings = loadSettings();
    this.video = $('webcam');
    this.controls = { canvas: $('view'), stick: $('stick'), use: $('touch-use'), blink: $('touch-blink') };
    this.warned = new Set();
    for (const radio of document.getElementsByName('game')) {
      radio.addEventListener('change', () => this.set('game', radio.value));
    }

    $('start-camera').addEventListener('click', () => on.start('camera'));
    $('start-space').addEventListener('click', () => on.start('space'));
    $('retry').addEventListener('click', () => on.retry());
    $('to-title').addEventListener('click', () => on.title());
    $('recalibrate').addEventListener('click', () => {
      this.toggleSettings(false);
      on.recalibrate();
    });
    $('teach-stick').addEventListener('click', () => on.teachStick());
    $('settings-open').addEventListener('click', () => this.toggleSettings(true));
    $('settings-close').addEventListener('click', () => this.toggleSettings(false));

    $('path').append(new Option('Random', 'random'), ...Object.entries(PATHS).map(([id, p]) => new Option(p.name, id)));
    this.#bind('path', 'path', 'value');
    this.#bind('threshold', 'threshold', 'valueAsNumber');
    this.#bind('volume', 'volume', 'valueAsNumber');
    this.#bind('look', 'look', 'valueAsNumber');
    this.#bind('captions-toggle', 'captions', 'checked');
    this.#bind('clip-toggle', 'clip', 'checked');
    this.#bind('photo-toggle', 'photo', 'checked');
    this.#applySettings();

    let idle;
    addEventListener('pointermove', () => {
      document.body.classList.add('pointer-active');
      clearTimeout(idle);
      idle = setTimeout(() => document.body.classList.remove('pointer-active'), 1400);
    });
  }

  #bind(id, key, property) {
    const input = $(id);
    input[property] = this.settings[key];
    input.addEventListener('input', () => this.set(key, input[property]));
  }

  set(key, value) {
    this.settings[key] = value;
    this.#applySettings();
    try {
      localStorage.setItem(STORE, JSON.stringify(this.settings));
    } catch {
      // Private browsing can refuse storage. The setting still applies to this visit.
    }
  }

  #applySettings() {
    const { clip, threshold, game } = this.settings;
    const out = game === 'out';
    for (const radio of document.getElementsByName('game')) radio.checked = radio.value === game;
    $('title-lede').textContent = LEDES[game] ?? LEDES.out;
    $('start-space').textContent = out ? 'Play without a camera' : isTouch ? 'Play by touch' : 'Test with Spacebar';
    $('space-help').textContent = out ? `${CONTROLS[isTouch ? 'touch' : 'keys']}` : isTouch ? 'By touch, hold the screen to close your eyes.' : 'In Spacebar mode, hold Space to close your eyes.';
    document.body.classList.toggle('clip', clip);
    $('clip-toggle').checked = clip;
    $('threshold-value').textContent = threshold.toFixed(2);
    $('meter-mark').style.left = `${threshold * 100}%`;
    $('openness-mark').style.left = `${(1 - threshold) * 100}%`;
    this.on.settings(this.settings);
  }

  get settingsOpen() {
    return document.body.classList.contains('settings-open');
  }

  toggleSettings(open = !this.settingsOpen) {
    document.body.classList.toggle('settings-open', open);
    $('settings').inert = !open;
    $('settings-open').setAttribute('aria-expanded', String(open));
    (open ? $('path') : document.activeElement).focus?.();
    if (!open) document.activeElement?.blur();
    this.on.pause(open);
  }

  /** @param {'loading'|'title'|'calibrating'|'playing'|'jumpscare'|'over'} name */
  screen(name) {
    // Resizing wipes the last player's picture.
    if (name !== 'over') Object.assign($('over-photo'), { width: 0, height: 0, hidden: true });
    document.body.dataset.screen = name;
    if (name !== 'over') document.activeElement?.blur();
  }

  busy(on) {
    $('start-camera').disabled = $('start-space').disabled = on;
    $('start-camera').textContent = on ? 'Waking up…' : 'Allow camera to begin';
  }

  /** @param {Error} [cause] shown in small print, so a screenshot from a phone is enough to debug from */
  error(message = '', cause) {
    $('title-error').textContent = message;
    if (!cause) return;
    const detail = document.createElement('small');
    detail.textContent = `${cause.name ?? 'Error'}: ${String(cause.message ?? cause).slice(0, 220)}`;
    $('title-error').append(detail);
  }

  /** @param {{ blinks?: number }} state `blinks` is how many have been seen, once they are being asked for */
  calibration({ progress, hasFace, tooDark = false, blinks, struggling = false }) {
    const ask = blinks === undefined ? 'Look at the screen. Keep your eyes open.' : blinks ? 'Once more.' : 'Now blink twice.';
    const help = struggling ? 'I can’t see you blink. If you wear glasses, tilt them down a little or move the light.' : '';
    $('calibrate-text').textContent = hasFace ? ask : 'I can’t see your face yet.';
    $('calibrate-hint').textContent = hasFace ? help : tooDark ? 'It’s too dark. Turn on a light.' : 'Fit your whole face in the picture.';
    $('calibrate-line').style.transform = `scaleX(${progress})`;
  }

  blinks(count) {
    $('blinks').textContent = plural(count, 'blink');
  }

  notice(message) {
    if (message) $('notice').textContent = message;
    $('notice').classList.toggle('on', Boolean(message));
  }

  /** Says how to play, for whichever controls are in the player's hands. @param {'camera'|'space'} mode */
  newNight(mode) {
    document.body.classList.toggle('no-camera', mode !== 'camera');
    this.blinkHint = mode !== 'camera';
  }

  /** @param {keyof typeof WARNINGS|''} what */
  warn(what) {
    clearTimeout(this.warnTimer);
    const say = what && (this.settings.captions || !this.warned.has(what));
    this.warned.add(what);
    $('warning').classList.toggle('on', Boolean(say));
    if (!say) return;
    $('warning').textContent = WARNINGS[what];
    this.warnTimer = setTimeout(() => $('warning').classList.remove('on'), 4200);
  }

  /**
   * Says whether a controller is working, since a sleeping one looks just like a broken one.
   * @param {'ready'|'asleep'|'none'} state @param {Gamepad|null} pad
   */
  controller(state, pad) {
    this.pad = pad;
    if (state === 'ready') this.padSeen = true;
    const key = `${state}|${this.padSeen}`;
    if (key === this.padShown) return;
    this.padShown = key;
    $('pad-status').textContent = state === 'ready' ? 'Controller connected.' : isTouch ? 'Using a controller? Tap the screen, then press any button on it.' : 'Using a controller? Press any button on it.';
    // Only worth interrupting a player who has been using one.
    $('pad-asleep').classList.toggle('on', state === 'asleep' && Boolean(this.padSeen));
  }

  /** @param {keyof typeof LESSON|''} step of setting up the right stick */
  lesson(step) {
    $('stick-lesson').textContent = LESSON[step] ?? 'If it turns you the wrong way, show the game which way is which.';
  }

  /** What the Use button would do now. @param {string|null} target @param {'keys'|'pad'|'touch'} [device] */
  prompt(target, device = 'keys') {
    const key = `${target}|${device}`;
    if (key === this.prompted) return;
    this.prompted = key;
    document.body.dataset.device = device;
    const action = PROMPTS[target] ?? '';
    const touch = device === 'touch';
    $('touch-use').hidden = !(touch && action);
    $('touch-use').textContent = action;
    const prompt = $('prompt');
    prompt.classList.toggle('on', Boolean(action) && (!touch || target === 'up'));
    if (!action) return;
    prompt.replaceChildren();
    if (!touch) {
      const kbd = document.createElement('kbd');
      kbd.textContent = device === 'pad' ? 'A' : 'E';
      prompt.append(kbd, ` ${action}`);
    }
    if (target !== 'up') return;
    // Only in bed, where there is time to read.
    const how = document.createElement('small');
    how.textContent = `${CONTROLS[device]}${this.blinkHint ? ` ${BLINKS[device]}` : ''}`;
    prompt.append(how);
  }

  /** Everything a controller can land on, on whichever screen is up. */
  #stops() {
    const root = this.settingsOpen ? $('settings') : document.querySelector(document.body.dataset.screen === 'over' ? '#over' : '#title');
    // One stop for the pair of game choices, like the Tab key.
    return [...root.querySelectorAll('button, select, input')].filter((el) => !el.disabled && (el.type !== 'radio' || el.checked));
  }

  moveFocus(step) {
    const stops = this.#stops();
    const at = stops.indexOf(document.activeElement);
    stops[at < 0 ? 0 : (at + step + stops.length) % stops.length]?.focus({ focusVisible: true });
  }

  press() {
    const stops = this.#stops();
    const on = stops.includes(document.activeElement) ? document.activeElement : stops.find((el) => el.matches('.primary'));
    if (on?.matches('button, [type=checkbox]')) on.click();
  }

  /** Left or right on a slider, a list or the game choice. */
  adjust(step) {
    const on = document.activeElement;
    if (on?.type === 'radio') {
      this.set('game', this.settings.game === 'out' ? 'still' : 'out');
      document.querySelector('input[name=game]:checked').focus({ focusVisible: true });
      return;
    }
    if (on?.type === 'range') on.value = on.valueAsNumber + step * (on.max - on.min) * 0.05;
    else if (on?.tagName === 'SELECT') on.selectedIndex = Math.min(on.length - 1, Math.max(0, on.selectedIndex + step));
    else return;
    on.dispatchEvent(new Event('input'));
  }

  /** @param {HTMLCanvasElement|null} [photo] @param {number|null} shuts how many things were shut, or null if lying still */
  over({ seconds, blinks, epitaph, shuts, clock, photo = null }) {
    const picture = $('over-photo');
    picture.hidden = !photo;
    if (photo) {
      Object.assign(picture, { width: photo.width, height: photo.height });
      picture.getContext('2d').drawImage(photo, 0, 0);
    }
    const target = $('over-clock').getContext('2d');
    target.drawImage(clock, 0, 0);
    $('over-name').textContent = epitaph;
    $('over-stats').textContent = `You lasted ${duration(seconds)} and blinked ${blinks === 1 ? 'once' : `${blinks} times`}.`;
    if (shuts !== null) {
      const { longest: best } = this.settings;
      const record = seconds > best && best > 0 ? 'That’s your longest night.' : best > seconds ? `Your longest is ${duration(best)}.` : '';
      $('over-stats').textContent = `You kept it out for ${duration(seconds)} and ${shuts ? `shut ${plural(shuts, 'thing')} in its face` : 'never shut a thing'}. ${record}`;
      if (seconds > best) this.set('longest', seconds);
    }
    $('retry').focus({ preventScroll: true });
  }

  /** Live eye state for the Clip Mode bar and the settings meter. */
  eyes({ closure, shut, mode, tracker, director, night }) {
    $('clip').classList.toggle('shut', shut);
    $('clip').classList.toggle('no-camera', mode !== 'camera');
    $('openness-fill').style.transform = `scaleX(${1 - closure})`;
    if (mode !== 'camera' && this.settings.clip) {
      const lift = 26 * (1 - closure);
      $('eye-lids').setAttribute('d', `M18 45 Q60 ${45 - lift * 1.5} 102 45 Q60 ${45 + lift * 1.5} 18 45`);
      $('eye-iris').setAttribute('r', String(13 * (1 - closure)));
    }
    if (!this.settingsOpen) return;
    $('meter-fill').style.transform = `scaleX(${closure})`;
    $('recalibrate').disabled = mode !== 'camera';
    $('meter-hint').textContent =
      mode === 'camera'
        ? 'The bar should pass the red mark only when your eyes are shut. Lower the threshold if blinks are missed.'
        : `Starts working once the camera is on. Without it, ${HOLD} to close your eyes.`;
    const camera = mode === 'camera' ? `Raw score ${tracker.raw.toFixed(2)}, open eyes ${tracker.baseline.toFixed(2)}, ${tracker.shut ? `your blink ${tracker.shut.score.toFixed(2)}` : 'blink not learned'}` : `Input: ${isTouch ? 'Touch' : 'Spacebar'}`;
    const stage = night?.running ? `\nKeep it out: ${night.phase}${night.target ? `, ${night.target}` : ''}` : director.path ? `\n${director.path.name}, stage ${director.stage} of ${GAME.lastStage}` : '';
    const pad = this.pad ? `${this.pad.id} (${this.pad.mapping || 'unknown'} layout, ${this.pad.buttons.length} buttons, ${this.pad.axes.length} axes: ${[...this.pad.axes].map((v) => v.toFixed(1)).join(' ')})` : 'none found';
    $('debug').textContent = `${camera}${stage}\nController: ${pad}. ${document.hasFocus() ? 'Page has focus.' : 'Page is waiting for a tap.'}`;
  }
}
