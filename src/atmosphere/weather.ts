import * as THREE from 'three';
import type { WeatherPreset, WeatherTarget } from '../types/city.ts';
import { type AtmosphereController, uniforms } from './atmosphere.ts';

interface PresetSpec {
  cover: number;
  wet: number;
  snow: number;
  rainAlpha: number;
  snowAlpha: number;
  target: WeatherTarget;
}

const PRESETS: Record<WeatherPreset, PresetSpec> = {
  clear: {
    cover: 0.14,
    wet: 0.0,
    snow: 0.0,
    rainAlpha: 0.0,
    snowAlpha: 0.0,
    target: {
      sky: new THREE.Color('#9db4cc'),
      near: [460, 0.45],
      far: [2600, 1.8],
    },
  },
  rain: {
    cover: 0.88,
    wet: 1.0,
    snow: 0.0,
    rainAlpha: 1.0,
    snowAlpha: 0.0,
    target: {
      sky: new THREE.Color('#667483'),
      near: [130, 0.28],
      far: [1100, 0.95],
    },
  },
  snow: {
    cover: 0.86,
    wet: 0.05,
    snow: 1.0,
    rainAlpha: 0.0,
    snowAlpha: 1.0,
    target: {
      sky: new THREE.Color('#b6c3d0'),
      near: [95, 0.22],
      far: [860, 0.78],
    },
  },
  fog: {
    cover: 0.76,
    wet: 0.25,
    snow: 0.0,
    rainAlpha: 0.0,
    snowAlpha: 0.0,
    target: {
      sky: new THREE.Color('#c2ccd6'),
      near: [30, 0.12],
      far: [360, 0.42],
    },
  },
};

/**
 * Enhances any MeshStandardMaterial with dynamic rain wetness (albedo darkening,
 * glossy low-roughness puddles, grazing-angle sky reflection) and snow accumulation
 * on upward-facing surfaces. When `options.isGround` is true, grey asphalt roads
 * show subtle vehicle tire tracks cutting through thinner snow.
 */
export function dressWeatherSurface(
  material: THREE.MeshStandardMaterial,
  options?: { isGround?: boolean }
): void {
  const isGround = Boolean(options?.isGround);
  const prevCompile = material.onBeforeCompile;
  const prevKey =
    material.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
      ? material.customProgramCacheKey
      : undefined;
  const keyTag = isGround ? 'weather_surface_ground_v1' : 'weather_surface_v1';

  material.customProgramCacheKey = function () {
    const base = prevKey ? prevKey.call(this) : '';
    return base ? `${base}|${keyTag}` : keyTag;
  };

  material.onBeforeCompile = function (shader, renderer) {
    if (prevCompile) {
      prevCompile.call(this, shader, renderer);
    }

    shader.uniforms.uWet = uniforms.wet;
    shader.uniforms.uSnow = uniforms.snow;
    shader.uniforms.uZenith = uniforms.zenith;
    shader.uniforms.uHorizon = uniforms.horizon;
    shader.uniforms.uCover = uniforms.cover;
    shader.uniforms.uWthrTime = uniforms.time;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWthrPos;
varying vec3 vWthrNorm;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 wthWPos = vec4( transformed, 1.0 );
vec3 wthWNorm = objectNormal;
#ifdef USE_BATCHING
  wthWPos = batchingMatrix * wthWPos;
  mat3 wthBm = mat3( batchingMatrix );
  wthWNorm /= vec3( dot( wthBm[0], wthBm[0] ), dot( wthBm[1], wthBm[1] ), dot( wthBm[2], wthBm[2] ) );
  wthWNorm = wthBm * wthWNorm;
#endif
#ifdef USE_INSTANCING
  wthWPos = instanceMatrix * wthWPos;
  mat3 wthIm = mat3( instanceMatrix );
  wthWNorm /= vec3( dot( wthIm[0], wthIm[0] ), dot( wthIm[1], wthIm[1] ), dot( wthIm[2], wthIm[2] ) );
  wthWNorm = wthIm * wthWNorm;
#endif
wthWPos = modelMatrix * wthWPos;
wthWNorm = normalize( mat3( modelMatrix ) * wthWNorm );
vWthrPos = wthWPos.xyz;
vWthrNorm = wthWNorm;`
      );

    const groundSnippet = isGround
      ? `
float wthMaxC = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
float wthMinC = min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) );
float wthChroma = wthMaxC - wthMinC;
float wthLuma = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
float wthGreyRoad = ( 1.0 - smoothstep( 0.03, 0.10, wthChroma ) ) * smoothstep( 0.015, 0.05, wthLuma ) * ( 1.0 - smoothstep( 0.26, 0.44, wthLuma ) );
float wthTrackWave = sin( vWthrPos.x * 2.4 + vWthrPos.z * 0.55 ) * sin( vWthrPos.z * 2.4 - vWthrPos.x * 0.55 );
float wthTracks = smoothstep( -0.15, 0.62, abs( wthTrackWave ) ) * wthGreyRoad;
wthSnowCov *= mix( 1.0, mix( 0.72, 0.30, wthTracks ), wthGreyRoad );
vec3 wthSnowCol = mix( vec3( 0.90, 0.94, 0.99 ), vec3( 0.54, 0.58, 0.63 ), wthTracks * 0.78 );`
      : `
