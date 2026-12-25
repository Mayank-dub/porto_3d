import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPillarClimbers } from './gateClimbers';

// ============================================================================
// Portfolio Distant Horizon Scenery — Distance-Based THREE.LOD + Instancing
//   High (< 32u):  authentic curved Myōjin Torii gates & beveled stone/wood
//   Mid (32–48u):  true open-arch low-poly Torii & proxies (no blocky walls!)
//   Low (48–64u):  minimal unlit silhouettes blended into #df9c70 sunset fog
//   Culled (≥64u): empty THREE.Group (0 triangles)
// Keeps south portal corridor (|x| < 6.5, z > 15) completely clear.
// ============================================================================

const OUTER_REED_COUNT = 72;
const OUTER_PEBBLE_COUNT = 48;
const _dummy = new THREE.Object3D();

// Build a gracefully upturned Japanese Torii curved top lintel (kasagi / shimaki)
function createCurvedLintelGeometry(width, thickness, depth, lift = 0.56, segments = 24) {
  const positions = [];
  const uvs = [];
  const indices = [];

  const rings = segments + 1;
  // 4-corner rectangular cross-section swept along a parabolic upward-swept arc
  for (let i = 0; i < rings; i++) {
    const t = i / segments;
    const u = t * 2 - 1; // -1..1
    const au = Math.abs(u);
    const x = u * (width * 0.5);
    const yLift = Math.pow(au, 2.15) * lift;
    // Slight graceful flare/taper toward the upturned wing tips
    const tipFlare = 1.0 + Math.pow(au, 3.0) * 0.14;
    const hw = depth * 0.5 * tipFlare;
    const hh = thickness * 0.5 * (1.0 + Math.pow(au, 2.4) * 0.18);
    // Gentle outward bevel pitch at wing tips
    const tilt = u * Math.pow(au, 1.5) * 0.08;

    // 0: back-bottom, 1: front-bottom, 2: front-top, 3: back-top
    positions.push(
      x - tilt, yLift - hh, -hw,
      x - tilt, yLift - hh,  hw,
      x + tilt, yLift + hh,  hw,
      x + tilt, yLift + hh, -hw
    );
    uvs.push(t, 0, t, 0.33, t, 0.66, t, 1);
  }

  for (let i = 0; i < segments; i++) {
    const b0 = i * 4;
    const b1 = (i + 1) * 4;
    // Bottom, front, top, back faces
    for (let f = 0; f < 4; f++) {
      const fn = (f + 1) % 4;
      indices.push(b0 + f, b1 + f, b1 + fn);
      indices.push(b0 + f, b1 + fn, b0 + fn);
    }
  }
  // Left cap (i = 0)
  indices.push(0, 2, 1, 0, 3, 2);
  // Right cap (i = segments)
  const r = segments * 4;
  indices.push(r, r + 1, r + 2, r, r + 2, r + 3);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Build a sculpted, river-worn stratified boulder with vertex-colored wet base & velvety moss crest
function createOrganicBoulderGeometry(seed = 1.0, detail = 2, sx = 1.35, sy = 0.88, sz = 1.12) {
  const geo = new THREE.IcosahedronGeometry(1.0, detail);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    // Multi-frequency organic erosion + subtle horizontal sedimentary bedding
    const n1 = Math.sin(x * 2.4 + seed * 1.7) * Math.cos(z * 2.2 - seed * 1.1) * 0.14;
    const n2 = Math.sin((x * 3.8 + y * 4.5 - z * 3.1) + seed * 2.3) * 0.085;
    const strata = Math.sin(y * 7.5 + seed) * 0.032;
    const r = 1.0 + n1 + n2 + strata;

    let nx = x * r * sx;
    let ny = y * r * sy;
    let nz = z * r * sz;

    // Flatten slightly underneath so boulders sit naturally heavy in the riverbed
    if (ny < -0.22 * sy) {
      ny = -0.22 * sy + (ny + 0.22 * sy) * 0.32;
    }
    pos.setXYZ(i, nx, ny, nz);
  }
  geo.computeVertexNormals();

  // Vertex coloring: dark wet waterline base -> warm slate rock -> lush olive-jade moss crest
  const norm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const cWet = new THREE.Color('#3a332d');
  const cRock = new THREE.Color('#6f584d');
  const cWarm = new THREE.Color('#866b5d');
  const cMoss = new THREE.Color('#4f643c');
  const cTmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ny = norm.getY(i);

    const sideVar = 0.5 + 0.5 * Math.sin(px * 3.1 + pz * 2.7 + seed);
    cTmp.copy(cRock).lerp(cWarm, sideVar * 0.45);

    // Wet darkened base soaking in pond water
    const wetMask = 1.0 - THREE.MathUtils.smoothstep(py, -0.35, 0.28);
    cTmp.lerp(cWet, wetMask * 0.72);

    // Soft patchy moss on upward-facing crevices & crown
    const mossNoise = Math.sin(px * 4.2 + seed) * Math.cos(pz * 3.9 - seed * 0.7) * 0.22;
    const mossMask = THREE.MathUtils.smoothstep(ny + mossNoise, 0.42, 0.78);
    cTmp.lerp(cMoss, mossMask * 0.85);

    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

// Build a graceful arching multi-blade shoreline reed clump (single merged BufferGeometry w/ vertex colors)
function createReedClumpGeometry() {
  const blades = [];
  const colorsRoot = new THREE.Color('#36452c'); // Cool damp shaded stem base
  const colorsMid = new THREE.Color('#5a7040');  // Lush Ghibli olive-sage mid-blade
  const colorsTip = new THREE.Color('#b69c59');  // Warm sunlit golden-straw tip
  const cTmp = new THREE.Color();

  const bladeConfigs = [
    { ox: -0.06, oz: -0.03, h: 1.00, arch: 0.22, rotY: 0.4, w: 0.055 },
    { ox: 0.07,  oz: 0.02,  h: 0.92, arch: 0.26, rotY: 2.3, w: 0.052 },
    { ox: -0.02, oz: 0.08,  h: 0.80, arch: 0.30, rotY: 4.1, w: 0.048 },
    { ox: 0.04,  oz: -0.07, h: 1.12, arch: 0.18, rotY: 5.5, w: 0.050 },
    { ox: -0.08, oz: 0.04,  h: 0.68, arch: 0.32, rotY: 1.3, w: 0.046 },
    { ox: 0.0,   oz: 0.0,   h: 1.04, arch: 0.14, rotY: 3.1, w: 0.054 },
  ];

  const segs = 5;
  bladeConfigs.forEach((cfg) => {
    const verts = [];
    const cols = [];
    const cosR = Math.cos(cfg.rotY);
    const sinR = Math.sin(cfg.rotY);

    const getPt = (t, side) => {
      const y = t * cfg.h;
      // Graceful parabolic bend outward from center
      const bend = t * t * cfg.arch;
      const halfW = cfg.w * (1.0 - Math.pow(t, 1.35)) * 0.5;
      const lx = side * halfW;
      const lz = bend;
      return [
        cfg.ox + lx * cosR - lz * sinR,
        y,
        cfg.oz + lx * sinR + lz * cosR,
      ];
    };

    const getCol = (t) => {
      if (t < 0.55) {
        cTmp.copy(colorsRoot).lerp(colorsMid, t / 0.55);
      } else {
        cTmp.copy(colorsMid).lerp(colorsTip, (t - 0.55) / 0.45);
      }
      return [cTmp.r, cTmp.g, cTmp.b];
    };

    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const a = getPt(t0, -1);
      const b = getPt(t0, 1);
      const c = getPt(t1, -1);
      const d = getPt(t1, 1);
      const c0 = getCol(t0);
      const c1 = getCol(t1);

      verts.push(...a, ...b, ...d, ...a, ...d, ...c);
      cols.push(...c0, ...c0, ...c1, ...c0, ...c1, ...c1);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.computeVertexNormals();
    blades.push(g);
  });

  const merged = mergeGeometries(blades, false);
  blades.forEach((b) => b.dispose());
  return merged;
}

// Gentle wind-sway hook injected into MeshLambertMaterial so reeds sway on GPU with zero CPU loop cost
function attachWindSway(mat, uniforms, amp = 0.14, speed = 1.35) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = `uniform float uTime;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float swayMask = clamp(position.y, 0.0, 1.4);
      vec3 instPos = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
      float phase = instPos.x * 0.45 + instPos.z * 0.35;
      float gust = sin(uTime * ${speed.toFixed(2)} + phase) * 0.72 + cos(uTime * ${(speed * 1.7).toFixed(2)} + phase * 1.4) * 0.28;
      transformed.x += gust * swayMask * swayMask * ${amp.toFixed(3)};
      transformed.z += sin(uTime * ${(speed * 0.85).toFixed(2)} + phase * 1.2) * swayMask * swayMask * ${(amp * 0.55).toFixed(3)};`
    );
  };
  return mat;
}

