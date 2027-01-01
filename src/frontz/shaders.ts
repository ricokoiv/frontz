import { DETAIL, KIND } from "./cityLayer";
import { TALL } from "./tilt";

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
`;

export const FULLSCREEN = `${HEAD}
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Lift of a building's roof on screen, in city pixels. */
const LIFT = `
const int MAX_LIFT = 52;
int lift(float metres) { return int(min(metres * 0.27 + 1.0, float(MAX_LIFT))); }
`;

export const WALL = 7;
export const ROOF = 8;

/**
 * Runs once per city: extrudes the footprints into an oblique view. Writes
 * kind, the distance down to the ground pixel this one belongs to, the
 * building's random byte, and height (for a wall: height above the street).
 */
export const BAKE = `${HEAD}${LIFT}
uniform sampler2D uCity;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(uCity, 0);
  int prev = -1;
  for (int k = MAX_LIFT; k >= 0; k--) {
    ivec2 q = ivec2(p.x, min(p.y + k, size.y - 1));
    vec4 c = texelFetch(uCity, q, 0);
    int h = c.r > 0.0 ? lift(c.r * 255.0) : 0;
    if (h >= k && h > 0) {
      bool roof = h == k || prev >= h;
      // The far edge of a roof is lit by the sky: mark it for a rim light.
      float edge = texelFetch(uCity, max(q - ivec2(0, 1), ivec2(0)), 0).b == c.b ? 0.0 : 1.0;
      o = vec4(float(roof ? ${ROOF} : ${WALL}) / 255.0, float(k) / 255.0, c.b,
        roof ? (min(c.r * 255.0, 250.0) * 0.5 + edge * 128.0) / 255.0 : float(k) / 255.0);
      return;
    }
    prev = h;
  }
  vec4 c = texelFetch(uCity, p, 0);
  // Shadow side: a taller building just left of an open pixel darkens it.
  float shade = 0.0;
  for (int s = 1; s <= 10; s++) {
    float hh = texelFetch(uCity, ivec2(max(p.x - s, 0), max(p.y - s / 2, 0)), 0).r * 255.0;
    if (hh > float(s) * 4.0) shade = 1.0;
  }
  // Streets store how far they are from the kerb instead of a building byte.
  int kind = int(c.g * 255.0 + 0.5);
  if (kind == ${KIND.street} || kind == ${KIND.avenue}) {
    float d = 12.0;
    for (int a = 0; a < 16; a++) {
      float t = float(a) * 0.3927;
      for (int r = 1; r <= 12; r++) {
        ivec2 q = clamp(p + ivec2(round(vec2(cos(t), sin(t)) * float(r))), ivec2(0), size - 1);
        int n = int(texelFetch(uCity, q, 0).g * 255.0 + 0.5);
        if (n != ${KIND.street} && n != ${KIND.avenue}) { d = min(d, float(r)); break; }
      }
    }
    c.b = d / 12.0;
  }
  // A bridge, or a road along a quay, stands over the water: the same light.
  if (kind == ${KIND.water})
    for (int s = 1; s <= 7; s++) {
      int n = int(texelFetch(uCity, max(p - ivec2(s, s / 2), ivec2(0)), 0).g * 255.0 + 0.5);
      if (n == ${KIND.street} || n == ${KIND.avenue}) shade = 1.0;
      // Straight down too, or one along the light would have none.
      n = int(texelFetch(uCity, max(p - ivec2(0, (s + 1) / 2), ivec2(0)), 0).g * 255.0 + 0.5);
      if (n == ${KIND.street} || n == ${KIND.avenue}) shade = 1.0;
    }
  o = vec4(c.g, 0.0, c.b, shade);
}`;

/**
 * The same for the tilted view, which finds the walls itself: height in metres,
 * kind, the building's random byte or the distance from the kerb, and shade.
 */
