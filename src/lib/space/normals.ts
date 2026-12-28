import type { Mesh } from "./geometry";

/** The corners of every triangle, one after another, and which way the shape faces at each. */
export interface Corners {
  positions: Float32Array;
  normals: Float32Array;
}

/**
 * Works out how a shape is to be lit: smooth across curves, and sharp where two
 * faces meet at more than an angle. It runs with every step of a drag that
 * changes a shape, so it makes no objects, and writes into the arrays it wrote
 * into before if they still fit.
 */
export function cornersOf({ points, triangles }: Mesh, angle: number, into?: Corners): Corners {
  const count = triangles.length * 9;
  const { positions, normals } = into?.positions.length === count ? into : { positions: new Float32Array(count), normals: new Float32Array(count) };
  const place = weld(points);
  const faces = new Float64Array(triangles.length * 3);
  const starts = new Uint32Array(points.length + 1);
  triangles.forEach((triangle, t) => {
    const [a, b, c] = [points[triangle[0]]!, points[triangle[1]]!, points[triangle[2]]!];
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const long = Math.sqrt(x * x + y * y + z * z) || 1;
    faces[t * 3] = x / long;
    faces[t * 3 + 1] = y / long;
    faces[t * 3 + 2] = z / long;
    for (let k = 0; k < 3; k += 1) starts[place[triangle[k]!]! + 1]! += 1;
  });
  for (let i = 1; i < starts.length; i += 1) starts[i]! += starts[i - 1]!;
  /** The triangles round each place, one place after another. */
  const around = new Uint32Array(triangles.length * 3);
  const next = starts.slice();
  triangles.forEach((triangle, t) => {
    for (let k = 0; k < 3; k += 1) around[next[place[triangle[k]!]!]!++] = t;
  });
  const limit = Math.cos((angle * Math.PI) / 180);
  triangles.forEach((triangle, t) => {
    const [fx, fy, fz] = [faces[t * 3]!, faces[t * 3 + 1]!, faces[t * 3 + 2]!];
    for (let k = 0; k < 3; k += 1) {
      const p = points[triangle[k]!]!;
      const at = place[triangle[k]!]!;
      let [x, y, z] = [0, 0, 0];
      for (let i = starts[at]!; i < starts[at + 1]!; i += 1) {
        const g = around[i]! * 3;
        const [gx, gy, gz] = [faces[g]!, faces[g + 1]!, faces[g + 2]!];
        if (fx * gx + fy * gy + fz * gz < limit) continue;
        x += gx;
        y += gy;
        z += gz;
      }
      const long = Math.sqrt(x * x + y * y + z * z) || 1;
      const o = t * 9 + k * 3;
      positions[o] = p[0];
      positions[o + 1] = p[1];
      positions[o + 2] = p[2];
      normals[o] = x / long;
      normals[o + 1] = y / long;
      normals[o + 2] = z / long;
    }
  });
  return { positions, normals };
}

/** For each point, the first one that is in the same place. */
function weld(points: Mesh["points"]): Uint32Array {
  let reach = 0;
  for (const p of points) reach = Math.max(reach, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
  const fine = 1e6 / (reach || 1);
  let room = 16;
  while (room < points.length * 2) room *= 2;
  const table = new Int32Array(room).fill(-1);
  const keys = new Int32Array(points.length * 3);
  const first = new Uint32Array(points.length);
  points.forEach((p, i) => {
    const [x, y, z] = [Math.round(p[0] * fine), Math.round(p[1] * fine), Math.round(p[2] * fine)];
    keys[i * 3] = x;
    keys[i * 3 + 1] = y;
    keys[i * 3 + 2] = z;
    let slot = ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0) & (room - 1);
    for (;;) {
      const other = table[slot]!;
      if (other < 0) {
        table[slot] = i;
        first[i] = i;
        return;
      }
      if (keys[other * 3] === x && keys[other * 3 + 1] === y && keys[other * 3 + 2] === z) {
        first[i] = other;
        return;
      }
      slot = (slot + 1) & (room - 1);
    }
  });
  return first;
}
