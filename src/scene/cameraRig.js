import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

const damp = MathUtils.damp;
const UP = new Vector3(0, 1, 0);

/** The player's head: propped on a pillow, breathing, able to glance around a little. */
export class CameraRig {
  constructor() {
    this.camera = new PerspectiveCamera(62, 1, 0.04, 30);
    this.camera.rotation.order = 'YXZ';
    this.fov = this.camera.fov;
    this.home = new Vector3(0, 1.28, 0.12);
    /** 0 on a wide screen, 1 on an upright phone. */
    this.upright = 0;
    this.target = { x: 0, y: 0 };
    this.head = { x: 0, y: 0 };
    this.time = 0;
    /** The player's Body in the get-up game. Null while they only lie there. */
    this.body = null;
    this.reset();
  }

  /** Where the player's eyes are, before breathing and shaking. */
  get eye() {
    return this.body ?? this.home;
  }

  reset() {
    this.look = { x: 0, y: 0 };
    this.bias = { yaw: 0, pitch: 0 };
    this.biasNow = { yaw: 0, pitch: 0 };
    this.shake = 0;
    /** 0..1, how far the lens has closed in on the room. */
    this.push = 0;
    /** Set by a jumpscare: { offset, yaw, pitch, roll } added on top of the resting pose. */
    this.override = null;
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    // Hold the side walls and the clock in frame on narrow windows.
    const vertical = 2 * Math.atan(Math.tan(MathUtils.degToRad(88) / 2) / aspect);
    this.fov = MathUtils.clamp(MathUtils.radToDeg(vertical), 58, 104);
    // An upright phone still can't fit both walls, so the player sits further back
    // and turns further toward whatever is happening.
    this.upright = MathUtils.clamp((1.3 - aspect) / 0.7, 0, 1);
    this.home.z = MathUtils.lerp(0.12, 0.5, this.upright);
    this.#lens();
  }

  #lens() {
    this.camera.fov = this.fov * (1 - this.push);
    this.camera.updateProjectionMatrix();
  }

  /** @param {number} x @param {number} y both -1..1 */
  pointer(x, y) {
    this.target.x = x;
    this.target.y = y;
  }

  /** @param {number} stage deeper stages mean faster, shallower breathing */
  update(dt, stage) {
    this.time += dt * (1 + stage * 0.16);
    const { camera, look, bias, biasNow, time } = this;
    look.x = damp(look.x, this.target.x + this.head.x, 4, dt);
    look.y = damp(look.y, this.target.y + this.head.y, 4, dt);
    biasNow.yaw = damp(biasNow.yaw, bias.yaw * (1 + this.upright * 1.5), 2.2, dt);
    biasNow.pitch = damp(biasNow.pitch, bias.pitch, 2.2, dt);

    const breath = Math.sin(time * 1.45);
    const o = this.override;
    camera.position.copy(this.eye);
    camera.position.y += breath * 0.0075;
    camera.position.x += Math.sin(time * 0.4) * 0.004;
    const calm = o ? 0.15 : 1;
    let yaw = (-MathUtils.clamp(look.x, -1.2, 1.2) * 0.17 + biasNow.yaw + Math.sin(time * 0.23) * 0.008) * calm;
    let pitch = -0.17 + (-MathUtils.clamp(look.y, -1.2, 1.2) * 0.09 + biasNow.pitch + breath * 0.005) * calm;
    let roll = Math.sin(time * 0.31) * 0.006;
    if (this.body) {
      const { walked, moving } = this.body;
      const stride = (walked / 0.68) * Math.PI;
      yaw = this.body.yaw;
      pitch = this.body.pitch + breath * 0.005;
      roll += Math.sin(stride) * 0.006 * moving;
      camera.position.y -= Math.abs(Math.cos(stride)) * 0.028 * moving;
    }
    if (o) {
      camera.position.add(this.body ? o.offset.clone().applyAxisAngle(UP, yaw) : o.offset);
      yaw += o.yaw;
      pitch += o.pitch;
      roll += o.roll;
    }
    if (this.shake > 0.0001) {
      const s = this.shake;
      const t = this.time * 38;
      yaw += (Math.sin(t * 1.1) + Math.sin(t * 2.3 + 1)) * 0.028 * s;
      pitch += (Math.sin(t * 1.4 + 2) + Math.sin(t * 2.9)) * 0.024 * s;
      roll += Math.sin(t * 1.7 + 4) * 0.05 * s;
      camera.position.x += Math.sin(t * 2.1) * 0.008 * s;
      camera.position.y += Math.sin(t * 1.9 + 3) * 0.008 * s;
      this.shake = damp(this.shake, 0, 2.6, dt);
    }
    this.#lens();
    camera.rotation.set(pitch, yaw, roll);
    camera.updateMatrixWorld();
  }
}
