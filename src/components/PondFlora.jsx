import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const FLOWER_COUNT = 160;
const MINI_BLOSSOM_COUNT = 90;

// Authentic Studio Ghibli palettes with richer, higher-opacity colors and radiant neonic values:
export const FLOWER_VARIANTS = {
  pink: {
    name: 'pink',
    base: '#be123c', // Deep rich rose
    mid: '#e11d48',  // Saturated opaque rose-pink
    tip: '#fbcfe8',  // Soft creamy petal highlight
    neon: '#ff2a8d', // Vivid neonic pink water reflection
  },
  blue: {
    name: 'blue',
    base: '#1e40af', // Deep royal indigo
    mid: '#0284c7',  // Saturated opaque cyan-blue
    tip: '#bae6fd',  // Soft ice-blue petal highlight
    neon: '#00e5ff', // Vivid neonic cyan water reflection
  },
  yellow: {
    name: 'yellow',
    base: '#b45309', // Deep amber
    mid: '#d97706',  // Saturated opaque golden orange
    tip: '#fef08a',  // Warm sunlit cream highlight
    neon: '#ffd000', // Vivid neonic golden water reflection
  },
};

const VARIANT_KEYS = ['pink', 'blue', 'yellow'];

// Helper to safely strip index and return a non-indexed BufferGeometry
function ensureNonIndexed(geo) {
  if (geo.index) {
    const nonIndexed = geo.toNonIndexed();
    geo.dispose();
    return nonIndexed;
  }
  return geo;
}

// -------------------------------------------------------------
// Helper: Directional Water Reflection Texture
// -------------------------------------------------------------
// Emits a soft, directional glow emanating from the flower base
// and fanning out onto one side of the water (forward-right towards viewer/reflection vector)
let cachedDirectionalGlowTexture = null;
export function getDirectionalGlowTexture() {
  if (cachedDirectionalGlowTexture) return cachedDirectionalGlowTexture;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  // Asymmetric directional radial gradient:
  // Starts near top-left (x=56, y=30) right under the flower base,
  // and fans out towards bottom-right (x=72, y=70, radius=56),
  // casting a soft luminous reflection on that one side of the water
  const grad = ctx.createRadialGradient(56, 30, 4, 72, 70, 56);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.3, 'rgba(255, 255, 255, 0.65)');
  grad.addColorStop(0.6, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(0.85, 'rgba(255, 255, 255, 0.08)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  cachedDirectionalGlowTexture = new THREE.CanvasTexture(canvas);
  cachedDirectionalGlowTexture.needsUpdate = true;
  return cachedDirectionalGlowTexture;
}

// -------------------------------------------------------------
// 1. Organic Flipped-Curvature Spoon Petal Geometry with Rounded Tips
// -------------------------------------------------------------
// - Petal tip pointiness is decreased with a gentle semicircular dome curve
// - Petal bellies generously overlap neighboring petals
// - Transverse cup: convex dome (center spine raised, side edges roll downward over sides)
// - Longitudinal arch: arches outward and curves gently downward toward the tip
function createGhibliPetalGeometry({
  width = 0.120,
  length = 0.20,
  tiltAngle = 0.28,
  cupDepth = 0.024,
  archAmount = 0.016,
  baseColorHex = '#be123c',
  midColorHex = '#e11d48',
  tipColorHex = '#fbcfe8',
  nu = 5,
  nv = 4,
}) {
  const baseColor = new THREE.Color(baseColorHex);
  const midColor = new THREE.Color(midColorHex);
  const tipColor = new THREE.Color(tipColorHex);

  const cosTilt = Math.cos(tiltAngle);
  const sinTilt = Math.sin(tiltAngle);

  const positions = [];
  const colors = [];
  const indices = [];

  for (let i = 0; i <= nu; i++) {
    const u = i / nu;

    // Organic rounded petal envelope:
    // Broad, generous belly (u=0.45 to 0.75) for overlap,
    // followed by a soft, rounded circular dome cap over the tip (not a sharp needle point)
    let widthFactor;
    if (u <= 0.78) {
      const uNorm = u / 0.78;
      widthFactor = 0.22 + 0.78 * Math.sin(uNorm * Math.PI * 0.70);
    } else {
      const t = (u - 0.78) / 0.22;
      const domeMax = 0.22 + 0.78 * Math.sin(Math.PI * 0.70);
      widthFactor = domeMax * Math.sqrt(Math.max(0.0004, 1.0 - t * t));
    }
    const currentWidth = width * widthFactor;

    const zBase = u * length * cosTilt;
    const yBase = u * length * sinTilt;

    // Flipped longitudinal arch: curves outward and tips downward toward the lily pad
    const archY = -Math.sin(Math.PI * u) * archAmount;

    for (let j = 0; j <= nv; j++) {
      const v = (j / nv) * 2 - 1; // -1 (left rim) to +1 (right rim)

      const x = v * currentWidth * 0.5;

      // Soft parabolic tip curve in Z so the top edge is a smooth round arc
      const tipRoundZ = (u > 0.6) ? -Math.pow((u - 0.6) / 0.4, 1.5) * (v * v) * 0.015 * cosTilt : 0;
      const z = zBase + tipRoundZ;

      // Flipped transverse curvature: convex dome (edges droop downward, center spine arched upward)
      const cupY = -(v * v) * cupDepth * Math.sin(Math.PI * Math.pow(u, 0.75));
      const y = yBase + archY + cupY;

      positions.push(x, y, z);

      // Higher-opacity watercolor gradient:
      // Holds rich opaque base & mid pigment deeper across the petal body (u < 0.55)
      // before transitioning into the petal tip highlight
      let c = new THREE.Color();
      if (u < 0.55) {
        c.copy(baseColor).lerp(midColor, u / 0.55);
      } else {
        c.copy(midColor).lerp(tipColor, Math.pow((u - 0.55) / 0.45, 1.4));
      }

      // Hand-painted rim highlight on outer curved edges
      if (Math.abs(v) > 0.6) {
        const rimStrength = ((Math.abs(v) - 0.6) / 0.4) * 0.22;
        c.lerp(tipColor, rimStrength);
      }

      colors.push(c.r, c.g, c.b);
    }
  }

  // Generate quad triangle indices with CCW winding facing upward
  const cols = nv + 1;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);

      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  return ensureNonIndexed(geo);
}

