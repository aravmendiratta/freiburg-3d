import * as THREE from 'three';
import * as SunCalc from 'suncalc';
import {
  ORIGIN_LAT,
  ORIGIN_LON,
  type SharedUniforms,
  type TimeMode,
} from '../types/city.ts';

/**
 * Shared atmospheric, lighting, and water-glow uniforms consumed by
 * terrain, facade, and Bächle shaders across the Freiburg scene.
 */
export const uniforms: SharedUniforms = {
  night: { value: 0 },
  time: { value: 0 },
  zenith: { value: new THREE.Color('#2462bc') },
  horizon: { value: new THREE.Color('#c3d9ea') },
  sunColor: { value: new THREE.Color('#ffedd1') },
  sunDir: { value: new THREE.Vector3(-0.62, 0.61, 0.49).normalize() },
  cover: { value: 0.1 },
  baechleGlow: { value: 0 },
};

interface DayKeyframe {
  hour: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  sun: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  sunIntensity: number;
  hemiIntensity: number;
  exposure: number;
  night: number;
}

const KEYFRAMES: DayKeyframe[] = [
  {
    hour: 0.0,
    zenith: new THREE.Color('#050a18'),
    horizon: new THREE.Color('#101d36'),
    sun: new THREE.Color('#8cb0e8'),
    hemiSky: new THREE.Color('#192c54'),
    hemiGround: new THREE.Color('#0d121c'),
    sunIntensity: 0.34,
    hemiIntensity: 0.28,
    exposure: 0.96,
    night: 1.0,
  },
  {
    hour: 3.5,
    zenith: new THREE.Color('#070e21'),
    horizon: new THREE.Color('#182848'),
    sun: new THREE.Color('#95b7eb'),
    hemiSky: new THREE.Color('#1f3460'),
    hemiGround: new THREE.Color('#111722'),
    sunIntensity: 0.32,
    hemiIntensity: 0.3,
    exposure: 0.96,
    night: 0.96,
  },
  {
    hour: 4.5,
    zenith: new THREE.Color('#14244a'),
    horizon: new THREE.Color('#5a4864'),
    sun: new THREE.Color('#e69468'),
    hemiSky: new THREE.Color('#4c5d8a'),
    hemiGround: new THREE.Color('#221f26'),
    sunIntensity: 0.25,
    hemiIntensity: 0.4,
    exposure: 0.98,
    night: 0.62,
  },
  {
    hour: 5.4,
    zenith: new THREE.Color('#2a528a'),
    horizon: new THREE.Color('#f0a15e'),
    sun: new THREE.Color('#ffb168'),
    hemiSky: new THREE.Color('#8aa8cc'),
    hemiGround: new THREE.Color('#46382c'),
    sunIntensity: 1.25,
    hemiIntensity: 0.62,
    exposure: 1.04,
    night: 0.08,
  },
  {
    hour: 7.5,
    zenith: new THREE.Color('#276ac0'),
    horizon: new THREE.Color('#bad8ee'),
    sun: new THREE.Color('#fff1da'),
    hemiSky: new THREE.Color('#9ec4e8'),
    hemiGround: new THREE.Color('#524c42'),
    sunIntensity: 2.35,
    hemiIntensity: 0.78,
    exposure: 1.05,
    night: 0.0,
  },
  {
    hour: 13.0,
    zenith: new THREE.Color('#1d5cb8'),
    horizon: new THREE.Color('#b6d7ef'),
    sun: new THREE.Color('#fff9ed'),
    hemiSky: new THREE.Color('#a7ccf0'),
    hemiGround: new THREE.Color('#5d584f'),
    sunIntensity: 2.85,
    hemiIntensity: 0.88,
    exposure: 1.0,
    night: 0.0,
  },
  {
    hour: 16.5,
    zenith: new THREE.Color('#2462bc'),
    horizon: new THREE.Color('#c3d9ea'),
    sun: new THREE.Color('#ffedd1'),
    hemiSky: new THREE.Color('#a3c6e8'),
    hemiGround: new THREE.Color('#595247'),
    sunIntensity: 2.55,
    hemiIntensity: 0.82,
    exposure: 1.03,
    night: 0.0,
  },
  {
    hour: 19.5,
    zenith: new THREE.Color('#26559d'),
    horizon: new THREE.Color('#e3b88e'),
    sun: new THREE.Color('#ffc47e'),
    hemiSky: new THREE.Color('#98aed0'),
    hemiGround: new THREE.Color('#4d4035'),
    sunIntensity: 1.85,
    hemiIntensity: 0.68,
    exposure: 1.06,
    night: 0.0,
  },
  {
    hour: 21.1,
    zenith: new THREE.Color('#203b77'),
    horizon: new THREE.Color('#eb7d4b'),
    sun: new THREE.Color('#ff8442'),
    hemiSky: new THREE.Color('#706b8f'),
    hemiGround: new THREE.Color('#382a26'),
    sunIntensity: 1.05,
    hemiIntensity: 0.54,
    exposure: 1.06,
    night: 0.14,
  },
  {
    hour: 22.1,
    zenith: new THREE.Color('#0e1c40'),
    horizon: new THREE.Color('#293f73'),
    sun: new THREE.Color('#8094c4'),
    hemiSky: new THREE.Color('#2a3f72'),
    hemiGround: new THREE.Color('#161824'),
    sunIntensity: 0.28,
    hemiIntensity: 0.36,
    exposure: 0.98,
    night: 0.74,
  },
  {
    hour: 23.4,
    zenith: new THREE.Color('#050a18'),
    horizon: new THREE.Color('#101d36'),
    sun: new THREE.Color('#8cb0e8'),
    hemiSky: new THREE.Color('#192c54'),
    hemiGround: new THREE.Color('#0d121c'),
    sunIntensity: 0.34,
    hemiIntensity: 0.28,
    exposure: 0.96,
    night: 1.0,
  },
];

