import { CALIBRATION, LESSON, LIGHT } from '../config.js';
import { BlinkLesson, baselineFrom, closedScoreAt, normalizeClosure, readEyes } from './blinkDetector.js';

const asset = (path) => new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href;

const isTouch = matchMedia('(pointer: coarse)').matches;
const INSTEAD = isTouch ? 'You can still play by touch.' : 'You can still play with the spacebar.';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Trusting both eyes the same ignores a wink or a noisy eye, since only a real blink closes both. */
const BOTH_EYES = { left: 0.5, right: 0.5 };

const canvas = (width, height, options) => Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', options);

/** An error whose message is written for the player. Its `cause` is shown in small print. */
export class TrackerError extends Error {}

/** Webcam eyelid tracking. Every frame stays in this browser tab. */
export class FaceTracker {
  constructor(video) {
    this.video = video;
    this.landmarker = null;
    this.stream = null;
    this.baseline = 0.1;
    /** Learned from the player's own blinks: how far to trust each eye, and { score, brightness } when shut. */
    this.weights = BOTH_EYES;
    this.shut = null;
    this.eyes = { left: 0, right: 0 };
    /** Latest reading. `closure` is 0..1 after calibration. */
    this.raw = 0;
    this.closure = 0;
    this.look = { x: 0, y: 0 };
    this.hasFace = false;
    this.lastFaceAt = 0;
    this.lastVideoTime = -1;
    this.neutral = { x: 0, y: 0 };
    /** Where the face is, as fractions of the picture: { x, y, width, height }. */
    this.box = null;
    this.onEnded = null;
    /** Called with a TrackerError if tracking breaks down for good. */
    this.onFailed = null;
    this.failure = null;
    this.delegate = null;
    this.lastTimestamp = 0;
    /** Average brightness of the picture, 0..1, and how far it is being lifted. */
    this.brightness = 0.5;
    this.gain = 1;
    this.lastMeteredAt = -Infinity;
    this.meter = canvas(32, 24, { willReadFrequently: true });
    this.lifted = canvas(640, 480);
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
      // 30 fps on purpose: asking for 60 halves the light each frame gets, and this game is played in the dark.
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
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
        // Below the 0.5 defaults, to hold on to a dim or grainy face.
        minFaceDetectionConfidence: 0.3,
        minFacePresenceConfidence: 0.3,
        minTrackingConfidence: 0.3,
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

  get tooDark() {
    return this.brightness < LIGHT.tooDark;
  }

  /** The current picture, brightened first if the room is dim. */
  #frame(now) {
    const { video, meter, lifted } = this;
    if (now - this.lastMeteredAt > 400) {
      this.lastMeteredAt = now;
      // The middle of the picture, where the face should be.
      const [w, h] = [video.videoWidth, video.videoHeight];
      meter.drawImage(video, w * 0.2, h * 0.15, w * 0.6, h * 0.7, 0, 0, 32, 24);
      const { data } = meter.getImageData(0, 0, 32, 24);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
      this.brightness = sum / (32 * 24 * 255);
      const wanted = Math.min(LIGHT.maxGain, Math.max(1, LIGHT.target / Math.max(0.01, this.brightness)));
      this.gain += (wanted - this.gain) * 0.5;
      video.style.filter = this.gain > 1.2 ? `brightness(${this.gain.toFixed(2)})` : '';
    }
    if (this.gain <= 1.2) return video;

    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.round(video.videoWidth * scale);
    const height = Math.round(video.videoHeight * scale);
    if (lifted.canvas.width !== width || lifted.canvas.height !== height) Object.assign(lifted.canvas, { width, height });
    // Adding the picture to itself multiplies it, and works where canvas filters don't.
    lifted.globalCompositeOperation = 'copy';
    lifted.globalAlpha = 1;
    lifted.drawImage(video, 0, 0, width, height);
    lifted.globalCompositeOperation = 'lighter';
    for (let left = this.gain - 1; left > 0.05; left -= 1) {
      lifted.globalAlpha = Math.min(1, left);
      lifted.drawImage(video, 0, 0, width, height);
    }
    return lifted.canvas;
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
      result = this.landmarker.detectForVideo(this.#frame(now), this.lastTimestamp);
    } catch (error) {
      this.#fallBack(error);
      return false;
    }
    const shapes = result.faceBlendshapes?.[0]?.categories;
    this.hasFace = Boolean(shapes) && this.brightness >= LIGHT.blind;
    if (!this.hasFace) return true;

    this.lastFaceAt = now;
    let left = 0;
    let right = 0;
    for (const { categoryName, score } of shapes) {
      if (categoryName === 'eyeBlinkLeft') left = score;
      else if (categoryName === 'eyeBlinkRight') right = score;
    }
    this.eyes = { left, right };
    this.raw = readEyes(this.eyes, this.weights);
    this.closure = this.#closure();

    // Nose tip against the outer eye corners gives a cheap head direction.
    const points = result.faceLandmarks[0];
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    const [edge, top] = [Math.min(...xs), Math.min(...ys)];
    this.box = { x: edge, y: top, width: Math.max(...xs) - edge, height: Math.max(...ys) - top };
    const [nose, a, b] = [points[1], points[33], points[263]];
    const width = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    this.head = { x: (nose.x - (a.x + b.x) / 2) / width, y: (nose.y - (a.y + b.y) / 2) / width };
    this.look.x = -(this.head.x - this.neutral.x);
    this.look.y = this.head.y - this.neutral.y;
    return true;
  }

