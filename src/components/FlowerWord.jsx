import React, { useMemo, useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  FLOWER_VARIANTS,
  getCachedVariantGeo,
  getDirectionalGlowTexture,
} from './PondFlora';
import { DEFAULT_GLYPHS } from '../utils/flowerWordPoints';

const VARIANT_KEYS = ['pink', 'blue', 'yellow'];
const _dummy = new THREE.Object3D();

// Sample a large, crisp, pure-lotus word matching the EXACT blossom size of scattered PondFlora lotuses
// (1.28 – 1.89 scale, zero green lily pads). Increasing `scale` increases letter font & lotus count!
function buildPureLotusWordPoints(word = 'WELCOME', center = [0, 0, 0], scale = 0.38) {
  const letters = [...(word || 'WELCOME').toUpperCase()].filter((l) => DEFAULT_GLYPHS[l]);
  if (!letters.length) return { all: [], pink: [], blue: [], yellow: [] };

  const W = 6.05;
  const H = 9.45;
  const GAP = 1.55;
  // Give wide 4-stroke letters (W & M) generous width so adjacent lotus strokes never merge/clip
  const getLetterWidth = (g) => {
    if (g === 'W' || g === 'M') return W * 1.40;
    if (g === 'I') return W * 0.72;
    return W;
  };
  const totalW =
    letters.reduce((sum, g) => sum + getLetterWidth(g), 0) +
    Math.max(0, letters.length - 1) * GAP;

  // Constant spacing matched to full scattered lotus diameter (~0.56m)
  const worldStep = 0.56;
  const minWorldDist = 0.42;
  const minDistSq = minWorldDist * minWorldDist;

  const all = [];
  const buckets = { pink: [], blue: [], yellow: [] };

  const tryAdd = (wx, wz, isEndpoint, idxSeed) => {
    for (let i = 0; i < all.length; i++) {
      const dx = all[i].homeX - wx;
      const dz = all[i].homeZ - wz;
      if (dx * dx + dz * dz < minDistSq) return;
    }
    // Deterministic scale matching scattered PondFlora range (1.28 - 1.89, avg ~1.52)
    const r0 = Math.abs(Math.sin(idxSeed * 12.9898 + 1.23) * 43758.5453) % 1;
    const baseScale = isEndpoint ? 1.56 + r0 * 0.24 : 1.32 + r0 * 0.38;
    const variant = VARIANT_KEYS[idxSeed % 3];
    const vIdx = buckets[variant].length;
    const item = {
      id: all.length,
      variant,
      vIdx,
      homeX: wx,
      homeZ: wz,
      x: wx,
      z: wz,
      vx: 0,
      vz: 0,
      scale: baseScale,
      rot: (idxSeed * 1.37) % (Math.PI * 2),
      phase: (idxSeed * 0.71) % (Math.PI * 2),
    };
    all.push(item);
    buckets[variant].push(item);
  };

  let idxSeed = 0;
  let cursorX = -totalW * 0.5;
  letters.forEach((glyph) => {
    const lw = getLetterWidth(glyph);
    const x0 = cursorX;
    cursorX += lw + GAP;
    const segs = DEFAULT_GLYPHS[glyph];
    if (!segs) return;

    for (const [[ax0, az0], [bx0, bz0]] of segs) {
      const ax = center[0] + (x0 + ax0 * lw) * scale;
      const az = center[2] + (-(az0 - 0.5) * H) * scale;
      const bx = center[0] + (x0 + bx0 * lw) * scale;
      const bz = center[2] + (-(bz0 - 0.5) * H) * scale;
      const worldLen = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(2, Math.round(worldLen / worldStep));

      for (let j = 0; j <= steps; j++) {
        const t = j / steps;
        const jitterX = Math.sin(idxSeed * 12.9898) * 0.018;
        const jitterZ = Math.cos(idxSeed * 78.233) * 0.018;
        tryAdd(
          ax + (bx - ax) * t + jitterX,
          az + (bz - az) * t + jitterZ,
          j === 0 || j === steps,
          idxSeed++
        );
      }
    }
  });

  return { all, ...buckets };
}

