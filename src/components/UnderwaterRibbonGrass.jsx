import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// PlayLuma v149 GPU-side underwater plant sway program
const PLANT_SWAY_PROGRAM = 'luma-underwater-plant-flow-v149';

const PLANT_FLOW_GLSL = `
uniform vec2 uPlantCurrent;
uniform vec4 uPlantWaves;
uniform vec4 uPlantShape;
attribute vec4 aPlantWavePhase;
attribute vec4 aPlantLeafFlex;
void lumaPlantDeform(vec3 p,vec3 n,out vec3 offset,out vec3 bentNormal){
 float h=clamp((p.y-uPlantShape.x)*uPlantShape.y,0.,1.);
 float root=max(0.,(h-.08)/.92);
 float bend=root*sqrt(root);
 float dh=(h>0.&&h<1.)?uPlantShape.y:0.;
 float db=1.5*sqrt(root)*dh/.92;
 vec2 direction=uPlantCurrent;
 vec2 phase=vec2(1.,0.);
 #ifdef USE_INSTANCING
  // Project one world-space current into each randomly rotated plant's local frame.
  vec2 axisX=normalize(instanceMatrix[0].xz),axisZ=normalize(instanceMatrix[2].xz);
  direction=vec2(dot(uPlantCurrent,axisX),dot(uPlantCurrent,axisZ));
  phase=axisX;
 #endif
 vec2 crossFlow=vec2(-direction.y,direction.x);
 vec2 slow=vec2(uPlantWaves.x*phase.x+uPlantWaves.y*phase.y,uPlantWaves.y*phase.x-uPlantWaves.x*phase.y);
 vec2 fast=vec2(uPlantWaves.z*phase.x+uPlantWaves.w*phase.y,uPlantWaves.w*phase.x-uPlantWaves.z*phase.y);
 float wave=dot(aPlantWavePhase.xy,slow);
 float waveDerivative=dot(aPlantWavePhase.xy,vec2(slow.y,-slow.x));
 float ripple=dot(aPlantWavePhase.zw,fast);
 float rippleDerivative=dot(aPlantWavePhase.zw,vec2(fast.y,-fast.x));
 float push=.30+.70*wave;
 float tip=.4+.6*h+1.2*aPlantLeafFlex.x;
 vec2 sway=direction*uPlantShape.z,curl=crossFlow*uPlantShape.w;
 offset=vec3(0.);offset.xz=bend*(sway*push+curl*tip*ripple);
 // Analytic deformation Jacobian: lighting and normals follow the bend.
 vec2 dx=bend*(sway*(.70*.8*waveDerivative)+curl*(tip*2.8*rippleDerivative+1.2*aPlantLeafFlex.y*ripple));
 vec2 dz=bend*(sway*(.70*.6*waveDerivative)+curl*(-tip*2.2*rippleDerivative+1.2*aPlantLeafFlex.w*ripple));
 vec2 dy=sway*(db*push-bend*.70*2.4*dh*waveDerivative)
        +curl*((db*tip+bend*(.6*dh+1.2*aPlantLeafFlex.z))*ripple-bend*tip*4.5*dh*rippleDerivative);
 vec3 jx=vec3(1.+dx.x,0.,dx.y),jy=vec3(dy.x,1.,dy.y),jz=vec3(dz.x,0.,1.+dz.y);
 bentNormal=normalize(cross(jy,jz)*n.x+cross(jz,jx)*n.y+cross(jx,jy)*n.z);
}
`;

function createPlantFlow(timeObj) {
  return {
    time: timeObj || { value: 0 },
    lastTime: NaN,
    current: { value: new Float32Array([0.82, 0.42]) },
    waves: { value: new Float32Array([0, 1, 0, 1]) }
  };
}

