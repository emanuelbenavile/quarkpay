// What the guide works with: seven coins, seven blocks of an answer and the contract that holds the money.
import * as T from "three";

export const COUNT = 7;
const LILAC = 0xf1c9fe;

/** A coin of brushed metal with the star of the brand raised on both faces. */
function coinShape(): [T.BufferGeometry, T.BufferGeometry] {
  const profile = [[0, 0.045], [0.355, 0.045], [0.375, 0.07], [0.43, 0.07], [0.45, 0.05], [0.45, -0.05], [0.43, -0.07], [0.375, -0.07], [0.355, -0.045], [0, -0.045]];
  const disc = new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), 64);
  disc.rotateX(Math.PI / 2);
  const star = new T.Shape(), s = 0.27, c = 0.045;
  star.moveTo(s, 0);
  star.quadraticCurveTo(c, c, 0, s); star.quadraticCurveTo(-c, c, -s, 0); star.quadraticCurveTo(-c, -c, 0, -s); star.quadraticCurveTo(c, -c, s, 0);
  const raised = new T.ExtrudeGeometry(star, { depth: 0.11, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 10 });
  raised.translate(0, 0, -0.055);
  return [disc, raised];
}

export interface Block { group: T.Group; set(paid: number, shown: number): void }

export function coins(): T.Group[] {
  const [disc, star] = coinShape();
  const metal = new T.MeshPhysicalMaterial({ color: 0xe3b4f7, metalness: 0.82, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.08, emissive: 0x7a3f96, emissiveIntensity: 0.42 });
  const bright = new T.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.4, roughness: 0.2, emissive: 0xf1c9fe, emissiveIntensity: 0.35 });
  return Array.from({ length: COUNT }, () => { const g = new T.Group(); g.add(new T.Mesh(disc, metal), new T.Mesh(star, bright)); return g; });
}

/** Clear glass without a second pass over the scene: the edges are more solid than the middle. */
function clear(tint: number, body: number): T.MeshPhysicalMaterial {
  const glass = new T.MeshPhysicalMaterial({ color: tint, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 1, depthWrite: false, envMapIntensity: 1.3 });
  glass.onBeforeCompile = (made) => {
    made.fragmentShader = made.fragmentShader.replace("#include <opaque_fragment>",
      `float rim_=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.4);float shine_=max(max(outgoingLight.r,outgoingLight.g),outgoingLight.b);diffuseColor.a=opacity*clamp(${body.toFixed(2)}+rim_*.75+shine_*.55,0.,1.);\n#include <opaque_fragment>`);
  };
  glass.customProgramCacheKey = () => `clear${body}`;
  return glass;
}

/** A piece of the answer. Closed it is dark glass; paid, it fills with light. */
export function blocks(): Block[] {
  const outside = new T.CapsuleGeometry(0.36, 1.05, 14, 40), core = new T.CapsuleGeometry(0.27, 1.05, 12, 32);
  return Array.from({ length: COUNT }, () => {
    const group = new T.Group(), glass = clear(0x5a2a7c, 0.34);
    const light = new T.ShaderMaterial({
      uniforms: { paid: { value: 0 }, shown: { value: 1 } }, transparent: true,
      vertexShader: "varying vec3 p;varying vec3 n;void main(){p=position;n=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      // The dots of the background. As the block is paid they grow from the bottom until they touch.
      fragmentShader: `uniform float paid,shown;varying vec3 p;varying vec3 n;void main(){
        const float g=.088;vec2 c=(floor(p.xy/g)+.5)*g;float full=smoothstep(-.12,.12,mix(-.95,.95,paid)-c.y);
        float d=length(p.xy-c)/g,a=fwidth(p.x)/g,r=mix(.24,.8,full);float dot_=1.-smoothstep(r-a,r+a,d);
        float round_=.62+.38*clamp(normalize(n).z,0.,1.);vec3 on=mix(vec3(.62,.2,.8),vec3(1.,.86,1.),clamp(p.y*.4+.72,0.,1.))*round_;
        gl_FragColor=vec4(mix(vec3(.6,.25,.78),on,full),dot_*mix(.85,1.,full)*shown);
        #include <colorspace_fragment>
      }`,
    });
    const inner = new T.Mesh(core, light), outer = new T.Mesh(outside, glass);
    outer.renderOrder = 2;
    inner.renderOrder = 1;
    group.add(inner, outer);
    return { group, set(paid, shown) { light.uniforms["paid"]!.value = paid; light.uniforms["shown"]!.value = shown; glass.opacity = shown * (1 - 0.7 * paid); group.visible = shown > 0.01; } };
  });
}

/** The contract: a tall glass capsule with a ring that shuts it. */
export function vault(): { group: T.Group; set(shown: number, shut: number): void } {
  const group = new T.Group(), glass = clear(0xb98ad0, 0.05);
  const body = new T.Mesh(new T.CapsuleGeometry(0.78, 3.5, 24, 64), glass);
  body.renderOrder = 3;
  const metal = new T.MeshPhysicalMaterial({ color: 0xe9e4f2, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.04, transparent: true });
  const glow = new T.MeshBasicMaterial({ color: LILAC, transparent: true });
  const collar = (y: number) => {
    const g = new T.Group();
    const profile = [[0.79, -0.13], [0.86, -0.13], [0.89, -0.1], [0.89, 0.1], [0.86, 0.13], [0.79, 0.13]].map(([a, b]) => new T.Vector2(a, b));
    g.add(new T.Mesh(new T.LatheGeometry(profile, 72), metal), new T.Mesh(new T.CylinderGeometry(0.893, 0.893, 0.03, 72, 1, true), glow));
    g.position.y = y;
    return g;
  };
  const top = collar(1.75), bottom = collar(-1.75);
  group.add(body, top, bottom);
  return {
    group,
    set(shown, shut) {
      group.visible = shown > 0.01;
      glass.opacity = metal.opacity = shown;
      glow.opacity = shown * (0.3 + 0.7 * shut);
      top.position.y = 1.75 + (1 - shut) * 0.5;
      top.rotation.y = shut * 2;
    },
  };
}
