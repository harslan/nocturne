// NOCTURNE — WebGL2 2.5D Living Painting Engine
// Features:
// - 20-step Parallax Occlusion Mapping (depth.png)
// - Micro-living organic flora/jellyfish sway via specimen_mask.png
// - Per-specimen bioluminescence + edge-tracing scan aura + 8-tap bloom
// - Expanding 3D normal-mapped awakening shockwaves across wet basalt & moss
// - Multi-ring interactive water ripples, Voronoi water caustics & mirrored pool reflections
// - Volumetric twilight/midnight sea-arch mist & subtle starlight in far depth
// - Depth-occluded bokeh spores + Live Pass Inspector split-screen wipe + 4K FBO export

export const PASS_MODES = [
  { id: 0, key: 'live', label: 'Live WebGL2', badge: 'LIVE WEBGL2' },
  { id: 1, key: 'hero', label: '4K Hero Plate', badge: '4K HERO PLATE' },
  { id: 2, key: 'depth', label: 'Depth Map', badge: 'DEPTH MAP · 2K' },
  { id: 3, key: 'normal', label: 'Normal Map', badge: 'NORMAL MAP · 2K' },
  { id: 4, key: 'water', label: 'Water Mask', badge: 'WATER MASK · 2K' },
  { id: 5, key: 'emission', label: '4K Emission', badge: '4K EMISSION' },
  { id: 6, key: 'mask', label: 'Specimen Mask', badge: 'SPECIMEN MASK · 2K' },
];

export const SCENE_ASPECT = 16 / 9;

export function getViewTransform(viewWidth, viewHeight, zoom = 1.0, panX = 0.0, panY = 0.0) {
  const viewAspect = viewWidth / Math.max(1, viewHeight);
  let scaleX = 1.0;
  let scaleY = 1.0;
  if (viewAspect > SCENE_ASPECT) {
    scaleY = SCENE_ASPECT / viewAspect;
  } else {
    scaleX = viewAspect / SCENE_ASPECT;
  }
  const invZoom = 1.0 / Math.max(0.5, zoom);
  return {
    scaleX: scaleX * invZoom,
    scaleY: scaleY * invZoom,
    panX,
    panY,
  };
}

export function screenNormToBaseUV(nx, ny, transform) {
  return {
    u: 0.5 + (nx - 0.5) * transform.scaleX + transform.panX,
    v: 0.5 + (ny - 0.5) * transform.scaleY + transform.panY,
  };
}

export function sceneUVToScreenNorm(u, v, depth, parallaxX, parallaxY, transform) {
  const refDepth = 0.42;
  const shiftU = parallaxX * (depth - refDepth);
  const shiftV = parallaxY * (depth - refDepth);
  const baseU = u + shiftU;
  const baseV = v + shiftV;
  const nx = 0.5 + (baseU - 0.5 - transform.panX) / transform.scaleX;
  const ny = 0.5 + (baseV - 0.5 - transform.panY) / transform.scaleY;
  return { nx, ny };
}

const SCENE_VERT = `#version 300 es
precision highp float;

out vec2 vScreenUv;

void main() {
  vec2 pos = vec2(
    (gl_VertexID == 1) ? 3.0 : -1.0,
    (gl_VertexID == 2) ? 3.0 : -1.0
  );
  gl_Position = vec4(pos, 0.0, 1.0);
  vScreenUv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);
}
`;

