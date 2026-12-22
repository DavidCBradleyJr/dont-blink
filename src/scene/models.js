import { AnimationMixer, Box3, Group, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { models as available } from 'virtual:asset-manifest';
import { MODELS } from '../config.js';
import { poseRig, prepareRig } from './rig.js';

/**
 * Loads whichever drop-in models exist in public/models. Anything absent or
 * broken returns null from get(), and the caller builds its procedural mesh.
 */
export class ModelLibrary {
  #models = new Map();
  #mixers = [];

  async load() {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    await Promise.all(
      available.map(async (file) => {
        const name = file.replace(/\.glb$/i, '');
        if (!MODELS[name]) {
          console.warn(`public/models/${file} is not a name the game uses. See public/models/README.md.`);
          return;
        }
        try {
          const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${encodeURIComponent(file)}`);
          const model = this.#prepare(gltf, MODELS[name]);
          if (name === 'figure') prepareRig(model, MODELS.figure);
          this.#models.set(name, model);
        } catch (error) {
          console.warn(`public/models/${file} could not be loaded, using the built-in mesh.`, error);
        }
      }),
    );
  }

  /** @returns {Group|null} the fitted model, standing on y = 0 and centred on x and z */
  get(name) {
    return this.#models.get(name) ?? null;
  }

  /** A figure for `pose`: its own file if there is one, or the rigged figure posed to match. */
  figure(pose) {
    const own = pose !== 'push' && this.get(`figure_${pose === 'crawl' ? 'lunge' : pose}`);
    if (own) return pose === 'crawl' ? own.clone() : own;
    const rig = this.get('figure');
    return rig && poseRig(rig, pose, MODELS.figure);
  }

  update(dt) {
    for (const mixer of this.#mixers) mixer.update(dt);
  }

  #prepare(gltf, spec) {
    const model = gltf.scene;
    model.rotation.y += spec.rotationY ?? 0;
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = true;
      node.frustumCulled = false;
    });

    const box = measure(model);
    const size = box.getSize(new Vector3());
    const [w, h, d] = spec.size;
    const scale = new Vector3();
    if (spec.fit === 'height') scale.setScalar(h / size.y);
    else if (spec.fit === 'footprint') scale.set(w / size.x, Math.min(h / size.y, (w / size.x + d / size.z) / 2), d / size.z);
    else scale.setScalar(Math.min(w / size.x, h / size.y, d / size.z));

    // The wrapper carries the fit, so callers can move the outer group freely.
    const fitted = new Group();
    fitted.add(model);
    fitted.scale.copy(scale);
    const center = box.getCenter(new Vector3());
    fitted.position.set(-center.x * scale.x, -box.min.y * scale.y, -center.z * scale.z);
    const group = new Group();
    group.add(fitted);
    group.updateMatrixWorld(true);
    group.userData.isModel = true;

    if (spec.face) {
      const head = findNode(model, 'head');
      const bounds = measure(group);
      group.userData.face = head
        ? frontOf(head)
        : new Vector3(
            bounds.min.x + (bounds.max.x - bounds.min.x) * spec.face[0],
            bounds.min.y + (bounds.max.y - bounds.min.y) * spec.face[1],
            bounds.min.z + (bounds.max.z - bounds.min.z) * spec.face[2],
          );
    }

    if (gltf.animations.length) {
      const mixer = new AnimationMixer(model);
      mixer.clipAction(gltf.animations[0]).play();
      this.#mixers.push(mixer);
    }
    return group;
  }
}

/** Bounds, or the node's own point when it has no geometry (a bone or an empty). */
function measure(node) {
  node.updateWorldMatrix(true, true);
  const box = new Box3().setFromObject(node, true);
  if (box.isEmpty()) {
    const point = node.getWorldPosition(new Vector3());
    box.set(point, point.clone());
  }
  return box;
}

/** The front of a head: its forward-most point, or a head's depth ahead of a bone. */
function frontOf(node) {
  const box = measure(node);
  const point = box.getCenter(new Vector3());
  point.z = box.max.z > box.min.z ? box.max.z : box.max.z + 0.12;
  return point;
}

/** Which way a door turns to open toward +Z, judged by the side of its hinge that it hangs on. */
export function hingeDirection(door) {
  const rest = door.quaternion.clone();
  door.quaternion.identity();
  const hinge = door.getWorldPosition(new Vector3());
  const middle = door.parent.worldToLocal(measure(door).getCenter(new Vector3())).sub(door.parent.worldToLocal(hinge));
  door.quaternion.copy(rest);
  return middle.x > 0 ? -1 : 1;
}

export function findNode(root, name) {
  let found = null;
  root.traverse((node) => {
    if (!found && node.name.toLowerCase() === name) found = node;
  });
  return found;
}
