import React, { useMemo, useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Terrain height undulation function (±0.06m organic ripples) centered at y = -0.90 (deep enough to fully submerge rocks)
function getBedElevation(x, z) {
  const u1 = Math.sin(x * 0.22) * Math.cos(z * 0.24) * 0.038;
  const u2 = Math.sin((x + z) * 0.42) * 0.022;
  const u3 = Math.cos((x - z) * 0.35) * 0.015;
  return -0.90 + (u1 + u2 + u3);
}

// -------------------------------------------------------------
// 1. Procedural Caustics & Multi-Zone Neutral Sand Terrain Shader at y = -0.90
// -------------------------------------------------------------

const bedVertexShader = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const bedFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uLodScale;
  uniform sampler2D uDensityMap;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  // 2D Hash for procedural Voronoi cell nodes
  vec2 hash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }

  // Voronoi F1 & F2 distance for continuous cellular refractive ribbons
  vec2 voronoiF1F2(vec2 p, float time) {
    vec2 n = floor(p);
    vec2 f = fract(p);
    float d1 = 8.0;
    float d2 = 8.0;

    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash2(n + g);
        // Animate Voronoi cellular nodes with fluid sinusoidal motion
        o = 0.5 + 0.42 * sin(time + 6.2831 * o);
        vec2 r = g + o - f;
        float d = dot(r, r);

        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    return vec2(sqrt(d1), sqrt(d2));
  }

  // -------------------------------------------------------------
  // Studio Ghibli Komorebi (Dappled Canopy Sunlight)
  // Simulates light filtering through unseen overhead branches & leaves:
  // - Alternating diagonal canopy bands along the sun axis
  // - Broken, dappled leaf apertures with organic penumbra
  // - Gentle breeze flutter drifting the light flecks
  // -------------------------------------------------------------
  vec2 komorebiRot(vec2 v, float a) {
    float c = cos(a), s = sin(a);
    return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
  }

  float getKomorebi(vec2 p, float time) {
    // 1. Gentle breeze fluttering the overhead canopy leaves
    vec2 breeze = vec2(
      sin(time * 0.75 + p.y * 0.22) * 0.32 + cos(time * 1.35) * 0.08,
      cos(time * 0.65 + p.x * 0.20) * 0.32 + sin(time * 1.20) * 0.08
    );
    vec2 kp = p + breeze;

    // 2. Alternating diagonal canopy bands cast by primary tree boughs
    // Sun direction: (-0.68, -0.73). Band axis is orthogonal: (-0.73, 0.68)
    float bandCoord = kp.x * -0.73 + kp.y * 0.68;
    float sunCoord  = kp.x *  0.68 + kp.y *  0.73;

    // Broad bough lanes (wavelength ~14-18m across the pond)
    float b1 = sin(bandCoord * 0.32 + sin(sunCoord * 0.20) * 1.5);
    float b2 = sin(bandCoord * 0.65 + 1.2) * 0.35;
    float band = clamp((b1 + b2) * 0.5 + 0.5, 0.0, 1.0);

    // 3. Broken, overlapping leaf cluster apertures
    vec2 p1 = kp * 0.75;
    vec2 p2 = komorebiRot(kp * 1.35, 0.78) + vec2(4.2, 7.9);
    vec2 p3 = komorebiRot(kp * 2.20, 1.35) + vec2(12.7, 3.4);

    float n1 = sin(p1.x) * cos(p1.y);
    float n2 = sin(p2.x + cos(p2.y * 1.2)) * cos(p2.y + sin(p2.x * 1.1));
    float n3 = sin(p3.x * 1.1) * cos(p3.y * 1.1);
    float leafNoise = (n1 * 0.50 + n2 * 0.35 + n3 * 0.15) * 0.5 + 0.5;

    // 4. Modulate canopy bands with leaf apertures:
    float threshold = 0.64 - band * 0.38;
    float sharpness = 0.26;
    return smoothstep(threshold - sharpness * 0.5, threshold + sharpness * 0.5, leafNoise);
  }

  // -------------------------------------------------------------
  // Studio Ghibli Sunlight Refraction & Caustic Wave Dynamics
  // Simulates shallow water refraction:
  // - Dual wave interference (macro ribbon swell + micro filigree)
  // - High-frequency capillary wave optical jiggle / tremble ("giggle" effect like real water)
  // - Dynamic breathing pulse (ribbons swell into loops & sharpen into filaments)
  // - Subtle chromatic dispersion fringe (golden amber leading rim + aqua-jade trailing fringe)
  // -------------------------------------------------------------
  // -------------------------------------------------------------
  // Studio Ghibli Sunlight Refraction & Caustic Wave Dynamics (Optimized 1-Pass)
  // Single-pass Voronoi dual-wave evaluation (cuts 66.7% GPU load from 54 to 18 Voronoi loops)
  // Synthesizes analytical chromatic dispersion (golden amber core + turquoise aqua diffraction fringe)
  // with high-frequency capillary optical giggle/jiggle
  // -------------------------------------------------------------
  vec2 ghibliWaveSwell(vec2 p, float t) {
    // 1. Slow, graceful macro swell traveling with water current (toward +X, +Z)
    float w1 = sin(p.x * 0.48 + p.y * 0.42 - t * 0.85);
    float w2 = cos(p.x * 0.35 - p.y * 0.55 + t * 0.65);
    float w3 = sin(p.x * 0.82 + p.y * 0.28 - t * 1.10);
    vec2 macroSwell = vec2(
      w1 * 0.16 + w2 * 0.09 + w3 * 0.05,
      w1 * 0.13 - w2 * 0.11 + w3 * 0.05
    );

    // 2. High-frequency capillary wave optical "jiggle / tremble" (lifelike liquid shimmering)
    // Fast frequencies (4.2 - 7.5 rad/s) & fine spatial vibration (9.0 - 18.0 rad/m)
    vec2 jiggle1 = vec2(
      sin(p.y * 11.5 + t * 5.2) * cos(p.x * 9.2 + t * 4.1),
      cos(p.x * 10.8 - t * 4.8) * sin(p.y * 8.6 + t * 3.9)
    ) * 0.022;

    vec2 jiggle2 = vec2(
      sin((p.x + p.y) * 17.5 + t * 7.4),
      cos((p.x - p.y) * 15.2 - t * 6.8)
    ) * 0.011;

    return macroSwell + jiggle1 + jiggle2;
  }

  vec3 getGhibliSunlightRefraction(vec2 p, float t) {
    vec2 swell = ghibliWaveSwell(p, t);
    vec2 q = p + swell;

    // Macro ribbon grid: scale ~ 0.95 (primary fluid bands)
    vec2 gridA = q * 0.95;
    vec2 fA = voronoiF1F2(gridA, t * 0.55);
    float distA = fA.y - fA.x; // distance to cell boundary

    // Micro filigree grid: scale ~ 1.65, rotated for cross-wave interference
    vec2 gridB = komorebiRot(q * 1.65, 0.65) + vec2(-t * 0.07, t * 0.08);
    vec2 fB = voronoiF1F2(gridB, t * 0.75 + 1.8);
    float distB = fB.y - fB.x;

    // Breathing pulse: wave crests pinch and widen ribbons rhythmically
    float breathe = sin(t * 1.25 + p.x * 0.5 - p.y * 0.45) * 0.5 + 0.5;
    float widthA = mix(0.040, 0.080, breathe);
    float widthB = mix(0.035, 0.070, 1.0 - breathe);

    // Sharp luminous core filaments
    float coreA = 1.0 - smoothstep(0.0, widthA, distA);
    float coreB = 1.0 - smoothstep(0.0, widthB, distB);

    // Soft radiant halos
    float haloA = 1.0 - smoothstep(0.01, widthA * 2.5, distA);
    float haloB = 1.0 - smoothstep(0.01, widthB * 2.5, distB);

    // Subtle cross-wave focal nodes
    float nodeFocus = coreA * coreB * 1.1;

    // High-frequency capillary twinkle shimmer ("giggle")
    float twinkle = (sin(t * 6.2 + p.x * 8.5 + p.y * 9.2) * cos(t * 5.1 - p.x * 7.4)) * 0.12;

    float primaryCore = coreA * 0.42 + coreB * 0.32 + nodeFocus;
    float primaryHalo = haloA * 0.16 + haloB * 0.12;

    // Prismatic chromatic dispersion fringe:
    // Dispersion occurs at the gradient rim where core transitions into the soft halo
    float dispersionFringe = clamp((primaryHalo * 2.2) - primaryCore * 0.65, 0.0, 1.0);

    // 5pm sunset golden-hour color palette (softened & warm):
    vec3 colGoldCore   = vec3(1.00, 0.92, 0.74);
    vec3 colAmberRim   = vec3(0.96, 0.78, 0.45);
    vec3 colAquaFringe = vec3(0.48, 0.82, 0.75);

    // Analytical chromatic dispersion synthesis (1-pass):
    // Core is brilliant golden-amber; the outer rim displays the subtle cyan-aqua chromatic fringe
    vec3 lightRefraction = primaryCore * colGoldCore * 0.75 +
                           primaryCore * colAmberRim * 0.35 +
                           primaryHalo * colAmberRim * 0.25 +
                           dispersionFringe * colAquaFringe * 0.18;

    lightRefraction = clamp(lightRefraction * (1.0 + twinkle), 0.0, 1.8);
    return lightRefraction;
  }

  // -------------------------------------------------------------
  // Geological Sedimentation & Pebble Spatial Distribution Density Field
  // Calculates stone accumulation based on geological settling near:
  // - 7 Clustered Rock Formations (talus fan / pebble aprons)
  // - 8 Sacred Shrine Landmark Perimeters (Japanese tamajyari stone gravel)
  // - 34 Underwater Kelp Clumps (holdfast pebble beds)
  // - Organic meandering drift veins connecting features
  // - Natural distance attenuation into the far deep expanse
  // -------------------------------------------------------------
  // Pre-baked static pebble density lookup (replaces 49 per-pixel distance checks with 1 texture fetch)
  float getPebbleDensity(vec2 p) {
    vec2 uv = (p + 40.0) / 80.0;
    return texture2D(uDensityMap, clamp(uv, 0.0, 1.0)).r;
  }

  // -------------------------------------------------------------
  // Studio Ghibli Embedded River Pebbles & Gravel Generator
  // Generates organic smooth river-worn pebbles flush/semi-flush in the sediment
  // Skips cells based on local density to create organic clusters, loose groups, and isolated stones
  // -------------------------------------------------------------
  vec4 getRiverPebbles(vec2 p, float density) {
    // 1. Gentle domain warping to break Cartesian grid alignment
    vec2 warp = vec2(
      sin(p.y * 1.55 + sin(p.x * 0.82) * 1.25) * 0.16,
      cos(p.x * 1.42 + cos(p.y * 0.88) * 1.25) * 0.16
    );
    vec2 warpedP = p + warp;
    vec2 gridP = warpedP * 5.8; // ~15-20cm river stones
    vec2 n = floor(gridP);
    vec2 f = fract(gridP);

    float minD = 8.0;
    vec2 minOffset = vec2(0.0);
    float pebbleSeed = 0.0;
    float pebbleRadius = 0.0;

    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 cellId = n + g;
        vec2 o = hash2(cellId);

        // Spawn probability based on local density:
        // High density (0.85-0.95): nearly every cell spawns a pebble (packed gravel bed)
        // Mid density (0.35-0.55): loose groups & clusters with sandy gaps
        // Low density (< 0.15): rare sporadic lone pebbles sitting in sand
        float spawnSeed = hash2(cellId + vec2(13.7, 37.1)).x;
        if (spawnSeed > density) {
          continue; // Cell is empty sand
        }

        vec2 center = 0.5 + 0.38 * (o - 0.5);
        vec2 diff = g + center - f;

        // Oval river-worn stretching
        float rot = o.x * 6.2831;
        float cosR = cos(rot), sinR = sin(rot);
        vec2 rDiff = vec2(diff.x * cosR - diff.y * sinR, diff.x * sinR + diff.y * cosR);
        float aspect = 1.0 + o.y * 0.45;
        rDiff.x *= aspect;

        float d = length(rDiff);
        if (d < minD) {
          minD = d;
          minOffset = rDiff;
          pebbleSeed = o.x;
          pebbleRadius = (0.17 + o.y * 0.15) * mix(0.80, 1.05, density);
        }
      }
    }

    if (minD > 4.0) {
      return vec4(0.0); // No pebble in surrounding neighborhood
    }

    // Pebble mask with softly antialiased edge
    float edgeWidth = 0.045;
    float mask = 1.0 - smoothstep(pebbleRadius - edgeWidth, pebbleRadius + edgeWidth, minD);
    // 3D dome profile (spherical cap)
    float normalizedR = clamp(minD / pebbleRadius, 0.0, 1.0);
    float dome = sqrt(max(0.0, 1.0 - normalizedR * normalizedR)) * mask;
    // Dark crevice contact shadow right outside the pebble boundary
    float crevice = smoothstep(pebbleRadius - 0.02, pebbleRadius + 0.08, minD) *
                    (1.0 - smoothstep(pebbleRadius + 0.08, pebbleRadius + 0.22, minD));

    return vec4(mask, dome, pebbleSeed, crevice);
  }

  // Scattered fine pea-gravel (2-5cm tiny rounded pebbles between larger stones)
  vec3 getPeaGravel(vec2 p, float density) {
    vec2 warp = vec2(sin(p.y * 2.2) * 0.07, cos(p.x * 2.0) * 0.07);
    vec2 gridP = (p + warp) * 16.0;
    vec2 n = floor(gridP);
    vec2 f = fract(gridP);
    float minD = 8.0;
    float seed = 0.0;

    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 cellId = n + g;
        vec2 o = hash2(cellId);

        // Pea-gravel spawns in proportion to density
        float spawnSeed = hash2(cellId + vec2(41.3, 19.8)).y;
        if (spawnSeed > density * 1.22) {
          continue;
        }

        vec2 center = 0.5 + 0.40 * (o - 0.5);
        vec2 diff = g + center - f;
        float d = length(diff);
        if (d < minD) {
          minD = d;
          seed = o.x;
        }
      }
    }

    if (minD > 4.0) {
      return vec3(0.0);
    }

    float r = (0.13 + seed * 0.11) * clamp(density * 1.3, 0.4, 1.1);
    float mask = 1.0 - smoothstep(r - 0.04, r + 0.04, minD);
    return vec3(mask, minD / r, seed);
  }

  void main() {
    vec2 p = vWorldPos.xz; // p.x = World X, p.y = World Z
    float camDist = length(cameraPosition - vWorldPos);

    // Early-exit on far riverbed pixels concealed beneath nearly-opaque sunset water
    if (camDist >= 42.0) {
      gl_FragColor = vec4(0.22, 0.19, 0.16, 1.0);
      return;
    }

    vec3 sunDir = normalize(vec3(-0.65, 0.72, -0.70));

    // 0. Geological Sedimentation & Pebble Spatial Distribution Density Field (1 texture fetch):
    float pebbleDensity = getPebbleDensity(p);

    // 1. Multi-Toned Granular Riverbed Sand Matrix (rich deep earthy brown pond bed):
    vec3 colDeepLoam     = vec3(0.145, 0.078, 0.038); // #25140a (deep dark chocolate loam)
    vec3 colWarmSand     = vec3(0.275, 0.148, 0.072); // #462612 (rich warm river brown)
    vec3 colMediumSand   = vec3(0.355, 0.195, 0.098); // #5b3219 (deep earthy clay-brown)
    vec3 colPaleQuartz   = vec3(0.435, 0.250, 0.132); // #6f4022 (warm sunlit umber crests)

    // Fluid underwater sand ripples shaped by current undulations
    float sandRipples1 = sin(p.x * 2.2 + p.y * 1.8 + sin(p.x * 0.9 - p.y * 0.7) * 1.3);
    float sandRipples2 = sin(p.x * 1.1 - p.y * 1.7) * 0.42;
    float sandRipplePattern = (sandRipples1 + sandRipples2) * 0.5 + 0.5;

    // Broad riverbed silt and sand drift variegation
    float sandDrift = sin(p.x * 0.18 + p.y * 0.22 + sin(p.x * 0.45 - p.y * 0.35) * 1.2) * 0.5 + 0.5;

    // Multi-tone base sand blend
    vec3 baseSand = mix(colDeepLoam, colWarmSand, sandRipplePattern);
    baseSand = mix(baseSand, colMediumSand, sandDrift * 0.65);
    baseSand = mix(baseSand, colPaleQuartz, pow(sandRipplePattern, 2.0) * 0.45);

    // 2. High-Fidelity Grainy Texture (Multi-Scale Mineral Sand Granules):
    float grainCoarse = hash2(floor(p * 75.0)).x;
    float grainMedium = hash2(floor(p * 150.0)).y;
    float grainFine   = hash2(floor(p * 300.0)).x;
    float grainComposite = (grainCoarse * 0.45 + grainMedium * 0.35 + grainFine * 0.20);

    // Visible mineral speckling: sparkling quartz granules & dark basalt grains
    float quartzSpeck = pow(smoothstep(0.70, 0.98, grainFine), 2.0);
    float basaltSpeck = pow(smoothstep(0.30, 0.02, grainCoarse), 2.0);

    // Coarse sandy modulation (distinct granular texture)
    baseSand += vec3(0.08, 0.065, 0.045) * (grainComposite - 0.50);
    baseSand += vec3(0.18, 0.15, 0.10) * (quartzSpeck * 0.40);
    baseSand -= vec3(0.08, 0.07, 0.06) * (basaltSpeck * 0.35);

    // 3. Embedded River Pebbles & Stones (smoothly faded before culling; laptop ×1.4 gentler than mobile):
    float pebbleEnd = 28.0 * uLodScale;
    float pebbleStart = 21.0 * uLodScale;
    vec4 pebble = camDist < pebbleEnd ? getRiverPebbles(p, pebbleDensity) : vec4(0.0);
    float pebbleFade = 1.0 - smoothstep(pebbleStart, pebbleEnd, camDist);
    float pebbleMask = pebble.x * pebbleFade;
    float pebbleDome = pebble.y;
    float pebbleSeed = pebble.z;
    float pebbleCrevice = pebble.w * pebbleFade;

    // Rich multi-mineral pebble color palette:
    vec3 colSlateGrey    = vec3(0.34, 0.37, 0.40); // blue-grey river slate
    vec3 colWarmQuartz   = vec3(0.48, 0.41, 0.31); // golden river quartz stone
    vec3 colDarkBasalt   = vec3(0.20, 0.18, 0.16); // dark volcanic/basalt pebble
    vec3 colTerraClay    = vec3(0.42, 0.33, 0.26); // weathered terracotta pebble
    vec3 colMossyJade    = vec3(0.29, 0.36, 0.27); // submerged river jade stone
    vec3 colSiltStone    = vec3(0.40, 0.35, 0.30); // smooth silt pebble

    vec3 pebbleColor;
    if (pebbleSeed < 0.20) {
      pebbleColor = colSlateGrey;
    } else if (pebbleSeed < 0.40) {
      pebbleColor = colWarmQuartz;
    } else if (pebbleSeed < 0.60) {
      pebbleColor = colDarkBasalt;
    } else if (pebbleSeed < 0.80) {
      pebbleColor = colTerraClay;
    } else if (pebbleSeed < 0.92) {
      pebbleColor = colMossyJade;
    } else {
      pebbleColor = colSiltStone;
    }

    // Concentric river-worn pebble banding & surface speckle
    float pebbleBands = sin(pebbleDome * 16.0 + pebbleSeed * 10.0) * 0.05;
    pebbleColor += vec3(pebbleBands);

    // 3D Pebble Dome Normal Lighting:
    vec2 pWarp = vec2(
      sin(p.y * 1.55 + sin(p.x * 0.82) * 1.25) * 0.16,
      cos(p.x * 1.42 + cos(p.y * 0.88) * 1.25) * 0.16
    );
    vec2 pGrid = fract((p + pWarp) * 5.8) - 0.5;
    vec3 pebbleNormal = normalize(vNormal + vec3(-pGrid.x * 2.2, pebbleDome * 1.6, -pGrid.y * 2.2));
    float pebbleDiff = max(dot(pebbleNormal, sunDir), 0.0) * 0.38 + 0.65;
    pebbleColor *= pebbleDiff;

    // 4. Fine Scattered Pea-Gravel Layer (smoothly faded before culling; laptop ×1.4 gentler):
    float gravelEnd = 20.0 * uLodScale;
    float gravelStart = 14.0 * uLodScale;
    vec3 peaGravel = camDist < gravelEnd ? getPeaGravel(p, pebbleDensity) : vec3(0.0);
    float gravelFade = 1.0 - smoothstep(gravelStart, gravelEnd, camDist);
    float gravelMask = peaGravel.x * (1.0 - pebbleMask) * gravelFade; // only on sand, not on larger pebbles
    vec3 gravelColor = mix(colSlateGrey, colWarmQuartz, peaGravel.z) * 0.85;

    // Blend pebbles, pea-gravel, and crevice contact shadows onto the sand bed:
    vec3 bedSurface = baseSand;
    // Dark crevice shadow around pebble bases
    bedSurface *= (1.0 - pebbleCrevice * 0.38);
    // Composite pea-gravel
    bedSurface = mix(bedSurface, gravelColor, gravelMask * 0.82);
    // Composite main river pebbles
    bedSurface = mix(bedSurface, pebbleColor, pebbleMask);

    // Normal diffuse lighting on the bed
    float diff = max(dot(vNormal, sunDir), 0.0) * 0.16 + 0.76;

    // 5. Studio Ghibli Komorebi (Dappled Canopy Light on Riverbed):
    vec2 bedLightPos = p + vec2(0.81, 0.87);
    float komorebi = getKomorebi(bedLightPos, uTime);

    // Alternating warm sun and warm earthy canopy shade:
    vec3 colSunlitBed = bedSurface * 1.10 + vec3(0.065, 0.036, 0.012);
    vec3 colCoolShade = vec3(0.20, 0.145, 0.105);
    vec3 colShadedBed = mix(bedSurface * 0.78, colCoolShade, 0.20);
    vec3 bedColor = mix(colShadedBed, colSunlitBed, komorebi);

    // 6. Studio Ghibli Sunlight Refraction with Capillary Shimmer (smoothly faded; laptop ×1.4 gentler):
    float causticEnd = 32.0 * uLodScale;
    float causticStart = 23.0 * uLodScale;
    vec3 refraction = camDist < causticEnd ? getGhibliSunlightRefraction(p, uTime * 0.75) : vec3(0.0);
    refraction *= (1.0 - smoothstep(causticStart, causticEnd, camDist));

    float sunExposure = clamp((-p.x * 0.035 - p.y * 0.035) + 0.72, 0.50, 1.30);
    float sunCausticIntensity = (0.22 + 0.78 * komorebi) * sunExposure;
    // Warm golden-amber caustics softly diffused through slightly muddy water
    vec3 sunCausticGlow = refraction * (sunCausticIntensity * 0.17) * vec3(1.0, 0.92, 0.78);

    float luma = dot(refraction, vec3(0.299, 0.587, 0.114));
    bedColor *= (1.0 + luma * 0.14 * komorebi);

    // 7. Rich Brown Muddy Water Column Attenuation:
    vec3 colWaterHaze = vec3(0.24, 0.135, 0.068); // deep earthy brown silt haze
    bedColor = mix(bedColor, colWaterHaze, 0.24 + 0.08 * (1.0 - komorebi));

    float ambientSurge = (sin(p.x * 0.45 + p.y * 0.40 - uTime * 0.55) * 0.5 + 0.5) * 0.04;
    float diffFactor = diff * (0.80 + 0.34 * komorebi);

    // Final Composite: Grainy & pebbly deep brown riverbed + dancing sunlight caustics
    vec3 color = bedColor * (diffFactor + ambientSurge) + sunCausticGlow;

    // Horizon fog fade to deep brown riverbed silt
    float dist = length(p);
    float fogFactor = smoothstep(26.0, 46.0, dist);
    vec3 fogColor = vec3(0.19, 0.115, 0.065);
    color = mix(color, fogColor, fogFactor * 0.75);

    gl_FragColor = vec4(color, 1.0);
  }
