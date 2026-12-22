/** Below this a stick is just resting. */
const DEAD_ZONE = 0.16;
/** Radians per second at full tilt, and per pixel of mouse or finger travel. */
const STICK_TURN = 2.7;
const KEY_TURN = 2.1;
const MOUSE_TURN = 0.0022;
const TOUCH_TURN = 0.0055;
/** Pixels a thumb travels for full speed. */
const THUMB = 52;

const IS_TOUCH = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;

const MOVE_KEYS = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] };
const TURN_KEYS = { ArrowLeft: 1, ArrowRight: -1 };
const USE_KEYS = ['KeyE', 'Enter'];
/** Standard gamepad layout. Pads that report no layout mostly follow it too. */
const PAD = { a: 0, b: 1, lb: 4, rb: 5, lt: 6, rt: 7, start: 9, up: 12, down: 13, left: 14, right: 15 };

/**
 * Keyboard and mouse, controller, and touch, folded into one answer per frame:
 * where to walk, how far to turn, and whether Use and Blink are held.
 */
export class Input {
  /**
   * @param {{ canvas: HTMLElement, stick: HTMLElement, use: HTMLElement, blink: HTMLElement }} elements
   * @param {{ isWalking: () => boolean, onUnlock: () => void, onMenu: (action: string) => void }} hooks
   */
  constructor({ canvas, stick, use, blink }, { isWalking, onUnlock, onMenu }) {
    Object.assign(this, { canvas, stick, isWalking, onMenu });
    this.keys = new Set();
    this.turned = { x: 0, y: 0 };
    this.mouseUse = false;
    this.held = { use: false, blink: false };
    this.thumb = null;
    this.gaze = null;
    this.padWas = [];
    this.pad = null;
    this.padIndex = null;
    this.layouts = new Map();
    /** 'keys' | 'pad' | 'touch', whichever was used last, for the prompts. */
    this.device = IS_TOUCH ? 'touch' : 'keys';

    addEventListener('keydown', (event) => {
      if (!isWalking() || event.target.closest?.('input, select') || event.ctrlKey || event.metaKey) return;
      if (!(event.code in MOVE_KEYS || event.code in TURN_KEYS || USE_KEYS.includes(event.code))) return;
      event.preventDefault();
      this.device = 'keys';
      this.keys.add(event.code);
    });
    addEventListener('keyup', (event) => this.keys.delete(event.code));
    addEventListener('blur', () => this.release());

    // Mouse: the first click takes the pointer, after that it is Use.
    canvas.addEventListener('mousedown', (event) => {
      if (event.button !== 0 || !isWalking() || this.device === 'touch') return;
      if (this.locked) this.mouseUse = true;
      else this.lock();
    });
    addEventListener('mouseup', () => (this.mouseUse = false));
    addEventListener('mousemove', (event) => {
      if (!this.locked || !isWalking()) return;
      // Browsers can report one huge jump as the pointer is taken.
      if (Math.hypot(event.movementX, event.movementY) > 250) return;
      this.device = 'keys';
      this.#turn(event.movementX, event.movementY, MOUSE_TURN);
    });
    let wasLocked = false;
    document.addEventListener('pointerlockchange', () => {
      // Esc gives the pointer back without telling the page about the key.
      if (wasLocked && !this.locked && isWalking()) onUnlock();
      wasLocked = this.locked;
    });

    // Touch: the left half walks, the right half looks.
    addEventListener('pointerdown', (event) => {
      if (event.pointerType !== 'touch' || !isWalking() || event.target.closest('button, aside')) return;
      this.device = 'touch';
      const start = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
      if (event.clientX < innerWidth * 0.45 && !this.thumb) {
        this.thumb = start;
        this.#drawStick();
      } else this.gaze ??= start;
    });
    addEventListener('pointermove', (event) => {
      if (event.pointerId === this.thumb?.id) {
        const { thumb } = this;
        const [dx, dy] = [event.clientX - thumb.x, event.clientY - thumb.y];
        const over = Math.max(1, Math.hypot(dx, dy) / THUMB);
        Object.assign(thumb, { dx: dx / over, dy: dy / over });
        this.#drawStick();
      } else if (event.pointerId === this.gaze?.id) {
        const { gaze } = this;
        this.#turn(event.clientX - gaze.x, event.clientY - gaze.y, TOUCH_TURN);
        Object.assign(gaze, { x: event.clientX, y: event.clientY });
      }
    });
    for (const type of ['pointerup', 'pointercancel']) {
      addEventListener(type, (event) => {
        if (event.pointerId === this.thumb?.id) {
          this.thumb = null;
          this.#drawStick();
        }
        if (event.pointerId === this.gaze?.id) this.gaze = null;
      });
    }
    for (const [name, button] of Object.entries({ use, blink })) {
      button.addEventListener('pointerdown', (event) => {
        button.setPointerCapture(event.pointerId);
        this.held[name] = true;
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, () => (this.held[name] = false));
    }
  }

  get locked() {
    return document.pointerLockElement === this.canvas;
  }

  /** Needs a click or key press. Refused right after Esc, in which case the next click tries again. */
  lock() {
    if (this.device === 'touch' || this.locked) return;
    this.canvas.requestPointerLock?.()?.catch?.(() => {});
  }

  unlock() {
    if (this.locked) document.exitPointerLock();
  }

  release() {
    this.keys.clear();
    this.mouseUse = false;
    this.held = { use: false, blink: false };
    this.thumb = this.gaze = null;
    this.turned = { x: 0, y: 0 };
    this.#drawStick();
  }

  #turn(dx, dy, rate) {
    this.turned.x -= dx * rate;
    this.turned.y -= dy * rate;
  }