// -------------------------------------------------------------
// 2. Build Studio Ghibli Water Lily Blossom (3 Tiered Cups + Pollen Pillow Core)
// -------------------------------------------------------------
function createGhibliLotusGeometry(baseColorHex, midColorHex, tipColorHex) {
  const parts = [];
  const dummy = new THREE.Object3D();

  // 3 concentric tiers with wider overlapping bellies:
  const rings = [
    // Outer Tier: 8 wide flaring spoon petals whose bellies generously overlap (~18-20%)
    {
      count: 8,
      radius: 0.056, // tighter radius so bellies overlap
      tilt: 0.28,    // ~16 deg flare
      length: 0.20,
      width: 0.120,  // wider belly so adjacent petals overlap
      cupDepth: 0.024,
      archAmount: 0.016,
      y: 0.012,
      rotOffset: 0,
    },
    // Middle Tier: 7 petals overlapping each other and nesting in outer gaps
    {
      count: 7,
      radius: 0.038,
      tilt: 0.65,    // ~37 deg
      length: 0.165,
      width: 0.104,  // wider belly overlap
      cupDepth: 0.026,
      archAmount: 0.012,
      y: 0.018,
      rotOffset: Math.PI / 8,
    },
    // Inner Tier: 6 tender young petals cradling the golden center with overlapping rims
    {
      count: 6,
      radius: 0.022,
      tilt: 1.05,    // ~60 deg
      length: 0.125,
      width: 0.080,  // wider belly overlap
      cupDepth: 0.020,
      archAmount: 0.008,
      y: 0.024,
      rotOffset: Math.PI / 6 + 0.2,
    },
  ];

  rings.forEach((ring) => {
    const petalBase = createGhibliPetalGeometry({
      width: ring.width,
      length: ring.length,
      tiltAngle: ring.tilt,
      cupDepth: ring.cupDepth,
      archAmount: ring.archAmount,
      baseColorHex,
      midColorHex,
      tipColorHex,
      nu: 5,
      nv: 4,
    });

    for (let i = 0; i < ring.count; i++) {
      const angle = (i / ring.count) * Math.PI * 2 + ring.rotOffset;
      const clone = petalBase.clone();

      dummy.position.set(Math.cos(angle) * ring.radius, ring.y, Math.sin(angle) * ring.radius);
      dummy.rotation.set(0, Math.PI / 2 - angle, 0); // Point radially outward
      dummy.updateMatrix();

      clone.applyMatrix4(dummy.matrix);
      parts.push(clone);
    }
    petalBase.dispose();
  });

  // Stamen Center Cushion ("Pollen Pillow"):
  // Rounded golden dome in the center with a warm amber base -> sunny yellow top
  const rawCushion = new THREE.CylinderGeometry(0.034, 0.028, 0.022, 12, 1);
  const cushionGeo = ensureNonIndexed(rawCushion);
  delete cushionGeo.attributes.uv;
  cushionGeo.translate(0, 0.028, 0);

  const cushionColorBase = new THREE.Color('#d97706'); // Warm amber gold
  const cushionColorTop = new THREE.Color('#facc15');  // Bright sunny yellow
  const cPos = cushionGeo.attributes.position;
  const cCount = cPos.count;
  const cColors = new Float32Array(cCount * 3);
  for (let i = 0; i < cCount; i++) {
    const py = cPos.getY(i);
    const t = Math.max(0, Math.min(1, (py - 0.017) / 0.022));
    const c = cushionColorBase.clone().lerp(cushionColorTop, t);
    cColors[i * 3] = c.r;
    cColors[i * 3 + 1] = c.g;
    cColors[i * 3 + 2] = c.b;
  }
  cushionGeo.setAttribute('color', new THREE.BufferAttribute(cColors, 3));
  parts.push(cushionGeo);

  // Ring of 10 delicate golden pollen tips (#fef08a) circling around the cushion
  const beadCount = 10;
  const rawBead = new THREE.DodecahedronGeometry(0.009, 0);
  const beadBaseGeo = ensureNonIndexed(rawBead);
  delete beadBaseGeo.attributes.uv;
  const bColors = new Float32Array(beadBaseGeo.attributes.position.count * 3);
  const beadColor = new THREE.Color('#fef08a');
  for (let c = 0; c < beadBaseGeo.attributes.position.count; c++) {
    bColors[c * 3] = beadColor.r;
    bColors[c * 3 + 1] = beadColor.g;
    bColors[c * 3 + 2] = beadColor.b;
  }
  beadBaseGeo.setAttribute('color', new THREE.BufferAttribute(bColors, 3));

  for (let b = 0; b < beadCount; b++) {
    const bAngle = (b / beadCount) * Math.PI * 2;
    const bClone = beadBaseGeo.clone();
    bClone.translate(Math.cos(bAngle) * 0.032, 0.038, Math.sin(bAngle) * 0.032);
    parts.push(bClone);
  }
  beadBaseGeo.dispose();

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

// -------------------------------------------------------------
// 3. Build Tiny 5-Petal Ghibli Water Blossom
// -------------------------------------------------------------
function createMiniGhibliBlossomGeometry() {
  const parts = [];
  const dummy = new THREE.Object3D();

  const petalBase = createGhibliPetalGeometry({
    width: 0.058, // slightly wider overlapping belly
    length: 0.098,
    tiltAngle: 0.35,
    cupDepth: 0.012,
    archAmount: 0.008,
    baseColorHex: '#b45309',
    midColorHex: '#d97706',
    tipColorHex: '#fef08a',
    nu: 3,
    nv: 2,
  });

  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const clone = petalBase.clone();
    dummy.position.set(Math.cos(angle) * 0.014, 0.012, Math.sin(angle) * 0.014);
    dummy.rotation.set(0, Math.PI / 2 - angle, 0);
    dummy.updateMatrix();
    clone.applyMatrix4(dummy.matrix);
    parts.push(clone);
  }
  petalBase.dispose();

  // Mini stamen center
  const rawStamen = new THREE.SphereGeometry(0.015, 8, 6);
  const stamenGeo = ensureNonIndexed(rawStamen);
  delete stamenGeo.attributes.uv;
  const sPos = stamenGeo.attributes.position;
  const sColors = new Float32Array(sPos.count * 3);
  const stamenColor = new THREE.Color('#fef08a');
  for (let c = 0; c < sPos.count; c++) {
    sColors[c * 3] = stamenColor.r;
    sColors[c * 3 + 1] = stamenColor.g;
    sColors[c * 3 + 2] = stamenColor.b;
  }
  stamenGeo.setAttribute('color', new THREE.BufferAttribute(sColors, 3));
  stamenGeo.translate(0, 0.022, 0);
  parts.push(stamenGeo);

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

// -------------------------------------------------------------
// 4. Build Studio Ghibli Lily Pad Geometry with V-Notch & Leaf Gradient
// -------------------------------------------------------------
function createGhibliLilyPadGeometry(radius = 0.245, segments = 32, notchAngle = 0.34) {
  const thetaStart = notchAngle * 0.5;
  const thetaEnd = Math.PI * 2 - notchAngle * 0.5;
  const totalAngle = thetaEnd - thetaStart;

  const positions = [];
  const colors = [];
  const indices = [];

  const centerColor = new THREE.Color('#386b40'); // Warm leaf center where stem joins
  const rimColor = new THREE.Color('#1b4529');    // Deep waxy jade pond rim

  // Center vertex
  positions.push(0, 0, 0);
  colors.push(centerColor.r, centerColor.g, centerColor.b);

  // Outer perimeter vertices with subtle organic waviness
  for (let s = 0; s <= segments; s++) {
    const t = s / segments;
    const angle = thetaStart + t * totalAngle;
    const organicR = radius * (1.0 + Math.sin(angle * 3.0) * 0.02 + Math.cos(angle * 5.0) * 0.015);
    const x = Math.cos(angle) * organicR;
    const z = Math.sin(angle) * organicR;

    positions.push(x, 0, z);
    colors.push(rimColor.r, rimColor.g, rimColor.b);

    if (s > 0) {
      indices.push(0, s + 1, s);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  return ensureNonIndexed(geo);
}

// -------------------------------------------------------------
// Main PondFlora Component with Studio Ghibli Lotuses, Lily Pads & Neonic Water Reflections
// -------------------------------------------------------------
export function PondFlora({ playerRef, pondRadius = 17 }) {
  const pinkMeshRef = useRef();
  const blueMeshRef = useRef();
  const yellowMeshRef = useRef();
  const padMeshRef = useRef();
  const shadowMeshRef = useRef();
  const glowMeshRef = useRef();
  const miniMeshRef = useRef();

  const dummy = useMemo(() => new THREE.Object3D(), []);

  // Ghibli lotus geometries for the three color variants (with flipped curvature and overlapping bellies)
  const geoPink = useMemo(
    () => createGhibliLotusGeometry(FLOWER_VARIANTS.pink.base, FLOWER_VARIANTS.pink.mid, FLOWER_VARIANTS.pink.tip),
    []
  );
  const geoBlue = useMemo(
    () => createGhibliLotusGeometry(FLOWER_VARIANTS.blue.base, FLOWER_VARIANTS.blue.mid, FLOWER_VARIANTS.blue.tip),
    []
  );
  const geoYellow = useMemo(
    () => createGhibliLotusGeometry(FLOWER_VARIANTS.yellow.base, FLOWER_VARIANTS.yellow.mid, FLOWER_VARIANTS.yellow.tip),
    []
  );
  const miniGeo = useMemo(() => createMiniGhibliBlossomGeometry(), []);

  // Ghibli V-notched lily pad geometry scaled slightly smaller relative to lotus (0.245)
  const padGeo = useMemo(() => createGhibliLilyPadGeometry(0.245, 32, 0.34), []);

  const padMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.42,
        metalness: 0.04,
        side: THREE.DoubleSide,
        flatShading: false,
      }),
    []
  );

  // Soft dark contact shadow disc underneath lily pad on water surface (y = 0.003)
  const shadowGeo = useMemo(() => {
    const geo = new THREE.CircleGeometry(0.28, 24);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  const shadowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#122015',
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    []
  );

  // Directional Neonic Water Reflection Geometry & Material
  const glowTexture = useMemo(() => getDirectionalGlowTexture(), []);
  const glowGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.72, 0.96);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  const glowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: glowTexture,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [glowTexture]
  );

  // Velvety gouache watercolor flower material with rich, high-opacity pigmentation & neonic self-radiance
  const ghibliFlowerMaterial = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.26,
      metalness: 0.0,
      side: THREE.DoubleSide,
      flatShading: false,
    });
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #ifdef USE_COLOR
          // Deep opaque petal coloration preserved with balanced radiant neonic glow
          totalEmissiveRadiance += vColor.rgb * 0.42;
        #endif`
      );
    };
    return mat;
  }, []);

  // Pre-generate clustered positions + physics state for flowers & mini blossoms
  const { flowers, flowersPink, flowersBlue, flowersYellow, minis } = useMemo(() => {
    const mainList = [];
    const pinkList = [];
    const blueList = [];
    const yellowList = [];

    for (let i = 0; i < FLOWER_COUNT; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 2.4 + Math.pow(Math.random(), 0.75) * (pondRadius - 2.5);
      const x = Math.cos(angle) * dist + (Math.random() - 0.5) * 1.8;
      const z = Math.sin(angle) * dist + (Math.random() - 0.5) * 1.8;

      const variantIndex = i % 3; // 0: pink, 1: blue, 2: yellow
      const variantKey = VARIANT_KEYS[variantIndex];
      let vIndex = 0;

      if (variantIndex === 0) {
        vIndex = pinkList.length;
        pinkList.push(i);
      } else if (variantIndex === 1) {
        vIndex = blueList.length;
        blueList.push(i);
      } else {
        vIndex = yellowList.length;
        yellowList.push(i);
      }

      mainList.push({
        id: i,
        variantIndex,
        variantKey,
        vIndex,
        homeX: x,
        homeZ: z,
        x,
        z,
        vx: 0,
        vz: 0,
        phase: Math.random() * Math.PI * 2,
        rotY: Math.random() * Math.PI * 2,
        scale: 1.28 + Math.random() * 0.61, // ~1.45 - 1.6 scale
        hasPad: Math.random() > 0.22, // ~78% sit on a lily pad
        padOffsetX: (Math.random() - 0.5) * 0.12,
        padOffsetZ: (Math.random() - 0.5) * 0.12,
      });
    }

    // Initial Relaxation: Guarantee zero overlapping at resting home positions
    const relaxationIterations = 28;
    for (let iter = 0; iter < relaxationIterations; iter++) {
      for (let i = 0; i < FLOWER_COUNT; i++) {
        const fA = mainList[i];
        for (let j = i + 1; j < FLOWER_COUNT; j++) {
          const fB = mainList[j];
          const dx = fA.homeX - fB.homeX;
          const dz = fA.homeZ - fB.homeZ;
          const distSq = dx * dx + dz * dz;
          // Minimum non-overlap clearance based on their respective scales
          const minDist = (fA.scale + fB.scale) * 0.285;
          const minDistSq = minDist * minDist;

          if (distSq < minDistSq && distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const push = (minDist - dist) * 0.52;
            const nx = dx / dist;
            const nz = dz / dist;
            fA.homeX += nx * push;
            fA.homeZ += nz * push;
            fB.homeX -= nx * push;
            fB.homeZ -= nz * push;
          }
        }

        // Keep inside pond perimeter and outside player spawn center
        const centerDist = Math.hypot(fA.homeX, fA.homeZ);
        if (centerDist < 2.2) {
          const angle = Math.atan2(fA.homeZ, fA.homeX);
          fA.homeX = Math.cos(angle) * 2.25;
          fA.homeZ = Math.sin(angle) * 2.25;
        } else if (centerDist > pondRadius - 1.2) {
          const angle = Math.atan2(fA.homeZ, fA.homeX);
          fA.homeX = Math.cos(angle) * (pondRadius - 1.2);
          fA.homeZ = Math.sin(angle) * (pondRadius - 1.2);
        }

        // Keep clear of FlowerWord centerpiece at [0, -4.8]
        const dWord = Math.hypot(fA.homeX - 0, fA.homeZ - (-4.8));
        if (dWord < 2.6) {
          const angle = Math.atan2(fA.homeZ - (-4.8), fA.homeX - 0);
          fA.homeX = 0 + Math.cos(angle) * 2.65;
          fA.homeZ = -4.8 + Math.sin(angle) * 2.65;
        }
      }
    }

    // Set initial positions to relaxed non-overlapping home coordinates
    for (let i = 0; i < FLOWER_COUNT; i++) {
      mainList[i].x = mainList[i].homeX;
      mainList[i].z = mainList[i].homeZ;
    }

    const miniList = [];
    for (let i = 0; i < MINI_BLOSSOM_COUNT; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 1.8 + Math.random() * (pondRadius - 2);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      miniList.push({
        homeX: x,
        homeZ: z,
        x,
        z,
        vx: 0,
        vz: 0,
        phase: Math.random() * Math.PI * 2,
        rotY: Math.random() * Math.PI * 2,
        scale: 0.7 + Math.random() * 0.45,
      });
    }

    // Mini Blossom Relaxation: ensure mini blossoms don't overlap with large lotuses or each other
    for (let iter = 0; iter < 12; iter++) {
      for (let i = 0; i < MINI_BLOSSOM_COUNT; i++) {
        const m = miniList[i];
        // Clear away from main lotus pads
        for (let j = 0; j < FLOWER_COUNT; j++) {
          const f = mainList[j];
          const dx = m.homeX - f.homeX;
          const dz = m.homeZ - f.homeZ;
          const distSq = dx * dx + dz * dz;
          const minDist = f.scale * 0.32 + m.scale * 0.12;
          if (distSq < minDist * minDist && distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const push = minDist - dist;
            m.homeX += (dx / dist) * push;
            m.homeZ += (dz / dist) * push;
          }
        }
        // Clear away from other mini blossoms
        for (let j = i + 1; j < MINI_BLOSSOM_COUNT; j++) {
          const m2 = miniList[j];
          const dx = m.homeX - m2.homeX;
          const dz = m.homeZ - m2.homeZ;
          const distSq = dx * dx + dz * dz;
          const minDist = (m.scale + m2.scale) * 0.15;
          if (distSq < minDist * minDist && distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const push = (minDist - dist) * 0.5;
            const nx = dx / dist;
            const nz = dz / dist;
            m.homeX += nx * push;
            m.homeZ += nz * push;
            m2.homeX -= nx * push;
            m2.homeZ -= nz * push;
          }
        }
      }
    }

    for (let i = 0; i < MINI_BLOSSOM_COUNT; i++) {
      miniList[i].x = miniList[i].homeX;
      miniList[i].z = miniList[i].homeZ;
    }

    return {
      flowers: mainList,
      flowersPink: pinkList,
      flowersBlue: blueList,
      flowersYellow: yellowList,
      minis: miniList,
    };
  }, [pondRadius]);

  // Initialize instance matrices & colors once on mount
  useEffect(() => {
    if (
      pinkMeshRef.current &&
      blueMeshRef.current &&
      yellowMeshRef.current &&
      padMeshRef.current &&
      shadowMeshRef.current &&
      glowMeshRef.current
    ) {
      for (let i = 0; i < FLOWER_COUNT; i++) {
        const f = flowers[i];

        // 1. Flower mesh matrix
        dummy.position.set(f.x, 0.015, f.z);
        dummy.rotation.set(0, f.rotY, 0);
        dummy.scale.setScalar(f.scale);
        dummy.updateMatrix();

        if (f.variantIndex === 0) {
          pinkMeshRef.current.setMatrixAt(f.vIndex, dummy.matrix);
        } else if (f.variantIndex === 1) {
          blueMeshRef.current.setMatrixAt(f.vIndex, dummy.matrix);
        } else {
          yellowMeshRef.current.setMatrixAt(f.vIndex, dummy.matrix);
        }

        // 2. Lily Pad & Contact Shadow (decreased slightly relative to lotus)
        if (f.hasPad) {
          dummy.position.set(f.x + f.padOffsetX, 0.007, f.z + f.padOffsetZ);
          dummy.rotation.set(0, f.rotY, 0);
          dummy.scale.setScalar(f.scale * 0.92);
          dummy.updateMatrix();
          padMeshRef.current.setMatrixAt(i, dummy.matrix);

          dummy.position.set(f.x + f.padOffsetX, 0.003, f.z + f.padOffsetZ);
          dummy.scale.setScalar(f.scale * 0.98);
          dummy.updateMatrix();
          shadowMeshRef.current.setMatrixAt(i, dummy.matrix);
        } else {
          dummy.position.set(0, -10, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          padMeshRef.current.setMatrixAt(i, dummy.matrix);
          shadowMeshRef.current.setMatrixAt(i, dummy.matrix);
        }

        // 3. Directional Neonic Water Reflection slightly visible on one side of the water
        // Offset along +Z (towards viewer) and +X (sunbeam angle)
        const reflX = f.x + f.padOffsetX + 0.12;
        const reflZ = f.z + f.padOffsetZ + 0.22;
        dummy.position.set(reflX, 0.005, reflZ);
        dummy.rotation.set(0, 0.25, 0); // Aligned with sun reflection azimuth
        dummy.scale.set(f.scale * 1.15, 1, f.scale * 1.35);
        dummy.updateMatrix();
        glowMeshRef.current.setMatrixAt(i, dummy.matrix);
        glowMeshRef.current.setColorAt(i, new THREE.Color(FLOWER_VARIANTS[f.variantKey].neon));
      }

      pinkMeshRef.current.instanceMatrix.needsUpdate = true;
      blueMeshRef.current.instanceMatrix.needsUpdate = true;
      yellowMeshRef.current.instanceMatrix.needsUpdate = true;
      padMeshRef.current.instanceMatrix.needsUpdate = true;
      shadowMeshRef.current.instanceMatrix.needsUpdate = true;
      glowMeshRef.current.instanceMatrix.needsUpdate = true;
      if (glowMeshRef.current.instanceColor) {
        glowMeshRef.current.instanceColor.needsUpdate = true;
      }
    }

    if (miniMeshRef.current) {
      for (let i = 0; i < MINI_BLOSSOM_COUNT; i++) {
        const m = minis[i];
        dummy.position.set(m.x, 0.012, m.z);
        dummy.rotation.set(0, m.rotY, 0);
        dummy.scale.setScalar(m.scale);
        dummy.updateMatrix();
        miniMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      miniMeshRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [flowers, minis, dummy]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const pPos = playerRef?.current?.position || playerRef?.current;
    const pushRadius = 1.15; // Distance at which character pushes flowers aside

    // ==========================================
    // 1. UPDATE MAIN FLOWERS: Dynamics & Repulsion
    // ==========================================
    for (let i = 0; i < FLOWER_COUNT; i++) {
      const f = flowers[i];

      // Touch Repulsion from Player
      if (pPos && pPos.y < 1.3) {
        const dx = f.x - pPos.x;
        const dz = f.z - pPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < pushRadius && dist > 0.001) {
          const strength = ((pushRadius - dist) / pushRadius) * 16.0 * dt;
          f.vx += (dx / dist) * strength;
          f.vz += (dz / dist) * strength;
        }
      }

      // Underwater Stem Spring Return + Damping
      f.vx += (f.homeX - f.x) * 2.0 * dt;
      f.vz += (f.homeZ - f.z) * 2.0 * dt;
      const damping = Math.exp(-3.2 * dt);
      f.vx *= damping;
      f.vz *= damping;
      f.x += f.vx * dt;
      f.z += f.vz * dt;
    }

    // ==========================================
    // 2. INTER-LOTUS MUTUAL SHIFTING & NON-OVERLAP COLLISION
    // ==========================================
    // 2 relaxation passes ensure rigid collision resolution and momentum transfer
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < FLOWER_COUNT; i++) {
        const fA = flowers[i];
        for (let j = i + 1; j < FLOWER_COUNT; j++) {
          const fB = flowers[j];
          const dx = fB.x - fA.x;
          if (dx > 1.35 || dx < -1.35) continue; // Rapid AABB spatial rejection
          const dz = fB.z - fA.z;
          if (dz > 1.35 || dz < -1.35) continue;

          const distSq = dx * dx + dz * dz;
          // Radius calculation ensuring lily pad disks and petals never clip
          const minDist = (fA.scale + fB.scale) * 0.295;
          const minDistSq = minDist * minDist;

          if (distSq < minDistSq && distSq > 0.00001) {
            const dist = Math.sqrt(distSq);
            const overlap = minDist - dist;
            const nx = dx / dist;
            const nz = dz / dist;

            // Direct positional shift: push both lotuses apart equally so they never overlap
            fA.x -= nx * overlap * 0.5;
            fA.z -= nz * overlap * 0.5;
            fB.x += nx * overlap * 0.5;
            fB.z += nz * overlap * 0.5;

            // Momentum transfer: lotuses shift each other with water drag wake
            if (pass === 0) {
              const impulse = overlap * 18.0 * dt;
              fA.vx -= nx * impulse;
              fA.vz -= nz * impulse;
              fB.vx += nx * impulse;
              fB.vz += nz * impulse;
            }
          }
        }

        // Boundary constraints: keep inside pond and outside obstacles
        const centerDist = Math.hypot(fA.x, fA.z);
        if (centerDist < 2.1) {
          const angle = Math.atan2(fA.z, fA.x);
          fA.x = Math.cos(angle) * 2.1;
          fA.z = Math.sin(angle) * 2.1;
        } else if (centerDist > pondRadius - 1.1) {
          const angle = Math.atan2(fA.z, fA.x);
          fA.x = Math.cos(angle) * (pondRadius - 1.1);
          fA.z = Math.sin(angle) * (pondRadius - 1.1);
        }

        const dWord = Math.hypot(fA.x, fA.z - (-4.8));
        if (dWord < 2.5) {
          const angle = Math.atan2(fA.z - (-4.8), fA.x);
          fA.x = Math.cos(angle) * 2.5;
          fA.z = -4.8 + Math.sin(angle) * 2.5;
        }
      }
    }

    // ==========================================
    // 3. RENDER / MATRIX UPDATE: Main Ghibli Lotuses
    // ==========================================
    if (
      pinkMeshRef.current &&
      blueMeshRef.current &&
      yellowMeshRef.current &&
      padMeshRef.current &&
      shadowMeshRef.current &&
      glowMeshRef.current
    ) {
      for (let i = 0; i < FLOWER_COUNT; i++) {
        const f = flowers[i];

        // Natural Water Bobbing & Wave Tilt
        const bobY = 0.015 + Math.sin(t * 1.8 + f.phase) * 0.012;
        const tiltX = Math.sin(t * 1.4 + f.phase) * 0.055 + f.vz * 0.12;
        const tiltZ = Math.cos(t * 1.3 + f.phase) * 0.055 - f.vx * 0.12;

        // Update Ghibli Lotus Matrix
        dummy.position.set(f.x, bobY, f.z);
        dummy.rotation.set(tiltX, f.rotY + Math.sin(t * 0.5 + f.phase) * 0.15, tiltZ);
        dummy.scale.setScalar(f.scale);
        dummy.updateMatrix();

        if (f.variantIndex === 0) {
          pinkMeshRef.current.setMatrixAt(f.vIndex, dummy.matrix);
        } else if (f.variantIndex === 1) {
          blueMeshRef.current.setMatrixAt(f.vIndex, dummy.matrix);
        } else {
          yellowMeshRef.current.setMatrixAt(f.vIndex, dummy.matrix);
        }

        // Update V-Notched Lily Pad & Soft Contact Shadow
        if (f.hasPad) {
          dummy.position.set(f.x + f.padOffsetX, bobY - 0.008, f.z + f.padOffsetZ);
          dummy.rotation.set(0, f.rotY, 0);
          dummy.scale.setScalar(f.scale * 0.92);
          dummy.updateMatrix();
          padMeshRef.current.setMatrixAt(i, dummy.matrix);

          // Subtle Dark Contact Shadow at y = 0.003
          dummy.position.set(f.x + f.padOffsetX, 0.003, f.z + f.padOffsetZ);
          dummy.scale.setScalar(f.scale * 0.98);
          dummy.updateMatrix();
          shadowMeshRef.current.setMatrixAt(i, dummy.matrix);
        } else {
          dummy.position.set(0, -10, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          padMeshRef.current.setMatrixAt(i, dummy.matrix);
          shadowMeshRef.current.setMatrixAt(i, dummy.matrix);
        }

        // Update Directional Neonic Water Reflection slightly visible on one side of the water
        const reflX = f.x + f.padOffsetX + 0.12;
        const reflZ = f.z + f.padOffsetZ + 0.22;
        const glowPulse = 1.0 + Math.sin(t * 2.4 + f.phase) * 0.12;
        dummy.position.set(reflX, 0.005, reflZ);
        dummy.rotation.set(0, 0.25, 0);
        dummy.scale.set(f.scale * 1.15 * glowPulse, 1, f.scale * 1.35 * glowPulse);
        dummy.updateMatrix();
        glowMeshRef.current.setMatrixAt(i, dummy.matrix);
      }

      pinkMeshRef.current.instanceMatrix.needsUpdate = true;
      blueMeshRef.current.instanceMatrix.needsUpdate = true;
      yellowMeshRef.current.instanceMatrix.needsUpdate = true;
      padMeshRef.current.instanceMatrix.needsUpdate = true;
      shadowMeshRef.current.instanceMatrix.needsUpdate = true;
      glowMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    // ==========================================
    // 4. FLOATING MINI BLOSSOMS: Dynamics & Repulsion
    // ==========================================
    if (miniMeshRef.current) {
      for (let i = 0; i < MINI_BLOSSOM_COUNT; i++) {
        const m = minis[i];
        if (pPos && pPos.y < 1.3) {
          const dx = m.x - pPos.x;
          const dz = m.z - pPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.95 && dist > 0.001) {
            const strength = ((0.95 - dist) / 0.95) * 20.0 * dt;
            m.vx += (dx / dist) * strength;
            m.vz += (dz / dist) * strength;
          }
        }

        m.vx += (m.homeX - m.x) * 1.4 * dt;
        m.vz += (m.homeZ - m.z) * 1.4 * dt;
        const damping = Math.exp(-2.8 * dt);
        m.vx *= damping;
        m.vz *= damping;
        m.x += m.vx * dt;
        m.z += m.vz * dt;

        // Repel from nearby large lotuses so petals don't float inside lotus pads
        for (let j = 0; j < FLOWER_COUNT; j++) {
          const f = flowers[j];
          const dx = m.x - f.x;
          if (dx > 0.8 || dx < -0.8) continue;
          const dz = m.z - f.z;
          if (dz > 0.8 || dz < -0.8) continue;
          const distSq = dx * dx + dz * dz;
          const minDist = f.scale * 0.31 + m.scale * 0.12;
          if (distSq < minDist * minDist && distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const overlap = minDist - dist;
            const nx = dx / dist;
            const nz = dz / dist;
            m.x += nx * overlap;
            m.z += nz * overlap;
            m.vx += nx * overlap * 22.0 * dt;
            m.vz += nz * overlap * 22.0 * dt;
          }
        }

        dummy.position.set(m.x, 0.012 + Math.sin(t * 2.2 + m.phase) * 0.01, m.z);
        dummy.rotation.set(0, m.rotY + t * 0.25, 0);
        dummy.scale.setScalar(m.scale);
        dummy.updateMatrix();
        miniMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      miniMeshRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* 1. Directional Neonic Glow Reflections on One Side of the Water Surface (y = 0.005) */}
      <instancedMesh
        ref={glowMeshRef}
        args={[glowGeo, glowMat, FLOWER_COUNT]}
        frustumCulled={false}
      />

      {/* 2. Subtle Dark Contact Shadows on water surface beneath pads (y = 0.003) */}
      <instancedMesh
        ref={shadowMeshRef}
        args={[shadowGeo, shadowMat, FLOWER_COUNT]}
        frustumCulled={false}
      />

      {/* 3. Studio Ghibli V-Notched Lily Pads with Watercolor Gradients */}
      <instancedMesh
        ref={padMeshRef}
        args={[padGeo, padMat, FLOWER_COUNT]}
        frustumCulled={false}
      />

      {/* 4. Variant A: Rose Peony Ghibli Lotus Flowers (#e11d48 -> #ff69b4 -> #fff0f5) */}
      <instancedMesh
        ref={pinkMeshRef}
        args={[geoPink, ghibliFlowerMaterial, flowersPink.length]}
        frustumCulled={false}
      />

      {/* 5. Variant B: Hydrangea Periwinkle Ghibli Lotus Flowers (#1d4ed8 -> #38bdf8 -> #f0f9ff) */}
      <instancedMesh
        ref={blueMeshRef}
        args={[geoBlue, ghibliFlowerMaterial, flowersBlue.length]}
        frustumCulled={false}
      />

      {/* 6. Variant C: Sunset Buttercup Ghibli Lotus Flowers (#b45309 -> #fbbf24 -> #fffbeb) */}
      <instancedMesh
        ref={yellowMeshRef}
        args={[geoYellow, ghibliFlowerMaterial, flowersYellow.length]}
        frustumCulled={false}
      />

      {/* 7. Tiny Floating 5-Petal Ghibli Blossoms */}
      <instancedMesh
        ref={miniMeshRef}
        args={[miniGeo, ghibliFlowerMaterial, MINI_BLOSSOM_COUNT]}
        frustumCulled={false}
      />
    </group>
  );
}

// -------------------------------------------------------------
// Standalone LotusFlower Component (Used by FlowerWord & Shrines)
// -------------------------------------------------------------
const cachedVariantGeos = {};
export function getCachedVariantGeo(variantKey = 'pink') {
  const v = FLOWER_VARIANTS[variantKey] || FLOWER_VARIANTS.pink;
  if (!cachedVariantGeos[v.name]) {
    cachedVariantGeos[v.name] = createGhibliLotusGeometry(v.base, v.mid, v.tip);
  }
  return cachedVariantGeos[v.name];
}

export function LotusFlower({
  position = [0, 0.02, 0],
  scale = 1.45,
  variant = 'pink',
  withPad = true,
}) {
  const vData = FLOWER_VARIANTS[variant] || FLOWER_VARIANTS.pink;
  const geo = useMemo(() => getCachedVariantGeo(variant), [variant]);
  const padGeo = useMemo(() => createGhibliLilyPadGeometry(0.245, 32, 0.34), []);
  const glowTexture = useMemo(() => getDirectionalGlowTexture(), []);

  const flowerMat = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.26,
      metalness: 0.0,
      side: THREE.DoubleSide,
      flatShading: false,
    });
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #ifdef USE_COLOR
          totalEmissiveRadiance += vColor.rgb * 0.42;
        #endif`
      );
    };
    return mat;
  }, []);

  const padMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.42,
        metalness: 0.04,
        side: THREE.DoubleSide,
        flatShading: false,
      }),
    []
  );

  return (
    <group position={position} scale={scale}>
      {/* Directional Neonic Water Reflection slightly visible on one side of the water */}
      <mesh
        position={[0.10, -0.015, 0.20]}
        rotation={[-Math.PI / 2, 0, 0.25]}
      >
        <planeGeometry args={[0.72, 0.96]} />
        <meshBasicMaterial
          map={glowTexture}
          color={vData.neon}
          blending={THREE.AdditiveBlending}
          transparent
          opacity={0.42}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {withPad && (
        <>
          {/* Subtle Dark Contact Shadow on water */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.016, 0]}>
            <circleGeometry args={[0.28, 24]} />
            <meshBasicMaterial
              color="#122015"
              transparent
              opacity={0.44}
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>

          {/* Ghibli V-Notched Lily Pad */}
          <mesh position={[0.015, -0.01, 0.012]} geometry={padGeo} material={padMat} />
        </>
      )}

      {/* Studio Ghibli Flipped-Curvature Lotus Flower with Gouache Gradients & Pollen Cushion Core */}
      <mesh geometry={geo} material={flowerMat} />
    </group>
  );
}

