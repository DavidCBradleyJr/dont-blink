import { BLINK, CALIBRATION } from '../config.js';
import { baselineFrom, normalizeClosure } from './blinkDetector.js';

const asset = (path) => new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href;

/** An error whose message is written for the player. */
export class TrackerError extends Error {}

/** Webcam eyelid tracking. Every frame stays in this browser tab. */
export class FaceTracker {
  constructor(video) {
    this.video = video;
    this.landmarker = null;
    this.stream = null;
    this.baseline = 0.1;
    /** Latest reading. `closure` is 0..1 after calibration. */
    this.raw = 0;
    this.closure = 0;
    this.look = { x: 0, y: 0 };
    this.hasFace = false;
    this.lastFaceAt = 0;
    this.lastVideoTime = -1;
    this.neutral = { x: 0, y: 0 };
    this.onEnded = null;
  }

  get ready() {
    return Boolean(this.landmarker && this.stream?.active);
  }

  async start() {
    if (this.ready) return;
    // Ask for the camera first: it needs the click that called us.
    await this.#openCamera();
    try {
      await this.#loadModel();
    } catch (error) {
      this.stop();
      console.error(error);
      throw new TrackerError('The eye tracker could not load in this browser. You can still play with the spacebar.');
    }
  }

  async #openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new TrackerError('The camera only works on https or localhost. You can still play with the spacebar.');
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
      });
    } catch (error) {
      const messages = {
        NotAllowedError: 'Camera access is blocked. Allow it in the address bar and try again, or use the spacebar.',
        NotFoundError: 'No camera was found. Plug one in and try again, or use the spacebar.',
        NotReadableError: 'Another app is using the camera. Close it and try again, or use the spacebar.',
      };
      throw new TrackerError(messages[error.name] ?? 'The camera would not start. You can still play with the spacebar.');
    }
    this.stream.getVideoTracks()[0].addEventListener('ended', () => {
      this.hasFace = false;
      this.onEnded?.();
    });
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  async #loadModel() {
    if (this.landmarker) return;
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(asset('mediapipe/wasm'));
    const create = (delegate) =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: asset('mediapipe/face_landmarker.task'), delegate },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: true,
      });
    try {
      this.landmarker = await create('GPU');
    } catch {
      this.landmarker = await create('CPU');
    }
  }

  /** Reads the newest webcam frame. Returns true when there was a new one. */
  sample(now) {
    const { video } = this;
    if (!this.ready || video.readyState < 2 || video.currentTime === this.lastVideoTime) return false;
    this.lastVideoTime = video.currentTime;

    const result = this.landmarker.detectForVideo(video, now);
    const shapes = result.faceBlendshapes?.[0]?.categories;
    this.hasFace = Boolean(shapes);
    if (!shapes) return true;

    this.lastFaceAt = now;
    let left = 0;
    let right = 0;
    for (const { categoryName, score } of shapes) {
      if (categoryName === 'eyeBlinkLeft') left = score;
      else if (categoryName === 'eyeBlinkRight') right = score;
    }
    // The mean ignores a wink or a noisy eye, and only a real blink closes both.
    this.raw = (left + right) / 2;
    this.closure = normalizeClosure(this.raw, this.baseline, BLINK.closedScore);

    // Nose tip against the outer eye corners gives a cheap head direction.
    const points = result.faceLandmarks[0];
    const [nose, a, b] = [points[1], points[33], points[263]];
    const width = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    this.head = { x: (nose.x - (a.x + b.x) / 2) / width, y: (nose.y - (a.y + b.y) / 2) / width };
    this.look.x = -(this.head.x - this.neutral.x);
    this.look.y = this.head.y - this.neutral.y;
    return true;
  }

  /** Learns this player's open eyes over two seconds of frames that contain a face. */
  async calibrate({ onProgress, isPaused = () => false, isCurrent = () => true } = {}) {
    const scores = [];
    const heads = [];
    let seen = 0;
    let waited = 0;
    let last = performance.now();

    while (seen < CALIBRATION.durationMs) {
      await new Promise(requestAnimationFrame);
      if (!isCurrent()) return;
      const now = performance.now();
      const elapsed = Math.min(100, now - last);
      last = now;
      if (isPaused()) continue;
      waited += elapsed;
      if (this.sample(now) && this.hasFace) {
        scores.push(this.raw);
        heads.push(this.head);
      }
      if (this.hasFace) seen += elapsed;
      onProgress?.({ progress: Math.min(1, seen / CALIBRATION.durationMs), hasFace: this.hasFace });
      if (waited > CALIBRATION.timeoutMs) {
        throw new TrackerError('I can’t find your face. Turn on a light or face the camera, then try again.');
      }
    }

    const baseline = baselineFrom(scores);
    if (baseline > CALIBRATION.maxBaseline) {
      throw new TrackerError('Your eyes looked closed. Raise the camera to eye level or reduce glare on glasses, then try again.');
    }
    this.baseline = baseline;
    this.neutral = { x: baselineFrom(heads.map((h) => h.x)), y: baselineFrom(heads.map((h) => h.y)) };
  }

  stop() {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.hasFace = false;
  }
}