function updatePlantFlow(flow) {
  const t = Number(flow.time.value) || 0;
  if (t === flow.lastTime) return;
  flow.lastTime = t;
  flow.current.value.set([0.82 + 0.12 * Math.sin(t * 0.19), 0.42 + 0.12 * Math.sin(t * 0.13 + 1.4)]);
  flow.waves.value.set([Math.sin(t * 0.90), Math.cos(t * 0.90), Math.sin(t * 1.55), Math.cos(t * 1.55)]);
}

// Connected leaf flex detection per-vertex
function plantLeafFlex(geometry, minY, height) {
  const p = geometry.attributes.position,
    n = p.count,
    parent = new Int32Array(n),
    flex = new Float32Array(n * 4),
    phase = new Float32Array(n);

  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };

  const idx = geometry.index?.array;
  if (!idx) return { flex, phase };

  for (let i = 0; i < idx.length; i += 3) {
    const a = find(idx[i]);
    parent[find(idx[i + 1])] = a;
    parent[find(idx[i + 2])] = a;
  }

  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const key = find(i);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }

  let leaf = 0;
  for (const ids of groups.values()) {
    if (ids.length < 8 || ids.length > 1000) continue;
    let x = 0,
      y = 0,
      z = 0;
    for (const i of ids.slice(0, 3)) {
      x += p.getX(i) / 3;
      y += p.getY(i) / 3;
      z += p.getZ(i) / 3;
    }
    let dx = 0,
      dy = 0,
      dz = 0,
      max = 0;
    for (const i of ids) {
      const a = p.getX(i) - x,
        b = p.getY(i) - y,
        c = p.getZ(i) - z,
        d = a * a + b * b + c * c;
      if (d > max) {
        max = d;
        dx = a;
        dy = b;
        dz = c;
      }
    }
    if (max < 0.0004) continue;
    const length = Math.sqrt(max);
    dx /= max;
    dy /= max;
    dz /= max;
    const variation = (leaf++ * 2.3999632297) % 6.283185307;
    for (const i of ids) {
      const raw = (p.getX(i) - x) * dx + (p.getY(i) - y) * dy + (p.getZ(i) - z) * dz;
      const q = Math.max(0, Math.min(1, raw));
      const gain = Math.min(1, length / 0.2);
      const d = raw > 0 && raw < 1 ? 2 * q * gain : 0;
      flex.set([q * q * gain, d * dx, d * dy, d * dz], i * 4);
      phase[i] = variation;
    }
  }
  return { flex, phase };
}

