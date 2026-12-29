// The guided tour. Every section of the page has a stage, an empty box that says where things stand. Where
// everybody is depends only on the scroll, so it can be read forwards and backwards.
import * as T from "three";
import { PAID, paidAt } from "./pace.ts";
import { blocks, coins, COUNT, vault } from "./props.ts";
import { blend, type Pose, quark, REST } from "./quark.ts";
import { studio } from "./studio.ts";

export type Scene = "hero" | "problem" | "cap" | "pay" | "back" | "perch" | "closing";
interface Stage { scene: Scene; element: HTMLElement; section: HTMLElement; pinned: boolean; holds: boolean }
interface Spot { x: number; y: number; unit: number }

/** One unit of the scene is 100 pixels of the page. */
const UNIT = 100, FOV = 22;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number, from = 0, to = 1) => { const t = clamp((v - from) / (to - from)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
type Place = { at: T.Vector3; size: number; turn: number };
const place = (x: number, y: number, z: number, size: number, turn = 0): Place => ({ at: new T.Vector3(x, y, z), size, turn });

/** The size of each stage in its own units, wide and high. Everything in it is drawn inside. */
const ROOM: Record<Scene, [number, number]> = { hero: [2, 2], problem: [9, 8.4], cap: [9, 8.4], pay: [9, 8.4], back: [9, 8.4], perch: [2.6, 2.6], closing: [7, 4.6] };
const BLOCK_X = (i: number) => (i - (COUNT - 1) / 2) * 1.16;

function actor(scene: Scene, p: number, time: number, side: number): Pose {
  switch (scene) {
    case "hero": return { ...REST, size: 1.08, open: 0.3, hands: 0.9, left: [-1.3, -0.62, 0.5], right: [1.12, 1.2 + Math.sin(time * 5) * 0.05 * (Math.sin(time * 0.8) > 0.2 ? 1 : 0), 0.4] };
    case "problem": return { ...REST, x: 0, y: 1.75, size: 1.55, open: 0.34, nod: -0.42 * ease(p, 0, 0.2), mood: -ease(p, 0.45, 0.65), left: [-1.35, -0.75, 0.7], right: [1.35, -0.75, 0.7] };
    case "cap": { const busy = Math.sin(time * 3) * 0.06; return { ...REST, x: -2.15, y: 0.5, size: 1.5, turn: 0.55, open: 0.4, mood: ease(p, 0.72, 0.85), left: [-1.2, -0.7, 0.6], right: [1.5, 0.35 + busy, 0.55] }; }
    case "pay": {
      const now = Math.min(PAID - 1, Math.max(0, Math.floor((p - 0.05) / 0.19)));
      return { ...REST, x: -1.7, y: 1.7, size: 1.4, turn: mix(-0.35, 0.3, ease(p, 0.1, 0.75)), nod: -0.4, open: 0.4, mood: ease(p, 0.82, 0.9), left: [-1.3, -0.6, 0.6], right: [0.9 + now * 0.24, -1.05, 0.8] };
    }
    case "back": return { ...REST, x: 0, y: 1.55, size: 1.6, nod: -0.12, open: mix(0.4, 0.95, ease(p, 0.35, 0.6)), mood: ease(p, 0.4, 0.55), left: mixAll([-1.3, -0.7, 0.6], [-1.5, 0.25, 0.5], ease(p, 0.3, 0.6)), right: mixAll([1.3, -0.7, 0.6], [1.5, 0.25, 0.5], ease(p, 0.3, 0.6)) };
    case "perch": return { ...REST, y: 0.1, size: 1, turn: -0.5 * side, nod: -0.22, open: 0.32, left: [-1.32, -0.3, 0.6], right: [1.32, -0.3, 0.6] };
    case "closing": return { ...REST, y: 0.1, size: 1.75, open: 0.6, mood: 0.85, left: [-1.5, 0.1, 0.5], right: [1.5, 0.1, 0.5] };
  }
}
const mixAll = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

const ORBIT = (i: number, n: number, time: number, wide: number, y: number): Place => {
  const a = time * 0.5 + (i / n) * Math.PI * 2;
  return place(Math.cos(a) * wide, y + Math.sin(a) * wide * 0.2, Math.sin(a) * wide * 0.8, 0.62, Math.sin(a * 2 + time) * 0.7);
};
const VAULT = { cap: [2.35, 0.1] as const, pay: [2.9, 1.95] as const };

function coinAt(scene: Scene, i: number, p: number, time: number): Place {
  switch (scene) {
    case "problem": {
      if (i > 2) return place(BLOCK_X(i), -1, 0, 0);
      // Each one goes into its block and is never seen again.
      const x = (i - 1) * 2.4, t = clamp((p - 0.12 - i * 0.16) / 0.2);
      return place(mix((i - 1) * 1.15, x, ease(t)), mix(0.1, -2.45, t * t), mix(1.5, 0.2, t), 0.95 * (1 - ease(t, 0.72, 1)), Math.sin(time * 1.4 + i) * 0.5 + t * 5);
    }
    case "cap": {
      const t = clamp((p - 0.06 - i * 0.075) / 0.17), [vx, vy] = VAULT.cap, y = vy - 1.56 + i * 0.52;
      const over = 4 * t * (1 - t);
      return place(mix(-0.35, vx, ease(t)), mix(0.9 + Math.sin(time * 2 + i) * 0.05, y, t < 0.6 ? ease(t, 0, 0.6) * 0.1 : ease(t, 0.6, 1)) + (t < 1 ? over * (2.7 - y * 0.25) : 0), mix(1.1, 0, t), ease(t, 0, 0.12) * mix(0.98, 0.6, ease(t, 0.5, 1)), t * Math.PI * 2 + Math.sin(time * 0.9 + i * 0.8) * 0.45);
    }
    case "pay": {
      const [vx, vy] = VAULT.pay, inside = place(vx, vy - 1.56 * 0.62 + i * 0.52 * 0.62, 0, 0.38, Math.sin(time * 0.9 + i * 0.8) * 0.45);
      if (i >= PAID) return { ...inside, at: inside.at.setY(vy - 1.56 * 0.62 + (i - Math.min(PAID, clamp((p - 0.1) / 0.76) * PAID)) * 0.52 * 0.62) };
      const j = PAID - 1 - i, t = clamp((p - (paidAt(j) - 0.12)) / 0.13), target = BLOCK_X(j);
      return place(mix(vx, target, ease(t)), mix(inside.at.y, -1.9, ease(t, 0.3, 1)) + 4 * t * (1 - t) * 0.9, Math.sin(t * Math.PI) * 1.1, mix(0.38, 0.8, ease(t, 0, 0.4)) * (1 - ease(t, 0.86, 1)), inside.turn + t * Math.PI * 2);
    }
    case "back": {
      if (i < PAID) return place(BLOCK_X(i), -2, 0, 0);
      const k = i - PAID, t = ease(p, 0.18 + k * 0.08, 0.5 + k * 0.08), from = new T.Vector3(BLOCK_X(i), -1.7, 0), ring = ORBIT(k, 3, time, 3.1, 1.6);
      return { at: from.lerp(ring.at, t).add(new T.Vector3(0, 4 * t * (1 - t) * 0.6, 0)), size: mix(0.72, 0.9, t) * ease(p, 0.08, 0.2), turn: mix(i, ring.turn, t) };
    }
    case "closing": return ORBIT(i, COUNT, time, 3.05, 0.05);
    default: return place(0, 0, -1, 0);
  }
}
function blockAt(scene: Scene, i: number, p: number): { x: number; y: number; size: number; paid: number; shown: number } {
  switch (scene) {
    case "problem": return i > 2 ? { x: BLOCK_X(i), y: -2.6, size: 0.8, paid: 0, shown: 0 } : { x: (i - 1) * 2.4, y: -2.55, size: 1.25, paid: 0, shown: 1 };
    case "pay": return { x: BLOCK_X(i), y: -2.35 + (i < PAID ? 0.16 * ease(p, paidAt(i), paidAt(i) + 0.05) : 0), size: 1.25, paid: i < PAID ? ease(p, paidAt(i), paidAt(i) + 0.12) : 0, shown: 1 };
    case "back": return { x: BLOCK_X(i), y: -2.35 + (i < PAID ? 0.16 : 0), size: 1.25, paid: i < PAID ? 1 : 0, shown: i < PAID ? 1 : mix(1, 0.3, ease(p, 0.2, 0.6)) };
    default: return { x: BLOCK_X(i), y: -3.4, size: 0.9, paid: 0, shown: 0 };
  }
}

export interface Tour { stop(): void }

/** Lets the page answer between two heavy pieces of work. */
const breathe = () => new Promise<void>((done) => setTimeout(done));

/** Draws until it is stopped. Returns nothing where the browser cannot. */
export async function start(canvas: HTMLCanvasElement, root: HTMLElement): Promise<Tour | undefined> {
  let renderer: T.WebGLRenderer;
  try { renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" }); } catch { return; }
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches, touch = matchMedia("(pointer: coarse)").matches;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(FOV, 1, 1, 200);
  scene.environment = studio(renderer);
  await breathe();
  const key = new T.DirectionalLight(0xffffff, 1.1);
  key.position.set(-4, 7, 9);
  scene.add(key);

  const guide = await quark(touch ? 1.9 : 1.5), money = coins(), answer = blocks(), safe = vault();
  await breathe();
  scene.add(guide.group, ...money, ...answer.map(({ group }) => group), safe.group);

  const stages: Stage[] = [...root.querySelectorAll<HTMLElement>("[data-stage]")].map((element) => {
    const section = element.closest<HTMLElement>("[data-tour]") ?? element;
    return { scene: element.dataset["stage"] as Scene, element, section, pinned: section.dataset["tour"] === "pinned", holds: false };
  });
  // The last pinned one scrolls away with the page, so its blocks do not cover the sheet that follows.
  stages.forEach((stage, i) => { stage.holds = !!stages[i + 1]?.pinned; });

  let width = 1, height = 1, distance = 1, quality = 1;
  const layout = () => {
    width = canvas.clientWidth; height = canvas.clientHeight;
    renderer.setPixelRatio(quality * Math.min(devicePixelRatio || 1, touch ? 1.75 : 2, Math.sqrt(3.4e6 / (width * height))));
    renderer.setSize(width, height, false);
    distance = height / UNIT / 2 / Math.tan((FOV * Math.PI) / 360);
    camera.aspect = width / height;
    camera.position.z = distance;
    camera.far = distance * 3;
    camera.updateProjectionMatrix();
  };
  /** The middle of a stage and how big its unit is, in the scene. A pinned one is measured where it will stop. */
  const spot = (stage: Stage): Spot => {
    const box = stage.element.getBoundingClientRect(), [w, h] = ROOM[stage.scene];
    let y = box.top + box.height / 2;
    if (stage.pinned) {
      const around = stage.section.getBoundingClientRect(), room = around.height - height;
      if (around.top > 0) y -= around.top; else if (around.top < -room && stage.holds) y -= around.top + room;
    }
    return { x: (box.left + box.width / 2 - width / 2) / UNIT, y: (height / 2 - y) / UNIT, unit: Math.min(box.width / w, box.height / h) / UNIT };
  };
  const progress = ({ section, pinned }: Stage) => {
    const box = section.getBoundingClientRect();
    return pinned ? clamp(-box.top / Math.max(1, box.height - height)) : clamp((height - box.top) / (height + box.height));
  };

  const pointer = { x: 0, y: 0, seen: false }, look: [number, number] = [0, 0];
  const point = (event: PointerEvent) => { pointer.x = event.clientX; pointer.y = event.clientY; pointer.seen = true; };
  let poked = -9;
  const ray = new T.Raycaster();
  const press = (event: PointerEvent) => {
    ray.setFromCamera(new T.Vector2((event.clientX / width) * 2 - 1, 1 - (event.clientY / height) * 2), camera);
    if (ray.ray.distanceToPoint(guide.group.position) < guide.group.scale.x) poked = time;
  };
  addEventListener("pointermove", point, { passive: true });
  addEventListener("pointerdown", press, { passive: true });

  let time = 0, before = 0, frame = 0, born = -1, frames = 0, since = 0;
  const show = (now: number) => {
    frame = requestAnimationFrame(show);
    if (document.hidden) return;
    const step = Math.min(0.05, (now - before) / 1000);
    before = now;
    // Where it cannot keep up it draws fewer pixels, twice at most.
    if (++frames === 50) {
      if (now - since > 50 * 26 && now - since < 50 * 200 && quality > 0.6) { quality *= 0.78; layout(); }
      frames = 0; since = now;
    }
    if (!still) time += step;
    if (born < 0) born = time;

    // Between which two stages the page is. The change happens while the next one comes up.
    let index = 0;
    for (let i = 1; i < stages.length; i++) {
      const box = stages[i]!.section.getBoundingClientRect();
      if (box.top < height * (stages[i]!.pinned ? 0.85 : 0.9)) index = i;
    }
    const next = stages[index]!, last = stages[Math.max(0, index - 1)]!;
    const rise = next.section.getBoundingClientRect().top, from = height * (next.pinned ? 0.85 : 0.9), to = next.pinned ? 0 : height * 0.5;
    const travel = index === 0 ? 1 : ease(clamp((from - rise) / Math.max(1, from - to)));
    // In front of the name when it arrives; after that behind the words, and it peeks from behind the sheets.
    canvas.style.zIndex = index === 0 ? "1" : "0";
    const a = spot(last), b = spot(next), pa = progress(last), pb = progress(next);
    const sideOf = (s: Stage) => (s.element.dataset["side"] === "left" ? -1 : 1);

    const stand = (stage: Stage, at: Spot, p: number): Pose => {
      const pose = actor(stage.scene, p, time, sideOf(stage));
      return { ...pose, x: at.x + pose.x * at.unit, y: at.y + pose.y * at.unit, size: pose.size * at.unit };
    };
    const pose = blend(stand(last, a, pa), stand(next, b, pb), travel);
    // On the way it leans into the turn, comes a little closer and looks where it goes.
    const way = Math.sin(travel * Math.PI), across = b.x - a.x;
    pose.z += way * 1.6;
    pose.lean -= way * Math.sign(across) * 0.22;
    pose.turn += way * Math.sign(across) * 0.5;
    // It opens its eyes close to you and then takes its place.
    const awake = still ? 1 : ease(time - born, 0.15, 0.9);
    if (index === 0 && !still) {
      const arrive = ease(time - born, 0.6, 1.7), big = Math.min(width / 520, height / 420);
      pose.x = mix(0, pose.x, arrive); pose.y = mix(0.2, pose.y, arrive);
      pose.size = mix(big, pose.size, arrive); pose.z += mix(3, 0, arrive);
      pose.turn += Math.sin(arrive * Math.PI) * -0.7; pose.mood = Math.sin(arrive * Math.PI);
      pose.hands *= ease(arrive, 0.3, 0.9);
    }
    const jolt = time - poked;
    if (jolt < 1.3) { const j = Math.sin((jolt / 1.3) * Math.PI); pose.open += j * 0.7; pose.mood = mix(pose.mood, 1, Math.min(1, j * 2)); pose.y += Math.abs(Math.sin(jolt * 7)) * 0.16 * j * pose.size; pose.turn += ease(jolt, 0, 0.9) * Math.PI * 2; }

    // It looks at the pointer, and straight at the page when there is none.
    const goal: [number, number] = pointer.seen && !touch
      ? [clampTo(((pointer.x - width / 2) / UNIT - pose.x) / 4.5), clampTo(((height / 2 - pointer.y) / UNIT - pose.y) / 3.5)]
      : [Math.sin(time * 0.6) * 0.35, Math.sin(time * 0.43) * 0.2];
    const pull = still ? 1 : 1 - Math.exp(-step * 7);
    look[0] += (goal[0] - look[0]) * pull; look[1] += (goal[1] - look[1]) * pull;
    // Seen from the middle of the page, a head at the side would show its cheek.
    guide.set({ ...pose, turn: pose.turn + Math.atan(pose.x / distance), nod: pose.nod + Math.atan(pose.y / distance) }, time, look, awake);

    money.forEach((coin, i) => {
      const u = coinAt(last.scene, i, pa, time), v = coinAt(next.scene, i, pb, time);
      const size = mix(u.size * a.unit, v.size * b.unit, travel);
      coin.visible = size > 0.004;
      coin.position.set(mix(a.x + u.at.x * a.unit, b.x + v.at.x * b.unit, travel), mix(a.y + u.at.y * a.unit, b.y + v.at.y * b.unit, travel), mix(u.at.z * a.unit, v.at.z * b.unit, travel));
      coin.scale.setScalar(Math.max(0.001, size));
      coin.rotation.set(0.25, mix(u.turn, v.turn, travel), 0);
    });
    answer.forEach((block, i) => {
      const u = blockAt(last.scene, i, pa), v = blockAt(next.scene, i, pb), s = index === 0 ? 1 : travel;
      // A block that is not in one of the two scenes grows where it will be, or shrinks where it was.
      const x = u.shown ? (v.shown ? mix(a.x + u.x * a.unit, b.x + v.x * b.unit, s) : a.x + u.x * a.unit) : b.x + v.x * b.unit;
      const y = u.shown ? (v.shown ? mix(a.y + u.y * a.unit, b.y + v.y * b.unit, s) : a.y + u.y * a.unit - s * 1.5) : b.y + v.y * b.unit - (1 - s) * 1.5;
      block.group.position.set(x, y + Math.sin(time * 1.2 + i * 0.7) * 0.03 * b.unit, -0.2);
      block.group.scale.setScalar(Math.max(0.001, mix(u.size * a.unit, v.size * b.unit, s)));
      block.group.rotation.y = Math.sin(time * 0.6 + i) * 0.12;
      block.set(mix(u.paid, v.paid, s), u.shown && v.shown ? mix(u.shown, v.shown, s) : u.shown * (1 - ease(s, 0, 0.4)) + v.shown * ease(s, 0.55, 1));
    });
    const has = (s: Scene) => (s === "cap" || s === "pay" ? 1 : 0), where = (s: Scene) => (s === "pay" ? VAULT.pay : VAULT.cap), size = (s: Scene) => (s === "pay" ? 0.62 : 1);
    const u = has(last.scene) ? last : next, v = has(next.scene) ? next : last, su = u === last ? a : b, sv = v === next ? b : a;
    safe.group.position.set(mix(su.x + where(u.scene)[0] * su.unit, sv.x + where(v.scene)[0] * sv.unit, travel), mix(su.y + where(u.scene)[1] * su.unit, sv.y + where(v.scene)[1] * sv.unit, travel), 0);
    safe.group.scale.setScalar(Math.max(0.001, mix(size(u.scene) * su.unit, size(v.scene) * sv.unit, travel)));
    safe.set(has(last.scene) && has(next.scene) ? 1 : has(last.scene) * (1 - ease(travel, 0, 0.4)) + has(next.scene) * ease(travel, 0.5, 1), next.scene === "cap" ? ease(pb, 0.7, 0.84) : 1);
    safe.group.rotation.set(0.06, 0, Math.sin(time * 0.8) * 0.02);

    renderer.render(scene, camera);
  };
  const clampTo = (v: number) => Math.min(1, Math.max(-1, v));

  layout();
  // All the materials get ready now, so none stops the scroll when it shows up.
  await renderer.compileAsync(scene, camera);
  const resize = new ResizeObserver(layout);
  resize.observe(canvas);
  frame = requestAnimationFrame(show);
  return {
    stop() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      removeEventListener("pointermove", point);
      removeEventListener("pointerdown", press);
      scene.traverse((o) => { if (o instanceof T.Mesh) { o.geometry.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: T.Material) => m.dispose()); } });
      scene.environment?.dispose();
      renderer.dispose();
    },
  };
}