function createSharedAssets(windUniforms) {
  // Geometries — sculpted river-worn mossy boulders
  const boulderHighGeo = createOrganicBoulderGeometry(1.7, 2, 1.42, 0.92, 1.18);
  const boulderSubGeo = createOrganicBoulderGeometry(4.3, 1, 0.68, 0.52, 0.62);
  const boulderMidGeo = createOrganicBoulderGeometry(1.7, 1, 1.42, 0.92, 1.18);
  const boulderLowGeo = new THREE.BoxGeometry(2.2, 1.05, 1.9);

  // Geometries — carved Japanese weathered stone lantern pier (tōrō monolith)
  const pillarBaseGeo = new THREE.CylinderGeometry(0.68, 0.92, 1.25, 8); // rooted to y = -0.90
  const pillarHighGeo = new THREE.CylinderGeometry(0.36, 0.48, 2.35, 8);
  const pillarDeckGeo = new THREE.CylinderGeometry(0.76, 0.54, 0.22, 8);
  const pillarBoxGeo = new THREE.BoxGeometry(0.46, 0.52, 0.46);
  const pillarCapHighGeo = new THREE.ConeGeometry(1.06, 0.52, 8);
  const pillarFinialGeo = new THREE.SphereGeometry(0.11, 8, 6);
  const pillarMidGeo = new THREE.CylinderGeometry(0.44, 0.66, 3.65, 6);
  const pillarLowGeo = new THREE.BoxGeometry(1.05, 3.55, 1.05);

  // Geometries — realistic shoreline reed clumps, cattail heads & smooth river pebbles
  const reedClumpGeo = createReedClumpGeometry();
  const cattailStemGeo = new THREE.CylinderGeometry(0.016, 0.022, 1.05, 5);
  cattailStemGeo.translate(0, 0.525, 0);
  const cattailHeadGeo = new THREE.CapsuleGeometry(0.036, 0.16, 4, 6);
  cattailHeadGeo.translate(0, 1.04, 0);
  const cattailGeo = mergeGeometries([cattailStemGeo.toNonIndexed(), cattailHeadGeo.toNonIndexed()], false);
  cattailStemGeo.dispose();
  cattailHeadGeo.dispose();
  const outerPebbleGeo = createOrganicBoulderGeometry(9.1, 1, 1.0, 1.0, 1.0);

  // Geometries — Authentic curved Myōjin Water Torii Gate
  const toriiPostHighGeo = new THREE.CylinderGeometry(0.24, 0.31, 4.10, 12);
  const toriiBaseHighGeo = new THREE.CylinderGeometry(0.35, 0.48, 1.56, 10); // rooted to y = -0.90
  const toriiCollarGeo = new THREE.CylinderGeometry(0.285, 0.30, 0.14, 10);
  const toriiKasagiGeo = createCurvedLintelGeometry(6.15, 0.28, 0.62, 0.58, 16);
  const toriiCapRoofGeo = createCurvedLintelGeometry(6.48, 0.14, 0.80, 0.62, 16);
  const toriiShimakiGeo = createCurvedLintelGeometry(5.55, 0.22, 0.46, 0.46, 14);
  const toriiNukiGeo = new THREE.BoxGeometry(4.85, 0.24, 0.26);
  const toriiWedgeGeo = new THREE.BoxGeometry(0.14, 0.34, 0.34);
  const toriiPlaqueFrameGeo = new THREE.BoxGeometry(0.62, 0.82, 0.12);
  const toriiPlaqueInnerGeo = new THREE.BoxGeometry(0.48, 0.68, 0.13);
  const toriiDaiwaGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.14, 14);

  // Lush climbing ivy vines wrapping both Torii legs from waterline (y = -0.05) up to 40% height (~1.78m)
  // Built in pillar-local space (pillar center y = 2.02, tilted ±0.052 rad around Z)
  const toriiRadiusAtLocalY = (ly) => {
    const wy = ly + 2.02;
    if (wy < 0.65) {
      // Wraps snugly over flared submerged granite base (0.48 bottom -> 0.35 top)
      return THREE.MathUtils.lerp(0.47, 0.355, Math.max(0, (wy + 0.05) / 0.70));
    }
    if (wy < 0.76) return 0.335; // clears collar ring
    // Hugs tapered vermilion cedar column (0.31 bottom -> 0.24 top)
    return THREE.MathUtils.lerp(0.31, 0.24, Math.min(1, wy / 4.1));
  };
  const toriiVineLeft = buildPillarClimbers({
    yStart: -2.06,
    yEnd: -0.24,
    radiusAtY: toriiRadiusAtLocalY,
    strandCount: 3,
    stemRadius: 0.022,
    leafSize: 0.24,
    leavesPerStrand: 22,
    turns: 1.75,
    seed: 11.3,
    budCount: 5,
  });
  const toriiVineRight = buildPillarClimbers({
    yStart: -2.06,
    yEnd: -0.24,
    radiusAtY: toriiRadiusAtLocalY,
    strandCount: 3,
    stemRadius: 0.022,
    leafSize: 0.24,
    leavesPerStrand: 22,
    turns: 1.75,
    seed: 29.7,
    budCount: 5,
  });
  const toriiVineMidGeo = new THREE.CylinderGeometry(0.31, 0.44, 1.76, 6);

  // Mid & Low tiers keep genuine OPEN archway silhouette (never a solid box!)
  const toriiPostMidGeo = new THREE.CylinderGeometry(0.26, 0.34, 4.85, 7);
  const toriiTopMidGeo = createCurvedLintelGeometry(5.85, 0.36, 0.62, 0.48, 10);
  const toriiSubMidGeo = new THREE.BoxGeometry(4.65, 0.24, 0.28);
  const toriiPostLowGeo = new THREE.BoxGeometry(0.56, 4.75, 0.56);
  const toriiTopLowGeo = new THREE.BoxGeometry(5.70, 0.44, 0.56);

  // Materials harmonized with Komorebi Pond 5pm sunset palette (#df9c70 fog)
  const stoneHighMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.05,
  });
  const lanternStoneMat = new THREE.MeshStandardMaterial({
    color: '#63564c',
    roughness: 0.88,
    metalness: 0.04,
  });
  const mossHighMat = new THREE.MeshStandardMaterial({
    color: '#4e633b',
    roughness: 0.90,
  });
  const lanternGlowMat = new THREE.MeshStandardMaterial({
    color: '#ffe8bd',
    emissive: '#f6a256',
    emissiveIntensity: 0.85,
    roughness: 0.45,
  });
  const reedMat = attachWindSway(
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    windUniforms,
    0.15,
    1.32
  );
  const cattailMat = attachWindSway(
    new THREE.MeshLambertMaterial({ color: '#6b472d' }),
    windUniforms,
    0.18,
    1.15
  );
  const outerPebbleMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.04,
  });
  const toriiVermilionMat = new THREE.MeshStandardMaterial({
    color: '#b63122',
    roughness: 0.52,
    metalness: 0.08,
  });
  const toriiDarkWoodMat = new THREE.MeshStandardMaterial({
    color: '#2d1f1b',
    roughness: 0.68,
    metalness: 0.14,
  });
  const toriiCapRoofMat = new THREE.MeshStandardMaterial({
    color: '#1e212e',
    roughness: 0.44,
    metalness: 0.28,
  });
  const toriiGraniteMat = new THREE.MeshStandardMaterial({
    color: '#3f3834',
    roughness: 0.88,
    metalness: 0.06,
  });
  const toriiGoldMat = new THREE.MeshStandardMaterial({
    color: '#e5b547',
    roughness: 0.26,
    metalness: 0.82,
  });
  const toriiVineStemMat = new THREE.MeshStandardMaterial({
    color: '#3b4a2b',
    roughness: 0.88,
  });
  const toriiVineLeafMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    side: THREE.DoubleSide,
  });
  const toriiVineBudMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.62,
  });
  const toriiVineMidMat = new THREE.MeshLambertMaterial({
    color: '#4c7034',
    transparent: true,
    opacity: 0.76,
  });

  // Mid-tier cheap Lambert materials matched tightly to High-tier palette (zero color pop on swap!)
  const stoneMidMat = new THREE.MeshLambertMaterial({ color: '#63564c' });
  const boulderMidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mossMidMat = new THREE.MeshLambertMaterial({ color: '#4e633b' });
  const toriiMidMat = new THREE.MeshLambertMaterial({ color: '#b23727' });
  const toriiCapMidMat = new THREE.MeshLambertMaterial({ color: '#222532' });

  // Low-tier unlit horizon silhouettes blended seamlessly into #df9c70 sunset fog
  const silhouetteMat = new THREE.MeshBasicMaterial({ color: '#8f7261' });
  const toriiLowMat = new THREE.MeshBasicMaterial({ color: '#9c5b4b' });

  return {
    geometries: {
      boulderHighGeo,
      boulderSubGeo,
      boulderMidGeo,
      boulderLowGeo,
      pillarBaseGeo,
      pillarHighGeo,
      pillarDeckGeo,
      pillarBoxGeo,
      pillarCapHighGeo,
      pillarFinialGeo,
      pillarMidGeo,
      pillarLowGeo,
      reedClumpGeo,
      cattailGeo,
      outerPebbleGeo,
      toriiPostHighGeo,
      toriiBaseHighGeo,
      toriiCollarGeo,
      toriiKasagiGeo,
      toriiCapRoofGeo,
      toriiShimakiGeo,
      toriiNukiGeo,
      toriiWedgeGeo,
      toriiPlaqueFrameGeo,
      toriiPlaqueInnerGeo,
      toriiDaiwaGeo,
      toriiVineLeftStem: toriiVineLeft.stemGeo,
      toriiVineLeftLeaf: toriiVineLeft.leafGeo,
      toriiVineLeftBud: toriiVineLeft.budGeo,
      toriiVineRightStem: toriiVineRight.stemGeo,
      toriiVineRightLeaf: toriiVineRight.leafGeo,
      toriiVineRightBud: toriiVineRight.budGeo,
      toriiVineMidGeo,
      toriiPostMidGeo,
      toriiTopMidGeo,
      toriiSubMidGeo,
      toriiPostLowGeo,
      toriiTopLowGeo,
    },
    materials: {
      stoneHighMat,
      lanternStoneMat,
      mossHighMat,
      lanternGlowMat,
      reedMat,
      cattailMat,
      outerPebbleMat,
      toriiVermilionMat,
      toriiDarkWoodMat,
      toriiCapRoofMat,
      toriiGraniteMat,
      toriiGoldMat,
      toriiVineStemMat,
      toriiVineLeafMat,
      toriiVineBudMat,
      toriiVineMidMat,
      stoneMidMat,
      boulderMidMat,
      mossMidMat,
      toriiMidMat,
      toriiCapMidMat,
      silhouetteMat,
      toriiLowMat,
    },
  };
}

