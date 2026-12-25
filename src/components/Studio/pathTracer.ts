import chroma from 'chroma-js';
import type { ExpoWebGLRenderingContext } from 'expo-gl';

import {
  type Highlight,
  lightDirection,
  lightSpread,
  linearRgb,
  SCENE,
} from '@/src/utils/sphereScene';

export interface TracedScene {
  /** The 9 tones the sphere takes from direct light, +4 to -4, before any bounce */
  tones: string[];
  base: string;
  light: string;
  sky: string;
  floor: string;
  highlight: Highlight;
  lightSize: number;
  ambient: number;
}

/** Sphere on screen: center and radius, in dp from the top left of the stage */
export interface Ball {
  cx: number;
  cy: number;
  r: number;
}

const f = (n: number) => n.toFixed(6);

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const HASH = `
uvec4 pcg(uvec4 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  v ^= v >> 16u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  return v;
}
vec4 random(uvec4 seed) { return vec4(pcg(seed) >> 8u) / 16777216.0; }
`;

/**
 * One batch of paths per pixel, averaged with the ones before. The sphere's direct light is a sum
 * over the light disc and goes through the 9-tone ramp; everything else is traced: the floor
 * samples the light at random points of the disc (soft shadow), and each path goes on for up to
 * four bounces between floor, sphere and sky.
 */
const TRACE = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uPrevious;
uniform vec2 uSize;
uniform vec3 uBall;
uniform int uFrame;
uniform int uSamples;
uniform bool uPacked;
uniform vec3 uToLight;
uniform vec3 uLight;
uniform vec3 uSky;
uniform vec3 uFloor;
uniform vec3 uBase;
uniform float uSpread;
uniform float uAmbient;
uniform vec3 uTones[9];
out vec4 color;
${HASH}
const float TAU = 6.2831853;
const vec3 CAMERA = vec3(0.0, ${f(SCENE.distance * Math.sin(SCENE.pitch))}, ${f(SCENE.distance * Math.cos(SCENE.pitch))});
const vec3 UP = vec3(0.0, ${f(Math.cos(SCENE.pitch))}, ${f(-Math.sin(SCENE.pitch))});
const vec3 AHEAD = vec3(0.0, ${f(-Math.sin(SCENE.pitch))}, ${f(-Math.cos(SCENE.pitch))});

