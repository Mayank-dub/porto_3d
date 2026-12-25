import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ARENA_RADIUS } from './wakeConstants';

// ============================================================================
// Distance-Based Geometry LOD Perimeter + Instanced Reeds & Basin Pebbles
//   High detail (< 18u from camera): multi-segment beveled meshes w/ rim feel
//   Mid detail  (18–38u): low-poly proxies with cheap MeshLambertMaterial
//   Low detail  (38–60u): ultra-simple dark silhouettes fading into FogExp2
//   Culled      (> 60u): empty hidden group (0 triangles)
// ============================================================================

const REED_COUNT = 96;
const PEBBLE_COUNT = 84;
const LOD_HIGH_DIST = 0;
const LOD_MID_DIST = 18;
const LOD_LOW_DIST = 38;
const LOD_CULL_DIST = 60;

// Reusable scratch objects (zero per-frame GC)
const _dummy = new THREE.Object3D();

function createSharedAssets() {
  // --- Geometries ---
  // Pillars
  const pillarHighGeo = new THREE.CylinderGeometry(0.62, 0.92, 4.4, 14, 1);
  const pillarCapHighGeo = new THREE.CylinderGeometry(0.95, 0.72, 0.48, 12);
  const pillarMidGeo = new THREE.CylinderGeometry(0.68, 0.95, 4.4, 6);
  const pillarLowGeo = new THREE.BoxGeometry(1.4, 4.4, 1.4);

  // Broken Arches
  const archPostHighGeo = new THREE.CylinderGeometry(0.45, 0.62, 3.8, 12);
  const archTopHighGeo = new THREE.TorusGeometry(2.1, 0.34, 10, 20, Math.PI * 0.85);
  const archMidGeo = new THREE.BoxGeometry(4.2, 3.6, 0.85);
  const archLowGeo = new THREE.BoxGeometry(4.0, 3.2, 0.6);

  // Floating Buoys
  const buoyBaseHighGeo = new THREE.CylinderGeometry(0.32, 0.48, 0.62, 12);
  const buoyBeaconHighGeo = new THREE.OctahedronGeometry(0.18, 0);
  const buoyMidGeo = new THREE.CylinderGeometry(0.35, 0.46, 0.6, 6);
  const buoyLowGeo = new THREE.BoxGeometry(0.6, 0.5, 0.6);

  // Outer Basin Rocks
  const rockHighGeo = new THREE.DodecahedronGeometry(1.35, 1);
  const rockMidGeo = new THREE.DodecahedronGeometry(1.35, 0);
  const rockLowGeo = new THREE.BoxGeometry(1.9, 1.1, 1.9);

  // --- Materials ---
  const stoneHighMat = new THREE.MeshStandardMaterial({
    color: '#4f3f42',
    roughness: 0.76,
    metalness: 0.08,
  });
  const stoneTrimHighMat = new THREE.MeshStandardMaterial({
    color: '#8f6556',
    roughness: 0.62,
    metalness: 0.1,
  });
  const buoyHighMat = new THREE.MeshStandardMaterial({
    color: '#785a4c',
    roughness: 0.68,
  });
  const beaconHighMat = new THREE.MeshStandardMaterial({
    color: '#fff7ed',
    emissive: '#f59e0b',
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const rockHighMat = new THREE.MeshStandardMaterial({
    color: '#3a3038',
    roughness: 0.88,
  });

  // Mid-tier cheap Lambert materials
  const stoneMidMat = new THREE.MeshLambertMaterial({ color: '#41353a' });
  const buoyMidMat = new THREE.MeshLambertMaterial({ color: '#b47a46' });
  const rockMidMat = new THREE.MeshLambertMaterial({ color: '#332933' });

  // Low-tier unlit silhouettes (melt cleanly into FogExp2 horizon)
  const silhouetteMat = new THREE.MeshBasicMaterial({ color: '#1f1826' });

  return {
    geometries: {
      pillarHighGeo,
      pillarCapHighGeo,
      pillarMidGeo,
      pillarLowGeo,
      archPostHighGeo,
      archTopHighGeo,
      archMidGeo,
      archLowGeo,
      buoyBaseHighGeo,
      buoyBeaconHighGeo,
      buoyMidGeo,
      buoyLowGeo,
      rockHighGeo,
      rockMidGeo,
      rockLowGeo,
    },
    materials: {
      stoneHighMat,
      stoneTrimHighMat,
      buoyHighMat,
      beaconHighMat,
      rockHighMat,
      stoneMidMat,
      buoyMidMat,
      rockMidMat,
      silhouetteMat,
    },
  };
}

function buildLODObject(type, scale, rotY, assets) {
  const { geometries: g, materials: m } = assets;
  const lod = new THREE.LOD();
  lod.rotation.y = rotY;
  lod.scale.setScalar(scale);

  const high = new THREE.Group();
  const mid = new THREE.Group();
  const low = new THREE.Group();
  const culled = new THREE.Group(); // empty beyond LOD_CULL_DIST (0 tris)

  if (type === 'pillar') {
    const shaft = new THREE.Mesh(g.pillarHighGeo, m.stoneHighMat);
    shaft.position.y = 2.0;
    const cap = new THREE.Mesh(g.pillarCapHighGeo, m.stoneTrimHighMat);
    cap.position.y = 4.32;
    high.add(shaft, cap);

    const midMesh = new THREE.Mesh(g.pillarMidGeo, m.stoneMidMat);
    midMesh.position.y = 2.0;
    mid.add(midMesh);

    const lowMesh = new THREE.Mesh(g.pillarLowGeo, m.silhouetteMat);
    lowMesh.position.y = 2.0;
    low.add(lowMesh);
  } else if (type === 'arch') {
    const postL = new THREE.Mesh(g.archPostHighGeo, m.stoneHighMat);
    postL.position.set(-2.0, 1.8, 0);
    const postR = new THREE.Mesh(g.archPostHighGeo, m.stoneHighMat);
    postR.position.set(2.0, 1.5, 0);
    const top = new THREE.Mesh(g.archTopHighGeo, m.stoneTrimHighMat);
    top.position.set(0, 3.2, 0);
    top.rotation.z = 0.08;
    high.add(postL, postR, top);

    const midMesh = new THREE.Mesh(g.archMidGeo, m.stoneMidMat);
    midMesh.position.y = 1.8;
    mid.add(midMesh);

    const lowMesh = new THREE.Mesh(g.archLowGeo, m.silhouetteMat);
    lowMesh.position.y = 1.6;
    low.add(lowMesh);
  } else if (type === 'buoy') {
    const base = new THREE.Mesh(g.buoyBaseHighGeo, m.buoyHighMat);
    base.position.y = 0.25;
    const beacon = new THREE.Mesh(g.buoyBeaconHighGeo, m.beaconHighMat);
    beacon.position.y = 0.85;
    high.add(base, beacon);

    const midMesh = new THREE.Mesh(g.buoyMidGeo, m.buoyMidMat);
    midMesh.position.y = 0.25;
    mid.add(midMesh);

    const lowMesh = new THREE.Mesh(g.buoyLowGeo, m.silhouetteMat);
    lowMesh.position.y = 0.2;
    low.add(lowMesh);
  } else {
    // rock
    const highMesh = new THREE.Mesh(g.rockHighGeo, m.rockHighMat);
    highMesh.position.y = 0.35;
    highMesh.scale.set(1.2, 0.72, 1.0);
    high.add(highMesh);

    const midMesh = new THREE.Mesh(g.rockMidGeo, m.rockMidMat);
    midMesh.position.y = 0.35;
    midMesh.scale.set(1.2, 0.72, 1.0);
    mid.add(midMesh);

    const lowMesh = new THREE.Mesh(g.rockLowGeo, m.silhouetteMat);
    lowMesh.position.y = 0.3;
    low.add(lowMesh);
  }

  lod.addLevel(high, LOD_HIGH_DIST);
  lod.addLevel(mid, LOD_MID_DIST);
  lod.addLevel(low, LOD_LOW_DIST);
  lod.addLevel(culled, LOD_CULL_DIST);
  return lod;
}

export default function WakePerimeterLOD() {
  const { camera } = useThree();
  const lodGroupRef = useRef();
  const reedsMeshRef = useRef();
  const pebblesMeshRef = useRef();

  const assets = useMemo(() => createSharedAssets(), []);

  // Build LOD perimeter prop list once
  const lodObjects = useMemo(() => {
    const objs = [];
    const totalProps = 28;
    for (let i = 0; i < totalProps; i++) {
      const a = (i / totalProps) * Math.PI * 2;
      let type = 'rock';
      let r = ARENA_RADIUS + 1.2 + (i % 3) * 1.4;
      let scale = 0.85 + (i % 4) * 0.22;

      if (i % 7 === 0) {
        type = 'arch';
        r = ARENA_RADIUS + 2.8;
        scale = 1.05;
      } else if (i % 4 === 0) {
        type = 'pillar';
        r = ARENA_RADIUS + 2.0 + (i % 2) * 1.8;
        scale = 0.9 + (i % 3) * 0.28;
      } else if (i % 3 === 1) {
        type = 'buoy';
        r = ARENA_RADIUS - 3.5 - (i % 2) * 2.5;
        scale = 1.0;
      }

      const lod = buildLODObject(type, scale, -a + Math.PI / 2, assets);
      lod.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      objs.push(lod);
    }
    return objs;
  }, [assets]);

  // Precompute deterministic reed & pebble instances (single InstancedMesh each)
  const reedData = useMemo(() => {
    return Array.from({ length: REED_COUNT }, (_, i) => {
      const a = (i / REED_COUNT) * Math.PI * 2 + (i % 5) * 0.04;
      const r = ARENA_RADIUS - 2.2 + (i % 4) * 0.9;
      return {
        x: Math.cos(a) * r,
        z: Math.sin(a) * r,
        h: 0.75 + (i % 5) * 0.28,
        tilt: ((i % 7) - 3) * 0.04,
        rotY: a,
      };
    });
  }, []);

  const pebbleData = useMemo(() => {
    return Array.from({ length: PEBBLE_COUNT }, (_, i) => {
      const a = (i / PEBBLE_COUNT) * Math.PI * 2 * 3 + (i % 3) * 0.22;
      const r = 10 + ((i * 7.3) % (ARENA_RADIUS - 12));
      return {
        x: Math.cos(a) * r,
        z: Math.sin(a) * r,
        sx: 0.35 + (i % 4) * 0.16,
        sy: 0.14 + (i % 3) * 0.06,
        sz: 0.32 + ((i + 1) % 4) * 0.15,
        rotY: a,
      };
    });
  }, []);

  // Populate static InstancedMeshes once
  useEffect(() => {
    if (reedsMeshRef.current) {
      for (let i = 0; i < REED_COUNT; i++) {
        const rd = reedData[i];
        _dummy.position.set(rd.x, rd.h * 0.42, rd.z);
        _dummy.rotation.set(rd.tilt, rd.rotY, 0);
        _dummy.scale.set(0.08, rd.h, 0.08);
        _dummy.updateMatrix();
        reedsMeshRef.current.setMatrixAt(i, _dummy.matrix);
      }
      reedsMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (pebblesMeshRef.current) {
      for (let i = 0; i < PEBBLE_COUNT; i++) {
        const pb = pebbleData[i];
        _dummy.position.set(pb.x, -0.04, pb.z);
        _dummy.rotation.set(0, pb.rotY, 0);
        _dummy.scale.set(pb.sx, pb.sy, pb.sz);
        _dummy.updateMatrix();
        pebblesMeshRef.current.setMatrixAt(i, _dummy.matrix);
      }
      pebblesMeshRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [reedData, pebbleData]);

  // Attach LOD objects & dispose ALL shared geometries/materials on unmount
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

  // Update THREE.LOD camera distance tiers cleanly each frame
  useFrame(() => {
    for (let i = 0; i < lodObjects.length; i++) {
      lodObjects[i].update(camera);
    }
  });

  return (
    <group>
      <group ref={lodGroupRef} />

      {/* Single Shared InstancedMesh: Decorative Perimeter Water Reeds */}
      <instancedMesh ref={reedsMeshRef} args={[null, null, REED_COUNT]} frustumCulled={false}>
        <coneGeometry args={[1, 1, 5]} />
        <meshLambertMaterial color="#3c4f44" />
      </instancedMesh>

      {/* Single Shared InstancedMesh: Submerged Outer Basin Pebbles */}
      <instancedMesh ref={pebblesMeshRef} args={[null, null, PEBBLE_COUNT]} frustumCulled={false}>
        <dodecahedronGeometry args={[1, 0]} />
        <meshLambertMaterial color="#2f2633" />
      </instancedMesh>
    </group>
  );
}
