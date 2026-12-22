import { PHOTO } from '../config.js';

const asset = (path) => new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href;
const canvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true });
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/**
 * A webcam still of the player, with the Lidless standing behind them. The picture is only
 * ever held in memory, and `clear` drops it.
 */
export class Portrait {
  constructor() {
    this.shot = null;
    this.segmenter = null;
    this.behind = null;
  }

  /** Loads what it needs ahead of time. The game plays the same without it. */
  async load() {
    if (this.segmenter) return;
    try {
      const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
      const behind = new Image();
      behind.src = asset('images/behind.webp');
      await behind.decode();
      const fileset = await FilesetResolver.forVisionTasks(asset('mediapipe/wasm'));
      this.segmenter = await ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: asset('mediapipe/selfie_segmenter.tflite'), delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
      this.behind = behind;
    } catch (error) {
      console.warn('The game over picture is unavailable.', error);
    }
  }

  /**
   * Keeps the current webcam frame, flipped like a mirror.
   * @param {HTMLVideoElement} video
   * @param {{x: number, y: number, width: number, height: number}} face as fractions of the unflipped frame
   */
  capture(video, face) {
    if (!this.segmenter || !video.videoWidth) return;
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    const [w, h] = [Math.round(video.videoWidth * scale), Math.round(video.videoHeight * scale)];
    const c = canvas(w, h);
    c.translate(w, 0);
    c.scale(-1, 1);
    c.drawImage(video, 0, 0, w, h);
    this.shot = { frame: c, face: { x: (1 - face.x - face.width) * w, y: face.y * h, width: face.width * w, height: face.height * h } };
  }

  clear() {
    this.shot = null;
  }

  /** @returns {HTMLCanvasElement|null} the finished picture, or null if there is none to show */
  develop() {
    const { shot } = this;
    this.shot = null;
    if (!shot) return null;
    try {
      return this.#compose(shot);
    } catch (error) {
      console.warn('The game over picture could not be made.', error);
      return null;
    }
  }

  #compose({ frame, face }) {
    const { width: w, height: h } = frame.canvas;
    const result = this.segmenter.segment(frame.canvas);
    const mask = result.confidenceMasks[0];
    const person = mask.getAsFloat32Array().slice();
    const [mw, mh] = [mask.width, mask.height];
    result.close();
    const isPerson = (x, y) => person[Math.min(mh - 1, Math.floor((y / h) * mh)) * mw + Math.min(mw - 1, Math.floor((x / w) * mw))];

    const her = this.#stand(w, h, face, isPerson);
    const picture = frame.getImageData(0, 0, w, h);
    const { data } = picture;
    // Expose for the player's own face, so a dim room and a bright one end up alike.
    let sum = 0;
    let count = 0;
    for (let y = Math.max(0, face.y | 0); y < Math.min(h, face.y + face.height); y += 3) {
      for (let x = Math.max(0, face.x | 0); x < Math.min(w, face.x + face.width); x += 3) {
        const i = (y * w + x) * 4;
        sum += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
        count++;
      }
    }
    const gain = clamp(PHOTO.exposure * 255 / Math.max(1, sum / Math.max(1, count)), 0.2, 6);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const front = isPerson(x, y);
        const light = gain * (PHOTO.room + (1 - PHOTO.room) * front);
        const edge = 1 - 0.75 * Math.min(1, ((x / w - 0.5) ** 2 + (y / h - 0.5) ** 2) * 2.2);
        const grain = (Math.random() - 0.5) * 16;
        const luma = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
        const a = (her[i + 3] / 255) * (1 - front);
        for (let k = 0; k < 3; k++) {
          const own = (luma + (data[i + k] - luma) * 0.35) * light * [0.92, 0.98, 1.08][k];
          data[i + k] = (own * (1 - a) + her[i + k] * PHOTO.her * a) * edge + grain;
        }
      }
    }
    frame.setTransform(1, 0, 0, 1, 0, 0);
    frame.putImageData(picture, 0, 0);
    return frame.canvas;
  }

  /** Draws her beside the player's head, on whichever side has more of the room showing. */
  #stand(w, h, face, isPerson) {
    const middle = face.x + face.width / 2;
    // A little smaller than the player, because she is further back.
    const size = (face.height * 0.92) / PHOTO.face.height;
    const spot = (side) => clamp(middle + side * face.width * 1.15, w * 0.1, w * 0.9);
    const eyes = Math.max(face.y + face.height * 0.22, h * 0.14);
    const room = (side) => {
      let clear = 0;
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
        const at = [spot(side) + (x / 9) * face.width, eyes + (y / 9) * face.height];
        if (at[0] >= 0 && at[0] < w && at[1] >= 0 && at[1] < h) clear += 1 - isPerson(...at);
      }
      return clear;
    };
    const side = room(1) >= room(-1) ? 1 : -1;
    const c = canvas(w, h);
    const width = size * (this.behind.width / this.behind.height);
    // Leaning in toward them.
    c.translate(spot(side), eyes);
    c.rotate(side * -0.13);
    c.scale(-side, 1);
    c.drawImage(this.behind, -PHOTO.face.x * width, -PHOTO.face.y * size, width, size);
    return c.getImageData(0, 0, w, h).data;
  }
}