  #drawStick() {
    const { stick, thumb } = this;
    stick.classList.toggle('on', Boolean(thumb));
    if (!thumb) return;
    stick.style.left = `${thumb.x}px`;
    stick.style.top = `${thumb.y}px`;
    stick.firstElementChild.style.transform = `translate(${thumb.dx}px, ${thumb.dy}px)`;
  }

  /** Reads everything once per frame. @param {number} speed how fast looking is, 1 is normal */
  read(dt, speed = 1) {
    const move = { x: 0, y: 0 };
    const look = { x: this.turned.x * speed, y: this.turned.y * speed };
    this.turned = { x: 0, y: 0 };
    let use = this.mouseUse || this.held.use;
    let { blink } = this.held;
    for (const key of this.keys) {
      if (MOVE_KEYS[key]) {
        move.x += MOVE_KEYS[key][0];
        move.y += MOVE_KEYS[key][1];
      }
      if (TURN_KEYS[key]) look.x += TURN_KEYS[key] * KEY_TURN * dt * speed;
      if (USE_KEYS.includes(key)) use = true;
    }
    if (this.thumb) {
      move.x += this.thumb.dx / THUMB;
      move.y -= this.thumb.dy / THUMB;
    }
    const pad = this.#pad();
    if (pad) {
      const [[lx, ly], [rx, ry]] = this.#sticks(pad);
      move.x += lx;
      move.y -= ly;
      // Squared, so small tilts aim finely.
      look.x -= rx * Math.abs(rx) * STICK_TURN * dt * speed;
      look.y -= ry * Math.abs(ry) * STICK_TURN * 0.7 * dt * speed;
      if (this.isWalking()) {
        use ||= down(pad, PAD.a) || down(pad, PAD.rt) || down(pad, PAD.rb);
        blink ||= down(pad, PAD.b) || down(pad, PAD.lt) || down(pad, PAD.lb);
      }
    }
    return { move, look, use, blink };
  }

  /** Whichever controller was touched last, or the only one there is. */
  #pad() {
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((p) => p && p.connected !== false && p.buttons.length >= 4 && p.axes.length >= 2);
    const busy = pads.find((p) => p.buttons.some(isDown) || this.#sticks(p).flat().some((v) => Math.abs(v) > 0.4));
    if (busy) this.padIndex = busy.index;
    const pad = pads.find((p) => p.index === this.padIndex) ?? pads[0] ?? null;
    this.pad = pad;
    if (!pad) {
      this.padWas = [];
      return null;
    }
    if (pad === busy) this.device = 'pad';
    const now = pad.buttons.map(isDown);
    const was = this.padWas;
    this.padWas = now;
    for (const [name, i] of Object.entries(PAD)) if (now[i] && !was[i]) this.onMenu(name);
    return pad;
  }

  /** Left and right stick as [x, y] each. */
  #sticks(pad) {
    if (pad.mapping === 'standard') return [stickOf(pad.axes[0], pad.axes[1]), stickOf(pad.axes[2], pad.axes[3])];
    // An unknown layout can list its triggers among the axes. Those rest at one end, sticks rest in the middle.
    if (!this.layouts.has(pad.id)) {
      const [rx = 2, ry = 3] = pad.axes.map((_, i) => i).filter((i) => i > 1 && Math.abs(pad.axes[i]) < 0.5);
      this.layouts.set(pad.id, [rx, ry]);
    }
    const [rx, ry] = this.layouts.get(pad.id);
    return [stickOf(pad.axes[0], pad.axes[1]), stickOf(pad.axes[rx], pad.axes[ry])];
  }

  /**
   * iPhones and iPads hide controllers from a page until it has been tapped, and again after a
   * permission prompt. A page they are hidden from does not have focus, which is how to tell.
   * @returns {'ready'|'asleep'|'none'}
   */
  get padState() {
    if (IS_TOUCH && !document.hasFocus()) return 'asleep';
    return this.pad ? 'ready' : 'none';
  }
}

const isDown = (button) => button.pressed || button.value > 0.5;
const down = (pad, i) => Boolean(pad.buttons[i] && isDown(pad.buttons[i]));

function stickOf(x = 0, y = 0) {
  const tilt = Math.hypot(x, y);
  if (tilt < DEAD_ZONE) return [0, 0];
  const scale = Math.min(1, (tilt - DEAD_ZONE) / (1 - DEAD_ZONE)) / tilt;
  return [x * scale, y * scale];
}
