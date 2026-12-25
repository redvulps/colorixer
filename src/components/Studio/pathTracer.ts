import type { ExpoWebGLRenderingContext } from 'expo-gl';

import {
  amongFacets,
  clampHighlight,
  GRID,
  type Highlight,
  insideOf,
  lampCenter,
  lampRadius,
  type Look,
  lookNumbers,
  type Material,
  MIRROR_STEPS,
  PLACES,
  SCENE,
  sceneLights,
  surfaceOf,
  type Vec3,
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
const steps = (count: number) => {
  let root = 2;
  for (let i = 0; i < 40; i++) root = (1 + root) ** (1 / (count + 1));
  const step = (i: number) => `${Math.floor(root ** -(i + 1) * 2 ** 32)}u`;
  return Array.from(
    { length: count / 4 },
    (_, i) => `uvec4(${[0, 1, 2, 3].map((k) => step(4 * i + k)).join(', ')})`,
  );
};
/** For the path itself, and for the walks inside the sphere */
const STEPS = [...steps(12), ...steps(4 * (SCENE.turns + 2))];

/** Views for which the light that comes back out is counted, and the walks for each */
const SHARES = 32;
const COUNTED = 6144;

/**
 * One batch of paths per pixel, averaged with the ones before. A sphere sits on a matte floor, lit
 * by a round one-sided lamp and an even sky. It is matte paint under a thin coat, or metal. Both
 * mirror light off GGX facets, each by its own angle, and the paint gets the light that the coat as
 * a whole lets by. In skin, wax and marble that light goes in and comes out at another place. Each
 * hit looks for the lamp, then the path goes on until it leaves the scene.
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
uniform float uSpread;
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
uniform bool uInside;
uniform vec3 uSteps;
uniform vec3 uKept;
uniform vec3 uEdge;
uniform vec3 uFade;
uniform highp sampler2D uShares;
uniform bool uCounting;
out vec4 color;
${HASH}
const uvec4 STEPS[${STEPS.length}] = uvec4[](${STEPS.join(', ')});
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
// One of the facets of the rough surface that the viewer sees (Heitz 2018)
vec3 facet(vec3 n, vec3 v, vec2 u) {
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
  return normalize(frame * h.xy + n * h.z);
}

float total(vec3 c) { return c.r + c.g + c.b; }
// Follows light back from the surface at n, seen from v, to the place where it went in. Sets n to
// that place and returns the share of each color that makes it. The way is picked for one color and
// weighed for all three (Wilkie et al. 2014), and wanted is how often each color gets to pick.
vec3 inside(inout vec3 n, vec3 v, int picked, vec3 wanted, uvec4 seed, bool first) {
  vec4 u = first ? even(3, seed.xy, seed.z) : random(seed);
  vec3 d = refract(-v, facet(n, v, u.xy), ${f(1 / SCENE.ior)});
  if (dot(d, n) >= 0.0) return vec3(0.0);
  vec3 p = n;
  vec3 odds = vec3(1.0);
  vec3 kept = vec3(1.0);
  for (int i = 0; i <= ${SCENE.turns}; i++) {
    seed.w++;
    u = first ? even(4 + i, seed.xy, seed.z) : random(seed);
    float far = -log(1.0 - u.x) * uSteps[picked];
    float b = dot(p, d);
    float wall = sqrt(max(0.0, b * b - dot(p, p) + 1.0)) - b;
    if (far >= wall) {
      n = normalize(p + d * wall);
      odds *= exp(-wall / uSteps);
      return kept * odds / dot(wanted, odds);
    }
    p += d * far;
    odds *= exp(-far / uSteps) / uSteps;
    kept *= uKept;
    float z = 2.0 * u.y - 1.0;
    d = vec3(sqrt(1.0 - z * z) * vec2(cos(TAU * u.z), sin(TAU * u.z)), z);
  }
  // By now the light wanders with no direction. Where it leaves a ball follows from how deep it is:
  // exactly if nothing fades (Poisson's integral), and closely, with an exact total, if it does.
  float depth = max(0.01, length(p));
  vec3 g = depth / uEdge;
  vec3 rest = (uEdge - depth) / uEdge;
  float spread = rest[picked] + 2.0 * g[picked] * u.y;
  float off = rest[picked] * (1.0 - u.y) * (rest[picked] * (1.0 + g[picked]) / spread + rest[picked]) / spread;
  vec3 away = sqrt(rest * rest + 2.0 * g * off);
  odds *= rest * (1.0 + g) / (away * away * away);
  vec3 lost = exp(-2.0 * uFade * g);
  kept *= (1.0 + uFade * away) * exp(-uFade * away) * 2.0 * (1.0 - lost)
    / ((1.0 - exp(-2.0 * uFade)) * (1.0 + g - rest * lost));
  vec3 up = normalize(p);
  n = normalize(up * (1.0 - off) + basis(up) * (sqrt(max(0.0, off * (2.0 - off))) * vec2(cos(TAU * u.z), sin(TAU * u.z))));
  return kept * odds / dot(wanted, odds);
}

// Mean share of the light that comes back out toward a viewer, counted before
vec3 shareAt(float nv) {
  float x = clamp(nv * ${f(SHARES)} - 0.5, 0.0, ${f(SHARES - 1)});
  int i = min(int(x), ${SHARES - 2});
  vec3 share = mix(texelFetch(uShares, ivec2(i, 0), 0).rgb, texelFetch(uShares, ivec2(i + 1, 0), 0).rgb, x - float(i));
  return uPacked ? share * share * 4.0 : share;
}
vec3 countShares() {
  float nv = gl_FragCoord.x / ${f(SHARES)};
  vec3 sum = vec3(0.0);
  for (uint i = 0u; i < ${COUNTED}u; i++) {
    vec3 n = vec3(0.0, 0.0, 1.0);
    sum += inside(n, vec3(sqrt(1.0 - nv * nv), 0.0, nv), int(i % 3u), vec3(1.0 / 3.0), uvec4(0u, 0u, i, 0u), true);
  }
  return sum / ${f(COUNTED)};
}
vec2 onLamp(float i, vec2 u) { return vec2(fract(i * 0.3819660 + u.x), (i + u.y) / AIMS); }

vec4 trace(vec2 pixel, uvec4 seed, uint path, mat2x3 frame) {
  vec4 start = even(0, seed.xy, path);
  pixel += (start.xy - 0.5) * uSpread;
  float focal = uBall.z * ${f(Math.sqrt(SCENE.distance ** 2 - 1))};
  vec2 s = (pixel - uBall.xy) / focal;
  vec3 d = normalize(AHEAD + vec3(s.x, 0.0, 0.0) - UP * s.y);
  vec3 o = CAMERA;
  vec3 found = vec3(0.0);
  vec3 carried = vec3(1.0);
  float seen = 0.0;
  bool fromSphere = false;

  for (int bounce = 0; bounce <= ${SCENE.bounces}; bounce++) {
    if (total(carried) < 1e-6) break;
    seed.w = uint(2 * bounce);
    vec4 u = bounce < 2 ? even(1 + bounce, seed.xy, path) : random(seed);
    float ball = fromSphere ? -1.0 : hitSphere(o, d);
    if (ball > 0.0) {
      vec3 n = normalize(o + d * ball);
      vec3 v = -d;
      float mirrored = mirroredAt(dot(n, v));
      vec3 paint = uMetal || uInside ? vec3(0.0) : uBase * (1.0 - mirrored);
      vec3 gain = uMetal ? 1.0 + uAmong * ((1.0 - mirrored) / mirrored) : vec3(1.0);
      float aims = bounce == 0 ? AIMS : 1.0;
      vec3 entry = n;
      vec3 sent = paint;
      vec3 around = vec3(0.0);
      if (uInside && bounce == 0) {
        // The share of light that comes back out changes a lot from walk to walk, but its mean is
        // known. So the walks only say how the light where it went in differs from the light at n.
        vec3 known = (1.0 - mirrored) * shareAt(dot(n, v));
        around = uSky * (0.5 + 0.5 * n.y) + uFloor * (uSky + uLight * uLamp.y / length(uLamp)) * (0.25 - 0.25 * n.y);
        found = known * around;
        paint = known;
        float drawn = random(uvec4(seed.xyz, 63u)).x;
        float bright = 0.0;
        for (int color = 0; color < 3; color++) {
          vec3 at = n;
          uvec4 walk = uvec4(seed.xy, 3u * path + uint(color), 0u);
          vec3 share = (1.0 - mirrored) * inside(at, v, color, vec3(1.0 / 3.0), walk, true);
          for (float i = float(color); i < AIMS; i += 3.0) {
            vec4 ray = lampRay(at, frame, onLamp(i, u.zw));
            found += share * uLight * (ray.w * max(0.0, dot(at, ray.xyz)) / AIMS);
          }
          paint -= share / 3.0;
          // The path goes on from one of the three, more often from one that gives more light
          float mine = total(share);
          if (mine <= 0.0) continue;
          bright += mine;
          if (mine > drawn * bright) {
            drawn = drawn * bright / mine;
            entry = at;
            sent = share / mine;
          } else {
            drawn = (drawn * bright - mine) / (bright - mine);
          }
        }
        sent *= bright / 3.0;
      } else if (uInside) {
        vec3 wanted = carried / total(carried);
        uvec4 walk = uvec4(seed.xyz, 64u * uint(bounce));
        float pick = random(walk).w;
        int color = pick < wanted.r ? 0 : pick < wanted.r + wanted.g ? 1 : 2;
        sent = (1.0 - mirrored) * inside(entry, v, color, wanted, walk, false);
        vec4 ray = lampRay(entry, frame, u.zw);
        found += carried * sent * uLight * (ray.w * max(0.0, dot(entry, ray.xyz)));
      }
      if (bounce == 0) {
        // An even spread over the lamp, turned at random, keeps the sphere clean from the start
        seen = 1.0;
        for (float i = 0.0; i < AIMS; i++) {
          found += byAiming(n, v, paint, gain, lampRay(n, frame, onLamp(i, u.zw)), AIMS) / AIMS;
        }
      } else {
        found += carried * byAiming(n, v, paint, gain, lampRay(n, frame, u.zw), 1.0);
      }
      vec3 l = reflect(-v, facet(n, v, u.xy));
      vec3 shine = gain * facetTint(sqrt(max(0.0, 0.5 + 0.5 * dot(v, l)))) * unblocked(n, v, l);
      if (dot(n, l) > 0.0) found += carried * shine * byMirroring(n, v, l, aims);
      float chance = uMetal ? 1.0 : clamp(mirrored, 0.15, 0.85);
      seed.w += 1u;
      float pick = bounce == 0 ? start.z : bounce == 1 ? start.w : random(seed).x;
      if (pick < chance) {
        if (dot(n, l) <= 0.0) break;
        d = l;
        carried *= shine / chance;
      } else {
        d = cosineRay(entry, u.xy);
        carried *= sent / (1.0 - chance);
        found -= carried * around;
        n = entry;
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
  for (int i = 0; i < uSamples && !uCounting; i++) {
    uvec4 seed = uvec4(uvec2(gl_FragCoord.xy), uint(uFrame * 64 + i), 0u);
    sum += trace(pixel, seed, uint(uFirst + i), frame);
  }
  vec4 mean = uCounting ? vec4(countShares(), 1.0) : sum / float(uSamples);
  if (uFrame > 0) mean = mix(texelFetch(uPrevious, ivec2(gl_FragCoord.xy), 0), mean, float(uSamples) / float(uFirst + uSamples));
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
/** The same where light goes in, because each walk inside ends at another place */
const ENOUGH_INSIDE = 512;
const MAX_BATCH = 16;
/** Paths per pixel in one go, where the GPU cannot average frames */
const SINGLE_PASS = 48;
/** GPU time to aim for per frame, in ms, so aiming the light stays fluid */
const FRAME_BUDGET = 12;
/** The same once the picture has stood still for some paths, to finish it sooner */
const STILL_BUDGET = 33;
const STILL = 32;
const TIMED_FRAMES = 8;
/** A read back faster than this, in ms, found the GPU idle */
const NO_WAIT = 2;
/** Paths for each place that the palette comes from. Its tones are means of many places. */
const TONE_PATHS = 512;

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
  /** Light that comes back out of the material, and the material and color it was counted for */
  private shares?: { texture: WebGLTexture; buffer: WebGLFramebuffer; of: string };
  /** Light at the places that the palette comes from */
  private toned?: { texture: WebGLTexture; buffer: WebGLFramebuffer };
  private frame = 0;
  private samples = 0;
  private enough = ENOUGH;
  private batch = 2;
  private timed = 0;
  /** GPU time of one path per pixel, in ms, with its part of what a frame costs anyway */
  private cost = FRAME_BUDGET / 2;
  /** When the last batch went to the GPU, while the picture is not done */
  private sent?: number;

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
    this.targets = [this.target(this.size), this.target(this.size)];
    if (
      this.format !== 'packed' &&
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
    ) {
      this.format = this.format === 'float' ? 'half' : 'packed';
      this.allocate();
    }
    this.restart();
  }

  private target(size: [number, number]) {
    const { gl } = this;
    const [inner, type] = {
      float: [gl.RGBA32F, gl.FLOAT],
      half: [gl.RGBA16F, gl.HALF_FLOAT],
      packed: [gl.RGBA8, gl.UNSIGNED_BYTE],
    }[this.format];
    const texture = gl.createTexture();
    const buffer = gl.createFramebuffer();
    // Away from the units that the shaders read
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, ...size, 0, gl.RGBA, type, null);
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
    for (const target of [...this.targets, this.shares, this.toned]) {
      if (!target) continue;
      this.gl.deleteTexture(target.texture);
      this.gl.deleteFramebuffer(target.buffer);
    }
    this.targets = [];
    this.shares = undefined;
    this.toned = undefined;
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
    return this.progress >= 1;
  }

  /** Share of the paths traced so far, up to 1 */
  get progress() {
    return Math.min(1, this.samples / (this.averages ? this.enough : 1));
  }

  /** Traces one more batch, unless the picture is clean, and draws the result */
  draw(scene: TracedScene, ball: Ball, look: Look) {
    const { gl } = this;
    const started = performance.now();
    const traced = !this.done;
    if (traced) {
      this.catchUp();
      this.traceBatch(scene, ball);
      this.sent = this.done ? undefined : performance.now();
    }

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
    this.setScene(scene);
    this.enough = scene.material.inside ? ENOUGH_INSIDE : ENOUGH;
    const budget = this.samples < STILL ? FRAME_BUDGET : STILL_BUDGET;
    const fit = Math.min(MAX_BATCH, Math.max(1, Math.round(budget / this.cost)));
    const count = this.averages ? fit : SINGLE_PASS;
    gl.uniform2f(this.at(trace, 'uSize'), ...this.size);
    gl.uniform1f(this.at(trace, 'uSpread'), 1);
    const { cx, cy, r } = ball;
    gl.uniform3f(this.at(trace, 'uBall'), cx * this.scale, cy * this.scale, r * this.scale);
    gl.uniform1i(this.at(trace, 'uFrame'), this.frame);
    gl.uniform1i(this.at(trace, 'uFirst'), this.samples);
    gl.uniform1i(this.at(trace, 'uSamples'), count);
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.buffer);
    gl.viewport(0, 0, ...this.size);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.targets = [next, previous];
    this.frame++;
    this.samples += count;
    this.batch = count;
  }

  /** Linear light at PLACES, and last where the highlight is, for the palette */
  light(scene: TracedScene): Vec3[] {
    const { gl, trace } = this;
    this.toned ??= this.target([GRID + 1, GRID]);
    this.setScene(scene);
    gl.uniform2f(this.at(trace, 'uSize'), GRID, GRID);
    // Closer than a pixel of the grid, so places near the edge do not see past the sphere
    gl.uniform1f(this.at(trace, 'uSpread'), 0.5);
    gl.uniform1i(this.at(trace, 'uFrame'), 0);
    gl.uniform1i(this.at(trace, 'uFirst'), 0);
    gl.uniform1i(this.at(trace, 'uSamples'), TONE_PATHS);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.toned.buffer);
    const r = GRID / 2;
    gl.uniform3f(this.at(trace, 'uBall'), r, r, r);
    gl.viewport(0, 0, GRID, GRID);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // The pixel after the first row, with the sphere moved so that it sees the highlight
    const { x, y } = clampHighlight(scene.highlight);
    gl.uniform3f(this.at(trace, 'uBall'), GRID + 0.5 - x * r, GRID - 0.5 - y * r, r);
    gl.viewport(GRID, 0, 1, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const size = (GRID + 1) * GRID * 4;
    const pixels = this.averages ? new Float32Array(size) : new Uint8Array(size);
    const type = this.averages ? gl.FLOAT : gl.UNSIGNED_BYTE;
    gl.readPixels(0, 0, GRID + 1, GRID, gl.RGBA, type, pixels);
    const at = (column: number, row: number) => {
      const from = ((GRID - 1 - row) * (GRID + 1) + column) * 4;
      const color: Vec3 = [pixels[from], pixels[from + 1], pixels[from + 2]];
      return this.averages ? color : (color.map((v) => 4 * (v / 255) ** 2) as Vec3);
    };
    return [...PLACES.map(({ column, row }) => at(column, row)), at(GRID, GRID - 1)];
  }

  /** Gives the lamp, the colors and the material to the shader */
  private setScene(scene: TracedScene) {
    const { gl, trace } = this;
    gl.useProgram(trace);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.targets[0].texture);
    gl.uniform1i(this.at(trace, 'uPrevious'), 0);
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
    const inside = insideOf(scene.material, base);
    gl.uniform1i(this.at(trace, 'uInside'), inside ? 1 : 0);
    if (inside) {
      gl.uniform3f(this.at(trace, 'uSteps'), ...inside.steps);
      gl.uniform3f(this.at(trace, 'uKept'), ...inside.kept);
      gl.uniform3f(this.at(trace, 'uEdge'), ...inside.edge);
      gl.uniform3f(this.at(trace, 'uFade'), ...inside.fade);
      this.countShares(`${JSON.stringify(scene.material)} ${scene.base}`);
    }
  }

  /** Counts how much light comes back out of a material, unless it is the same as last time */
  private countShares(of: string) {
    const { gl, trace } = this;
    const { shares = { ...this.target([SHARES, 1]), of: '' } } = this;
    this.shares = shares;
    gl.activeTexture(gl.TEXTURE1);
    if (shares.of !== of) {
      shares.of = of;
      // A texture cannot be read while it is drawn
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, shares.buffer);
      gl.viewport(0, 0, SHARES, 1);
      gl.uniform1i(this.at(trace, 'uShares'), 1);
      gl.uniform1i(this.at(trace, 'uCounting'), 1);
      // The first frame of a picture does not blend with the one before
      gl.uniform1i(this.at(trace, 'uFrame'), 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.uniform1i(this.at(trace, 'uCounting'), 0);
    }
    gl.bindTexture(gl.TEXTURE_2D, shares.texture);
  }

  /**
   * Waits for the batch before this one, so frames do not queue up, and learns what a path costs.
   * One batch stays on its way: a GPU that waits for each frame takes three times as long.
   */
  private catchUp() {
    const { gl, sent } = this;
    if (sent === undefined || !this.averages || this.timed < TIMED_FRAMES) return;
    const asked = performance.now();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[0].buffer);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4));
    const now = performance.now();
    // Without a wait the batch was done earlier, so its time only says that more would fit
    const cost =
      now - asked < NO_WAIT
        ? Math.min(this.cost / 2, (now - sent) / this.batch)
        : (now - sent) / this.batch;
    this.cost = Math.max(0.1, this.cost + 0.3 * (cost - this.cost));
  }

  /** Times the first frames one by one, and traces fewer pixels where the GPU is too slow */
  private tune(started: number) {
    const { gl } = this;
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    // The first frame also pays for the shader compiler
    if (this.timed++ === 0) return;
    const spent = Math.max(0.1, performance.now() - started);
    this.cost = spent / this.batch;
    if (this.batch === 1 && spent > 2 * FRAME_BUDGET && this.scale > 0.75) {
      this.scale = Math.max(0.75, this.scale * 0.75);
      this.allocate();
    }
  }
}
