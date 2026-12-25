import React, { useMemo, useRef, useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Float, Html } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPillarClimbers } from './gateClimbers';

// Shared architectural palette — classic Studio Ghibli vermilion & dark slate-indigo temple gate
const COLORS = {
  vermilion: '#b63122',
  vermilionDark: '#872017',
  timberDark: '#31211d',
  roofTile: '#262938',
  roofRidge: '#1c1f2b',
  plaster: '#efe2c9',
  stone: '#483f37',
  stoneBase: '#5d534a',
  gold: '#e5b547',
  bronze: '#2e2623',
};

// Normalize any geometry before merging so attributes match (position + normal only, non-indexed)
function normalizeForMerge(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (geo.index) geo.dispose();
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (g.attributes.color) g.deleteAttribute('color');
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

function addPart(bucket, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = normalizeForMerge(geo);
  if (rx || ry || rz) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
    g.applyMatrix4(m);
  }
  if (x || y || z) g.translate(x, y, z);
  bucket.push(g);
  geo.dispose();
}

function finalizeBucket(bucket) {
  if (!bucket.length) return null;
  const merged = mergeGeometries(bucket, false);
  bucket.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

// Procedural curved traditional Japanese hipped roof (sori upturned eaves + concave slope)
function createCurvedRoofGeometry(bottomW, bottomD, topW, topD, height, curveLift = 0.22, segX = 14, segZ = 9) {
  const positions = [];
  const indices = [];

  const getRoofPt = (u, v) => {
    const au = Math.abs(u);
    const av = Math.abs(v);
    const ridgeFrac = Math.max(
      av,
      Math.max(0, (au - topW / bottomW) / Math.max(0.001, 1 - topW / bottomW))
    );
    const t = THREE.MathUtils.clamp(ridgeFrac, 0, 1);
    const x = u * (bottomW * 0.5);
    const z = v * (bottomD * 0.5);
    const slope = Math.pow(1 - t, 1.38);
    const corner = Math.pow(au, 2.2) * Math.pow(av, 1.6);
    const edgeLift = Math.pow(au, 2.6) * 0.08;
    const y = slope * height + (corner * curveLift + edgeLift) * t;
    return [x, y, z];
  };

  for (let iz = 0; iz <= segZ; iz++) {
    const v = (iz / segZ) * 2 - 1;
    for (let ix = 0; ix <= segX; ix++) {
      const u = (ix / segX) * 2 - 1;
      positions.push(...getRoofPt(u, v));
    }
  }

  const row = segX + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * row + ix;
      const b = a + 1;
      const c = (iz + 1) * row + ix;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // Thickened underside soffit so upturned eaves look solid from low angles
  const offset = positions.length / 3;
  const thickness = 0.085;
  for (let iz = 0; iz <= segZ; iz++) {
    const v = (iz / segZ) * 2 - 1;
    for (let ix = 0; ix <= segX; ix++) {
      const u = (ix / segX) * 2 - 1;
      const [x, y, z] = getRoofPt(u, v);
      positions.push(x, y - thickness, z);
    }
  }
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = offset + iz * row + ix;
      const b = a + 1;
      const c = offset + (iz + 1) * row + ix;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const addEdgeQuad = (i0, i1) => {
    const b0 = offset + i0;
    const b1 = offset + i1;
    indices.push(i0, b0, i1, i1, b0, b1);
  };
  for (let ix = 0; ix < segX; ix++) {
    addEdgeQuad(ix, ix + 1);
    addEdgeQuad(segZ * row + ix + 1, segZ * row + ix);
  }
  for (let iz = 0; iz < segZ; iz++) {
    addEdgeQuad((iz + 1) * row, iz * row);
    addEdgeQuad(iz * row + segX, (iz + 1) * row + segX);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Oval ribbed Japanese washi-paper hanging lantern (chōchin) body
function createLanternBodyGeometry() {
  const pts = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = (t - 0.5) * 0.54;
    const env = Math.sin(t * Math.PI);
    const rib = Math.sin(t * Math.PI * 10) * 0.008;
    const r = 0.11 + Math.pow(env, 0.72) * 0.135 + rib;
    pts.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(pts, 16);
  geo.computeVertexNormals();
  return geo;
}

// Shared module-level cache: merges all static Rōmon geometry by material
// Cuts ~62 draw calls/gate down to ~10 static draw calls/gate (identical visuals!)
let sharedAssets = null;
function getSharedRomonAssets() {
  if (sharedAssets) return sharedAssets;

  const b = {
    stone: [],
    stoneBase: [],
    bronze: [],
    vermilion: [],
    vermilionDark: [],
    timberDark: [],
    plaster: [],
    roofTile: [],
    roofRidge: [],
    gold: [],
    vineStem: [],
    vineLeaf: [],
    vineBud: [],
  };

  // Mid-tier buckets (skips tiny balusters, lattice, mullions, and bronze collars for fast distant rendering)
  const midVermilion = [];
  const midRoof = [];
  const midPlaster = [];
  const midVine = [];

  // 1. Submerged stone foundations
  [-0.98, 0.98].forEach((px) => {
    addPart(b.stone, new THREE.BoxGeometry(0.72, 0.90, 1.38), px, -0.45, 0);
    addPart(b.stoneBase, new THREE.BoxGeometry(0.64, 0.14, 1.28), px, 0.06, 0);
  });

  // 2. Lower pillars, bronze collars & capitals
  const pillarPositions = [
    [-0.98, -0.44],
    [0.98, -0.44],
    [-0.98, 0.44],
    [0.98, 0.44],
  ];
  pillarPositions.forEach(([px, pz], idx) => {
    addPart(b.bronze, new THREE.CylinderGeometry(0.135, 0.155, 0.18, 10), px, 0.15, pz);
    addPart(b.vermilion, new THREE.CylinderGeometry(0.105, 0.118, 2.04, 12), px, 1.18, pz);
    addPart(b.gold, new THREE.CylinderGeometry(0.125, 0.115, 0.07, 10), px, 2.12, pz);
    addPart(midVermilion, new THREE.CylinderGeometry(0.11, 0.125, 2.94, 6), px, 0.62, pz);

    // Climbing ivy vines wrapping tightly from waterline up to 40% of gate height (~1.86m)
    const climbers = buildPillarClimbers({
      yStart: 0.04,
      yEnd: 1.86,
      radiusAtY: (y) => {
        if (y < 0.25) return THREE.MathUtils.lerp(0.158, 0.136, Math.max(0, (y - 0.06) / 0.19));
        return THREE.MathUtils.lerp(0.118, 0.106, Math.min(1, (y - 0.16) / 2.04));
      },
      strandCount: 2,
      stemRadius: 0.013,
      leafSize: 0.135,
      leavesPerStrand: 24,
      turns: 2.0,
      seed: 1.7 + idx * 3.1,
      budCount: 4,
    });
    const st = climbers.stemGeo;
    st.translate(px, 0, pz);
    b.vineStem.push(st);
    const lf = climbers.leafGeo;
    lf.translate(px, 0, pz);
    b.vineLeaf.push(lf);
    if (climbers.budGeo) {
      climbers.budGeo.translate(px, 0, pz);
      b.vineBud.push(climbers.budGeo);
    }

    // Subtle mid-tier leafy sleeve up to 40% height so LOD swaps have zero pop
    addPart(midVine, new THREE.CylinderGeometry(0.135, 0.162, 1.76, 6), px, 0.90, pz);
  });

  // Lower cross-beams
  [-0.44, 0.44].forEach((pz) => {
    addPart(b.vermilionDark, new THREE.BoxGeometry(2.56, 0.16, 0.18), 0, 2.05, pz);
    addPart(b.vermilion, new THREE.BoxGeometry(2.94, 0.13, 0.22), 0, 2.24, pz);
  });
  addPart(midVermilion, new THREE.BoxGeometry(2.85, 0.22, 1.05), 0, 2.14, 0);

  // Side rails & decorative lattice
  [-0.98, 0.98].forEach((px) => {
    addPart(b.vermilionDark, new THREE.BoxGeometry(0.16, 0.15, 1.12), px, 2.05, 0);
    addPart(b.timberDark, new THREE.BoxGeometry(0.10, 0.12, 0.88), px, 1.08, 0);
    [-0.22, 0, 0.22].forEach((lz) => {
      addPart(b.vermilionDark, new THREE.BoxGeometry(0.045, 0.86, 0.05), px, 1.56, lz);
    });
  });

  // Central lantern beam & plaque
  addPart(b.timberDark, new THREE.BoxGeometry(2.10, 0.12, 0.24), 0, 2.18, 0);
  addPart(b.gold, new THREE.BoxGeometry(0.48, 0.62, 0.05), 0, 1.98, 0.56);
  addPart(b.timberDark, new THREE.BoxGeometry(0.38, 0.52, 0.04), 0, 1.98, 0.578);

  // 3. Lower curved skirt roof
  addPart(b.roofTile, createCurvedRoofGeometry(3.75, 2.05, 1.55, 0.25, 0.58, 0.22, 12, 8), 0, 2.24, 0);
  addPart(midRoof, createCurvedRoofGeometry(3.70, 2.00, 1.55, 0.28, 0.56, 0.18, 6, 4), 0, 2.24, 0);

  // 4. Upper balcony deck, railings, balusters & finials
  addPart(b.timberDark, new THREE.BoxGeometry(2.92, 0.12, 1.58), 0, 2.52, 0);
  const frontBalusters = [-1.25, -0.94, -0.63, -0.31, 0, 0.31, 0.63, 0.94, 1.25];
  const sideBalusters = [-0.62, -0.31, 0, 0.31, 0.62];

  [-0.74, 0.74].forEach((bz) => {
    addPart(b.vermilion, new THREE.BoxGeometry(2.98, 0.06, 0.075), 0, 2.92, bz);
    addPart(b.vermilionDark, new THREE.BoxGeometry(2.86, 0.045, 0.055), 0, 2.76, bz);
    frontBalusters.forEach((bx) => {
      addPart(b.vermilion, new THREE.BoxGeometry(0.045, 0.34, 0.045), bx, 2.75, bz);
    });
  });
  [-1.42, 1.42].forEach((bx) => {
    addPart(b.vermilion, new THREE.BoxGeometry(0.075, 0.06, 1.58), bx, 2.92, 0);
    addPart(b.vermilionDark, new THREE.BoxGeometry(0.055, 0.045, 1.48), bx, 2.76, 0);
    sideBalusters.forEach((bz) => {
      addPart(b.vermilion, new THREE.BoxGeometry(0.045, 0.34, 0.045), bx, 2.75, bz);
    });
  });
  [
    [-1.42, -0.74],
    [1.42, -0.74],
    [-1.42, 0.74],
    [1.42, 0.74],
  ].forEach(([gx, gz]) => {
    addPart(b.gold, new THREE.SphereGeometry(0.058, 8, 6), gx, 2.99, gz);
  });

  // Upper chamber plaster walls & corner pillars
  addPart(b.plaster, new THREE.BoxGeometry(2.22, 0.80, 1.06), 0, 2.98, 0);
  addPart(midPlaster, new THREE.BoxGeometry(2.24, 0.86, 1.08), 0, 2.98, 0);
  addPart(midVermilion, new THREE.BoxGeometry(2.94, 0.24, 1.58), 0, 2.66, 0);
  [
    [-1.12, -0.54],
    [1.12, -0.54],
    [-1.12, 0.54],
    [1.12, 0.54],
  ].forEach(([px, pz]) => {
    addPart(b.vermilion, new THREE.CylinderGeometry(0.075, 0.082, 0.88, 8), px, 3.00, pz);
  });
  [-0.565, 0.565].forEach((mz) => {
    addPart(b.timberDark, new THREE.BoxGeometry(0.62, 0.04, 0.035), 0, 2.98, mz);
    addPart(b.timberDark, new THREE.BoxGeometry(0.04, 0.48, 0.035), 0, 2.98, mz);
  });

  // Stepped bracket cornice
  addPart(b.vermilionDark, new THREE.BoxGeometry(2.52, 0.14, 1.32), 0, 3.40, 0);
  addPart(b.vermilion, new THREE.BoxGeometry(2.92, 0.10, 1.58), 0, 3.51, 0);
  addPart(midVermilion, new THREE.BoxGeometry(2.85, 0.18, 1.50), 0, 3.45, 0);

  // 5. Grand upper curved roof, ridge & finials
  addPart(b.roofTile, createCurvedRoofGeometry(4.55, 2.60, 1.85, 0.28, 1.02, 0.34, 14, 9), 0, 3.44, 0);
  addPart(midRoof, createCurvedRoofGeometry(4.50, 2.55, 1.85, 0.28, 1.00, 0.28, 6, 4), 0, 3.44, 0);
  addPart(b.roofRidge, new THREE.BoxGeometry(2.10, 0.16, 0.24), 0, 4.46, 0);
  addPart(midRoof, new THREE.BoxGeometry(2.12, 0.20, 0.26), 0, 4.46, 0);
  addPart(b.gold, new THREE.BoxGeometry(1.92, 0.04, 0.06), 0, 4.56, 0);
  [-1.08, 1.08].forEach((rx) => {
    addPart(b.roofRidge, new THREE.BoxGeometry(0.16, 0.24, 0.28), rx, 4.52, 0);
    addPart(
      b.gold,
      new THREE.ConeGeometry(0.085, 0.24, 6),
      rx + (rx > 0 ? 0.08 : -0.08),
      4.68,
      0,
      0,
      0,
      rx > 0 ? -0.35 : 0.35
    );
  });

  // Static bronze parts of the swaying lantern merged separately
  const lanternCapBucket = [];
  addPart(lanternCapBucket, new THREE.CylinderGeometry(0.016, 0.016, 0.44, 6), 0, -0.22, 0);
  addPart(lanternCapBucket, new THREE.CylinderGeometry(0.08, 0.15, 0.08, 10), 0, -0.46, 0);
  addPart(lanternCapBucket, new THREE.CylinderGeometry(0.145, 0.09, 0.07, 10), 0, -1.02, 0);

  const geos = {
    stone: finalizeBucket(b.stone),
    stoneBase: finalizeBucket(b.stoneBase),
    bronze: finalizeBucket(b.bronze),
    vermilion: finalizeBucket(b.vermilion),
    vermilionDark: finalizeBucket(b.vermilionDark),
    timberDark: finalizeBucket(b.timberDark),
    plaster: finalizeBucket(b.plaster),
    roofTile: finalizeBucket(b.roofTile),
    roofRidge: finalizeBucket(b.roofRidge),
    gold: finalizeBucket(b.gold),
    vineStem: mergeGeometries(b.vineStem, false),
    vineLeaf: mergeGeometries(b.vineLeaf, false),
    vineBud: b.vineBud.length ? mergeGeometries(b.vineBud, false) : null,
    midVermilion: finalizeBucket(midVermilion),
    midRoof: finalizeBucket(midRoof),
    midPlaster: finalizeBucket(midPlaster),
    midVine: finalizeBucket(midVine),
    lanternBody: createLanternBodyGeometry(),
    lanternCaps: finalizeBucket(lanternCapBucket),
    lanternGoldRing: new THREE.SphereGeometry(0.036, 6, 6),
    lanternTassel: new THREE.ConeGeometry(0.042, 0.24, 6),
    windowGlow: new THREE.BoxGeometry(0.56, 0.44, 0.03),
  };

  // Clean up temporary climber per-leg buffers after merging
  b.vineStem.forEach((p) => p.dispose());
  b.vineLeaf.forEach((p) => p.dispose());
  b.vineBud.forEach((p) => p.dispose());

  const mats = {
    vermilion: new THREE.MeshStandardMaterial({ color: COLORS.vermilion, roughness: 0.52, metalness: 0.08 }),
    vermilionDark: new THREE.MeshStandardMaterial({ color: COLORS.vermilionDark, roughness: 0.58, metalness: 0.08 }),
    timberDark: new THREE.MeshStandardMaterial({ color: COLORS.timberDark, roughness: 0.72 }),
    roofTile: new THREE.MeshStandardMaterial({ color: COLORS.roofTile, roughness: 0.46, metalness: 0.24, side: THREE.DoubleSide }),
    roofRidge: new THREE.MeshStandardMaterial({ color: COLORS.roofRidge, roughness: 0.42, metalness: 0.32 }),
    plaster: new THREE.MeshStandardMaterial({ color: COLORS.plaster, roughness: 0.85 }),
    stone: new THREE.MeshStandardMaterial({ color: COLORS.stone, roughness: 0.90 }),
    stoneBase: new THREE.MeshStandardMaterial({ color: COLORS.stoneBase, roughness: 0.82 }),
    gold: new THREE.MeshStandardMaterial({ color: COLORS.gold, roughness: 0.26, metalness: 0.82 }),
    bronze: new THREE.MeshStandardMaterial({ color: COLORS.bronze, roughness: 0.42, metalness: 0.65 }),
    vineStem: new THREE.MeshStandardMaterial({ color: '#3b4a2b', roughness: 0.88 }),
    vineLeaf: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide }),
    vineBud: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }),
    // Cheap Lambert materials for mid-distance LOD tier
    midVermilion: new THREE.MeshLambertMaterial({ color: COLORS.vermilion }),
    midRoof: new THREE.MeshLambertMaterial({ color: COLORS.roofTile, side: THREE.DoubleSide }),
    midPlaster: new THREE.MeshLambertMaterial({ color: COLORS.plaster }),
    midVine: new THREE.MeshLambertMaterial({ color: '#4c7034', transparent: true, opacity: 0.78 }),
  };

  sharedAssets = { geos, mats };
  return sharedAssets;
}