// June 21 summer solstice midnight in Freiburg CEST (UTC+2)
const SOLSTICE_CEST_MIDNIGHT_UTC_MS = Date.UTC(2024, 5, 21, 0, 0, 0) - 2 * 3600_000;
const LUNAR_DIR = new THREE.Vector3(-0.38, 0.55, 0.74).normalize();
const LUNAR_COLOR = new THREE.Color('#98b8ec');
const OVERCAST_SUN_TINT = new THREE.Color('#d2dae2');
const NIGHT_SKY_FLOOR = new THREE.Color('#0b1322');

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function mixNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldDir;

void main() {
  vWorldDir = position;
  vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  clipPos.z = min(clipPos.z, clipPos.w * 0.99999);
  gl_Position = clipPos;
}
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform float night;
uniform float time;
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 sunColor;
uniform vec3 sunDir;
uniform float cover;

varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbmClouds(vec2 p) {
  const mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * valueNoise(p);
    p = rot * p * 2.07 + vec2(13.7, 7.3);
    amp *= 0.5;
  }
  return sum;
}

float starLayer(vec3 dir, float scale, out vec3 tint) {
  vec3 grid = dir * scale;
  vec3 id = floor(grid);
  vec3 f = fract(grid);
  vec3 rnd = hash33(id);
  tint = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.90, 0.78), rnd.z);
  float prob = step(0.86, rnd.x);
  vec3 center = 0.18 + 0.64 * rnd;
  float d = length(f - center);
  float size = mix(0.03, 0.085, rnd.y);
  float core = 1.0 - smoothstep(size * 0.15, size, d);
  float twinkle = 0.62 + 0.38 * sin(time * (1.4 + 3.2 * rnd.y) + rnd.z * 6.28318);
  return prob * core * twinkle * (0.45 + 0.55 * rnd.y);
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float h = clamp(dir.y, 0.0, 1.0);

  // Rayleigh sky gradient above horizon, subtle ground bounce below
  vec3 sky = mix(horizon, zenith, pow(h, 0.55));
  float belowH = 1.0 - smoothstep(-0.22, 0.0, dir.y);
  sky = mix(sky, horizon * 0.45, belowH);

  // Crisp solar disc + warm Mie corona around sunDir
  vec3 sDir = normalize(sunDir);
  float sunCos = dot(dir, sDir);
  float clearSky = 1.0 - smoothstep(0.35, 0.95, cover);
  float sunAbove = smoothstep(-0.04, 0.05, sDir.y);
  float discMask = smoothstep(0.99962, 0.99992, sunCos) * smoothstep(-0.01, 0.02, dir.y);
  float mieInner = pow(max(sunCos, 0.0), 140.0) * 1.15;
  float mieOuter = pow(max(sunCos, 0.0), 10.0) * 0.32;
  float sunsetBand = smoothstep(-0.18, 0.06, sDir.y) * exp(-max(dir.y, 0.0) * 5.5);
  float sunsetGlow = pow(max(sunCos, 0.0), 4.0) * sunsetBand * 0.38;

  sky += sunColor * (discMask * 4.2 + (mieInner + mieOuter) * clearSky) * sunAbove;
  sky += sunColor * sunsetGlow * (1.0 - cover * 0.72) * (1.0 - night * 0.8);

  // Twinkling celestial starfield fading in with night
  float starFade = smoothstep(0.22, 0.9, night) * smoothstep(0.02, 0.28, dir.y) * (1.0 - smoothstep(0.2, 0.85, cover));
  if (starFade > 0.005) {
    vec3 tintA;
    vec3 tintB;
    float sA = starLayer(dir, 145.0, tintA);
    float sB = starLayer(dir + vec3(0.37, 0.19, 0.51), 235.0, tintB) * 0.7;
    sky += (sA * tintA + sB * tintB) * starFade * 1.35;
  }

  // Animated multi-octave FBM cloud deck driven by cover and time
  if (dir.y > 0.005 && cover > 0.02) {
    float planeY = max(dir.y, 0.04);
    vec2 cloudUv = dir.xz / (planeY + 0.14) * 1.1;
    vec2 wind = vec2(time * 0.011, time * 0.0045);
    float baseFbm = fbmClouds(cloudUv + wind);
    float detailFbm = fbmClouds(cloudUv * 2.25 - wind * 1.35);
    float cloudNoise = mix(baseFbm, detailFbm, 0.28);

    float thresh = mix(0.76, 0.16, clamp(cover, 0.0, 1.0));
    float density = smoothstep(thresh, thresh + 0.28, cloudNoise) * smoothstep(0.005, 0.16, dir.y);

    // Sunward directional illumination & self-shadowing
    float litSample = fbmClouds(cloudUv + wind + sDir.xz * 0.065);
    float sunRelief = clamp((cloudNoise - litSample) * 4.5 + 0.55, 0.0, 1.0);
    vec3 cloudLit = mix(vec3(0.95, 0.97, 1.0), sunColor, 0.42) * mix(0.95, 0.16, night);
    vec3 cloudShadow = mix(horizon, zenith, 0.32) * mix(0.74, 0.42, night);
    vec3 cloudCol = mix(cloudShadow, cloudLit, sunRelief);
    // Silver lining near solar corona
    float silver = pow(max(sunCos, 0.0), 16.0) * (1.0 - density * 0.55) * sunAbove;
    cloudCol += sunColor * silver * 0.55;

    sky = mix(sky, cloudCol, density * mix(0.78, 0.94, cover));
  }

  gl_FragColor = vec4(sky, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface AtmosphereController {
  setMode(mode: TimeMode, instant?: boolean): void;
  invalidateShadow(): void;
  update(dt: number, camera: THREE.PerspectiveCamera, targetDist: number): void;
}

/**
 * Creates the Freiburg sky dome, astronomical SunCalc directional lighting,
 * hemisphere fill, adaptive aerial fog, and throttled shadow map controller.
 */
export function createAtmosphere(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  shadowSize: number
): AtmosphereController {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  if (!scene.fog || !(scene.fog instanceof THREE.Fog)) {
    scene.fog = new THREE.Fog('#c3d9ea', 500, 3000);
  }
  const fog = scene.fog as THREE.Fog;

  // Sky dome centered on camera
  const skyGeo = new THREE.SphereGeometry(13500, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      night: uniforms.night,
      time: uniforms.time,
      zenith: uniforms.zenith,
      horizon: uniforms.horizon,
      sunColor: uniforms.sunColor,
      sunDir: uniforms.sunDir,
      cover: uniforms.cover,
    },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = 'SkyDome';
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -1000;
  scene.add(skyMesh);

  // Lights
  const hemiLight = new THREE.HemisphereLight('#a3c6e8', '#595247', 0.82);
  hemiLight.name = 'AtmosphereHemisphere';
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#ffedd1', 2.55);
  sunLight.name = 'AtmosphereKeyLight';
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(shadowSize, shadowSize);
  sunLight.shadow.camera.left = -1650;
  sunLight.shadow.camera.right = 1650;
  sunLight.shadow.camera.top = 1650;
  sunLight.shadow.camera.bottom = -1650;
  sunLight.shadow.camera.near = 50;
  sunLight.shadow.camera.far = 5200;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.03;
  sunLight.shadow.camera.updateProjectionMatrix();
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Pre-allocated state to avoid per-frame allocations
  let currentHours = 16.0;
  let shadowDirty = true;
  let shadowTimer = 0.25;

  const CLEAR_SKY_HAZE = new THREE.Color('#9db4cc');
  const DAY_HOUR = 16.0;
  const NIGHT_HOUR = 21.5;
  let targetHours = currentHours;

  const baseZenith = new THREE.Color();
  const baseHorizon = new THREE.Color();
  const baseSunCol = new THREE.Color();
  const baseHemiSky = new THREE.Color();
  const baseHemiGround = new THREE.Color();
  const overcastTarget = new THREE.Color();
  const keyDir = new THREE.Vector3();
  const shadowCenter = new THREE.Vector3(0, 270, 0);
  const camForward = new THREE.Vector3();
  const focusPos = new THREE.Vector3();

  let baseSunIntensity = 2.55;
  let baseHemiIntensity = 0.82;
  let baseExposure = 1.03;
  let solarAltitude = 0.5;

  function applyAtmosphereColors(): void {
    const cover = Math.max(0, Math.min(1, uniforms.cover.value));
    const nightAmt = uniforms.night.value;
    const dayLum = mixNum(1.0, 0.09, nightAmt);

    overcastTarget.copy(CLEAR_SKY_HAZE).multiplyScalar(dayLum);
    overcastTarget.lerp(NIGHT_SKY_FLOOR, nightAmt * 0.45);

    uniforms.zenith.value.copy(baseZenith).lerp(overcastTarget, cover * 0.88);
    uniforms.horizon.value.copy(baseHorizon).lerp(overcastTarget, cover * 0.92);
    fog.color.copy(uniforms.horizon.value);

    // Sun & key light modulation
    const sunFade = smoothstep(-0.04, 0.08, solarAltitude);
    const moonFade = smoothstep(-0.04, -0.14, solarAltitude);

    uniforms.sunColor.value
      .copy(baseSunCol)
      .lerp(OVERCAST_SUN_TINT, cover * 0.65);

    if (solarAltitude >= -0.04) {
      keyDir.copy(uniforms.sunDir.value);
      sunLight.color.copy(uniforms.sunColor.value);
      sunLight.intensity = baseSunIntensity * sunFade * (1.0 - cover * 0.72);
    } else {
      keyDir.copy(LUNAR_DIR);
      sunLight.color.copy(LUNAR_COLOR);
      sunLight.intensity = baseSunIntensity * moonFade * (1.0 - cover * 0.62);
    }

    sunLight.position.copy(shadowCenter).addScaledVector(keyDir, 2400);
    sunLight.target.position.copy(shadowCenter);
    sunLight.target.updateMatrixWorld();

    hemiLight.color
      .copy(baseHemiSky)
      .lerp(overcastTarget, cover * 0.8);
    hemiLight.groundColor
      .copy(baseHemiGround)
      .lerp(overcastTarget, cover * 0.35);
    hemiLight.intensity = baseHemiIntensity * (1.0 - cover * 0.16);

    renderer.toneMappingExposure = baseExposure * (1.0 - cover * 0.07);
  }

  function applyTime(hours: number): void {
    const wrapped = ((hours % 24) + 24) % 24;
    currentHours = wrapped;

    // Astronomical sun position for Freiburg on June 21 (CEST)
    const date = new Date(SOLSTICE_CEST_MIDNIGHT_UTC_MS + wrapped * 3600_000);
    const pos = SunCalc.getPosition(date, ORIGIN_LAT, ORIGIN_LON);
    solarAltitude = pos.altitude;

    // SunCalc azimuth: 0 = South (+Z), +PI/2 = West (-X), -PI/2 = East (+X)
    const cosAlt = Math.cos(pos.altitude);
    uniforms.sunDir.value
      .set(
        -cosAlt * Math.sin(pos.azimuth),
        Math.sin(pos.altitude),
        cosAlt * Math.cos(pos.azimuth)
      )
      .normalize();

    // Locate surrounding keyframes
    let k0 = KEYFRAMES[KEYFRAMES.length - 1];
    let k1 = KEYFRAMES[0];
    let span = 24 - k0.hour + k1.hour;
    let localT = wrapped >= k0.hour ? wrapped - k0.hour : 24 - k0.hour + wrapped;

    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (wrapped >= KEYFRAMES[i].hour && wrapped <= KEYFRAMES[i + 1].hour) {
        k0 = KEYFRAMES[i];
        k1 = KEYFRAMES[i + 1];
        span = k1.hour - k0.hour;
        localT = wrapped - k0.hour;
        break;
      }
    }

    const alpha = span > 1e-5 ? smoothstep(0, 1, localT / span) : 0;

    baseZenith.copy(k0.zenith).lerp(k1.zenith, alpha);
    baseHorizon.copy(k0.horizon).lerp(k1.horizon, alpha);
    baseSunCol.copy(k0.sun).lerp(k1.sun, alpha);
    baseHemiSky.copy(k0.hemiSky).lerp(k1.hemiSky, alpha);
    baseHemiGround.copy(k0.hemiGround).lerp(k1.hemiGround, alpha);
    baseSunIntensity = mixNum(k0.sunIntensity, k1.sunIntensity, alpha);
    baseHemiIntensity = mixNum(k0.hemiIntensity, k1.hemiIntensity, alpha);
    baseExposure = mixNum(k0.exposure, k1.exposure, alpha);
    uniforms.night.value = mixNum(k0.night, k1.night, alpha);

    applyAtmosphereColors();
    shadowDirty = true;
  }

  function setMode(mode: TimeMode, instant = false): void {
    targetHours = mode === 'night' ? NIGHT_HOUR : DAY_HOUR;
    if (instant || Math.abs(targetHours - currentHours) < 0.01) {
      applyTime(targetHours);
    }
  }

  function invalidateShadow(): void {
    shadowDirty = true;
  }

  function update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    targetDist: number
  ): void {
    const safeDt = Math.max(0, Math.min(dt, 0.25));
    uniforms.time.value += safeDt;

    if (Math.abs(targetHours - currentHours) > 0.005) {
      const nextHours = mixNum(currentHours, targetHours, 1 - Math.exp(-safeDt * 7.5));
      applyTime(Math.abs(targetHours - nextHours) < 0.01 ? targetHours : nextHours);
    }

    // Keep sky dome centered on camera
    skyMesh.position.copy(camera.position);

    // Clear-sky aerial perspective scaled gracefully even at basin-wide zoom-out
    const dist = Math.max(10, targetDist);
    const fogNear = Math.max(400, 750 + dist * 0.65);
    const fogFar = Math.max(fogNear + 1200, 5200 + dist * 2.4);
    fog.near = fogNear;
    fog.far = fogFar;

    // Recenter shadow frustum on distant districts (snapped to avoid texel swimming)
    camera.getWorldDirection(camForward);
    focusPos.copy(camera.position).addScaledVector(camForward, dist);
    if (
      Math.hypot(focusPos.x - shadowCenter.x, focusPos.z - shadowCenter.z) > 450
    ) {
      shadowCenter.set(
        Math.round(focusPos.x / 64) * 64,
        Math.max(240, Math.min(640, Math.round(focusPos.y / 32) * 32)),
        Math.round(focusPos.z / 64) * 64
      );
      sunLight.target.position.copy(shadowCenter);
      sunLight.target.updateMatrixWorld();
      sunLight.position.copy(shadowCenter).addScaledVector(keyDir, 2400);
      shadowDirty = true;
    }

    // Throttle shadow map redraws to max 4 Hz when stale
    shadowTimer += safeDt;
    if (shadowDirty && shadowTimer >= 0.25) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
      shadowTimer = 0;
    }
  }

  // Initialize to 16:00 afternoon Freiburg light and trigger initial shadow draw
  applyTime(currentHours);
  shadowDirty = false;
  shadowTimer = 0;
  renderer.shadowMap.needsUpdate = true;

  return {
    setMode,
    invalidateShadow,
    update,
  };
}