const SCENE_FRAG = `#version 300 es
precision highp float;

in vec2 vScreenUv;
out vec4 fragColor;

uniform sampler2D uHeroTex;
uniform sampler2D uDepthTex;
uniform sampler2D uNormalTex;
uniform sampler2D uWaterTex;
uniform sampler2D uEmissionTex;
uniform sampler2D uMaskTex;

uniform vec2 uResolution;
uniform vec2 uViewScale;
uniform vec2 uViewPan;
uniform vec2 uParallax;
uniform float uTime;
uniform float uNight;
uniform float uExposure;
uniform float uIntroProgress;
uniform float uSymphony;       // 0..1 when all 6/6 specimens awaken in harmony
uniform float uHarmonyPulse;   // 0..1 sweeping harmonic finale wave across all 6 colors

uniform float uWake[6];
uniform vec2 uLightPos[6];
uniform float uLightDepth[6];
uniform float uLightRadius[6];
uniform vec3 uLightColor[6];

uniform int uScanIndex;
uniform float uScanProgress;
uniform vec2 uPointerSceneUv;

// Expanding 3D normal-mapped awakening shockwave
uniform float uWaveProgress;   // 0..1 while expanding, < 0 when inactive
uniform vec2 uWaveOrigin;      // scene UV
uniform float uWaveDepth;      // origin depth
uniform vec3 uWaveColor;

// Interactive water ripple rings: xy = scene UV, z = age (seconds, <0 inactive), w = strength
uniform vec4 uRipples[6];

// Pass Inspector uniforms
uniform float uInspectActive;
uniform float uSplitX;
uniform int uInspectPass;

const float ASPECT = 1.7777778;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += amp * valueNoise(p);
    p = rot * p * 2.04 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return v;
}

// Organic underwater light caustics pattern
float waterCaustic(vec2 uv, float t) {
  vec2 p = uv * vec2(24.0, 42.0);
  float c1 = sin(p.x * 1.15 + sin(p.y * 0.85 + t * 0.9)) * cos(p.y * 1.1 - cos(p.x * 0.75 - t * 0.7));
  float c2 = sin(p.x * -1.4 + cos(p.y * 1.25 - t * 1.1)) * cos(p.y * 1.35 + sin(p.x * 0.9 + t * 0.8));
  float net = 1.0 - abs(c1 + c2) * 0.52;
  return pow(clamp(net, 0.0, 1.0), 5.0);
}

vec2 viewportToImageUV(vec2 screenUv) {
  return vec2(0.5) + (screenUv - vec2(0.5)) * uViewScale + uViewPan;
}

vec2 computePOM(vec2 baseUv, vec2 parallaxVec) {
  float mag = length(parallaxVec);
  if (mag < 0.0001) {
    return clamp(baseUv, vec2(0.001), vec2(0.999));
  }

  const int STEPS = 20;
  const float REF_DEPTH = 0.42;
  float layerStep = 1.0 / float(STEPS);

  float curLayer = 1.0;
  vec2 uv = baseUv - parallaxVec * (1.0 - REF_DEPTH);
  vec2 deltaUv = parallaxVec * layerStep;

  float sampledDepth = texture(uDepthTex, clamp(uv, 0.001, 0.999)).r;
  float prevLayer = curLayer;
  float prevDepth = sampledDepth;
  vec2 prevUv = uv;

  for (int i = 0; i < STEPS; i++) {
    if (sampledDepth >= curLayer) {
      break;
    }
    prevLayer = curLayer;
    prevDepth = sampledDepth;
    prevUv = uv;
    curLayer -= layerStep;
    uv += deltaUv;
    sampledDepth = texture(uDepthTex, clamp(uv, 0.001, 0.999)).r;
  }

  float afterDiff = sampledDepth - curLayer;
  float beforeDiff = prevDepth - prevLayer;
  float denom = afterDiff - beforeDiff;
  float weight = (abs(denom) > 0.0001) ? clamp(afterDiff / denom, 0.0, 1.0) : 0.0;
  vec2 finalUv = mix(uv, prevUv, weight);
  return clamp(finalUv, vec2(0.001), vec2(0.999));
}

int classifyMask(vec3 rgb) {
  float m = max(rgb.r, max(rgb.g, rgb.b));
  if (m < 0.32) return -1;
  vec3 n = rgb / m;
  if (min(n.r, min(n.g, n.b)) > 0.55) return -1;

  int best = -1;
  float bestD = 0.30;

  vec3 targets[6] = vec3[6](
    vec3(1.0, 0.0, 0.0),
    vec3(0.0, 1.0, 0.0),
    vec3(0.0, 0.0, 1.0),
    vec3(1.0, 1.0, 0.0),
    vec3(1.0, 0.0, 1.0),
    vec3(0.0, 1.0, 1.0)
  );

  for (int i = 0; i < 6; i++) {
    vec3 diff = n - targets[i];
    float d = dot(diff, diff);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

// Micro-living organic sway for living botanical/aquatic specimens (disabled during raw pass view)
vec2 computeLivingSway(vec2 uv, int maskId) {
  if (maskId < 0) return vec2(0.0);
  vec2 rel = uv - uLightPos[maskId];

  if (maskId == 0) {
    // 1: Glass-Jellyfish — gentle underwater tentacle drift + bell pulse
    float bellPulse = sin(uTime * 1.45) * 0.0011;
    float tendril = smoothstep(-0.02, 0.09, rel.y) * sin(uTime * 1.9 + uv.y * 55.0) * 0.0018;
    return vec2(tendril + rel.x * bellPulse * 5.0, sin(uTime * 1.45 + 0.8) * 0.0009);
  } else if (maskId == 1) {
    // 2: Curled Lantern-Ferns — whisper of cave breeze on upper fronds
    float tip = smoothstep(0.06, -0.07, rel.y);
    return vec2(sin(uTime * 0.95 + uv.x * 24.0) * 0.0011 * tip, 0.0);
  } else if (maskId == 3) {
    // 4: Hanging Dew-Orchids — pendulum sway stronger toward lower hanging tips
    float hang = smoothstep(-0.12, 0.14, rel.y);
    float sway = sin(uTime * 0.88 + uv.x * 16.0) * 0.0022 * hang;
    return vec2(sway, cos(uTime * 0.88 + uv.x * 16.0) * 0.0005 * hang);
  } else if (maskId == 4) {
    // 5: Spiral Nautilus-Anemone — gentle tentacle current flutter on left rim
    float tentacles = smoothstep(0.02, -0.08, rel.x);
    return vec2(sin(uTime * 1.7 + uv.y * 42.0) * 0.0013 * tentacles, cos(uTime * 1.5 + uv.x * 38.0) * 0.0010 * tentacles);
  } else if (maskId == 5) {
    // 6: Floating Spore-Lotus — serene weightless bobbing in the mist
    return vec2(sin(uTime * 0.72) * 0.0009, sin(uTime * 1.15) * 0.0016);
  }
  return vec2(0.0);
}

vec2 getSpecimenWakeAndPulse(vec2 uv) {
  int id = classifyMask(texture(uMaskTex, uv).rgb);
  float wake = 0.0;
  float pulse = 1.0;

  if (id >= 0) {
    float w = uWake[id];
    if (uScanIndex == id && uScanProgress > 0.0) {
      float scanGlow = smoothstep(0.0, 1.0, uScanProgress) * 0.78;
      w = max(w, scanGlow);
    }
    float freq = 1.18 + float(id) * 0.21;
    float phase = float(id) * 1.37;
    float soloPulse = 0.88 + 0.15 * sin(uTime * freq + phase) + 0.05 * sin(uTime * freq * 2.07 + phase);
    float unisonPulse = 0.90 + 0.22 * sin(uTime * 1.45 - float(id) * 0.35);
    pulse = mix(soloPulse, unisonPulse, uSymphony);
    wake = w;
  } else {
    float bestWeight = 0.0;
    int nearestId = -1;
    for (int i = 0; i < 6; i++) {
      vec2 d = (uv - uLightPos[i]) * vec2(ASPECT, 1.0);
      float dist = length(d);
      float reach = max(0.11, uLightRadius[i] * 2.55);
      float influence = 1.0 - smoothstep(reach * 0.32, reach, dist);
      if (influence > bestWeight) {
        bestWeight = influence;
        nearestId = i;
      }
    }
    if (nearestId >= 0 && bestWeight > 0.001) {
      float w = uWake[nearestId];
      if (uScanIndex == nearestId && uScanProgress > 0.0) {
        w = max(w, smoothstep(0.0, 1.0, uScanProgress) * 0.70);
      }
      float freq = 1.18 + float(nearestId) * 0.21;
      float phase = float(nearestId) * 1.37;
      float soloPulse = 0.88 + 0.15 * sin(uTime * freq + phase);
      float unisonPulse = 0.90 + 0.22 * sin(uTime * 1.45 - float(nearestId) * 0.35);
      pulse = mix(soloPulse, unisonPulse, uSymphony);
      wake = w * bestWeight;
    }
  }
  return vec2(wake, pulse);
}

// Compute fine silhouette edge factor for active scanning specimen
float computeScanEdge(vec2 uv, int targetId) {
  if (targetId < 0) return 0.0;
  vec2 px = vec2(2.2 / 1280.0, 2.2 / 720.0);
  int c = classifyMask(texture(uMaskTex, uv).rgb);
  int l = classifyMask(texture(uMaskTex, uv - vec2(px.x, 0.0)).rgb);
  int r = classifyMask(texture(uMaskTex, uv + vec2(px.x, 0.0)).rgb);
  int u = classifyMask(texture(uMaskTex, uv - vec2(0.0, px.y)).rgb);
  int d = classifyMask(texture(uMaskTex, uv + vec2(0.0, px.y)).rgb);
  bool isTarget = (c == targetId);
  bool nearTarget = (l == targetId || r == targetId || u == targetId || d == targetId);
  bool nearOther = (l != targetId || r != targetId || u != targetId || d != targetId);
  return ((isTarget && nearOther) || (!isTarget && nearTarget)) ? 1.0 : 0.0;
}

vec2 computeWaterRipple(vec2 uv, float time) {
  vec2 p = uv * vec2(26.0, 50.0);
  float w1 = sin(p.x * 1.32 + p.y * 0.62 + time * 1.12);
  float w2 = sin(p.x * -0.94 + p.y * 1.44 - time * 0.85);
  float w3 = sin(p.x * 2.35 - p.y * 2.05 + time * 1.62) * 0.45;
  float n1 = valueNoise(uv * vec2(22.0, 42.0) + vec2(time * 0.20, -time * 0.14));
  float n2 = valueNoise(uv * vec2(44.0, 82.0) - vec2(time * 0.28, time * 0.19));

  vec2 total = vec2(
    (w1 * 0.4 + w2 * 0.35 + (n1 - 0.5) * 1.15) * 0.0024,
    (w2 * 0.45 + w3 * 0.35 + (n2 - 0.5) * 1.05) * 0.0017
  );

  // Interactive cursor wake ripple over water
  vec2 ptrDiff = (uv - uPointerSceneUv) * vec2(ASPECT, 1.0);
  float ptrDist = length(ptrDiff);
  float ptrWave = sin(ptrDist * 88.0 - time * 5.0) * exp(-ptrDist * 10.5) * 0.0014;
  total += normalize(ptrDiff + vec2(0.0001)) * ptrWave;

  // Multi-ring expanding concentric water ripples (from clicks & specimen awakenings!)
  for (int i = 0; i < 6; i++) {
    vec4 rp = uRipples[i];
    if (rp.z < 0.0) continue;
    float age = rp.z;
    float strength = rp.w;
    vec2 rd = (uv - rp.xy) * vec2(ASPECT, 1.0);
    float dist = length(rd);
    float radius = age * 0.34;
    float band = exp(-pow((dist - radius) * 26.0, 2.0));
    float fade = exp(-age * 0.95) * strength;
    float osc = sin((dist - radius) * 130.0);
    total += normalize(rd + vec2(0.0001)) * (osc * band * fade * 0.0075);
  }

  return total;
}

vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 renderPassPreview(int passId, vec2 uv) {
  if (passId == 1) return texture(uHeroTex, uv).rgb;
  if (passId == 2) return vec3(texture(uDepthTex, uv).r);
  if (passId == 3) return texture(uNormalTex, uv).rgb;
  if (passId == 4) return vec3(texture(uWaterTex, uv).r);
  if (passId == 5) return texture(uEmissionTex, uv).rgb;
  if (passId == 6) return texture(uMaskTex, uv).rgb;
  return texture(uHeroTex, uv).rgb;
}

void main() {
  vec2 baseUv = viewportToImageUV(vScreenUv);
  vec2 pomUv = computePOM(baseUv, uParallax);

  // Raw Nano Banana 3 pass reveal on right side of Pass Inspector split wipe
  if (uInspectActive > 0.5 && uInspectPass > 0 && vScreenUv.x > uSplitX) {
    fragColor = vec4(renderPassPreview(uInspectPass, pomUv), 1.0);
    return;
  }

  float waterMask = smoothstep(0.22, 0.78, texture(uWaterTex, pomUv).r);
  float depth = texture(uDepthTex, pomUv).r;
  int rawMaskId = classifyMask(texture(uMaskTex, pomUv).rgb);

  // Subtle living motion for flora & water ripples
  vec2 sway = computeLivingSway(pomUv, rawMaskId);
  vec2 ripple = computeWaterRipple(pomUv, uTime);
  vec2 sampleUv = clamp(pomUv + sway + ripple * waterMask, vec2(0.001), vec2(0.999));

  vec3 hero = texture(uHeroTex, sampleUv).rgb;
  vec3 normalSample = texture(uNormalTex, sampleUv).rgb;
  vec3 N = normalize(normalSample * 2.0 - 1.0);

  if (waterMask > 0.01) {
    vec3 waterN = normalize(vec3(ripple.x * 58.0, ripple.y * 78.0, 1.0));
    N = normalize(mix(N, waterN, waterMask * 0.90));
  }

  vec3 baseLinear = pow(max(hero, vec3(0.0)), vec3(1.35));

  // Separate open twilight sky / far horizon (depth < 0.14) from solid basalt grotto
  float skyMask = smoothstep(0.16, 0.02, depth);

  // Smooth Dusk (0.0) -> Deep Velvety Starlit Midnight (#050814) at 1.0
  // Darkens ambient sky, basalt arches, and mist cleanly so bioluminescence & stars pop vividly
  vec3 midnightRockTint = vec3(0.11, 0.17, 0.34);
  vec3 midnightSkyTint = vec3(0.032, 0.052, 0.145);
  vec3 nightTargetTint = mix(midnightRockTint, midnightSkyTint, skyMask);
  float nightDarken = mix(1.0, mix(0.28, 0.10, skyMask), uNight);

  vec3 col = mix(baseLinear, baseLinear * nightTargetTint, uNight * 0.94) * nightDarken;
  // Subtle velvety #050814 midnight ambient floor so shadows stay rich, never dead flat black
  col += vec3(0.006, 0.011, 0.030) * uNight * (0.45 + 0.55 * skyMask);

  // Volumetric sea-arch mist (subtly darkens into nocturnal haze as night deepens, never brightens sky!)
  float farOpening = smoothstep(0.24, 0.02, depth);
  float mistLayer1 = fbm(pomUv * vec2(4.2, 2.8) + vec2(uTime * 0.028, -uTime * 0.008));
  float mistLayer2 = fbm(pomUv * vec2(7.5, 4.6) - vec2(uTime * 0.019, uTime * 0.006));
  float mistMask = smoothstep(0.36, 0.80, mistLayer1 * 0.65 + mistLayer2 * 0.35);
  float archHorizon = smoothstep(0.22, 0.52, pomUv.y) * smoothstep(0.64, 0.44, pomUv.y);
  vec3 mistColor = mix(vec3(0.09, 0.14, 0.22), vec3(0.014, 0.028, 0.062), uNight);
  col += mistColor * mistMask * farOpening * (0.10 + 0.18 * archHorizon) * (1.0 - 0.50 * uNight);

  // Crisp twinkling starfield emerging in the dark velvet sky opening as night deepens
  if (uNight > 0.12 && depth < 0.08 && pomUv.y < 0.46) {
    float skyFade = smoothstep(0.08, 0.01, depth) * smoothstep(0.46, 0.10, pomUv.y);
    float starVis = smoothstep(0.12, 0.90, uNight) * skyFade;
    // Primary bright stars
    vec2 g1 = pomUv * vec2(230.0, 130.0);
    float s1 = hash21(floor(g1));
    if (s1 > 0.990) {
      vec2 f1 = fract(g1) - 0.5;
      float core1 = exp(-dot(f1, f1) * 44.0);
      float tw1 = 0.55 + 0.45 * sin(uTime * (1.8 + fract(s1 * 91.0) * 3.2) + s1 * 60.0);
      vec3 starCol = mix(vec3(0.76, 0.88, 1.0), vec3(1.0, 0.95, 0.86), fract(s1 * 37.0));
      col += starCol * core1 * tw1 * starVis * 1.35;
    }
    // Fine background dust stars
    vec2 g2 = pomUv * vec2(420.0, 236.0);
    float s2 = hash21(floor(g2) + vec2(41.0, 19.0));
    if (s2 > 0.994) {
      vec2 f2 = fract(g2) - 0.5;
      float core2 = exp(-dot(f2, f2) * 58.0);
      float tw2 = 0.6 + 0.4 * sin(uTime * (2.4 + fract(s2 * 73.0) * 2.8) + s2 * 42.0);
      col += vec3(0.72, 0.86, 1.0) * core2 * tw2 * starVis * 0.82;
    }
  }

  // Dynamic Normal-Mapped Point Lights + Underwater Caustics + Shimmering Reflections
  vec3 V = normalize(vec3((0.5 - pomUv.x) * 0.45, (pomUv.y - 0.5) * 0.35, 1.0));
  vec3 dynamicLight = vec3(0.0);
  vec3 waterReflections = vec3(0.0);
  float causticVal = waterMask > 0.02 ? waterCaustic(pomUv + ripple * 2.5, uTime) : 0.0;
  float totalAwake = 0.0;
  float solidMask = 1.0 - skyMask * 0.94;

  for (int i = 0; i < 6; i++) {
    float w = uWake[i];
    if (uScanIndex == i && uScanProgress > 0.0) {
      w = max(w, smoothstep(0.0, 1.0, uScanProgress) * 0.66);
    }
    totalAwake += w;
    if (w <= 0.001) continue;

    float freq = 1.18 + float(i) * 0.21;
    float phase = float(i) * 1.37;
    float soloBreath = 0.90 + 0.14 * sin(uTime * freq + phase);
    float unisonBreath = 0.94 + 0.22 * sin(uTime * 1.45 - float(i) * 0.35);
    float breath = mix(soloBreath, unisonBreath, uSymphony);

    vec2 lightPos = uLightPos[i];
    float lightDepth = uLightDepth[i];
    vec3 lightCol = uLightColor[i];

    vec2 d2 = (lightPos - pomUv) * vec2(ASPECT, 1.0);
    float dz = (lightDepth - depth) * 0.62 + 0.15;
    vec3 Lvec = vec3(d2.x, -d2.y, dz);
    float dist = length(Lvec);
    vec3 L = Lvec / max(dist, 0.001);

    float atten = 1.0 / (1.0 + dist * dist * 5.8 + dist * 1.55);
    float depthCoherence = mix(0.10, 1.0, exp(-abs(depth - lightDepth) * 3.1));
    atten *= depthCoherence * solidMask;

    float ndotl = clamp(dot(N, L) * 0.78 + 0.22, 0.0, 1.0);
    vec3 H = normalize(L + V);
    float specPower = mix(28.0, 76.0, waterMask);
    float spec = pow(max(dot(N, H), 0.0), specPower) * mix(0.50, 1.08, waterMask);

    // Rich normal-mapped wet basalt bounce + crisp colored rim glints
    vec3 bounce = lightCol * (baseLinear * 1.35 + vec3(0.055)) * ndotl * 0.94;
    vec3 glint = lightCol * spec * (0.48 + 0.45 * uNight);
    dynamicLight += (bounce + glint) * atten * w * breath * (0.86 + 0.34 * uNight);

    // Localized colored mist aura tightly hugging far glowing specimens (never washes out the sky)
    if (farOpening > 0.05) {
      float mistScatter = exp(-dist * 6.5) * mistMask * farOpening;
      dynamicLight += lightCol * mistScatter * w * breath * 0.18;
    }

    // Animated shimmering reflection ribbons & bioluminescent caustics across water
    if (waterMask > 0.02) {
      float dx = abs(pomUv.x - lightPos.x + ripple.x * 18.0);
      float dy = pomUv.y - lightPos.y;
      float belowMask = smoothstep(-0.12, 0.05, dy);
      float ribbonWidth = 0.032 + max(0.0, dy) * 0.17 + uLightRadius[i] * 0.56;
      float horizFade = exp(-(dx * dx) / (2.0 * ribbonWidth * ribbonWidth));
      float vertFade = exp(-max(0.0, dy) * 3.2);

      float streak = 0.56 + 0.44 * sin(pomUv.y * 140.0 + ripple.x * 460.0 - uTime * 2.7 + float(i));
      float fresnel = mix(0.45, 1.0, smoothstep(0.50, 0.98, pomUv.y));

      waterReflections += lightCol * horizFade * vertFade * belowMask * streak * fresnel * w * breath * 0.50;
      // Glowing underwater caustic web near pool specimens
      float causticProx = exp(-dist * 2.8);
      waterReflections += lightCol * causticVal * causticProx * w * breath * 0.38;
    }
  }

  // Expanding 3D Normal-Mapped Awakening Shockwave sweeping across wet basalt & tidepool!
  if (uWaveProgress >= 0.0 && uWaveProgress < 1.0) {
    vec2 wd = (pomUv - uWaveOrigin) * vec2(ASPECT, 1.0);
    float wDist = length(wd);
    float wRadius = uWaveProgress * 1.45;
    float wWidth = 0.065 + uWaveProgress * 0.08;
    float waveRing = exp(-pow((wDist - wRadius) / wWidth, 2.0));
    float waveFade = (1.0 - uWaveProgress) * (1.0 - uWaveProgress * 0.4);

    // Directional light sweeping outward catches every wet basalt crevice on normal.png!
    vec3 wL = normalize(vec3(-wd.x, wd.y, 0.28));
    vec3 wH = normalize(wL + V);
    float wSpec = pow(max(dot(N, wH), 0.0), 22.0);
    float wDiff = clamp(dot(N, wL) * 0.6 + 0.4, 0.0, 1.0);
    float depthSync = mix(0.55, 1.0, exp(-abs(depth - uWaveDepth) * 1.8));

    dynamicLight += uWaveColor * (wDiff * 0.48 + wSpec * 1.35) * waveRing * waveFade * depthSync;
    // Soft luminous pulse at the specimen center as it bursts awake
    float coreFlash = exp(-wDist * 4.5) * exp(-uWaveProgress * 4.8);
    dynamicLight += uWaveColor * coreFlash * 0.55;
  }

  // 6/6 Chain-Awakening Harmonious Pulse sweeping all 6 bioluminescent colors across the wet grotto
  if (uHarmonyPulse > 0.001 && uHarmonyPulse < 1.0) {
    float hFade = sin(uHarmonyPulse * 3.14159265);
    vec2 centerD = (pomUv - vec2(0.5, 0.54)) * vec2(ASPECT, 1.0);
    float r = length(centerD);
    float waveFront = uHarmonyPulse * 1.55;
    float band = exp(-pow((r - waveFront) * 6.5, 2.0));
    // Prismatic blend across all 6 specimen colors sweeping in unison
    vec3 prism = mix(
      mix(uLightColor[0], uLightColor[2], smoothstep(0.15, 0.55, pomUv.x)),
      mix(uLightColor[3], uLightColor[4], smoothstep(0.45, 0.88, pomUv.y)),
      0.5 + 0.5 * sin(pomUv.x * 5.0 + uTime * 2.5)
    );
    vec3 hL = normalize(vec3(-centerD.x, centerD.y, 0.32));
    float hSpec = pow(max(dot(N, normalize(hL + V)), 0.0), 18.0);
    float hDiff = clamp(dot(N, hL) * 0.55 + 0.45, 0.0, 1.0);
    dynamicLight += prism * (hDiff * 0.42 + hSpec * 0.95) * band * hFade * 1.15;
  }

  // Subtle interactive cursor lantern sheen across wet basalt (never illuminates open sky)
  if (uIntroProgress > 0.1) {
    vec2 pd = (uPointerSceneUv - pomUv) * vec2(ASPECT, 1.0);
    float pDist = length(pd);
    vec3 pL = normalize(vec3(pd.x, -pd.y, 0.24));
    vec3 pH = normalize(pL + V);
    float pAtten = exp(-pDist * 4.5) * solidMask;
    float pDiff = max(dot(N, pL), 0.0);
    float pSpec = pow(max(dot(N, pH), 0.0), 36.0);
    vec3 lanternTint = mix(vec3(0.56, 0.80, 1.0), vec3(0.44, 0.88, 0.98), uNight);
    dynamicLight += lanternTint * (baseLinear * pDiff * 0.22 + pSpec * 0.18) * pAtten * uIntroProgress;
  }

  col += dynamicLight;

  // Mirrored emission reflection in the dark tidal mirror pool
  if (waterMask > 0.02 && totalAwake > 0.01) {
    float horizonY = 0.56;
    vec2 reflUv = vec2(pomUv.x + ripple.x * 7.5, horizonY - (pomUv.y - horizonY) * 0.88 + ripple.y * 5.5);
    if (reflUv.y > 0.02 && reflUv.y < 0.98) {
      vec2 clampedRefl = clamp(reflUv, 0.002, 0.998);
      vec3 reflEmis = texture(uEmissionTex, clampedRefl).rgb;
      vec2 reflWake = getSpecimenWakeAndPulse(clampedRefl);
      float reflFade = smoothstep(0.98, 0.55, pomUv.y) * 0.55 + 0.25;
      waterReflections += pow(max(reflEmis, vec3(0.0)), vec3(1.15)) * reflWake.x * reflWake.y * reflFade * 0.48;
    }
  }

  // Highlight crisp ripple crest glints from active water-touch rings
  if (waterMask > 0.02) {
    float rippleCrest = clamp(length(ripple) * 140.0, 0.0, 1.0);
    waterReflections += vec3(0.22, 0.46, 0.62) * pow(rippleCrest, 2.2) * (0.16 + 0.14 * totalAwake / 6.0);
  }

  col += waterReflections * waterMask;

  // Direct Per-Specimen Bioluminescent Emission + 8-tap soft bloom
  vec2 emisUv = clamp(pomUv + sway, vec2(0.001), vec2(0.999));
  vec3 emisCore = texture(uEmissionTex, emisUv).rgb;
  vec2 wakeInfo = getSpecimenWakeAndPulse(emisUv);
  float wakeAmt = wakeInfo.x;
  float wakePulse = wakeInfo.y;

  vec3 emisBloom = vec3(0.0);
  if (totalAwake > 0.005) {
    vec2 texel = vec2(1.0 / 1280.0, 1.0 / 720.0);
    vec2 offsets[8] = vec2[8](
      vec2(2.6, 0.0), vec2(-2.6, 0.0), vec2(0.0, 2.6), vec2(0.0, -2.6),
      vec2(4.6, 4.6), vec2(-4.6, 4.6), vec2(4.6, -4.6), vec2(-4.6, -4.6)
    );
    for (int k = 0; k < 8; k++) {
      vec2 bUv = clamp(emisUv + offsets[k] * texel, 0.002, 0.998);
      vec2 bw = getSpecimenWakeAndPulse(bUv);
      emisBloom += texture(uEmissionTex, bUv).rgb * bw.x * bw.y;
    }
    emisBloom /= 8.0;
  }

  vec3 emissionLinear = pow(max(emisCore, vec3(0.0)), vec3(1.08)) * wakeAmt * wakePulse;
  float emisLuma = dot(emissionLinear, vec3(0.299, 0.587, 0.114));
  col = mix(col, col * 0.34 + emissionLinear * 1.30, clamp(emisLuma * 1.48, 0.0, 0.93));
  col += emissionLinear * (0.44 + 0.34 * uNight);
  col += emisBloom * (0.40 + 0.30 * uNight);

  // Silhouette edge-trace luminous shimmer while actively holding to scan a specimen
  if (uScanIndex >= 0 && uScanProgress > 0.01) {
    float edge = computeScanEdge(emisUv, uScanIndex);
    if (edge > 0.5) {
      float scanWave = 0.6 + 0.4 * sin(uTime * 12.0 - pomUv.y * 50.0);
      vec3 sc = uLightColor[uScanIndex];
      col += mix(sc, vec3(1.0), 0.35) * uScanProgress * scanWave * 0.95;
    }
  }

  // Exposure + Filmic ACES Tonemap + Gentle Vignette
  col *= exp2(uExposure);
  col = acesFilm(col);
  col = pow(col, vec3(1.0 / 1.18));

  vec2 vigUv = vScreenUv * 2.0 - 1.0;
  float vig = 1.0 - dot(vigUv * vec2(0.55, 0.65), vigUv * vec2(0.55, 0.65)) * (0.26 + 0.12 * uNight);
  col *= clamp(vig, 0.64, 1.0);

  fragColor = vec4(col, 1.0);
}
`;

