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
// 1. High-Definition Studio Ghibli Fish Geometry
// Features: Plump drop belly, operculum gill slit, rounded lips,
// 3D white/dark eyes, fluted fan tail, spined dorsal & flared paddle fins
// -------------------------------------------------------------
function createGhibliFishGeometry() {
  const parts = [];

  // 1. Plump Rounded-Belly Body with Operculum Gill Crease
  const bodyGeo = new THREE.SphereGeometry(0.062, 14, 12);
  const pos = bodyGeo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const zNorm = z / 0.062;

    if (z < 0) {
      z *= 2.1;
      const taper = 1.0 - Math.pow(Math.abs(zNorm), 1.4) * 0.72;
      x *= Math.max(0.25, taper);
      y *= Math.max(0.28, taper);
    } else {
      z *= 1.35;
      x *= 0.92;
      // Operculum / gill slit indentation around z ≈ 0.012 to 0.032
      if (z > 0.012 && z < 0.034 && Math.abs(x) > 0.032) {
        x *= 0.94;
      }
    }

    // Belly rounding: expand the lower half (y < 0) into a plump, rounded drop belly
    if (y < 0) {
      const midBelly = Math.max(0, 1.0 - Math.abs(zNorm - 0.2) * 1.1);
      y *= (1.28 + midBelly * 0.42);
    } else {
      y *= 0.92;
    }

    x *= 0.78;
    pos.setXYZ(i, x, y, z);
  }
  bodyGeo.computeVertexNormals();

  const bodyNonIndexed = bodyGeo.toNonIndexed();
  delete bodyNonIndexed.attributes.uv;

  // Body vertex colors (neutral base 1.0, belly shaded in fragment shader)
  const bodyColors = new Float32Array(bodyNonIndexed.attributes.position.count * 3);
  const bodyPos = bodyNonIndexed.attributes.position;
  for (let i = 0; i < bodyPos.count; i++) {
    const y = bodyPos.getY(i);
    const isBelly = y < -0.015;
    const factor = isBelly ? 0.82 : 1.0;
    bodyColors[i * 3]     = factor;
    bodyColors[i * 3 + 1] = factor * 1.02;
    bodyColors[i * 3 + 2] = factor * 1.08;
  }
  bodyNonIndexed.setAttribute('color', new THREE.BufferAttribute(bodyColors, 3));
  parts.push(bodyNonIndexed);

  // 2. Cute Rounded Ghibli Snout & Lips (+Z)
  const lipGeo = new THREE.SphereGeometry(0.018, 8, 6).toNonIndexed();
  delete lipGeo.attributes.uv;
  lipGeo.scale(1.1, 0.65, 0.8);
  lipGeo.translate(0.0, -0.010, 0.082);
  const lipColors = new Float32Array(lipGeo.attributes.position.count * 3);
  for (let i = 0; i < lipColors.length; i += 3) {
    lipColors[i] = 1.15; lipColors[i + 1] = 1.10; lipColors[i + 2] = 1.05;
  }
  lipGeo.setAttribute('color', new THREE.BufferAttribute(lipColors, 3));
  parts.push(lipGeo);

  // 3. Expressive 3D Ghibli Eyes on Sides of Head
  // Sclera (White eye dome) & Dark Pupils
  [-1, 1].forEach((side) => {
    const sclera = new THREE.SphereGeometry(0.014, 8, 8).toNonIndexed();
    delete sclera.attributes.uv;
    sclera.scale(0.65, 1.0, 1.0);
    sclera.translate(side * 0.046, 0.020, 0.052);
    const scleraColors = new Float32Array(sclera.attributes.position.count * 3);
    for (let i = 0; i < scleraColors.length; i += 3) {
      scleraColors[i] = 2.0; scleraColors[i + 1] = 2.0; scleraColors[i + 2] = 2.0; // bright white eye
    }
    sclera.setAttribute('color', new THREE.BufferAttribute(scleraColors, 3));
    parts.push(sclera);

    // Dark Pupil with Ghibli iris contrast
    const pupil = new THREE.SphereGeometry(0.0085, 6, 6).toNonIndexed();
    delete pupil.attributes.uv;
    pupil.scale(0.65, 1.0, 1.0);
    pupil.translate(side * 0.053, 0.020, 0.054);
    const pupilColors = new Float32Array(pupil.attributes.position.count * 3);
    for (let i = 0; i < pupilColors.length; i += 3) {
      pupilColors[i] = 0.06; pupilColors[i + 1] = 0.06; pupilColors[i + 2] = 0.08; // deep dark pupil
    }
    pupil.setAttribute('color', new THREE.BufferAttribute(pupilColors, 3));
    parts.push(pupil);
  });

  // 4. Multi-Ray Fluted Flowing Fan Tail Fin at -Z
  // Sculpted with 4 fluted lobes and pearlescent trailing tips
  const tailGeo = new THREE.BufferGeometry();
  const tailVerts = new Float32Array([
    // Ray 1 (Upper dorsal lobe)
    0.0, 0.005, -0.11,
    0.024, 0.082, -0.22,
    0.008, 0.048, -0.24,

    0.0, 0.005, -0.11,
    -0.024, 0.082, -0.22,
    -0.008, 0.048, -0.24,

    // Ray 2 (Upper-mid lobe)
    0.0, 0.002, -0.11,
    0.016, 0.046, -0.24,
    0.0, 0.018, -0.26,

    0.0, 0.002, -0.11,
    -0.016, 0.046, -0.24,
    0.0, 0.018, -0.26,

    // Ray 3 (Lower-mid lobe)
    0.0, -0.002, -0.11,
    0.0, 0.018, -0.26,
    0.018, -0.038, -0.24,

    0.0, -0.002, -0.11,
    0.0, 0.018, -0.26,
    -0.018, -0.038, -0.24,

    // Ray 4 (Lower ventral lobe)
    0.0, -0.005, -0.11,
    0.022, -0.074, -0.22,
    0.0, -0.015, -0.13,

    0.0, -0.005, -0.11,
    -0.022, -0.074, -0.22,
    0.0, -0.015, -0.13,
  ]);
  tailGeo.setAttribute('position', new THREE.BufferAttribute(tailVerts, 3));
  tailGeo.computeVertexNormals();

  const tailColors = new Float32Array(tailVerts.length);
  for (let i = 0; i < tailColors.length; i += 9) {
    tailColors[i] = 0.95; tailColors[i + 1] = 0.95; tailColors[i + 2] = 0.95;
    // Radiant pearlescent fin tips
    tailColors[i + 3] = 1.45; tailColors[i + 4] = 1.45; tailColors[i + 5] = 1.45;
    tailColors[i + 6] = 1.35; tailColors[i + 7] = 1.35; tailColors[i + 8] = 1.35;
  }
  tailGeo.setAttribute('color', new THREE.BufferAttribute(tailColors, 3));
  parts.push(tailGeo);

  // 5. Arched Multi-Segment Dorsal Fin on back (+Y) with leading spine
  const dorsalGeo = new THREE.BufferGeometry();
  const dorsalVerts = new Float32Array([
    // Front spine
    0.0, 0.044, 0.035,
    0.004, 0.102, -0.025,
    0.0, 0.040, -0.020,

    0.0, 0.044, 0.035,
    -0.004, 0.102, -0.025,
    0.0, 0.040, -0.020,

    // Trailing sail
    0.0, 0.040, -0.020,
    0.004, 0.102, -0.025,
    0.0, 0.032, -0.085,

    0.0, 0.040, -0.020,
    -0.004, 0.102, -0.025,
    0.0, 0.032, -0.085,
  ]);
  dorsalGeo.setAttribute('position', new THREE.BufferAttribute(dorsalVerts, 3));
  dorsalGeo.computeVertexNormals();

  const dorsalColors = new Float32Array(dorsalVerts.length);
  for (let i = 0; i < dorsalColors.length; i += 9) {
    dorsalColors[i] = 0.95; dorsalColors[i + 1] = 0.95; dorsalColors[i + 2] = 0.95;
    dorsalColors[i + 3] = 1.42; dorsalColors[i + 4] = 1.42; dorsalColors[i + 5] = 1.42;
    dorsalColors[i + 6] = 0.95; dorsalColors[i + 7] = 0.95; dorsalColors[i + 8] = 0.95;
  }
  dorsalGeo.setAttribute('color', new THREE.BufferAttribute(dorsalColors, 3));
  parts.push(dorsalGeo);

  // 6. Sculpted Flared Pectoral Side Fins with 2 ray facets each & Pelvic Fins
  const finGeo = new THREE.BufferGeometry();
  const finVerts = new Float32Array([
    // Right pectoral leading ray (spreads out to x = +0.124m)
    0.035, -0.012, 0.045,
    0.124, -0.022, -0.010,
    0.075, -0.018, -0.025,

    // Right pectoral trailing ray
    0.035, -0.012, 0.045,
    0.075, -0.018, -0.025,
    0.030, -0.016, -0.045,

    // Left pectoral leading ray (spreads out to x = -0.124m)
    -0.035, -0.012, 0.045,
    -0.124, -0.022, -0.010,
    -0.075, -0.018, -0.025,

    // Left pectoral trailing ray
    -0.035, -0.012, 0.045,
    -0.075, -0.018, -0.025,
    -0.030, -0.016, -0.045,

    // Right pelvic fin (under belly)
    0.022, -0.052, -0.01,
    0.062, -0.078, -0.06,
    0.016, -0.046, -0.065,

    // Left pelvic fin (under belly)
    -0.022, -0.052, -0.01,
    -0.062, -0.078, -0.06,
    -0.016, -0.046, -0.065,
  ]);
  finGeo.setAttribute('position', new THREE.BufferAttribute(finVerts, 3));
  finGeo.computeVertexNormals();

  const finColors = new Float32Array(finVerts.length);
  for (let i = 0; i < finColors.length; i += 9) {
    finColors[i] = 0.95; finColors[i + 1] = 0.95; finColors[i + 2] = 0.95;
    finColors[i + 3] = 1.45; finColors[i + 4] = 1.45; finColors[i + 5] = 1.45;
    finColors[i + 6] = 1.15; finColors[i + 7] = 1.15; finColors[i + 8] = 1.15;
  }
  finGeo.setAttribute('color', new THREE.BufferAttribute(finColors, 3));
  parts.push(finGeo);

  const merged = mergeGeometries(parts, false);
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
      const dtStep = 0.05;
      const nextAngle = (t + dtStep) * c.speed * f.speedMult;
      const ncx = c.center[0] + Math.cos(nextAngle) * c.radiusX + Math.sin(nextAngle * 2.0) * 0.45;
      const ncz = c.center[1] + Math.sin(nextAngle) * c.radiusZ + Math.cos(nextAngle * 2.0) * 0.35;
      const vx = ncx - cx;
      const vz = ncz - cz;

      // 2. Position within the cloud
      const posX = cx + f.offsetX;
      const posZ = cz + f.offsetZ;
      const posY = c.baseDepth + f.offsetY + Math.sin(t * 1.1 + f.phase) * 0.016;

      // 3. Relaxed, Graceful Swimming Dynamics:
      // Tail-wiggling frequency (4.4 rad/s) & gentle banking roll (2.2 rad/s)
      const heading = Math.atan2(vx, vz);
      const yawWiggle = Math.sin(t * 4.4 + f.phase) * 0.15;
      const rollBank = Math.sin(t * 2.2 + f.phase) * 0.06;

      // Update 3D Plump Fish Body
      dummy.position.set(posX, posY, posZ);
      dummy.rotation.set(rollBank, heading + yawWiggle, 0);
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
