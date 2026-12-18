import * as THREE from 'three';
import { uniforms } from '../atmosphere/atmosphere.ts';

/**
 * Architectural palettes inspired by Freiburg im Breisgau:
 * Black Forest red sandstone, Kaiserstuhl limestone, Altstadt creams & ochres,
 * terracotta clay Biberschwanz roof tiles, slate spires, and Vauban solar PV arrays.
 */
export const BUILDING_PALETTES = {
  walls: [
    new THREE.Color('#c87c5d'), // Freiburg warm red sandstone
    new THREE.Color('#b96b4d'), // Deep Breisgau sandstone
    new THREE.Color('#efe4cf'), // Altstadt warm cream
    new THREE.Color('#e7d9be'), // Classic limewash cream
    new THREE.Color('#dfb978'), // Warm Baroque ochre
    new THREE.Color('#cfa15b'), // Golden ochre plaster
    new THREE.Color('#d8d2c7'), // Kaiserstuhl limestone
    new THREE.Color('#cbc2b3'), // Weathered stone grey-buff
    new THREE.Color('#d7c5b2'), // Warm sand stucco
    new THREE.Color('#d5b09a'), // Soft terracotta-rose plaster
  ],
  pitchedRoofs: [
    new THREE.Color('#a64833'), // Freiburg clay terracotta
    new THREE.Color('#963f2c'), // Aged clay tile
    new THREE.Color('#b85a3b'), // Sunlit orange-terracotta
    new THREE.Color('#853c2e'), // Deep weathered clay
    new THREE.Color('#4a4e57'), // Historic dark slate
    new THREE.Color('#595d66'), // Weathered slate grey
  ],
  flatRoofs: [
    new THREE.Color('#787a7d'), // Washed river gravel
    new THREE.Color('#686b6e'), // Weathered bitumen membrane
    new THREE.Color('#8a877f'), // Warm limestone ballast
    new THREE.Color('#5d6166'), // Dark EPDM/slate flat roof
  ],
  solar: new THREE.Color('#132444'), // Vauban monocrystalline PV navy
};

/**
 * Applies procedural world-space architectural facades, roof tiles, solar PV arrays,
 * Fachwerk timber framing, Gothic lancet tracery, classical pilasters, merchant
 * shopfronts with colorful awnings, night window glow, and landmark floodlighting
 * onto a MeshStandardMaterial via onBeforeCompile.
 */