// Depth-aware glowing bioluminescent spore particles (with subtle spiral pull while scanning!)
const SPORE_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec4 aSeed; // x: baseU, y: baseV, z: depth, w: phase
layout(location = 1) in vec2 aMeta; // x: specimenIdx (0..5), y: size

uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform vec2 uViewScale;
uniform vec2 uViewPan;
uniform vec2 uParallax;
uniform float uTime;
uniform float uNight;
uniform float uWake[6];
uniform vec2 uLightPos[6];
uniform vec3 uLightColor[6];
uniform int uScanIndex;
uniform float uScanProgress;
uniform float uInspectActive;
uniform float uSplitX;
uniform int uInspectPass;

out vec3 vColor;
out float vAlpha;

void main() {
  int sid = int(aMeta.x);
  float wake = uWake[sid];
  bool isScanningThis = (uScanIndex == sid && uScanProgress > 0.01);
  if (isScanningThis) {
    wake = max(wake, uScanProgress * 0.85);
  }

  float phase = aSeed.w;
  float sporeDepth = aSeed.z;

  float speed = 0.012 + fract(phase * 1.7) * 0.016;
  float t = fract(phase + uTime * speed);

  float isLocal = step(0.30, fract(phase * 3.17));
  vec2 origin = mix(aSeed.xy, uLightPos[sid] + (aSeed.xy - vec2(0.5)) * 0.24, isLocal);

  vec2 sceneUv = origin;
  sceneUv.x += sin(uTime * (0.45 + fract(phase * 2.3) * 0.5) + phase * 18.0) * 0.022;
  sceneUv.y -= t * (0.14 + 0.10 * isLocal);

  // Gentle luminous spiral pull toward the specimen while scanning
  if (isScanningThis && isLocal > 0.5) {
    vec2 toCenter = uLightPos[sid] - sceneUv;
    float angle = uScanProgress * 2.2;
    mat2 rot = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
    sceneUv = uLightPos[sid] - rot * toCenter * (1.0 - uScanProgress * 0.55);
  }

  const float REF_DEPTH = 0.42;
  vec2 shiftedUv = sceneUv + uParallax * (sporeDepth - REF_DEPTH);
  vec2 screenUv = vec2(0.5) + (shiftedUv - vec2(0.5) - uViewPan) / uViewScale;

  if (uInspectActive > 0.5 && uInspectPass > 0 && screenUv.x > uSplitX) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    vColor = vec3(0.0);
    return;
  }

  float sceneDepth = texture(uDepthTex, clamp(sceneUv, 0.002, 0.998)).r;
  float occlusion = smoothstep(sceneDepth - 0.16, sceneDepth + 0.04, sporeDepth);

  float lifeFade = sin(t * 3.14159265);
  float twinkle = 0.55 + 0.45 * sin(uTime * (2.2 + fract(phase * 5.1) * 2.4) + phase * 31.0);

  float basePresence = mix(0.12 + uNight * 0.20, 0.0, isLocal);
  float activePresence = mix(0.30 + uNight * 0.36, 0.96, isLocal) * wake;
  float alpha = max(basePresence, activePresence) * lifeFade * twinkle * occlusion;

  vec3 ambientCol = vec3(0.60, 0.86, 0.98);
  vColor = mix(ambientCol, uLightColor[sid], clamp(wake * 0.94 + isLocal * 0.45, 0.0, 1.0));
  vAlpha = alpha;

  vec2 ndc = vec2(screenUv.x * 2.0 - 1.0, 1.0 - screenUv.y * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);

  float resScale = uResolution.y / 1080.0;
  float depthSize = mix(0.65, 1.80, sporeDepth);
  gl_PointSize = aMeta.y * depthSize * resScale * (0.85 + 0.38 * wake);
}
`;

const SPORE_FRAG = `#version 300 es
precision highp float;

