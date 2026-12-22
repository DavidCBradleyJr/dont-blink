import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group,
  HemisphereLight, InstancedMesh, LatheGeometry, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D,
  PlaneGeometry, PointLight, Points, ShaderMaterial, SphereGeometry, SpotLight, TorusGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROOM_LIGHT } from '../config.js';
import { AlarmClock } from './clock.js';
import { BED, CLOSET, DOOR, ROOM, SWING, WINDOW } from './layout.js';
import { findNode, hingeDirection } from './models.js';
import { fbm, seeded } from './noise.js';
import { floorboards, hallway, nightSky, wallpaper, weave } from './textures.js';

export const ANCHORS = {
  door: new Vector3(0.9, 1.0, ROOM.front),
  closet: new Vector3(-ROOM.x, 1.2, -2.7),
  window: new Vector3(ROOM.x, 1.4, (WINDOW.near + WINDOW.far) / 2),
  under: new Vector3(0, 0.1, -1.0),
  foot: new Vector3(0, 0.6, BED.foot),
  ceiling: new Vector3(0, ROOM.height, -1.0),
  pillow: new Vector3(-0.7, 1.1, 0),
  nightlight: new Vector3(-0.2, 0.36, ROOM.front),
  room: new Vector3(0.3, 0, -2.6),
};

const SLATS = 19;
const MOON_DIRECTION = new Vector3(-0.74, -0.52, 0.36).normalize();

// Both sides cast shadows. With only the far side casting, the hallway lamp leaks through every seam in the wall.
const std = (color, roughness = 0.9, extra = {}) => new MeshStandardMaterial({ color, roughness, shadowSide: DoubleSide, ...extra });