function enablePlantSway(material, geometry, type = 0, flow) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const minY = box.min.y;
  const height = Math.max(0.001, box.max.y - minY);
  const strength = [0.38, 0.22, 0.32][type] || 0.38;
  const flutter = [0.042, 0.018, 0.035][type] || 0.042;
  const shape = new Float32Array([minY, 1 / height, strength, flutter]);
  const leaf = plantLeafFlex(geometry, minY, height);
  const position = geometry.attributes.position;
  const phases = new Float32Array(position.count * 4);

  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const h = Math.max(0, Math.min(1, (y - minY) / height));
    const slow = -2.4 * h + 0.8 * x + 0.6 * z;
    const fast = -4.5 * h + 2.8 * x - 2.2 * z + leaf.phase[i];
    phases.set([Math.cos(slow), Math.sin(slow), Math.cos(fast), Math.sin(fast)], i * 4);
  }

  const Attribute = position.constructor;
  geometry.setAttribute('aPlantWavePhase', new Attribute(phases, 4));
  geometry.setAttribute('aPlantLeafFlex', new Attribute(leaf.flex, 4));
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += 1.15 * (strength + 2.2 * flutter);

  material.userData.lumaPlantSway = {
    type,
    minY,
    height,
    strength,
    flutter,
    program: PLANT_SWAY_PROGRAM,
    rootPinnedFraction: 0.08
  };
  material.onBeforeRender = () => updatePlantFlow(flow);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPlantCurrent = flow.current;
    shader.uniforms.uPlantWaves = flow.waves;
    shader.uniforms.uPlantShape = { value: shape };
    shader.vertexShader = PLANT_FLOW_GLSL + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
 vec3 lumaPlantOffset,lumaPlantNormal;
 lumaPlantDeform(position,objectNormal,lumaPlantOffset,lumaPlantNormal);
 objectNormal=lumaPlantNormal;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
 transformed+=lumaPlantOffset;`
    );
  };
  material.customProgramCacheKey = () => PLANT_SWAY_PROGRAM;
  material.needsUpdate = true;
  return material;
}

// Submerged underwater fern/grass tufts rooted at y = -0.45 (staying below y = -0.1)
function createRibbonClumpGeometry() {
  const bladeCount = 6;
  const blades = [];

  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2 + Math.sin(i * 1.9) * 0.4;
    const baseRadius = 0.03 + (i % 3) * 0.015;
    // 0.22m to 0.30m height - strictly submerged below y = -0.1 when rooted at -0.45
    const bladeHeight = 0.22 + (i % 4) * 0.025;
    const width = 0.06 + (i % 3) * 0.015;
    const segments = 12;
    const geom = new THREE.PlaneGeometry(width, bladeHeight, 2, segments);
    const pos = geom.attributes.position;

    for (let v = 0; v < pos.count; v++) {
      const yNorm = (pos.getY(v) + bladeHeight / 2) / bladeHeight; // 0 (root) to 1 (tip)
      const taper = Math.sin(Math.PI * (1 - yNorm * 0.45));
      const twist = yNorm * 0.8;
      const outward = baseRadius + yNorm * yNorm * 0.12;

      const px = pos.getX(v) * taper;
      const pz = pos.getZ(v) * taper;
      const cosT = Math.cos(twist),
        sinT = Math.sin(twist);
      const rx = px * cosT - pz * sinT;
      const rz = px * sinT + pz * cosT;

      pos.setX(v, rx + Math.cos(angle) * outward);
      pos.setY(v, yNorm * bladeHeight);
      pos.setZ(v, rz + Math.sin(angle) * outward);
    }
    geom.computeVertexNormals();
    blades.push(geom);
  }

  const merged = BufferGeometryUtils.mergeGeometries(blades);
  blades.forEach((b) => b.dispose());
  return merged;
}

export function UnderwaterRibbonGrass({ count = 150 }) {
  const meshRef = useRef();
  const flowRef = useRef(createPlantFlow());

  // Create geometry and swaying material once
  const { geometry, material } = useMemo(() => {
    const geom = createRibbonClumpGeometry();
    const mat = new THREE.MeshStandardMaterial({
      color: '#2c4734',
      emissive: '#0e1d13',
      emissiveIntensity: 0.25,
      roughness: 0.65,
      metalness: 0.04,
      side: THREE.DoubleSide
    });
    enablePlantSway(mat, geom, 0, flowRef.current);
    return { geometry: geom, material: mat };
  }, []);

  // Set instance matrices once
  const instances = useMemo(() => {
    const list = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.sin(i * 3.7) * 0.6;
      const dist = 1.8 + Math.sqrt(Math.random()) * 21.0;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const rotY = Math.random() * Math.PI * 2;
      const scale = 0.85 + Math.random() * 0.45;

      dummy.position.set(x, -0.45, z); // rooted on riverbed at y = -0.45
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();

      list.push(dummy.matrix.clone());
    }
    return list;
  }, [count]);

  // Apply instance matrices on mount
  React.useEffect(() => {
    if (meshRef.current) {
      for (let i = 0; i < instances.length; i++) {
        meshRef.current.setMatrixAt(i, instances[i]);
      }
      meshRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [instances]);

  // Update travelling waves uniform every frame
  useFrame((state) => {
    flowRef.current.time.value = state.clock.getElapsedTime();
    updatePlantFlow(flowRef.current);
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, count]}
      castShadow={false}
      receiveShadow={false}
    />
  );
}
