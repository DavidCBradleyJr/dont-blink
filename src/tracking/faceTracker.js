import { BLINK, CALIBRATION } from '../config.js';
import { baselineFrom, normalizeClosure } from './blinkDetector.js';

const asset = (path) => new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href;

const isTouch = matchMedia('(pointer: coarse)').matches;
const INSTEAD = isTouch ? 'You can still play by touch.' : 'You can still play with the spacebar.';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** An error whose message is written for the player. Its `cause` is shown in small print. */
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
    /** Called with a TrackerError if tracking breaks down for good. */
    this.onFailed = null;
    this.failure = null;
    this.delegate = null;
    this.lastTimestamp = 0;
    video.muted = true;
    video.playsInline = true;
  }

  get ready() {
    return Boolean(this.landmarker && this.stream?.active);
  }

  async start() {
    this.failure = null;
    if (this.ready) return;
    // Playing inside the tap marks this video as allowed to play. Phones can otherwise
    // refuse later, once the permission prompt has used the tap up.
    this.video.play().catch(() => {});
    await this.#openCamera();
    try {
      await this.#loadModel();
    } catch (error) {
      this.stop();
      console.error(error);
      throw new TrackerError(`The eye tracker could not load in this browser. ${INSTEAD}`, { cause: error });
    }
  }

  async #openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new TrackerError(`This browser gives no camera access. Try opening the page in Safari or Chrome. ${INSTEAD}`);
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
      });
    } catch (error) {
      const messages = {
        NotAllowedError: `Camera access is blocked. Allow it in your browser’s settings for this site and try again. ${INSTEAD}`,
        NotFoundError: `No camera was found. ${INSTEAD}`,
        NotReadableError: `Another app is using the camera. Close it and try again. ${INSTEAD}`,
      };
      throw new TrackerError(messages[error.name] ?? `The camera would not start. ${INSTEAD}`, { cause: error });
    }
    this.stream.getVideoTracks()[0].addEventListener('ended', () => {
      this.hasFace = false;
      this.onEnded?.();
    });
    this.video.srcObject = this.stream;
    await this.#playVideo();
  }

  async #playVideo() {
    try {
      await this.video.play();
    } catch {
      // Phones can abort the first play() while the stream is still settling.
      await wait(400);
      try {
        await this.video.play();
      } catch (error) {
        if (this.video.readyState >= 2 && !this.video.paused) return;
        this.stop();
        throw new TrackerError(`The camera opened, but its picture would not play. Try again. ${INSTEAD}`, { cause: error });
      }
    }
  }

  async #loadModel(delegates = ['GPU', 'CPU']) {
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
    for (const [i, delegate] of delegates.entries()) {
      try {
        this.landmarker = await create(delegate);
        this.delegate = delegate;
        return;
      } catch (error) {
        if (i === delegates.length - 1) throw error;
      }
    }
  }

  /**
   * Some phones load the graphics-chip version, then fail or see nothing once frames
   * arrive. Switches to the processor version, and gives up only if that fails too.
   */
  async #fallBack(error) {
    const wasGpu = this.delegate === 'GPU';
    try {
      this.landmarker?.close();
    } catch {
      // Already broken.
    }
    this.landmarker = null;
    this.hasFace = false;
    if (wasGpu) {
      console.warn('Face tracking on the GPU did not work, switching to the CPU.', error);
      this.switching = true;
      try {
        await this.#loadModel(['CPU']);
        return;
      } catch (cpuError) {
        error = cpuError;
      } finally {
        this.switching = false;
      }
    }
    console.error(error);
    this.failure = new TrackerError(`The eye tracker stopped working in this browser. ${INSTEAD}`, { cause: error });
    this.onFailed?.(this.failure);
  }

  /** Reads the newest webcam frame. Returns true when there was a new one. */
  sample(now) {
    const { video } = this;
    // Being mid-switch is our problem, so it must not read as the player looking away.
    if (this.switching) this.lastFaceAt = now;
    if (!this.ready || video.readyState < 2 || !video.videoWidth || video.currentTime === this.lastVideoTime) return false;
    this.lastVideoTime = video.currentTime;

    // MediaPipe rejects a timestamp that does not increase, and frame times can lag the clock.
    this.lastTimestamp = Math.max(this.lastTimestamp + 1, now);
    let result;
    try {
      result = this.landmarker.detectForVideo(video, this.lastTimestamp);
    } catch (error) {
      this.#fallBack(error);
      return false;
    }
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
      if (this.failure) throw this.failure;
      if (isPaused() || this.switching) continue;
      waited += elapsed;
      if (this.sample(now) && this.hasFace) {
        scores.push(this.raw);
        heads.push(this.head);
      }
      if (this.hasFace) seen += elapsed;
      if (!scores.length && this.delegate === 'GPU' && waited > CALIBRATION.gpuPatienceMs) {
        this.#fallBack(new Error('No face found on the GPU'));
        waited = 0;
      }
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