float wthTracks = 0.0;
vec3 wthSnowCol = vec3( 0.91, 0.95, 0.99 );`;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWet;
uniform float uSnow;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform float uCover;
uniform float uWthrTime;

varying vec3 vWthrPos;
varying vec3 vWthrNorm;

float wthHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float wthNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = wthHash21(i);
  float b = wthHash21(i + vec2(1.0, 0.0));
  float c = wthHash21(i + vec2(0.0, 1.0));
  float d = wthHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float wthFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * wthNoise(p);
    p = p * 2.05 + vec2(11.3, 5.7);
    a *= 0.5;
  }
  return v;
}`
      )
      .replace(
        '#include <alphahash_fragment>',
        `#include <alphahash_fragment>
vec3 wthNorm = normalize( vWthrNorm + vec3( 0.0, 1e-6, 0.0 ) );
float wthUp = clamp( wthNorm.y, 0.0, 1.0 );
#ifdef TERRAIN_HAS_WATER
  float wthWaterSkip = terWaterAmt;
#else
  float wthWaterSkip = 0.0;
#endif

float wthPuddleNoise = wthFbm( vWthrPos.xz * 0.065 );
float wthPuddle = smoothstep( 0.44, 0.72, wthPuddleNoise ) * smoothstep( 0.84, 0.98, wthUp );
float wthWetMask = uWet * ( 0.35 + 0.65 * wthUp ) * ( 1.0 - wthWaterSkip );

diffuseColor.rgb *= mix( 1.0, mix( 0.64, 0.44, wthPuddle ), wthWetMask );

float wthSnowNoise = wthFbm( vWthrPos.xz * 0.14 + vec2( 7.3, -4.1 ) );
float wthSnowCov = smoothstep( 1.0 - uSnow * 1.18, 1.26 - uSnow * 1.18, wthUp + ( wthSnowNoise - 0.5 ) * 0.22 ) * step( 0.005, uSnow ) * ( 1.0 - wthWaterSkip );
${groundSnippet}
diffuseColor.rgb = mix( diffuseColor.rgb, wthSnowCol, wthSnowCov );`
      )
      .replace(
        '#include <lights_physical_fragment>',
        `roughnessFactor = mix( roughnessFactor, mix( 0.30, 0.055, wthPuddle ), wthWetMask );
roughnessFactor = mix( roughnessFactor, mix( 0.84, 0.48, wthTracks * 0.5 ), wthSnowCov );
metalnessFactor = mix( metalnessFactor, 0.0, wthSnowCov );
#include <lights_physical_fragment>`
      )
      .replace(
        '#include <opaque_fragment>',
        `float wthReflStr = wthWetMask * ( 1.0 - wthSnowCov ) * smoothstep( 0.65, 0.96, wthUp );
if ( wthReflStr > 0.01 ) {
  vec3 wthViewDir = normalize( cameraPosition - vWthrPos );
  float wthGraz = pow( 1.0 - clamp( dot( wthViewDir, wthNorm ), 0.0, 1.0 ), 3.6 );
  vec3 wthReflSky = mix( uHorizon, uZenith, 0.34 ) * mix( 1.0, 0.42, uCover );
  outgoingLight += wthReflSky * wthGraz * wthReflStr * ( 0.22 + 0.68 * wthPuddle );
}
#include <opaque_fragment>`
      );
  };

  material.needsUpdate = true;
}

const CUBE_SIZE = 180;
const RAIN_COUNT = 9000;
const SNOW_COUNT = 8000;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RAIN_VERTEX_SHADER = /* glsl */ `
attribute float aSpeed;
attribute float aEnd;

uniform vec3 uCamPos;
uniform float uTime;
uniform float uIntensity;

varying float vAlpha;

void main() {
  float fallSpeed = 17.5 + aSpeed * 7.5;
  vec3 vel = vec3(2.4, -fallSpeed, 0.95);
  vec3 animOffset = mod(vel * uTime, 180.0);
  vec3 camMod = mod(uCamPos, 180.0);
  vec3 rel = mod(position + animOffset - camMod + 90.0, 180.0) - 90.0;
  vec3 worldPos = uCamPos + rel + vel * (0.042 * aEnd);

  float edgeDist = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
  float edgeFade = 1.0 - smoothstep(66.0, 90.0, edgeDist);
  float nearFade = smoothstep(1.8, 5.2, length(rel));
  vAlpha = uIntensity * edgeFade * nearFade * mix(0.24, 0.58, 1.0 - aEnd * 0.45);

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const RAIN_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uHorizon;
uniform float uNight;

varying float vAlpha;

void main() {
  if (vAlpha < 0.005) discard;
  vec3 rainCol = mix(uHorizon * 0.92 + vec3(0.18), vec3(0.45, 0.52, 0.65), uNight * 0.5);
  gl_FragColor = vec4(rainCol, vAlpha);
}
`;