// The sphere is centered at the origin and the floor is at y = -1
mat2x3 basis(vec3 n) {
  vec3 t = normalize(cross(abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), n));
  return mat2x3(t, cross(n, t));
}
vec3 cosineRay(vec3 n, vec2 u) {
  float a = TAU * u.x;
  return normalize(basis(n) * (sqrt(u.y) * vec2(cos(a), sin(a))) + n * sqrt(1.0 - u.y));
}
vec3 lightRay(mat2x3 frame, vec2 u) {
  float a = TAU * u.x;
  return normalize(uToLight + frame * (uSpread * sqrt(u.y) * vec2(cos(a), sin(a))));
}
float hitSphere(vec3 o, vec3 d) {
  float b = dot(o, d);
  float h = b * b - dot(o, o) + 1.0;
  if (h < 0.0) return -1.0;
  return -b - sqrt(h);
}
float hitFloor(vec3 o, vec3 d) { return d.y < -1e-4 ? -(o.y + 1.0) / d.y : -1.0; }
float pool(vec3 p) {
  return ${f(SCENE.poolFloor)} + ${f(1 - SCENE.poolFloor)} / (1.0 + dot(p.xz, p.xz) / ${f(SCENE.poolRadius ** 2)});
}
vec3 floorLight(vec3 p, vec3 toLight) {
  if (hitSphere(p, toLight) > 0.0) return vec3(0.0);
  return uLight * (${f(SCENE.lightGain)} * max(toLight.y, 0.0));
}
vec3 ramp(float index) {
  int i = int(clamp(floor(index), 0.0, 7.0));
  vec3 lab = mix(uTones[i], uTones[i + 1], clamp(index - float(i), 0.0, 1.0));
  vec3 lms = vec3(
    lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z,
    lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z,
    lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z);
  lms = lms * lms * lms;
  return max(vec3(0.0), vec3(
    dot(lms, vec3(4.0767416621, -3.3077115913, 0.2309699292)),
    dot(lms, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    dot(lms, vec3(-0.0041960863, -0.7034186147, 1.7076147010))));
}

vec3 trace(vec2 pixel, uvec4 seed, mat2x3 frame) {
  float focal = uBall.z * ${f(Math.sqrt(SCENE.distance ** 2 - 1))};
  vec2 s = (pixel - uBall.xy) / focal;
  vec3 d = normalize(AHEAD + vec3(s.x, 0.0, 0.0) - UP * s.y);
  vec3 o = CAMERA;
  vec4 u = random(seed);
  vec3 found = vec3(0.0);
  vec3 carried;
  bool fromSphere = false;
  float t = hitSphere(o, d);

  vec2 away = (pixel - uBall.xy) / uSize;
  float vignette = 1.0 - 0.35 * min(1.0, dot(away, away) * 1.6);
  if (t > 0.0) {
    vec3 n = normalize(o + d * t);
    float lit = 0.0;
    for (int i = 0; i < 12; i++) {
      float k = float(i);
      lit += max(0.0, dot(n, lightRay(frame, vec2(k * 0.3819660, (k + 0.5) / 12.0))));
    }
    lit /= 12.0;
    float fill = uAmbient * (0.35 + 0.65 * (0.5 + 0.5 * n.y));
    found = ramp(clamp(8.0 * (0.95 - 0.92 * lit - 0.32 * fill * (1.0 - lit)), 0.0, 8.0));
    float gloss = max(0.0, dot(n, normalize(uToLight - d)));
    found += uLight * 0.16 * pow(gloss, 90.0 - 143.0 * (uSpread - ${f(SCENE.spreadMin)}));
    // The ramp already holds the light that lit points get, so they take less of the bounce
    carried = (uBase * ${f(SCENE.bounceTint)} + ${f(SCENE.bounceWhite)}) * (1.0 - 0.8 * lit);
    o = n * 1.0005;
    d = cosineRay(n, u.xy);
    fromSphere = true;
  } else {
    t = hitFloor(o, d);
    if (t < 0.0) {
      vec3 far = uLight * (${f(SCENE.lightGain)} * uToLight.y) + uSky * (uAmbient * ${f(SCENE.skyGain)});
      return uFloor * far * (${f(SCENE.poolFloor)} * vignette);
    }
    o += d * t;
    carried = uFloor * (pool(o) * vignette);
    found = carried * floorLight(o, lightRay(frame, u.zw));
    d = cosineRay(vec3(0.0, 1.0, 0.0), u.xy);
  }

  for (int bounce = 1; bounce <= 4; bounce++) {
    seed.w += 1u;
    u = random(seed);
    float ball = fromSphere ? -1.0 : hitSphere(o, d);
    if (ball > 0.0) {
      vec3 n = normalize(o + d * ball);
      carried *= uBase;
      found += carried * uLight * max(0.0, dot(n, lightRay(frame, u.zw)));
      o = n * 1.0005;
      d = cosineRay(n, u.xy);
      fromSphere = true;
      continue;
    }
    t = hitFloor(o, d);
    if (t < 0.0) {
      // The ramp already holds the sky that the sphere sees straight away
      if (bounce > 1 || !fromSphere) found += carried * uSky * (uAmbient * ${f(SCENE.skyGain)});
      break;
    }
    o += d * t;
    carried *= uFloor * pool(o);
    found += carried * floorLight(o, lightRay(frame, u.zw));
    d = cosineRay(vec3(0.0, 1.0, 0.0), u.xy);
    fromSphere = false;
  }
  return found;
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  mat2x3 frame = basis(uToLight);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < uSamples; i++) {
    uvec4 seed = uvec4(uvec2(gl_FragCoord.xy), uint(uFrame * 64 + i), 0u);
    vec2 jitter = random(seed + uvec4(0u, 0u, 0u, 97u)).xy - 0.5;
    sum += trace(pixel + jitter, seed, frame);
  }
  vec3 mean = sum / float(uSamples);
  if (uFrame > 0) mean = mix(texelFetch(uPrevious, ivec2(gl_FragCoord.xy), 0).rgb, mean, 1.0 / float(uFrame + 1));
  color = vec4(uPacked ? sqrt(clamp(mean, 0.0, 1.0)) : mean, 1.0);
}`;

const SHOW = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uImage;
uniform vec2 uScreen;
uniform bool uPacked;
uniform bool uGray;
out vec4 color;
${HASH}
void main() {
  vec3 c = texture(uImage, gl_FragCoord.xy / uScreen).rgb;
  if (uPacked) c *= c;
  if (uGray) {
    vec3 lms = vec3(
      dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
      dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
      dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005)));
    float l = dot(pow(max(lms, 0.0), vec3(1.0 / 3.0)), vec3(0.2104542553, 0.7936177850, -0.0040720468));
    c = vec3(l * l * l);
  }
  c = clamp(c, 0.0, 1.0);
  c = mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, vec3(lessThan(c, vec3(0.0031308))));
  // Half a level of noise hides the bands of the dark backdrop
  float grain = random(uvec4(uvec2(gl_FragCoord.xy), 7u, 7u)).x - 0.5;
  color = vec4(c + grain / 255.0, 1.0);
}`;

