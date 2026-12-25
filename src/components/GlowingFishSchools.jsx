import React, { useMemo, useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Riverbed elevation sampler to anchor seabed shadow/glow spots
function getBedElevation(x, z) {
  const u1 = Math.sin(x * 0.22) * Math.cos(z * 0.24) * 0.038;
  const u2 = Math.sin((x + z) * 0.42) * 0.022;
  const u3 = Math.cos((x - z) * 0.35) * 0.015;
  return -0.90 + (u1 + u2 + u3);
}

// All submerged rocks and shrines with accurate clearance radii (no X-pillar obstacles!)
// Guarantees no Koi path ever intersects or clips any real boulder or shrine.
const KOI_OBSTACLES = [
  // 7 Zigzag Rock Clusters (synced 1:1 with SubmergedSeabed.jsx)
  { x: -11.4, z: -2.4, r: 1.55 },
  { x: -7.2,  z:  3.2, r: 1.50 },
  { x: -3.2,  z: -6.8, r: 1.55 },
  { x:  0.6,  z:  5.4, r: 1.48 },
  { x:  4.2,  z: -5.8, r: 1.52 },
  { x:  7.8,  z:  3.4, r: 1.48 },
  { x: 11.8,  z: -2.0, r: 1.45 },
  // 4 Primary Rōmon Gate Shrines (wider left/right stone plinth footprint)
  { x: -9.0, z: -8.0, r: 1.55 },
  { x: 9.0, z: -8.0, r: 1.55 },
  { x: -9.0, z: 8.0, r: 1.55 },
  { x: 9.0, z: 8.0, r: 1.55 },
];

function lerpAngle(start, end, alpha) {
  let diff = (end - start) % (Math.PI * 2);
  if (diff < -Math.PI) diff += Math.PI * 2;
  if (diff > Math.PI) diff -= Math.PI * 2;
  return start + diff * alpha;
}

function tagColors(count, r, g, b) {
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = r;
    arr[i * 3 + 1] = g;
    arr[i * 3 + 2] = b;
  }
  return arr;
}