function box(parent, material, [x0, x1], [y0, y1], [z0, z1], shadow = true) {
  const mesh = new Mesh(new BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
  mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export class Bedroom {
  constructor(models) {
    this.models = models;
    this.root = new Group();
    this.time = 0;
    this.power = { nightlight: 1, moon: 1, hall: 1 };
    this.trim = std(0x8b8d90, 0.6);
    this.wood = std(0x2c1d15, 0.55);
    this.#shell();
    this.#door();
    this.#window();
    this.#closet();
    this.#bed();
    this.#nightstand();
    this.#chair();
    this.#clutter();
    this.#lights();
    this.#air();
  }

  #shell() {
    const { x, back, front, height } = ROOM;
    const T = 0.12;
    const wall = std(0xffffff, 0.95, { map: wallpaper([1.6, 1]) });
    const plaster = std(0x7d8086, 1);
    const floor = box(this.root, std(0xffffff, 0.55, { map: floorboards() }), [-x - 0.9, x + T], [-0.1, 0], [front - 2, back + T], false);
    floor.name = 'floor';
    box(this.root, plaster, [-x - 0.9, x + T], [height, height + T], [front - 2, back + T]);
    box(this.root, wall, [-x - T, x + T], [0, height], [back, back + T]);

    // Front wall around the door.
    box(this.root, wall, [-x - T, DOOR.left], [0, height], [front - T, front]);
    box(this.root, wall, [DOOR.right, x + T], [0, height], [front - T, front]);
    box(this.root, wall, [DOOR.left, DOOR.right], [DOOR.height, height], [front - T, front]);
    // Right wall around the window.
    box(this.root, wall, [x, x + T], [0, height], [WINDOW.near, back]);
    box(this.root, wall, [x, x + T], [0, height], [front, WINDOW.far]);
    box(this.root, wall, [x, x + T], [0, WINDOW.bottom], [WINDOW.far, WINDOW.near]);
    box(this.root, wall, [x, x + T], [WINDOW.top, height], [WINDOW.far, WINDOW.near]);
    // Left wall around the closet.
    box(this.root, wall, [-x - T, -x], [0, height], [CLOSET.near, back]);
    box(this.root, wall, [-x - T, -x], [0, height], [front, CLOSET.far]);
    box(this.root, wall, [-x - T, -x], [CLOSET.height, height], [CLOSET.far, CLOSET.near]);

    const base = [0, 0.13];
    box(this.root, this.trim, [-x, DOOR.left - 0.09], base, [front, front + 0.02]);
    box(this.root, this.trim, [DOOR.right + 0.09, x], base, [front, front + 0.02]);
    box(this.root, this.trim, [x - 0.02, x], base, [front, back]);
    box(this.root, this.trim, [-x, -x + 0.02], base, [CLOSET.near + 0.08, back]);
    box(this.root, this.trim, [-x, -x + 0.02], base, [front, CLOSET.far - 0.08]);
  }

  #door() {
    const { left, right, height } = DOOR;
    const z = ROOM.front;
    for (const [a, b] of [[left - 0.09, left], [right, right + 0.09]]) box(this.root, this.trim, [a, b], [0, height + 0.09], [z - 0.13, z + 0.03]);
    box(this.root, this.trim, [left, right], [height, height + 0.09], [z - 0.13, z + 0.03]);

    // Hinged on the right, so the gap opens where the player can see it.
    this.doorHinge = new Group();
    this.doorHinge.position.set(right, 0, z);
    this.root.add(this.doorHinge);
    const width = right - left;
    const paint = std(0x74706a, 0.95);
    const inset = std(0x5d5a55, 0.95);
    box(this.doorHinge, paint, [-width + 0.005, -0.005], [0.022, height - 0.005], [-0.045, 0]);
    for (const [y0, y1] of [[0.2, 0.92], [1.06, 1.9]]) {
      for (const [x0, x1] of [[-width + 0.11, -width / 2 - 0.045], [-width / 2 + 0.045, -0.11]]) {
        box(this.doorHinge, paint, [x0, x1], [y0, y1], [0, 0.012]);
        box(this.doorHinge, inset, [x0 + 0.03, x1 - 0.03], [y0 + 0.03, y1 - 0.03], [0.008, 0.016]);
      }
    }

    const brass = std(0xb08a4a, 0.28, { metalness: 0.85 });
    this.knob = new Group();
    this.knob.position.set(-width + 0.075, 0.99, 0);
    const rose = new Mesh(new CylinderGeometry(0.034, 0.034, 0.012, 24), brass);
    rose.rotation.x = Math.PI / 2;
    rose.position.z = 0.012;
    // A lever, because a round knob turning is invisible from the bed.
    const neck = new Mesh(new CylinderGeometry(0.011, 0.011, 0.055, 12), brass);
    neck.rotation.x = Math.PI / 2;
    neck.position.z = 0.04;
    const lever = new Mesh(new CylinderGeometry(0.0125, 0.015, 0.13, 12), brass);
    lever.rotation.z = Math.PI / 2;
    lever.position.set(0.055, 0, 0.066);
    this.knob.add(rose, neck, lever);
    this.doorHinge.add(this.knob);

    // Hallway: an unlit backdrop, so its light cannot leak through the walls.
    this.hallMaterial = new MeshBasicMaterial({ map: hallway(), side: BackSide, fog: false });
    const hall = new Mesh(new BoxGeometry(2.2, 2.5, 1.7), this.hallMaterial);
    // No side of it may sit at x = 0: seen exactly edge-on from the bed, it glints through the wall.
    hall.position.set(0.8, 1.22, z - 0.98);
    this.root.add(hall);

    // Light spilling under the closed door, and the feet that block it.
    this.spill = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uLight: { value: 0 }, uFeet: { value: 0 }, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec2 vUv; uniform float uLight, uFeet, uTime;
        void main(){
          float away = 1.0 - vUv.y;
          float spread = 0.40 + away * 0.10;
          float edge = smoothstep(spread + 0.02 + away * 0.12, spread - away * 0.10, abs(vUv.x - 0.5));
          float light = edge * (exp(-away * 5.0) * 0.75 + exp(-away * 38.0) * 2.6) * smoothstep(1.0, 0.7, away);
          float sway = sin(uTime * 0.7) * 0.012 + sin(uTime * 0.31) * 0.02;
          float soft = 0.022 + away * 0.10;
          float a = smoothstep(0.075 + soft, 0.075 - soft * 0.4, abs(vUv.x - 0.40 - sway - away * 0.03));
          float b = smoothstep(0.075 + soft, 0.075 - soft * 0.4, abs(vUv.x - 0.61 - sway + away * 0.02));
          light *= 1.0 - max(a, b) * uFeet * 0.985;
          gl_FragColor = vec4(vec3(1.0, 0.62, 0.30) * light * uLight, 1.0);
        }`,
    });
    const spill = new Mesh(new PlaneGeometry(1.15, 1.0), this.spill);
    spill.rotation.x = -Math.PI / 2;
    spill.position.set((left + right) / 2, 0.004, z + 0.5);
    this.root.add(spill);
  }

  #window() {
    const { near, far, bottom, top } = WINDOW;
    const x = ROOM.x;
    this.sky = new MeshBasicMaterial({ map: nightSky(), fog: false });
    const sky = new Mesh(new PlaneGeometry(4, 3.4), this.sky);
    sky.rotation.y = -Math.PI / 2;
    sky.position.set(x + 0.9, 1.7, -3.3);
    this.root.add(sky);

    const casing = 0.07;
    box(this.root, this.trim, [x - 0.03, x + 0.02], [bottom - casing, top + casing], [near, near + casing]);
    box(this.root, this.trim, [x - 0.03, x + 0.02], [bottom - casing, top + casing], [far - casing, far]);
    box(this.root, this.trim, [x - 0.03, x + 0.02], [top, top + casing], [far, near]);
    box(this.root, this.trim, [x - 0.09, x + 0.04], [bottom - 0.035, bottom], [far - casing, near + casing]);
    const middle = (near + far) / 2;
    // The top half is fixed. The bottom half is a sash that slides up behind it.
    box(this.root, this.trim, [x + 0.05, x + 0.09], [1.6, top], [middle - 0.02, middle + 0.02]);
    box(this.root, this.trim, [x + 0.05, x + 0.09], [1.58, 1.62], [far, near]);
    this.sash = new Group();
    this.root.add(this.sash);
    box(this.sash, this.trim, [x + 0.02, x + 0.05], [bottom, 1.6], [middle - 0.02, middle + 0.02]);
    box(this.sash, this.trim, [x + 0.015, x + 0.05], [bottom, bottom + 0.05], [far, near]);
    box(this.sash, this.trim, [x + 0.02, x + 0.05], [1.57, 1.61], [far, near]);

    const slats = new InstancedMesh(new BoxGeometry(0.052, 0.003, near - far - 0.03), std(0x8f959e, 0.6), SLATS);
    slats.castShadow = true;
    slats.receiveShadow = true;
    slats.frustumCulled = false;
    this.slats = slats;
    this.setWindow(0);
    this.root.add(slats);
    for (const z of [near - 0.25, far + 0.25]) box(this.root, this.trim, [x - 0.015, x - 0.012], [bottom, top], [z - 0.002, z + 0.002]);
  }

  /** @param {number} open 0 shut .. 1 pushed right up, with the blinds shoved up ahead of it */
  setWindow(open) {
    if (open === this.windowOpen) return;
    this.windowOpen = open;
    const { near, far, bottom, top } = WINDOW;
    this.sash.position.y = open * 0.58;
    const low = bottom + 0.04 + open * 0.72;
    const dummy = new Object3D();
    for (let i = 0; i < SLATS; i++) {
      // Lifted from below, the bottom slats stack up and the top ones have not moved yet.
      const hung = bottom + 0.04 + (i / (SLATS - 1)) * (top - bottom - 0.08);
      dummy.position.set(ROOM.x - 0.012, Math.max(hung, low + i * 0.006), (near + far) / 2);
      // Slat 7 hangs crooked, as if someone had looked through it.
      const crooked = i === 7 ? 1 - open : 0;
      dummy.rotation.set(crooked * 0.035, 0, 0.42 + crooked * 0.35);
      dummy.updateMatrix();
      this.slats.setMatrixAt(i, dummy.matrix);
    }
    this.slats.instanceMatrix.needsUpdate = true;
  }

  #closet() {
    const { near, far, height, depth } = CLOSET;
    const x = -ROOM.x;
    const dark = std(0x2a2725, 1);
    box(this.root, dark, [x - depth - 0.05, x - depth], [0, height], [far, near]);
    box(this.root, dark, [x - depth, x - 0.12], [0, height], [far - 0.05, far]);
    box(this.root, dark, [x - depth, x - 0.12], [0, height], [near, near + 0.05]);
    box(this.root, dark, [x - depth, x - 0.12], [height, height + 0.05], [far, near]);
    for (const [a, b] of [[near, near + 0.08], [far - 0.08, far]]) box(this.root, this.trim, [x - 0.12, x + 0.03], [0, height + 0.08], [a, b]);
    box(this.root, this.trim, [x - 0.12, x + 0.03], [height, height + 0.08], [far, near]);

    this.closetHinge = new Group();
    this.closetHinge.position.set(x + 0.01, 0, far);
    this.root.add(this.closetHinge);

    const model = this.models.get('wardrobe');
    const door = model && findNode(model, 'door');
    if (model) {
      model.rotation.y = Math.PI / 2;
      model.position.set(x - 0.29, 0, (near + far) / 2);
      this.root.add(model);
      // One solid mesh has no door to swing, so the whole thing leans instead.
      this.wardrobe = door ? null : model;
      this.wardrobeDoor = door ? { node: door, rest: door.rotation.y, direction: hingeDirection(door) } : null;
      return;
    }

    const paint = std(0x6d6a66, 0.6);
    const width = near - far;
    box(this.closetHinge, paint, [-0.035, 0], [0.02, height - 0.01], [0.005, 0.1]);
    box(this.closetHinge, paint, [-0.035, 0], [0.02, height - 0.01], [width - 0.1, width - 0.005]);
    for (const [a, b] of [[0.02, 0.16], [1.0, 1.1], [height - 0.13, height - 0.01]]) box(this.closetHinge, paint, [-0.035, 0], [a, b], [0.1, width - 0.1]);
    const louvers = 44;
    const mesh = new InstancedMesh(new BoxGeometry(0.04, 0.005, width - 0.2), paint, louvers);
    mesh.castShadow = mesh.receiveShadow = true;
    const dummy = new Object3D();
    for (let i = 0; i < louvers; i++) {
      const upper = i >= louvers / 2;
      const t = (i % (louvers / 2)) / (louvers / 2 - 1);
      dummy.position.set(-0.018, upper ? 1.12 + t * (height - 1.27) : 0.18 + t * 0.8, width / 2);
      dummy.rotation.z = 0.85;
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    this.closetHinge.add(mesh);
    const pull = new Mesh(new SphereGeometry(0.02, 16, 12), std(0xb08a4a, 0.3, { metalness: 0.8 }));
    pull.position.set(0.02, 1.05, width - 0.05);
    this.closetHinge.add(pull);

    // Clothes on a rail, for the gap to be full of shapes.
    const random = seeded(9);
    for (let i = 0; i < 7; i++) {
      const cloth = new Mesh(new BoxGeometry(0.36, 0.95 + random() * 0.3, 0.05), std([0x15161c, 0x241a1a, 0x1c2420][i % 3], 1));
      cloth.position.set(x - 0.46, 1.3 - random() * 0.1, far + 0.12 + i * 0.105);
      cloth.rotation.y = (random() - 0.5) * 0.25;
      cloth.castShadow = cloth.receiveShadow = true;
      this.root.add(cloth);
    }
  }

  #bed() {
    this.bed = new Group();
    this.root.add(this.bed);
    const { halfWidth: w, head, foot, top } = BED;
    const model = this.models.get('bed');
    if (model) {
      model.position.z = (head + foot) / 2;
      this.bed.add(model);
      return;
    }
    box(this.bed, this.wood, [-w - 0.03, w + 0.03], [0.2, 0.33], [foot - 0.03, head]);
    for (const x of [-w + 0.03, w - 0.03]) for (const z of [foot + 0.04, head - 0.06]) box(this.bed, this.wood, [x - 0.04, x + 0.04], [0, 0.22], [z - 0.04, z + 0.04]);
    box(this.bed, std(0x8a8a88, 1), [-w, w], [0.32, top - 0.03], [foot, head]);
    box(this.bed, this.wood, [-w - 0.05, w + 0.05], [0.2, 1.3], [head, head + 0.05]);

    // Duvet: a grid draped over the mattress, with the player's legs under it.
    const nu = 110;
    const nv = 160;
    const reach = 1.2;
    const start = 0.45;
    const end = foot - 0.3;
    const position = [];
    const uv = [];
    const index = [];
    const drape = (u, z) => {
      const side = Math.max(0, Math.abs(u) - w);
      const over = Math.max(0, foot - z);
      let x = Math.sign(u) * (Math.min(Math.abs(u), w) + Math.min(0.045, side * 0.6));
      let y = top + 0.035;
      const legs = Math.exp(-(((Math.abs(u + 0.12) - 0.14) / 0.105) ** 2));
      const along = Math.min(1, Math.max(0, (z - foot - 0.1) / 0.3));
      y += legs * 0.085 * along;
      y += Math.exp(-(((Math.abs(u + 0.12) - 0.15) / 0.085) ** 2) - ((z - foot - 0.42) / 0.12) ** 2) * 0.07;
      const crease = fbm(u * 3.2 + 9, z * 2.6, 1);
      y += (Math.abs(crease * 2 - 1) - 0.4) * 0.085 + (fbm(u * 9, z * 8, 4) - 0.5) * 0.03;
      y -= side * 0.93;
      y -= Math.max(0, over - 0.03) * 0.95;
      const zz = Math.max(z, foot - 0.045 - over * 0.12) + (over > 0 ? Math.sin(u * 13) * 0.012 : 0);
      if (side > 0) x += Math.sign(u) * (fbm(z * 5, u * 2, 7) - 0.4) * 0.07 * Math.min(1, side * 5);
      return [x, y, zz];
    };
    for (let j = 0; j <= nv; j++) {
      const z = start + ((end - start) * j) / nv;
      for (let i = 0; i <= nu; i++) {
        const u = -reach + (2 * reach * i) / nu;
        const p = drape(u, z);
        // Turned-back edge near the player.
        if (j < 5) p[1] += Math.sin((j / 5) * Math.PI) * 0.035;
        position.push(...p);
        uv.push(i / nu, j / nv);
        if (i < nu && j < nv) {
          const a = j * (nu + 1) + i;
          index.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
        }
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const duvet = new Mesh(geometry, std(0x7f8794, 1, { side: DoubleSide, bumpMap: weave(), bumpScale: 0.4 }));
    duvet.castShadow = duvet.receiveShadow = true;
    this.bed.add(duvet);
  }

  #nightstand() {
    const stand = new Group();
    this.nightstand = stand;
    stand.rotation.y = -0.5;
    this.setUpright(0);
    this.root.add(stand);
    const model = this.models.get('nightstand');
    let top = 0.6;
    if (model) {
      stand.add(model);
      top = 0.56;
    } else {
      box(stand, this.wood, [-0.25, 0.25], [0.575, 0.6], [-0.21, 0.21]);
      box(stand, this.wood, [-0.23, 0.23], [0.16, 0.575], [-0.19, 0.18]);
      const front = std(0x38261b, 0.5);
      for (const [a, b] of [[0.19, 0.36], [0.385, 0.555]]) {
        box(stand, front, [-0.21, 0.21], [a, b], [0.18, 0.195]);
        const pull = new Mesh(new SphereGeometry(0.014, 12, 8), std(0xb08a4a, 0.3, { metalness: 0.8 }));
        pull.position.set(0, (a + b) / 2, 0.205);
        stand.add(pull);
      }
      for (const x of [-0.2, 0.2]) for (const z of [-0.16, 0.15]) box(stand, this.wood, [x - 0.02, x + 0.02], [0, 0.16], [z - 0.02, z + 0.02]);
    }
    this.clock = new AlarmClock();
    this.clock.group.position.set(-0.02, top, 0.06);
    stand.add(this.clock.group);
    const glass = new Mesh(
      new LatheGeometry([[0, 0], [0.028, 0], [0.033, 0.11], [0.03, 0.11], [0.026, 0.008], [0, 0.008]].map((p) => new Vector2(...p)), 24),
      std(0x9fb4c8, 0.05, { transparent: true, opacity: 0.28 }),
    );
    glass.position.set(0.2, top, -0.1);
    stand.add(glass);
  }

  #chair() {
    const chair = new Group();
    this.chair = chair;
    this.root.add(chair);
    const model = this.models.get('chair');
    if (model) {
      chair.add(model);
      return;
    }
    for (const x of [-0.2, 0.2]) {
      box(chair, this.wood, [x - 0.018, x + 0.018], [0, 0.46], [0.17, 0.206]);
      box(chair, this.wood, [x - 0.018, x + 0.018], [0, 1.05], [-0.2, -0.165]);
    }
    box(chair, this.wood, [-0.23, 0.23], [0.45, 0.485], [-0.21, 0.22]);
    for (const y of [0.62, 0.78, 0.95]) box(chair, this.wood, [-0.2, 0.2], [y, y + 0.055], [-0.195, -0.175]);
    // A coat over the back that looks a little too much like shoulders.
    const coat = new Mesh(new SphereGeometry(1, 40, 28), std(0x14151a, 1));
    const p = coat.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const fold = (fbm(x * 3 + 5, y * 2, z * 3) - 0.5) * 0.09;
      const wide = y > 0.3 ? 0.27 : 0.23;
      p.setXYZ(i, x * wide * (1 + fold * 2), y * 0.33 + fold * 0.6, z * 0.1 + fold);
    }
    coat.geometry.computeVertexNormals();
    coat.position.set(0, 0.86, -0.18);
    coat.castShadow = coat.receiveShadow = true;
    chair.add(coat);
    this.coat = coat;
  }

  #clutter() {
    const frame = new Group();
    frame.position.set(-0.75, 1.62, ROOM.front + 0.015);
    this.portrait = frame;
    this.root.add(frame);
    box(frame, this.wood, [-0.2, 0.2], [-0.26, 0.26], [-0.01, 0.012]);
    box(frame, std(0x4a4a48, 0.25), [-0.165, 0.165], [-0.225, 0.225], [0.01, 0.016]);
    const portrait = std(0x171719, 0.9);
    const face = new Mesh(new SphereGeometry(0.062, 20, 16), portrait);
    face.scale.set(0.85, 1.15, 0.05);
    face.position.set(0, 0.05, 0.016);
    const bust = new Mesh(new SphereGeometry(0.13, 20, 16), portrait);
    bust.scale.set(1, 0.8, 0.03);
    bust.position.set(0, -0.13, 0.016);
    frame.add(face, bust);
    // Too wide, and too low on the face. Only there once the portrait has noticed the player.
    this.portraitEyes = new Group();
    for (const x of [-0.021, 0.021]) {
      const eye = new Mesh(new SphereGeometry(0.0075, 12, 10), new MeshBasicMaterial({ color: 0xb9b3a0, fog: false }));
      eye.position.set(x, 0.052, 0.021);
      eye.scale.z = 0.3;
      this.portraitEyes.add(eye);
    }
    frame.add(this.portraitEyes);

    const rug = new Mesh(new CylinderGeometry(0.85, 0.85, 0.012, 48), std(0x3a2a2c, 1));
    rug.scale.set(1.2, 1, 0.75);
    rug.position.set(0.1, 0.004, -2.75);
    rug.receiveShadow = true;
    this.root.add(rug);

    // A child's nightlight, low on the far wall. The first light to go.
    const plug = new Group();
    plug.position.copy(ANCHORS.nightlight);
    this.root.add(plug);
    box(plug, this.trim, [-0.04, 0.04], [-0.06, 0.06], [0, 0.012], false);
    this.nightlightGlow = new MeshBasicMaterial({ fog: false });
    const shade = new Mesh(new SphereGeometry(0.034, 20, 14), this.nightlightGlow);
    shade.scale.set(1, 1.25, 0.7);
    shade.position.set(0, 0.01, 0.028);
    plug.add(shade);

    const lampShade = new Mesh(new TorusGeometry(0.12, 0.05, 16, 32), std(0x6a6864, 0.8));
    lampShade.rotation.x = Math.PI / 2;
    lampShade.position.set(0, ROOM.height - 0.06, -2.3);
    this.root.add(lampShade);
  }

  #lights() {
    // Barely there: corners should stay black, so shapes are only guessed at.
    this.ambient = new HemisphereLight(0x4a68a8, 0x0c0810, ROOM_LIGHT.ambient[0]);
    this.root.add(this.ambient);

    const target = new Vector3(ROOM.x, (WINDOW.top + WINDOW.bottom) / 2, (WINDOW.near + WINDOW.far) / 2);
    this.moon = new SpotLight(0x9fc0ff, ROOM_LIGHT.moon[0], 0, 0.155, 0.25, 0);
    this.moon.position.copy(target).addScaledVector(MOON_DIRECTION, -7);
    this.moon.target.position.copy(target);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    this.moon.shadow.camera.near = 5;
    this.moon.shadow.camera.far = 13;
    this.moon.shadow.bias = -0.0004;
    this.moon.shadow.normalBias = 0.01;
    this.moon.shadow.radius = 2.5;
    this.root.add(this.moon, this.moon.target);

    // Soft return of the moonlight off the far side of the room.
    this.bounce = new SpotLight(0x5f86d0, ROOM_LIGHT.bounce[0], 5.5, 0.85, 1, 1.5);
    this.bounce.position.set(1.7, 1.9, -2.5);
    this.bounce.target.position.set(-1.4, 0.2, -2.7);
    this.root.add(this.bounce, this.bounce.target);

    this.nightlight = new PointLight(0xffa04a, 0, 3, 1.5);
    this.nightlight.position.copy(ANCHORS.nightlight).add(new Vector3(0, 0.06, 0.14));
    this.root.add(this.nightlight);

    this.hallLight = new SpotLight(0xffa860, 0, 9, 0.62, 0.35, 0.9);
    this.hallLight.position.set(0.62, 1.95, -6.5);
    this.hallLight.target.position.set(0.55, 0.5, -2.6);
    this.hallLight.castShadow = true;
    this.hallLight.shadow.mapSize.set(1024, 1024);
    this.hallLight.shadow.camera.near = 0.3;
    this.hallLight.shadow.camera.far = 8;
    this.hallLight.shadow.bias = -0.0008;
    this.hallLight.shadow.normalBias = 0.02;
    this.hallLight.shadow.radius = 2.5;
    this.root.add(this.hallLight, this.hallLight.target);

    this.#branch();
    this.#shaft();
  }

  /** A bare branch outside the glass. Its shadow is a hand that never stops crawling over the bed. */
  #branch() {
    const random = seeded(31);
    const twigs = [];
    const grow = (from, angle, length, width) => {
      const to = [from[0] + Math.cos(angle) * length, from[1] + Math.sin(angle) * length];
      // Drawn in the plane of the window: across it is -Z, up it is +Y.
      twigs.push(new CylinderGeometry(width * 0.6, width, length, 6).rotateX(angle - Math.PI / 2).translate(0, (from[1] + to[1]) / 2, -(from[0] + to[0]) / 2));
      if (length < 0.13) return;
      for (const side of [-1, 0.25, 1]) grow(to, angle + side * (0.35 + random() * 0.3), length * (0.62 + random() * 0.16), width * 0.62);
    };
    grow([0, 0], 0.35, 0.42, 0.02);
    this.branch = new Mesh(mergeGeometries(twigs), std(0x05070b, 1));
    this.branch.castShadow = true;
    this.branch.position.set(ROOM.x + 0.45, 1.62, WINDOW.near + 0.12);
    this.root.add(this.branch);
  }

  /** Lamplight hanging in the air of the open doorway, for something to be a silhouette against. */
  #shaft() {
    const slices = 9;
    const reach = 1.9;
    const position = [];
    const coord = [];
    const index = [];
    for (let i = 0; i < slices; i++) {
      const t = i / (slices - 1);
      const grow = 1 + t * 0.35;
      const middle = (DOOR.left + DOOR.right) / 2 - t * 0.22;
      const half = ((DOOR.right - DOOR.left) / 2) * grow;
      const base = i * 4;
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        position.push(middle + (u * 2 - 1) * half, v * DOOR.height * (1 - t * 0.12), ROOM.front + 0.06 + t * reach);
        coord.push(u, v, t);
      }
      index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute('coord', new BufferAttribute(new Float32Array(coord), 3));
    geometry.setIndex(index);
    this.shaft = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uLight: { value: 0 }, uOpen: { value: 0 } },
      vertexShader: 'attribute vec3 coord; varying vec3 vC; void main(){ vC = coord; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec3 vC; uniform float uLight, uOpen;
        void main(){
          // The door hangs on the right, so the light widens from the left.
          float soft = 0.05 + vC.z * 0.28;
          float across = smoothstep(0.0, soft, vC.x) * smoothstep(uOpen + soft * 0.5, uOpen - soft, vC.x);
          float up = smoothstep(1.0, 0.94 - vC.z * 0.3, vC.y);
          float fall = pow(1.0 - vC.z, 1.6);
          gl_FragColor = vec4(vec3(1.0, 0.52, 0.2) * across * up * fall * uLight * 0.028, 1.0);
        }`,
    });
    const mesh = new Mesh(geometry, this.shaft);
    mesh.frustumCulled = false;
    this.root.add(mesh);
  }

  /** Moonbeams through the blinds, drifting dust, and plaster that falls from the ceiling. */
  #air() {
    const sheets = 12;
    const length = 3.7;
    const { near, far, bottom, top } = WINDOW;
    const position = [];
    const coord = [];
    const index = [];
    for (let i = 0; i < sheets; i++) {
      const y = bottom + 0.06 + ((i + 0.5) / sheets) * (top - bottom - 0.1);
      const a = [ROOM.x - 0.05, y, far + 0.04];
      const b = [ROOM.x - 0.05, y, near - 0.04];
      const base = position.length / 3;
      for (const p of [a, b]) {
        position.push(...p);
        position.push(...p.map((v, k) => v + MOON_DIRECTION.getComponent(k) * length));
      }
      coord.push(0, 0, i, 1, 0, i, 0, 1, i, 1, 1, i);
      index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    const beams = new BufferGeometry();
    beams.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    beams.setAttribute('coord', new BufferAttribute(new Float32Array(coord), 3));
    beams.setIndex(index);
    this.beams = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uStrength: { value: 0.085 } },
      vertexShader: 'attribute vec3 coord; varying vec3 vC; varying vec3 vW; void main(){ vC = coord; vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec3 vC; varying vec3 vW; uniform float uTime, uStrength;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }
        float n(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
        void main(){
          float edge = smoothstep(0.0, 0.05 + vC.x * 0.2, vC.y) * smoothstep(1.0, 0.95 - vC.x * 0.2, vC.y);
          float bar = 1.0 - smoothstep(0.012, 0.022, abs(vC.y - 0.5)) * 1.0;
          float smoke = 0.45 + n(vW * 2.2 + vec3(uTime * 0.05, -uTime * 0.03, uTime * 0.04)) * 0.9;
          float fall = pow(1.0 - vC.x, 1.25) * smoothstep(0.0, 0.04, vC.x);
          gl_FragColor = vec4(vec3(0.42, 0.60, 1.0) * edge * (1.0 - bar * 0.6) * smoke * fall * uStrength, 1.0);
        }`,
    });
    const beamMesh = new Mesh(beams, this.beams);
    beamMesh.frustumCulled = false;
    this.root.add(beamMesh);

    this.dust = this.#particles(260, (r) => {
      const t = r() * 3.3;
      return [
        ROOM.x - 0.1 + MOON_DIRECTION.x * t,
        bottom + r() * (top - bottom) + MOON_DIRECTION.y * t,
        far + r() * (near - far) + MOON_DIRECTION.z * t,
      ];
    }, `
      p.x += sin(uTime * 0.13 + aSeed * 40.0) * 0.12;
      p.y += sin(uTime * 0.17 + aSeed * 90.0) * 0.10;
      p.z += cos(uTime * 0.11 + aSeed * 70.0) * 0.12;
      vA = 0.35 + 0.35 * sin(uTime * 0.6 + aSeed * 60.0);`, [0.55, 0.7, 1.0], 9);

    this.plaster = this.#particles(150, (r) => [(r() - 0.5) * 0.9, ROOM.height, -1.2 + (r() - 0.5) * 0.8], `
      float t = max(0.0, uFall - aSeed * 0.9);
      p.y -= t * t * 2.6; p.x += (aSeed - 0.5) * t * 0.2;
      vA = step(0.001, t) * step(0.55, p.y) * 0.8;`, [0.6, 0.62, 0.66], 14);
    this.plaster.uniforms.uFall.value = 0;
    this.falling = false;
  }

  #particles(count, place, motion, color, size) {
    const random = seeded(count);
    const position = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      position.set(place(random), i * 3);
      seed[i] = random();
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('aSeed', new BufferAttribute(seed, 1));
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uFall: { value: 0 }, uLight: { value: 1 } },
      vertexShader: `attribute float aSeed; varying float vA; uniform float uTime, uFall;
        void main(){ vec3 p = position; ${motion}
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = ${size.toFixed(1)} * (0.4 + aSeed * 0.6) / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; uniform float uLight; void main(){ float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vec3(${color.join(',')}) * smoothstep(0.5, 0.1, d) * vA * uLight * 0.5, 1.0); }`,
    });
    const points = new Points(geometry, material);
    points.frustumCulled = false;
    this.root.add(points);
    return material;
  }

  /** Slides the nightstand toward the foot of the bed on narrow screens, to keep the clock in view. */
  setUpright(upright) {
    this.nightstand.position.set(MathUtils.lerp(1.16, 1.06, upright), 0, MathUtils.lerp(-1.5, -2.0, upright));
  }

  /** @param {number} open 0 shut, 1 wide */
  setDoor(open) {
    this.doorHinge.rotation.y = open * SWING.door;
    this.doorOpen = open;
  }

  setCloset(open, shake = 0) {
    this.closetHinge.rotation.y = open * SWING.closet + shake * 0.03;
    if (this.wardrobeDoor) {
      const { node, rest, direction } = this.wardrobeDoor;
      node.rotation.y = rest + direction * (open * SWING.closet + shake * 0.03);
    }
    if (this.wardrobe) this.wardrobe.rotation.z = Math.min(open, 0.3) * 0.12 + shake * 0.02;
  }

  setHall(level, feet) {
    const light = level * this.power.hall;
    const open = this.doorOpen ?? 0;
    this.spill.uniforms.uLight.value = light * Math.max(0, 1 - open * 4);
    this.spill.uniforms.uFeet.value = feet;
    this.hallMaterial.color.setScalar(light * 0.85);
    this.hallLight.intensity = light * 24;
    this.shaft.uniforms.uLight.value = light * Math.min(1, open * 3);
    this.shaft.uniforms.uOpen.value = Math.min(1, open * 1.5);
  }

  /**
   * Drains the room as it gets closer. What is left on is scaled by `power`, so the clock ends up alone.
   * @param {number} dread 0 calm .. 1 it has you
   * @param {number} pulse 0..1, the heartbeat
   */
  setDread(dread, pulse) {
    const level = ([calm, worst]) => MathUtils.lerp(calm, worst, dread);
    const { moon, nightlight } = this.power;
    this.ambient.intensity = level(ROOM_LIGHT.ambient) * (this.glow ?? 1) * (0.6 + moon * 0.4);
    this.moon.intensity = level(ROOM_LIGHT.moon) * moon;
    this.bounce.intensity = level(ROOM_LIGHT.bounce) * moon;
    this.beams.uniforms.uStrength.value = level(ROOM_LIGHT.beams) * moon * (1 - this.windowOpen * 0.75);
    this.dust.uniforms.uLight.value = moon;
    this.sky.color.setRGB(0.95, 1, 1.15).multiplyScalar(0.05 + moon * 0.95);
    this.nightlight.intensity = level(ROOM_LIGHT.nightlight) * nightlight;
    this.nightlightGlow.color.setRGB(1.5, 0.72, 0.24).multiplyScalar(0.03 + nightlight * 0.97);
    this.clock.light.intensity = level(ROOM_LIGHT.clock) * (1 + pulse * dread * 0.7);
  }

  /**
   * Puts the furniture where it belongs, except for what has gone wrong so far.
   * @param {string[]} wrongs keys of WRONGS in paths.js. The closet is opened by the world.
   */
  setWrongs(wrongs) {
    const has = (name) => wrongs.includes(name);
    // From the corner to the foot of the bed, turned to face the player.
    this.chair.position.set(...(has('chair') ? [-0.72, 0, -2.7] : [-1.45, 0, -3.72]));
    this.chair.rotation.y = has('chair') ? 0.25 : 0.55;
    if (this.coat) this.coat.visible = !has('coat');
    this.portrait.rotation.z = has('portrait') ? -0.16 : 0.05;
    this.portraitEyes.visible = has('portrait');
    this.clock.setMirrored(has('clock'));
  }

  dropPlaster(on) {
    this.falling = on;
    this.plaster.uniforms.uFall.value = 0;
  }

  update(dt) {
    this.time += dt;
    this.beams.uniforms.uTime.value = this.time;
    this.dust.uniforms.uTime.value = this.time;
    this.spill.uniforms.uTime.value = this.time;
    this.branch.rotation.x = Math.sin(this.time * 0.31) * 0.07 + Math.sin(this.time * 0.83) * 0.025;
    if (this.falling) this.plaster.uniforms.uFall.value += dt;
  }
}