  #closure() {
    const usual = closedScoreAt(this.brightness);
    if (!this.shut) return normalizeClosure(this.raw, this.baseline, usual);
    // Follows the light from where it was learned. Never stricter than the standard scale.
    const blink = this.shut.score * (usual / closedScoreAt(this.shut.brightness));
    const learned = this.baseline + (blink - this.baseline) / LESSON.blinkReads;
    return normalizeClosure(this.raw, this.baseline, Math.min(usual, learned), LESSON.minRise);
  }

  /** Learns this player's open eyes over two seconds of frames that contain a face, then their blink. */
  async calibrate(options = {}) {
    this.weights = BOTH_EYES;
    this.shut = null;
    const open = await this.#learnOpen(options);
    if (open) await this.#learnBlink(open, options);
  }

  /** Returns each eye's open score, or nothing if the player left. */
  async #learnOpen({ onProgress, isPaused = () => false, isCurrent = () => true }) {
    const scores = [];
    const eyes = [];
    const heads = [];
    let seen = 0;
    let waited = 0;
    let faceAt = -Infinity;
    let frames = 0;
    let total = 0;
    const report = () => ({
      name: 'Details',
      message: `${this.delegate} tracker, face in ${scores.length} of ${frames} frames, ${Math.round((frames / Math.max(1, total)) * 1000)} fps, brightness ${this.brightness.toFixed(2)}, picture ${this.video.videoWidth}×${this.video.videoHeight}`,
    });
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
      total += elapsed;
      if (this.sample(now)) {
        frames++;
        if (this.hasFace) {
          scores.push(this.raw);
          eyes.push(this.eyes);
          heads.push(this.head);
        }
      }
      if (this.hasFace) {
        seen += elapsed;
        faceAt = now;
      }
      if (seen < waited * 0.3 && this.delegate === 'GPU' && waited > CALIBRATION.gpuPatienceMs) {
        this.#fallBack(new Error('The GPU tracker hardly saw a face'));
        waited = 0;
      }
      onProgress?.({ progress: Math.min(1, seen / CALIBRATION.durationMs), hasFace: now - faceAt < 350, tooDark: this.tooDark });
      if (waited > CALIBRATION.timeoutMs) {
        throw new TrackerError(
          this.tooDark
            ? 'It’s too dark to see your face. Turn on a light, then try again.'
            : 'I can’t find your face. Hold the camera at eye level, about an arm’s length away, then try again.',
          { cause: report() },
        );
      }
    }

    const baseline = baselineFrom(scores);
    if (baseline > CALIBRATION.maxBaseline) {
      throw new TrackerError('Your eyes looked closed. Raise the camera to eye level or reduce glare on glasses, then try again.', { cause: report() });
    }
    this.baseline = baseline;
    this.neutral = { x: baselineFrom(heads.map((h) => h.x)), y: baselineFrom(heads.map((h) => h.y)) };
    return { left: baselineFrom(eyes.map((e) => e.left)), right: baselineFrom(eyes.map((e) => e.right)) };
  }

  /** Asks for a couple of blinks. If none can be seen, the standard scale stays in use. */
  async #learnBlink(open, { onProgress, isPaused = () => false, isCurrent = () => true }) {
    const lesson = new BlinkLesson(open);
    let waited = 0;
    let last = performance.now();
    let faceAt = last;
    while (!lesson.done && waited < LESSON.timeoutMs) {
      await new Promise(requestAnimationFrame);
      if (!isCurrent()) return;
      const now = performance.now();
      const elapsed = Math.min(100, now - last);
      last = now;
      if (this.failure) throw this.failure;
      if (isPaused() || this.switching) {
        lesson.interrupt();
        continue;
      }
      waited += elapsed;
      if (this.sample(now)) {
        if (this.hasFace) lesson.add(this.eyes, now);
        else lesson.interrupt();
      }
      if (this.hasFace) faceAt = now;
      onProgress?.({
        progress: lesson.peaks.length / LESSON.blinks,
        blinks: lesson.peaks.length,
        struggling: !lesson.peaks.length && waited > LESSON.hintMs,
        hasFace: now - faceAt < 350,
        tooDark: this.tooDark,
      });
    }
    if (!lesson.done) return;
    const { weights, open: baseline, shut } = lesson.result;
    this.weights = weights;
    this.baseline = baseline;
    this.shut = { score: shut, brightness: this.brightness };
  }

  stop() {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.hasFace = false;
  }
}