export const RAISE = `${HEAD}
uniform sampler2D uCity;
uniform sampler2D uBaked;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(uCity, p, 0);
  int kind = int(c.g * 255.0 + 0.5);
  float mid = c.b;
  if (kind == ${KIND.street} || kind == ${KIND.avenue}) {
    vec4 b = texelFetch(uBaked, p, 0);
    // A street the flat view hides behind a building has no distance there.
    mid = int(b.r * 255.0 + 0.5) == kind ? b.b : 0.5;
  }
  // The light comes from the upper left, a little above the roofs.
  float shade = 0.0;
  for (int s = 1; s <= 64; s++) {
    ivec2 q = p - ivec2(s, s / 2);
    if (q.x < 0 || q.y < 0) break;
    float over = (texelFetch(uCity, q, 0).r - c.r) * 255.0 * ${TALL.toFixed(2)};
    if (over > float(s) * 1.3) { shade = 1.0; break; }
  }
  if (kind == ${KIND.water}) shade = max(shade, texelFetch(uBaked, p, 0).a * float(int(texelFetch(uBaked, p, 0).r * 255.0 + 0.5) == kind));
  o = vec4(c.r, c.g, mid, shade);
}`;

/** The tallest of each four texels: what a ray can pass over in one step. */
export const TOPS = `${HEAD}
uniform sampler2D uFrom;
uniform int uLevel;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  ivec2 last = textureSize(uFrom, uLevel) - 1;
  float top = 0.0;
  // A level with an odd side leaves a last row that only a third texel reaches.
  for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++)
    top = max(top, texelFetch(uFrom, min(p + ivec2(x, y), last), uLevel).r);
  o = vec4(top);
}`;

/** Levels of those, the first at half the city's resolution. */
export const LEVELS = 4;

/** Finds what a ray from the tilted camera meets first. */
const MARCH = `
uniform sampler2D uRaised;
uniform sampler2D uTops;
uniform vec2 uBack;     // how far over the ground a pixel of height hides
uniform float uTop;     // the tallest building, in city pixels
const float TALL = ${TALL.toFixed(2)};

// Takes the ground point it would meet with no buildings about. Gives the city
// pixel it meets, how high, and whether from the side.
vec2 march(vec2 from, out float high, out bool side) {
  ivec2 size = textureSize(uRaised, 0);
  vec2 back = vec2(abs(uBack.x) < 1e-4 ? 1e-4 : uBack.x, abs(uBack.y) < 1e-4 ? 1e-4 : uBack.y);
  vec2 nudge = -sign(back) * 0.003;
  vec2 ahead = step(0.0, -back);
  int level = ${LEVELS};
  high = uTop;
  side = false;
  for (int i = 0; i < 400; i++) {
    vec2 q = from + back * high + nudge;
    ivec2 c = ivec2(floor(q)) >> level;
    float top = 0.0;
    ivec2 px = c << level;
    if (px.x >= 0 && px.y >= 0 && px.x < size.x && px.y < size.y) {
      ivec2 last = level == 0 ? size - 1 : textureSize(uTops, level - 1) - 1;
      top = (level == 0 ? texelFetch(uRaised, c, 0).r
                        : texelFetch(uTops, min(c, last), level - 1).r) * 255.0 * TALL;
    }
    // The height at which the ray leaves this square.
    vec2 leaves = ((vec2(c) + ahead) * float(1 << level) - from) / back;
    float next = max(leaves.x, leaves.y);
    if (top > 0.0 && top > next) {
      if (level > 0) { high = min(high, top); level--; continue; }
      side = top > high + 0.01;
      high = min(high, top);
      return from + back * high + nudge;
    }
    if (next <= 0.0) break;
    high = next;
    level = min(level + 1, ${LEVELS});
  }
  high = 0.0;
  return from;
}`;

/** The city pixel under a point of the tilted view, plus one; 0 is off the map. */
export const PICK = `${HEAD}${MARCH}
uniform vec2 uFromHere;
out uvec4 o;
void main() {
  float high;
  bool side;
  ivec2 q = ivec2(floor(march(uFromHere, high, side)));
  ivec2 size = textureSize(uRaised, 0);
  bool on = q.x >= 0 && q.y >= 0 && q.x < size.x && q.y < size.y;
  o = on ? uvec4(q + 1, 0, 0) : uvec4(0u);
}`;