/** Paths per pixel after which the picture is clean and the GPU can rest */
const ENOUGH = 512;
const MAX_BATCH = 16;
/** Paths per pixel in one go, where the GPU cannot average frames */
const SINGLE_PASS = 48;
/** GPU time to aim for per frame, in ms, so aiming the light stays fluid */
const FRAME_BUDGET = 12;
const TIMED_FRAMES = 8;

function link(gl: ExpoWebGLRenderingContext, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) throw new Error('No shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader error');
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'Link error');
  }
  return program;
}

/** Progressive path tracer for the Studio sphere. Throws where WebGL 2 is missing. */
export class PathTracer {
  private readonly trace: WebGLProgram;
  private readonly show: WebGLProgram;
  private readonly places = new Map<string, WebGLUniformLocation | null>();
  private targets: { texture: WebGLTexture; buffer: WebGLFramebuffer }[] = [];
  private size: [number, number] = [1, 1];
  private averages = true;
  private frame = 0;
  private samples = 0;
  private batch = 2;
  private timed = 0;

  /** `density` is screen pixels per dp and `scale` the traced pixels per dp */
  constructor(
    private readonly gl: ExpoWebGLRenderingContext,
    private readonly density: number,
    private scale: number,
  ) {
    this.trace = link(gl, TRACE);
    this.show = link(gl, SHOW);
    gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('EXT_color_buffer_half_float');
    this.allocate();
  }

  private allocate() {
    const { gl } = this;
    this.release();
    const ratio = this.scale / this.density;
    this.size = [
      Math.max(1, Math.round(gl.drawingBufferWidth * ratio)),
      Math.max(1, Math.round(gl.drawingBufferHeight * ratio)),
    ];
    this.targets = [this.target(), this.target()];
    if (this.averages && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      this.averages = false;
      this.allocate();
    }
    this.restart();
  }