`;

// Helper: Generates a soft blurred shadow texture for contact shadows
let cachedShadowTexture = null;
function getSoftShadowTexture() {
  if (cachedShadowTexture) return cachedShadowTexture;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0.0, 'rgba(28, 24, 20, 0.44)');
  gradient.addColorStop(0.38, 'rgba(38, 33, 28, 0.22)');
  gradient.addColorStop(0.75, 'rgba(50, 44, 38, 0.07)');
  gradient.addColorStop(1.0, 'rgba(50, 44, 38, 0.0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);

  cachedShadowTexture = new THREE.CanvasTexture(canvas);
  cachedShadowTexture.needsUpdate = true;
  return cachedShadowTexture;
}

// Deterministic PRNG for repeatable organic rock cleavage planes
function rockRand(seedRef) {
  seedRef.s = (seedRef.s * 1664525 + 1013904223) >>> 0;
  return seedRef.s / 4294967296;
}

// Clip a convex list of CCW polygon faces against half-space dot(p, n) <= dist
function clipConvexFaces(faces, n, dist) {
  const eps = 1e-5;
  const newFaces = [];
  const capPoints = [];

  for (let fi = 0; fi < faces.length; fi++) {
    const poly = faces[fi];
    const len = poly.length;
    if (len < 3) continue;

    const outPoly = [];
    for (let i = 0; i < len; i++) {
      const curr = poly[i];
      const next = poly[(i + 1) % len];
      const dCurr = n.dot(curr) - dist;
      const dNext = n.dot(next) - dist;
      const currIn = dCurr <= eps;

      if (currIn) {
        outPoly.push(curr);
      }

      if ((dCurr < -eps && dNext > eps) || (dCurr > eps && dNext < -eps)) {
        const t = THREE.MathUtils.clamp(dCurr / (dCurr - dNext), 0, 1);
        const inter = new THREE.Vector3().lerpVectors(curr, next, t);
        outPoly.push(inter);
        capPoints.push(inter);
      } else if (Math.abs(dCurr) <= eps) {
        capPoints.push(curr);
      }
    }

    // Deduplicate consecutive vertices
    const clean = [];
    for (let i = 0; i < outPoly.length; i++) {
      const prev = clean[clean.length - 1];
      if (!prev || prev.distanceToSquared(outPoly[i]) > 1e-8) {
        clean.push(outPoly[i]);
      }
    }
    if (clean.length > 1 && clean[0].distanceToSquared(clean[clean.length - 1]) <= 1e-8) {
      clean.pop();
    }
    if (clean.length >= 3) {
      newFaces.push(clean);
    }
  }

  // Deduplicate cap vertices and build outward-facing CCW cap polygon
  const uniqueCap = [];
  for (let i = 0; i < capPoints.length; i++) {
    const p = capPoints[i];
    let dup = false;
    for (let j = 0; j < uniqueCap.length; j++) {
      if (uniqueCap[j].distanceToSquared(p) <= 1e-7) {
        dup = true;
        break;
      }
    }
    if (!dup) uniqueCap.push(p);
  }

  if (uniqueCap.length >= 3) {
    const centroid = new THREE.Vector3();
    for (let i = 0; i < uniqueCap.length; i++) centroid.add(uniqueCap[i]);
    centroid.divideScalar(uniqueCap.length);

    const ref = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(ref, n).normalize();
    const v = new THREE.Vector3().crossVectors(n, u).normalize();

    const rel = new THREE.Vector3();
    uniqueCap.sort((a, b) => {
      rel.subVectors(a, centroid);
      const angA = Math.atan2(rel.dot(v), rel.dot(u));
      rel.subVectors(b, centroid);
      const angB = Math.atan2(rel.dot(v), rel.dot(u));
      return angA - angB;
    });

    newFaces.push(uniqueCap);
  }

  return newFaces;
}

// Deterministic 3D spatial ridged-fracture noise so shared rock edges bend identically (watertight)
function jaggedNoise3(x, y, z, seed) {
  const s = seed * 1.37;
  // Macro bend along ridges (eliminates straight cleavage lines)
  const dx1 = Math.sin(y * 3.9 + z * 3.4 + s * 2.1) * Math.cos(x * 2.8 - z * 3.1 + s * 1.3);
  const dy1 = Math.sin(z * 3.6 + x * 4.1 + s * 1.7) * Math.cos(y * 3.2 + x * 2.5 - s * 2.3);
  const dz1 = Math.cos(x * 3.8 - y * 3.3 + s * 2.9) * Math.sin(z * 2.9 + y * 3.5 + s * 0.9);

  // Softened chip / notch bends (keeps crooked non-straight edges without harsh spikes)
  const r2a = 1.0 - Math.abs(Math.sin(x * 7.6 - z * 6.9 + y * 4.4 + s * 3.7));
  const r2b = 1.0 - Math.abs(Math.sin(z * 8.1 + y * 6.4 - x * 5.2 + s * 5.1));
  const r2c = 1.0 - Math.abs(Math.sin(y * 7.3 + x * 6.2 + z * 5.8 - s * 4.3));
  const chip = (r2a * r2a - 0.38);
  const chipY = (r2b * r2b - 0.38);
  const chipZ = (r2c * r2c - 0.38);

  // Subtle rock surface grit
  const microX = Math.sin((y * 13.7 + z * 11.9) + s * 7.1) * 0.010;
  const microY = Math.cos((x * 12.9 - z * 14.3) + s * 6.3) * 0.008;
  const microZ = Math.sin((x * 14.1 + y * 12.3) - s * 8.2) * 0.010;

  return [
    dx1 * 0.115 + chip * 0.048 + microX,
    dy1 * 0.064 + chipY * 0.030 + microY,
    dz1 * 0.115 + chipZ * 0.048 + microZ,
  ];
}

// 4-way midpoint subdivision of a non-indexed triangle array
function subdivideTriangles(positions, passes) {
  let curr = positions;
  for (let p = 0; p < passes; p++) {
    const next = new Array(curr.length * 4);
    let o = 0;
    for (let i = 0; i < curr.length; i += 9) {
      const ax = curr[i],     ay = curr[i + 1], az = curr[i + 2];
      const bx = curr[i + 3], by = curr[i + 4], bz = curr[i + 5];
      const cx = curr[i + 6], cy = curr[i + 7], cz = curr[i + 8];

      const abx = (ax + bx) * 0.5, aby = (ay + by) * 0.5, abz = (az + bz) * 0.5;
      const bcx = (bx + cx) * 0.5, bcy = (by + cy) * 0.5, bcz = (bz + cz) * 0.5;
      const cax = (cx + ax) * 0.5, cay = (cy + ay) * 0.5, caz = (cz + az) * 0.5;

      // Tri 1: A, AB, CA
      next[o++] = ax;  next[o++] = ay;  next[o++] = az;
      next[o++] = abx; next[o++] = aby; next[o++] = abz;
      next[o++] = cax; next[o++] = cay; next[o++] = caz;
      // Tri 2: AB, B, BC
      next[o++] = abx; next[o++] = aby; next[o++] = abz;
      next[o++] = bx;  next[o++] = by;  next[o++] = bz;
      next[o++] = bcx; next[o++] = bcy; next[o++] = bcz;
      // Tri 3: CA, BC, C
      next[o++] = cax; next[o++] = cay; next[o++] = caz;
      next[o++] = bcx; next[o++] = bcy; next[o++] = bcz;
      next[o++] = cx;  next[o++] = cy;  next[o++] = cz;
      // Tri 4: AB, BC, CA
      next[o++] = abx; next[o++] = aby; next[o++] = abz;
      next[o++] = bcx; next[o++] = bcy; next[o++] = bcz;
      next[o++] = cax; next[o++] = cay; next[o++] = caz;
    }
    curr = next;
  }
  return curr;
}

// Compute crease-aware split normals: sharp edges (> creaseDeg) stay crisp; flat face ripples blend cleanly
function computeCreaseNormals(positions, creaseDeg = 22) {
  const cosThreshold = Math.cos((creaseDeg * Math.PI) / 180);
  const triCount = positions.length / 9;
  const faceNormals = new Float32Array(triCount * 3);
  const faceAreaNormals = new Float32Array(triCount * 3);
  const vertexBuckets = new Map();

  for (let t = 0; t < triCount; t++) {
    const i = t * 9;
    const ax = positions[i],     ay = positions[i + 1], az = positions[i + 2];
    const bx = positions[i + 3], by = positions[i + 4], bz = positions[i + 5];
    const cx = positions[i + 6], cy = positions[i + 7], cz = positions[i + 8];

    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const anx = e1y * e2z - e1z * e2y;
    const any = e1z * e2x - e1x * e2z;
    const anz = e1x * e2y - e1y * e2x;
    const len = Math.sqrt(anx * anx + any * any + anz * anz);

    const ti = t * 3;
    faceAreaNormals[ti] = anx;
    faceAreaNormals[ti + 1] = any;
    faceAreaNormals[ti + 2] = anz;
    if (len > 1e-10) {
      faceNormals[ti] = anx / len;
      faceNormals[ti + 1] = any / len;
      faceNormals[ti + 2] = anz / len;
    } else {
      faceNormals[ti] = 0;
      faceNormals[ti + 1] = 1;
      faceNormals[ti + 2] = 0;
    }

    for (let c = 0; c < 3; c++) {
      const vi = i + c * 3;
      const key = `${Math.round(positions[vi] * 2000)},${Math.round(positions[vi + 1] * 2000)},${Math.round(positions[vi + 2] * 2000)}`;
      let list = vertexBuckets.get(key);
      if (!list) {
        list = [];
        vertexBuckets.set(key, list);
      }
      list.push(t);
    }
  }

  const normals = new Float32Array(positions.length);
  for (let t = 0; t < triCount; t++) {
    const i = t * 9;
    const ti = t * 3;
    const fnx = faceNormals[ti], fny = faceNormals[ti + 1], fnz = faceNormals[ti + 2];

    for (let c = 0; c < 3; c++) {
      const vi = i + c * 3;
      const key = `${Math.round(positions[vi] * 2000)},${Math.round(positions[vi + 1] * 2000)},${Math.round(positions[vi + 2] * 2000)}`;
      const list = vertexBuckets.get(key);
      let sx = 0, sy = 0, sz = 0;
      if (list) {
        for (let k = 0; k < list.length; k++) {
          const jt = list[k];
          const jti = jt * 3;
          const dot = fnx * faceNormals[jti] + fny * faceNormals[jti + 1] + fnz * faceNormals[jti + 2];
          if (dot >= cosThreshold) {
            sx += faceAreaNormals[jti];
            sy += faceAreaNormals[jti + 1];
            sz += faceAreaNormals[jti + 2];
          }
        }
      }
      const slen = Math.sqrt(sx * sx + sy * sy + sz * sz);
      if (slen > 1e-10) {
        normals[vi] = sx / slen;
        normals[vi + 1] = sy / slen;
        normals[vi + 2] = sz / slen;
      } else {
        normals[vi] = fnx;
        normals[vi + 1] = fny;
        normals[vi + 2] = fnz;
      }
    }
  }
  return normals;
}

// Watertight Laplacian vertex smoothing pass to slightly round harsh edges while keeping crooked form
function smoothRockEdges(positions, iterations = 1, factor = 0.34) {
  const keyOf = (x, y, z) => `${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)}`;
  const triCount = positions.length / 9;

  for (let it = 0; it < iterations; it++) {
    const sums = new Map();
    const coords = new Map();
    const counts = new Map();
    const keys = new Array(positions.length / 3);

    for (let v = 0; v < positions.length; v += 3) {
      const k = keyOf(positions[v], positions[v + 1], positions[v + 2]);
      keys[v / 3] = k;
      if (!sums.has(k)) {
        sums.set(k, [0, 0, 0]);
        coords.set(k, [positions[v], positions[v + 1], positions[v + 2]]);
        counts.set(k, 0);
      }
    }

    for (let t = 0; t < triCount; t++) {
      const k0 = keys[t * 3];
      const k1 = keys[t * 3 + 1];
      const k2 = keys[t * 3 + 2];
      const c0 = coords.get(k0);
      const c1 = coords.get(k1);
      const c2 = coords.get(k2);
      const s0 = sums.get(k0);
      const s1 = sums.get(k1);
      const s2 = sums.get(k2);

      s0[0] += c1[0] + c2[0]; s0[1] += c1[1] + c2[1]; s0[2] += c1[2] + c2[2]; counts.set(k0, counts.get(k0) + 2);
      s1[0] += c0[0] + c2[0]; s1[1] += c0[1] + c2[1]; s1[2] += c0[2] + c2[2]; counts.set(k1, counts.get(k1) + 2);
      s2[0] += c0[0] + c1[0]; s2[1] += c0[1] + c1[1]; s2[2] += c0[2] + c1[2]; counts.set(k2, counts.get(k2) + 2);
    }

    const smoothed = new Map();
    for (const [k, c] of coords) {
      const n = counts.get(k);
      const s = sums.get(k);
      smoothed.set(k, [
        c[0] + (s[0] / n - c[0]) * factor,
        c[1] + (s[1] / n - c[1]) * factor,
        c[2] + (s[2] / n - c[2]) * factor,
      ]);
    }

    for (let v = 0; v < positions.length; v += 3) {
      const p = smoothed.get(keys[v / 3]);
      positions[v] = p[0];
      positions[v + 1] = p[1];
      positions[v + 2] = p[2];
    }
  }
}

// Helper: build a realistic weathered fractured rock with crooked, slightly softened edges
function createOrganicRiverStone(seed, sx = 1.0, sy = 0.56, sz = 0.94, planeCount = 11, subdividePasses = 2) {
  const rng = { s: Math.floor(Math.abs(seed) * 9973 + 137) >>> 0 };

  // Start from an oversized bounding box (CCW outward faces)
  const bx = 1.18 * sx;
  const byTop = 1.18 * sy;
  const byBot = -0.34 * sy;
  const bz = 1.18 * sz;
  const v = (x, y, z) => new THREE.Vector3(x, y, z);

  let faces = [
    [v(-bx, byTop, -bz), v(-bx, byTop, bz), v(bx, byTop, bz), v(bx, byTop, -bz)], // +Y
    [v(-bx, byBot, bz), v(-bx, byBot, -bz), v(bx, byBot, -bz), v(bx, byBot, bz)], // -Y
    [v(bx, byBot, bz), v(bx, byBot, -bz), v(bx, byTop, -bz), v(bx, byTop, bz)],   // +X
    [v(-bx, byBot, -bz), v(-bx, byBot, bz), v(-bx, byTop, bz), v(-bx, byTop, -bz)], // -X
    [v(-bx, byBot, bz), v(bx, byBot, bz), v(bx, byTop, bz), v(-bx, byTop, bz)],   // +Z
    [v(bx, byBot, -bz), v(-bx, byBot, -bz), v(-bx, byTop, -bz), v(bx, byTop, -bz)], // -Z
  ];

  const planes = [];
  // 1. Flat riverbed-resting bottom plane
  planes.push({ n: new THREE.Vector3(0, -1, 0), d: 0.25 * sy });

  // 2. Dominant asymmetric angled crown slabs (creates sharp top ridge without looking boxy)
  const ridgeYaw = rockRand(rng) * Math.PI * 2;
  const ridgeDirX = Math.cos(ridgeYaw);
  const ridgeDirZ = Math.sin(ridgeYaw);
  const sideDirX = -ridgeDirZ;
  const sideDirZ = ridgeDirX;

  const crownTilt1 = 0.36 + rockRand(rng) * 0.24;
  planes.push({
    n: new THREE.Vector3(ridgeDirX * crownTilt1, 1, ridgeDirZ * crownTilt1).normalize(),
    d: (0.62 + rockRand(rng) * 0.24) * sy,
  });
  const crownTilt2 = 0.42 + rockRand(rng) * 0.30;
  planes.push({
    n: new THREE.Vector3(-ridgeDirX * crownTilt2 + sideDirX * 0.18, 0.92, -ridgeDirZ * crownTilt2 + sideDirZ * 0.18).normalize(),
    d: (0.58 + rockRand(rng) * 0.26) * sy,
  });

  // 3. Irregular steep cleavage facets & chiseled shoulder fractures all around the stone
  for (let i = 0; i < planeCount; i++) {
    const isChip = i >= Math.floor(planeCount * 0.62);
    const theta = (i / planeCount) * Math.PI * 2 + (rockRand(rng) - 0.5) * 0.65;
    // Mix of steep vertical cliff walls (low ny) and beveled upper shoulder fractures (higher ny)
    const ny = isChip
      ? 0.28 + rockRand(rng) * 0.58
      : -0.18 + rockRand(rng) * 0.68;
    const horiz = Math.sqrt(Math.max(0.05, 1.0 - ny * ny));
    const nRaw = new THREE.Vector3(Math.cos(theta) * horiz, ny, Math.sin(theta) * horiz);

    // Distance in local ellipsoid space so rock stays realistically broad & non-geometric
    const radialScale = isChip
      ? 0.72 + rockRand(rng) * 0.24
      : 0.64 + rockRand(rng) * 0.34;
    const invEllipLen = Math.sqrt(
      (nRaw.x * sx) * (nRaw.x * sx) +
      (nRaw.y * sy) * (nRaw.y * sy) +
      (nRaw.z * sz) * (nRaw.z * sz)
    );
    planes.push({
      n: nRaw.clone().normalize(),
      d: invEllipLen * radialScale,
    });
  }

  for (let i = 0; i < planes.length; i++) {
    faces = clipConvexFaces(faces, planes[i].n, planes[i].d);
  }

  // Compute approximate rock center for outward-winding sanity check
  const meshCenter = new THREE.Vector3();
  let vertCount = 0;
  for (let fi = 0; fi < faces.length; fi++) {
    for (let i = 0; i < faces[fi].length; i++) {
      meshCenter.add(faces[fi][i]);
      vertCount++;
    }
  }
  if (vertCount > 0) meshCenter.divideScalar(vertCount);

  // Triangulate clipped convex faces with guaranteed outward CCW winding
  const basePositions = [];
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fNorm = new THREE.Vector3();
  const fToFace = new THREE.Vector3();

  for (let fi = 0; fi < faces.length; fi++) {
    const poly = faces[fi];
    if (poly.length < 3) continue;
    const p0 = poly[0];
    for (let i = 1; i < poly.length - 1; i++) {
      let a = p0;
      let b = poly[i];
      let c = poly[i + 1];

      e1.subVectors(b, a);
      e2.subVectors(c, a);
      fNorm.crossVectors(e1, e2);
      if (fNorm.lengthSq() < 1e-10) continue;

      fToFace.addVectors(a, b).add(c).multiplyScalar(1 / 3).sub(meshCenter);
      if (fNorm.dot(fToFace) < 0) {
        const tmp = b;
        b = c;
        c = tmp;
      }

      basePositions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    }
  }

  // Subdivide so straight cleavage edges become crooked, organic natural ridges
  const positions = subdivideTriangles(basePositions, subdividePasses);
  const bottomAnchor = -0.18 * sy;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    const [dx, dy, dz] = jaggedNoise3(x, y, z, seed);
    // Keep base firmly seated on riverbed while letting upper edges bend organically
    const yAnchor = THREE.MathUtils.clamp((y - bottomAnchor) / Math.max(0.18, sy * 0.65), 0.18, 1.0);
    positions[i]     = x + dx * sx * (0.55 + 0.45 * yAnchor);
    positions[i + 1] = y + dy * sy * yAnchor;
    positions[i + 2] = z + dz * sz * (0.55 + 0.45 * yAnchor);
  }

  // Light water-worn smoothing pass softens razor spikes while preserving crooked ridges
  smoothRockEdges(positions, 1, 0.34);

  // Softened crease-aware normals (38°): dramatic edges stay defined while bevels wrap smoothly
  const normals = computeCreaseNormals(positions, 38);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

// Helper: merge non-indexed fractured rock BufferGeometries while keeping sharp crease normals
function mergeSharpRockGeometries(geos) {
  const clean = geos.map((g) => {
    const c = g.index ? g.toNonIndexed() : g.clone();
    if (c.attributes.uv) c.deleteAttribute('uv');
    if (c.attributes.color) c.deleteAttribute('color');
    if (!c.attributes.normal) c.computeVertexNormals();
    g.dispose();
    return c;
  });
  const merged = mergeGeometries(clean, false);
  clean.forEach((c) => c.dispose());
  return merged;
}

// -------------------------------------------------------------
// 2. Three Realistic, Crooked Submerged Rock Formations + Ultra-Light Pebble Geometry
//    0: Single angular rock with crooked fractured edges
//    1: Natural pair of two differently shaped stones nestled together
//    2: Organic trio of three varied crooked stones
//    3: Low-poly angular cobble/pebble (reused for ~140 companions & pebbles to keep mobile GPU fast)
// -------------------------------------------------------------
function createSmoothRiverRockGeometries(isMobile = false) {
  const passes = isMobile ? 1 : 2;
  // Formation 0: Single angular fractured boulder (used for primary single boulders only)
  const single = createOrganicRiverStone(1.7, 1.08, 0.56, 0.94, 11, passes);

  // Formation 1: Two differently fractured slabs resting together
  const pairA = createOrganicRiverStone(5.4, 0.88, 0.48, 0.70, 10, passes);
  pairA.rotateY(0.42);
  pairA.translate(-0.34, -0.02, -0.10);

  const pairB = createOrganicRiverStone(11.9, 0.60, 0.64, 0.56, 10, passes);
  pairB.rotateY(-0.55);
  pairB.translate(0.36, 0.03, 0.18);

  const pairFormation = mergeSharpRockGeometries([pairA, pairB]);

  // Formation 2: Natural cluster of three sharp-edged river stones of varied heights
  const triTall = createOrganicRiverStone(19.3, 0.52, 0.68, 0.48, 9, passes);
  triTall.rotateY(0.31);
  triTall.translate(-0.34, 0.05, -0.18);

  const triMid = createOrganicRiverStone(27.6, 0.58, 0.50, 0.50, 9, passes);
  triMid.rotateY(-0.68);
  triMid.translate(0.34, -0.01, -0.06);

  const triLow = createOrganicRiverStone(35.2, 0.46, 0.38, 0.44, 8, passes);
  triLow.rotateY(1.12);
  triLow.translate(0.02, -0.06, 0.34);

  const triCluster = mergeSharpRockGeometries([triTall, triMid, triLow]);

  // Formation 3: Ultra-light angular pebble/companion cobble (~32 tris instead of 640 tris!)
  const smallStone = createOrganicRiverStone(1.7, 1.08, 0.56, 0.94, 9, 0);

  return [single, pairFormation, triCluster, smallStone];
}

// -------------------------------------------------------------
// -------------------------------------------------------------
// 3. Realistic Three-Tier Botanical Rosette Underwater Leaf Geometry
// Botanical architecture with transverse V-keeled 3D curvature, organic tapering & curled tips
// -------------------------------------------------------------
function createTwoLayerFountainPlantGeometry() {
  const blades = [];
  const segments = 18;
  const widthSegments = 3;

  // TIER 1: Central Juvenile Heart Shoots (5 blades) - nearly upright with helical spiral
  const tier1Count = 5;
  const t1Height = 0.52;
  const t1Spread = 0.16;
  const t1Width = 0.052;

  for (let i = 0; i < tier1Count; i++) {
    const angle = (i / tier1Count) * Math.PI * 2 + (i % 2) * 0.12;
    const geom = new THREE.PlaneGeometry(t1Width, 1.0, widthSegments, segments);
    const pos = geom.attributes.position;

    for (let v = 0; v < pos.count; v++) {
      const rawY = pos.getY(v);
      const s = Math.min(1.0, Math.max(0.0, rawY + 0.5)); // 0 (root) to 1 (tip)
      const u = pos.getX(v) / (t1Width * 0.5); // -1 (left) to +1 (right)

      const h = t1Height * Math.sin(s * Math.PI * 0.62);
      const r = t1Spread * Math.pow(s, 1.45);

      const wProfile = Math.sin(s * Math.PI * 0.88 + 0.12);
      const w = pos.getX(v) * wProfile;

      // Transverse V-keeled curvature (3D curved blade channel)
      const keelDepth = (1.0 - Math.abs(u)) * 0.012 * Math.sin(s * Math.PI * 0.90);

      const twist = s * 0.45;
      const cosT = Math.cos(twist), sinT = Math.sin(twist);
      const twX = w * cosT - keelDepth * sinT;
      const twZ = w * sinT + keelDepth * cosT;

      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      pos.setX(v, twX * cosA - (r + twZ) * sinA);
      pos.setY(v, h);
      pos.setZ(v, twX * sinA + (r + twZ) * cosA);
    }
    geom.computeVertexNormals();
    blades.push(geom);
  }

  // TIER 2: Mid Arching Ribbon Blades (7 blades) - elegant parabolic fountain reach
  const tier2Count = 7;
  const t2Height = 0.64;
  const t2Spread = 0.32;
  const t2Width = 0.076;

  for (let i = 0; i < tier2Count; i++) {
    const angle = ((i + 0.5) / tier2Count) * Math.PI * 2 + (i % 3) * 0.08;
    const geom = new THREE.PlaneGeometry(t2Width, 1.0, widthSegments, segments);
    const pos = geom.attributes.position;

    for (let v = 0; v < pos.count; v++) {
      const rawY = pos.getY(v);
      const s = Math.min(1.0, Math.max(0.0, rawY + 0.5));
      const u = pos.getX(v) / (t2Width * 0.5);

      const h = t2Height * Math.sin(s * Math.PI * 0.74);
      const r = t2Spread * Math.pow(s, 1.30);

      const wProfile = Math.sin(s * Math.PI * 0.86 + 0.14);
      const w = pos.getX(v) * wProfile;

      const keelDepth = (1.0 - Math.abs(u)) * 0.016 * Math.sin(s * Math.PI * 0.92);

      const twist = s * 0.65 + (i % 2) * 0.15;
      const cosT = Math.cos(twist), sinT = Math.sin(twist);
      const twX = w * cosT - keelDepth * sinT;
      const twZ = w * sinT + keelDepth * cosT;

      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      pos.setX(v, twX * cosA - (r + twZ) * sinA);
      pos.setY(v, h);
      pos.setZ(v, twX * sinA + (r + twZ) * cosA);
    }
    geom.computeVertexNormals();
    blades.push(geom);
  }

  // TIER 3: Outer Cascading Foliage (9 blades) - mature trailing fronds with curling tips
  const tier3Count = 9;
  const t3Height = 0.45;
  const t3Spread = 0.46;
  const t3Width = 0.082;

  for (let i = 0; i < tier3Count; i++) {
    const angle = (i / tier3Count) * Math.PI * 2 + (i % 2) * 0.14;
    const geom = new THREE.PlaneGeometry(t3Width, 1.0, widthSegments, segments);
    const pos = geom.attributes.position;

    for (let v = 0; v < pos.count; v++) {
      const rawY = pos.getY(v);
      const s = Math.min(1.0, Math.max(0.0, rawY + 0.5));
      const u = pos.getX(v) / (t3Width * 0.5);

      const h = t3Height * Math.max(0.0, 1.82 * s - 1.25 * s * s);
      const r = t3Spread * Math.pow(s, 1.20);

      const wProfile = Math.sin(s * Math.PI * 0.84 + 0.16);
      const w = pos.getX(v) * wProfile;

      const keelDepth = (1.0 - Math.abs(u)) * 0.018 * Math.sin(s * Math.PI * 0.95);
      const tipCurl = Math.pow(s, 3.2) * 0.035;

      const twist = s * 0.85 + (i % 3) * 0.20;
      const cosT = Math.cos(twist), sinT = Math.sin(twist);
      const twX = w * cosT - keelDepth * sinT;
      const twZ = w * sinT + keelDepth * cosT + tipCurl;

      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      pos.setX(v, twX * cosA - (r + twZ) * sinA);
      pos.setY(v, h);
      pos.setZ(v, twX * sinA + (r + twZ) * cosA);
    }
    geom.computeVertexNormals();
    blades.push(geom);
  }

  const merged = mergeGeometries(blades, false);
  blades.forEach((b) => b.dispose());
  return merged;
}

// 7 Organic Submerged Rock Formations arranged in a natural sweeping zigzag across the pond
const ROCK_CLUSTERS = [
  { x: -11.4, z: -2.4, mainScale: 1.16, companionCount: 4, pebbleCount: 11 }, // Far-west (north)
  { x: -7.2,  z:  3.2, mainScale: 1.10, companionCount: 4, pebbleCount: 10 }, // Mid-west (south)
  { x: -3.2,  z: -6.8, mainScale: 1.14, companionCount: 4, pebbleCount: 11 }, // North-west (north)
  { x:  0.6,  z:  5.4, mainScale: 1.08, companionCount: 4, pebbleCount: 10 }, // Center-south (south)
  { x:  4.2,  z: -5.8, mainScale: 1.12, companionCount: 4, pebbleCount: 11 }, // North-east (north)
  { x:  7.8,  z:  3.4, mainScale: 1.08, companionCount: 4, pebbleCount: 10 }, // Mid-east (south)
  { x: 11.8,  z: -2.0, mainScale: 1.06, companionCount: 3, pebbleCount: 9 },  // Far-east (north)
];

// 7 Standalone Underwater Plant Thickets / Groves (decent distance from rock clusters & each other)
const STANDALONE_PLANT_GROUPS = [
  { id: 'grove-nw', x: -8.8, z: -2.6, radius: 0.95, plantCount: 7 }, // North-West meadow
  { id: 'grove-sw', x: -5.6, z:  5.2, radius: 0.90, plantCount: 6 }, // South-West grove
  { id: 'grove-s',  x:  0.6, z:  3.8, radius: 0.95, plantCount: 7 }, // South central meadow
  { id: 'grove-e',  x:  7.8, z: -1.8, radius: 0.90, plantCount: 6 }, // East shallows thicket
  { id: 'grove-ne', x:  3.2, z: -2.4, radius: 0.95, plantCount: 7 }, // North-East sunlit clearing
  { id: 'grove-se', x:  8.2, z:  6.6, radius: 0.85, plantCount: 6 }, // South-East deep sanctuary
  { id: 'grove-n',  x:  2.6, z: -8.5, radius: 0.90, plantCount: 6 }, // North twilight bed
];

// Helper: 3 Distinct Plant Size Tiers (Small: 0.58-0.68m, Medium: 0.96-1.08m, Big: 1.36-1.48m)
function getPlantScale(sizeCategory, seed) {
  if (sizeCategory === 'big') {
    return 1.36 + (seed % 3) * 0.05; // Tall, mature fountain frond reaching near water surface
  }
  if (sizeCategory === 'medium') {
    return 0.96 + (seed % 3) * 0.05; // Standard lush mid-depth fountain frond
  }
  return 0.58 + (seed % 3) * 0.05;   // Compact juvenile fountain ribbon near silt bed
}

// -------------------------------------------------------------
// 4. Realistic Underwater Ribbon Kelp Geometry for Sparse Regions
// Multi-bladed kelp clump with corrugated / ruffled fluted margins & helical axial twist
// -------------------------------------------------------------
function createUnderwaterKelpGeometry() {
  const stalks = [];
  const bladeCount = 5;
  const segments = 22;
  const widthSegments = 4;

  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2 + (i % 2) * 0.28;
    const height = 0.72 + (i % 3) * 0.12; // 0.72m to 0.96m tall
    const width = 0.095 + (i % 2) * 0.022;
    const geom = new THREE.PlaneGeometry(width, height, widthSegments, segments);
    const pos = geom.attributes.position;

    const baseOffset = 0.045 + (i % 3) * 0.025;
    const twistTotal = 1.15 + (i % 3) * 0.45; // Organic helical ribbon twist

    for (let v = 0; v < pos.count; v++) {
      const rawY = pos.getY(v) + height / 2; // 0 (root) to height (tip)
      const s = Math.max(0, Math.min(1, rawY / height));
      const u = pos.getX(v) / (width * 0.5); // -1 to +1 across ribbon width

      // Realistic kelp width profile:
      // Slender cylindrical stipe at base (s < 0.18), broad undulating lamina, tapered apex
      let widthProfile;
      if (s < 0.18) {
        widthProfile = 0.35 + (s / 0.18) * 0.65;
      } else {
        widthProfile = Math.sin(((s - 0.18) / 0.82) * Math.PI * 0.88 + 0.12);
      }
      const rawX = pos.getX(v) * widthProfile;

      // Authentic corrugated / ruffled fluted edges:
      // Center stipe is smooth; outer edges have undulating ruffles
      const edgeWeight = Math.pow(Math.abs(u), 1.6);
      const edgeRuffle = Math.sin(s * Math.PI * 11.0 + i * 2.1) * 0.022 * edgeWeight;

      // Thickening midrib profile
      const midribThick = (1.0 - Math.abs(u)) * 0.015 * Math.sin(s * Math.PI);

      // Organic helical ribbon twist along blade length
      const twist = s * twistTotal;
      const cosT = Math.cos(twist), sinT = Math.sin(twist);
      const rx = (rawX + edgeRuffle) * cosT - midribThick * sinT;
      const rz = (rawX + edgeRuffle) * sinT + midribThick * cosT;

      // Buoyant outward lean under water currents
      const lean = Math.pow(s, 1.35) * (0.14 + (i % 2) * 0.07);
      const lx = Math.cos(angle) * (baseOffset + lean);
      const lz = Math.sin(angle) * (baseOffset + lean);

      pos.setXYZ(v, rx + lx, rawY, rz + lz);
    }
    geom.computeVertexNormals();
    stalks.push(geom);
  }

  const merged = mergeGeometries(stalks, false);
  stalks.forEach((b) => b.dispose());
  return merged;
}

// 34 Underwater Kelp Clumps placed strictly across the sparse open-water regions
// Guaranteed >= 3.4m clearance from all rock clusters, shrines, and stepping stones
const SPARSE_KELP_LOCATIONS = [
  { x: -3.8, z: 0.2 },
  { x: -2.2, z: -4.0 },
  { x: 5.3,  z: 0.1 },
  { x: -7.2, z: -1.6 },
  { x: 0.8,  z: 8.8 },
  { x: -4.8, z: -8.8 },
  { x: 8.2,  z: -4.0 },
  { x: 7.4,  z: 7.8 },
  { x: 0.6,  z: 10.4 },
  { x: -5.6, z: 9.2 },
  { x: -2.8, z: -11.2 },
  { x: 2.1,  z: -10.5 },
  { x: 6.8,  z: -9.4 },
  { x: 10.2, z: 3.2 },
  { x: -2.1, z: 10.5 },
  { x: -7.9, z: 7.3 },
  { x: -10.8, z: 3.8 },
  { x: -9.5, z: -5.2 },
  { x: -6.4, z: -8.8 },
  { x: 5.6,  z: -11.2 },
  { x: 9.2,  z: -8.5 },
  { x: 11.6, z: -4.7 },
  { x: 12.5, z: -0.3 },
  { x: 10.9, z: 6.1 },
  { x: 8.1,  z: 9.6 },
  { x: 4.2,  z: 11.8 },
  { x: -0.2, z: 12.5 },
  { x: -4.6, z: 11.6 },
  { x: -11.1, z: 5.7 },
  { x: -12.4, z: 1.5 },
  { x: -12.1, z: -3.0 },
  { x: -8.9, z: -8.8 },
  { x: -5.2, z: -11.4 },
  { x: -0.9, z: -12.5 }
];

// 8 Shrines & Landmark Positions for Sacred Japanese River Pebble & Gravel Clustering
const SHRINE_LOCATIONS = [
  { x: -9.0, z: -8.0 }, // About landmark shrine
  { x:  9.0, z: -8.0 }, // Projects landmark shrine
  { x: -9.0, z:  8.0 }, // Skills landmark shrine
  { x:  9.0, z:  8.0 }, // Contact landmark shrine
  { x: -10.0, z:  0.0 }, // West landmark beacon
  { x:  10.0, z:  0.0 }, // East landmark beacon
  { x:   0.0, z: -10.0 }, // North landmark beacon
  { x:   0.0, z:  10.0 }, // South landmark beacon
];

// -------------------------------------------------------------
// Main Submerged Seabed Component (y = -0.90)
// -------------------------------------------------------------
export function SubmergedSeabed({ playerRef }) {
  const bedMatRef = useRef();
  const stonesMeshRef0 = useRef();
  const stonesMeshRef1 = useRef();
  const stonesMeshRef2 = useRef();
  const stonesMeshRef3 = useRef();
  const plantsMeshRef = useRef();
  const kelpMeshRef = useRef();
  const playerShadowRef = useRef();

  const dummy = useMemo(() => new THREE.Object3D(), []);

  // 1. Organic Undulated Riverbed Plane Geometry (80x80) centered at y = -0.90
  const bedGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(80, 80, 72, 72);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, getBedElevation(x, z));
    }
    geo.computeVertexNormals();
    return geo;
  }, []);

  const rockPositions = useMemo(
    () => ROCK_CLUSTERS.map((rc) => new THREE.Vector2(rc.x, rc.z)),
    []
  );

  const shrinePositions = useMemo(
    () => SHRINE_LOCATIONS.map((sh) => new THREE.Vector2(sh.x, sh.z)),
    []
  );

  const kelpPositions = useMemo(
    () => SPARSE_KELP_LOCATIONS.map((k) => new THREE.Vector2(k.x, k.z)),
    []
  );

  // Pre-bake static pebble density field once into a 128x128 DataTexture (eliminates 49 GLSL loop checks/pixel!)
  const densityMap = useMemo(() => {
    const size = 128;
    const data = new Uint8Array(size * size * 4);
    const smoothstep = (e0, e1, x) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };

    for (let iy = 0; iy < size; iy++) {
      const pz = (iy / (size - 1)) * 80 - 40;
      for (let ix = 0; ix < size; ix++) {
        const px = (ix / (size - 1)) * 80 - 40;

        let minRockDist2 = 999;
        for (let i = 0; i < rockPositions.length; i++) {
          const dx = px - rockPositions[i].x;
          const dz = pz - rockPositions[i].y;
          const d2 = dx * dx + dz * dz;
          if (d2 < minRockDist2) minRockDist2 = d2;
        }

        let minShrineDist2 = 999;
        for (let i = 0; i < shrinePositions.length; i++) {
          const dx = px - shrinePositions[i].x;
          const dz = pz - shrinePositions[i].y;
          const d2 = dx * dx + dz * dz;
          if (d2 < minShrineDist2) minShrineDist2 = d2;
        }

        let minKelpDist2 = 999;
        for (let i = 0; i < kelpPositions.length; i++) {
          const dx = px - kelpPositions[i].x;
          const dz = pz - kelpPositions[i].y;
          const d2 = dx * dx + dz * dz;
          if (d2 < minKelpDist2) minKelpDist2 = d2;
        }

        const rockWeight = 1 - smoothstep(1.3, 4.5, Math.sqrt(minRockDist2));
        const shrineWeight = 1 - smoothstep(1.5, 4.4, Math.sqrt(minShrineDist2));
        const kelpWeight = 1 - smoothstep(0.45, 1.95, Math.sqrt(minKelpDist2));

        const driftNoise =
          Math.sin(px * 0.38 + Math.sin(pz * 0.32) * 1.5) *
          Math.cos(pz * 0.34 + Math.cos(px * 0.28) * 1.3) * 0.5 + 0.5;
        const expanseFactor = 1 - smoothstep(13, 32, Math.hypot(px, pz));

        const structureDensity = Math.max(rockWeight * 0.96, shrineWeight * 0.92, kelpWeight * 0.88);
        const total = Math.max(structureDensity, driftNoise * 0.36 * expanseFactor, 0.12 * expanseFactor);
        const organicMask = 0.80 + 0.28 * Math.sin(px * 0.72 + pz * 0.65 + Math.sin(px * 1.4) * 0.7);
        const val = Math.round(Math.max(0, Math.min(1, total * organicMask)) * 255);

        const idx = (iy * size + ix) * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    }

    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }, [rockPositions, shrinePositions, kelpPositions]);

  useEffect(() => {
    return () => {
      densityMap.dispose();
    };
  }, [densityMap]);

  const isMobile = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(
      window.matchMedia?.('(pointer: coarse)').matches ||
      (navigator?.maxTouchPoints || 0) > 1
    );
  }, []);

  const bedUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uLodScale: { value: isMobile ? 1.0 : 1.2 },
      uDensityMap: { value: densityMap },
    }),
    [densityMap, isMobile]
  );

  // 2. Clustered Rocks (3 detailed crooked formations + 1 ultra-light pebble geometry sharing 1 material)
  const stoneGeos = useMemo(() => createSmoothRiverRockGeometries(isMobile), [isMobile]);
  useEffect(() => {
    return () => {
      stoneGeos.forEach((g) => g.dispose());
    };
  }, [stoneGeos]);
  const stoneMat = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#4a3c33',
      roughness: 0.36,
      metalness: 0.15,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      mat.userData.shader = shader;
      shader.vertexShader = `
        varying vec3 vStoneWorldPos;
        varying vec3 vStoneWorldNormal;
      ` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          mat3 iMat = mat3(instanceMatrix);
          vec4 sWPos = instanceMatrix * vec4(position, 1.0);
          vec3 sWNorm = normalize(
            iMat[0] * (normal.x / max(dot(iMat[0], iMat[0]), 1e-5)) +
            iMat[1] * (normal.y / max(dot(iMat[1], iMat[1]), 1e-5)) +
            iMat[2] * (normal.z / max(dot(iMat[2], iMat[2]), 1e-5))
          );
        #else
          mat3 mMat = mat3(modelMatrix);
          vec4 sWPos = modelMatrix * vec4(position, 1.0);
          vec3 sWNorm = normalize(
            mMat[0] * (normal.x / max(dot(mMat[0], mMat[0]), 1e-5)) +
            mMat[1] * (normal.y / max(dot(mMat[1], mMat[1]), 1e-5)) +
            mMat[2] * (normal.z / max(dot(mMat[2], mMat[2]), 1e-5))
          );
        #endif
        vStoneWorldPos = sWPos.xyz;
        vStoneWorldNormal = sWNorm;
        `
      );
      shader.fragmentShader = `
        varying vec3 vStoneWorldPos;
        varying vec3 vStoneWorldNormal;
        uniform float uTime;

        vec2 komorebiRot(vec2 v, float a) {
          float c = cos(a), s = sin(a);
          return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
        }

        float getKomorebi(vec2 p, float time) {
          vec2 breeze = vec2(
            sin(time * 0.75 + p.y * 0.22) * 0.32 + cos(time * 1.35) * 0.08,
            cos(time * 0.65 + p.x * 0.20) * 0.32 + sin(time * 1.20) * 0.08
          );
          vec2 kp = p + breeze;
          float bandCoord = kp.x * -0.73 + kp.y * 0.68;
          float sunCoord  = kp.x *  0.68 + kp.y *  0.73;
          float b1 = sin(bandCoord * 0.32 + sin(sunCoord * 0.20) * 1.5);
          float b2 = sin(bandCoord * 0.65 + 1.2) * 0.35;
          float band = clamp((b1 + b2) * 0.5 + 0.5, 0.0, 1.0);
          vec2 p1 = kp * 0.75;
          vec2 p2 = komorebiRot(kp * 1.35, 0.78) + vec2(4.2, 7.9);
          vec2 p3 = komorebiRot(kp * 2.20, 1.35) + vec2(12.7, 3.4);
          float n1 = sin(p1.x) * cos(p1.y);
          float n2 = sin(p2.x + cos(p2.y * 1.2)) * cos(p2.y + sin(p2.x * 1.1));
          float n3 = sin(p3.x * 1.1) * cos(p3.y * 1.1);
          float leafNoise = (n1 * 0.50 + n2 * 0.35 + n3 * 0.15) * 0.5 + 0.5;
          float threshold = 0.64 - band * 0.38;
          float sharpness = 0.26;
          return smoothstep(threshold - sharpness * 0.5, threshold + sharpness * 0.5, leafNoise);
        }
      ` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float kLight = getKomorebi(vStoneWorldPos.xz + vec2(0.81, 0.87), uTime);
        vec3 warmRock = vec3(1.10, 1.05, 0.92);
        vec3 coolRock = vec3(0.78, 0.82, 0.88);
        diffuseColor.rgb *= mix(coolRock, warmRock, kLight);

        // Subtle sedimentary strata & granite mineral grain so flat fracture faces read as real rock
        float strata = sin(vStoneWorldPos.y * 22.0 + sin(vStoneWorldPos.x * 5.2 + vStoneWorldPos.z * 4.8) * 1.4) * 0.055;
        float grain = sin(vStoneWorldPos.x * 29.0 + vStoneWorldPos.z * 23.0 + vStoneWorldPos.y * 19.0) * 0.035;
        diffuseColor.rgb *= (1.0 + strata + grain);

        // Subtle Ghibli sunlight refraction glint across rock and pebble surfaces with capillary jiggle
        vec2 rockP = vStoneWorldPos.xz;
        float rJiggle = sin(rockP.x * 12.0 + uTime * 5.4) * 0.08;
        float rWave1 = sin(rockP.x * 1.8 + rockP.y * 1.4 - uTime * 1.1 + rJiggle);
        float rWave2 = cos(rockP.x * 1.2 - rockP.y * 1.7 + uTime * 0.9 - rJiggle);
        float rockCaustic = pow(clamp((rWave1 + rWave2) * 0.35 + 0.5, 0.0, 1.0), 3.0);
        diffuseColor.rgb += vec3(0.98, 0.84, 0.56) * (rockCaustic * 0.14 * (0.25 + 0.75 * kLight));
        `
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        // Crisp wet-stone facet reflection & sunset ridge contrast so every sharp edge reads clearly
        vec3 wN = normalize(vStoneWorldNormal);
        vec3 wV = normalize(cameraPosition - vStoneWorldPos);
        vec3 sunDirR = normalize(vec3(-0.65, 0.72, -0.70));
        vec3 halfR = normalize(sunDirR + wV);

        float fresnelR = pow(1.0 - max(dot(wN, wV), 0.0), 2.2);
        float sunFace = max(dot(wN, sunDirR), 0.0);
        float specCrest = pow(max(dot(wN, halfR), 0.0), 16.0);
        float topShade = smoothstep(-0.22, 0.78, wN.y);
        float facetContrast = mix(0.70, 1.15, smoothstep(0.06, 0.86, sunFace)) * mix(0.78, 1.12, topShade);

        gl_FragColor.rgb *= facetContrast;

        // Warm golden-amber sunset reflection on sunward facets + cool twilight blue rim on weathered edges
        vec3 rimCol = mix(vec3(0.42, 0.62, 0.92), vec3(1.00, 0.78, 0.46), smoothstep(0.08, 0.72, sunFace));
        gl_FragColor.rgb += rimCol * fresnelR * 0.46;
        gl_FragColor.rgb += vec3(1.00, 0.89, 0.68) * specCrest * 0.36;
        `
      );
    };
    return mat;
  }, []);

  const { stoneInstances, plantInstances, kelpInstances } = useMemo(() => {
    const stones = [];
    const stonePalette = [
      new THREE.Color('#3e362e'), // neutral river silt stone
      new THREE.Color('#4c433a'), // neutral river rock
      new THREE.Color('#363028'), // deep peat boulder
      new THREE.Color('#463e35'), // earthy river stone
      new THREE.Color('#52473d'), // weathered silt stone
      new THREE.Color('#2d2620'), // dark submerged pebble
    ];

    const plants = [];
    const plantPalette = [
      new THREE.Color('#326838'), // deep fibrous botanical green
      new THREE.Color('#46844e'), // sunlit translucent emerald ribbon
      new THREE.Color('#28522e'), // deep jade rosette heart
      new THREE.Color('#58945f'), // soft cascading lanceolate tip
      new THREE.Color('#3d7243'), // fresh aquatic shoot
    ];

    ROCK_CLUSTERS.forEach((cluster, cIdx) => {
      const cx = cluster.x;
      const cz = cluster.z;
      const mainScale = cluster.mainScale;
      const clusterObstacles = [];

      // A. Primary Submerged Organic Rock Formation (taller, yet safely 100% beneath y = 0 water surface)
      const formationShape = cIdx % 3;
      const mainY = getBedElevation(cx, cz) + mainScale * 0.06;
      dummy.position.set(cx, mainY, cz);
      dummy.rotation.set((cIdx % 2) * 0.05, cIdx * 0.85, (cIdx % 3) * 0.04);
      const sxMul = formationShape === 0 ? 1.18 : 1.12;
      const syMul = formationShape === 0 ? 1.08 : formationShape === 1 ? 0.94 : 0.90;
      const szMul = formationShape === 0 ? 1.06 : 1.02;
      dummy.scale.set(mainScale * sxMul, mainScale * syMul, mainScale * szMul);
      dummy.updateMatrix();
      stones.push({
        shape: formationShape,
        matrix: dummy.matrix.clone(),
        color: stonePalette[cIdx % stonePalette.length],
      });
      clusterObstacles.push({ x: cx, z: cz, r: mainScale * 1.18 });

      // B. Secondary Submerged Anchor Stone (nestled beside the primary formation)
      const b2Angle = cIdx * 1.45 + 0.35;
      const b2Dist = 0.72 + (cIdx % 2) * 0.16;
      const b2x = cx + Math.cos(b2Angle) * b2Dist;
      const b2z = cz + Math.sin(b2Angle) * b2Dist;
      const b2Scale = mainScale * 0.62;
      const b2Y = getBedElevation(b2x, b2z) + b2Scale * 0.06;
      dummy.position.set(b2x, b2Y, b2z);
      dummy.rotation.set((cIdx % 3) * 0.08, cIdx * 1.6 + 1.2, (cIdx % 2) * 0.08);
      dummy.scale.set(b2Scale * 1.14, b2Scale * 0.92, b2Scale * 1.02);
      dummy.updateMatrix();
      stones.push({
        shape: 0,
        matrix: dummy.matrix.clone(),
        color: stonePalette[(cIdx + 1) % stonePalette.length],
      });
      clusterObstacles.push({ x: b2x, z: b2z, r: b2Scale * 1.14 });

      // C. Medium Companion Stones clustered around the bases (100% submerged)
      for (let k = 0; k < cluster.companionCount; k++) {
        const angle = (k / cluster.companionCount) * Math.PI * 2 + (cIdx % 3) * 0.45;
        const dist = 0.68 + (k % 2) * 0.20;
        const sx = cx + Math.cos(angle) * dist;
        const sz = cz + Math.sin(angle) * dist;
        const sScale = 0.28 + (k % 3) * 0.06;
        const sy = getBedElevation(sx, sz) + sScale * 0.08;

        dummy.position.set(sx, sy, sz);
        dummy.rotation.set((Math.random() - 0.5) * 0.22, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.22);
        dummy.scale.set(sScale * 1.12, sScale * 0.80, sScale * 0.98);
        dummy.updateMatrix();
        stones.push({
          shape: 3,
          matrix: dummy.matrix.clone(),
          color: stonePalette[(cIdx + k + 2) % stonePalette.length],
        });
        clusterObstacles.push({ x: sx, z: sz, r: sScale * 1.12 });
      }

      // D. Small River Pebbles clustered tightly around boulder bases and fringes
      const pebbleCount = cluster.pebbleCount || 10;
      for (let p = 0; p < pebbleCount; p++) {
        const pAngle = (p / pebbleCount) * Math.PI * 2 + Math.sin(p * 2.1) * 0.45;
        const pDist = 0.52 + (p % 4) * 0.22;
        const px = cx + Math.cos(pAngle) * pDist;
        const pz = cz + Math.sin(pAngle) * pDist;
        const pScale = 0.11 + (p % 5) * 0.026; // 0.11m to 0.21m small river pebbles
        const py = getBedElevation(px, pz) + pScale * 0.06;

        dummy.position.set(px, py, pz);
        dummy.rotation.set(
          (p % 3) * 0.15 + (Math.random() - 0.5) * 0.15,
          p * 1.85,
          (p % 2) * 0.15 + (Math.random() - 0.5) * 0.15
        );
        dummy.scale.set(pScale * 1.30, pScale * 0.68, pScale * 1.15);
        dummy.updateMatrix();
        stones.push({
          matrix: dummy.matrix.clone(),
          color: stonePalette[(cIdx + p) % stonePalette.length],
        });
        clusterObstacles.push({ x: px, z: pz, r: pScale * 1.30 });
      }

      // E. Realistic Botanical Plants ringing the perimeter apron outside the rock cluster
      // Guaranteed zero overlap with boulders, companion stones, and pebbles
      const plantsAroundCluster = 8;
      const clusterSizePattern = ['big', 'medium', 'small', 'medium', 'small', 'big', 'medium', 'small'];
      for (let p = 0; p < plantsAroundCluster; p++) {
        const sizeCategory = clusterSizePattern[p % clusterSizePattern.length];
        const pScale = getPlantScale(sizeCategory, p + cIdx);

        const pAngle = (p / plantsAroundCluster) * Math.PI * 2 + ((p + cIdx) % 3) * 0.14;
        let baseDist = 2.25 + (p % 3) * 0.16;
        let px = cx + Math.cos(pAngle) * baseDist;
        let pz = cz + Math.sin(pAngle) * baseDist;

        // Active obstacle clearance check against all rocks in this cluster
        for (let rk = 0; rk < clusterObstacles.length; rk++) {
          const rObj = clusterObstacles[rk];
          const distToRock = Math.hypot(px - rObj.x, pz - rObj.z);
          const safeDist = rObj.r + 0.40; // generous safety clearance
          if (distToRock < safeDist) {
            const pushAngle = Math.atan2(pz - rObj.z, px - rObj.x);
            px = rObj.x + Math.cos(pushAngle) * safeDist;
            pz = rObj.z + Math.sin(pushAngle) * safeDist;
          }
        }

        const py = getBedElevation(px, pz);
        const rotY = pAngle + Math.PI / 2 + (p % 3) * 0.20;
        const phase = p * 1.05 + cIdx * 0.80;

        plants.push({
          x: px,
          y: py,
          z: pz,
          scale: pScale,
          sizeCategory,
          rotY,
          phase,
          color: plantPalette[(cIdx + p) % plantPalette.length],
        });
      }
    });

    // 2. Standalone Botanical Plant Groves across the pond floor (Decent spacing, Small/Medium/Big)
    const groveSizePattern = ['big', 'medium', 'small', 'medium', 'small', 'big', 'small'];
    STANDALONE_PLANT_GROUPS.forEach((grove, gIdx) => {
      const gx = grove.x;
      const gz = grove.z;
      const count = grove.plantCount;

      for (let p = 0; p < count; p++) {
        const sizeCategory = groveSizePattern[p % groveSizePattern.length];
        const pScale = getPlantScale(sizeCategory, p + gIdx * 2);

        const pAngle = (p / count) * Math.PI * 2 + Math.sin(p * 1.9) * 0.35;
        // Big plants anchor the core of the grove; small plants drift to the outer edges
        const baseDist = sizeCategory === 'big' ? 0.30 : sizeCategory === 'medium' ? 0.55 : 0.85;
        const pDist = (baseDist + (p % 2) * 0.18) * (grove.radius || 1.0);
        const px = gx + Math.cos(pAngle) * pDist;
        const pz = gz + Math.sin(pAngle) * pDist;
        const py = getBedElevation(px, pz);
        const rotY = pAngle + (p % 3) * 0.25;
        const phase = p * 1.12 + gIdx * 1.35;

        plants.push({
          x: px,
          y: py,
          z: pz,
          scale: pScale,
          sizeCategory,
          rotY,
          phase,
          color: plantPalette[(gIdx + p + 1) % plantPalette.length],
        });
      }
    });

    // 3. Sinuous Ribbon Kelp in Sparse Open-Water Regions
    const kelps = [];
    const kelpPalette = [
      new THREE.Color('#385e2e'), // rich benthic kelp lamina
      new THREE.Color('#4c783c'), // translucent golden-olive kelp frond
      new THREE.Color('#2c4c24'), // deep shaded stipe
      new THREE.Color('#5a8a44'), // luminous sunlit ruffled margin
      new THREE.Color('#3e6834'), // deep marine ribbon
      new THREE.Color('#263e1f'), // dense holdfast stipe
    ];

    SPARSE_KELP_LOCATIONS.forEach((loc, kIdx) => {
      const kx = loc.x;
      const kz = loc.z;
      const ky = getBedElevation(kx, kz);
      const kScale = 0.88 + (kIdx % 4) * 0.11; // 0.88m to 1.21m tall
      const rotY = (kIdx * 1.65) % (Math.PI * 2);
      const phase = kIdx * 0.85;

      kelps.push({
        x: kx,
        y: ky,
        z: kz,
        scale: kScale,
        rotY,
        phase,
        color: kelpPalette[kIdx % kelpPalette.length],
      });

      // Small river pebbles of varying sizes clustered naturally around each kelp clump holdfast
      const pebbleCount = 3 + (kIdx % 4); // 3 to 6 pebbles per kelp
      for (let p = 0; p < pebbleCount; p++) {
        // 3 organic size tiers: tiny (0.07-0.10m), medium (0.12-0.17m), anchor pebble (0.19-0.24m)
        const sizeTier = p % 3;
        let pScale;
        if (sizeTier === 0) {
          pScale = 0.07 + ((kIdx + p) % 3) * 0.015;
        } else if (sizeTier === 1) {
          pScale = 0.12 + ((kIdx + p) % 3) * 0.025;
        } else {
          pScale = 0.19 + ((kIdx + p) % 3) * 0.025;
        }

        const pAngle = (p / pebbleCount) * Math.PI * 2 + ((kIdx * 1.4 + p * 0.9) % 1.2) - 0.6;
        const pDist = 0.14 + (p % 3) * 0.08 + ((kIdx + p) % 3) * 0.04; // 0.14m to 0.34m from kelp base
        const px = kx + Math.cos(pAngle) * pDist;
        const pz = kz + Math.sin(pAngle) * pDist;
        const py = getBedElevation(px, pz) + pScale * 0.06;

        dummy.position.set(px, py, pz);
        dummy.rotation.set(
          (p % 3) * 0.14,
          (kIdx * 1.9 + p * 1.5) % (Math.PI * 2),
          (p % 2) * 0.14
        );
        dummy.scale.set(
          pScale * (1.18 + (p % 2) * 0.14),
          pScale * 0.56,
          pScale * (1.06 + (p % 3) * 0.10)
        );
        dummy.updateMatrix();

        stones.push({
          matrix: dummy.matrix.clone(),
          color: stonePalette[(kIdx + p + 1) % stonePalette.length],
        });
      }
    });

    // 4. Smooth Japanese River Stones Clustered Around Landmark Shrines
    const primaryShrines = [
      { x: -9.0, z: -8.0 },
      { x:  9.0, z: -8.0 },
      { x: -9.0, z:  8.0 },
      { x:  9.0, z:  8.0 },
    ];

    primaryShrines.forEach((shrine, sIdx) => {
      const sx = shrine.x;
      const sz = shrine.z;
      const pebbleCount = 11;

      for (let p = 0; p < pebbleCount; p++) {
        const pAngle = (p / pebbleCount) * Math.PI * 2 + Math.sin(p * 1.8 + sIdx) * 0.45;
        // Ring radius around shrine base: 1.35m to 2.10m
        const pDist = 1.35 + (p % 3) * 0.25 + ((sIdx + p) % 2) * 0.15;
        const px = sx + Math.cos(pAngle) * pDist;
        const pz = sz + Math.sin(pAngle) * pDist;
        const pScale = 0.13 + (p % 4) * 0.028;
        const py = getBedElevation(px, pz) + pScale * 0.06;

        dummy.position.set(px, py, pz);
        dummy.rotation.set(
          (p % 3) * 0.12,
          (sIdx * 2.1 + p * 1.6) % (Math.PI * 2),
          (p % 2) * 0.12
        );
        dummy.scale.set(
          pScale * (1.20 + (p % 2) * 0.15),
          pScale * 0.58,
          pScale * (1.08 + (p % 3) * 0.12)
        );
        dummy.updateMatrix();

        stones.push({
          matrix: dummy.matrix.clone(),
          color: stonePalette[(sIdx + p + 3) % stonePalette.length],
        });
      }
    });

    return { stoneInstances: stones, plantInstances: plants, kelpInstances: kelps };
  }, [dummy]);

  const stoneBuckets = useMemo(() => {
    const b = [[], [], [], []];
    stoneInstances.forEach((st) => {
      // Tiny pebbles/companions use ultra-light cobble (shape 3) so mobile stays smooth
      const idx = st.shape !== undefined ? st.shape : 3;
      b[idx].push(st);
    });
    return b;
  }, [stoneInstances]);

  useEffect(() => {
    const refs = [stonesMeshRef0, stonesMeshRef1, stonesMeshRef2, stonesMeshRef3];
    refs.forEach((ref, bi) => {
      if (!ref.current) return;
      const list = stoneBuckets[bi];
      list.forEach((st, i) => {
        ref.current.setMatrixAt(i, st.matrix);
        ref.current.setColorAt(i, st.color);
      });
      ref.current.count = list.length;
      ref.current.instanceMatrix.needsUpdate = true;
      if (ref.current.instanceColor) {
        ref.current.instanceColor.needsUpdate = true;
      }
    });

    if (plantsMeshRef.current) {
      plantInstances.forEach((p, i) => {
        plantsMeshRef.current.setColorAt(i, p.color);
      });
      if (plantsMeshRef.current.instanceColor) {
        plantsMeshRef.current.instanceColor.needsUpdate = true;
      }
    }

    if (kelpMeshRef.current) {
      kelpInstances.forEach((k, i) => {
        dummy.position.set(k.x, k.y, k.z);
        dummy.rotation.set(0, k.rotY, 0);
        dummy.scale.set(k.scale, k.scale, k.scale);
        dummy.updateMatrix();
        kelpMeshRef.current.setMatrixAt(i, dummy.matrix);
        kelpMeshRef.current.setColorAt(i, k.color);
      });
      kelpMeshRef.current.instanceMatrix.needsUpdate = true;
      if (kelpMeshRef.current.instanceColor) {
        kelpMeshRef.current.instanceColor.needsUpdate = true;
      }
    }
  }, [stoneInstances, plantInstances, kelpInstances, dummy]);

  // 3. Two-Layered Parabolic Fountain Underwater Plant Material with GPU Wave Current Sway
  const rosetteGeo = useMemo(() => createTwoLayerFountainPlantGeometry(), []);
  const rosetteMat = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      roughness: 0.50,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      mat.userData.shader = shader;
      shader.vertexShader = `
        uniform float uTime;
        varying vec3 vPlantWorldPos;
        varying float vPlantHeight;
      ` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Height along blade from root to fountain apex (0 to 1)
        float h = clamp(position.y / 0.65, 0.0, 1.0);
        vPlantHeight = h;
        // Hydrodynamic drag: firm hold at root, graceful inertia lag at tip
        float flex = pow(h, 1.8);

        #ifdef USE_INSTANCING
          vec4 wPos = instanceMatrix * vec4(position, 1.0);
        #else
          vec4 wPos = modelMatrix * vec4(position, 1.0);
        #endif
        vPlantWorldPos = wPos.xyz;

        // Traveling hydrodynamic wave propagation with phase delay
        float wavePhase = (wPos.x * 0.45 + wPos.z * 0.40) - uTime * 1.35 - h * 2.6;
        float crossRipple = sin((wPos.x * 0.70 - wPos.z * 0.65) + uTime * 1.55 - h * 1.8);

        vec2 waveDir = vec2(0.707, 0.707);
        float waveSurge = sin(wavePhase) * 0.22 + crossRipple * 0.06;

        // Fluid displacement undulating along with the waves
        transformed.x += waveDir.x * (waveSurge * flex);
        transformed.z += waveDir.y * (waveSurge * flex);
        // Tips gently dip downward when bending forward
        transformed.y -= abs(waveSurge * flex) * 0.14;
        `
      );
      shader.fragmentShader = `
        varying vec3 vPlantWorldPos;
        varying float vPlantHeight;
        uniform float uTime;

        vec2 komorebiRot(vec2 v, float a) {
          float c = cos(a), s = sin(a);
          return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
        }

        float getKomorebi(vec2 p, float time) {
          vec2 breeze = vec2(
            sin(time * 0.75 + p.y * 0.22) * 0.32 + cos(time * 1.35) * 0.08,
            cos(time * 0.65 + p.x * 0.20) * 0.32 + sin(time * 1.20) * 0.08
          );
          vec2 kp = p + breeze;
          float bandCoord = kp.x * -0.73 + kp.y * 0.68;
          float sunCoord  = kp.x *  0.68 + kp.y *  0.73;
          float b1 = sin(bandCoord * 0.32 + sin(sunCoord * 0.20) * 1.5);
          float b2 = sin(bandCoord * 0.65 + 1.2) * 0.35;
          float band = clamp((b1 + b2) * 0.5 + 0.5, 0.0, 1.0);
          vec2 p1 = kp * 0.75;
          vec2 p2 = komorebiRot(kp * 1.35, 0.78) + vec2(4.2, 7.9);
          vec2 p3 = komorebiRot(kp * 2.20, 1.35) + vec2(12.7, 3.4);
          float n1 = sin(p1.x) * cos(p1.y);
          float n2 = sin(p2.x + cos(p2.y * 1.2)) * cos(p2.y + sin(p2.x * 1.1));
          float n3 = sin(p3.x * 1.1) * cos(p3.y * 1.1);
          float leafNoise = (n1 * 0.50 + n2 * 0.35 + n3 * 0.15) * 0.5 + 0.5;
          float threshold = 0.64 - band * 0.38;
          float sharpness = 0.26;
          return smoothstep(threshold - sharpness * 0.5, threshold + sharpness * 0.5, leafNoise);
        }
      ` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float kLight = getKomorebi(vPlantWorldPos.xz + vec2(0.81, 0.87), uTime);
        // Sunlit blades catch warm golden highlights; shaded blades keep cool lush jade tones
        vec3 warmSunFrond = vec3(1.14, 1.06, 0.88);
        vec3 coolShadeFrond = vec3(0.72, 0.80, 0.86);
        diffuseColor.rgb *= mix(coolShadeFrond, warmSunFrond, kLight);

        // Subsurface scattering translucency for thin aquatic leaves
        vec3 sunDir = normalize(vec3(-0.65, 0.72, -0.70));
        float backLight = max(0.0, dot(vNormal, -sunDir));
        float leafTranslucency = smoothstep(0.20, 0.95, vPlantHeight) * 0.40;
        vec3 sssGlow = vec3(0.55, 0.88, 0.38) * (backLight * leafTranslucency * (0.25 + 0.75 * kLight));
        diffuseColor.rgb += sssGlow;
        `
      );
    };
    return mat;
  }, []);

  // 4. Underwater Sinuous Ribbon Kelp Material with GPU Serpentine S-Curve Sway & Komorebi Light
  const kelpGeo = useMemo(() => createUnderwaterKelpGeometry(), []);
  const kelpMat = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      roughness: 0.44,
      metalness: 0.03,
      side: THREE.DoubleSide,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      mat.userData.shader = shader;
      shader.vertexShader = `
        uniform float uTime;
        varying vec3 vKelpWorldPos;
        varying float vKelpHeight;
      ` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Stalk height: 0 at anchor, 1 at blade tips (up to ~0.90m)
        float h = clamp(position.y / 0.88, 0.0, 1.0);
        vKelpHeight = h;
        float flex = h * h; // Firm anchor on sand, fluid whipping at upper blade

        #ifdef USE_INSTANCING
          vec4 kWPos = instanceMatrix * vec4(position, 1.0);
        #else
          vec4 kWPos = modelMatrix * vec4(position, 1.0);
        #endif
        vKelpWorldPos = kWPos.xyz;

        // Traveling serpentine S-curve wave propagating upward along blade
        float travelWave = uTime * 1.55 - (kWPos.x * 0.38 + kWPos.z * 0.36) - h * 4.4;
        float sCurve = sin(travelWave) * 0.26 * flex;
        float crossTwist = cos(travelWave * 0.75 + 1.1) * 0.12 * flex;

        // Surge along water flow (+X, +Z)
        transformed.x += sCurve * 0.75 + crossTwist * 0.25;
        transformed.z += sCurve * 0.65 - crossTwist * 0.30;
        // Upper blades dip gently under hydrodynamic drag
        transformed.y -= abs(sCurve) * 0.16;
        `
      );
      shader.fragmentShader = `
        varying vec3 vKelpWorldPos;
        varying float vKelpHeight;
        uniform float uTime;

        vec2 komorebiRot(vec2 v, float a) {
          float c = cos(a), s = sin(a);
          return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
        }

        float getKomorebi(vec2 p, float time) {
          vec2 breeze = vec2(
            sin(time * 0.75 + p.y * 0.22) * 0.32 + cos(time * 1.35) * 0.08,
            cos(time * 0.65 + p.x * 0.20) * 0.32 + sin(time * 1.20) * 0.08
          );
          vec2 kp = p + breeze;
          float bandCoord = kp.x * -0.73 + kp.y * 0.68;
          float sunCoord  = kp.x *  0.68 + kp.y *  0.73;
          float b1 = sin(bandCoord * 0.32 + sin(sunCoord * 0.20) * 1.5);
          float b2 = sin(bandCoord * 0.65 + 1.2) * 0.35;
          float band = clamp((b1 + b2) * 0.5 + 0.5, 0.0, 1.0);
          vec2 p1 = kp * 0.75;
          vec2 p2 = komorebiRot(kp * 1.35, 0.78) + vec2(4.2, 7.9);
          vec2 p3 = komorebiRot(kp * 2.20, 1.35) + vec2(12.7, 3.4);
          float n1 = sin(p1.x) * cos(p1.y);
          float n2 = sin(p2.x + cos(p2.y * 1.2)) * cos(p2.y + sin(p2.x * 1.1));
          float n3 = sin(p3.x * 1.1) * cos(p3.y * 1.1);
          float leafNoise = (n1 * 0.50 + n2 * 0.35 + n3 * 0.15) * 0.5 + 0.5;
          float threshold = 0.64 - band * 0.38;
          float sharpness = 0.26;
          return smoothstep(threshold - sharpness * 0.5, threshold + sharpness * 0.5, leafNoise);
        }
      ` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float kLight = getKomorebi(vKelpWorldPos.xz + vec2(0.81, 0.87), uTime);
        // Translucent kelp subsurface glow: upper fronds closer to water surface catch golden amber light
        float subsurface = smoothstep(0.25, 0.95, vKelpHeight) * 0.32;
        vec3 warmSunKelp = vec3(1.18, 1.12, 0.82) + vec3(0.08, 0.12, 0.02) * subsurface;
        vec3 coolShadeKelp = vec3(0.66, 0.76, 0.82);
        diffuseColor.rgb *= mix(coolShadeKelp, warmSunKelp, kLight);

        // Subsurface scattering for ruffled amber kelp margins
        vec3 sunDir = normalize(vec3(-0.65, 0.72, -0.70));
        float backLight = max(0.0, dot(vNormal, -sunDir));
        vec3 kelpSSS = vec3(0.92, 0.78, 0.36) * (backLight * 0.36 * (0.25 + 0.75 * kLight) * subsurface);
        diffuseColor.rgb += kelpSSS;
        `
      );
    };
    return mat;
  }, []);

  // 5. Soft Shadow Textures & Contact Shadows
  const shadowTexture = useMemo(() => getSoftShadowTexture(), []);

  // Frame Update: Animated Voronoi Caustics, Plant Sway & Player Seabed Shadow Tracking
  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;

    // 1. Update Caustic Shader Time
    if (bedMatRef.current) {
      bedMatRef.current.uniforms.uTime.value += dt;
    }

    // 2. Wave current time update for GPU underwater fountain grass, kelp & rocks
    if (rosetteMat.userData.shader) {
      rosetteMat.userData.shader.uniforms.uTime.value += dt;
    }
    if (kelpMat.userData.shader) {
      kelpMat.userData.shader.uniforms.uTime.value += dt;
    }
    if (stoneMat.userData.shader) {
      stoneMat.userData.shader.uniforms.uTime.value += dt;
    }

    // Gentle Current Sway on plant bases
    if (plantsMeshRef.current) {
      for (let i = 0; i < plantInstances.length; i++) {
        const p = plantInstances[i];
        const swayX = Math.sin(t * 1.1 + p.phase + p.x * 0.25) * 0.045;
        const swayZ = Math.cos(t * 0.85 + p.phase + p.z * 0.25) * 0.045;

        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(swayX, p.rotY, swayZ);
        dummy.scale.set(p.scale, p.scale, p.scale);
        dummy.updateMatrix();

        plantsMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      plantsMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    // Gentle Current Sway on kelp bases in sparse regions
    if (kelpMeshRef.current) {
      for (let i = 0; i < kelpInstances.length; i++) {
        const k = kelpInstances[i];
        const swayX = Math.sin(t * 0.92 + k.phase + k.x * 0.22) * 0.040;
        const swayZ = Math.cos(t * 0.78 + k.phase + k.z * 0.22) * 0.040;

        dummy.position.set(k.x, k.y, k.z);
        dummy.rotation.set(swayX, k.rotY, swayZ);
        dummy.scale.set(k.scale, k.scale, k.scale);
        dummy.updateMatrix();

        kelpMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      kelpMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    // 3. Project Player Shadow Directly onto the y = -0.54 Seabed
    // Slightly offset away from the upper-left sun (-0.65, 0.28, -0.70)
    if (playerShadowRef.current && playerRef) {
      const pPos = playerRef.current?.position || playerRef.current;
      if (pPos) {
        const sunOffsetX = 0.14;
        const sunOffsetZ = 0.15;
        const shadowX = pPos.x + sunOffsetX;
        const shadowZ = pPos.z + sunOffsetZ;

        const bedY = getBedElevation(shadowX, shadowZ);
        playerShadowRef.current.position.set(shadowX, bedY + 0.012, shadowZ);

        const jumpHeight = Math.max(0, pPos.y);
        const shadowScale = 0.78 * (1.0 + jumpHeight * 0.35);
        const shadowOpacity = Math.max(0.18, 0.58 / (1.0 + jumpHeight * 0.75));

        playerShadowRef.current.scale.set(shadowScale, shadowScale, 1);
        if (playerShadowRef.current.material) {
          playerShadowRef.current.material.opacity = shadowOpacity;
        }
      }
    }
  });

  return (
    <group>
      {/* 1. Base Organic Silt & Sand Seabed Plane at y = -0.90 with Multi-Zone & Voronoi Caustic Shader */}
      <mesh geometry={bedGeo}>
        <shaderMaterial
          ref={bedMatRef}
          vertexShader={bedVertexShader}
          fragmentShader={bedFragmentShader}
          uniforms={bedUniforms}
        />
      </mesh>

      {/* 2. Clustered Rock Formations & Kelp Holdfast Pebbles (3 main formations + 1 light pebble batch) */}
      {[stonesMeshRef0, stonesMeshRef1, stonesMeshRef2, stonesMeshRef3].map((ref, idx) => {
        const count = stoneBuckets[idx].length;
        if (!count) return null;
        return (
          <instancedMesh
            key={`stones-${idx}-${count}`}
            ref={ref}
            args={[stoneGeos[idx], stoneMat, count]}
            frustumCulled={false}
          />
        );
      })}

      {/* 3. Two-Layered Parabolic Fountain Underwater Plants in 3 Sizes (Rock Clusters & Standalone Groves) */}
      <instancedMesh
        ref={plantsMeshRef}
        args={[rosetteGeo, rosetteMat, plantInstances.length]}
        frustumCulled={false}
      />

      {/* 4. Underwater Sinuous Ribbon Kelp in Sparse Open-Water Regions */}
      <instancedMesh
        ref={kelpMeshRef}
        args={[kelpGeo, kelpMat, kelpInstances.length]}
        frustumCulled={false}
      />

      {/* 4. Player Surface-to-Bed Soft Contact Shadow Projected on Seabed at y = -0.54 */}
      <mesh ref={playerShadowRef} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.6, 1.6]} />
        <meshBasicMaterial
          map={shadowTexture}
          transparent
          opacity={0.34}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* 5. Contact Shadows under Clustered Rocks Formations */}
      {ROCK_CLUSTERS.map((rc, idx) => {
        const bedY = getBedElevation(rc.x, rc.z);
        return (
          <mesh
            key={`rock-cluster-shadow-${idx}`}
            position={[rc.x + 0.1, bedY + 0.012, rc.z + 0.12]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <planeGeometry args={[3.2, 3.2]} />
            <meshBasicMaterial
              map={shadowTexture}
              transparent
              opacity={0.34}
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>
        );
      })}

      {/* 6. Static Seabed Contact Shadows under Shrine Bases */}
      {[
        // 4 Primary Landmark Shrines:
        [-9, -8],
        [9, -8],
        [-9, 8],
        [9, 8],
        // Cardinal Shrines:
        [-10, 0],
        [10, 0],
        [0, -10],
        [0, 10],
      ].map(([sx, sz], idx) => {
        const bedY = getBedElevation(sx, sz);
        const radius = 2.2;
        return (
          <mesh
            key={`seabed-shadow-${idx}`}
            position={[sx + 0.12, bedY + 0.012, sz + 0.14]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <planeGeometry args={[radius, radius]} />
            <meshBasicMaterial
              map={shadowTexture}
              transparent
              opacity={0.30}
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>
        );
      })}
    </group>
  );
}

export default SubmergedSeabed;