/** Gang colours at low resolution; its mips are the light they spill. */
export const TURF = `${HEAD}
uniform usampler2D uOwner;
uniform sampler2D uPalette;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) * 4;
  vec4 sum = vec4(0.0);
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    int id = int(texelFetch(uOwner, p + ivec2(x, y) * 2, 0).r & 4095u);
    if (id > 0) sum += vec4(texelFetch(uPalette, ivec2(id, 0), 0).rgb, 1.0);
  }
  o = sum / 4.0;
}`;

/**
 * How much of the ground around each tile was raided, 0 to 1. A raid leaves
 * its rim in crumbs: over a few tiles they make one smooth edge.
 */
export const RAID = `${HEAD}
uniform usampler2D uOwner;
out vec4 o;
bool raided(ivec2 t) {
  return (texelFetch(uOwner, clamp(t, ivec2(0), textureSize(uOwner, 0) - 1), 0).r & 8192u) != 0u;
}
void main() {
  ivec2 i = ivec2(gl_FragCoord.xy);
  // Well outside or well inside, which is nearly everywhere, nine tiles tell.
  int near = 0;
  for (int k = 0; k < 9; k++) near += int(raided(i + ivec2(k % 3 - 1, k / 3 - 1) * 2));
  if (near == 0 || near == 9) { o = vec4(near / 9); return; }
  float hit = 0.0;
  float all = 0.0;
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
    float w = max(1.0 - float(x * x + y * y) / 9.0, 0.0);
    w *= w;
    all += w;
    if (raided(i + ivec2(x, y))) hit += w;
  }
  o = vec4(hit / all);
}`;

const HASH = `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}`;

/** City pixels between patrol cars. */
export const GAP = 68;

/**
 * The patrol cars of a raid, two tries at finding a street for each cell of a
 * grid that starts one cell off the map. Holds where in its cell a car is, its
 * speed and its start, or nothing. They stay put, so once a tick will do.
 */
export const CARS = `${HEAD}
uniform sampler2D uBaked;
uniform usampler2D uOwner;
out uvec4 o;
${HASH}
void main() {
  ivec2 i = ivec2(gl_FragCoord.xy);
  vec2 c = vec2(i.x / 2 - 1, i.y - 1);
  vec2 seed = c + float(i.x % 2) * 31.0;
  vec2 in_ = 0.1 + 0.8 * vec2(hash(seed + 3.0), hash(seed + 9.0));
  vec2 car = (c + in_) * ${GAP.toFixed(1)};
  int kind = int(texelFetch(uBaked, clamp(ivec2(car), ivec2(0), textureSize(uBaked, 0) - 1), 0).r * 255.0 + 0.5);
  ivec2 t = clamp(ivec2(car / ${DETAIL.toFixed(1)}), ivec2(0), textureSize(uOwner, 0) - 1);
  bool here = (kind == ${KIND.street} || kind == ${KIND.avenue}) && (texelFetch(uOwner, t, 0).r & 8192u) != 0u;
  o = here ? uvec4(vec4(in_, hash(seed), hash(seed + 5.0)) * 65535.0 + 0.5) : uvec4(0u);
}`;

/** What the flat view shows at a point: the bake has it ready. */
const SEEN = `
  ivec2 p = ivec2(floor(cp));
  if (p.x < 0 || p.y < 0 || p.x >= size.x || p.y >= size.y) return margin(cp);
  vec4 b = texelFetch(uBaked, p, 0);
  int kind = int(b.r * 255.0 + 0.5);
  float k = floor(b.g * 255.0 + 0.5);
  vec2 ground = cp + vec2(0.0, k);`;