function buildHorizonLOD(type, scale, rotY, assets, lodTiers) {
  const { geometries: g, materials: m } = assets;
  const lod = new THREE.LOD();
  lod.rotation.y = rotY;
  lod.scale.setScalar(scale);

  const high = new THREE.Group();
  const mid = new THREE.Group();
  const low = new THREE.Group();
  const culled = new THREE.Group();

  if (type === 'torii') {
    // --- HIGH DETAIL: Authentic Curved Myōjin Water Torii Gate ---
    [-1, 1].forEach((side) => {
      // Slightly inward-canting tapered vermilion cedar pillar (korobi)
      const post = new THREE.Mesh(g.toriiPostHighGeo, m.toriiVermilionMat);
      post.position.set(side * 1.66, 2.02, 0);
      post.rotation.z = side * 0.052;
      high.add(post);

      // Submerged dark granite nemaki base anchored firmly to riverbed (y = -0.90)
      const base = new THREE.Mesh(g.toriiBaseHighGeo, m.toriiGraniteMat);
      base.position.set(side * 1.77, -0.14, 0);
      high.add(base);

      // Waterline mossy stone ring collar
      const collar = new THREE.Mesh(g.toriiCollarGeo, m.toriiDarkWoodMat);
      collar.position.set(side * 1.74, 0.65, 0);
      high.add(collar);

      // Top dark daiwa capital ring right under the shimaki beam
      const daiwa = new THREE.Mesh(g.toriiDaiwaGeo, m.toriiDarkWoodMat);
      daiwa.position.set(side * 1.56, 3.84, 0);
      high.add(daiwa);

      // Locking timber wedges (kusabi) flanking the nuki tie beam
      const wedge = new THREE.Mesh(g.toriiWedgeGeo, m.toriiDarkWoodMat);
      wedge.position.set(side * 1.61, 3.04, 0);
      high.add(wedge);

      // Climbing ivy vines spiraling snugly up the tilted leg from waterline to 40% height (~1.78m)
      const vineStem = new THREE.Mesh(side < 0 ? g.toriiVineLeftStem : g.toriiVineRightStem, m.toriiVineStemMat);
      vineStem.position.set(side * 1.66, 2.02, 0);
      vineStem.rotation.z = side * 0.052;
      const vineLeaf = new THREE.Mesh(side < 0 ? g.toriiVineLeftLeaf : g.toriiVineRightLeaf, m.toriiVineLeafMat);
      vineLeaf.position.set(side * 1.66, 2.02, 0);
      vineLeaf.rotation.z = side * 0.052;
      high.add(vineStem, vineLeaf);
      const budGeo = side < 0 ? g.toriiVineLeftBud : g.toriiVineRightBud;
      if (budGeo) {
        const vineBud = new THREE.Mesh(budGeo, m.toriiVineBudMat);
        vineBud.position.set(side * 1.66, 2.02, 0);
        vineBud.rotation.z = side * 0.052;
        high.add(vineBud);
      }
    });

    // Sweeping upward-curved upper lintels & weather cap roof
    const capRoof = new THREE.Mesh(g.toriiCapRoofGeo, m.toriiCapRoofMat);
    capRoof.position.set(0, 4.30, 0);
    const kasagi = new THREE.Mesh(g.toriiKasagiGeo, m.toriiVermilionMat);
    kasagi.position.set(0, 4.10, 0);
    const shimaki = new THREE.Mesh(g.toriiShimakiGeo, m.toriiDarkWoodMat);
    shimaki.position.set(0, 3.86, 0);
    const nuki = new THREE.Mesh(g.toriiNukiGeo, m.toriiVermilionMat);
    nuki.position.set(0, 3.04, 0);
    high.add(capRoof, kasagi, shimaki, nuki);

    // Ornate central gakuzuka nameplate plaque with gold trim
    const plaqueFrame = new THREE.Mesh(g.toriiPlaqueFrameGeo, m.toriiGoldMat);
    plaqueFrame.position.set(0, 3.45, 0);
    const plaqueInner = new THREE.Mesh(g.toriiPlaqueInnerGeo, m.toriiDarkWoodMat);
    plaqueInner.position.set(0, 3.45, 0);
    high.add(plaqueFrame, plaqueInner);

    // --- MID DETAIL: Authentic Open-Arch Torii (no solid wall box!) ---
    [-1, 1].forEach((side) => {
      const mPost = new THREE.Mesh(g.toriiPostMidGeo, m.toriiMidMat);
      mPost.position.set(side * 1.68, 1.56, 0);
      mPost.rotation.z = side * 0.048;
      const mVine = new THREE.Mesh(g.toriiVineMidGeo, m.toriiVineMidMat);
      mVine.position.set(side * 1.72, 0.86, 0);
      mVine.rotation.z = side * 0.048;
      mid.add(mPost, mVine);
    });
    const mTop = new THREE.Mesh(g.toriiTopMidGeo, m.toriiCapMidMat);
    mTop.position.set(0, 4.02, 0);
    const mSub = new THREE.Mesh(g.toriiSubMidGeo, m.toriiMidMat);
    mSub.position.set(0, 3.04, 0);
    mid.add(mTop, mSub);

    // --- LOW DETAIL: Open Two-Leg Torii Silhouette ---
    [-1, 1].forEach((side) => {
      const lPost = new THREE.Mesh(g.toriiPostLowGeo, m.toriiLowMat);
      lPost.position.set(side * 1.65, 1.50, 0);
      low.add(lPost);
    });
    const lTop = new THREE.Mesh(g.toriiTopLowGeo, m.toriiLowMat);
    lTop.position.set(0, 3.92, 0);
    low.add(lTop);
  } else if (type === 'pillar') {
    // --- HIGH DETAIL: Carved Weathered Japanese Stone Lantern Pier (rooted to y = -0.90) ---
    const pBase = new THREE.Mesh(g.pillarBaseGeo, m.lanternStoneMat);
    pBase.position.y = -0.28;
    const pShaft = new THREE.Mesh(g.pillarHighGeo, m.lanternStoneMat);
    pShaft.position.y = 1.48;
    const pDeck = new THREE.Mesh(g.pillarDeckGeo, m.lanternStoneMat);
    pDeck.position.y = 2.72;
    const pBox = new THREE.Mesh(g.pillarBoxGeo, m.lanternGlowMat);
    pBox.position.y = 3.06;
    const pCap = new THREE.Mesh(g.pillarCapHighGeo, m.mossHighMat);
    pCap.position.y = 3.55;
    const pFinial = new THREE.Mesh(g.pillarFinialGeo, m.lanternStoneMat);
    pFinial.position.y = 3.86;
    high.add(pBase, pShaft, pDeck, pBox, pCap, pFinial);

    const midMesh = new THREE.Mesh(g.pillarMidGeo, m.stoneMidMat);
    midMesh.position.y = 1.25;
    const midCap = new THREE.Mesh(g.pillarCapHighGeo, m.mossMidMat);
    midCap.position.y = 3.35;
    mid.add(midMesh, midCap);

    const lowMesh = new THREE.Mesh(g.pillarLowGeo, m.silhouetteMat);
    lowMesh.position.y = 1.25;
    low.add(lowMesh);
  } else {
    // --- HIGH DETAIL: Sculpted Stratified Mossy River Boulder Cluster (rooted into riverbed) ---
    const rockMain = new THREE.Mesh(g.boulderHighGeo, m.stoneHighMat);
    rockMain.position.y = 0.08;
    const rockSubA = new THREE.Mesh(g.boulderSubGeo, m.stoneHighMat);
    rockSubA.position.set(1.22, -0.06, 0.56);
    rockSubA.rotation.set(0.12, 1.1, -0.18);
    const rockSubB = new THREE.Mesh(g.boulderSubGeo, m.stoneHighMat);
    rockSubB.position.set(-1.12, -0.14, -0.42);
    rockSubB.scale.setScalar(0.78);
    rockSubB.rotation.set(-0.08, 2.4, 0.14);
    high.add(rockMain, rockSubA, rockSubB);

    const midMesh = new THREE.Mesh(g.boulderMidGeo, m.boulderMidMat);
    midMesh.position.y = 0.08;
    mid.add(midMesh);

    const lowMesh = new THREE.Mesh(g.boulderLowGeo, m.silhouetteMat);
    lowMesh.position.y = 0.15;
    low.add(lowMesh);
  }

  lod.addLevel(high, 0);
  lod.addLevel(mid, lodTiers.mid);
  lod.addLevel(low, lodTiers.low);
  lod.addLevel(culled, lodTiers.cull);
  lod.autoUpdate = false;
  mid.visible = false;
  low.visible = false;
  culled.visible = false;
  lod.userData = { high, mid, low, culled, tier: 0 };
  return lod;
}

