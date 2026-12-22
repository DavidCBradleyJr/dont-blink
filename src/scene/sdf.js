import { BufferAttribute, BufferGeometry } from 'three';

/** Signed distance helpers plus a small surface-nets mesher, used to sculpt the fallback figure. */

export const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/** Smoothly carves b out of a. */
export const carve = (a, b, k) => -smin(-a, b, k);

export const sphere = (x, y, z, c, r) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r;

export const ellipsoid = (x, y, z, c, r) => {
  const px = (x - c[0]) / r[0];
  const py = (y - c[1]) / r[1];
  const pz = (z - c[2]) / r[2];
  const k0 = Math.hypot(px, py, pz);
  if (k0 < 1e-6) return -Math.min(r[0], r[1], r[2]);
  const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  return (k0 * (k0 - 1)) / k1;
};

/** Capsule from a to b with a different radius at each end. */
export const limb = (x, y, z, a, b, ra, rb = ra) => {
  const bx = b[0] - a[0];
  const by = b[1] - a[1];
  const bz = b[2] - a[2];
  const px = x - a[0];
  const py = y - a[1];
  const pz = z - a[2];
  const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
};

/**
 * Meshes the zero surface of `sdf` inside a box (naive surface nets).
 * @param {(x:number,y:number,z:number)=>number} sdf
 * @param {(x:number,y:number,z:number)=>[number,number,number]} color linear RGB per vertex
 */
export function meshSdf(sdf, { min, max, cell, color }) {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const field = new Float32Array(nx * ny * nz);
  const at = (i, j, k) => i + nx * (j + ny * k);

  // Distances are used to skip along x where the surface is provably far away.
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      const y = min[1] + j * cell;
      const z = min[2] + k * cell;
      for (let i = 0; i < nx; ) {
        const d = sdf(min[0] + i * cell, y, z);
        const skip = Math.max(1, Math.floor((Math.abs(d) * 0.5) / cell) - 1);
        for (let s = 0; s < skip && i < nx; s++, i++) field[at(i, j, k)] = d;
      }
    }
  }

  const positions = [];
  const colors = [];
  const normals = [];
  const indices = [];
  const vertex = new Int32Array(field.length).fill(-1);
  const e = cell * 0.5;

  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let count = 0;
        const cross = (x0, y0, z0, x1, y1, z1) => {
          const a = field[at(i + x0, j + y0, k + z0)];
          const b = field[at(i + x1, j + y1, k + z1)];
          if (a < 0 === b < 0) return;
          const t = a / (a - b);
          sx += x0 + (x1 - x0) * t;
          sy += y0 + (y1 - y0) * t;
          sz += z0 + (z1 - z0) * t;
          count++;
        };
        for (let a = 0; a < 2; a++) {
          for (let b = 0; b < 2; b++) {
            cross(0, a, b, 1, a, b);
            cross(a, 0, b, a, 1, b);
            cross(a, b, 0, a, b, 1);
          }
        }
        if (!count) continue;
        const x = min[0] + (i + sx / count) * cell;
        const y = min[1] + (j + sy / count) * cell;
        const z = min[2] + (k + sz / count) * cell;
        vertex[at(i, j, k)] = positions.length / 3;
        positions.push(x, y, z);
        const gx = sdf(x + e, y, z) - sdf(x - e, y, z);
        const gy = sdf(x, y + e, z) - sdf(x, y - e, z);
        const gz = sdf(x, y, z + e) - sdf(x, y, z - e);
        const gl = Math.hypot(gx, gy, gz) || 1;
        normals.push(gx / gl, gy / gl, gz / gl);
        colors.push(...color(x, y, z));
      }
    }
  }

  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) indices.push(a, c, b, a, d, c);
    else indices.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const inside = field[at(i, j, k)] < 0;
        if (inside !== field[at(i + 1, j, k)] < 0) {
          quad(vertex[at(i, j - 1, k - 1)], vertex[at(i, j, k - 1)], vertex[at(i, j, k)], vertex[at(i, j - 1, k)], !inside);
        }
        if (inside !== field[at(i, j + 1, k)] < 0) {
          quad(vertex[at(i - 1, j, k - 1)], vertex[at(i - 1, j, k)], vertex[at(i, j, k)], vertex[at(i, j, k - 1)], !inside);
        }
        if (inside !== field[at(i, j, k + 1)] < 0) {
          quad(vertex[at(i - 1, j - 1, k)], vertex[at(i, j - 1, k)], vertex[at(i, j, k)], vertex[at(i - 1, j, k)], !inside);
        }
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setIndex(indices);
  return geometry;
}