/**
 * Enhances the terrain MeshStandardMaterial with animated Dreisam/Bächle water ripples,
 * Fresnel sky reflections, solar/lunar specular glints, optional Bächle highlight glow,
 * and night streetlamp additive pools.
 */
export function dressTerrainMaterial(
  material: THREE.MeshStandardMaterial,
  waterMask: THREE.Texture,
  lampGlow: THREE.Texture
): void {
  const prevCompile = material.onBeforeCompile;
  const prevKey =
    material.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
      ? material.customProgramCacheKey
      : undefined;

  if (!material.map) {
    material.defines = { ...material.defines, USE_UV: '' };
  }

  material.customProgramCacheKey = function () {
    const base = prevKey ? prevKey.call(this) : '';
    return base ? `${base}|terrain_water_lamps` : 'terrain_water_lamps';
  };

  material.onBeforeCompile = function (shader, renderer) {
    if (prevCompile) {
      prevCompile.call(this, shader, renderer);
    }

    shader.uniforms.uWaterMask = { value: waterMask };
    shader.uniforms.uLampGlow = { value: lampGlow };
    shader.uniforms.uTime = uniforms.time;
    shader.uniforms.uNight = uniforms.night;
    shader.uniforms.uZenith = uniforms.zenith;
    shader.uniforms.uHorizon = uniforms.horizon;
    shader.uniforms.uSunColor = uniforms.sunColor;
    shader.uniforms.uSunDir = uniforms.sunDir;
    shader.uniforms.uCover = uniforms.cover;
    shader.uniforms.uBaechleGlow = uniforms.baechleGlow;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vTerWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 terWPos = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  terWPos = batchingMatrix * terWPos;
#endif
#ifdef USE_INSTANCING
  terWPos = instanceMatrix * terWPos;
#endif
terWPos = modelMatrix * terWPos;
vTerWorldPos = terWPos.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
#define TERRAIN_HAS_WATER
uniform sampler2D uWaterMask;
uniform sampler2D uLampGlow;
uniform float uTime;
uniform float uNight;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uCover;
uniform float uBaechleGlow;

varying vec3 vTerWorldPos;

float terWave(vec2 p, float t) {
  float w1 = sin(p.x * 1.45 + p.y * 0.92 - t * 2.1);
  float w2 = cos(p.x * 2.35 - p.y * 1.85 + t * 1.75);
  return 0.5 * w1 + 0.5 * w2;
}

vec3 terRippleNormal(vec2 xz, float t) {
  float eps = 0.08;
  float h0 = terWave(xz * 0.85, t) + 0.45 * terWave(xz * 2.15 + vec2(4.2, -1.7), t * 1.35);
  float hx = terWave((xz + vec2(eps, 0.0)) * 0.85, t) + 0.45 * terWave((xz + vec2(eps, 0.0)) * 2.15 + vec2(4.2, -1.7), t * 1.35);
  float hz = terWave((xz + vec2(0.0, eps)) * 0.85, t) + 0.45 * terWave((xz + vec2(0.0, eps)) * 2.15 + vec2(4.2, -1.7), t * 1.35);
  float dx = (h0 - hx) / eps * 0.055;
  float dz = (h0 - hz) / eps * 0.055;
  return normalize(vec3(dx, 1.0, dz));
}`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
#ifdef USE_MAP
  vec2 terMaskUv = vMapUv;
#elif defined( USE_UV )
  vec2 terMaskUv = vUv;
#else
  vec2 terMaskUv = vec2(0.5);
#endif
float terMaskSample = texture2D( uWaterMask, terMaskUv ).r;
float terWaterAmt = 1.0 - smoothstep( 0.45, 0.65, terMaskSample );
float terBaechleAmt = 1.0 - smoothstep( 0.12, 0.20, terMaskSample );
vec3 terWaterNormW = terRippleNormal( vTerWorldPos.xz, uTime );

vec3 riverTint = vec3( 0.032, 0.14, 0.185 );
vec3 baechleTint = vec3( 0.048, 0.21, 0.245 );
vec3 waterAlbedo = mix( riverTint, baechleTint, terBaechleAmt ) * mix( 1.0, 0.26, uNight );
diffuseColor.rgb = mix( diffuseColor.rgb, waterAlbedo, terWaterAmt * 0.88 );`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix( roughnessFactor, 0.065, terWaterAmt );`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
metalnessFactor = mix( metalnessFactor, 0.04, terWaterAmt );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if ( terWaterAmt > 0.01 ) {
  vec3 waterNormV = normalize( ( viewMatrix * vec4( terWaterNormW, 0.0 ) ).xyz );
  normal = normalize( mix( normal, waterNormV, terWaterAmt * 0.88 ) );
}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
vec3 lampSample = texture2D( uLampGlow, terMaskUv ).rgb;
float lampMax = max( max( lampSample.r, lampSample.g ), lampSample.b );
float lampMin = min( min( lampSample.r, lampSample.g ), lampSample.b );
float lampRelSat = ( lampMax - lampMin ) / max( lampMax, 0.001 );
vec3 lampTint = mix( lampSample * vec3( 1.0, 0.70, 0.34 ), lampSample, smoothstep( 0.08, 0.28, lampRelSat ) );
float lampNight = smoothstep( 0.12, 0.82, uNight );
totalEmissiveRadiance += lampTint * lampNight * 1.45 * ( 1.0 - terWaterAmt * 0.45 );

if ( uBaechleGlow > 0.001 && terBaechleAmt > 0.01 ) {
  float flowPulse = 0.86 + 0.14 * sin( vTerWorldPos.x * 0.24 + vTerWorldPos.z * 0.24 - uTime * 2.5 );
  vec3 baechleAqua = vec3( 0.08, 0.84, 0.98 );
  totalEmissiveRadiance += baechleAqua * terBaechleAmt * uBaechleGlow * flowPulse * 1.35;
}`
      )
      .replace(
        '#include <opaque_fragment>',
        `if ( terWaterAmt > 0.01 ) {
  vec3 wViewDir = normalize( cameraPosition - vTerWorldPos );
  vec3 wReflDir = reflect( -wViewDir, terWaterNormW );
  float wFresnel = 0.025 + 0.975 * pow( 1.0 - clamp( dot( wViewDir, terWaterNormW ), 0.0, 1.0 ), 4.5 );
  vec3 wSkyRefl = mix( uHorizon, uZenith, pow( clamp( wReflDir.y, 0.0, 1.0 ), 0.55 ) );
  wSkyRefl = mix( wSkyRefl, uHorizon * 0.82, uCover * 0.5 );
  outgoingLight = mix( outgoingLight, wSkyRefl, wFresnel * terWaterAmt * 0.82 );

  // Solar glints (day/twilight) and lunar glints (night)
  vec3 sDirW = normalize( uSunDir );
  float sunVis = smoothstep( -0.04, 0.07, sDirW.y ) * ( 1.0 - uCover * 0.82 );
  float sunSpec = pow( max( dot( wReflDir, sDirW ), 0.0 ), 210.0 ) * 2.6 + pow( max( dot( wReflDir, sDirW ), 0.0 ), 34.0 ) * 0.18;
  outgoingLight += uSunColor * sunSpec * sunVis * terWaterAmt;

  vec3 moonDirW = normalize( vec3( -0.38, 0.55, 0.74 ) );
  float moonVis = smoothstep( 0.2, 0.85, uNight ) * ( 1.0 - uCover * 0.75 );
  float moonSpec = pow( max( dot( wReflDir, moonDirW ), 0.0 ), 160.0 ) * 1.15;
  outgoingLight += vec3( 0.62, 0.76, 1.0 ) * moonSpec * moonVis * terWaterAmt;
}
#include <opaque_fragment>`
      );
  };

  material.needsUpdate = true;
}