export default function PortfolioHorizonLOD({ playerRef }) {
  const { camera } = useThree();
  const lodGroupRef = useRef();
  const reedsMeshRef = useRef();
  const cattailsMeshRef = useRef();
  const pebblesMeshRef = useRef();
  const lastCamPosRef = useRef(new THREE.Vector3(999, 999, 999));
  const lastPlayerPosRef = useRef(new THREE.Vector3(999, 999, 999));
  const frameCountRef = useRef(0);

  const windUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);

  const isMobile = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(
      window.matchMedia?.('(pointer: coarse)').matches ||
      (navigator?.maxTouchPoints || 0) > 1
    );
  }, []);

  // Mobile culls only inside pure #df9c70 sunset fog (60u vs fog end 64u); laptop gets 20% gentler LOD (×1.2)
  const lodTiers = useMemo(
    () => (isMobile ? { mid: 20, low: 36, cull: 60 } : { mid: 24, low: 43, cull: 72 }),
    [isMobile]
  );

  const assets = useMemo(() => createSharedAssets(windUniforms), [windUniforms]);

  const lodObjects = useMemo(() => {
    const objs = [];
    const count = 18;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const r = 27.5 + (i % 3) * 2.6;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;

      // Leave south Wake portal corridor clean and unobstructed
      if (z > 15 && Math.abs(x) < 6.5) continue;

      let type = 'boulder';
      let scale = 0.85 + (i % 3) * 0.25;
      if (i % 6 === 3) {
        type = 'torii';
        scale = 1.0;
      } else if (i % 3 === 0) {
        type = 'pillar';
        scale = 0.9 + (i % 2) * 0.25;
      }

      const lod = buildHorizonLOD(type, scale, -a + Math.PI / 2, assets, lodTiers);
      lod.position.set(x, 0, z);
      objs.push(lod);
    }
    return objs;
  }, [assets, lodTiers]);

  const reedData = useMemo(() => {
    const items = [];
    for (let i = 0; i < OUTER_REED_COUNT; i++) {
      const a = (i / OUTER_REED_COUNT) * Math.PI * 2 + (i % 4) * 0.03;
      const r = 23.8 + (i % 4) * 1.15;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (z > 16 && Math.abs(x) < 4.5) continue;
      items.push({
        x,
        z,
        h: 0.72 + (i % 5) * 0.26,
        tilt: ((i % 7) - 3) * 0.04,
        rotY: a,
      });
    }
    return items;
  }, []);

  const pebbleData = useMemo(() => {
    const items = [];
    for (let i = 0; i < OUTER_PEBBLE_COUNT; i++) {
      const a = (i / OUTER_PEBBLE_COUNT) * Math.PI * 2 + (i % 3) * 0.08;
      const r = 24.5 + (i % 5) * 1.25;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (z > 16 && Math.abs(x) < 4.5) continue;
      items.push({
        x,
        z,
        sx: 0.45 + (i % 4) * 0.18,
        sy: 0.16 + (i % 3) * 0.06,
        sz: 0.40 + ((i + 1) % 4) * 0.16,
        rotY: a,
      });
    }
    return items;
  }, []);

  useEffect(() => {
    if (reedsMeshRef.current) {
      reedData.forEach((rd, i) => {
        _dummy.position.set(rd.x, -0.06, rd.z);
        _dummy.rotation.set(rd.tilt * 0.5, rd.rotY, 0);
        _dummy.scale.set(0.95 + (i % 3) * 0.16, rd.h * 1.15, 0.95 + (i % 3) * 0.16);
        _dummy.updateMatrix();
        reedsMeshRef.current.setMatrixAt(i, _dummy.matrix);
      });
      reedsMeshRef.current.count = reedData.length;
      reedsMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (cattailsMeshRef.current) {
      let cCount = 0;
      reedData.forEach((rd, i) => {
        if (i % 2 !== 0) return;
        _dummy.position.set(rd.x + Math.cos(rd.rotY) * 0.12, -0.06, rd.z + Math.sin(rd.rotY) * 0.12);
        _dummy.rotation.set(rd.tilt * 0.8, rd.rotY + 0.4, 0.06 * ((i % 3) - 1));
        _dummy.scale.set(1.0, rd.h * 1.05, 1.0);
        _dummy.updateMatrix();
        cattailsMeshRef.current.setMatrixAt(cCount++, _dummy.matrix);
      });
      cattailsMeshRef.current.count = cCount;
      cattailsMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (pebblesMeshRef.current) {
      pebbleData.forEach((pb, i) => {
        _dummy.position.set(pb.x, -0.04, pb.z);
        _dummy.rotation.set(0, pb.rotY, 0);
        _dummy.scale.set(pb.sx * 1.25, pb.sy * 1.45, pb.sz * 1.25);
        _dummy.updateMatrix();
        pebblesMeshRef.current.setMatrixAt(i, _dummy.matrix);
      });
      pebblesMeshRef.current.count = pebbleData.length;
      pebblesMeshRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [reedData, pebbleData]);

  useEffect(() => {
    const grp = lodGroupRef.current;
    if (grp) {
      for (let i = 0; i < lodObjects.length; i++) {
        grp.add(lodObjects[i]);
      }
    }
    return () => {
      if (grp) {
        for (let i = 0; i < lodObjects.length; i++) {
          grp.remove(lodObjects[i]);
        }
      }
      Object.values(assets.geometries).forEach((geo) => geo.dispose());
      Object.values(assets.materials).forEach((mat) => mat.dispose());
    };
  }, [lodObjects, assets]);

  useFrame((_, rawDelta) => {
    windUniforms.uTime.value += Math.min(rawDelta, 0.05);
    frameCountRef.current++;
    const hasPlayer = Boolean(playerRef?.current);
    const movedCamSq = lastCamPosRef.current.distanceToSquared(camera.position);
    const movedPlayerSq = hasPlayer
      ? lastPlayerPosRef.current.distanceToSquared(playerRef.current)
      : 0;
    // Update immediately when either camera OR character moves > 0.30u (or every 8 frames)
    if (movedCamSq < 0.09 && movedPlayerSq < 0.09 && frameCountRef.current % 8 !== 0) return;
    lastCamPosRef.current.copy(camera.position);
    if (hasPlayer) lastPlayerPosRef.current.copy(playerRef.current);

    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    const px = hasPlayer ? playerRef.current.x : cx;
    const pz = hasPlayer ? playerRef.current.z : cz;
    const hyst = 2.2;

    for (let i = 0; i < lodObjects.length; i++) {
      const lod = lodObjects[i];
      const ud = lod.userData;
      const dx = lod.position.x - cx;
      const dy = lod.position.y - cy;
      const dz = lod.position.z - cz;
      const camDist = Math.hypot(dx, dy, dz);
      // Use whichever is closer (character OR camera) so approached gates/rocks/plants are always crisp!
      const pDist = hasPlayer
        ? Math.hypot(lod.position.x - px, lod.position.z - pz)
        : camDist;
      const d = Math.min(camDist, pDist);

      let nextTier = ud.tier;
      // Hysteresis deadband prevents rapid tier flickering while standing near a threshold
      if (d > lodTiers.cull + hyst) nextTier = 3;
      else if (d > lodTiers.low + hyst) nextTier = Math.max(2, nextTier === 3 && d < lodTiers.cull - hyst ? 2 : nextTier);
      else if (d > lodTiers.mid + hyst) nextTier = nextTier === 0 ? 1 : (nextTier >= 2 && d < lodTiers.low - hyst ? 1 : nextTier);
      else if (d < lodTiers.mid - hyst) nextTier = 0;
      else if (nextTier === 3 && d < lodTiers.cull - hyst) nextTier = 2;
      else if (nextTier === 2 && d < lodTiers.low - hyst) nextTier = 1;

      if (nextTier !== ud.tier) {
        ud.tier = nextTier;
        ud.high.visible = nextTier === 0;
        ud.mid.visible = nextTier === 1;
        ud.low.visible = nextTier === 2;
        ud.culled.visible = nextTier === 3;
      }
    }
  });

  return (
    <group>
      <group ref={lodGroupRef} />

      <instancedMesh
        ref={reedsMeshRef}
        args={[assets.geometries.reedClumpGeo, assets.materials.reedMat, OUTER_REED_COUNT]}
        frustumCulled={false}
      />

      <instancedMesh
        ref={cattailsMeshRef}
        args={[assets.geometries.cattailGeo, assets.materials.cattailMat, Math.ceil(OUTER_REED_COUNT / 2)]}
        frustumCulled={false}
      />

      <instancedMesh
        ref={pebblesMeshRef}
        args={[assets.geometries.outerPebbleGeo, assets.materials.outerPebbleMat, OUTER_PEBBLE_COUNT]}
        frustumCulled={false}
      />
    </group>
  );
}
