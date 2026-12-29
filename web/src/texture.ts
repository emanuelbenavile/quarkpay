// A field of small square dots, like an LED panel. Slow diagonal bands of noise
// light them up. Everything is computed here: there is no image behind it.

const VERTEX = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAGMENT = `
precision highp float;
uniform vec2 size;
uniform float time, cell;
uniform vec3 ground, low, high;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float cloud(vec2 p) {
  float sum = 0.0, weight = 0.5;
  for (int i = 0; i < 4; i++) { sum += weight * noise(p); p = p * 2.03 + 17.0; weight *= 0.5; }
  return sum;
}

void main() {
  vec2 at = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 dot = floor(at / cell);
  vec2 q = dot * cell / size.y;

  // Bands that run diagonally, bent by a second cloud.
  vec2 along = vec2(q.x * 0.55 + q.y * 0.95, q.y * 1.1 - q.x * 0.85);
  float bend = cloud(along * 1.1 + time * 0.03);
  float light = cloud(vec2(along.x * 0.8 - time * 0.02, along.y * 2.6 + bend * 2.4));
  light = smoothstep(0.38, 0.78, light);
  light *= 0.72 + 0.5 * hash(dot);

  // The field stays quiet behind the words: they sit on the left, or on top on a phone.
  float clear = size.x > size.y ? smoothstep(0.18, 0.78, at.x / size.x + 0.12 * (bend - 0.5))
                                : smoothstep(0.66, 0.84, at.y / size.y + 0.12 * (bend - 0.5));
  // A phone shows a narrow slice of the field, so it lights up more of it.
  if (size.x <= size.y) light = min(1.0, light * 1.5 + 0.22);
  light *= clear;

  vec2 inside = abs(fract(at / cell) - 0.5);
  float half_side = mix(0.09, 0.40, clamp(light, 0.0, 1.0));
  float on = step(max(inside.x, inside.y), half_side);
  vec3 color = mix(low, high, clamp(light * 1.15, 0.0, 1.0));
  gl_FragColor = vec4(mix(ground, color, on), 1.0);
}`;

type Rgb = [number, number, number];

export interface Tones {
  ground: Rgb;
  low: Rgb;
  high: Rgb;
}

const CELL = 7;
const FRAME_MS = 1_000 / 24;

/** Draws until the returned function is called. Without WebGL the plain background stays. */
export function drawTexture(canvas: HTMLCanvasElement, tones: Tones): () => void {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false });
  const program = gl && link(gl);
  if (!gl || !program) return () => {};

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform3fv(uniform("ground"), tones.ground);
  gl.uniform3fv(uniform("low"), tones.low);
  gl.uniform3fv(uniform("high"), tones.high);
  const size = uniform("size");
  const cell = uniform("cell");
  const time = uniform("time");

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let visible = true;
  let frame = 0;
  let last = 0;

  const paint = (now: number) => {
    gl.uniform1f(time, 40 + now / 1_000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    if (now - last < FRAME_MS) return;
    last = now;
    paint(now);
  };
  const update = () => {
    cancelAnimationFrame(frame);
    if (still.matches) paint(0);
    else if (visible) frame = requestAnimationFrame(loop);
  };

  const resize = new ResizeObserver(() => {
    // A whole number of device pixels per cell keeps every dot sharp.
    const pixels = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(canvas.clientWidth * pixels);
    canvas.height = Math.round(canvas.clientHeight * pixels);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(size, canvas.width, canvas.height);
    gl.uniform1f(cell, Math.round(CELL * pixels));
    paint(last);
  });
  const watch = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? false;
    update();
  });
  resize.observe(canvas);
  watch.observe(canvas);
  still.addEventListener("change", update);

  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    watch.disconnect();
    still.removeEventListener("change", update);
  };
}

function link(gl: WebGLRenderingContext): WebGLProgram | undefined {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return undefined;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "p");
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : undefined;
}
