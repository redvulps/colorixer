import type { ExpoWebGLRenderingContext } from 'expo-gl';

import {
  amongFacets,
  type Highlight,
  lampCenter,
  lampRadius,
  type Look,
  lookNumbers,
  type Material,
  MIRROR_STEPS,
  SCENE,
  sceneLights,
  surfaceOf,
} from '@/src/utils/sphereScene';

/** What the light meets on its way. All colors are the ones the user picked. */
export interface TracedScene {
  base: string;
  light: string;
  sky: string;
  floor: string;
  highlight: Highlight;
  lightSize: number;
  ambient: number;
  material: Material;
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
 * Even steps for 12 numbers at a time, each step a power of the same root (Roberts 2018). Paths
 * that step this way cover the lamp and the directions sooner than chance does: the picture is as
 * clean with about half the paths.
 */
const STEPS = (() => {
  let root = 2;
  for (let i = 0; i < 40; i++) root = (1 + root) ** (1 / 13);
  const step = (i: number) => `${Math.floor(root ** -(i + 1) * 2 ** 32)}u`;
  return [0, 4, 8].map((i) => `uvec4(${[0, 1, 2, 3].map((k) => step(i + k)).join(', ')})`);
})();

/**
 * One batch of paths per pixel, averaged with the ones before. A sphere sits on a matte floor, lit
 * by a round one-sided lamp and an even sky. It is matte paint under a thin coat, or metal. Both
 * mirror light off GGX facets, each by its own angle, and the paint gets the light that the coat as
 * a whole lets by. Each hit looks for the lamp, then the path goes on until it leaves the scene.
 * `scripts/reference` holds the same scene for Blender Cycles and measures one against the other.
 */
const TRACE = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uPrevious;
uniform vec2 uSize;
uniform vec3 uBall;
uniform int uFrame;
uniform int uFirst;
uniform int uSamples;
uniform bool uPacked;
uniform vec3 uLamp;
uniform float uLampRadius;
uniform vec3 uLight;
uniform vec3 uSky;
uniform vec3 uFloor;
uniform vec3 uBase;
uniform bool uMetal;
uniform float uAlpha2;
uniform float uMirrored[${MIRROR_STEPS + 1}];
uniform vec3 uAmong;
out vec4 color;
${HASH}
const uvec4 STEPS[3] = uvec4[](${STEPS.join(', ')});
// Four numbers that start at random for each pixel and go on in even steps from path to path
vec4 even(int use, uvec2 pixel, uint path) {
  return vec4((pcg(uvec4(pixel, 0u, uint(use) + 1000u)) + path * STEPS[use]) >> 8u) / 16777216.0;
}
const float TAU = 6.2831853;
const float AIMS = 12.0;
const vec3 CAMERA = vec3(0.0, ${f(SCENE.distance * Math.sin(SCENE.pitch))}, ${f(SCENE.distance * Math.cos(SCENE.pitch))});
const vec3 UP = vec3(0.0, ${f(Math.cos(SCENE.pitch))}, ${f(-Math.sin(SCENE.pitch))});
const vec3 AHEAD = vec3(0.0, ${f(-Math.sin(SCENE.pitch))}, ${f(-Math.cos(SCENE.pitch))});

// The sphere is centered at the origin and the floor is at y = -1
mat2x3 basis(vec3 n) {
  vec3 t = normalize(cross(abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), n));
  return mat2x3(t, cross(n, t));
}
vec2 disc(vec2 u) {
  float a = TAU * u.x;
  return sqrt(u.y) * vec2(cos(a), sin(a));
}
vec3 cosineRay(vec3 n, vec2 u) {
  return normalize(basis(n) * disc(u) + n * sqrt(max(0.0, 1.0 - u.y)));
}
float hitSphere(vec3 o, vec3 d) {
  float b = dot(o, d);
  float h = b * b - dot(o, o) + 1.0;
  if (h < 0.0) return -1.0;
  return -b - sqrt(h);
}
float hitFloor(vec3 o, vec3 d) { return d.y < -1e-4 ? -(o.y + 1.0) / d.y : -1.0; }

