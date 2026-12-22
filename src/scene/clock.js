import { BoxGeometry, CanvasTexture, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, SRGBColorSpace } from 'three';

const SEGMENTS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };

/** The nightstand clock. It is also the survival timer, so it reads h:mm:ss. */
export class AlarmClock {
  constructor() {
    this.group = new Group();
    const shell = new MeshStandardMaterial({ color: 0x0b0a0a, roughness: 0.35 });
    const body = new Mesh(new BoxGeometry(0.36, 0.15, 0.13), shell);
    body.position.y = 0.075;
    body.castShadow = true;
    this.group.add(body);

    this.canvas = document.createElement('canvas');
    this.canvas.width = 768;
    this.canvas.height = 288;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.face = new Mesh(
      new PlaneGeometry(0.336, 0.126),
      new MeshBasicMaterial({ map: this.texture, color: new Color(1.0, 0.25, 0.5), fog: false }),
    );
    this.face.position.set(0, 0.075, 0.0655);
    this.group.add(this.face);

    this.light = new PointLight(0xff2a14, 0.34, 3.4, 1.7);
    this.light.position.set(0, 0.12, 0.2);
    this.group.add(this.light);
    this.set(0);
  }

  /** Reads backwards, as if seen from the other side. The game over screen still shows the true time. */
  setMirrored(on) {
    this.face.scale.x = on ? -1 : 1;
  }

  /** @param {number} seconds survived since 3:00:00 */
  set(seconds) {
    const total = Math.floor(seconds);
    const colon = seconds % 1 < 0.55;
    const key = `${total}${colon}`;
    if (key === this.shown) return;
    this.shown = key;
    const c = this.canvas.getContext('2d');
    c.fillStyle = '#0a0202';
    c.fillRect(0, 0, 768, 288);
    c.save();
    c.transform(1, 0, -0.09, 1, 18, 0);

    const minutes = Math.floor(total / 60) % 60;
    const hour = 3 + Math.floor(total / 3600);
    const pad = (n) => String(n).padStart(2, '0');
    let x = 34;
    x = this.#digit(c, String(hour % 10), x, 44, 118, 200);
    x = this.#colon(c, x, 44, 200, colon);
    for (const d of pad(minutes)) x = this.#digit(c, d, x, 44, 118, 200);
    x += 18;
    for (const d of pad(total % 60)) x = this.#digit(c, d, x, 128, 70, 116);
    c.restore();
    this.texture.needsUpdate = true;
  }

  #colon(c, x, y, h, on) {
    c.fillStyle = on ? '#ff2d1a' : '#230605';
    c.fillRect(x, y + h * 0.27, 20, 20);
    c.fillRect(x, y + h * 0.63, 20, 20);
    return x + 48;
  }

  #digit(c, digit, x, y, w, h) {
    const t = w * 0.17;
    const g = t * 0.22;
    const half = h / 2;
    const horizontal = (yy) => [[x + t * 0.6 + g, yy], [x + t * 1.1, yy - t / 2], [x + w - t * 1.1, yy - t / 2], [x + w - t * 0.6 - g, yy], [x + w - t * 1.1, yy + t / 2], [x + t * 1.1, yy + t / 2]];
    const vertical = (xx, y0, y1) => [[xx, y0 + g + t * 0.1], [xx + t / 2, y0 + t * 0.6], [xx + t / 2, y1 - t * 0.6], [xx, y1 - g - t * 0.1], [xx - t / 2, y1 - t * 0.6], [xx - t / 2, y0 + t * 0.6]];
    const [l, r, top, mid, bottom] = [x + t / 2, x + w - t / 2, y + t / 2, y + half, y + h - t / 2];
    const shapes = {
      a: horizontal(top), g: horizontal(mid), d: horizontal(bottom),
      f: vertical(l, top, mid), b: vertical(r, top, mid), e: vertical(l, mid, bottom), c: vertical(r, mid, bottom),
    };
    for (const [name, points] of Object.entries(shapes)) {
      const on = SEGMENTS[digit].includes(name);
      c.fillStyle = on ? '#ff2d1a' : '#1c0504';
      c.beginPath();
      points.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
      c.fill();
    }
    return x + w + t * 1.1;
  }
}
