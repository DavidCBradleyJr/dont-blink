import { GAME } from '../config.js';
import { PATHS } from '../game/paths.js';

const $ = (id) => document.getElementById(id);
const STORE = 'dont-blink';

const DEFAULTS = { path: 'random', threshold: 0.5, volume: 0.8, clip: false, photo: true };

function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

const isTouch = matchMedia('(pointer: coarse)').matches;
const HOLD = isTouch ? 'hold the screen' : 'hold Space';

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
    if (isTouch) {
      $('start-space').textContent = 'Play by touch';
      $('space-help').textContent = 'By touch, hold the screen to close your eyes.';
    }

    $('start-camera').addEventListener('click', () => on.start('camera'));
    $('start-space').addEventListener('click', () => on.start('space'));
    $('retry').addEventListener('click', () => on.retry());
    $('to-title').addEventListener('click', () => on.title());
    $('recalibrate').addEventListener('click', () => {
      this.toggleSettings(false);
      on.recalibrate();
    });
    $('settings-open').addEventListener('click', () => this.toggleSettings(true));
    $('settings-close').addEventListener('click', () => this.toggleSettings(false));

    $('path').append(new Option('Random', 'random'), ...Object.entries(PATHS).map(([id, p]) => new Option(p.name, id)));
    this.#bind('path', 'path', 'value');
    this.#bind('threshold', 'threshold', 'valueAsNumber');
    this.#bind('volume', 'volume', 'valueAsNumber');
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
    const { clip, threshold } = this.settings;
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

  calibration({ progress, hasFace, tooDark = false }) {
    $('calibrate-text').textContent = hasFace ? 'Look at the screen. Keep your eyes open.' : 'I can’t see your face yet.';
    $('calibrate-hint').textContent = hasFace ? '' : tooDark ? 'It’s too dark. Turn on a light.' : 'Fit your whole face in the picture.';
    $('calibrate-line').style.transform = `scaleX(${progress})`;
  }

  blinks(count) {
    $('blinks').textContent = plural(count, 'blink');
  }

  notice(message) {
    if (message) $('notice').textContent = message;
    $('notice').classList.toggle('on', Boolean(message));
  }

  /** @param {HTMLCanvasElement|null} [photo] */
  over({ seconds, blinks, path, clock, photo = null }) {
    const picture = $('over-photo');
    picture.hidden = !photo;
    if (photo) {
      Object.assign(picture, { width: photo.width, height: photo.height });
      picture.getContext('2d').drawImage(photo, 0, 0);
    }
    const target = $('over-clock').getContext('2d');
    target.drawImage(clock, 0, 0);
    $('over-name').textContent = path.epitaph;
    $('over-stats').textContent = `You lasted ${duration(seconds)} and blinked ${blinks === 1 ? 'once' : `${blinks} times`}.`;
    $('retry').focus({ preventScroll: true });
  }

  /** Live eye state for the Clip Mode bar and the settings meter. */
  eyes({ closure, shut, mode, tracker, director }) {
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
    const camera = mode === 'camera' ? `Raw score ${tracker.raw.toFixed(2)}, open-eye baseline ${tracker.baseline.toFixed(2)}` : `Input: ${isTouch ? 'Touch' : 'Spacebar'}`;
    const stage = director.path ? `\n${director.path.name}, stage ${director.stage} of ${GAME.lastStage}` : '';
    $('debug').textContent = camera + stage;
  }
}
