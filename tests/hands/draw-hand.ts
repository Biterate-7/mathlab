import type { Placed } from "./hand-model";

/**
 * Renders a hand as smooth, softly lit skin: rounded limbs around the joints,
 * blended where they meet. The real model takes it for a hand. Runs in a page.
 */
const SHADER = `#version 300 es
precision highp float;
uniform vec3 p[21];
uniform float palm;
uniform vec2 size;
out vec4 color;
float limb(vec3 q, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = q - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-9), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
float blend(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
float finger(vec3 q, int i, float r) {
  float d = limb(q, p[i], p[i + 1], r * 1.08, r);
  d = blend(d, limb(q, p[i + 1], p[i + 2], r, r * 0.95), palm * 0.03);
  return blend(d, limb(q, p[i + 2], p[i + 3], r * 0.95, r * 0.82), palm * 0.03);
}
float body(vec3 q) {
  vec3 back = vec3(0.0, 0.0, -palm * 0.06);
  float r = palm * 0.145;
  float d = limb(q, p[0] + back, p[5] + back, r * 1.1, r);
  d = blend(d, limb(q, p[0] + back, p[9] + back, r * 1.1, r), palm * 0.12);
  d = blend(d, limb(q, p[0] + back, p[13] + back, r * 1.1, r), palm * 0.12);
  d = blend(d, limb(q, p[0] + back, p[17] + back, r * 1.15, r * 0.9), palm * 0.12);
  // The mounds under the thumb and the little finger.
  d = blend(d, limb(q, mix(p[0], p[1], 0.6), mix(p[1], p[2], 0.7), palm * 0.17, palm * 0.13), palm * 0.12);
  d = blend(d, limb(q, mix(p[0], p[17], 0.25), mix(p[0], p[17], 0.75), palm * 0.13, palm * 0.1), palm * 0.12);
  vec3 wrist = p[0] + back;
  vec3 down = normalize(p[0] - p[9]);
  return blend(d, limb(q, wrist, wrist + down * palm * 3.5, palm * 0.25, palm * 0.36), palm * 0.18);
}
float hand(vec3 q) {
  float d = body(q);
  float k = palm * 0.03;
  d = blend(d, finger(q, 1, palm * 0.118), k);
  d = blend(d, finger(q, 5, palm * 0.108), k);
  d = blend(d, finger(q, 9, palm * 0.11), k);
  d = blend(d, finger(q, 13, palm * 0.104), k);
  return blend(d, finger(q, 17, palm * 0.092), k);
}
void main() {
  vec2 at = vec2(gl_FragCoord.x / size.y, gl_FragCoord.y / size.y);
  vec3 q = vec3(at, palm * 1.6);
  float d = 1.0;
  bool hit = false;
  for (int i = 0; i < 70; i++) {
    d = hand(q);
    if (d < palm * 0.004) { hit = true; break; }
    q.z -= d * 0.9;
    if (q.z < -palm * 1.6) break;
  }
  if (!hit) { color = vec4(0.0); return; }
  vec2 e = vec2(palm * 0.01, 0.0);
  vec3 n = normalize(vec3(hand(q + e.xyy) - hand(q - e.xyy), hand(q + e.yxy) - hand(q - e.yxy), hand(q + e.yyx) - hand(q - e.yyx)));
  float open = 1.0;
  for (int i = 1; i <= 4; i++) { float s = palm * 0.05 * float(i); open -= (s - hand(q + n * s)) / s * 0.2; }
  open = clamp(open, 0.25, 1.0);
  float sun = max(0.0, dot(n, normalize(vec3(-0.45, 0.6, 0.75))));
  float rim = pow(1.0 - max(n.z, 0.0), 2.0);
  vec3 skin = mix(vec3(0.87, 0.64, 0.52), vec3(0.8, 0.46, 0.38), 1.0 - open);
  vec3 lit = skin * (0.4 + 0.74 * sun) * mix(0.32, 1.0, open) + vec3(0.1, 0.03, 0.02) * rim;
  color = vec4(lit, 1.0);
}`;

let lab: { canvas: OffscreenCanvas; gl: WebGL2RenderingContext; program: WebGLProgram } | null = null;
function setUp(width: number, height: number) {
  if (lab && lab.canvas.width === width && lab.canvas.height === height) return lab;
  const canvas = new OffscreenCanvas(width, height);
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, preserveDrawingBuffer: true })!;
  const program = gl.createProgram();
  const add = (type: number, source: string) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
    gl.attachShader(program, shader);
  };
  add(gl.VERTEX_SHADER, `#version 300 es\nvoid main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }`);
  add(gl.FRAGMENT_SHADER, SHADER);
  gl.linkProgram(program);
  gl.useProgram(program);
  lab = { canvas, gl, program };
  return lab;
}

/** The hand alone on a clear background, in a picture of the given size. */
export function renderHand(hand: Placed["image"], width: number, height: number): OffscreenCanvas {
  const { canvas, gl, program } = setUp(width, height);
  const aspect = width / height;
  const points = hand.map((q) => [q.x * aspect, 1 - q.y, -q.z * aspect] as const);
  const away = (a: number, b: number) => Math.hypot(...points[a]!.map((v, i) => v - points[b]![i]!));
  gl.viewport(0, 0, width, height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform3fv(gl.getUniformLocation(program, "p"), new Float32Array(points.flat()));
  gl.uniform1f(gl.getUniformLocation(program, "palm"), away(0, 9));
  gl.uniform2f(gl.getUniformLocation(program, "size"), width, height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return canvas;
}