/** And the tilted one, put the way the bake would have. */
const SEEN_TILTED = `
  float high;
  bool side;
  vec2 ground = march(cp, high, side);
  ivec2 p = ivec2(floor(ground));
  if (p.x < 0 || p.y < 0 || p.x >= size.x || p.y >= size.y) return margin(cp);
  vec4 r = texelFetch(uRaised, p, 0);
  int kind = int(r.g * 255.0 + 0.5);
  vec4 b = vec4(r.g, 0.0, r.b, r.a);
  cp = ground;
  if (side) {
    kind = ${WALL};
    // Which way the wall faces: away from where the building is.
    vec2 out_ = vec2(0.0);
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      float h = texelFetch(uRaised, clamp(p + ivec2(x, y), ivec2(0), size - 1), 0).r * 255.0 * TALL;
      if (h < high) out_ += vec2(x, y);
    }
    out_ = normalize(out_ + uBack * 0.01);
    // The bays run along it. Two metres to a step: a floor is lit, then dark.
    cp.x = abs(out_.x) > abs(out_.y) ? ground.y : ground.x;
    b.a = min(floor(high / TALL / 2.0), 127.0) / 255.0;
    face = dot(out_, vec2(-0.894, -0.447));
    // Night walls are lit from the street and the windows: less from the sky.
    face = uDay ? 1.02 + 0.20 * face : 1.15 + 0.35 * face;
  } else if (kind == ${KIND.building}) {
    kind = ${ROOF};
    vec2 far = ground - normalize(uBack) * 1.2;
    vec4 beyond = texelFetch(uRaised, clamp(ivec2(floor(far)), ivec2(0), size - 1), 0);
    float rim = beyond.r < r.r ? 1.0 : 0.0;
    b.a = (floor(min(r.r * 255.0, 250.0) * 0.5) + rim * 128.0) / 255.0;
    face = 1.0 - 0.35 * r.a;
  }`;

/** A raided block in the flat view: dark, lit by the patrol cars. */
const RAIDED = `
    float grey = dot(col, vec3(0.30, 0.59, 0.11));
    vec3 dark = mix(col, vec3(grey), 0.7) * (uDay ? vec3(0.30, 0.35, 0.48) : vec3(0.34, 0.39, 0.52));
    // Paper is too pale for light to show, so by day the raid brings its own dusk.
    vec3 there = uDay ? 1.0 - (1.0 - dark) * exp(-beams * 1.1) : dark + beams * (0.35 + 3.0 * grey);`;

/** And in the tilted one: light grey, so its walls and streets still show. */
const RAIDED_TILTED = `
    // The day's paper model with nobody's colour on it, the crumbs' neither.
    vec3 blank = daylight(cp, b, kind, gang, 0.0, 0.0, 0.0) * face;
    // Light grey: what is left of a turf, and not the brightest thing on the map.
    blank = clamp((blank - 0.5) * 1.15 + 0.5, 0.0, 1.0) * (uDay ? 0.82 : 0.58);
    // So pale a ground hardly gets lighter, so a lamp takes the other colours out of it.
    vec3 taken = max(beams.r, max(beams.g, beams.b)) - beams;
    vec3 there = blank * exp(-taken * 1.5);
    // By night colours are light still to be exposed.
    if (!uDay) there = -log(1.0 - there) / 2.1;`;