// 3D React Component: Renders a BIG Pure-Lotus Word with Interactive Water-Flow Repulsion
// All lotuses match PondFlora scattered sizes, have NO green lily pads, flow away from the
// character when approached/skipped through, and drift softly back to spell the word.
export function FlowerWord({
  word = 'WELCOME',
  center = [0, 0, -4.4],
  scale = 0.38,
  playerRef,
}) {
  const glowTexture = useMemo(() => getDirectionalGlowTexture(), []);
  const glowGeo = useMemo(() => new THREE.PlaneGeometry(0.68, 0.90), []);

  const geos = useMemo(
    () => ({
      pink: getCachedVariantGeo('pink'),
      blue: getCachedVariantGeo('blue'),
      yellow: getCachedVariantGeo('yellow'),
    }),
    []
  );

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
          totalEmissiveRadiance += vColor.rgb * 0.44;
        #endif`
      );
    };
    return mat;
  }, []);

  const glowMats = useMemo(() => {
    const makeGlow = (hex) =>
      new THREE.MeshBasicMaterial({
        map: glowTexture,
        color: hex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    return {
      pink: makeGlow(FLOWER_VARIANTS.pink.neon),
      blue: makeGlow(FLOWER_VARIANTS.blue.neon),
      yellow: makeGlow(FLOWER_VARIANTS.yellow.neon),
    };
  }, [glowTexture]);

  useEffect(() => {
    return () => {
      glowGeo.dispose();
      flowerMat.dispose();
      Object.values(glowMats).forEach((m) => m.dispose());
    };
  }, [glowGeo, flowerMat, glowMats]);

  const data = useMemo(
    () => buildPureLotusWordPoints(word, center, scale),
    [word, center, scale]
  );

  const flowerRefs = {
    pink: useRef(),
    blue: useRef(),
    yellow: useRef(),
  };
  const glowRefs = {
    pink: useRef(),
    blue: useRef(),
    yellow: useRef(),
  };

  // Interactive fluid-drift physics: flow away from character -> softly return home
  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const all = data.all;
    if (!all.length) return;

    const pPos = playerRef?.current?.position || playerRef?.current;
    const px = pPos ? pPos.x : 9999;
    const pz = pPos ? pPos.z : 9999;
    const py = pPos ? (pPos.y || 0) : 9999;
    const pushRadius = 1.65; // Soft water-wake repulsion envelope around character
    const playerActive = pPos && py < 1.8;

    const damping = Math.exp(-2.8 * dt);

    // 1. Player wake repulsion + gentle spring return back to letter home positions
    for (let i = 0; i < all.length; i++) {
      const f = all[i];

      if (playerActive) {
        const dx = f.x - px;
        const dz = f.z - pz;
        const dist = Math.hypot(dx, dz);
        if (dist < pushRadius && dist > 0.001) {
          const falloff = (pushRadius - dist) / pushRadius;
          const strength = falloff * falloff * 24.0 * dt + falloff * 7.5 * dt;
          f.vx += (dx / dist) * strength;
          f.vz += (dz / dist) * strength;
        }
      }

      // Soft spring pull gently guiding every blossom back to re-form the word
      f.vx += (f.homeX - f.x) * 1.55 * dt;
      f.vz += (f.homeZ - f.z) * 1.55 * dt;
      f.vx *= damping;
      f.vz *= damping;
      f.x += f.vx * dt;
      f.z += f.vz * dt;
    }

    // 2. Soft inter-lotus separation while drifting so flowers flow past each other cleanly
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      // Skip expensive check when flower is peacefully settled at home
      if (Math.abs(a.x - a.homeX) < 0.01 && Math.abs(a.z - a.homeZ) < 0.01) continue;
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const distSq = dx * dx + dz * dz;
        const minD = 0.42;
        if (distSq < minD * minD && distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const push = (minD - dist) * 0.25;
          const nx = dx / dist;
          const nz = dz / dist;
          a.x += nx * push;
          a.z += nz * push;
          b.x -= nx * push;
          b.z -= nz * push;
        }
      }
    }

    // 3. Push updated matrices into the 3 color layers (6 total draw calls!)
    for (let k = 0; k < VARIANT_KEYS.length; k++) {
      const key = VARIANT_KEYS[k];
      const fMesh = flowerRefs[key].current;
      const gMesh = glowRefs[key].current;
      const items = data[key];
      if (!fMesh || !gMesh || !items.length) continue;

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const bob = Math.sin(t * 1.45 + it.phase) * 0.009;
        const driftTiltZ = THREE.MathUtils.clamp(-it.vx * 0.045, -0.14, 0.14);
        const driftTiltX = THREE.MathUtils.clamp(it.vz * 0.045, -0.14, 0.14);

        _dummy.position.set(it.x, 0.022 + bob, it.z);
        _dummy.rotation.set(driftTiltX, it.rot, driftTiltZ);
        _dummy.scale.setScalar(it.scale);
        _dummy.updateMatrix();
        fMesh.setMatrixAt(i, _dummy.matrix);

        _dummy.position.set(it.x + 0.06, 0.008, it.z + 0.12);
        _dummy.rotation.set(-Math.PI / 2, 0, 0.25);
        _dummy.scale.setScalar(it.scale);
        _dummy.updateMatrix();
        gMesh.setMatrixAt(i, _dummy.matrix);
      }
      fMesh.count = items.length;
      gMesh.count = items.length;
      fMesh.instanceMatrix.needsUpdate = true;
      gMesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group key={word}>
      {VARIANT_KEYS.map((key) => {
        const count = data[key].length;
        if (!count) return null;
        return (
          <React.Fragment key={`${word}-${key}`}>
            <instancedMesh
              ref={glowRefs[key]}
              args={[glowGeo, glowMats[key], count]}
              frustumCulled={false}
            />
            <instancedMesh
              ref={flowerRefs[key]}
              args={[geos[key], flowerMat, count]}
              frustumCulled={false}
            />
          </React.Fragment>
        );
      })}
    </group>
  );
}

export default FlowerWord;
