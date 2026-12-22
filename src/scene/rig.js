import { BufferAttribute, Group, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

/**
 * Poses one rigged figure (public/models/figure.glb) for every scare.
 * Bones use Mixamo names. Directions are in figure space: +X is the figure's
 * left, +Y up, +Z the way it faces.
 *
 *   turn: [x, y, z] radians, about the figure's own axes, passed down to child bones
 *   aim:  where a bone points, as a direction from its joint to the next one
 *   jaw:  0 as sculpted .. 1 unhinged
 */
const POSES = {
  stand: {
    turn: { Spine1: [0.1, 0, 0], Spine2: [0.1, 0, 0.03], Neck: [0.12, 0, 0], Head: [-0.26, 0, 0.14] },
    aim: {
      LeftArm: [0.2, -1, 0.02], LeftForeArm: [0.07, -1, 0.14], LeftHand: [0, -1, 0.12],
      RightArm: [-0.22, -1, -0.04], RightForeArm: [-0.1, -1, 0.06], RightHand: [-0.02, -1, 0.1],
    },
    jaw: 0,
  },
  peek: {
    turn: { Spine: [0.05, 0, 0.1], Spine1: [0.05, 0, 0.12], Spine2: [0.05, 0, 0.12], Neck: [0.05, 0, 0.12], Head: [-0.1, 0, 0.2] },
    aim: {
      RightArm: [-0.2, -1, 0], RightForeArm: [-0.05, -1, 0.1],
      LeftArm: [0.1, -1, -0.05], LeftForeArm: [0, -1, 0.1], LeftHand: [0, -1, 0.1],
    },
    jaw: 0,
  },
  /** Its weight against something. The arms are placed every frame by `reach`. */
  push: {
    turn: { Hips: [0.06, 0, 0], Spine: [0.08, 0, 0.06], Spine1: [0.08, 0, 0.08], Spine2: [0.06, 0, 0.08], Neck: [0.02, 0, 0.1], Head: [-0.24, 0, 0.16] },
    aim: {},
    jaw: 0,
  },
  crawl: {
    turn: { Hips: [0.75, 0, 0], Spine: [0.15, 0, 0], Spine2: [0.1, 0, 0.08], Neck: [-0.4, 0, 0], Head: [-0.62, 0, 0.12] },
    aim: {
      LeftArm: [0.75, -0.35, 0.6], LeftForeArm: [0.05, -0.42, 0.9], LeftHand: [0.05, -0.1, 1],
      RightArm: [-0.75, -0.2, 0.5], RightForeArm: [-0.05, -0.85, 0.6], RightHand: [-0.05, -0.25, 1],
      LeftUpLeg: [0.25, -1, -0.2], RightUpLeg: [-0.25, -1, -0.2],
    },
    jaw: 0.35,
  },
  lunge: {
    turn: { Spine: [0.15, 0, 0], Spine1: [0.12, 0, 0], Spine2: [0.12, 0, 0], Neck: [-0.05, 0, 0], Head: [-0.34, 0, 0] },
    aim: {
      LeftArm: [0.8, -0.1, 0.6], LeftForeArm: [0.15, 0.1, 1], LeftHand: [-0.25, 0.3, 1],
      RightArm: [-0.8, -0.2, 0.6], RightForeArm: [-0.15, 0.05, 1], RightHand: [0.25, 0.3, 1],
    },
    jaw: 0,
  },
};

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const { smoothstep } = MathUtils;

/** Prepares the loaded figure once. `spec` is MODELS.figure from config.js. */
export function prepareRig(group, spec) {
  let mesh = null;
  group.traverse((node) => (mesh ??= node.isSkinnedMesh ? node : null));
  if (!mesh || !bone(group, 'Head')) throw new Error('figure.glb needs a skeleton with Mixamo bone names.');
  group.updateMatrixWorld(true);
  // In the bind pose every bone carries a vertex to the same place, so any one of them maps mesh space to figure space.
  const { bones, boneInverses } = mesh.skeleton;
  const toFigure = new Matrix4().multiplyMatrices(bones[0].matrixWorld, boneInverses[0]).multiply(mesh.bindMatrix);
  addJaw(mesh, toFigure, spec.jaw);
  lightEyes(mesh.material, toFigure, spec.eyes);
}

/** @param {'stand'|'peek'|'push'|'crawl'|'lunge'} name */
export function poseRig(source, name, spec) {
  const pose = POSES[name];
  const figure = clone(source);
  figure.updateMatrixWorld(true);
  const head = bone(figure, 'Head');
  const face = head.worldToLocal(new Vector3(0, (spec.eyes[0][1] + spec.eyes[1][1]) / 2 - 0.02, spec.eyes[0][2]));

  // Parents come before children in this walk, so each bone sees where the last one left it.
  figure.traverse((node) => {
    if (!node.isBone) return;
    const key = shortName(node);
    const turn = pose.turn[key];
    if (turn) turn.forEach((angle, i) => rotateInFigure(node, new Quaternion().setFromAxisAngle([X, Y, Z][i], angle)));
    const aim = pose.aim[key];
    if (aim) {
      const next = node.children.find((child) => child.isBone && (key !== 'LeftHand' && key !== 'RightHand' || /Middle1$/.test(child.name)));
      const now = next.getWorldPosition(new Vector3()).sub(node.getWorldPosition(new Vector3())).normalize();
      rotateInFigure(node, new Quaternion().setFromUnitVectors(now, new Vector3(...aim).normalize()));
    }
  });

  const body = new Group();
  body.add(figure);
  const facing = head.getWorldQuaternion(new Quaternion()).invert();
  body.userData = {
    face: head.localToWorld(face),
    head,
    /** The axis, in the head's own space, that tips it from side to side. */
    tilt: Z.clone().applyQuaternion(facing),
    mesh: null,
    jaw: pose.jaw,
  };
  figure.traverse((node) => {
    if (!node.isSkinnedMesh) return;
    node.frustumCulled = false;
    node.castShadow = node.receiveShadow = true;
    body.userData.mesh ??= node;
  });
  body.userData.mesh.morphTargetInfluences[0] = pose.jaw;
  if (name === 'push') body.userData.arms = { left: arm(figure, 'Left'), right: arm(figure, 'Right') };
  return body;
}

const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'];

/** The joints of one arm, and how they were before anything reached for anything. */
function arm(figure, side) {
  const joints = ['Arm', 'ForeArm', 'Hand'].map((name) => bone(figure, side + name));
  const fingers = FINGERS.map((name) => [1, 2, 3].map((i) => bone(figure, `${side}Hand${name}${i}`)));
  return { joints, fingers, rest: [...joints, ...fingers.flat()].map((node) => [node, node.quaternion.clone()]) };
}

const at = (node) => node.getWorldPosition(new Vector3());

/**
 * Puts a hand on something. Everything is in world space, and the figure must already be in place.
 * @param {ReturnType<typeof arm>} arm
 * @param {{ knuckles: Vector3, fingers: Vector3, palm: Vector3, elbow: Vector3, curl: number[] }} grip
 *   knuckles: where the middle knuckle goes. fingers, palm: which way the straight hand points and faces.
 *   elbow: which way the elbow bends. curl: how far each of the three finger joints folds toward the palm, in radians.
 */
export function reach({ joints: [upper, fore, hand], fingers, rest }, { knuckles, fingers: along, palm, elbow, curl }) {
  for (const [node, quaternion] of rest) node.quaternion.copy(quaternion);
  upper.updateWorldMatrix(true, true);
  const middle = fingers[1][0];
  const wrist = knuckles.clone().addScaledVector(along, -at(middle).distanceTo(at(hand)));

  const shoulder = at(upper);
  const a = at(fore).distanceTo(shoulder);
  const b = at(hand).distanceTo(at(fore));
  const way = wrist.clone().sub(shoulder);
  const d = MathUtils.clamp(way.length(), Math.abs(a - b) + 0.01, (a + b) * 0.995);
  way.normalize();
  const cos = MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const out = elbow.clone().addScaledVector(way, -elbow.dot(way)).normalize();
  const bend = shoulder.clone().addScaledVector(way, a * cos).addScaledVector(out, a * Math.sqrt(1 - cos * cos));
  swing(upper, at(fore).sub(shoulder), bend.sub(shoulder));
  swing(fore, at(hand).sub(at(fore)), shoulder.addScaledVector(way, d).sub(at(fore)));

  swing(hand, at(middle).sub(at(hand)), along);
  // Then rolled about its own length until the palm faces the right way.
  const across = () => at(fingers[3][0]).sub(at(fingers[0][0]));
  const facing = across().cross(along).multiplyScalar(isLeft(hand) ? 1 : -1);
  facing.addScaledVector(along, -facing.dot(along)).normalize();
  const roll = Math.atan2(facing.clone().cross(palm).dot(along), facing.dot(palm));
  rotateInFigure(hand, new Quaternion().setFromAxisAngle(along, roll));

  const axis = along.clone().cross(palm).normalize();
  for (const joints of fingers) joints.forEach((node, i) => rotateInFigure(node, new Quaternion().setFromAxisAngle(axis, curl[i])));
}

const isLeft = (node) => shortName(node).startsWith('Left');

const swing = (node, from, to) => rotateInFigure(node, new Quaternion().setFromUnitVectors(from.normalize(), to.normalize()));

const shortName = (node) => node.name.replace(/^mixamorig:?/i, '');

function bone(root, name) {
  let found = null;
  root.traverse((node) => (found ??= node.isBone && shortName(node) === name ? node : null));
  return found;
}

/** Applies a rotation given in figure space to a bone, whatever its own axes are. */
function rotateInFigure(node, rotation) {
  const parent = node.parent.getWorldQuaternion(new Quaternion());
  node.quaternion.premultiply(parent.clone().invert().multiply(rotation).multiply(parent));
  node.updateMatrixWorld(true);
}

/** Adds a morph target that drags the lower jaw down and lets the cheeks stretch after it. */
function addJaw(mesh, toFigure, jaw) {
  const { position } = mesh.geometry.attributes;
  const moved = new Float32Array(position.count * 3);
  const p = new Vector3();
  const back = new Matrix4().copy(toFigure).invert();
  const origin = new Vector3().applyMatrix4(back);
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(toFigure);
    const weight =
      (1 - smoothstep(p.y, jaw.mouth - jaw.stretch, jaw.mouth)) *
      smoothstep(p.y, jaw.throat[0], jaw.throat[1]) *
      smoothstep(p.z, jaw.depth[0], jaw.depth[1]) *
      (1 - smoothstep(Math.abs(p.x), jaw.halfWidth, jaw.halfWidth * 1.5));
    if (!weight) continue;
    p.set(0, -jaw.drop * weight, -jaw.drop * weight * 0.22).applyMatrix4(back).sub(origin);
    moved.set([p.x, p.y, p.z], i * 3);
  }
  mesh.geometry.morphAttributes.position = [new BufferAttribute(moved, 3)];
  mesh.geometry.morphTargetsRelative = true;
  mesh.updateMorphTargets();
}

/** Eyes catch light that nothing else does. Uses the painted eye, so the pupils stay dark. */
function lightEyes(material, toFigure, eyes) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uToFigure = { value: toFigure };
    shader.uniforms.uEyes = { value: eyes.map((eye) => new Vector3(...eye)) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uToFigure; varying vec3 vFigure;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFigure = (uToFigure * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uEyes[2]; varying vec3 vFigure;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float eye = min(distance(vFigure, uEyes[0]), distance(vFigure, uEyes[1]));
        totalEmissiveRadiance += diffuseColor.rgb * smoothstep(0.026, 0.016, eye) * 0.55;`,
      );
  };
}