// Light from one point of the lamp, before the surface's own cosine: direction, and strength in w.
// 1 is what the center of the scene gets when it faces the lamp.
vec4 lampRay(vec3 p, mat2x3 frame, vec2 u) {
  vec3 at = uLamp + frame * (uLampRadius * disc(u));
  vec3 to = at - p;
  float d2 = dot(to, to);
  vec3 l = to / sqrt(d2);
  // The floor hides the part of a low lamp that hangs below it
  if (at.y < -1.0) return vec4(l, 0.0);
  float facing = max(0.0, dot(l, uLamp) / length(uLamp));
  // A low lamp touches the floor. Without this bound, paths that end right there leave bright dots.
  float r2 = uLampRadius * uLampRadius;
  return vec4(l, facing * (dot(uLamp, uLamp) + r2) / max(d2, 0.05 * r2));
}

float fresnel(float c) {
  float g = sqrt(${f(SCENE.ior ** 2)} - 1.0 + c * c);
  float a = (g - c) / (g + c);
  float b = (c * (g + c) - 1.0) / (c * (g - c) + 1.0);
  return 0.5 * a * a * (1.0 + b * b);
}
float smithRoot(float c) { return sqrt(uAlpha2 + (1.0 - uAlpha2) * c * c); }
// All the light the surface mirrors
float mirroredAt(float nv) {
  float x = clamp(nv, 0.0, 1.0) * ${f(MIRROR_STEPS)};
  int i = min(int(x), ${MIRROR_STEPS - 1});
  return mix(uMirrored[i], uMirrored[i + 1], x - float(i));
}
// Color that one facet gives the light it mirrors
vec3 facetTint(float vh) {
  if (!uMetal) return vec3(fresnel(vh));
  float away = max(0.0, 1.0 - vh);
  float squared = away * away;
  return mix(uBase, vec3(1.0), squared * squared * away);
}
// How likely the facets are to mirror v to l, times pi. The cross product keeps small angles exact.
float byFacets(vec3 n, vec3 v, vec3 l) {
  vec3 h = normalize(v + l);
  vec3 across = cross(n, h);
  float nh = dot(n, h);
  float k = dot(across, across) + uAlpha2 * nh * nh;
  float nv = max(1e-4, dot(n, v));
  return uAlpha2 / (k * k) * 0.5 / (nv + smithRoot(nv));
}
// Share of the light sent to l that the other facets let through
float unblocked(vec3 n, vec3 v, vec3 l) {
  float nl = dot(n, l);
  if (nl <= 0.0) return 0.0;
  float nv = max(1e-4, dot(n, v));
  float rv = smithRoot(nv);
  return nl * (nv + rv) / (nv * smithRoot(nl) + nl * rv);
}
// Brightness of the lamp itself
float glow() { return 1.0 + dot(uLamp, uLamp) / (uLampRadius * uLampRadius); }

// Small highlights are easier to find by mirroring the view and large ones by aiming at the lamp, so
// both ways share the work (Veach and Guibas 1995). aims is how many times a hit aims at the lamp.
vec3 byAiming(vec3 n, vec3 v, vec3 paint, vec3 gain, vec4 ray, float aims) {
  float nl = dot(n, ray.xyz);
  if (nl <= 0.0 || ray.w <= 0.0) return vec3(0.0);
  float found = byFacets(n, v, ray.xyz);
  float aimed = aims * glow() / ray.w;
  vec3 tint = gain * facetTint(sqrt(max(0.0, 0.5 + 0.5 * dot(v, ray.xyz))));
  return uLight * ray.w * (paint * nl + tint * (found * unblocked(n, v, ray.xyz) * aimed / (aimed + found)));
}
vec3 byMirroring(vec3 n, vec3 v, vec3 l, float aims) {
  vec3 axis = normalize(uLamp);
  float facing = dot(l, axis);
  if (facing <= 0.0) return vec3(0.0);
  float reach = dot(uLamp - n, axis) / facing;
  vec3 at = n + l * reach;
  float r2 = uLampRadius * uLampRadius;
  if (at.y < -1.0 || dot(at - uLamp, at - uLamp) > r2) return vec3(0.0);
  float found = byFacets(n, v, l);
  float aimed = aims * reach * reach / (facing * r2);
  return uLight * (glow() * found / (aimed + found));
}
// A mirror direction off the rough surface, picked by the facets the viewer sees (Heitz 2018)
vec3 glossRay(vec3 n, vec3 v, vec2 u) {
  float alpha = sqrt(uAlpha2);
  mat2x3 frame = basis(n);
  vec3 local = vec3(v * frame, dot(v, n));
  vec3 s = normalize(vec3(alpha * local.xy, local.z));
  float len = dot(s.xy, s.xy);
  vec3 t1 = len > 0.0 ? vec3(-s.y, s.x, 0.0) / sqrt(len) : vec3(1.0, 0.0, 0.0);
  vec3 t2 = cross(s, t1);
  vec2 p = disc(u);
  float k = 0.5 * (1.0 + s.z);
  p.y = (1.0 - k) * sqrt(max(0.0, 1.0 - p.x * p.x)) + k * p.y;
  vec3 h = p.x * t1 + p.y * t2 + sqrt(max(0.0, 1.0 - dot(p, p))) * s;
  h = normalize(vec3(alpha * h.xy, max(0.0, h.z)));
  return reflect(-v, normalize(frame * h.xy + n * h.z));
}

