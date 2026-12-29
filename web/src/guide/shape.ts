// The symbol of the brand as a solid: a hollow ball cut in the two halves of the Q, with the star between them.
// It is a distance function turned into a mesh when the page opens, so there is no 3D file to download.
import { BufferAttribute, BufferGeometry } from "three";

/** Units of the brand files in one unit of the scene: the radius of the Q. */
const R = 44;
/** Distance to the solid. The flat part does not change with the depth, so it can be passed in instead of measured again. */
interface Solid { flat(x: number, y: number): number; at(x: number, y: number, z: number, flat: number): number }
type Point = [number, number];

function curve(a: Point, control: Point, b: Point, steps = 9): Point[] {
  return Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps, s = 1 - t;
    return [s * s * a[0] + 2 * s * t * control[0] + t * t * b[0], s * s * a[1] + 2 * s * t * control[1] + t * t * b[1]];
  });
}
/** Each half without its round edge, which the ball gives. Same numbers as the logo, with y up. */
const TOP: Point[] = [[31, 2], ...curve([31, 2], [0.95, 6.95], [-4, 37]), ...curve([-4, 37], [-8.95, 6.95], [-39, 2]), [-160, 2], [-160, 160], [160, 160], [160, 2]];
const BOTTOM: Point[] = TOP.map(([x, y]) => [-x, -y]);

/** Distance to the edge of a flat outline, negative inside. */
function outline(points: Point[]): (x: number, y: number) => number {
  const sides = points.map(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length]!;
    return { ax, ay, dx: bx - ax, dy: by - ay, length: (bx - ax) ** 2 + (by - ay) ** 2 };
  });
  return (x, y) => {
    let near = Infinity, inside = false;
    for (const { ax, ay, dx, dy, length } of sides) {
      const px = x - ax, py = y - ay, t = Math.min(1, Math.max(0, (px * dx + py * dy) / length));
      near = Math.min(near, (px - dx * t) ** 2 + (py - dy * t) ** 2);
      if (ay > y !== ay + dy > y && px < (dx * py) / dy) inside = !inside;
    }
    return inside ? -Math.sqrt(near) : Math.sqrt(near);
  };
}
const smooth = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + (h * h * k) / 4; };

const HOLLOW = 31;
export const CORE = 27 / R;

function half(points: Point[], side: 1 | -1): Solid {
  const at = (x: number, y: number, z: number, flat: number) => {
    const ball = Math.hypot(x + 4 * side, y - 2 * side, z) - R;
    let d = smooth(smooth(ball, flat, 4), HOLLOW - Math.hypot(x, y, z), 3);
    if (side < 0) {
      // The tail of the Q.
      const qx = Math.abs(x - 30) - 15, qy = Math.abs(y + 39.5) - 1.5, qz = Math.abs(z) - 9;
      const tail = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - 5;
      d = -smooth(-d, -Math.max(tail, HOLLOW + 2 - Math.hypot(x, y, z)), 9);
    }
    return d;
  };
  return { flat: outline(points), at };
}

/** Lets the page answer when the work has already taken half a frame. */
let since = 0;
async function breathe(): Promise<void> {
  if (performance.now() - since < 8) return;
  await new Promise<void>((done) => setTimeout(done));
  since = performance.now();
}

