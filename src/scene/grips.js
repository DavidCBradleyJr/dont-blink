import { MathUtils, Vector3 } from 'three';
import { CLOSET, DOOR, ROOM, SWING, WINDOW } from './layout.js';

const { lerp, smoothstep } = MathUtils;
const UP = new Vector3(0, 1, 0);
const v = (x, y, z) => new Vector3(x, y, z);
/** The finger joints: wrapped round the edge of a door, laid flat against it, and hooked under a sash. */
const WRAPPED = [1.3, 1.4, 0.3];
const FLAT = [0, -0.05, 0];
const HOOKED = [0.05, 1.45, 0.3];

/**
 * A swinging leaf seen from behind. `along` runs from the hinge to the free edge and `into` points into the room.
 * One hand comes round the edge as soon as there is room for it, and the other pushes flat on the back.
 * `letGo`, 0..1, is for a leaf that has swung out of arm's reach: that hand moves to the back of it too.
 */
function leaf({ hinge, along, into, width, thickness, flatAt, letGo = 0 }, open) {
  const point = (from, y, depth) => hinge.clone().addScaledVector(along, from).addScaledVector(into, depth).setY(y);
  // The gap is too narrow for a hand before this. Out past the edge first, and only then do the fingers close, or they would close through the wood.
  const out = smoothstep(open, 0.16, 0.22) * (1 - letGo);
  const round = smoothstep(open, 0.2, 0.27) * (1 - letGo);
  // Lifted clear of the wood on its way across.
  const lift = Math.sin(letGo * Math.PI) * 0.13;
  const curl = WRAPPED.map((bend, i) => lerp(FLAT[i], bend, round));
  return {
    right: { knuckles: point(lerp(width - 0.12, flatAt + 0.34, letGo) + out * 0.145, 1.45, lerp(-thickness - 0.085, -thickness + 0.004, out) - lift), fingers: along.clone().lerp(UP, letGo).normalize(), palm: into, elbow: v(0, -1, 0).addScaledVector(into, -0.5), curl },
    left: { knuckles: point(flatAt, 1.32, -thickness - 0.065), fingers: UP, palm: into, elbow: v(0, -1, 0).addScaledVector(along, -0.6), curl: FLAT },
  };
}

/**
 * How the figure pushes on each way in. `open` is how far it has got, 0..1, `swing` is how far the thing has
 * really moved, and `heave`, 0..1, is how hard it is throwing itself at it right now.
 * @type {Record<string, (open: number, swing: number, heave: number) => { face: number[], yaw: number, hands: { left: object, right: object } }>}
 */
export const GRIPS = {
  door(open, swing, heave) {
    const turn = swing * SWING.door;
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    const back = 1 - smoothstep(open, 0.25, 0.75);
    return {
      face: [0.6 + back * 0.12, 1.62, -4.14 - back * 0.34 + heave * 0.04],
      yaw: 0,
      hands: leaf({ hinge: v(DOOR.right, 0, ROOM.front), along: v(-cos, 0, sin), into: v(sin, 0, cos), width: DOOR.right - DOOR.left, thickness: 0.045, flatAt: 0.45 }, open),
    };
  },
  closet(open, swing, heave) {
    const turn = swing * SWING.closet;
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    return {
      face: [-ROOM.x - 0.27 + smoothstep(open, 0.15, 1) * 0.42 + heave * 0.04, 1.6, CLOSET.near - 0.36],
      yaw: Math.PI / 2,
      hands: leaf({ hinge: v(-ROOM.x + 0.01, 0, CLOSET.far), along: v(sin, 0, cos), into: v(cos, 0, -sin), width: CLOSET.near - CLOSET.far, thickness: 0.035, flatAt: 0.72, letGo: smoothstep(open, 0.3, 0.48) }, open),
    };
  },
  window(open, swing, heave) {
    const rail = WINDOW.bottom + swing * 0.58;
    const back = 1 - smoothstep(open, 0.2, 0.8);
    const middle = (WINDOW.near + WINDOW.far) / 2;
    const hand = (side) => ({ knuckles: v(ROOM.x + 0.055, rail - 0.02, middle + side * 0.23), fingers: v(-1, 0, 0), palm: UP, elbow: v(0.3, -1, side * 0.5), curl: HOOKED });
    return {
      face: [ROOM.x + 0.24 + back * 0.16, 1.32 - back * 0.25 + heave * 0.03, middle],
      yaw: -Math.PI / 2,
      hands: { left: hand(1), right: hand(-1) },
    };
  },
};