vec4 trace(vec2 pixel, uvec4 seed, uint path, mat2x3 frame) {
  vec4 start = even(0, seed.xy, path);
  pixel += start.xy - 0.5;
  float focal = uBall.z * ${f(Math.sqrt(SCENE.distance ** 2 - 1))};
  vec2 s = (pixel - uBall.xy) / focal;
  vec3 d = normalize(AHEAD + vec3(s.x, 0.0, 0.0) - UP * s.y);
  vec3 o = CAMERA;
  vec3 found = vec3(0.0);
  vec3 carried = vec3(1.0);
  float seen = 0.0;
  bool fromSphere = false;

  for (int bounce = 0; bounce <= ${SCENE.bounces}; bounce++) {
    seed.w = uint(2 * bounce);
    vec4 u = bounce < 2 ? even(1 + bounce, seed.xy, path) : random(seed);
    float ball = fromSphere ? -1.0 : hitSphere(o, d);
    if (ball > 0.0) {
      vec3 n = normalize(o + d * ball);
      vec3 v = -d;
      float mirrored = mirroredAt(dot(n, v));
      vec3 paint = uMetal ? vec3(0.0) : uBase * (1.0 - mirrored);
      vec3 gain = uMetal ? 1.0 + uAmong * ((1.0 - mirrored) / mirrored) : vec3(1.0);
      float aims = bounce == 0 ? AIMS : 1.0;
      if (bounce == 0) {
        // An even spread over the lamp, turned at random, keeps the sphere clean from the start
        seen = 1.0;
        vec3 sum = vec3(0.0);
        for (float i = 0.0; i < AIMS; i++) {
          vec2 at = vec2(fract(i * 0.3819660 + u.z), (i + u.w) / AIMS);
          sum += byAiming(n, v, paint, gain, lampRay(n, frame, at), AIMS);
        }
        found = sum / AIMS;
      } else {
        found += carried * byAiming(n, v, paint, gain, lampRay(n, frame, u.zw), 1.0);
      }
      vec3 l = glossRay(n, v, u.xy);
      vec3 sent = gain * facetTint(sqrt(max(0.0, 0.5 + 0.5 * dot(v, l)))) * unblocked(n, v, l);
      if (dot(n, l) > 0.0) found += carried * sent * byMirroring(n, v, l, aims);
      float chance = uMetal ? 1.0 : clamp(mirrored, 0.15, 0.85);
      seed.w += 1u;
      float pick = bounce == 0 ? start.z : bounce == 1 ? start.w : random(seed).x;
      if (pick < chance) {
        if (dot(n, l) <= 0.0) break;
        d = l;
        carried *= sent / chance;
      } else {
        d = cosineRay(n, u.xy);
        carried *= paint / (1.0 - chance);
      }
      o = n;
      fromSphere = true;
      continue;
    }
    float t = hitFloor(o, d);
    if (t < 0.0) {
      // Past the horizon the camera goes on seeing the floor, which only the sky reaches there
      found += carried * uSky * (bounce == 0 ? uFloor : vec3(1.0));
      break;
    }
    o += d * t;
    o.y = -1.0;
    carried *= uFloor;
    vec4 ray = lampRay(o, frame, u.zw);
    if (ray.y > 0.0 && ray.w > 0.0 && hitSphere(o, ray.xyz) < 0.0) {
      found += carried * uLight * (ray.w * ray.y);
    }
    d = cosineRay(vec3(0.0, 1.0, 0.0), u.xy);
    fromSphere = false;
  }
  return vec4(found, seen);
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  mat2x3 frame = basis(normalize(uLamp));
  vec4 sum = vec4(0.0);
  for (int i = 0; i < uSamples; i++) {
    uvec4 seed = uvec4(uvec2(gl_FragCoord.xy), uint(uFrame * 64 + i), 0u);
    sum += trace(pixel, seed, uint(uFirst + i), frame);
  }
  vec4 mean = sum / float(uSamples);
  if (uFrame > 0) mean = mix(texelFetch(uPrevious, ivec2(gl_FragCoord.xy), 0), mean, 1.0 / float(uFrame + 1));
  // Eight bits have to hold light above 1 too
  color = uPacked ? vec4(sqrt(clamp(mean.rgb / 4.0, 0.0, 1.0)), mean.a) : mean;
}`;

/** The same steps as `develop` in sphereScene.ts, which the 9 tones go through */
const SHOW = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uImage;
uniform vec2 uScreen;
uniform bool uPacked;
uniform bool uGray;
uniform vec4 uLook;
uniform vec4 uTints;
out vec4 color;
${HASH}
vec3 toLab(vec3 c) {
  vec3 lms = pow(max(vec3(0.0), vec3(
    dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
    dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
    dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005)))), vec3(1.0 / 3.0));
  return vec3(
    dot(lms, vec3(0.2104542553, 0.7936177850, -0.0040720468)),
    dot(lms, vec3(1.9779984951, -2.4285922050, 0.4505937099)),
    dot(lms, vec3(0.0259040371, 0.7827717662, -0.8086757660)));
}
vec3 fromLab(vec3 lab) {
  vec3 lms = vec3(
    lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z,
    lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z,
    lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z);
  lms = lms * lms * lms;
  return vec3(
    dot(lms, vec3(4.0767416621, -3.3077115913, 0.2309699292)),
    dot(lms, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    dot(lms, vec3(-0.0041960863, -0.7034186147, 1.7076147010)));
}
// Largest share of the chroma, up to most, that keeps the color under full light or above black
float share(vec3 lab, float most, bool under) {
  float low = 0.0;
  float high = most;
  float t = most;
  for (int i = 0; i <= 10; i++) {
    vec3 c = fromLab(vec3(lab.x, lab.yz * t));
    bool passes = under ? max(c.r, max(c.g, c.b)) <= 1.0005 : min(c.r, min(c.g, c.b)) >= -0.0005;
    if (passes) low = t;
    else high = t;
    if (low == most) break;
    t = 0.5 * (low + high);
  }
  return low;
}
vec4 texel(ivec2 at) {
  return texelFetch(uImage, clamp(at, ivec2(0), textureSize(uImage, 0) - 1), 0);
}
void main() {
  // Not every GPU blends float texels by itself
  vec2 place = gl_FragCoord.xy / uScreen * vec2(textureSize(uImage, 0)) - 0.5;
  ivec2 corner = ivec2(floor(place));
  vec2 part = place - vec2(corner);
  vec4 traced = mix(
    mix(texel(corner), texel(corner + ivec2(1, 0)), part.x),
    mix(texel(corner + ivec2(0, 1)), texel(corner + ivec2(1, 1)), part.x), part.y);
  vec3 c = traced.rgb;
  if (uPacked) c *= c * 4.0;
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  if (y > ${f(SCENE.knee)}) {
    c *= (1.0 - ${f(1 - SCENE.knee)} * exp((${f(SCENE.knee)} - y) / ${f(1 - SCENE.knee)})) / y;
  }
  vec3 lab = toLab(c);
  float off = lab.x - uLook.x;
  vec3 graded = vec3(uLook.x + off * uLook.y,
    lab.yz + uLook.z * abs(off) * (off > 0.0 ? uTints.xy : uTints.zw));
  lab = mix(lab, graded, traced.a);
  lab.x = clamp(lab.x, 0.0, 1.0);
  if (uGray) lab.yz = vec2(0.0);
  // Same as toScreen in sphereScene.ts
  float bright = share(lab, ${f(1 + SCENE.ease)}, true);
  float near = max(0.0, 1.0 - abs(1.0 - bright) / ${f(SCENE.ease)});
  float kept = min(min(1.0, bright) - ${f(SCENE.ease / 4)} * near * near, share(lab, 1.0, false));
  c = fromLab(vec3(lab.x, lab.yz * max(0.0, kept)));
  c = clamp(c, 0.0, 1.0);
  c = mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, vec3(lessThan(c, vec3(0.0031308))));
  // Half a level of noise hides the bands of the dark backdrop
  float grain = random(uvec4(uvec2(gl_FragCoord.xy), 7u, 7u)).x - 0.5;
  color = vec4(c + grain / 255.0, 1.0);
}`;