// -------------------------------------------------------------
// Standalone LilyPad Component
// -------------------------------------------------------------
export function LilyPad({ position = [0, 0.012, 0], radius = 0.30, rotation = 0 }) {
  const padGeo = useMemo(() => createGhibliLilyPadGeometry(radius, 32, 0.34), [radius]);
  const padMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.42,
        metalness: 0.04,
        side: THREE.DoubleSide,
        flatShading: false,
      }),
    []
  );

  return (
    <group position={position} rotation={[0, rotation, 0]}>
      {/* Contact shadow */}
      <mesh position={[0, -0.007, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[radius * 1.08, 24]} />
        <meshBasicMaterial
          color="#122015"
          transparent
          opacity={0.44}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Ghibli V-Notched Lily Pad */}
      <mesh geometry={padGeo} material={padMat} />
    </group>
  );
}

// -------------------------------------------------------------
// Floating Twilight Fireflies
// -------------------------------------------------------------
export function FloatingFireflies({ count = 20 }) {
  const pointsRef = useRef();

  const fireflies = useMemo(() => {
    return Array.from({ length: count }, () => ({
      originX: (Math.random() - 0.5) * 26,
      originZ: (Math.random() - 0.5) * 26,
      baseY: 0.35 + Math.random() * 0.75,
      speed: 0.6 + Math.random() * 0.8,
      phase: Math.random() * Math.PI * 2,
      radius: 0.6 + Math.random() * 1.4,
    }));
  }, [count]);

  useFrame((state) => {
    if (pointsRef.current) {
      const t = state.clock.getElapsedTime();
      pointsRef.current.children.forEach((mesh, idx) => {
        const f = fireflies[idx];
        const angle = t * f.speed + f.phase;
        mesh.position.x = f.originX + Math.cos(angle) * f.radius;
        mesh.position.z = f.originZ + Math.sin(angle) * f.radius;
        mesh.position.y = f.baseY + Math.sin(t * 2 + f.phase) * 0.18;
        const pulse = 0.7 + Math.sin(t * 4 + f.phase) * 0.35;
        mesh.scale.set(pulse, pulse, pulse);
      });
    }
  });

  return (
    <group ref={pointsRef}>
      {fireflies.map((_, idx) => (
        <mesh key={idx} position={[0, 0, 0]}>
          <boxGeometry args={[0.05, 0.05, 0.05]} />
          <meshBasicMaterial color="#fef08a" />
        </mesh>
      ))}
    </group>
  );
}

export function SubmergedRiverbedStones() {
  return null;
}

export function LotusCluster() {
  return null;
}

export default PondFlora;
