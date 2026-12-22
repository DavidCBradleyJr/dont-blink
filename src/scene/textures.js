import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { fbm, seeded } from './noise.js';

function canvas(w, h, draw, { repeat, srgb = true } = {}) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d'), w, h);
  const texture = new CanvasTexture(el);
  if (srgb) texture.colorSpace = SRGBColorSpace;
  if (repeat) {
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.repeat.set(...repeat);
  }
  texture.anisotropy = 4;
  return texture;
}

export function floorboards() {
  const random = seeded(3);
  return canvas(512, 1024, (c, w, h) => {
    const planks = 6;
    for (let i = 0; i < planks; i++) {
      const pw = w / planks;
      let y = -random() * 400;
      while (y < h) {
        const len = 350 + random() * 300;
        const l = 24 + random() * 12;
        c.fillStyle = `hsl(${22 + random() * 8} 32% ${l}%)`;
        c.fillRect(i * pw, y, pw, len);
        for (let g = 0; g < 26; g++) {
          c.strokeStyle = `rgba(10,5,2,${0.08 + random() * 0.2})`;
          const x = i * pw + random() * pw;
          c.beginPath();
          c.moveTo(x, y);
          c.bezierCurveTo(x + random() * 8 - 4, y + len / 3, x + random() * 8 - 4, y + (len * 2) / 3, x, y + len);
          c.stroke();
        }
        c.fillStyle = 'rgba(0,0,0,.75)';
        c.fillRect(i * pw, y, pw, 3);
        y += len;
      }
      c.fillRect(i * pw, 0, 3, h);
    }
  }, { repeat: [2, 1.6] });
}

/** Faded striped wallpaper with damp stains. */
export function wallpaper(repeat = [1, 1]) {
  return canvas(512, 512, (c, w, h) => {
    c.fillStyle = '#6f7277';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 64) {
      c.fillStyle = 'rgba(40,44,52,.35)';
      c.fillRect(x, 0, 30, h);
      c.fillStyle = 'rgba(190,190,180,.12)';
      c.fillRect(x + 44, 0, 2, h);
    }
    const image = c.getImageData(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const stain = 0.72 + fbm(x * 0.012, y * 0.007) * 0.55 - Math.pow(fbm(x * 0.02 + 40, y * 0.006), 3) * 0.8;
        const i = (y * w + x) * 4;
        for (let k = 0; k < 3; k++) image.data[i + k] *= stain;
      }
    }
    c.putImageData(image, 0, 0);
  }, { repeat });
}

export function weave() {
  return canvas(256, 256, (c, w, h) => {
    const image = c.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n = 128 + (Math.sin(x * 1.57) + Math.sin(y * 1.57)) * 22 + (fbm(x * 0.3, y * 0.3) - 0.5) * 90;
        image.data.set([n, n, n, 255], (y * w + x) * 4);
      }
    }
    c.putImageData(image, 0, 0);
  }, { repeat: [8, 8], srgb: false });
}

/** What is left of the hallway once the door opens. */
export function hallway() {
  return canvas(256, 512, (c, w, h) => {
    const glow = c.createRadialGradient(w * 0.55, h * 0.3, 8, w * 0.55, h * 0.42, h * 0.62);
    glow.addColorStop(0, '#e8c793');
    glow.addColorStop(0.4, '#8a6438');
    glow.addColorStop(1, '#1b1008');
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(20,12,6,.55)';
    c.fillRect(0, h * 0.82, w, h * 0.18);
    for (let x = 0; x < w; x += 32) {
      c.fillStyle = 'rgba(20,10,4,.14)';
      c.fillRect(x, 0, 14, h * 0.82);
    }
  });
}

export function nightSky() {
  return canvas(256, 256, (c, w, h) => {
    const sky = c.createRadialGradient(w * 0.4, h * 0.25, 6, w * 0.4, h * 0.3, w * 0.8);
    sky.addColorStop(0, '#d5e4ff');
    sky.addColorStop(0.12, '#7f9fdc');
    sky.addColorStop(0.5, '#23365f');
    sky.addColorStop(1, '#0a1122');
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    // Bare branches outside.
    const random = seeded(12);
    c.strokeStyle = '#04070d';
    const branch = (x, y, a, len, width) => {
      if (len < 8) return;
      const x2 = x + Math.cos(a) * len;
      const y2 = y + Math.sin(a) * len;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x2, y2);
      c.stroke();
      for (let i = 0; i < 2 + random(); i++) branch(x2, y2, a + (random() - 0.5) * 1.5, len * (0.6 + random() * 0.2), width * 0.65);
    };
    branch(w * 0.9, h, -2.0, 80, 9);
  });
}