const _gateWorldPos = new THREE.Vector3();

export function RomonGate({ section, isActive, playerRef }) {
  const { camera } = useThree();
  const rootRef = useRef();
  const highGroupRef = useRef();
  const midGroupRef = useRef();
  const ringRef = useRef();
  const innerRingRef = useRef();
  const lanternSwingRef = useRef();
  const lanternLightRef = useRef();
  const frameRef = useRef(0);

  const isMobile = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(
      window.matchMedia?.('(pointer: coarse)').matches ||
      (navigator?.maxTouchPoints || 0) > 1
    );
  }, []);

  const assets = useMemo(() => getSharedRomonAssets(), []);
  const [x, , z] = section.position;
  const facingYaw = useMemo(() => Math.atan2(-x, -z), [x, z]);
  const phase = useMemo(() => x * 0.31 + z * 0.19, [x, z]);

  // Unique warm glowing lantern material tinted softly with the section's accent color
  const lanternMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#fff6e0',
        emissive: section.color,
        emissiveIntensity: 1.9,
        roughness: 0.32,
        metalness: 0.02,
      }),
    [section.color]
  );

  const lanternTasselMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: COLORS.vermilionDark,
        emissive: section.color,
        emissiveIntensity: 0.18,
        roughness: 0.72,
      }),
    [section.color]
  );

  useEffect(() => {
    lanternMat.emissiveIntensity = isActive ? 2.85 : 1.9;
  }, [isActive, lanternMat]);

  useEffect(() => {
    return () => {
      lanternMat.dispose();
      lanternTasselMat.dispose();
    };
  }, [lanternMat, lanternTasselMat]);

  const isHighRef = useRef(true);
  // Subtle LOD & pointLight culling (laptop runs 20% gentler thresholds than mobile: ×1.2)
  const midDist = isMobile ? 19.5 : 23.4;
  const lightMaxDist = isMobile ? 22.0 : 26.4;

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    frameRef.current++;

    if (ringRef.current) {
      const s = 1 + Math.sin(t * 2 + phase) * 0.045;
      ringRef.current.scale.set(s, s, 1);
    }
    if (innerRingRef.current) {
      innerRingRef.current.rotation.z = t * 0.35;
    }

    // Distance-based LOD driven by whichever is closer: the character OR the camera
    // Ensures gates stay crystal-clear when the character is near even while zoomed out!
    _gateWorldPos.set(x, 1.8, z);
    const camDist = camera.position.distanceTo(_gateWorldPos);
    const pDist = playerRef?.current
      ? Math.hypot(playerRef.current.x - x, playerRef.current.z - z)
      : camDist;
    const focusDist = Math.min(camDist, pDist);
    if (frameRef.current % 4 === 1 && highGroupRef.current && midGroupRef.current) {
      if (isActive) {
        isHighRef.current = true;
      } else if (isHighRef.current && focusDist > midDist + 2.5) {
        isHighRef.current = false;
      } else if (!isHighRef.current && focusDist < midDist - 1.5) {
        isHighRef.current = true;
      }
      highGroupRef.current.visible = isHighRef.current;
      midGroupRef.current.visible = !isHighRef.current;
    }

    // Sway the central hanging lantern smoothly
    if (lanternSwingRef.current) {
      lanternSwingRef.current.rotation.z = Math.sin(t * 1.45 + phase) * 0.085;
      lanternSwingRef.current.rotation.x = Math.cos(t * 1.08 + phase * 1.3) * 0.055;
    }

    // Smart lighting LOD with wide subtle 9.5u bloom fade (zero brightness step on approach!)
    if (lanternLightRef.current) {
      const activeLight = focusDist < lightMaxDist || isActive;
      lanternLightRef.current.visible = activeLight;
      if (activeLight) {
        const rawFade = THREE.MathUtils.clamp((lightMaxDist - focusDist) / 9.5, 0.0, 1.0);
        const fade = rawFade * rawFade * (3 - 2 * rawFade); // Smoothstep
        const base = isActive ? 3.0 : 2.1 * fade;
        lanternLightRef.current.intensity = base + Math.sin(t * 3.4 + phase) * 0.28 * fade;
      }
    }
  });

  const { geos, mats } = assets;

  return (
    <group ref={rootRef} position={[x, 0, z]}>
      {/* Water Glow Rings (preserved portfolio landmark beacon styling) */}
      <mesh ref={ringRef} position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.0, 2.35, 36]} />
        <meshBasicMaterial
          color={section.color}
          transparent
          opacity={isActive ? 0.95 : 0.6}
          side={THREE.DoubleSide}
        />
      </mesh>

      <mesh ref={innerRingRef} position={[0, 0.018, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.55, 1.7, 24]} />
        <meshBasicMaterial
          color="#ffd6a5"
          transparent
          opacity={isActive ? 0.85 : 0.4}
          side={THREE.DoubleSide}
        />
      </mesh>

      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[2.0, 24]} />
        <meshBasicMaterial
          color={section.color}
          transparent
          opacity={isActive ? 0.28 : 0.12}
        />
      </mesh>

      {/* Rotated Traditional Two-Story Japanese Rōmon Gate facing the pond center */}
      <group rotation={[0, facingYaw, 0]}>
        {/* HIGH-DETAIL MERGED TIER (only 10 static draw calls instead of ~62!) */}
        <group ref={highGroupRef}>
          <mesh geometry={geos.stone} material={mats.stone} />
          <mesh geometry={geos.stoneBase} material={mats.stoneBase} />
          <mesh geometry={geos.bronze} material={mats.bronze} />
          <mesh geometry={geos.vermilion} material={mats.vermilion} />
          <mesh geometry={geos.vermilionDark} material={mats.vermilionDark} />
          <mesh geometry={geos.timberDark} material={mats.timberDark} />
          <mesh geometry={geos.plaster} material={mats.plaster} />
          <mesh geometry={geos.roofTile} material={mats.roofTile} />
          <mesh geometry={geos.roofRidge} material={mats.roofRidge} />
          <mesh geometry={geos.gold} material={mats.gold} />
          <mesh geometry={geos.vineStem} material={mats.vineStem} />
          <mesh geometry={geos.vineLeaf} material={mats.vineLeaf} />
          {geos.vineBud && <mesh geometry={geos.vineBud} material={mats.vineBud} />}
          <mesh position={[0, 2.98, -0.545]} geometry={geos.windowGlow} material={lanternMat} />
          <mesh position={[0, 2.98, 0.545]} geometry={geos.windowGlow} material={lanternMat} />
        </group>

        {/* MID-DETAIL FAST LAMBERT TIER (only 4 static draw calls when far away!) */}
        <group ref={midGroupRef} visible={false}>
          <mesh geometry={geos.midVermilion} material={mats.midVermilion} />
          <mesh geometry={geos.midPlaster} material={mats.midPlaster} />
          <mesh geometry={geos.midRoof} material={mats.midRoof} />
          <mesh geometry={geos.midVine} material={mats.midVine} />
        </group>

        {/* Central Hanging Japanese Lantern (always visible & swaying gently!) */}
        <group ref={lanternSwingRef} position={[0, 2.12, 0]}>
          <mesh geometry={geos.lanternCaps} material={mats.bronze} />
          <mesh position={[0, -0.74, 0]} geometry={geos.lanternBody} material={lanternMat} />
          <mesh position={[0, -1.10, 0]} geometry={geos.lanternGoldRing} material={mats.gold} />
          <mesh position={[0, -1.24, 0]} geometry={geos.lanternTassel} material={lanternTasselMat} />
          <pointLight
            ref={lanternLightRef}
            position={[0, -0.74, 0]}
            color={section.color}
            distance={6.8}
            intensity={2.1}
          />
        </group>
      </group>

      {/* Floating Frosted-Glass Landmark Label above the grand roof ridge */}
      <Float speed={1.5} rotationIntensity={0} floatIntensity={0.22}>
        <Html center distanceFactor={14} position={[0, 5.15, 0]} style={{ pointerEvents: 'none' }}>
          <div style={{
            background: 'rgba(28, 18, 24, 0.88)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            border: `1.5px solid ${section.color}`,
            borderRadius: '9999px',
            padding: '5px 14px',
            color: '#ffffff',
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: '12.5px',
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            whiteSpace: 'nowrap',
            boxShadow: `0 4px 20px rgba(0, 0, 0, 0.5), 0 0 14px ${section.color}77`,
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <span style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: section.color,
              boxShadow: `0 0 8px ${section.color}`
            }} />
            {section.title}
          </div>
        </Html>
      </Float>
    </group>
  );
}

export default RomonGate;
