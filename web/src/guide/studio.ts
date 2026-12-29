// The light: tall lamps with the shape of the strips behind the page, so they show up as reflections.
import * as T from "three";

export function studio(renderer: T.WebGLRenderer): T.Texture {
  const room = new T.Scene();
  room.background = new T.Color(0x07041a);
  const lamp = (color: number, power: number, w: number, h: number, at: [number, number, number]) => {
    const mesh = new T.Mesh(new T.CapsuleGeometry(w / 2, h, 6, 20), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power) }));
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
    return mesh;
  };
  lamp(0xffffff, 11, 3.4, 5, [-5, 9, 5]).rotateZ(1.2);
  lamp(0xffffff, 5, 1.5, 9, [-9, 1, 3]);
  lamp(0xf1c9fe, 6, 1.2, 9, [9, 1, 2]);
  lamp(0xc56bff, 5, 1.2, 9, [7, 0, -7]);
  lamp(0xb04be0, 4, 2.4, 8, [-7, -1, -8]);
  lamp(0x7a2ca0, 2.4, 6, 6, [1, -9, 2]).rotateZ(1.57);
  const maker = new T.PMREMGenerator(renderer), made = maker.fromScene(room, 0.025).texture;
  maker.dispose();
  return made;
}
