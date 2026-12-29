// The guide: the symbol of the brand, alive. A white shell in two halves, a black glass core with eyes made of
// the same dots as the background, and two pods it uses as hands.
import * as T from "three";
import { CORE, halves } from "./shape.ts";

export interface Pose {
  x: number; y: number; z: number; size: number;
  /** Where it faces, in turns of the head: right and up are positive. */
  turn: number; nod: number; lean: number;
  /** How far the two halves are apart. 0 is the logo. */
  open: number;
  /** 1 smiles, 0 looks, -1 worries. */
  mood: number;
  /** The hands, from its centre and in its own size. */
  left: [number, number, number]; right: [number, number, number];
  hands: number;
}
export const REST: Pose = {
  x: 0, y: 0, z: 0, size: 1, turn: 0, nod: 0, lean: 0, open: 0.35, mood: 0,
  left: [-1.42, -0.42, 0.45], right: [1.42, -0.42, 0.45], hands: 1,
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export function blend(a: Pose, b: Pose, t: number): Pose {
  const made = { ...a };
  for (const key of ["x", "y", "z", "size", "turn", "nod", "lean", "open", "mood", "hands"] as const) made[key] = mix(a[key], b[key], t);
  for (const key of ["left", "right"] as const) made[key] = a[key].map((v, i) => mix(v, b[key][i]!, t)) as [number, number, number];
  return made;
}

const EYES = /* glsl */ `
uniform vec2 uLook;uniform float uBlink,uMood,uGlow;
float pill(vec2 p,float h,float r){p.y-=clamp(p.y,-h,h);return length(p)-r;}
float eye(vec2 p,float s){
  float smile=max(uMood,0.),worry=max(-uMood,0.);
  float straight=pill(p,mix(.13,.04,worry)*uBlink,mix(.035,.1,uBlink));
  straight=max(straight,(p.y-s*p.x*.7-.06)*worry-(1.-worry));
  // A smile is the upper half of a ring.
  vec2 q=p+vec2(0.,.07);
  float arch=q.y>0.?abs(length(q)-.115)-.042:length(vec2(abs(q.x)-.115,q.y))-.042;
  return mix(straight,arch,smoothstep(.3,.7,smile));
}
vec3 face(vec3 n){
  vec2 a=vec2(atan(n.x,n.z),asin(clamp(n.y,-1.,1.)))-uLook;
  const float pitch=.034;
  vec2 c=(floor(a/pitch)+.5)*pitch;
  float d=min(eye(c-vec2(-.26,0.),-1.),eye(c-vec2(.26,0.),1.));
  float on=smoothstep(.012,-.012,d);
  float dots=1.-smoothstep(.3,.46,length(a-c)/pitch*mix(1.5,.82,on));
  // From far away the dots are smaller than a pixel, so they turn into plain light.
  dots=mix(dots,mix(.25,.8,on),smoothstep(.35,.9,fwidth(a.x)/pitch));
  float front=smoothstep(.1,.5,n.z);
  float halo=exp(-max(d,0.)*7.);
  return front*(vec3(.96,.8,1.)*on*dots*2.6+vec3(.42,.1,.55)*(halo*.55+.09)*dots*uGlow+vec3(.3,.07,.4)*halo*.22);
}`;

function pod(): T.BufferGeometry {
  return new T.CapsuleGeometry(0.15, 0.2, 10, 28);
}

export interface Quark { group: T.Group; set(pose: Pose, time: number, look: [number, number], awake: number): void }

export async function quark(step: number): Promise<Quark> {
  const { top, bottom } = await halves(step);
  const shell = new T.MeshPhysicalMaterial({
    color: 0xe9e4f2, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.035, vertexColors: true,
  });
  const inside = { value: 0.6 };
  // The light of the core on the inner walls.
  shell.onBeforeCompile = (made) => {
    made.uniforms["uInside"] = inside;
    made.vertexShader = made.vertexShader.replace("#include <common>", "#include <common>\nattribute float edge;varying float vEdge;varying vec3 vAt;varying vec3 vOut;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt=position;vOut=normal;vEdge=edge;");
    made.fragmentShader = made.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vEdge;varying vec3 vAt;varying vec3 vOut;uniform float uInside;\nfloat seam(float at,float w){float a=fwidth(vEdge);return (1.-smoothstep(w,w+a+.05,abs(vEdge-at)))*smoothstep(.93,.96,length(vAt));}")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb*=1.-.93*seam(6.4,.42);")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nfloat r_=length(vAt);float in_=smoothstep(.98,.7,r_)*(.35+.65*smoothstep(.2,-.8,dot(normalize(vOut),vAt/max(r_,.01))));totalEmissiveRadiance+=vec3(.5,.16,.66)*in_*uInside+vec3(.95,.45,1.)*seam(6.4,.1)*uInside*1.5;");
  };
  const uniforms = { uLook: { value: new T.Vector2() }, uBlink: { value: 1 }, uMood: { value: 0 }, uGlow: { value: 1 } };
  const glass = new T.MeshPhysicalMaterial({ color: 0x05030d, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 0.75 });
  glass.onBeforeCompile = (made) => {
    Object.assign(made.uniforms, uniforms);
    made.vertexShader = made.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt=position;");
    made.fragmentShader = made.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vAt;${EYES}`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=face(normalize(vAt));");
  };

  const upper = new T.Mesh(top, shell), lower = new T.Mesh(bottom, shell), core = new T.Mesh(new T.SphereGeometry(CORE, 72, 48), glass);
  const head = new T.Group();
  head.add(upper, lower, core);
  const white = new T.MeshPhysicalMaterial({ color: 0xe9e4f2, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.035 });
  const ring = new T.MeshStandardMaterial({ color: 0x000000, emissive: 0xf1c9fe, emissiveIntensity: 1.4 });
  const hands = [0, 1].map(() => {
    const hand = new T.Group();
    hand.add(new T.Mesh(pod(), white));
    const band = new T.Mesh(new T.CylinderGeometry(0.1505, 0.1505, 0.022, 40, 1, true), ring);
    band.position.y = -0.07;
    hand.add(band);
    return hand;
  });
  const group = new T.Group();
  group.add(head, ...hands);

  return {
    group,
    set(pose, time, look, awake) {
      const breath = Math.sin(time * 1.5);
      group.position.set(pose.x, pose.y + breath * 0.035 * pose.size * awake, pose.z);
      group.scale.setScalar(pose.size);
      head.rotation.set(-pose.nod - look[1] * 0.35, pose.turn + look[0] * 0.45, pose.lean + Math.sin(time * 0.9) * 0.025 * awake, "YXZ");
      const open = pose.open * awake;
      upper.position.set(-0.02 * open, 0.42 * open + breath * 0.012 * awake, -0.1 * open);
      upper.rotation.x = -0.3 * open;
      lower.position.set(0.02 * open, -0.17 * open, 0);
      lower.rotation.x = 0.1 * open;
      const beat = time % 4.6;
      const shut = beat > 4.42 ? Math.abs(beat - 4.51) / 0.09 : 1;
      uniforms.uBlink.value = Math.min(shut, awake);
      uniforms.uMood.value = pose.mood;
      uniforms.uGlow.value = awake;
      uniforms.uLook.value.set(look[0] * 0.2, look[1] * 0.16);
      inside.value = 0.25 + 0.75 * awake;
      [pose.left, pose.right].forEach(([x, y, z], i) => {
        const hand = hands[i]!, sway = Math.sin(time * 1.5 - 0.7 - i * 0.5) * 0.05;
        hand.position.set(x, y + sway * awake, z);
        // The tips lean towards the head, as arms would.
        hand.rotation.set(0.25, 0, Math.atan2(x, 1.1 + y) * -0.55);
        hand.scale.setScalar(Math.max(0.001, pose.hands * awake));
      });
    },
  };
}