const SNOW_VERTEX_SHADER = /* glsl */ `
attribute float aSeed;

uniform vec3 uCamPos;
uniform float uTime;
uniform float uIntensity;
uniform float uPixelRatio;

varying float vAlpha;

void main() {
  float fallSpeed = 1.7 + aSeed * 1.15;
  float phase = aSeed * 6.2831853;
  vec3 drift = vec3(
    uTime * 1.05 + sin(uTime * 1.25 + phase) * 1.35,
    -uTime * fallSpeed,
    uTime * 0.55 + cos(uTime * 0.95 + phase * 0.75) * 1.15
  );
  vec3 animOffset = mod(drift, 180.0);
  vec3 camMod = mod(uCamPos, 180.0);
  vec3 rel = mod(position + animOffset - camMod + 90.0, 180.0) - 90.0;
  vec3 worldPos = uCamPos + rel;

  vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
  gl_Position = projectionMatrix * mvPos;

  float depth = max(-mvPos.z, 1.0);
  gl_PointSize = clamp((130.0 + aSeed * 85.0) * uPixelRatio / depth, 1.5, 11.0);

  float edgeDist = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
  float edgeFade = 1.0 - smoothstep(66.0, 90.0, edgeDist);
  float nearFade = smoothstep(1.6, 4.5, length(rel));
  vAlpha = uIntensity * edgeFade * nearFade * mix(0.55, 0.92, aSeed);
}
`;

const SNOW_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uHorizon;
uniform float uNight;

varying float vAlpha;