// ============================================================================
// 1. Sleek Elongated Realistic Japanese Koi (Nishikigoi) 3D Anatomy
//    - Elongated hydrodynamic snout & anterior torso (z: +0.155 to -0.150)
//    - Flowing silk pectoral fins, sweeping forked butterfly caudal tail
//    - Twin delicate curved barbels (whiskers) at mouth corners
// ============================================================================
function createKoiBody() {
  const rings = 26;
  const segments = 20;
  const vertices = [];
  const colors = [];

  // Streamlined teardrop / torpedo length: snout z = +0.160 -> peduncle z = -0.155 (0.315m)
  const getProfile = (s) => {
    const z = 0.160 - s * 0.315;

    // Classic aerodynamic teardrop/torpedo envelope:
    // Smoothly rounded nose peaking around s = 0.28, then tapering cleanly to a sleek narrow tail wrist
    const nose = Math.pow(Math.min(1.0, s / 0.28), 0.52);
    const tail = s <= 0.28 ? 1.0 : Math.pow(Math.max(0.0, 1.0 - (s - 0.28) / 0.72), 1.18);
    const env = nose * (0.18 + 0.82 * tail);

    const w = 0.008 + env * 0.045;       // Max half-width ~0.053 (sleek torpedo)
    const hTop = 0.007 + env * 0.029;    // Smooth dorsal teardrop arch
    const hBottom = 0.007 + env * 0.032; // Smooth ventral keel

    const yCenter = (hTop - hBottom) * 0.22;
    return { z, w, hTop, hBottom, yCenter };
  };

  const getPoint = (p, a) => {
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const broadBack = sinA > 0 ? 1.0 + sinA * 0.06 : 1.0 + Math.abs(sinA) * 0.10;
    const x = cosA * p.w * broadBack;
    const yRad = sinA >= 0 ? p.hTop : p.hBottom;
    const y = sinA * yRad + p.yCenter;
    return [x, y, p.z];
  };

  const pushTri = (vA, vB, vC) => {
    vertices.push(...vA, ...vB, ...vC);
    for (let k = 0; k < 3; k++) colors.push(1.0, 1.0, 1.0);
  };

  for (let r = 0; r < rings - 1; r++) {
    const p0 = getProfile(r / (rings - 1));
    const p1 = getProfile((r + 1) / (rings - 1));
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

  // Smooth elongated carp snout tip
  const snoutCenter = [0.0, 0.0, 0.160];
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

// Twin signature Koi sensory barbels (whiskers) sweeping back from elongated mouth corners
function createKoiBarbels() {
  const parts = [];
  [-1, 1].forEach((side) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.011, -0.006, 0.148),
      new THREE.Vector3(side * 0.028, -0.010, 0.136),
      new THREE.Vector3(side * 0.042, -0.014, 0.114),
    ]);
    const tube = new THREE.TubeGeometry(curve, 6, 0.0028, 5, false).toNonIndexed();
    delete tube.attributes.uv;
    tube.setAttribute('color', new THREE.BufferAttribute(tagColors(tube.attributes.position.count, 1.0, 1.0, 1.35), 3));
    parts.push(tube);
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

// Wide flowing silk butterfly-Koi caudal tail fin
function createKoiTailFin() {
  const vertices = [];
  const colors = [];
  const rays = 14;
  const spans = 8;

  for (let sp = 0; sp < spans; sp++) {
    const t0 = sp / spans;
    const t1 = (sp + 1) / spans;

    for (let r = 0; r < rays; r++) {
      const u0 = r / (rays - 1);
      const u1 = (r + 1) / (rays - 1);

      const getFinPt = (t, u) => {
        const edge = Math.abs(u - 0.5) * 2.0;
        const lobeLen = 0.85 + Math.sin(edge * Math.PI * 0.88) * 0.28;
        const z = -0.152 - t * 0.095 * lobeLen;
        const flare = 0.015 + Math.pow(t, 1.05) * 0.125;
        const y = (u - 0.5) * flare;
        const wave = Math.sin((u - 0.5) * Math.PI) * 0.005 * Math.sin(t * Math.PI);
        return [wave, y, z];
      };

      const p00 = getFinPt(t0, u0);
      const p01 = getFinPt(t0, u1);
      const p10 = getFinPt(t1, u0);
      const p11 = getFinPt(t1, u1);

      const pushTri = (vA, vB, vC) => {
        vertices.push(...vA, ...vB, ...vC);
        [vA, vB, vC].forEach((v) => {
          const tip = Math.min(1, (-v[2] - 0.146) / 0.132);
          colors.push(0.95, 0.95, 1.28 + tip * 0.28);
        });
      };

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

// Long graceful dorsal crest
function createKoiDorsalFin() {
  const vertices = [];
  const colors = [];
  const spans = 12;

  for (let s = 0; s < spans; s++) {
    const t0 = s / spans;
    const t1 = (s + 1) / spans;

    const z0 = 0.056 - t0 * 0.145;
    const z1 = 0.056 - t1 * 0.145;

    const baseY0 = 0.036 - Math.pow(t0, 1.35) * 0.014;
    const baseY1 = 0.036 - Math.pow(t1, 1.35) * 0.014;

    const h0 = 0.010 + Math.sin(t0 * Math.PI * 0.9) * 0.022;
    const h1 = 0.010 + Math.sin(t1 * Math.PI * 0.9) * 0.022;

    const p0b = [0, baseY0, z0];
    const p0t = [0.001, baseY0 + h0, z0 - 0.016];
    const p1b = [0, baseY1, z1];
    const p1t = [-0.001, baseY1 + h1, z1 - 0.016];

    const pushTri = (vA, vB, vC) => {
      vertices.push(...vA, ...vB, ...vC);
      for (let k = 0; k < 3; k++) colors.push(0.96, 0.96, 1.36);
    };
    pushTri(p0b, p0t, p1t);
    pushTri(p0b, p1t, p1b);
    pushTri(p0b, p1t, p0t);
    pushTri(p0b, p1b, p1t);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

// Wide fan-shaped silk Koi pectoral fins positioned behind the elongated head
function createKoiPectoralFins() {
  const vertices = [];
  const colors = [];

  [-1, 1].forEach((side) => {
    const rays = 10;
    const spans = 6;

    for (let sp = 0; sp < spans; sp++) {
      const t0 = sp / spans;
      const t1 = (sp + 1) / spans;

      for (let r = 0; r < rays; r++) {
        const u0 = r / (rays - 1);
        const u1 = (r + 1) / (rays - 1);

        const getPt = (t, u) => {
          const baseX = side * 0.042;
          const baseY = -0.004;
          const baseZ = 0.072;

          const fanArc = Math.sin(u * Math.PI);
          const reach = Math.pow(t, 0.92) * (0.052 + fanArc * 0.020);
          const sweepAngle = -0.05 + u * 1.12;
          const x = baseX + side * reach * Math.cos(sweepAngle);
          const z = baseZ - reach * Math.sin(sweepAngle) - t * 0.014;
          const y = baseY - t * 0.006 - fanArc * 0.003;
          return [x, y, z];
        };

        const p00 = getPt(t0, u0);
        const p01 = getPt(t0, u1);
        const p10 = getPt(t1, u0);
        const p11 = getPt(t1, u1);

        const pushTri = (vA, vB, vC) => {
          vertices.push(...vA, ...vB, ...vC);
          [vA, vB, vC].forEach((v) => {
            const tip = Math.min(1, Math.max(0, (Math.abs(v[0]) - 0.045) / 0.10));
            colors.push(0.95, 0.95, 1.32 + tip * 0.25);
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

function createKoiPelvicFins() {
  const vertices = [];
  const colors = [];

  [-1, 1].forEach((side) => {
    const spans = 5;
    for (let s = 0; s < spans; s++) {
      const t0 = s / spans;
      const t1 = (s + 1) / spans;

      const b0 = [side * 0.030, -0.020, -0.025 - t0 * 0.040];
      const b1 = [side * 0.030, -0.020, -0.025 - t1 * 0.040];
      const len0 = Math.sin(t0 * Math.PI * 0.85 + 0.15) * 0.028;
      const len1 = Math.sin(t1 * Math.PI * 0.85 + 0.15) * 0.028;
      const p0t = [side * (0.030 + len0 * 0.92), -0.030, b0[2] - len0 * 0.52];
      const p1t = [side * (0.030 + len1 * 0.92), -0.030, b1[2] - len1 * 0.52];

      const pushTri = (vA, vB, vC) => {
        vertices.push(...vA, ...vB, ...vC);
        for (let k = 0; k < 3; k++) colors.push(0.95, 0.95, 1.38);
      };
      pushTri(b0, p0t, p1t);
      pushTri(b0, p1t, b1);
      pushTri(b0, p1t, p0t);
      pushTri(b0, b1, p1t);
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function createKoiEyes() {
  const parts = [];
  [-1, 1].forEach((side) => {
    const sclera = new THREE.SphereGeometry(0.011, 10, 8).toNonIndexed();
    delete sclera.attributes.uv;
    sclera.scale(0.58, 0.94, 0.94);
    sclera.translate(side * 0.036, 0.017, 0.106);
    sclera.setAttribute('color', new THREE.BufferAttribute(tagColors(sclera.attributes.position.count, 2.0, 2.0, 2.0), 3));
    parts.push(sclera);

    const pupil = new THREE.SphereGeometry(0.0072, 8, 6).toNonIndexed();
    delete pupil.attributes.uv;
    pupil.scale(0.58, 0.94, 0.94);
    pupil.translate(side * 0.041, 0.017, 0.108);
    pupil.setAttribute('color', new THREE.BufferAttribute(tagColors(pupil.attributes.position.count, 0.05, 0.05, 0.06), 3));
    parts.push(pupil);
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function createKoiGeometry() {
  const body = createKoiBody();
  const barbels = createKoiBarbels();
  const tail = createKoiTailFin();
  const dorsal = createKoiDorsalFin();
  const pectorals = createKoiPectoralFins();
  const pelvics = createKoiPelvicFins();
  const eyes = createKoiEyes();

  const merged = mergeGeometries([body, barbels, tail, dorsal, pectorals, pelvics, eyes], false);
  body.dispose();
  barbels.dispose();
  tail.dispose();
  dorsal.dispose();
  pectorals.dispose();
  pelvics.dispose();
  eyes.dispose();
  merged.computeVertexNormals();
  return merged;
}

// ============================================================================
// 2. Soft Radial Water Reflection Glow Texture
// ============================================================================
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
  gradient.addColorStop(0.28, 'rgba(255, 255, 255, 0.62)');
  gradient.addColorStop(0.62, 'rgba(255, 255, 255, 0.18)');
  gradient.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);

  cachedGlowTexture = new THREE.CanvasTexture(canvas);
  cachedGlowTexture.needsUpdate = true;
  return cachedGlowTexture;
}

// Vivid neon aura colors matching each Japanese Koi breed
const KOI_NEON_COLORS = [
  new THREE.Color('#ff3d2e'), // 0: Kohaku — vivid neon vermilion-red
  new THREE.Color('#ff7a18'), // 1: Sanke — bright neon tangerine-coral
  new THREE.Color('#ff2a6d'), // 2: Showa — glowing neon crimson-scarlet
  new THREE.Color('#ffd60a'), // 3: Yamabuki Ogon — luminous neon gold
  new THREE.Color('#38bdf8'), // 4: Asagi — electric sky-blue/cyan
];

// Slightly smaller, realistic sleek Koi proportions
const KOI_SIZE_PATTERN = [
  { type: 'medium', baseScale: 1.44 },
  { type: 'hero', baseScale: 1.88 },
  { type: 'small', baseScale: 1.02 },
  { type: 'medium', baseScale: 1.50 },
  { type: 'hero', baseScale: 1.96 },
  { type: 'small', baseScale: 1.08 },
  { type: 'medium', baseScale: 1.40 },
  { type: 'small', baseScale: 1.00 },
  { type: 'hero', baseScale: 1.80 },
  { type: 'medium', baseScale: 1.48 },
  { type: 'small', baseScale: 1.05 },
];

// Smooth closed spline loops so EVERY cloud visits ALL 4 shrines continuously:
// 1. INNER loop stays strictly INSIDE the [-9,9] x [-8,8] shrine square, sweeping cleanly past rocks
const INNER_SHRINE_LOOP = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(-6.6, 0, -7.4), // NW — About shrine (inner corner)
    new THREE.Vector3(0.8, 0, -4.8),  // North sweep (south of north rock)
    new THREE.Vector3(6.8, 0, -7.4),  // NE — Projects shrine (inner corner)
    new THREE.Vector3(4.8, 0, 0.2),   // East sweep (west of east rock)
    new THREE.Vector3(6.8, 0, 6.2),   // SE — Contact shrine (inner corner)
    new THREE.Vector3(0.8, 0, 4.4),   // South sweep (north of south rocks)
    new THREE.Vector3(-6.8, 0, 6.2),  // SW — Skills shrine (inner corner)
    new THREE.Vector3(-4.6, 0, -0.4), // West sweep (east of west rock)
  ],
  true,
  'centripetal',
  0.45
);

// 2. OUTER loop passes gracefully OUTSIDE & AROUND all 4 shrines (counter-clockwise)
const OUTER_SHRINE_LOOP = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(-11.4, 0, -10.2), // NW — around About shrine
    new THREE.Vector3(-11.8, 0, 0.0),   // West perimeter
    new THREE.Vector3(-11.4, 0, 10.2),  // SW — around Skills shrine
    new THREE.Vector3(0.0, 0, 10.8),    // South perimeter
    new THREE.Vector3(11.4, 0, 10.2),   // SE — around Contact shrine
    new THREE.Vector3(11.8, 0, 0.0),    // East perimeter
    new THREE.Vector3(11.4, 0, -10.2),  // NE — around Projects shrine
    new THREE.Vector3(0.0, 0, -10.8),   // North perimeter
  ],
  true,
  'centripetal',
  0.45
);

const _tmpLoopPt = new THREE.Vector3();
const _tmpLoopTan = new THREE.Vector3();

// 4 cohesive Koi clouds — all 4 visit every shrine:
//   2 stay INSIDE the shrine square (opposite phases, clockwise)
//   2 pass OUTSIDE around the shrines (opposite phases, counter-clockwise)
const CLOUDS = [
  {
    id: 'inner-cloud-a',
    pathCurve: INNER_SHRINE_LOOP,
    pathOffset: 0.0,
    pathSpeed: 0.0132,
    center: [-6.6, -7.4],
    radiusX: 1.95,
    radiusZ: 1.65,
    speed: 0.14,
    swimSpeed: 0.72,
    fishCount: 12,
    baseDepth: -0.39,
    scatters: true,
    isCohesiveCloud: true,
    triggerRadiusWalk: 2.1,
    triggerRadiusJump: 2.9,
    contagionRadius: 3.6,
    maxScatterDist: 3.1,
    scaleMult: 0.76,
    minSepScale: 0.22,
    minSepPad: 0.20,
  },
  {
    id: 'inner-cloud-b',
    pathCurve: INNER_SHRINE_LOOP,
    pathOffset: 0.5,
    pathSpeed: 0.0132,
    center: [6.8, 6.2],
    radiusX: 1.95,
    radiusZ: 1.65,
    speed: 0.145,
    swimSpeed: 0.72,
    fishCount: 12,
    baseDepth: -0.41,
    scatters: true,
    isCohesiveCloud: true,
    triggerRadiusWalk: 2.1,
    triggerRadiusJump: 2.9,
    contagionRadius: 3.6,
    maxScatterDist: 3.1,
    scaleMult: 0.76,
    minSepScale: 0.22,
    minSepPad: 0.20,
  },
  {
    id: 'outer-cloud-a',
    pathCurve: OUTER_SHRINE_LOOP,
    pathOffset: 0.0,
    pathSpeed: 0.0089,
    center: [-11.4, -10.2],
    radiusX: 2.15,
    radiusZ: 1.85,
    speed: 0.135,
    swimSpeed: 0.78,
    fishCount: 12,
    baseDepth: -0.38,
    scatters: true,
    isCohesiveCloud: true,
    triggerRadiusWalk: 2.2,
    triggerRadiusJump: 3.0,
    contagionRadius: 3.8,
    maxScatterDist: 3.3,
    scaleMult: 0.80,
    minSepScale: 0.22,
    minSepPad: 0.20,
  },
  {
    id: 'outer-cloud-b',
    pathCurve: OUTER_SHRINE_LOOP,
    pathOffset: 0.5,
    pathSpeed: 0.0089,
    center: [11.4, 10.2],
    radiusX: 2.15,
    radiusZ: 1.85,
    speed: 0.138,
    swimSpeed: 0.78,
    fishCount: 12,
    baseDepth: -0.40,
    scatters: true,
    isCohesiveCloud: true,
    triggerRadiusWalk: 2.2,
    triggerRadiusJump: 3.0,
    contagionRadius: 3.8,
    maxScatterDist: 3.3,
    scaleMult: 0.80,
    minSepScale: 0.22,
    minSepPad: 0.20,
  },
];

// Push a spawn point cleanly outside all obstacles
function clearObstacles(x, z) {
  let px = x;
  let pz = z;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < KOI_OBSTACLES.length; i++) {
      const ob = KOI_OBSTACLES[i];
      const dx = px - ob.x;
      const dz = pz - ob.z;
      const d = Math.hypot(dx, dz);
      if (d < ob.r) {
        const nx = d > 0.001 ? dx / d : 1;
        const nz = d > 0.001 ? dz / d : 0;
        px = ob.x + nx * (ob.r + 0.12);
        pz = ob.z + nz * (ob.r + 0.12);
      }
    }
  }
  return [px, pz];
}

export function GlowingFishSchools({ playerRef, isMovingRef, isGroundedRef }) {
  const fishMeshRef = useRef();
  const auraMeshRef = useRef();
  const floorGlowMeshRef = useRef();
  const prevPlayerRef = useRef({ x: 0, z: 0, grounded: true, initialized: false });

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const dummyAura = useMemo(() => new THREE.Object3D(), []);
  const dummyFloor = useMemo(() => new THREE.Object3D(), []);

  // Generate 4 cohesive Koi clouds (48 Nishikigoi total, 1 shared InstancedMesh draw call)
  const fishData = useMemo(() => {
    const list = [];
    CLOUDS.forEach((cloud, cloudIdx) => {
      for (let i = 0; i < cloud.fishCount; i++) {
        const angle = (i / cloud.fishCount) * Math.PI * 2;
        const rSpread = cloud.isCohesiveCloud
          ? 0.22 + (i % 3) * 0.32
          : cloud.scatters
            ? 0.35 + (i % 3) * 0.28
            : 0.8 + (i % 4) * 0.48;
        const radialScale = cloud.shrineOrbit
          ? (0.72 + (i % 3) * 0.19)
          : cloud.isCohesiveCloud
            ? (0.38 + (i % 3) * 0.26)
            : (cloud.scatters ? 0.65 : 0.7);
        const startPt = cloud.pathCurve
          ? cloud.pathCurve.getPointAt(cloud.pathOffset ?? 0)
          : { x: cloud.center[0], z: cloud.center[1] };
        const [sx, sz] = clearObstacles(
          startPt.x + Math.cos(angle) * (cloud.radiusX * radialScale + rSpread * 0.3),
          startPt.z + Math.sin(angle) * (cloud.radiusZ * radialScale + rSpread * 0.3)
        );
        const sizeInfo = KOI_SIZE_PATTERN[i % KOI_SIZE_PATTERN.length];
        const rawScale = sizeInfo.baseScale + ((i % 2) - 0.5) * 0.06;
        // Sleeker sizing for tight interactive groups so they read as cohesive shimmering clouds
        const scale = rawScale * (cloud.scaleMult ?? (cloud.scatters ? 0.82 : 1.0));
        const variant = (cloudIdx * 2 + i) % 5;

        list.push({
          cloud,
          cloudIdx,
          variant,
          seed: (i * 1.73 + cloudIdx * 3.17) % 10.0,
          phase: i * 1.15 + cloudIdx * 2.4,
          swimPhase: i * 1.15 + cloudIdx * 2.4,
          scale,
          offsetAngle: angle,
          offsetRing: cloud.shrineOrbit
            ? (0.72 + (i % 3) * 0.19)
            : cloud.isCohesiveCloud
              ? (0.32 + (i % 3) * 0.31)
              : 1.0,
          offsetY: ((i % 3) - 1) * 0.03,
          speedMult: cloud.isCohesiveCloud ? (0.94 + (i % 4) * 0.035) : (0.88 + (i % 5) * 0.055),
          neonColor: KOI_NEON_COLORS[variant],
          // Mutable steering state (avoids rocks/pillars seamlessly)
          x: sx,
          z: sz,
          vx: Math.cos(angle + Math.PI / 2) * 0.6,
          vz: Math.sin(angle + Math.PI / 2) * 0.6,
          yaw: Math.atan2(Math.cos(angle + Math.PI / 2), Math.sin(angle + Math.PI / 2)),
          roll: 0,
          // Interactive skip/jump-scatter state
          panic: 0,
          fleeTimer: 0,
          fleeDirX: 0,
          fleeDirZ: 1,
          fleeJitter: (((i * 2.618) % 1) - 0.5) * (cloud.isCohesiveCloud ? 1.05 : 0.85),
          fleeSpeedBoost: cloud.isCohesiveCloud ? (1.68 + (i % 4) * 0.10) : (1.62 + (i % 4) * 0.10),
          pendingChainTimer: 0,
          pendingChainDirX: 0,
          pendingChainDirZ: 1,
          pendingChainStrength: 1.0,
          // Consistent obstacle wrap side so scattering koi sweep smoothly around rocks
          avoidSign: i % 2 === 0 ? 1 : -1,
        });
      }
    });
    return list;
  }, []);

  const { fishGeo, phaseAttr, panicAttr } = useMemo(() => {
    const geo = createKoiGeometry();
    const count = fishData.length;
    const variants = new Float32Array(count);
    const seeds = new Float32Array(count);
    const phases = new Float32Array(count);
    const panics = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      variants[i] = fishData[i].variant;
      seeds[i] = fishData[i].seed;
      phases[i] = fishData[i].swimPhase;
      panics[i] = 0;
    }
    const pAttr = new THREE.InstancedBufferAttribute(phases, 1);
    pAttr.setUsage(THREE.DynamicDrawUsage);
    const pnAttr = new THREE.InstancedBufferAttribute(panics, 1);
    pnAttr.setUsage(THREE.DynamicDrawUsage);

    geo.setAttribute('aKoiVariant', new THREE.InstancedBufferAttribute(variants, 1));
    geo.setAttribute('aKoiSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    geo.setAttribute('aKoiPhase', pAttr);
    geo.setAttribute('aKoiPanic', pnAttr);
    return { fishGeo: geo, phaseAttr: pAttr, panicAttr: pnAttr };
  }, [fishData]);

  const glowTexture = useMemo(() => getFishGlowTexture(), []);

  // Nishikigoi Procedural Pattern + Breed-Matched Neon Emissive Glow + Elongated S-Curve Swim
  const fishMat = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.28,
      metalness: 0.08,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      mat.userData.shader = shader;

      shader.vertexShader = `
        uniform float uTime;
        attribute float aKoiVariant;
        attribute float aKoiSeed;
        attribute float aKoiPhase;
        attribute float aKoiPanic;
        varying vec3 vKoiLocal;
        varying float vKoiVariant;
        varying float vKoiSeed;
        varying float vFinMask;
        varying float vKoiPanic;
      ` + shader.vertexShader;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vKoiLocal = position;
        vKoiVariant = aKoiVariant;
        vKoiSeed = aKoiSeed;
        vKoiPanic = aKoiPanic;
        #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
          vFinMask = color.b > 1.25 ? 1.0 : 0.0;
        #else
          vFinMask = 0.0;
        #endif

        // Smooth elongated S-curve wave (snout z = +0.160 -> tail tip z = -0.250)
        // aKoiPhase accumulates smoothly on CPU so tail frequency surges without popping when scattering
        float sProg = clamp((0.160 - position.z) / 0.415, 0.0, 1.0);
        float spineAmp = pow(sProg, 1.6) * 0.052 * (1.0 + aKoiPanic * 0.52);
        float tSwim = aKoiPhase;

        float spinalWave = sin(tSwim - position.z * 10.5);
        float tailWhip = sin(tSwim - position.z * 14.0 + 0.5) * (0.16 + aKoiPanic * 0.14);
        transformed.x += (spinalWave + tailWhip) * spineAmp;

        // Graceful silk pectoral fin feathering
        if (abs(position.x) > 0.044 && position.z > -0.04 && position.z < 0.09) {
          float finDist = clamp((abs(position.x) - 0.044) / 0.10, 0.0, 1.0);
          float feather = sin(tSwim * 0.92 + abs(position.x) * 8.0) * 0.015 * finDist;
          transformed.y += feather;
          transformed.z -= abs(feather) * 0.45;
        }

        // Gentle flowing ripple on trailing butterfly caudal tail
        if (position.z < -0.146) {
          float tailSpan = clamp((-position.z - 0.146) / 0.132, 0.0, 1.0);
          transformed.y += cos(tSwim * 1.1 - position.z * 12.0) * 0.010 * tailSpan;
        }
        `
      );

      shader.fragmentShader = `
        varying vec3 vKoiLocal;
        varying float vKoiVariant;
        varying float vKoiSeed;
        varying float vFinMask;
        varying float vKoiPanic;

        float koiNoise(vec2 p) {
          float n1 = sin(p.x * 2.3 + sin(p.y * 2.9) * 1.4) * cos(p.y * 2.1 - cos(p.x * 1.9) * 1.2);
          float n2 = sin(p.x * 4.4 - p.y * 3.8) * 0.45;
          return (n1 + n2) * 0.38 + 0.5;
        }
      ` + shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
          if (vColor.r < 0.15 && vColor.g < 0.15 && vColor.b < 0.15) {
            gl_FragColor.rgb = vec3(0.03, 0.03, 0.04);
          } else if (vColor.r > 1.7) {
            gl_FragColor.rgb = vec3(0.98, 0.97, 0.94);
          } else {
            vec2 kp = vec2(vKoiLocal.z * 9.5 + vKoiSeed * 3.1, vKoiLocal.x * 11.5);
            float patchA = koiNoise(kp);
            float patchB = koiNoise(kp * 1.35 + vec2(4.7, 2.3));

            vec3 colIvory  = vec3(0.98, 0.96, 0.91);
            vec3 colHiRed  = vec3(0.95, 0.24, 0.12);
            vec3 colOrange = vec3(0.99, 0.48, 0.10);
            vec3 colSumi   = vec3(0.09, 0.09, 0.13);
            vec3 colGold   = vec3(0.99, 0.80, 0.18);
            vec3 colSlate  = vec3(0.20, 0.42, 0.68);

            vec3 koiCol = colIvory;
            vec3 neonGlow = vec3(1.0, 0.24, 0.18);

            if (vKoiVariant < 0.5) {
              // 0: Kohaku (White + vermilion red)
              koiCol = mix(colIvory, colHiRed, smoothstep(0.46, 0.51, patchA));
              neonGlow = vec3(1.0, 0.24, 0.18);
            } else if (vKoiVariant < 1.5) {
              // 1: Taisho Sanke (White + orange-red + sumi black)
              koiCol = mix(colIvory, colOrange, smoothstep(0.44, 0.49, patchA));
              koiCol = mix(koiCol, colSumi, smoothstep(0.64, 0.69, patchB) * 0.95);
              neonGlow = vec3(1.0, 0.48, 0.10);
            } else if (vKoiVariant < 2.5) {
              // 2: Showa (Black + scarlet + white)
              koiCol = mix(colSumi, colHiRed, smoothstep(0.40, 0.45, patchA));
              koiCol = mix(koiCol, colIvory, smoothstep(0.56, 0.61, patchB));
              neonGlow = vec3(1.0, 0.16, 0.42);
            } else if (vKoiVariant < 3.5) {
              // 3: Yamabuki Ogon (Molten gold)
              float sheenBand = smoothstep(0.35, 0.75, patchA);
              koiCol = mix(colGold * 0.88, vec3(1.0, 0.92, 0.50), sheenBand);
              neonGlow = vec3(1.0, 0.84, 0.08);
            } else {
              // 4: Asagi (Indigo-slate dorsal + orange flanks -> cyan neon glow)
              float spine = smoothstep(0.015, 0.050, abs(vKoiLocal.x));
              koiCol = mix(colSlate, colIvory, spine * 0.65);
              koiCol = mix(koiCol, colOrange, smoothstep(0.52, 0.58, patchA) * (0.35 + spine * 0.65));
              neonGlow = vec3(0.22, 0.74, 0.98);
            }

            if (vFinMask > 0.5) {
              float tipFade = clamp(max(abs(vKoiLocal.x) - 0.042, -vKoiLocal.z - 0.145) * 8.5, 0.0, 1.0);
              koiCol = mix(koiCol, neonGlow, 0.25 + tipFade * 0.28);
              gl_FragColor.a *= mix(0.88, 0.60, tipFade);
            } else {
              float belly = smoothstep(0.04, -0.52, normal.y);
              koiCol = mix(koiCol, vec3(0.98, 0.95, 0.90), belly * 0.48);
              float scales = (sin(vKoiLocal.z * 95.0) * sin(vKoiLocal.x * 95.0)) * 0.035;
              koiCol += vec3(0.10, 0.08, 0.05) * scales * max(normal.y, 0.0);
            }

            float lum = max(dot(gl_FragColor.rgb, vec3(0.35, 0.40, 0.25)), 0.76);
            vec3 viewD = normalize(vViewPosition);
            float rim = pow(1.0 - max(dot(normal, -viewD), 0.0), 2.1);

            // Vivid respective-color neon rim & inner emissive radiance (flares softly on scatter)
            gl_FragColor.rgb = koiCol * clamp(lum, 0.78, 1.15)
              + neonGlow * (0.16 + rim * 0.62 + vKoiPanic * 0.34);
          }
        #endif
        `
      );
    };
    return mat;
  }, []);

  // Luminous additive neon water halo matching each Koi breed
  const auraGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.46, 0.68);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  const auraMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: glowTexture,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [glowTexture]
  );

  // Colored neon glow reflection cast onto the shallow riverbed
  const floorGlowGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.42, 0.60);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  const floorGlowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: glowTexture,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [glowTexture]
  );

  useEffect(() => {
    if (auraMeshRef.current && floorGlowMeshRef.current) {
      fishData.forEach((f, i) => {
        auraMeshRef.current.setColorAt(i, f.neonColor);
        floorGlowMeshRef.current.setColorAt(i, f.neonColor);
      });
      if (auraMeshRef.current.instanceColor) auraMeshRef.current.instanceColor.needsUpdate = true;
      if (floorGlowMeshRef.current.instanceColor) floorGlowMeshRef.current.instanceColor.needsUpdate = true;
    }
    return () => {
      fishGeo.dispose();
      fishMat.dispose();
      auraGeo.dispose();
      auraMat.dispose();
      floorGlowGeo.dispose();
      floorGlowMat.dispose();
    };
  }, [fishData, fishGeo, fishMat, auraGeo, auraMat, floorGlowGeo, floorGlowMat]);

  // Pre-allocated scratch buffers for per-cloud contagion (zero per-frame GC allocations)
  const startledCloudsRef = useRef([]);
  const startledStrengthRef = useRef([]);

  // Obstacle-Avoiding Koi Steering Loop + Interactive Skip/Jump-Scatter Shoal & Northern Cloud
  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;

    if (fishMat.userData.shader) {
      fishMat.userData.shader.uniforms.uTime.value += dt;
    }

    if (!fishMeshRef.current || !auraMeshRef.current || !floorGlowMeshRef.current) return;

    // Track player XZ motion & skip/jump landing events (zero React re-renders)
    let px = 9999;
    let pz = 9999;
    let pSpeed = 0;
    let isAirborne = false;
    let justLanded = false;
    let isSkipping = false;
    if (playerRef?.current) {
      px = playerRef.current.x;
      pz = playerRef.current.z;
      const grounded = isGroundedRef ? isGroundedRef.current : true;
      const prev = prevPlayerRef.current;
      if (prev.initialized && dt > 0.0001) {
        pSpeed = Math.hypot(px - prev.x, pz - prev.z) / dt;
        justLanded = !prev.grounded && grounded;
      }
      // Jumping directly over a cloud (any height y > 0.06 or !grounded) ALWAYS triggers scatter
      isAirborne = !grounded || playerRef.current.y > 0.06;
      isSkipping = Boolean(isMovingRef?.current) || pSpeed > 0.35 || isAirborne || justLanded;
      prev.x = px;
      prev.z = pz;
      prev.grounded = grounded;
      prev.initialized = true;
    }

    // Pass 1: Detect per-cloud skip/jump triggers & propagate social contagion strictly within that cloud
    const startledClouds = startledCloudsRef.current;
    const startledStrength = startledStrengthRef.current;
    for (let ci = 0; ci < CLOUDS.length; ci++) {
      startledClouds[ci] = false;
      startledStrength[ci] = 1.0;
    }

    if (playerRef?.current && isSkipping) {
      const jumpBurst = isAirborne || justLanded;
      for (let i = 0; i < fishData.length; i++) {
        const f = fishData[i];
        const c = f.cloud;
        if (!c.scatters) continue;
        const triggerRadius = jumpBurst
          ? (c.triggerRadiusJump ?? 4.4)
          : (c.triggerRadiusWalk ?? 3.25);
        const dx = f.x - px;
        const dz = f.z - pz;
        const dist = Math.hypot(dx, dz);
        if (dist < triggerRadius) {
          const baseAng = Math.atan2(dz, dx) + f.fleeJitter;
          f.fleeDirX = Math.cos(baseAng);
          f.fleeDirZ = Math.sin(baseAng);
          const urgency = 1.0 - (dist / triggerRadius) * 0.35;
          const baseDur = c.isCohesiveCloud
            ? (jumpBurst ? 0.68 : 0.52)
            : (jumpBurst ? 0.62 : 0.48);
          const nextTimer = baseDur * (0.90 + urgency * 0.14);
          if (f.fleeTimer < nextTimer * 0.72) {
            f.fleeTimer = nextTimer;
          }
          f.pendingChainTimer = 0;
          startledClouds[f.cloudIdx] = true;
          const strength = jumpBurst ? 1.08 : 1.0;
          if (strength > startledStrength[f.cloudIdx]) {
            startledStrength[f.cloudIdx] = strength;
          }
        }
      }

      // Social contagion: startled cloud/shoal siblings catch the ripple & part gently around obstacles
      for (let i = 0; i < fishData.length; i++) {
        const f = fishData[i];
        const c = f.cloud;
        if (!c.scatters || !startledClouds[f.cloudIdx] || f.fleeTimer > 0.42 || f.pendingChainTimer > 0) continue;
        const dx = f.x - px;
        const dz = f.z - pz;
        const dist = Math.hypot(dx, dz);
        const contagionR = c.contagionRadius ?? 3.4;
        if (dist < contagionR) {
          const baseAng = Math.atan2(dz, dx) + f.fleeJitter * 1.1;
          f.pendingChainDirX = Math.cos(baseAng);
          f.pendingChainDirZ = Math.sin(baseAng);
          f.pendingChainTimer = Math.min(0.16, Math.max(0.03, (dist - 1.0) * 0.04));
          f.pendingChainStrength = startledStrength[f.cloudIdx];
        }
      }
    }

    const phaseArr = phaseAttr.array;
    const panicArr = panicAttr.array;

    for (let i = 0; i < fishData.length; i++) {
      const f = fishData[i];
      const c = f.cloud;

      // Resolve delayed social-contagion startle wave
      if (f.pendingChainTimer > 0) {
        f.pendingChainTimer -= dt;
        if (f.pendingChainTimer <= 0) {
          f.pendingChainTimer = 0;
          f.fleeDirX = f.pendingChainDirX;
          f.fleeDirZ = f.pendingChainDirZ;
          const chainDur = c.isCohesiveCloud ? 0.46 : 0.42;
          f.fleeTimer = Math.max(f.fleeTimer, chainDur * f.pendingChainStrength);
        }
      }

      if (f.fleeTimer > 0) {
        f.fleeTimer = Math.max(0, f.fleeTimer - dt);
      }

      // Smooth panic intensity (gentle brief parting ripple, rapid graceful regroup)
      const targetPanic = f.fleeTimer > 0 ? Math.min(1.0, f.fleeTimer / (c.isCohesiveCloud ? 0.58 : 0.52)) : 0.0;
      const panicRate = targetPanic > f.panic ? 12.0 : 4.2;
      f.panic = THREE.MathUtils.lerp(f.panic, targetPanic, 1 - Math.exp(-panicRate * dt));

      // Accumulate swim phase smoothly (relaxed pond-koi rhythm, speeds up softly on scatter!)
      const swimFreq = 2.9 + f.panic * 4.6;
      f.swimPhase += dt * swimFreq;
      phaseArr[i] = f.swimPhase;
      panicArr[i] = f.panic;

      // Cloud anchor: glide continuously around the closed spline loop visiting all 4 shrines
      let anchorX = c.center[0];
      let anchorZ = c.center[1];
      let flowBiasX = 0;
      let flowBiasZ = 0;
      if (c.pathCurve) {
        const u = ((t * c.pathSpeed + (c.pathOffset ?? 0)) % 1 + 1) % 1;
        c.pathCurve.getPointAt(u, _tmpLoopPt);
        c.pathCurve.getTangentAt(u, _tmpLoopTan);
        anchorX = _tmpLoopPt.x;
        anchorZ = _tmpLoopPt.z;
        flowBiasX = _tmpLoopTan.x * 0.38;
        flowBiasZ = _tmpLoopTan.z * 0.38;
      }

      // Organic moving cluster formation around the traveling cloud anchor
      const a = t * c.speed * f.speedMult + f.offsetAngle;
      const ringMult = f.offsetRing;
      const targetX = anchorX + Math.cos(a) * c.radiusX * ringMult + Math.sin(a * 2.0) * 0.28 + flowBiasX;
      const targetZ = anchorZ + Math.sin(a) * c.radiusZ * ringMult + Math.cos(a * 1.5) * 0.24 + flowBiasZ;

      let homeX = targetX - f.x;
      let homeZ = targetZ - f.z;
      const hLen = Math.hypot(homeX, homeZ) || 0.001;
      // Smooth arrival ramp prevents 180-degree flipping if a fish sits right on its orbit point
      const homeScale = Math.min(1.0, hLen / 1.1);
      homeX = (homeX / hLen) * homeScale;
      homeZ = (homeZ / hLen) * homeScale;

      // Blend smoothly from cohesive regrouping back toward the cloud to gentle parting flee when startled
      let steerX = homeX;
      let steerZ = homeZ;
      const distFromAnchor = Math.hypot(anchorX - f.x, anchorZ - f.z);
      if (c.scatters && f.panic <= 0.04) {
        // Gentle regroup pull once startled koi settle so the traveling cloud stays unified
        const regroupBoost = distFromAnchor > 2.2 ? Math.min(2.1, 1.0 + (distFromAnchor - 2.2) * 0.26) : 1.0;
        steerX *= regroupBoost;
        steerZ *= regroupBoost;
      }
      if (f.panic > 0.01) {
        // Tight soft leash keeps startled koi parting softly just around the character
        const maxScatter = c.maxScatterDist ?? 3.2;
        const leashFade = THREE.MathUtils.clamp((maxScatter - distFromAnchor) / 1.1, 0.0, 1.0);
        const fleeWeight = Math.min(1.0, f.panic * 1.25) * leashFade;
        steerX = THREE.MathUtils.lerp(homeX, f.fleeDirX, fleeWeight);
        steerZ = THREE.MathUtils.lerp(homeZ, f.fleeDirZ, fleeWeight);
        if (distFromAnchor > maxScatter * 0.78) {
          const toAnchorX = (anchorX - f.x) / (distFromAnchor || 1);
          const toAnchorZ = (anchorZ - f.z) / (distFromAnchor || 1);
          const pull = THREE.MathUtils.clamp((distFromAnchor - maxScatter * 0.78) / 0.85, 0.0, 1.0);
          steerX += toAnchorX * pull * 2.4;
          steerZ += toAnchorZ * pull * 2.4;
        }
      }

      // Smooth tangential avoidance around EVERY real rock cluster & shrine (tighter realistic clearance)
      const extraWrap = c.isCohesiveCloud ? (f.panic > 0.05 ? 1.15 : 0.85) : 0.65;
      const pushGain = c.isCohesiveCloud ? 4.0 : 3.2;
      const tangentGain = c.isCohesiveCloud ? 2.6 : 1.4;
      for (let k = 0; k < KOI_OBSTACLES.length; k++) {
        const ob = KOI_OBSTACLES[k];
        const dx = f.x - ob.x;
        const dz = f.z - ob.z;
        const dist = Math.hypot(dx, dz);
        const avoidRange = ob.r + extraWrap;
        if (dist < avoidRange && dist > 0.001) {
          const nx = dx / dist;
          const nz = dz / dist;
          const weight = (avoidRange - dist) / avoidRange;
          const cross = dx * f.vz - dz * f.vx;
          const sign = Math.abs(cross) > 0.35 ? (cross >= 0 ? 1 : -1) : f.avoidSign;
          steerX += nx * weight * pushGain + (-nz * sign) * weight * tangentGain;
          steerZ += nz * weight * pushGain + (nx * sign) * weight * tangentGain;
        }
      }

      // Smooth Koi-to-Koi separation scaled to actual physical koi size (prevents phantom center pileups/jitter)
      for (let j = 0; j < fishData.length; j++) {
        if (j === i) continue;
        const other = fishData[j];
        const dx = f.x - other.x;
        const dz = f.z - other.z;
        const dist = Math.hypot(dx, dz);
        const sameGroup = f.cloudIdx === other.cloudIdx && c.scatters;
        const sepScale = sameGroup ? c.minSepScale : 0.24;
        const sepPad = sameGroup ? c.minSepPad : 0.22;
        const minSep = sepScale * (f.scale + other.scale) + sepPad;
        const comfortRange = minSep + (sameGroup ? 0.36 : 0.44);
        if (dist < comfortRange && dist > 0.001) {
          const weight = (comfortRange - dist) / comfortRange;
          const repulse = sameGroup ? 2.2 : 1.7;
          steerX += (dx / dist) * weight * repulse;
          steerZ += (dz / dist) * weight * repulse;
        }
      }

      // Soft steering integration (calm graceful glide, smooth turn when scattering)
      const desiredLen = Math.hypot(steerX, steerZ);
      const regroupSpeedMult = c.isCohesiveCloud && f.panic <= 0.05
        ? Math.min(1.65, 1.0 + Math.max(0, Math.hypot(anchorX - f.x, anchorZ - f.z) - 3.0) * 0.14)
        : 1.0;
      const fleeSpeedMult = 1.0 + f.panic * (f.fleeSpeedBoost - 1.0);
      const desiredSp = c.swimSpeed * f.speedMult * Math.max(fleeSpeedMult, regroupSpeedMult);
      const dvx = desiredLen > 0.02 ? (steerX / desiredLen) * desiredSp : f.vx;
      const dvz = desiredLen > 0.02 ? (steerZ / desiredLen) * desiredSp : f.vz;

      const accelRate = f.panic > 0.08 ? 6.0 : 2.6;
      f.vx = THREE.MathUtils.lerp(f.vx, dvx, 1 - Math.exp(-accelRate * dt));
      f.vz = THREE.MathUtils.lerp(f.vz, dvz, 1 - Math.exp(-accelRate * dt));
      f.x += f.vx * dt;
      f.z += f.vz * dt;

      // Damped pairwise separation guarantee (zero merging, zero violent teleport snapping!)
      for (let j = i + 1; j < fishData.length; j++) {
        const other = fishData[j];
        const dx = f.x - other.x;
        const dz = f.z - other.z;
        const dist = Math.hypot(dx, dz);
        const sameGroup = f.cloudIdx === other.cloudIdx && c.scatters;
        const sepScale = sameGroup ? c.minSepScale : 0.24;
        const sepPad = sameGroup ? c.minSepPad : 0.22;
        const minSep = sepScale * (f.scale + other.scale) + sepPad;
        if (dist < minSep) {
          const nx = dist > 0.001 ? dx / dist : Math.cos(i * 1.7 + j);
          const nz = dist > 0.001 ? dz / dist : Math.sin(i * 1.7 + j);
          const overlap = Math.min(0.032, (minSep - dist) * 0.35);
          f.x += nx * overlap;
          f.z += nz * overlap;
          other.x -= nx * overlap;
          other.z -= nz * overlap;
        }
      }

      // Hard safety clearance guarantee (never clips any rock/pillar/shrine)
      for (let k = 0; k < KOI_OBSTACLES.length; k++) {
        const ob = KOI_OBSTACLES[k];
        const dx = f.x - ob.x;
        const dz = f.z - ob.z;
        const dist = Math.hypot(dx, dz);
        if (dist < ob.r && dist > 0.001) {
          const nx = dx / dist;
          const nz = dz / dist;
          f.x = ob.x + nx * ob.r;
          f.z = ob.z + nz * ob.r;
          const dot = f.vx * nx + f.vz * nz;
          if (dot < 0) {
            f.vx -= dot * nx * 1.2;
            f.vz -= dot * nz * 1.2;
          }
        }
      }

      // Keep inside expanded main pond swimming bounds
      const pDist = Math.hypot(f.x, f.z);
      if (pDist > 21.5) {
        f.x *= 21.5 / pDist;
        f.z *= 21.5 / pDist;
      }

      const prevYaw = f.yaw;
      const spd = Math.hypot(f.vx, f.vz);
      if (spd > 0.08) {
        const heading = Math.atan2(f.vx, f.vz);
        const turnRate = f.panic > 0.08 ? 7.5 : 4.2;
        f.yaw = lerpAngle(f.yaw, heading, 1 - Math.exp(-turnRate * dt));
      }

      let turnDelta = f.yaw - prevYaw;
      if (turnDelta > Math.PI) turnDelta -= Math.PI * 2;
      if (turnDelta < -Math.PI) turnDelta += Math.PI * 2;
      const turnSpeed = turnDelta / Math.max(dt, 0.008);
      const desiredRoll = THREE.MathUtils.clamp(-turnSpeed * 0.14, -0.22, 0.22);
      f.roll = THREE.MathUtils.lerp(f.roll, desiredRoll, 1 - Math.exp(-5.5 * dt));

      const vy = Math.cos(t * 0.85 + f.phase) * 0.02;
      const pitchAngle = Math.atan2(-vy * 0.08, Math.hypot(f.vx, f.vz) * 0.55 || 0.001);
      const posY = c.baseDepth + f.offsetY + Math.sin(t * 0.85 + f.phase) * 0.024 - f.panic * 0.04;
      const headSway = Math.sin(f.swimPhase) * (0.024 + f.panic * 0.018);

      dummy.position.set(f.x, posY, f.z);
      dummy.rotation.set(pitchAngle, f.yaw + headSway, f.roll);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      fishMeshRef.current.setMatrixAt(i, dummy.matrix);

      // Respective-color neon halo pulsing gently beneath water (flares on scatter)
      const auraS = f.scale * (1.02 + Math.sin(t * 2.1 + f.phase) * 0.08 + f.panic * 0.28);
      dummyAura.position.set(f.x, posY + 0.02, f.z);
      dummyAura.rotation.set(0, f.yaw, 0);
      dummyAura.scale.setScalar(auraS);
      dummyAura.updateMatrix();
      auraMeshRef.current.setMatrixAt(i, dummyAura.matrix);

      // Respective-color neon glow cast onto riverbed
      const bedY = getBedElevation(f.x, f.z);
      dummyFloor.position.set(f.x, bedY + 0.02, f.z);
      dummyFloor.rotation.set(0, f.yaw, 0);
      dummyFloor.scale.setScalar(f.scale * (0.96 + f.panic * 0.24));
      dummyFloor.updateMatrix();
      floorGlowMeshRef.current.setMatrixAt(i, dummyFloor.matrix);
    }

    phaseAttr.needsUpdate = true;
    panicAttr.needsUpdate = true;
    fishMeshRef.current.instanceMatrix.needsUpdate = true;
    auraMeshRef.current.instanceMatrix.needsUpdate = true;
    floorGlowMeshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      {/* 1. Elongated Japanese Nishikigoi (48 Koi in 4 cohesive clouds, 1 draw call) */}
      <instancedMesh
        ref={fishMeshRef}
        args={[fishGeo, fishMat, fishData.length]}
        frustumCulled={false}
      />

      {/* 2. Respective-Color Neon Halo Aura in Shallow Water */}
      <instancedMesh
        ref={auraMeshRef}
        args={[auraGeo, auraMat, fishData.length]}
        frustumCulled={false}
      />

      {/* 3. Respective-Color Neon Glow Cast on Riverbed */}
      <instancedMesh
        ref={floorGlowMeshRef}
        args={[floorGlowGeo, floorGlowMat, fishData.length]}
        frustumCulled={false}
      />
    </group>
  );
}

export default GlowingFishSchools;