  private target() {
    const { gl } = this;
    const texture = gl.createTexture();
    const buffer = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      this.averages ? gl.RGBA16F : gl.RGBA8,
      ...this.size,
      0,
      gl.RGBA,
      this.averages ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      null,
    );
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
      gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    }
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
      gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, buffer };
  }

  private release() {
    for (const { texture, buffer } of this.targets) {
      this.gl.deleteTexture(texture);
      this.gl.deleteFramebuffer(buffer);
    }
    this.targets = [];
  }

  private at(program: WebGLProgram, name: string) {
    const key = `${program === this.trace ? 't' : 's'}${name}`;
    if (!this.places.has(key)) this.places.set(key, this.gl.getUniformLocation(program, name));
    return this.places.get(key) ?? null;
  }

  /** Forgets the paths traced so far. Call it when the scene or the camera changes. */
  restart() {
    this.frame = 0;
    this.samples = 0;
  }

  get done() {
    return this.samples >= (this.averages ? ENOUGH : 1);
  }

  /** Traces one more batch, unless the picture is clean, and draws the result */
  draw(scene: TracedScene, ball: Ball, gray: boolean) {
    const { gl } = this;
    const started = performance.now();
    const traced = !this.done;
    if (traced) this.traceBatch(scene, ball);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(this.show);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.targets[0].texture);
    gl.uniform1i(this.at(this.show, 'uImage'), 0);
    gl.uniform2f(this.at(this.show, 'uScreen'), gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1i(this.at(this.show, 'uPacked'), this.averages ? 0 : 1);
    gl.uniform1i(this.at(this.show, 'uGray'), gray ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (traced && this.averages && this.timed < TIMED_FRAMES) this.tune(started);
    gl.endFrameEXP();
  }

  private traceBatch(scene: TracedScene, ball: Ball) {
    const { gl, trace } = this;
    const [previous, next] = this.targets;
    const count = this.averages ? this.batch : SINGLE_PASS;
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.buffer);
    gl.viewport(0, 0, ...this.size);
    gl.useProgram(trace);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, previous.texture);
    gl.uniform1i(this.at(trace, 'uPrevious'), 0);
    gl.uniform2f(this.at(trace, 'uSize'), ...this.size);
    gl.uniform3f(
      this.at(trace, 'uBall'),
      ball.cx * this.scale,
      ball.cy * this.scale,
      ball.r * this.scale,
    );
    gl.uniform1i(this.at(trace, 'uFrame'), this.frame);
    gl.uniform1i(this.at(trace, 'uSamples'), count);
    gl.uniform1i(this.at(trace, 'uPacked'), this.averages ? 0 : 1);
    gl.uniform3f(this.at(trace, 'uToLight'), ...lightDirection(scene.highlight));
    gl.uniform3f(this.at(trace, 'uLight'), ...linearRgb(scene.light));
    gl.uniform3f(this.at(trace, 'uSky'), ...linearRgb(scene.sky));
    gl.uniform3f(this.at(trace, 'uFloor'), ...linearRgb(scene.floor));
    gl.uniform3f(this.at(trace, 'uBase'), ...linearRgb(scene.base));
    gl.uniform1f(this.at(trace, 'uSpread'), lightSpread(scene.lightSize));
    gl.uniform1f(this.at(trace, 'uAmbient'), scene.ambient);
    gl.uniform3fv(
      this.at(trace, 'uTones[0]'),
      new Float32Array(scene.tones.flatMap((hex) => chroma(hex).oklab())),
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.targets = [next, previous];
    this.frame++;
    this.samples += count;
  }

  /** Reads a pixel back to wait for the GPU, then fits the work of a frame to its speed */
  private tune(started: number) {
    const { gl } = this;
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    // The first frame also pays for the shader compiler
    if (this.timed++ === 0) return;
    const spent = Math.max(1, performance.now() - started);
    if (this.batch === 1 && spent > 2 * FRAME_BUDGET && this.scale > 0.75) {
      this.scale = Math.max(0.75, this.scale * 0.75);
      this.allocate();
      return;
    }
    const fit = Math.round((this.batch * FRAME_BUDGET) / spent);
    // A changed batch would weigh the frames unevenly, so the average starts over
    const batch = Math.min(MAX_BATCH, this.batch * 2, Math.max(1, fit));
    if (batch !== this.batch) {
      this.batch = batch;
      this.restart();
    }
  }
}