/** Paths per pixel after which the picture is clean and the GPU can rest */
const ENOUGH = 256;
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
  /** How the light is kept between frames: the best the GPU can draw to */
  private format: 'float' | 'half' | 'packed' = 'float';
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
    if (
      this.format !== 'packed' &&
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
    ) {
      this.format = this.format === 'float' ? 'half' : 'packed';
      this.allocate();
    }
    this.restart();
  }

  private target() {
    const { gl } = this;
    const [inner, type] = {
      float: [gl.RGBA32F, gl.FLOAT],
      half: [gl.RGBA16F, gl.HALF_FLOAT],
      packed: [gl.RGBA8, gl.UNSIGNED_BYTE],
    }[this.format];
    const texture = gl.createTexture();
    const buffer = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, ...this.size, 0, gl.RGBA, type, null);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
      gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    }
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
      gl.texParameteri(gl.TEXTURE_2D, filter, gl.NEAREST);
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

  private get averages() {
    return this.format !== 'packed';
  }

  get done() {
    return this.samples >= (this.averages ? ENOUGH : 1);
  }

  /** Traces one more batch, unless the picture is clean, and draws the result */
  draw(scene: TracedScene, ball: Ball, look: Look) {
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
    gl.uniform1i(this.at(this.show, 'uGray'), look.bw ? 1 : 0);
    const { middle, contrast, shift, lampTint, skyTint } = lookNumbers(scene, look);
    gl.uniform4f(this.at(this.show, 'uLook'), middle, contrast, shift, 0);
    gl.uniform4f(this.at(this.show, 'uTints'), ...lampTint, ...skyTint);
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
    gl.uniform1i(this.at(trace, 'uFirst'), this.samples);
    gl.uniform1i(this.at(trace, 'uSamples'), count);
    gl.uniform1i(this.at(trace, 'uPacked'), this.averages ? 0 : 1);
    gl.uniform3f(this.at(trace, 'uLamp'), ...lampCenter(scene.highlight));
    gl.uniform1f(this.at(trace, 'uLampRadius'), lampRadius(scene.lightSize));
    const { base, lamp, sky, floor } = sceneLights(scene);
    gl.uniform3f(this.at(trace, 'uLight'), ...lamp);
    gl.uniform3f(this.at(trace, 'uSky'), ...sky);
    gl.uniform3f(this.at(trace, 'uFloor'), ...floor);
    gl.uniform3f(this.at(trace, 'uBase'), ...base);
    const { metal, alpha2, mirrored, mean } = surfaceOf(scene.material);
    gl.uniform1i(this.at(trace, 'uMetal'), metal ? 1 : 0);
    gl.uniform1f(this.at(trace, 'uAlpha2'), alpha2);
    gl.uniform1fv(this.at(trace, 'uMirrored'), mirrored);
    const [r, g, b] = base.map((v) => amongFacets(v, mean));
    gl.uniform3f(this.at(trace, 'uAmong'), r, g, b);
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