in vec3 vColor;
in float vAlpha;
out vec4 fragColor;

void main() {
  if (vAlpha <= 0.002) discard;
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;

  float core = exp(-r2 * 5.4);
  float halo = pow(1.0 - r2, 2.2) * 0.58;
  float intensity = (core + halo) * vAlpha;
  vec3 col = mix(vColor, vec3(1.0), core * 0.48);
  fragColor = vec4(col * intensity, intensity);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${log}`);
  }
  return shader;
}

function createProgram(gl, vertSrc, fragSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`Program link error: ${log}`);
  }
  return prog;
}

async function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

function uploadTexture(gl, img, { nearest = false, mipmap = true } = {}) {
  const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
  let source = img;

  if (img.width > maxTexSize || img.height > maxTexSize) {
    const scale = maxTexSize / Math.max(img.width, img.height);
    const c = document.createElement('canvas');
    c.width = Math.floor(img.width * scale);
    c.height = Math.floor(img.height * scale);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    source = c;
  }

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  if (nearest) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  } else if (mipmap) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

function createMapSampler(img, maxW = 512) {
  const w = Math.min(maxW, img.width);
  const h = Math.round(w / SCENE_ASPECT);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;

  return {
    sample(u, v) {
      const cx = Math.min(w - 1, Math.max(0, Math.round(u * (w - 1))));
      const cy = Math.min(h - 1, Math.max(0, Math.round(v * (h - 1))));
      return pixels[(cy * w + cx) * 4] / 255;
    },
    samplePatch(u, v) {
      const cx = Math.min(w - 1, Math.max(0, Math.round(u * (w - 1))));
      const cy = Math.min(h - 1, Math.max(0, Math.round(v * (h - 1))));
      let sum = 0;
      let count = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const px = Math.min(w - 1, Math.max(0, cx + dx));
          const py = Math.min(h - 1, Math.max(0, cy + dy));
          sum += pixels[(py * w + px) * 4] / 255;
          count++;
        }
      }
      return sum / Math.max(1, count);
    },
  };
}

export class NocturneRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      throw new Error('WebGL2 is required to experience NOCTURNE.');
    }
    this.gl = gl;
    this.textures = {};
    this.waterSampler = null;
    this.specimenDepths = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];

    this.lightPosFlat = new Float32Array(12);
    this.lightColorFlat = new Float32Array(18);
    this.lightRadiusFlat = new Float32Array(6);
    this.lightDepthFlat = new Float32Array(6);
    this.wakeFlat = new Float32Array(6);
    this.ripplesFlat = new Float32Array(24);

    this.sceneProg = createProgram(gl, SCENE_VERT, SCENE_FRAG);
    this.sporeProg = createProgram(gl, SPORE_VERT, SPORE_FRAG);

    this.sceneVao = gl.createVertexArray();
    this.sceneUniforms = this._collectUniforms(this.sceneProg, [
      'uHeroTex', 'uDepthTex', 'uNormalTex', 'uWaterTex', 'uEmissionTex', 'uMaskTex',
      'uResolution', 'uViewScale', 'uViewPan', 'uParallax', 'uTime', 'uNight',
      'uExposure', 'uIntroProgress', 'uSymphony', 'uHarmonyPulse', 'uWake', 'uLightPos', 'uLightDepth',
      'uLightRadius', 'uLightColor', 'uScanIndex', 'uScanProgress',
      'uPointerSceneUv', 'uWaveProgress', 'uWaveOrigin', 'uWaveDepth', 'uWaveColor',
      'uRipples', 'uInspectActive', 'uSplitX', 'uInspectPass',
    ]);

    this.sporeUniforms = this._collectUniforms(this.sporeProg, [
      'uDepthTex', 'uResolution', 'uViewScale', 'uViewPan', 'uParallax',
      'uTime', 'uNight', 'uWake', 'uLightPos', 'uLightColor',
      'uScanIndex', 'uScanProgress', 'uInspectActive', 'uSplitX', 'uInspectPass',
    ]);

    this._initSpores(240);
  }

  _collectUniforms(prog, names) {
    const gl = this.gl;
    const map = {};
    for (const name of names) {
      map[name] = gl.getUniformLocation(prog, name);
    }
    return map;
  }

  _initSpores(count) {
    const gl = this.gl;
    this.sporeCount = count;
    const seedData = new Float32Array(count * 4);
    const metaData = new Float32Array(count * 2);

    let s = 13379;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };

    for (let i = 0; i < count; i++) {
      seedData[i * 4 + 0] = 0.05 + rand() * 0.90;
      seedData[i * 4 + 1] = 0.12 + rand() * 0.82;
      seedData[i * 4 + 2] = 0.10 + rand() * 0.86;
      seedData[i * 4 + 3] = rand();

      metaData[i * 2 + 0] = i % 6;
      metaData[i * 2 + 1] = 5.2 + rand() * 12.0;
    }

    this.sporeVao = gl.createVertexArray();
    gl.bindVertexArray(this.sporeVao);

    const seedBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, seedBuf);
    gl.bufferData(gl.ARRAY_BUFFER, seedData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

    const metaBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, metaBuf);
    gl.bufferData(gl.ARRAY_BUFFER, metaData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);
  }

  async loadAssets(specimens, onProgress) {
    const files = [
      { key: 'hero', url: 'assets/hero_dusk.webp', fallback: 'assets/hero_dusk.png', opts: { mipmap: true } },
      { key: 'depth', url: 'assets/depth.png', opts: { mipmap: false } },
      { key: 'normal', url: 'assets/normal.png', opts: { mipmap: false } },
      { key: 'water', url: 'assets/water_mask.png', opts: { mipmap: false } },
      { key: 'emission', url: 'assets/emission.webp', fallback: 'assets/emission.png', opts: { mipmap: true } },
      { key: 'mask', url: 'assets/specimen_mask.png', opts: { nearest: true, mipmap: false } },
    ];

    let loaded = 0;
    const images = {};
    await Promise.all(
      files.map(async (f) => {
        let img;
        try {
          img = await loadImage(f.url);
        } catch (err) {
          if (f.fallback) {
            img = await loadImage(f.fallback);
          } else {
            throw err;
          }
        }
        images[f.key] = img;
        loaded++;
        if (onProgress) onProgress(loaded / files.length, f.key);
      })
    );

    const gl = this.gl;
    for (const f of files) {
      this.textures[f.key] = uploadTexture(gl, images[f.key], f.opts);
    }

    const depthSampler = createMapSampler(images.depth, 512);
    this.waterSampler = createMapSampler(images.water, 512);
    this.specimenDepths = specimens.map((sp) => depthSampler.samplePatch(sp.u, sp.v));

    for (let i = 0; i < 6; i++) {
      const sp = specimens[i];
      this.lightPosFlat[i * 2 + 0] = sp.u;
      this.lightPosFlat[i * 2 + 1] = sp.v;
      this.lightColorFlat[i * 3 + 0] = sp.color[0];
      this.lightColorFlat[i * 3 + 1] = sp.color[1];
      this.lightColorFlat[i * 3 + 2] = sp.color[2];
      this.lightRadiusFlat[i] = sp.radius;
      this.lightDepthFlat[i] = this.specimenDepths[i];
    }

    return this.specimenDepths;
  }

  isWaterAt(u, v) {
    if (!this.waterSampler) return false;
    return this.waterSampler.sample(u, v) > 0.45;
  }

  resize(width, height, dpr = Math.min(window.devicePixelRatio || 1, 2)) {
    const targetW = Math.max(1, Math.round(width * dpr));
    const targetH = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  _bindTextures() {
    const gl = this.gl;
    const order = ['hero', 'depth', 'normal', 'water', 'emission', 'mask'];
    for (let i = 0; i < order.length; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[order[i]]);
    }
  }

  renderToTarget(state, width, height, framebuffer = null) {
    const gl = this.gl;
    if (!this.textures.hero) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, width, height);

    const transform = getViewTransform(width, height, state.zoom, state.panX, state.panY);

    for (let i = 0; i < 6; i++) {
      this.wakeFlat[i] = state.wake[i];
      const rp = state.ripples[i];
      this.ripplesFlat[i * 4 + 0] = rp.u;
      this.ripplesFlat[i * 4 + 1] = rp.v;
      this.ripplesFlat[i * 4 + 2] = rp.age;
      this.ripplesFlat[i * 4 + 3] = rp.strength;
    }

    // 1. Main 2.5D Living Scene Pass
    gl.disable(gl.BLEND);
    gl.useProgram(this.sceneProg);
    this._bindTextures();

    const u = this.sceneUniforms;
    gl.uniform1i(u.uHeroTex, 0);
    gl.uniform1i(u.uDepthTex, 1);
    gl.uniform1i(u.uNormalTex, 2);
    gl.uniform1i(u.uWaterTex, 3);
    gl.uniform1i(u.uEmissionTex, 4);
    gl.uniform1i(u.uMaskTex, 5);

    gl.uniform2f(u.uResolution, width, height);
    gl.uniform2f(u.uViewScale, transform.scaleX, transform.scaleY);
    gl.uniform2f(u.uViewPan, transform.panX, transform.panY);
    gl.uniform2f(u.uParallax, state.parallaxX, state.parallaxY);
    gl.uniform1f(u.uTime, state.time);
    gl.uniform1f(u.uNight, state.night);
    gl.uniform1f(u.uExposure, state.exposure);
    gl.uniform1f(u.uIntroProgress, state.introProgress);
    gl.uniform1f(u.uSymphony, state.symphony || 0);
    gl.uniform1f(u.uHarmonyPulse, state.harmonyPulse || 0);

    gl.uniform1fv(u.uWake, this.wakeFlat);
    gl.uniform2fv(u.uLightPos, this.lightPosFlat);
    gl.uniform1fv(u.uLightDepth, this.lightDepthFlat);
    gl.uniform1fv(u.uLightRadius, this.lightRadiusFlat);
    gl.uniform3fv(u.uLightColor, this.lightColorFlat);

    gl.uniform1i(u.uScanIndex, state.scanIndex);
    gl.uniform1f(u.uScanProgress, state.scanProgress);
    gl.uniform2f(u.uPointerSceneUv, state.pointerSceneU, state.pointerSceneV);

    gl.uniform1f(u.uWaveProgress, state.waveProgress);
    gl.uniform2f(u.uWaveOrigin, state.waveOriginU, state.waveOriginV);
    gl.uniform1f(u.uWaveDepth, state.waveDepth);
    gl.uniform3f(u.uWaveColor, state.waveColor[0], state.waveColor[1], state.waveColor[2]);

    gl.uniform4fv(u.uRipples, this.ripplesFlat);

    gl.uniform1f(u.uInspectActive, state.inspectActive ? 1.0 : 0.0);
    gl.uniform1f(u.uSplitX, state.splitX);
    gl.uniform1i(u.uInspectPass, state.inspectPass);

    gl.bindVertexArray(this.sceneVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Depth-Aware Bioluminescent Spores Pass
    if (!state.inspectActive || state.inspectPass === 0 || state.splitX > 0.005) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.sporeProg);

      const su = this.sporeUniforms;
      gl.uniform1i(su.uDepthTex, 1);
      gl.uniform2f(su.uResolution, width, height);
      gl.uniform2f(su.uViewScale, transform.scaleX, transform.scaleY);
      gl.uniform2f(su.uViewPan, transform.panX, transform.panY);
      gl.uniform2f(su.uParallax, state.parallaxX, state.parallaxY);
      gl.uniform1f(su.uTime, state.time);
      gl.uniform1f(su.uNight, state.night);
      gl.uniform1fv(su.uWake, this.wakeFlat);
      gl.uniform2fv(su.uLightPos, this.lightPosFlat);
      gl.uniform3fv(su.uLightColor, this.lightColorFlat);
      gl.uniform1i(su.uScanIndex, state.scanIndex);
      gl.uniform1f(su.uScanProgress, state.scanProgress);
      gl.uniform1f(su.uInspectActive, state.inspectActive ? 1.0 : 0.0);
      gl.uniform1f(su.uSplitX, state.splitX);
      gl.uniform1i(su.uInspectPass, state.inspectPass);

      gl.bindVertexArray(this.sporeVao);
      gl.drawArrays(gl.POINTS, 0, this.sporeCount);
      gl.disable(gl.BLEND);
    }

    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  render(state) {
    this.renderToTarget(state, this.canvas.width, this.canvas.height, null);
  }

  async capture4KBlob(state, width = 3840, height = 2160) {
    const gl = this.gl;

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      throw new Error(`4K capture framebuffer incomplete: 0x${status.toString(16)}`);
    }

    const photoState = {
      ...state,
      inspectActive: false,
      inspectPass: 0,
      waveProgress: -1,
    };

    this.renderToTarget(photoState, width, height, fbo);

    const pixels = new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = width;
    outCanvas.height = height;
    const ctx = outCanvas.getContext('2d');
    const imgData = ctx.createImageData(width, height);
    const rowBytes = width * 4;
    for (let y = 0; y < height; y++) {
      const srcOffset = (height - 1 - y) * rowBytes;
      const dstOffset = y * rowBytes;
      imgData.data.set(pixels.subarray(srcOffset, srcOffset + rowBytes), dstOffset);
    }
    ctx.putImageData(imgData, 0, 0);

    return new Promise((resolve, reject) => {
      outCanvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode 4K PNG blob'));
      }, 'image/png');
    });
  }
}
