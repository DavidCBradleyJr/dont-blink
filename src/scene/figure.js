import {
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { fbm, seeded } from './noise.js';
import { carve, ellipsoid, limb, meshSdf, smin, sphere } from './sdf.js';

/**
 * The fallback intruder: a tall, starved figure in a filthy nightgown, sculpted
 * from distance fields so it reads as one body, not a stack of primitives.
 * All poses stand on y = 0 and face +Z, like the .glb files that can replace them.
 */

const skin = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
const cloth = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
const hairMaterial = new MeshStandardMaterial({ color: 0x050506, roughness: 0.5, side: DoubleSide });
const eyeMaterial = new MeshStandardMaterial({ color: 0x030303, roughness: 0.08 });
const glintMaterial = new MeshBasicMaterial({ color: new Color(1.5, 1.55, 1.6) });
const toothMaterial = new MeshStandardMaterial({ color: 0x8d8468, roughness: 0.45 });

const skinTone = (x, y, z, dark = 0) => {
  const blotch = fbm(x * 26 + 7, y * 26, z * 26);
  const vein = Math.pow(1 - Math.abs(fbm(x * 14, y * 9 + 3, z * 14) * 2 - 1), 9);
  const v = (0.5 + blotch * 0.42) * (1 - vein * 0.4) * (1 - dark);
  return [v * 0.86, v * 0.85, v * 0.78];
};

const shadeNear = (x, y, z, c, radius) => {
  const d = Math.hypot(x - c[0], y - c[1], z - c[2]);
  return Math.max(0, 1 - d / radius);
};

function headGeometry(open) {
  const jawY = -0.075 - open * 0.045;
  const mouth = [0, -0.066 - open * 0.03, 0.082];
  const mouthR = [0.021 + open * 0.013, 0.004 + open * 0.052, 0.045];
  const sdf = (px, y, z) => {
    const x = Math.abs(px);
    let d = ellipsoid(x, y, z, [0, 0.04, -0.012], [0.076, 0.098, 0.096]);
    d = smin(d, ellipsoid(x, y, z, [0, -0.02, 0.028], [0.058, 0.075, 0.062]), 0.03);
    d = smin(d, ellipsoid(x, y, z, [0, jawY, 0.036], [0.038, 0.036, 0.046]), 0.045);
    d = smin(d, limb(x, y, z, [0.062, -0.005, 0.02], [0.034, jawY, 0.05], 0.011, 0.012), 0.03);
    d = smin(d, sphere(x, y, z, [0.047, -0.008, 0.062], 0.017), 0.022);
    d = smin(d, limb(x, y, z, [0, 0.042, 0.083], [0.045, 0.04, 0.062], 0.012, 0.01), 0.018);
    d = carve(d, ellipsoid(x, y, z, [0.062, -0.05, 0.07], [0.02, 0.034, 0.03]), 0.03);
    d = carve(d, ellipsoid(x, y, z, [0.031, 0.012, 0.092], [0.021, 0.019, 0.034]), 0.014);
    d = smin(d, limb(x, y, z, [0, 0.028, 0.085], [0, -0.018, 0.103], 0.007, 0.009), 0.012);
    d = smin(d, sphere(x, y, z, [0.008, -0.021, 0.096], 0.007), 0.008);
    d = smin(d, limb(x, y, z, [0, -0.06, -0.035], [0, -0.24, -0.06], 0.043, 0.046), 0.03);
    d = smin(d, limb(x, y, z, [0.045, -0.07, -0.02], [0.016, -0.22, -0.012], 0.009, 0.01), 0.02);
    return carve(d, ellipsoid(x, y, z, mouth, mouthR), 0.01);
  };
  return meshSdf(sdf, {
    min: [-0.1, -0.26, -0.13],
    max: [0.1, 0.15, 0.13],
    cell: 0.0046,
    color(px, y, z) {
      const x = Math.abs(px);
      const socket = Math.min(1, shadeNear(x, y, z, [0.031, 0.01, 0.07], 0.042) * 2.1);
      const lips = z > 0.03 ? Math.max(0, 1 - Math.max(0, ellipsoid(x, y, z, mouth, mouthR)) / 0.016) : 0;
      const inside = z > 0.02 && ellipsoid(x, y, z, mouth, mouthR) < 0.002 ? 1 : 0;
      const [r, g, b] = skinTone(px, y, z, Math.max(socket * 0.93, lips * 0.7, inside * 0.985));
      return [r * (1 + lips * 0.25), g, b];
    },
  });
}

const PARTING = 0.88;

/** Lank strands from the crown, some of them across the face. */
function hairGeometry() {
  const random = seeded(31);
  const positions = [];
  const normals = [];
  const indices = [];
  const segments = 14;
  for (let n = 0; n < 560; n++) {
    // 0 is the front. The parting leaves a gap that shows the face.
    let angle = (random() * 2 - 1) * Math.PI;
    if (Math.abs(angle) < PARTING) angle = Math.sign(angle || 1) * (PARTING + random() * 0.5);
    const across = n % 70 === 0;
    if (across) angle = (random() * 2 - 1) * 0.7;
    const lift = 0.35 + random() * 0.6;
    const length = (across ? 0.24 : 0.36) + random() * 0.24;
    const width = (across ? 0.001 : 0.0022) + random() * 0.003;
    const wave = random() * 6;
    const base = positions.length / 3;
    const dir = new Vector3(Math.sin(angle), 0, Math.cos(angle));
    const side = new Vector3(dir.z, 0, -dir.x);
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      const arc = Math.min(1, t / 0.32);
      const polar = (1 - lift) * 0.5 + arc * (Math.PI / 2 - (1 - lift) * 0.5);
      const r = Math.sin(polar);
      const p = new Vector3(dir.x * r * 0.083, 0.042 + Math.cos(polar) * 0.106, -0.012 + dir.z * r * 0.106);
      const fall = Math.max(0, t - 0.32) / 0.68;
      p.y -= fall * length;
      p.addScaledVector(dir, fall * (across ? 0.012 : -0.012 + random() * 0.004) + Math.sin(fall * 5 + wave) * 0.006 * fall);
      p.addScaledVector(side, Math.sin(fall * 4 + wave * 2) * 0.012 * fall);
      const w = width * (1 - fall * 0.8);
      positions.push(p.x - side.x * w, p.y, p.z - side.z * w, p.x + side.x * w, p.y, p.z + side.z * w);
      const nrm = dir.clone().multiplyScalar(r).setY(Math.cos(polar)).addScaledVector(side, (random() - 0.5) * 0.8).normalize();
      normals.push(...nrm.toArray(), ...nrm.toArray());
      if (s < segments) {
        const i = base + s * 2;
        indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setIndex(indices);
  return geometry;
}

/** A left or right hand reaching along +Z, palm down. `curl` bends the fingers into a claw. */
function handGeometry(curl) {
  const bones = [];
  const finger = (x, z, spread, lengths, radius) => {
    let p = [x, 0, z];
    let pitch = -0.1 + curl * 0.15;
    for (const [i, length] of lengths.entries()) {
      const q = [
        p[0] + Math.sin(spread) * length,
        p[1] - Math.sin(pitch) * length,
        p[2] + Math.cos(pitch) * Math.cos(spread) * length,
      ];
      bones.push([p, q, radius * (1 - i * 0.14), radius * (1 - (i + 1) * 0.16)]);
      p = q;
      pitch += 0.12 + curl * 0.75;
    }
  };
  finger(-0.031, 0.085, -0.16, [0.044, 0.034, 0.028], 0.0078);
  finger(-0.011, 0.094, -0.04, [0.052, 0.04, 0.032], 0.0082);
  finger(0.01, 0.092, 0.05, [0.05, 0.039, 0.031], 0.008);
  finger(0.03, 0.082, 0.18, [0.04, 0.03, 0.026], 0.0068);
  finger(-0.036, 0.03, -0.75, [0.044, 0.036], 0.009);
  const sdf = (x, y, z) => {
    let d = ellipsoid(x, y, z, [0, 0, 0.052], [0.039, 0.013, 0.05]);
    d = smin(d, limb(x, y, z, [0, 0, -0.05], [0, 0, 0.02], 0.019, 0.02), 0.02);
    for (const [a, b, ra, rb] of bones) d = smin(d, limb(x, y, z, a, b, ra, rb), 0.008);
    for (const [a, , ra] of bones) d = smin(d, sphere(x, y, z, a, ra * 1.18), 0.004);
    return d;
  };
  const reach = Math.max(...bones.map((b) => b[1][2])) + 0.02;
  const drop = Math.min(...bones.map((b) => b[1][1])) - 0.02;
  const tips = bones.filter((_, i) => i === 2 || i === 5 || i === 8 || i === 11 || i === 13).map((b) => b[1]);
  return meshSdf(sdf, {
    min: [-0.12, drop, -0.075],
    max: [0.09, 0.04, reach],
    cell: 0.0042,
    color(x, y, z) {
      const grime = Math.max(...tips.map((t) => shadeNear(x, y, z, t, 0.03)));
      return skinTone(x + 1, y, z, Math.min(0.85, grime * 1.2));
    },
  });
}

const v = (a) => new Vector3(...a);

/** Joint positions per pose, in metres. Arms and legs are listed as [left, right]. */
const POSES = {
  stand: {
    head: [0.01, 1.83, 0.06], headTilt: [0.16, 0, 0.2], jaw: 0,
    neck: [0, 1.63, -0.02], chest: [0, 1.42, 0], pelvis: [0, 1.02, -0.01], hem: [0, 0.36, 0.01],
    shoulders: [[-0.185, 1.55, -0.01], [0.185, 1.55, -0.01]],
    elbows: [[-0.25, 1.19, -0.03], [0.24, 1.2, -0.05]],
    wrists: [[-0.23, 0.83, 0.05], [0.25, 0.84, 0.02]],
    hands: [[-0.2, 0.55, 0.1], [0.24, 0.56, 0.05]],
    feet: [[-0.09, 0.03, 0.04], [0.1, 0.03, -0.02]],
    curl: 0.35,
  },
  peek: {
    head: [-0.27, 1.74, 0.1], headTilt: [0.08, 0.06, 0.42], jaw: 0,
    neck: [-0.13, 1.59, 0], chest: [-0.04, 1.4, 0], pelvis: [0.05, 1.0, 0], hem: [0.06, 0.36, 0],
    shoulders: [[-0.21, 1.47, 0.02], [0.13, 1.56, -0.02]],
    elbows: [[-0.35, 1.2, 0.02], [0.24, 1.2, -0.03]],
    wrists: [[-0.3, 1.33, 0.2], [0.24, 0.85, 0.02]],
    hands: [[-0.24, 1.47, 0.3], [0.23, 0.55, 0.06]],
    feet: [[-0.03, 0.03, 0.04], [0.15, 0.03, 0]],
    curl: 0.75,
  },
  lunge: {
    head: [0, 1.52, 0.52], headTilt: [-0.12, 0, 0.1], jaw: 1,
    neck: [0, 1.42, 0.35], chest: [0, 1.28, 0.2], pelvis: [0, 0.98, -0.04], hem: [0, 0.36, -0.14],
    shoulders: [[-0.19, 1.38, 0.27], [0.19, 1.38, 0.27]],
    elbows: [[-0.36, 1.24, 0.52], [0.35, 1.2, 0.52]],
    wrists: [[-0.29, 1.33, 0.82], [0.3, 1.27, 0.84]],
    hands: [[-0.23, 1.4, 1.1], [0.24, 1.33, 1.12]],
    feet: [[-0.1, 0.03, 0.12], [0.11, 0.03, -0.3]],
    curl: 0.5,
  },
};

function bodyGeometry(p) {
  const hemAt = v(p.hem);
  const armSdf = (x, y, z) => {
    let d = 1;
    for (const i of [0, 1]) {
      d = Math.min(d, limb(x, y, z, p.shoulders[i], p.elbows[i], 0.03, 0.022));
      d = smin(d, limb(x, y, z, p.elbows[i], p.wrists[i], 0.025, 0.018), 0.02);
      d = smin(d, sphere(x, y, z, p.elbows[i], 0.027), 0.012);
      const knee = [p.feet[i][0] * 0.9 + p.hem[0] * 0.1, 0.5, p.feet[i][2] * 0.5 + p.hem[2] * 0.5];
      d = Math.min(d, limb(x, y, z, knee, p.feet[i], 0.04, 0.026));
      d = smin(d, limb(x, y, z, p.feet[i], [p.feet[i][0], 0.025, p.feet[i][2] + 0.17], 0.03, 0.02), 0.03);
    }
    return d;
  };
  const gownSdf = (x, y, z) => {
    let d = limb(x, y, z, p.chest, p.pelvis, 0.125, 0.125);
    d = smin(d, limb(x, y, z, p.shoulders[0], p.shoulders[1], 0.036), 0.1);
    d = smin(d, limb(x, y, z, p.neck, p.chest, 0.055, 0.1), 0.06);
    d = smin(d, limb(x, y, z, p.pelvis, p.hem, 0.13, 0.215), 0.08);
    for (const i of [0, 1]) d = smin(d, limb(x, y, z, p.shoulders[i], p.elbows[i], 0.043, 0.036), 0.05);
    // Folds deepen toward the hem, which is torn.
    const down = Math.min(1, Math.max(0, (p.chest[1] - y) / 1.0));
    const angle = Math.atan2(x - p.pelvis[0], z - p.pelvis[2]);
    d += (Math.sin(angle * 9 + y * 3) * 0.5 + Math.sin(angle * 17 - y * 5) * 0.3) * 0.02 * down;
    d += (fbm(x * 9, y * 5, z * 9) - 0.5) * 0.03;
    const hem = hemAt.y - 0.03 + fbm(angle * 5 + 20, 1.5, 0) * 0.2;
    d = Math.max(d, hem - y);
    // Hollow it so the legs show under a real hem.
    return Math.max(d, -limb(x, y, z, p.pelvis, [p.hem[0], p.hem[1] - 0.2, p.hem[2]], 0.02, 0.19));
  };
  const points = [p.head, p.neck, p.chest, p.pelvis, ...p.shoulders, ...p.elbows, ...p.wrists, ...p.feet];
  const min = [0, 1, 2].map((a) => Math.min(...points.map((q) => q[a])) - 0.26);
  const max = [0, 1, 2].map((a) => Math.max(...points.map((q) => q[a])) + 0.26);
  min[1] = -0.02;
  max[1] = p.neck[1] + 0.12;
  return {
    limbs: meshSdf(armSdf, { min, max, cell: 0.015, color: (x, y, z) => skinTone(x, y, z, 0.1) }),
    gown: meshSdf(gownSdf, {
      min,
      max,
      cell: 0.018,
      color(x, y, z) {
        const stain = fbm(x * 6 + 3, y * 4, z * 6);
        const low = Math.min(1, Math.max(0, 1 - (y - 0.2) / 0.8));
        const c = Math.max(0.025, 0.2 - stain * 0.16 - low * 0.08);
        return [c, c * 0.95, c * 0.88];
      },
    }),
  };
}

let shared;
const sharedParts = () =>
  (shared ??= {
    heads: [headGeometry(0), headGeometry(1)],
    hair: hairGeometry(),
    hands: new Map(),
    tooth: new CapsuleGeometry(0.0021, 0.009, 2, 5),
    eye: new SphereGeometry(0.0125, 16, 12),
    glint: new SphereGeometry(0.0017, 8, 6),
  });

const mesh = (geometry, material) => {
  const m = new Mesh(geometry, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};

/** @param {number} jaw 0 closed, 1 screaming */
function buildHead(jaw) {
  const parts = sharedParts();
  const head = new Group();
  head.name = 'head';
  head.add(mesh(parts.heads[jaw], skin), mesh(parts.hair, hairMaterial));
  for (const side of [-1, 1]) {
    const eye = mesh(parts.eye, eyeMaterial);
    eye.position.set(side * 0.031, 0.011, 0.064);
    const glint = new Mesh(parts.glint, glintMaterial);
    glint.position.set(side * 0.03, 0.013, 0.077);
    head.add(eye, glint);
  }
  if (jaw) {
    const random = seeded(5);
    for (const [y, count, up] of [[-0.052, 9, -1], [-0.14, 7, 1]]) {
      for (let i = 0; i < count; i++) {
        const a = ((i + 0.5) / count - 0.5) * 1.9;
        const tooth = mesh(parts.tooth, toothMaterial);
        tooth.position.set(Math.sin(a) * 0.026, y + Math.abs(a) * 0.012 * up, 0.048 + Math.cos(a) * 0.024);
        tooth.rotation.set((random() - 0.5) * 0.35, 0, (random() - 0.5) * 0.4);
        tooth.scale.set(1, 0.8 + random() * 0.7, 1);
        head.add(tooth);
      }
    }
  }
  return head;
}

export function buildHand(curl, mirrored = false) {
  const { hands } = sharedParts();
  if (!hands.has(curl)) hands.set(curl, handGeometry(curl));
  const hand = new Group();
  const m = mesh(hands.get(curl), skin);
  if (mirrored) m.scale.x = -1;
  hand.add(m);
  return hand;
}

/** @param {'stand'|'peek'|'lunge'} name */
export function buildFigure(name) {
  const pose = POSES[name];
  const figure = new Group();
  const { limbs, gown } = bodyGeometry(pose);
  figure.add(mesh(limbs, skin), mesh(gown, cloth));

  const head = buildHead(pose.jaw);
  head.position.set(...pose.head);
  head.rotation.set(...pose.headTilt);
  figure.add(head);

  for (const i of [0, 1]) {
    const hand = buildHand(pose.curl, i === 0);
    const wrist = v(pose.wrists[i]);
    const direction = v(pose.hands[i]).sub(wrist).normalize();
    hand.position.copy(wrist).addScaledVector(direction, 0.045);
    hand.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), direction));
    // Hanging arms turn the palms inward.
    if (direction.y < -0.7) hand.rotateZ(i === 0 ? 1.2 : -1.2);
    hand.scale.setScalar(1.12);
    figure.add(hand);
  }

  // The point jumpscares aim at the camera: between the eyes, in figure space.
  head.updateMatrix();
  figure.userData.face = new Vector3(0, -0.005, 0.08).applyMatrix4(head.matrix);
  return figure;
}