/** Surface nets: one vertex in every cell the surface crosses, moved onto it. */
async function mesh(solid: Solid, other: Solid, low: [number, number, number], high: [number, number, number], step: number): Promise<BufferGeometry> {
  const [nx, ny, nz] = low.map((v, i) => Math.ceil((high[i]! - v) / step) + 1) as [number, number, number];
  const grid = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  for (let j = 0; j < ny; j++) { await breathe(); for (let i = 0; i < nx; i++) {
    const x = low[0] + i * step, y = low[1] + j * step, flat = solid.flat(x, y);
    for (let k = 0; k < nz; k++) grid[at(i, j, k)] = solid.at(x, y, low[2] + k * step, flat);
  } }
  const cell = new Int32Array(nx * ny * nz).fill(-1), places: number[] = [], normals: number[] = [], shade: number[] = [], edge: number[] = [], faces: number[] = [];
  const field = (x: number, y: number, z: number) => solid.at(x, y, z, solid.flat(x, y));
  const slope = (x: number, y: number, z: number, flat: number) => {
    const e = 0.35, g = [field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), solid.at(x, y, z + e, flat) - solid.at(x, y, z - e, flat)];
    const l = Math.hypot(g[0]!, g[1]!, g[2]!) || 1;
    return g.map((v) => v / l);
  };
  const room = (x: number, y: number, z: number) => Math.min(field(x, y, z), Math.hypot(x, y, z) - CORE * R, other.at(x, y, z, other.flat(x, y)));
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) { await breathe(); for (let i = 0; i < nx - 1; i++) {
    let sum = [0, 0, 0], hits = 0;
    const corner = (n: number) => grid[at(i + (n & 1), j + ((n >> 1) & 1), k + (n >> 2))]!;
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      if (a & bit) continue;
      const va = corner(a), vb = corner(a | bit);
      if (va < 0 === vb < 0) continue;
      const t = va / (va - vb);
      sum = [0, 1, 2].map((n) => sum[n]! + ((a >> n) & 1) + (bit === 1 << n ? t : 0));
      hits++;
    }
    if (!hits) continue;
    let p = [low[0] + (i + sum[0]! / hits) * step, low[1] + (j + sum[1]! / hits) * step, low[2] + (k + sum[2]! / hits) * step];
    const flat = solid.flat(p[0]!, p[1]!), n = slope(p[0]!, p[1]!, p[2]!, flat), off = solid.at(p[0]!, p[1]!, p[2]!, flat);
    if (Math.abs(off) < step) p = p.map((v, a) => v - n[a]! * off);
    // How much of the sky each point sees: the light that makes the two halves look like they fit together.
    let dark = 0;
    for (const [far, weight] of [[2.5, 0.6], [9, 0.4]] as const) dark += weight * Math.max(0, 1 - room(p[0]! + n[0]! * far, p[1]! + n[1]! * far, p[2]! + n[2]! * far) / far);
    cell[at(i, j, k)] = places.length / 3;
    places.push(p[0]! / R, p[1]! / R, p[2]! / R);
    normals.push(...n);
    const light = 1 - 0.85 * Math.min(1, dark);
    shade.push(light, light, light);
    edge.push(-flat);
  } }
  for (let k = 1; k < nz - 1; k++) { await breathe(); for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const inside = grid[at(i, j, k)]! < 0;
    for (const [next, u, v] of [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]]] as const) {
      if (inside === grid[at(i + next[0], j + next[1], k + next[2])]! < 0) continue;
      const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => cell[at(i - a! * u[0] - b! * v[0], j - a! * u[1] - b! * v[1], k - a! * u[2] - b! * v[2])]!);
      const [a, b, c, d] = inside ? q : [q[3], q[2], q[1], q[0]];
      faces.push(a!, b!, c!, a!, c!, d!);
    }
  } }
  const made = new BufferGeometry();
  made.setAttribute("position", new BufferAttribute(new Float32Array(places), 3));
  made.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  made.setAttribute("color", new BufferAttribute(new Float32Array(shade), 3));
  made.setAttribute("edge", new BufferAttribute(new Float32Array(edge), 1));
  made.setIndex(faces);
  return made;
}

export async function halves(step: number): Promise<{ top: BufferGeometry; bottom: BufferGeometry }> {
  const a = half(TOP, 1), b = half(BOTTOM, -1);
  return { top: await mesh(a, b, [-51, -1, -47], [43, 50, 47], step), bottom: await mesh(b, a, [-43, -50, -47], [54, 1, 47], step) };
}
