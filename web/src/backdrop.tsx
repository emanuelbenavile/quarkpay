// Strips of halftone dots behind every page. They widen as the page scrolls and meet at the end.
import { useEffect, useRef } from "react";
import FRAGMENT from "./backdrop.glsl?raw";

const VERTEX = "#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0,1);}";
const LOOK = {
  night: [0, 2, 30], plum: [97, 23, 124], lilac: [241, 201, 254],
  columns: 32, dot: 0.66, light: 0.51, scale: 0.4, seconds: 15, seed: 29.1, strips: 5, gap: 0.31,
};

/** The shuffled 0..255 table the noise reads. A fixed seed, so the texture is the same for everyone. */
function noiseTable(): Uint8Array {
  const table = Uint8Array.from({ length: 256 }, (_, i) => i);
  let seed = 7;
  for (let i = 255; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    [table[i], table[j]] = [table[j]!, table[i]!];
  }
  return table;
}

function program(gl: WebGL2RenderingContext): WebGLProgram {
  const made = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  return made;
}

/** Draws until the returned function is called. Without WebGL2 the page keeps its plain black ground. */
function draw(canvas: HTMLCanvasElement, calm: Element[]): () => void {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
  if (!gl) return () => {};
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const shader = program(gl);
  gl.useProgram(shader);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(shader, "a");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 1, 0, gl.RED, gl.UNSIGNED_BYTE, noiseTable());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  const at = (name: string) => gl.getUniformLocation(shader, name);
  const [S, D, N, NOW, R, PITCH, CELLS, PH, FOCO] = ["S", "D", "N", "NOW", "R", "PITCH", "CELLS", "PH", "FOCO"].map(at);
  gl.uniform1f(at("DOT"), LOOK.dot);
  gl.uniform1f(at("LIGHT"), LOOK.light);
  gl.uniform1f(at("K"), 0.78 / (LOOK.scale * 300));
  gl.uniform1f(at("Z"), LOOK.seed * 17.3);
  gl.uniform1f(at("MO"), 1);
  for (const [name, color] of [["BG", LOOK.night], ["DIM", LOOK.plum], ["HI", LOOK.lilac]] as const) {
    gl.uniform3fv(at(name), color.map((channel) => channel / 255));
  }

  let height = 1;
  let narrow = 0;
  let wide = 0;
  const layout = () => {
    const width = canvas.clientWidth || 1;
    height = canvas.clientHeight || 1;
    const density = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.4e6 / (width * height)));
    const strips = width < 640 ? 3 : LOOK.strips;
    wide = width / strips;
    narrow = width / (strips + (strips - 1) * LOOK.gap);
    const cells = Math.max(6, Math.round(wide / Math.min(14, Math.max(5.5, 200 / LOOK.columns))));
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(S!, width, height);
    gl.uniform1f(D!, canvas.width / width);
    gl.uniform1f(N!, strips);
    gl.uniform1f(PITCH!, wide / cells);
    gl.uniform1f(CELLS!, cells);
  };

  /** How far down the page is, 0 to 1. */
  const progress = () => {
    const room = document.documentElement.scrollHeight - innerHeight;
    return room > 0 ? Math.min(1, Math.max(0, scrollY / room)) : 0;
  };
  /** Where the texture goes quiet, so the words over it can be read, and how much. */
  const quiet = () => {
    let spot: [number, number] = [0.5, 0];
    for (const element of calm) {
      const box = element.getBoundingClientRect();
      const y = (box.top + box.height / 2) / height;
      const strength = Math.max(0, 1 - Math.abs(y - 0.5) * 1.5);
      if (strength > spot[1]) spot = [y, strength];
    }
    return spot;
  };

  let shown = progress();
  let before = 0;
  let frame = 0;
  const loop = (time: number) => {
    const elapsed = Math.min(0.1, (time - before) / 1000);
    before = time;
    // The strips follow the scroll with some lag, so a mouse wheel does not make them jump.
    const goal = progress();
    shown = still || Math.abs(goal - shown) < 0.0004 ? goal : shown + (goal - shown) * (1 - Math.exp(-elapsed * 5));
    gl.uniform1f(NOW!, narrow + (wide - narrow) * shown);
    gl.uniform1f(R!, (narrow / 2) * Math.pow(1 - shown, 0.7));
    gl.uniform1f(PH!, still ? 0 : (time / 1000 / LOOK.seconds) % 1);
    gl.uniform2f(FOCO!, ...quiet());
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    frame = requestAnimationFrame(loop);
  };

  layout();
  const resize = new ResizeObserver(layout);
  resize.observe(canvas);
  frame = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
  };
}

/** Put `data-calm` on the elements that sit straight on the texture. */
export function Backdrop() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => draw(canvas.current!, [...document.querySelectorAll("[data-calm]")]), []);
  return <canvas ref={canvas} className="backdrop" aria-hidden="true" />;
}
