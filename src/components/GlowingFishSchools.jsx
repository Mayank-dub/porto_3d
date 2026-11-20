import React, { useMemo, useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Riverbed elevation sampler to anchor seabed glow spots
function getBedElevation(x, z) {
  const u1 = Math.sin(x * 0.22) * Math.cos(z * 0.24) * 0.038;
  const u2 = Math.sin((x + z) * 0.42) * 0.022;
  const u3 = Math.cos((x - z) * 0.35) * 0.015;
  return -0.90 + (u1 + u2 + u3);
}

// -------------------------------------------------------------
// 1. Realistic Hydrodynamic Streamline Fish Anatomy Geometry
// Features: Plump fat belly with keel, strict 3:6 tail fin to body ratio,
// bilobed forked tail fan, scalloped arched dorsal fin, cambered paddle pectoral fins,
// pelvic/anal fins, and smoothly nested eyes.
// -------------------------------------------------------------
function createSmoothFishBody() {
  const rings = 22;
  const segments = 18;
  const vertices = [];
  const colors = [];

  // Body length = 0.080 - (-0.140) = 0.220m (6 units in 3:6 ratio)
  const getProfile = (s) => {
    const z = 0.080 - s * 0.220;

    let w;
    if (s < 0.16) {
      w = 0.010 + (s / 0.16) * 0.030;
    } else if (s < 0.55) {
      // Plump, fat lateral belly girth
      const t = (s - 0.16) / 0.39;
      w = 0.040 + Math.sin(t * Math.PI) * 0.016;
    } else {
      // Taper down to slender tail wrist
      const t = (s - 0.55) / 0.45;
      w = 0.042 * (1.0 - Math.pow(t, 1.2) * 0.85);
    }

    let hTop, hBottom;
    if (s < 0.20) {
      const t = s / 0.20;
      hTop = 0.008 + t * 0.024;
      hBottom = 0.008 + t * 0.026;
    } else if (s < 0.60) {
      // Plump, fat rounded drop belly (deepened ventral droop)
      const t = (s - 0.20) / 0.40;
      hTop = 0.032 + Math.sin(t * Math.PI * 0.85) * 0.009;
      hBottom = 0.034 + Math.sin(t * Math.PI) * 0.045;
    } else {
      const t = (s - 0.60) / 0.40;
      hTop = 0.034 * (1.0 - t * 0.65);
      hBottom = 0.045 * (1.0 - t * 0.72);
    }

    const yCenter = (hTop - hBottom) * 0.34;
    return { z, w, hTop, hBottom, yCenter };
  };

  const getPoint = (p, a) => {
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    // Plump pear-shaped transverse cross-section: lower belly expands laterally
    const bellyBulge = sinA < 0 ? (1.0 + Math.abs(sinA) * 0.24) : 1.0;
    const x = cosA * p.w * 0.88 * bellyBulge;
    const yRad = sinA >= 0 ? p.hTop : p.hBottom;
    const y = sinA * yRad + p.yCenter;
    return [x, y, p.z];
  };

  const pushTri = (vA, vB, vC) => {
    vertices.push(...vA, ...vB, ...vC);
    [vA, vB, vC].forEach((v) => {
      const isBelly = v[1] < -0.014;
      const factor = isBelly ? 0.85 : 1.0;
      colors.push(factor, factor * 1.02, factor * 1.06);
    });
  };

  for (let r = 0; r < rings - 1; r++) {
    const s0 = r / (rings - 1);
    const s1 = (r + 1) / (rings - 1);
    const p0 = getProfile(s0);
    const p1 = getProfile(s1);

    for (let j = 0; j < segments; j++) {
      const a0 = (j / segments) * Math.PI * 2;
      const a1 = ((j + 1) / segments) * Math.PI * 2;

      const pt00 = getPoint(p0, a0);
      const pt01 = getPoint(p0, a1);
      const pt10 = getPoint(p1, a0);
      const pt11 = getPoint(p1, a1);

      pushTri(pt00, pt10, pt11);
      pushTri(pt00, pt11, pt01);
    }
  }

  // Soft rounded snout closure at mouth (+0.082m)
  const snoutCenter = [0.0, -0.002, 0.082];
  const pMouth = getProfile(0);
  for (let j = 0; j < segments; j++) {
    const a0 = (j / segments) * Math.PI * 2;
    const a1 = ((j + 1) / segments) * Math.PI * 2;
    pushTri(snoutCenter, getPoint(pMouth, a1), getPoint(pMouth, a0));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function createSmoothCaudalFin() {
  const vertices = [];
  const colors = [];
  const rays = 14;
  const spans = 7;

  // Tail fin length = 0.110m (exactly 3 units compared to 6 units body length = 3:6 ratio)
  // Base at z = -0.138m, trailing edge at z = -0.248m to -0.260m
  for (let sp = 0; sp < spans; sp++) {
    const t0 = sp / spans;
    const t1 = (sp + 1) / spans;

    for (let r = 0; r < rays; r++) {
      const u0 = r / (rays - 1);
      const u1 = (r + 1) / (rays - 1);

      const getFinPoint = (t, u) => {
        const lobeReach = 1.0 + Math.pow(Math.abs(u - 0.5) * 2.0, 1.35) * 0.18;
        const z = -0.138 - t * 0.110 * lobeReach;
        const flare = 0.016 + Math.pow(t, 1.15) * 0.148;
        const y = (u - 0.5) * flare;
        const x = Math.sin((u - 0.5) * Math.PI) * 0.0035 * Math.sin(t * Math.PI);
        return [x, y, z];
      };

      const p00 = getFinPoint(t0, u0);
      const p01 = getFinPoint(t0, u1);
      const p10 = getFinPoint(t1, u0);
      const p11 = getFinPoint(t1, u1);

      const pushTri = (vA, vB, vC) => {
        vertices.push(...vA, ...vB, ...vC);
        [vA, vB, vC].forEach((v) => {
          const distToTip = (-v[2] - 0.138) / 0.115;
          const factor = 0.95 + Math.pow(Math.max(0, distToTip), 1.4) * 0.60;
          colors.push(factor, factor, factor * 1.05);
        });
      };

      // Double-sided caudal fan
      pushTri(p00, p10, p11);
      pushTri(p00, p11, p01);
      pushTri(p00, p11, p10);
      pushTri(p00, p01, p11);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function createSmoothDorsalFin() {
  const vertices = [];
  const colors = [];
  const spans = 12;

  for (let s = 0; s < spans; s++) {
    const t0 = s / spans;
    const t1 = (s + 1) / spans;

    const z0 = 0.038 - t0 * 0.115;
    const z1 = 0.038 - t1 * 0.115;

    const baseY0 = 0.032 - Math.pow(t0, 1.4) * 0.012;
    const baseY1 = 0.032 - Math.pow(t1, 1.4) * 0.012;

    const h0 = Math.sin(t0 * Math.PI * 0.82 + 0.18) * 0.046;
    const h1 = Math.sin(t1 * Math.PI * 0.82 + 0.18) * 0.046;

    const p0_base = [0.0, baseY0, z0];
    const p0_tip  = [0.0008, baseY0 + h0, z0 - 0.012];
    const p1_base = [0.0, baseY1, z1];
    const p1_tip  = [-0.0008, baseY1 + h1, z1 - 0.012];

    const pushTri = (vA, vB, vC) => {
      vertices.push(...vA, ...vB, ...vC);
      [vA, vB, vC].forEach((v) => {
        const factor = v[1] > 0.050 ? 1.42 : 0.98;
        colors.push(factor, factor, factor * 1.05);
      });
    };

    pushTri(p0_base, p0_tip, p1_tip);
    pushTri(p0_base, p1_tip, p1_base);
    pushTri(p0_base, p1_tip, p0_tip);
    pushTri(p0_base, p1_base, p1_tip);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function createSmoothPectoralFins() {
  const vertices = [];
  const colors = [];

  [-1, 1].forEach((side) => {
    const rays = 8;
    const spans = 5;

    for (let sp = 0; sp < spans; sp++) {
      const t0 = sp / spans;
      const t1 = (sp + 1) / spans;

      for (let r = 0; r < rays; r++) {
        const u0 = r / (rays - 1);
        const u1 = (r + 1) / (rays - 1);

        const getPoint = (t, u) => {
          const baseX = side * 0.035;
          const baseY = -0.010;
          const baseZ = 0.042;

          const reach = Math.pow(t, 1.1) * 0.080;
          const x = baseX + side * (reach * Math.cos(u * 0.65 - 0.18) + u * 0.012);
          const z = baseZ - reach * Math.sin(0.85 + u * 0.5) - t * 0.040;
          const y = baseY - Math.pow(t, 1.3) * 0.016 - Math.sin(u * Math.PI) * 0.005;

          return [x, y, z];
        };

        const p00 = getPoint(t0, u0);
        const p01 = getPoint(t0, u1);
        const p10 = getPoint(t1, u0);
        const p11 = getPoint(t1, u1);

        const pushTri = (vA, vB, vC) => {
          vertices.push(...vA, ...vB, ...vC);
          [vA, vB, vC].forEach((v) => {
            const factor = Math.abs(v[0]) > 0.075 ? 1.40 : 0.98;
            colors.push(factor, factor, factor * 1.05);
          });
        };

        pushTri(p00, p10, p11);
        pushTri(p00, p11, p01);
        pushTri(p00, p11, p10);
        pushTri(p00, p01, p11);
      }
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function createSmoothPelvicAndAnalFins() {
  const vertices = [];
  const colors = [];

  // 1. Paired Pelvic Fins under fat belly flanks
  [-1, 1].forEach((side) => {
    const spans = 4;
    for (let s = 0; s < spans; s++) {
      const t0 = s / spans;
      const t1 = (s + 1) / spans;

      const p0_base = [side * 0.026, -0.055 - t0 * 0.006, -0.015 - t0 * 0.025];
      const p1_base = [side * 0.026, -0.055 - t1 * 0.006, -0.015 - t1 * 0.025];
      const p0_tip  = [side * (0.028 + t0 * 0.034), -0.060 - t0 * 0.032, -0.020 - t0 * 0.035];
      const p1_tip  = [side * (0.028 + t1 * 0.034), -0.060 - t1 * 0.032, -0.020 - t1 * 0.035];

      const pushTri = (vA, vB, vC) => {
        vertices.push(...vA, ...vB, ...vC);
        [vA, vB, vC].forEach(() => colors.push(1.15, 1.15, 1.20));
      };

      pushTri(p0_base, p0_tip, p1_tip);
      pushTri(p0_base, p1_tip, p1_base);
      pushTri(p0_base, p1_tip, p0_tip);
      pushTri(p0_base, p1_base, p1_tip);
    }
  });

  // 2. Ventral Anal Fin along the lower keel toward caudal peduncle
  const analSpans = 6;
  for (let s = 0; s < analSpans; s++) {
    const t0 = s / analSpans;
    const t1 = (s + 1) / analSpans;

    const z0 = -0.070 - t0 * 0.060;
    const z1 = -0.070 - t1 * 0.060;

    const baseY0 = -0.045 + t0 * 0.025;
    const baseY1 = -0.045 + t1 * 0.025;

    const h0 = Math.sin(t0 * Math.PI) * 0.026;
    const h1 = Math.sin(t1 * Math.PI) * 0.026;

    const p0_base = [0.0, baseY0, z0];
    const p1_base = [0.0, baseY1, z1];
    const p0_tip  = [0.0006, baseY0 - h0, z0 - 0.010];
    const p1_tip  = [-0.0006, baseY1 - h1, z1 - 0.010];

    const pushTri = (vA, vB, vC) => {
      vertices.push(...vA, ...vB, ...vC);
      [vA, vB, vC].forEach(() => colors.push(1.12, 1.12, 1.16));
    };

    pushTri(p0_base, p0_tip, p1_tip);
    pushTri(p0_base, p1_tip, p1_base);
    pushTri(p0_base, p1_tip, p0_tip);
    pushTri(p0_base, p1_base, p1_tip);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function createRealisticEyes() {
  const eyeParts = [];
  [-1, 1].forEach((side) => {
    // Sclera cornea dome
    const sclera = new THREE.SphereGeometry(0.013, 12, 10).toNonIndexed();
    delete sclera.attributes.uv;
    sclera.scale(0.55, 0.95, 0.95);
    sclera.translate(side * 0.038, 0.015, 0.052);
    const scleraColors = new Float32Array(sclera.attributes.position.count * 3);
    for (let i = 0; i < scleraColors.length; i += 3) {
      scleraColors[i] = 2.0; scleraColors[i + 1] = 2.0; scleraColors[i + 2] = 2.0;
    }
    sclera.setAttribute('color', new THREE.BufferAttribute(scleraColors, 3));
    eyeParts.push(sclera);

    // Dark Pupil with iris contrast
    const pupil = new THREE.SphereGeometry(0.008, 10, 8).toNonIndexed();
    delete pupil.attributes.uv;
    pupil.scale(0.55, 0.95, 0.95);
    pupil.translate(side * 0.043, 0.015, 0.053);
    const pupilColors = new Float32Array(pupil.attributes.position.count * 3);
    for (let i = 0; i < pupilColors.length; i += 3) {
      pupilColors[i] = 0.05; pupilColors[i + 1] = 0.05; pupilColors[i + 2] = 0.07;
    }
    pupil.setAttribute('color', new THREE.BufferAttribute(pupilColors, 3));
    eyeParts.push(pupil);
  });

  const merged = mergeGeometries(eyeParts, false);
  eyeParts.forEach((p) => p.dispose());
  return merged;
}

function createGhibliFishGeometry() {
  const body = createSmoothFishBody();
  const tail = createSmoothCaudalFin();
  const dorsal = createSmoothDorsalFin();
  const pectorals = createSmoothPectoralFins();
  const pelvicAnal = createSmoothPelvicAndAnalFins();
  const eyes = createRealisticEyes();

  const merged = mergeGeometries([body, tail, dorsal, pectorals, pelvicAnal, eyes], false);
  body.dispose();
  tail.dispose();
  dorsal.dispose();
  pectorals.dispose();
  pelvicAnal.dispose();
  eyes.dispose();
  merged.computeVertexNormals();
  return merged;
}

// -------------------------------------------------------------
// 2. Soft Bioluminescent Radial Glow Texture for Halo & Floor Spot
// -------------------------------------------------------------
let cachedGlowTexture = null;
function getFishGlowTexture() {
  if (cachedGlowTexture) return cachedGlowTexture;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  gradient.addColorStop(0.25, 'rgba(255, 255, 255, 0.65)');
  gradient.addColorStop(0.60, 'rgba(255, 255, 255, 0.18)');
  gradient.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);

  cachedGlowTexture = new THREE.CanvasTexture(canvas);
  cachedGlowTexture.needsUpdate = true;
  return cachedGlowTexture;
}

// -------------------------------------------------------------
// 3. 5 Authentic Studio Ghibli Neonic Colors
// -------------------------------------------------------------
const NEON_PALETTE = [
  new THREE.Color('#00f5ff'), // Neon Aqua-Cyan (ethereal bioluminescent spirit)
  new THREE.Color('#ff2a8d'), // Neon Lotus-Magenta (radiant lotus blossom glow)
  new THREE.Color('#ffd000'), // Neon Sun-Gold (warm golden spirit firefly)
  new THREE.Color('#b066ff'), // Neon Twilight-Violet (mystical dusk lavender)
  new THREE.Color('#00ffaa'), // Neon Jade-Mint (glowing pond dragon scale)
];

// -------------------------------------------------------------
// 4. Size Category Distribution per 9-fish Cycle (Ratio 3: 2: 4)
// Small (3) : Medium (2) : Very Small (4)
// -------------------------------------------------------------
const SIZE_PATTERN = [
  { type: 'small', baseScale: 0.84 },      // index 0 -> Small (~0.21m length)
  { type: 'medium', baseScale: 1.28 },     // index 1 -> Medium (~0.32m length)
  { type: 'verySmall', baseScale: 0.52 },  // index 2 -> Very Small (~0.13m length)
  { type: 'small', baseScale: 0.84 },      // index 3 -> Small
  { type: 'verySmall', baseScale: 0.52 },  // index 4 -> Very Small
  { type: 'medium', baseScale: 1.28 },     // index 5 -> Medium
  { type: 'small', baseScale: 0.84 },      // index 6 -> Small
  { type: 'verySmall', baseScale: 0.52 },  // index 7 -> Very Small
  { type: 'verySmall', baseScale: 0.52 },  // index 8 -> Very Small
];

// -------------------------------------------------------------
// 5. Configuration for Exactly 3 Independent Fish Clouds
// 27 fish in each cloud (81 total)
// In each cloud: 9 Small, 6 Medium, 12 Very Small (Strict Ratio 3 : 2 : 4)
// Calmer, slower swimming speeds for serene Ghibli atmosphere
// -------------------------------------------------------------
const CLOUDS = [
  {
    id: 'twilight-shallows',
    center: [-4.0, 1.8],
    radiusX: 3.8,
    radiusZ: 2.6,
    speed: 0.13, // Slower, calmer glide
    fishCount: 27,
    baseDepth: -0.46,
  },
  {
    id: 'sunlit-meadow',
    center: [3.8, -2.4],
    radiusX: 3.5,
    radiusZ: 2.8,
    speed: 0.15, // Slower, calmer glide
    fishCount: 27,
    baseDepth: -0.42,
  },
  {
    id: 'lotus-sanctuary',
    center: [0.2, -4.6],
    radiusX: 2.8,
    radiusZ: 2.2,
    speed: 0.17, // Slower, calmer glide
    fishCount: 27,
    baseDepth: -0.48,
  },
];

export function GlowingFishSchools() {
  const fishMeshRef = useRef();
  const auraMeshRef = useRef();
  const floorGlowMeshRef = useRef();

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const dummyAura = useMemo(() => new THREE.Object3D(), []);
  const dummyFloor = useMemo(() => new THREE.Object3D(), []);

  // High-Definition Ghibli Fish 3D Geometry
  const fishGeo = useMemo(() => createGhibliFishGeometry(), []);
  const glowTexture = useMemo(() => getFishGlowTexture(), []);

  // High-Definition Material: Crisp eyes, countershaded pearl belly, delicate fin rays & gentle glow
  const fishMat = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.30,
      metalness: 0.04,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      mat.userData.shader = shader;

      // Realistic GPU Vertex-Shader Carangiform Traveling Wave & Fin Flutter
      shader.vertexShader = `
        uniform float uTime;
      ` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Longitudinal spine progression: 0.0 at snout (+0.080m) to 1.0 at tail fin tip (-0.260m)
        float sProg = clamp((0.075 - position.z) / 0.325, 0.0, 1.0);

        // Carangiform / Subcarangiform amplitude envelope:
        // Head stays nearly steady; body flexes with fluid muscular power toward caudal fin
        float spineAmp = pow(sProg, 1.75) * 0.044;

        // Traveling serpentine propulsion wave traveling backward along the fish spine
        float spinalWave = sin(uTime * 6.5 - position.z * 16.0);
        float muscleHarmonic = sin(uTime * 13.0 - position.z * 32.0) * 0.12;
        transformed.x += (spinalWave + muscleHarmonic) * spineAmp;

        // Pectoral fin sculling flutter (vertices on the outer flanks of plump belly near gills)
        if (abs(position.x) > 0.038 && position.z > -0.05 && position.z < 0.06) {
          float finDist = clamp((abs(position.x) - 0.038) / 0.075, 0.0, 1.0);
          float scull = sin(uTime * 9.2 + position.x * 14.0) * 0.010 * finDist;
          transformed.y += scull;
          transformed.z += scull * 0.35;
        }

        // Caudal fin vertical flutter & phase lag
        if (position.z < -0.138) {
          float tailSpan = clamp((-position.z - 0.138) / 0.115, 0.0, 1.0);
          transformed.y += cos(uTime * 6.5 - position.z * 18.0) * 0.007 * tailSpan;
        }
        `
      );

      // Restrict emissive radiance strictly to body and fin highlights (eyes and pupils do not glow)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
          if (vColor.r > 0.15 && vColor.r < 1.7) {
            totalEmissiveRadiance += vColor.rgb * 0.18;
          }
        #endif
        `
      );

      // High-Definition Shader Features:
      // 1. Crisp black pupils
      // 2. Bright white sclera eye domes
      // 3. Pearlescent countershaded underbelly
      // 4. Soft translucent rim illumination
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
          // Deep velvety black pupils (never washed out)
          if (vColor.r < 0.15 && vColor.g < 0.15 && vColor.b < 0.15) {
            gl_FragColor.rgb = vec3(0.04, 0.04, 0.05);
          } else if (vColor.r > 1.7) {
            // Sclera (bright white eye dome)
            gl_FragColor.rgb = vec3(0.98, 0.98, 0.96);
          } else {
            // Fish body, fins & tail:
            // Countershading: underbelly (normal.y < 0) blends into a warm pearlescent cream
            float bellyFactor = smoothstep(0.08, -0.55, normal.y);
            vec3 pearlBelly = mix(vColor.rgb * 0.88, vec3(0.98, 0.95, 0.90), 0.58);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, pearlBelly, bellyFactor * 0.65);

            // Subtle translucent edge rim highlight
            vec3 viewD = normalize(vViewPosition);
            float rim = pow(1.0 - max(dot(normal, -viewD), 0.0), 2.2);
            vec3 softRim = mix(vColor.rgb * 1.10, vec3(1.0, 1.0, 1.0), 0.22);
            gl_FragColor.rgb += softRim * (rim * 0.22);
          }
        #endif
        `
      );
    };
    return mat;
  }, []);

  // Subtler Additive Volumetric Aura Halo Material (opacity 0.08)
  const auraGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.52, 0.52);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  const auraMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: glowTexture,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [glowTexture]
  );

  // Subtler Seabed Neon Glow Floor Reflection Material (opacity 0.04)
  const floorGlowGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.44, 0.44);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  const floorGlowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: glowTexture,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.04,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [glowTexture]
  );

  // Generate All Fish Instances across the 3 Independent Clouds with 3:2:4 Size Ratio
  const fishData = useMemo(() => {
    const list = [];
    CLOUDS.forEach((cloud, cloudIdx) => {
      for (let i = 0; i < cloud.fishCount; i++) {
        // Organic radial and tangential offsets within the cloud formation
        const angle = (i / cloud.fishCount) * Math.PI * 2;
        const rSpread = 0.35 + (i % 5) * 0.22 + Math.sin(i * 2.1) * 0.10;
        const offsetX = Math.cos(angle) * rSpread;
        const offsetZ = Math.sin(angle) * rSpread;
        const offsetY = ((i % 3) - 1) * 0.025;

        // Size Category in ratio Small (3) : Medium (2) : Very Small (4)
        const sizeInfo = SIZE_PATTERN[i % SIZE_PATTERN.length];
        const scaleJitter = ((i % 2) - 0.5) * 0.05;
        const scale = sizeInfo.baseScale + scaleJitter;

        // Distinct color from the 5 Ghibli neonic variants
        const color = NEON_PALETTE[(cloudIdx * 2 + i) % NEON_PALETTE.length];

        list.push({
          cloud,
          cloudIdx,
          sizeType: sizeInfo.type,
          scale,
          offsetX,
          offsetY,
          offsetZ,
          phase: i * 0.75 + cloudIdx * 2.1,
          speedMult: 0.92 + (i % 5) * 0.04,
          color,
        });
      }
    });
    return list;
  }, []);

  // Initialize Instance Colors
  useEffect(() => {
    if (!fishMeshRef.current || !auraMeshRef.current || !floorGlowMeshRef.current) return;

    fishData.forEach((f, i) => {
      fishMeshRef.current.setColorAt(i, f.color);
      auraMeshRef.current.setColorAt(i, f.color);
      floorGlowMeshRef.current.setColorAt(i, f.color);
    });

    if (fishMeshRef.current.instanceColor) fishMeshRef.current.instanceColor.needsUpdate = true;
    if (auraMeshRef.current.instanceColor) auraMeshRef.current.instanceColor.needsUpdate = true;
    if (floorGlowMeshRef.current.instanceColor) floorGlowMeshRef.current.instanceColor.needsUpdate = true;
  }, [fishData]);

  // Frame Update: Slower, Serene Swarm Movement, Gentle Yaw Wiggle & Softened Aura
  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;

    if (fishMat.userData.shader) {
      fishMat.userData.shader.uniforms.uTime.value += dt;
    }

    if (!fishMeshRef.current || !auraMeshRef.current || !floorGlowMeshRef.current) return;

    for (let i = 0; i < fishData.length; i++) {
      const f = fishData[i];
      const c = f.cloud;

      // 1. Independent Cloud Trajectory along organic looping path
      const cAngle = t * c.speed * f.speedMult;
      const cx = c.center[0] + Math.cos(cAngle) * c.radiusX + Math.sin(cAngle * 2.0) * 0.45;
      const cz = c.center[1] + Math.sin(cAngle) * c.radiusZ + Math.cos(cAngle * 2.0) * 0.35;

      // Tangent velocity vector for smooth swimming heading
      const dtStep = 0.06;
      const nextAngle = (t + dtStep) * c.speed * f.speedMult;
      const ncx = c.center[0] + Math.cos(nextAngle) * c.radiusX + Math.sin(nextAngle * 2.0) * 0.45;
      const ncz = c.center[1] + Math.sin(nextAngle) * c.radiusZ + Math.cos(nextAngle * 2.0) * 0.35;
      const vx = ncx - cx;
      const vz = ncz - cz;

      // Previous angle for smooth turn-rate calculation (authentic banking into curves)
      const prevAngle = (t - dtStep) * c.speed * f.speedMult;
      const pcx = c.center[0] + Math.cos(prevAngle) * c.radiusX + Math.sin(prevAngle * 2.0) * 0.45;
      const pcz = c.center[1] + Math.sin(prevAngle) * c.radiusZ + Math.cos(prevAngle * 2.0) * 0.35;
      const prevVx = cx - pcx;
      const prevVz = cz - pcz;

      // Current and previous headings
      const heading = Math.atan2(vx, vz);
      const prevHeading = Math.atan2(prevVx, prevVz);

      let turnRate = heading - prevHeading;
      while (turnRate > Math.PI) turnRate -= Math.PI * 2;
      while (turnRate < -Math.PI) turnRate += Math.PI * 2;

      // Realistic inward banking roll proportional to turn curvature
      const bankRoll = -turnRate * 16.0 + Math.sin(t * 2.2 + f.phase) * 0.035;

      // Vertical pitch angle following gentle ascent/descent
      const vy = Math.cos(t * 1.1 + f.phase) * 0.016 * 1.1;
      const speedHoriz = Math.hypot(vx, vz) || 0.001;
      const pitchAngle = Math.atan2(-vy * dtStep, speedHoriz * 0.40);

      // Subtle natural head glance (GPU vertex shader handles the full organic spinal wave)
      const headGlance = Math.sin(t * 6.5 + f.phase) * 0.025;

      // 2. Position within the cloud
      const posX = cx + f.offsetX;
      const posZ = cz + f.offsetZ;
      const posY = c.baseDepth + f.offsetY + Math.sin(t * 1.1 + f.phase) * 0.016;

      // Update 3D Hydrodynamic Fish Body with 3D orientation (pitch, heading + glance, bank roll)
      dummy.position.set(posX, posY, posZ);
      dummy.rotation.set(pitchAngle, heading + headGlance, bankRoll);
      dummy.scale.set(f.scale, f.scale, f.scale);
      dummy.updateMatrix();
      fishMeshRef.current.setMatrixAt(i, dummy.matrix);

      // Update Volumetric Additive Aura Halo around the fish (scaled to body size)
      const auraPulse = (0.85 + Math.sin(t * 2.0 + f.phase) * 0.08) * f.scale;
      dummyAura.position.set(posX, posY, posZ);
      dummyAura.rotation.set(0, heading, 0);
      dummyAura.scale.set(auraPulse, auraPulse, auraPulse);
      dummyAura.updateMatrix();
      auraMeshRef.current.setMatrixAt(i, dummyAura.matrix);

      // Update Subtle Neonic Floor Glow Spot on Riverbed (scaled to body size)
      const bedY = getBedElevation(posX, posZ);
      const floorPulse = (0.85 + Math.sin(t * 1.8 + f.phase) * 0.06) * f.scale;
      dummyFloor.position.set(posX, bedY + 0.016, posZ);
      dummyFloor.rotation.set(0, 0, 0);
      dummyFloor.scale.set(floorPulse, floorPulse, floorPulse);
      dummyFloor.updateMatrix();
      floorGlowMeshRef.current.setMatrixAt(i, dummyFloor.matrix);
    }

    fishMeshRef.current.instanceMatrix.needsUpdate = true;
    auraMeshRef.current.instanceMatrix.needsUpdate = true;
    floorGlowMeshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      {/* 1. High-Definition Neonic Fish Bodies InstancedMesh (81 fish across 3 clouds) */}
      <instancedMesh
        ref={fishMeshRef}
        args={[fishGeo, fishMat, fishData.length]}
        frustumCulled={false}
      />

      {/* 2. Softened Bioluminescent Additive Halo Cloud in Water */}
      <instancedMesh
        ref={auraMeshRef}
        args={[auraGeo, auraMat, fishData.length]}
        frustumCulled={false}
      />

      {/* 3. Subtle Neonic Colored Glow Cast on Riverbed Floor */}
      <instancedMesh
        ref={floorGlowMeshRef}
        args={[floorGlowGeo, floorGlowMat, fishData.length]}
        frustumCulled={false}
      />
    </group>
  );
}

export default GlowingFishSchools;