export function applyBuildingShader(material: THREE.MeshStandardMaterial): void {
  const prevCompile = material.onBeforeCompile;
  const prevKey =
    material.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
      ? material.customProgramCacheKey
      : undefined;

  material.customProgramCacheKey = function () {
    const base = prevKey ? prevKey.call(this) : '';
    return base ? `${base}|freiburg_facades_v1` : 'freiburg_facades_v1';
  };

  material.onBeforeCompile = function (shader, renderer) {
    if (prevCompile) {
      prevCompile.call(this, shader, renderer);
    }

    shader.uniforms.uNight = uniforms.night;
    shader.uniforms.uTime = uniforms.time;
    shader.uniforms.uZenith = uniforms.zenith;
    shader.uniforms.uHorizon = uniforms.horizon;
    shader.uniforms.uSunColor = uniforms.sunColor;
    shader.uniforms.uSunDir = uniforms.sunDir;
    shader.uniforms.uCover = uniforms.cover;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aStyle;
attribute float aSeed;
attribute float aLandmark;
attribute float aUp;

varying vec3 vSpot;
varying vec3 vFace;
varying float vUp;
varying float vSeed;
varying float vStyle;
varying float vLandmark;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 bldWPos = vec4( transformed, 1.0 );
vec3 bldWNorm = objectNormal;
#ifdef USE_BATCHING
  bldWPos = batchingMatrix * bldWPos;
  mat3 bldBm = mat3( batchingMatrix );
  bldWNorm /= vec3( dot( bldBm[0], bldBm[0] ), dot( bldBm[1], bldBm[1] ), dot( bldBm[2], bldBm[2] ) );
  bldWNorm = bldBm * bldWNorm;
#endif
#ifdef USE_INSTANCING
  bldWPos = instanceMatrix * bldWPos;
  mat3 bldIm = mat3( instanceMatrix );
  bldWNorm /= vec3( dot( bldIm[0], bldIm[0] ), dot( bldIm[1], bldIm[1] ), dot( bldIm[2], bldIm[2] ) );
  bldWNorm = bldIm * bldWNorm;
#endif
bldWPos = modelMatrix * bldWPos;
bldWNorm = normalize( mat3( modelMatrix ) * bldWNorm );

vSpot = bldWPos.xyz;
vFace = bldWNorm;
vUp = aUp;
vSeed = aSeed;
vStyle = aStyle;
vLandmark = aLandmark;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uNight;
uniform float uTime;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uCover;

varying vec3 vSpot;
varying vec3 vFace;
varying float vUp;
varying float vSeed;
varying float vStyle;
varying float vLandmark;

float bldHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float bldHash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float bldNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = bldHash21(i);
  float b = bldHash21(i + vec2(1.0, 0.0));
  float c = bldHash21(i + vec2(0.0, 1.0));
  float d = bldHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 faceN = normalize( vFace + vec3( 0.0, 1e-6, 0.0 ) );
float seedId = floor( vSeed + 0.5 );
float seedN = vSeed * ( 1.0 / 255.0 );
float styleId = floor( vStyle + 0.5 );
float isLandmark = step( 0.5, vLandmark );

vec3 baseAlbedo = diffuseColor.rgb;
float bldRoughness = roughness;
float bldMetalness = metalness;
vec3 bldEmissive = vec3( 0.0 );
float bldReflWeight = 0.0;
float bldSpecPower = 64.0;

// World-space slope tangents for roofs
vec3 upRef = abs( faceN.y ) > 0.985 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 0.0, 1.0, 0.0 );
vec3 eaveDir = normalize( cross( upRef, faceN ) );
vec3 slopeDir = normalize( cross( faceN, eaveDir ) );
float roofU = dot( vSpot, eaveDir );
float roofV = dot( vSpot, slopeDir );

if ( styleId < 0.5 ) {
  // Style 0: Pitched roof (rows of clay tiles, color jitter, eave overlap shadow, shaded moss)
  float tileW = 0.23;
  float tileH = 0.34;
  float rowIdx = floor( roofV / tileH );
  float colCoord = ( roofU / tileW ) + 0.5 * mod( rowIdx, 2.0 );
  float colIdx = floor( colCoord );
  vec2 tileF = vec2( fract( colCoord ), fract( roofV / tileH ) );

  float tilePx = max( fwidth( colCoord ), fwidth( roofV / tileH ) );
  float visibleF = 1.0 - smoothstep( 0.30, 0.95, tilePx );

  float tileJitter = bldHash21( vec2( colIdx, rowIdx ) + seedId * 0.13 );
  vec3 tileCol = baseAlbedo * mix( 0.84, 1.15, tileJitter );
  float overlapShadow = mix( 0.60, 1.06, smoothstep( 0.0, 0.24, tileF.y ) );
  float sideSeam = mix( 0.80, 1.0, smoothstep( 0.0, 0.09, tileF.x ) * ( 1.0 - smoothstep( 0.91, 1.0, tileF.x ) ) );
  vec3 detailedTile = tileCol * overlapShadow * sideSeam;
  vec3 avgTile = baseAlbedo * 0.94;
  vec3 roofCol = mix( avgTile, detailedTile, visibleF );

  // Slight moss tint on north/shaded slopes
  float northSlope = 1.0 - smoothstep( -0.55, 0.15, faceN.z );
  float mossNoise = smoothstep( 0.52, 0.78, bldNoise( vSpot.xz * 0.26 + seedN * 17.0 ) );
  roofCol = mix( roofCol, vec3( 0.17, 0.24, 0.12 ), northSlope * mossNoise * 0.34 );

  diffuseColor.rgb = roofCol;
  bldRoughness = 0.76;
  bldMetalness = 0.02;
} else if ( abs( styleId - 1.0 ) < 0.5 ) {
  // Style 1: Flat roof (weathered gravel noise, membrane seams, perimeter coping)
  float gravelFine = bldNoise( vSpot.xz * 3.4 );
  float gravelCoarse = bldNoise( vSpot.xz * 0.22 + seedN * 19.0 );
  vec3 flatCol = baseAlbedo * mix( 0.86, 1.12, gravelFine * 0.55 + gravelCoarse * 0.45 );

  vec2 memUv = vSpot.xz / 3.2;
  float memPx = max( fwidth( memUv.x ), fwidth( memUv.y ) );
  float visibleF = 1.0 - smoothstep( 0.25, 0.80, memPx );
  vec2 memF = abs( fract( memUv ) - 0.5 );
  float memSeam = 1.0 - smoothstep( 0.47, 0.496, max( memF.x, memF.y ) );
  flatCol *= mix( 1.0, mix( 0.78, 1.0, memSeam ), visibleF );

  // Subtle perimeter gravel/coping band modulation
  float copingBand = smoothstep( 0.72, 0.92, bldNoise( vSpot.xz * 0.11 + seedN * 7.0 ) );
  flatCol = mix( flatCol, flatCol * 0.86, copingBand * 0.25 );

  diffuseColor.rgb = flatCol;
  bldRoughness = 0.86;
  bldMetalness = 0.02;
} else if ( styleId > 6.5 ) {
  // Style 7: Vauban Solar PV roof (deep-navy monocrystalline cells, aluminum frames, glossy reflection)
  float modW = 1.02;
  float modH = 1.62;
  vec2 modUv = vec2( roofU / modW, roofV / modH );
  vec2 modId = floor( modUv );
  vec2 modF = fract( modUv );

  float modPx = max( fwidth( modUv.x ), fwidth( modUv.y ) );
  float visibleF = 1.0 - smoothstep( 0.35, 1.05, modPx );
  float cellVis = 1.0 - smoothstep( 0.25, 0.75, modPx * 8.0 );

  vec2 borderDist = min( modF, 1.0 - modF );
  float isFrame = 1.0 - smoothstep( 0.024, 0.044, min( borderDist.x, borderDist.y ) );

  vec2 cellF = fract( modF * vec2( 6.0, 10.0 ) );
  vec2 cellEdge = min( cellF, 1.0 - cellF );
  float cellGrid = 1.0 - smoothstep( 0.032, 0.072, min( cellEdge.x, cellEdge.y ) );
  float cellCorner = 1.0 - smoothstep( 0.055, 0.105, cellEdge.x + cellEdge.y );
  float cellLines = max( cellGrid, cellCorner ) * cellVis;

  float panelTint = mix( 0.88, 1.14, bldHash21( modId + seedId * 0.19 ) );
  vec3 pvNavy = mix( vec3( 0.014, 0.038, 0.105 ), baseAlbedo * 0.65, 0.25 ) * panelTint;
  vec3 aluFrame = vec3( 0.68, 0.73, 0.78 );
  vec3 busbarCol = vec3( 0.26, 0.35, 0.48 );

  vec3 pvDetail = mix( pvNavy, busbarCol, cellLines * 0.65 );
  pvDetail = mix( pvDetail, aluFrame, isFrame );
  vec3 pvAvg = mix( pvNavy, aluFrame, 0.08 );

  diffuseColor.rgb = mix( pvAvg, pvDetail, visibleF );
  bldRoughness = mix( 0.16, mix( 0.10, 0.34, isFrame ), visibleF );
  bldMetalness = mix( 0.26, mix( 0.22, 0.82, isFrame ), visibleF );
  bldReflWeight = mix( 0.72, mix( 0.86, 0.35, isFrame ), visibleF );
  bldSpecPower = 180.0;
} else {
  // Styles 2..6: Procedural Architectural Walls
  vec2 wallAxis = abs( faceN.y ) > 0.75
    ? vec2( 1.0, 0.0 )
    : normalize( vec2( -faceN.z, faceN.x ) + vec2( 1e-6, 0.0 ) );
  float wallU = dot( vSpot.xz, wallAxis );

  // Ground contact grime / AO darkening (0 .. 2.8m)
  float groundAO = mix( 0.56, 1.0, smoothstep( 0.0, 2.8, vUp ) );
  float stuccoGrain = mix( 0.94, 1.06, bldNoise( vec2( wallU * 1.9, vUp * 1.9 ) + seedN * 11.0 ) );
  vec3 wallCol = baseAlbedo * stuccoGrain;

  // Style-specific bay dimensions
  float bayW = 2.40 + fract( seedN * 3.17 ) * 0.50;
  float floorH = 3.05 + fract( seedN * 5.71 ) * 0.35;
  if ( abs( styleId - 3.0 ) < 0.5 ) {
    bayW = 2.05 + fract( seedN * 4.13 ) * 0.35;
    floorH = 2.82 + fract( seedN * 2.91 ) * 0.24;
  } else if ( abs( styleId - 4.0 ) < 0.5 ) {
    bayW = 2.55;
    floorH = 6.20;
  } else if ( abs( styleId - 5.0 ) < 0.5 ) {
    bayW = 2.65;
    floorH = 3.55;
  } else if ( abs( styleId - 6.0 ) < 0.5 ) {
    bayW = 2.50;
    floorH = 3.30;
  }

  float uBay = wallU / bayW;
  float vFloor = vUp / floorH;
  float bayIdx = floor( uBay );
  float floorIdx = floor( vFloor );
  vec2 bayF = vec2( fract( uBay ), fract( vFloor ) );

  float bayPx = max( fwidth( uBay ), fwidth( vFloor ) );
  float visibleF = 1.0 - smoothstep( 0.30, 0.96, bayPx );
  float fineVis = 1.0 - smoothstep( 0.22, 0.78, bayPx * 6.0 );

  float isShopfront = step( 5.5, styleId ) * step( styleId, 6.5 ) * ( 1.0 - step( 4.15, vUp ) );
  float isGothic = step( 3.5, styleId ) * step( styleId, 4.5 );
  float isFachwerk = step( 2.5, styleId ) * step( styleId, 3.5 );
  float isClassical = step( 4.5, styleId ) * step( styleId, 5.5 );

  // Wall masonry / timber / pilaster ornamentation
  if ( isFachwerk > 0.5 ) {
    // Old-Town Fachwerk oak beams, posts & diagonal braces
    vec3 oakBeam = vec3( 0.17, 0.105, 0.062 ) * mix( 0.85, 1.15, bldNoise( vec2( wallU * 6.0, vUp * 6.0 ) ) );
    float hBeam = step( bayF.y, 0.085 ) + step( 0.935, bayF.y ) + step( abs( bayF.y - 0.30 ), 0.040 );
    float vPost = step( bayF.x, 0.070 ) + step( 0.930, bayF.x );
    float diagSign = mod( bayIdx + floorIdx, 2.0 ) * 2.0 - 1.0;
    float inApron = step( bayF.y, 0.30 ) * step( 0.08, bayF.y );
    float diagBrace = inApron * ( 1.0 - smoothstep( 0.032, 0.056, abs( ( bayF.x - 0.5 ) * 0.65 - ( bayF.y - 0.19 ) * diagSign ) ) );
    float timberMask = clamp( max( max( hBeam, vPost ), diagBrace ), 0.0, 1.0 ) * visibleF;
    wallCol = mix( wallCol, oakBeam, timberMask );
  } else if ( isGothic > 0.5 ) {
    // Gothic sandstone ashlar coursing & vertical buttress piers
    float stoneH = 0.40;
    float stoneW = 0.82;
    float sRow = floor( vUp / stoneH );
    float sColCoord = wallU / stoneW + 0.5 * mod( sRow, 2.0 );
    float sCol = floor( sColCoord );
    vec2 sF = vec2( fract( sColCoord ), fract( vUp / stoneH ) );
    float sTone = mix( 0.86, 1.14, bldHash21( vec2( sCol, sRow ) + seedId * 0.11 ) );
    float mortar = 1.0 - smoothstep( 0.0, 0.06, min( min( sF.x, 1.0 - sF.x ), min( sF.y, 1.0 - sF.y ) ) );
    wallCol *= mix( 1.0, sTone * mix( 1.0, 0.72, mortar ), fineVis );
    float pier = step( bayF.x, 0.13 ) + step( 0.87, bayF.x );
    wallCol = mix( wallCol, wallCol * 1.10, clamp( pier, 0.0, 1.0 ) * visibleF );
  } else if ( isClassical > 0.5 ) {
    // Classical pilaster bays, floor stringcourses & ground plinth
    float plinth = 1.0 - step( 3.6, vUp );
    float rusticated = 1.0 - smoothstep( 0.0, 0.08, fract( vUp / 0.48 ) );
    wallCol *= mix( 1.0, 0.86 - 0.14 * rusticated * fineVis, plinth );
    float pilaster = clamp( step( bayF.x, 0.12 ) + step( 0.88, bayF.x ), 0.0, 1.0 );
    float cornice = step( 0.90, bayF.y );
    float corniceShadow = smoothstep( 0.82, 0.90, bayF.y ) * ( 1.0 - cornice );
    wallCol = mix( wallCol, wallCol * 1.13, pilaster * visibleF );
    wallCol = mix( wallCol, wallCol * 1.18, cornice * visibleF );
    wallCol *= mix( 1.0, 0.82, corniceShadow * visibleF );
  } else if ( step( 5.5, styleId ) > 0.5 && vUp >= 4.15 ) {
    // Upper cornice dividing merchant shopfront from townhouse stories
    float belt = smoothstep( 4.15, 4.35, vUp ) * ( 1.0 - smoothstep( 4.35, 4.65, vUp ) );
    wallCol = mix( wallCol, wallCol * 1.16, belt * visibleF );
  }

  // Window aperture geometry
  float winMask = 0.0;
  float mullionMask = 0.0;
  float revealShadow = 0.0;
  float sillMask = 0.0;

  if ( isShopfront > 0.5 ) {
    // Wide glazed ground-floor merchant display window
    float inX = step( 0.11, bayF.x ) * step( bayF.x, 0.89 );
    float inY = step( 0.35, vUp ) * step( vUp, 2.90 );
    winMask = inX * inY;
    float centerPost = 1.0 - smoothstep( 0.015, 0.032, abs( bayF.x - 0.50 ) );
    mullionMask = winMask * centerPost * fineVis;
    // Stone/dark pier base below shopfront
    float pierMask = ( 1.0 - inX ) * step( vUp, 3.2 );
    wallCol = mix( wallCol, wallCol * 0.72, pierMask * visibleF );
  } else if ( vUp >= 0.45 ) {
    float wx0 = 0.25;
    float wx1 = 0.75;
    float wy0 = 0.27;
    float wy1 = 0.81;
    if ( isFachwerk > 0.5 ) {
      wx0 = 0.29; wx1 = 0.71;
      wy0 = 0.34; wy1 = 0.76;
    } else if ( isClassical > 0.5 ) {
      wx0 = 0.26; wx1 = 0.74;
      wy0 = 0.23; wy1 = 0.80;
    }

    if ( isGothic > 0.5 ) {
      // Pointed Gothic lancet arch aperture + central stone tracery
      float inWidth = step( 0.22, bayF.x ) * step( bayF.x, 0.78 );
      float inRect = inWidth * step( 0.14, bayF.y ) * step( bayF.y, 0.62 );
      float archT = clamp( ( bayF.y - 0.62 ) / 0.28, 0.0, 1.0 );
      float archHalfW = 0.28 * sqrt( max( 0.0, 1.0 - archT * archT ) );
      float inArch = step( abs( bayF.x - 0.50 ), archHalfW ) * step( 0.62, bayF.y ) * step( bayF.y, 0.90 );
      winMask = max( inRect, inArch );

      float centerLancet = 1.0 - smoothstep( 0.014, 0.032, abs( bayF.x - 0.50 ) );
      float subRing = 1.0 - smoothstep( 0.015, 0.035, abs( length( vec2( bayF.x - 0.50, ( bayF.y - 0.73 ) * 1.1 ) ) - 0.07 ) );
      mullionMask = winMask * max( centerLancet, subRing ) * fineVis;
      revealShadow = ( 1.0 - winMask ) * step( 0.19, bayF.x ) * step( bayF.x, 0.81 ) * step( 0.12, bayF.y ) * step( bayF.y, 0.92 ) * 0.45;
    } else {
      winMask = step( wx0, bayF.x ) * step( bayF.x, wx1 ) * step( wy0, bayF.y ) * step( bayF.y, wy1 );
      float frameBorder = max(
        1.0 - smoothstep( 0.015, 0.035, min( abs( bayF.x - wx0 ), abs( bayF.x - wx1 ) ) ),
        1.0 - smoothstep( 0.015, 0.035, min( abs( bayF.y - wy0 ), abs( bayF.y - wy1 ) ) )
      );
      float vMullion = 1.0 - smoothstep( 0.012, 0.028, abs( bayF.x - 0.50 ) );
      float hMullion = 1.0 - smoothstep( 0.012, 0.028, abs( bayF.y - mix( wy0, wy1, 0.56 ) ) );
      mullionMask = winMask * max( frameBorder, max( vMullion, hMullion ) ) * fineVis;

      // Top & side recessed reveal shadow + projecting sill
      float topReveal = step( wx0 - 0.03, bayF.x ) * step( bayF.x, wx1 + 0.03 ) * step( wy1, bayF.y ) * step( bayF.y, wy1 + 0.045 );
      float leftReveal = step( wx0 - 0.03, bayF.x ) * step( bayF.x, wx0 ) * step( wy0, bayF.y ) * step( bayF.y, wy1 + 0.045 );
      revealShadow = max( topReveal, leftReveal ) * 0.42;
      sillMask = step( wx0 - 0.04, bayF.x ) * step( bayF.x, wx1 + 0.04 ) * step( wy0 - 0.045, bayF.y ) * step( bayF.y, wy0 );
    }
  }

  // Interior glass, curtains, and night illumination
  float winSeed = bldHash31( vec3( bayIdx, isShopfront > 0.5 ? -1.0 : floorIdx, seedId ) );
  float hasCurtain = smoothstep( 0.55, 0.92, winSeed );
  vec3 curtainTone = mix( vec3( 0.06, 0.085, 0.13 ), vec3( 0.25, 0.22, 0.18 ), hasCurtain );
  vec3 mullionCol = mix( vec3( 0.86, 0.84, 0.80 ), vec3( 0.24, 0.20, 0.17 ), max( isFachwerk, isGothic ) );
  vec3 glassCol = mix( curtainTone, mullionCol, mullionMask );

  // Night room lights & shopfront warmth
  float roomLitChance = isShopfront > 0.5 ? 0.84 : ( isGothic > 0.5 ? 0.65 : 0.48 );
  float isRoomLit = step( 1.0 - roomLitChance, fract( winSeed * 13.73 ) );
  float roomGrad = 0.68 + 0.32 * bayF.y;
  vec3 warmGlow = mix( vec3( 1.0, 0.66, 0.28 ), vec3( 1.0, 0.86, 0.60 ), fract( winSeed * 29.1 ) );
  if ( isGothic > 0.5 ) {
    // Subtle cathedral stained glass rose/amber/cobalt warmth
    vec3 stained = mix( vec3( 1.0, 0.52, 0.24 ), vec3( 0.45, 0.55, 1.0 ), fract( winSeed * 17.3 ) );
    warmGlow = mix( warmGlow, stained, 0.55 );
  }
  float nightFade = smoothstep( 0.12, 0.80, uNight );
  float shopBoost = isShopfront > 0.5 ? 1.55 : 1.0;
  float gothicScale = isGothic > 0.5 ? ( 0.42 + 0.58 * isLandmark ) : 1.0;
  float windowEmissiveAmt = winMask * ( 1.0 - mullionMask * 0.85 ) * isRoomLit * nightFade * roomGrad * shopBoost * gothicScale;

  // Apply reveal, sill, and window blend
  wallCol *= mix( 1.0, 0.58, revealShadow * visibleF );
  wallCol = mix( wallCol, vec3( 0.82, 0.79, 0.74 ), sillMask * visibleF );

  vec3 detailedWall = mix( wallCol, glassCol, winMask * visibleF );

  // Colorful canvas awnings on merchant ground-floor shopfronts (style == 6)
  if ( isShopfront > 0.5 ) {
    float awningBand = step( 0.06, bayF.x ) * step( bayF.x, 0.94 ) * step( 2.86, vUp ) * step( vUp, 3.48 );
    float awningShadow = step( 0.06, bayF.x ) * step( bayF.x, 0.94 ) * step( 2.42, vUp ) * step( vUp, 2.86 );
    float awSeed = bldHash21( vec2( bayIdx, seedId ) );
    vec3 awPalette = vec3( 0.64, 0.18, 0.16 ); // Burgundy
    if ( awSeed > 0.80 ) awPalette = vec3( 0.15, 0.34, 0.22 ); // Forest green
    else if ( awSeed > 0.60 ) awPalette = vec3( 0.76, 0.52, 0.16 ); // Ochre gold
    else if ( awSeed > 0.40 ) awPalette = vec3( 0.14, 0.25, 0.42 ); // Deep navy
    else if ( awSeed > 0.20 ) awPalette = vec3( 0.70, 0.32, 0.19 ); // Terracotta

    float stripe = step( 0.0, sin( wallU * 14.0 ) );
    vec3 awCol = mix( awPalette, vec3( 0.94, 0.92, 0.87 ), stripe * 0.45 * fineVis );
    // Scalloped lower valance shadow
    float valance = 1.0 - smoothstep( 2.86, 2.94, vUp );
    awCol *= mix( 1.0, 0.75, valance );
    detailedWall *= mix( 1.0, 0.52, awningShadow * visibleF );
    detailedWall = mix( detailedWall, awCol, awningBand * visibleF );
    windowEmissiveAmt *= ( 1.0 - awningBand * visibleF );
  }

  // Far-distance analytical average (zero moire / shimmering)
  float avgWinFraction = isShopfront > 0.5 ? 0.52 : 0.27;
  vec3 avgWall = mix( wallCol, curtainTone, avgWinFraction );
  diffuseColor.rgb = mix( avgWall, detailedWall, visibleF ) * groundAO;

  float glassArea = winMask * ( 1.0 - mullionMask ) * visibleF;
  bldRoughness = mix( 0.82, 0.08, glassArea );
  bldMetalness = mix( 0.02, 0.10, glassArea );
  bldReflWeight = mix( 0.0, 0.78, glassArea );
  bldSpecPower = 110.0;

  float avgLitGlow = avgWinFraction * roomLitChance * 0.42 * nightFade * shopBoost * gothicScale * ( 0.4 + 0.6 * fract( seedN * 19.7 ) );
  vec3 avgWinCol = vec3( 1.0, 0.74, 0.38 );
  bldEmissive += mix( avgWinCol * avgLitGlow, warmGlow * windowEmissiveAmt, visibleF );

  // Warm architectural floodlighting on Freiburg landmarks at night
  if ( isLandmark > 0.5 ) {
    float floodHeight = 0.24 + 0.76 * exp( -vUp * 0.032 );
    float wallGrazing = 0.55 + 0.45 * ( 1.0 - abs( faceN.y ) );
    vec3 floodCol = vec3( 1.0, 0.77, 0.46 );
    bldEmissive += floodCol * diffuseColor.rgb * nightFade * floodHeight * wallGrazing * 0.58 * ( 1.0 - glassArea * 0.7 );
  }
}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = bldRoughness;`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
metalnessFactor = bldMetalness;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += bldEmissive;`
      )
      .replace(
        '#include <opaque_fragment>',
        `if ( bldReflWeight > 0.005 ) {
  vec3 bViewDir = normalize( cameraPosition - vSpot );
  vec3 bNormW = normalize( vFace );
  vec3 bRefl = reflect( -bViewDir, bNormW );
  float bFresnel = 0.04 + 0.96 * pow( 1.0 - clamp( dot( bViewDir, bNormW ), 0.0, 1.0 ), 4.2 );
  vec3 bSky = mix( uHorizon, uZenith, pow( clamp( bRefl.y, 0.0, 1.0 ), 0.55 ) );
  bSky = mix( bSky, uHorizon * 0.80, uCover * 0.55 );

  vec3 bSunDir = normalize( uSunDir );
  float bSunVis = smoothstep( -0.02, 0.08, bSunDir.y ) * ( 1.0 - uCover * 0.82 );
  float bSunSpec = pow( max( dot( bRefl, bSunDir ), 0.0 ), bldSpecPower ) * 1.45;

  outgoingLight = mix( outgoingLight, bSky, bFresnel * bldReflWeight * 0.82 ) + uSunColor * bSunSpec * bSunVis * bldReflWeight;
}
#include <opaque_fragment>`
      );
  };

  material.needsUpdate = true;
}