void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;
  float disc = 1.0 - smoothstep(0.025, 0.25, r2);
  vec3 flakeCol = mix(vec3(0.94, 0.97, 1.0), uHorizon * 0.8 + vec3(0.22), uNight * 0.55);
  gl_FragColor = vec4(flakeCol, disc * vAlpha);
}
`;

export interface WeatherController {
  set(preset: WeatherPreset, instant?: boolean): void;
  update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer
  ): void;
  getPreset(): WeatherPreset;
}

/**
 * Manages weather presets ('clear', 'rain', 'snow', 'fog'), exponential transitions,
 * GPU-wrapped 180 m precipitation particle volumes (9,000 rain streaks + 8,000 snowflakes),
 * and surface wetness/snow uniforms synchronized with the atmosphere controller.
 */
export function createWeather(
  scene: THREE.Scene,
  atmosphere: AtmosphereController
): WeatherController {
  const rng = mulberry32(20260621);

  // 9,000 LineSegments falling rain streaks inside a 180 m camera-centered cube
  const rainPositions = new Float32Array(RAIN_COUNT * 2 * 3);
  const rainSpeeds = new Float32Array(RAIN_COUNT * 2);
  const rainEnds = new Float32Array(RAIN_COUNT * 2);

  for (let i = 0; i < RAIN_COUNT; i++) {
    const x = rng() * CUBE_SIZE;
    const y = rng() * CUBE_SIZE;
    const z = rng() * CUBE_SIZE;
    const spd = rng();

    const v0 = i * 2;
    const v1 = v0 + 1;
    rainPositions[v0 * 3] = x;
    rainPositions[v0 * 3 + 1] = y;
    rainPositions[v0 * 3 + 2] = z;
    rainPositions[v1 * 3] = x;
    rainPositions[v1 * 3 + 1] = y;
    rainPositions[v1 * 3 + 2] = z;

    rainSpeeds[v0] = spd;
    rainSpeeds[v1] = spd;
    rainEnds[v0] = 0;
    rainEnds[v1] = 1;
  }

  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  rainGeo.setAttribute('aSpeed', new THREE.BufferAttribute(rainSpeeds, 1));
  rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(rainEnds, 1));

  const rainCamPos = new THREE.Vector3();
  const rainIntensity = { value: 0 };
  const rainMat = new THREE.ShaderMaterial({
    uniforms: {
      uCamPos: { value: rainCamPos },
      uTime: uniforms.time,
      uIntensity: rainIntensity,
      uHorizon: uniforms.horizon,
      uNight: uniforms.night,
    },
    vertexShader: RAIN_VERTEX_SHADER,
    fragmentShader: RAIN_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    fog: false,
  });

  const rainMesh = new THREE.LineSegments(rainGeo, rainMat);
  rainMesh.name = 'WeatherRain';
  rainMesh.frustumCulled = false;
  rainMesh.renderOrder = 50;
  rainMesh.visible = false;
  scene.add(rainMesh);

  // 8,000 soft-disc Points drifting snowflakes inside a 180 m camera-centered cube
  const snowPositions = new Float32Array(SNOW_COUNT * 3);
  const snowSeeds = new Float32Array(SNOW_COUNT);

  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPositions[i * 3] = rng() * CUBE_SIZE;
    snowPositions[i * 3 + 1] = rng() * CUBE_SIZE;
    snowPositions[i * 3 + 2] = rng() * CUBE_SIZE;
    snowSeeds[i] = rng();
  }

  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(snowSeeds, 1));

  const snowIntensity = { value: 0 };
  const snowPixelRatio = { value: 1 };
  const snowMat = new THREE.ShaderMaterial({
    uniforms: {
      uCamPos: { value: rainCamPos },
      uTime: uniforms.time,
      uIntensity: snowIntensity,
      uPixelRatio: snowPixelRatio,
      uHorizon: uniforms.horizon,
      uNight: uniforms.night,
    },
    vertexShader: SNOW_VERTEX_SHADER,
    fragmentShader: SNOW_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    fog: false,
  });

  const snowMesh = new THREE.Points(snowGeo, snowMat);
  snowMesh.name = 'WeatherSnow';
  snowMesh.frustumCulled = false;
  snowMesh.renderOrder = 51;
  snowMesh.visible = false;
  scene.add(snowMesh);

  let currentPreset: WeatherPreset = 'clear';
  const curTarget: WeatherTarget = {
    sky: PRESETS.clear.target.sky.clone(),
    near: [PRESETS.clear.target.near[0], PRESETS.clear.target.near[1]],
    far: [PRESETS.clear.target.far[0], PRESETS.clear.target.far[1]],
  };

  function applyInstant(spec: PresetSpec): void {
    uniforms.cover.value = spec.cover;
    uniforms.wet.value = spec.wet;
    uniforms.snow.value = spec.snow;
    rainIntensity.value = spec.rainAlpha;
    snowIntensity.value = spec.snowAlpha;
    rainMesh.visible = spec.rainAlpha > 0.01;
    snowMesh.visible = spec.snowAlpha > 0.01;

    curTarget.sky.copy(spec.target.sky);
    curTarget.near[0] = spec.target.near[0];
    curTarget.near[1] = spec.target.near[1];
    curTarget.far[0] = spec.target.far[0];
    curTarget.far[1] = spec.target.far[1];
    atmosphere.setWeather(curTarget);
  }

  function set(preset: WeatherPreset, instant = false): void {
    currentPreset = preset;
    if (instant) {
      applyInstant(PRESETS[preset]);
    }
  }

  function update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer
  ): void {
    const safeDt = Math.max(0, Math.min(dt, 0.1));
    const spec = PRESETS[currentPreset];

    if (safeDt > 0) {
      const kAtmo = 1 - Math.exp(-safeDt / 1.8);
      const kSurface = 1 - Math.exp(-safeDt / 2.8);

      uniforms.cover.value += (spec.cover - uniforms.cover.value) * kAtmo;
      uniforms.wet.value += (spec.wet - uniforms.wet.value) * kSurface;
      uniforms.snow.value += (spec.snow - uniforms.snow.value) * kSurface;

      rainIntensity.value += (spec.rainAlpha - rainIntensity.value) * kAtmo;
      snowIntensity.value += (spec.snowAlpha - snowIntensity.value) * kAtmo;

      curTarget.sky.lerp(spec.target.sky, kAtmo);
      curTarget.near[0] += (spec.target.near[0] - curTarget.near[0]) * kAtmo;
      curTarget.near[1] += (spec.target.near[1] - curTarget.near[1]) * kAtmo;
      curTarget.far[0] += (spec.target.far[0] - curTarget.far[0]) * kAtmo;
      curTarget.far[1] += (spec.target.far[1] - curTarget.far[1]) * kAtmo;

      atmosphere.setWeather(curTarget);
    }

    rainCamPos.copy(camera.position);
    snowPixelRatio.value = renderer.getPixelRatio();
    rainMesh.visible = rainIntensity.value > 0.01;
    snowMesh.visible = snowIntensity.value > 0.01;
  }

  function getPreset(): WeatherPreset {
    return currentPreset;
  }

  // Initialize cleanly to clear preset
  applyInstant(PRESETS.clear);

  return {
    set,
    update,
    getPreset,
  };
}