const city = (tilted: boolean) => `${HEAD}${tilted ? MARCH : ""}
uniform sampler2D uBaked;
uniform usampler2D uOwner;
uniform sampler2D uPalette;
uniform sampler2D uTurf;
uniform sampler2D uHeat;
uniform sampler2D uTerrain;
uniform sampler2D uRaid;
uniform usampler2D uCars;
uniform float uSurvey;
uniform vec2 uCam;      // centre, tiles
uniform float uScale;   // device pixels per tile
uniform vec2 uRes;
uniform float uTime;
uniform bool uDay;
uniform bool uSandy;    // open ground is dry fields and limestone
uniform int uMe;
uniform int uPicked;    // the gang pointed out in the standings
uniform float uSpot;    // 0 to 1: how far the rest is dimmed for it
uniform mat2 uGround;   // from the screen to the ground, in tiles
out vec4 o;

const float D = ${DETAIL.toFixed(1)};

${HASH}

int ownerOf(ivec2 t) {
  return int(texelFetch(uOwner, clamp(t, ivec2(0), textureSize(uOwner, 0) - 1), 0).r & 4095u);
}

float landAt(ivec2 t) {
  return texelFetch(uTerrain, clamp(t, ivec2(0), textureSize(uTerrain, 0) - 1), 0).r > 0.0 ? 1.0 : 0.0;
}

// The gang holding a point, from the four nearest tiles by weight, so turf
// edges run as curves and not as tile steps. lead is 0 on an edge, 1 inside.
// Water has no say: a shore's or bridge's last pixels can lie in a water tile.
int ownerAt(vec2 t, out float lead) {
  vec2 f = t - 0.5;
  ivec2 i = ivec2(floor(f));
  f = fract(f);
  ivec4 id = ivec4(ownerOf(i), ownerOf(i + ivec2(1, 0)), ownerOf(i + ivec2(0, 1)), ownerOf(i + 1));
  lead = 1.0;
  if (id == ivec4(id.x)) return id.x;
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  vec4 dry = w * vec4(landAt(i), landAt(i + ivec2(1, 0)), landAt(i + ivec2(0, 1)), landAt(i + 1));
  float all = dot(dry, vec4(1.0));
  // The menu has turf before it has terrain.
  if (all > 0.0) w = dry / all;
  int best = id.x;
  float most = -1.0;
  for (int k = 0; k < 4; k++) {
    float sum = dot(w, vec4(equal(id, ivec4(id[k]))));
    if (sum > most) { most = sum; best = id[k]; }
  }
  lead = clamp(2.0 * most - 1.0, 0.0, 1.0);
  return best;
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}

// The patrol cars around a point: each has a red and a blue lamp back to back,
// going round. They park in the streets only.
vec3 patrols(vec2 p) {
  const float GAP = ${GAP.toFixed(1)};
  vec3 sum = vec3(0.0);
  ivec2 cell = ivec2(floor(p / GAP));
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 c = cell + ivec2(x, y);
    for (int n = 0; n < 2; n++) {
      uvec4 found = texelFetch(uCars, ivec2((c.x + 1) * 2 + n, c.y + 1), 0);
      if (found.x == 0u) continue;
      vec4 car = vec4(found) / 65535.0;
      vec2 d = p - (vec2(c) + car.xy) * GAP;
      float far = length(d);
      if (far > GAP) continue;
      float turn = uTime * (3.2 + car.z) + car.w * 6.28;
      float facing = dot(d / max(far, 0.01), vec2(cos(turn), sin(turn)));
      float reach = 1.0 - far / GAP;
      reach *= reach / (1.0 + far * 0.05);
      vec2 beam = pow(clamp(vec2(facing, -facing), 0.0, 1.0), vec2(12.0)) * 3.4 + 0.07;
      sum += (vec3(1.0, 0.06, 0.05) * beam.x + vec3(0.07, 0.24, 1.0) * beam.y) * reach;
      sum += vec3(0.9, 0.95, 1.0) * exp(-far * far * 0.12) * 2.2;
      break;
    }
  }
  return sum;
}

// Off the map: a chart's grid, a line every 50 tiles, just off the page.
vec3 margin(vec2 cp) {
  vec2 t = cp / D / 50.0;
  vec2 d = abs(fract(t - 0.5) - 0.5) * 50.0 * uScale;
  float line = 1.0 - smoothstep(0.5, 1.5, min(d.x, d.y));
  return uDay ? vec3(0.955 - 0.045 * line) : vec3(0.030 * line);
}

// The city by day: a paper model, its turf washed in the gang's colour. These
// are the colours on screen, where the night's are light still to be exposed.
vec3 daylight(vec2 cp, vec4 b, int kind, vec3 gang, float owned, float mine, float rimmed) {
  if (kind == ${KIND.water}) {
    float swell = noise(cp / 150.0 + uTime * 0.02) * 0.65 + noise(cp / 52.0 - uTime * 0.03) * 0.35;
    float ripple = smoothstep(0.62, 0.95, noise(vec2(cp.x * 0.10, cp.y * 0.55 + uTime * 0.5)));
    vec3 water = mix(vec3(0.70, 0.77, 0.82), vec3(0.74, 0.81, 0.85), swell)
         + 0.05 * ripple * (1.0 - 0.7 * smoothstep(0.7, 1.8, D / uScale));
    return water * (1.0 - 0.22 * b.a);
  }
  float tone;
  vec3 tint = vec3(1.0);
  if (kind == ${WALL}) {
    float up = floor(b.a * 255.0 + 0.5);
    vec2 cell = vec2(floor(cp.x / 3.0), floor(up / 2.0));
    float pane = step(0.45, hash(cell + b.b * 517.0)) * step(0.5, fract(up / 2.0 + 0.25));
    tone = 0.68 - mix(pane * 0.16, 0.045, smoothstep(0.5, 1.6, D / uScale));
  } else if (kind == ${ROOF}) {
    float a = b.a * 255.0;
    float rim = a >= 128.0 ? 1.0 : 0.0;
    float h = (a - 128.0 * rim) * 2.0;
    tone = 0.80 + 0.07 * b.b + min(h * 0.0004, 0.05) + 0.06 * rim;
  } else {
    if (kind == ${KIND.avenue}) tone = 1.0;
    else if (kind == ${KIND.street}) tone = 0.965;
    else if (kind == ${KIND.park}) {
      tone = 0.80 + 0.10 * noise(cp / 2.6);
      // Mostly gone under turf, or the gang's colour would turn muddy.
      tint = mix(vec3(0.95, 1.0, 0.925), vec3(1.0), 0.75 * owned);
    }
    else if (kind == ${KIND.rail}) tone = 0.80 - 0.10 * step(0.5, fract((cp.x + cp.y) / 4.0));
    else {
      tone = 0.89;
      if (uSandy || kind == ${KIND.sand}) tint = mix(vec3(1.0, 0.975, 0.915), vec3(1.0), 0.75 * owned);
    }
    tone *= 1.0 - 0.16 * b.a;
  }
  float wash = 0.34 + 0.06 * mine + 0.28 * rimmed;
  return tone * tint * mix(vec3(1.0), gang, owned * wash);
}

vec3 shade(vec2 cp) {
  ivec2 size = textureSize(uBaked, 0);
  float face = 1.0;
${tilted ? SEEN_TILTED : SEEN}
  vec2 tile = ground / D;
  float lead;
  int id = ownerAt(tile, lead);
  if (kind == ${KIND.water}) id = 0;
  vec3 gang = texelFetch(uPalette, ivec2(id, 0), 0).rgb;
  float owned = id > 0 ? 1.0 : 0.0;
  float mine = id == uMe && id > 0 ? 1.0 : 0.0;
  vec2 tuv = tile * D / vec2(size);
  vec4 near = textureLod(uTurf, tuv, 1.5);
  vec4 far = textureLod(uTurf, tuv, 3.2);
  // How close the turf's edge is: there the blurred turf isn't this gang's alone.
  vec3 around = 0.5 * (textureLod(uTurf, tuv, 1.6).rgb + textureLod(uTurf, tuv, 2.8).rgb);
  float rimmed = owned * smoothstep(0.01, 0.26, distance(around, gang));
  // Black turf by day adds no light to the blur: go by how much of it is held.
  if (uDay) rimmed = max(rimmed, owned * smoothstep(0.02, 0.45, 1.0 - 0.5 * (near.a + far.a)));
  float fill = 0.030 + 0.190 * rimmed * rimmed;
  vec3 lamps = vec3(0.594);
  vec3 light = mix(lamps * 0.85, gang * (1.0 + 0.45 * mine), owned);
  vec3 col;

  if (uDay) {
    col = daylight(cp, b, kind, gang, owned, mine, rimmed);
  } else if (kind == ${KIND.water}) {
    float r1 = noise(vec2(cp.x * 0.10, cp.y * 0.55 + uTime * 0.5));
    // Waves too small for the screen would be speckle.
    float ripple = smoothstep(0.62, 0.95, r1) * (1.0 - 0.7 * smoothstep(0.7, 1.8, D / uScale));
    vec4 wide = textureLod(uTurf, tuv, 4.0);
    // Night water, darker than any turf. It, the parks and sand tint a black and white city.
    float swell = noise(cp / 150.0 + uTime * 0.02) * 0.65 + noise(cp / 52.0 - uTime * 0.03) * 0.35;
    col = mix(vec3(0.012, 0.024, 0.036), vec3(0.018, 0.034, 0.049), swell);
    col += vec3(0.016, 0.028, 0.036) * ripple;
    col += (near.rgb + wide.rgb) * 0.028 * (0.4 + 0.9 * ripple);
    col *= 1.0 - 0.45 * b.a;
  } else if (kind == ${WALL}) {
    float up = floor(b.a * 255.0 + 0.5);
    // Floors are two pixels, bays three; whole floors stay lit in offices.
    vec2 cell = vec2(floor(cp.x / 3.0), floor(up / 2.0));
    float lit = hash(cell + b.b * 517.0) * 0.75 + hash(vec2(cell.y, b.b * 91.0)) * 0.25;
    float on = step(0.66, lit) * step(0.5, fract(up / 2.0 + 0.25));
    vec3 lamp = vec3(0.75);
    lamp = mix(lamp, gang * 1.2 + 0.1, owned * 0.55);
    col = mix(vec3(0.025), gang * (0.02 + fill * 0.5) + 0.008, owned * 0.7);
    // Windows too small for the screen average out instead of sparkling.
    col += lamp * mix(on * 0.40, 0.09, smoothstep(0.5, 1.6, D / uScale));
    col += light * 0.30 * exp(-up * 0.30);
  } else if (kind == ${ROOF}) {
    float a = b.a * 255.0;
    float rim = a >= 128.0 ? 1.0 : 0.0;
    float h = (a - 128.0 * rim) * 2.0;
    float tone = 0.6 + 0.8 * b.b;
    col = vec3(0.066) * tone * (1.0 + h * 0.006);
    col = mix(col, gang * (fill * 1.2 + 0.075 * tone + 0.03 * mine) + col * 0.5, owned);
    col += rim * mix(vec3(0.050), gang * 0.20, owned);
    // Aviation lights on towers.
    if (h > 120.0 && hash(floor(cp / 10.0) + b.b) > 0.94) {
      vec2 f = fract(cp / 10.0) - 0.5;
      col += vec3(0.366) * exp(-dot(f, f) * 70.0) * (0.6 + 0.4 * sin(uTime * 2.2 + b.b * 40.0));
    }
  } else {
    float dim = 1.0 - 0.5 * b.a;
    bool avenue = kind == ${KIND.avenue};
    if (avenue || kind == ${KIND.street}) {
      float mid = b.b;                          // 0 at the kerb, 1 far from it
      float core = smoothstep(0.0, avenue ? 0.62 : 0.42, mid);
      float busy = noise(cp / 46.0) * 0.6 + noise(cp / 15.0) * 0.4;
      float power = avenue ? 0.11 + 0.30 * core * (0.35 + 1.0 * busy)
                           : 0.07 + 0.25 * core * (0.30 + 1.0 * busy);
      col = vec3(0.028) + light * power;
      // Traffic: sparse head and tail lights, once close enough to make out.
      if (avenue && mid > 0.12) {
        vec2 cell = floor(cp / 5.0);
        float car = hash(cell + 13.0);
        vec2 f = fract(cp / 5.0) - 0.3 - 0.4 * vec2(hash(cell), hash(cell + 5.0));
          col += step(0.86, car) * exp(-dot(f, f) * 55.0) * 0.7 * smoothstep(1.7, 0.7, D / uScale);
      }
    } else if (kind == ${KIND.park}) {
      float tree = noise(cp / 2.6);
      col = vec3(0.018, 0.034, 0.021) * (0.5 + 1.1 * tree);
      col = mix(col, gang * fill * (0.5 + 0.8 * tree) + col * 0.5, owned * 0.9);
    } else if (kind == ${KIND.rail}) {
      col = vec3(0.031) + light * 0.05 * step(0.5, fract((cp.x + cp.y) / 4.0));
    } else {
      col = uSandy || kind == ${KIND.sand} ? vec3(0.039, 0.034, 0.026) : vec3(0.034);
      col = mix(col, gang * fill + col * 0.5, owned);
    }
    col *= dim;
    col += (near.rgb * 0.035 + far.rgb * 0.03) * (1.0 - 0.6 * owned);
  }
  col *= face;

  // Where the police went in: the blocks go dark, and patrol cars light the streets.
  ivec2 at = clamp(ivec2(tile), ivec2(0), textureSize(uOwner, 0) - 1);
  float hit = kind == ${KIND.water} ? 0.0 : texture(uRaid, tuv).r;
  float shut = smoothstep(0.14, 0.24, hit);
  if (hit > 0.0) {
    float up = kind == ${WALL} ? floor(b.a * 255.0 + 0.5) : 0.0;
    // The light comes from the street: it climbs the walls and spills over the roofs.
    float lit = kind == ${WALL} ? 0.9 * exp(-up * 0.07)
              : kind == ${KIND.street} || kind == ${KIND.avenue} ? 1.0 : 0.6;
    vec3 beams = shut > 0.0 ? patrols(ground) * lit : vec3(0.0);
${tilted ? RAIDED_TILTED : RAIDED}
    col = mix(col, there, shut);
    // The cordon goes round the crumbs, not through them.
    float tape = 1.0 - smoothstep(1.0, 2.2, abs(hit - 0.19) * 5.0 * uScale);
    col = mix(col, uDay ? vec3(0.16, 0.24, 0.55) : vec3(0.30, 0.46, 0.95), tape * 0.8);
  }

  // Terrain view: the paler the ground, the faster it falls.
  if (uSurvey > 0.0 && kind != ${KIND.water}) {
    int hard = int(texelFetch(uTerrain, max(at - ivec2(0, kind == ${WALL} ? ${tilted ? 0 : 2} : 0), ivec2(0)), 0).r * 255.0 + 0.5);
    float tone = hard <= 1 ? 0.60 : hard == 2 ? 0.15 : 0.022;
    if (uDay) tone = hard <= 1 ? 0.96 : hard == 2 ? 0.68 : 0.40;
    vec3 flat_ = mix(vec3(tone), gang * tone * 1.3, owned * 0.3);
    col = mix(col, flat_ * (kind == ${WALL} ? 0.75 : 1.0), uSurvey * 0.94);
  }

  // Turf lines: where the gang changes within a screen-sized step.
  if (kind != ${KIND.water}) {
    float r = clamp(2.6 / uScale, 0.30, 0.95);
    float edge = (1.0 - smoothstep(r * 0.55, r, lead)) * (1.0 - smoothstep(0.02, 0.16, hit));
    if (id > 0) col = mix(col, mix(gang, vec3(uDay ? 0.0 : 1.0), 0.12 + 0.55 * mine), edge * 0.92);
    float heat = texture(uHeat, tuv).r;
    if (uDay) col = mix(col, gang, heat * heat * 0.5);
    else col += mix(gang, vec3(0.870), 0.45) * heat * heat * 0.42;
    // Muzzle flashes where the fight is.
    vec2 spot = floor(cp / 6.0);
    float shot = step(0.93, hash(spot + floor(uTime * 14.0) * 7.3));
    vec2 off = fract(cp / 6.0) - 0.5;
    float flash = shot * step(0.45, heat) * exp(-dot(off, off) * 22.0) * clamp(uScale / 4.0, 0.3, 1.0);
    col = uDay ? mix(col, vec3(0.05), flash) : col + 1.4 * flash;
  }
  if (uSpot > 0.0) {
    vec3 picked = uDay ? mix(col, gang, 0.35) : col * 1.5 + gang * 0.16;
    vec3 rest = uDay ? mix(col, vec3(0.955), 0.7) : col * 0.3;
    col = mix(col, id == uPicked ? picked : rest, uSpot);
  }
  return col;
}

void main() {
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float perPx = D / uScale;            // city pixels per device pixel
  vec2 at = (uCam + uGround * (frag - uRes * 0.5) / uScale) * D;
  mat2 j = uGround * perPx * 0.5;
  // The closer in, the fewer edges a pixel can hold, and the fewer looks it needs.
  vec3 c;
  if (perPx < 0.2) c = shade(at);
  // Tilted, a look costs a ray too: two have to do from any distance.
  else if (${tilted || "perPx < 0.5"}) c = 0.5 * (shade(at - j * vec2(0.5)) + shade(at + j * vec2(0.5)));
  else c = 0.25 * (shade(at + j * vec2(-0.25, -0.75)) + shade(at + j * vec2(0.75, -0.25))
                 + shade(at + j * vec2(-0.75, 0.25)) + shade(at + j * vec2(0.25, 0.75)));
  if (!uDay) c = 1.0 - exp(-c * 2.1);  // soft shoulder, so lit streets never clip
  o = vec4(c, 1.0);
}`;

export const CITY = city(false);
export const TILTED = city(true);
