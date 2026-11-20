import React, { useRef, useMemo, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const MAX_RIPPLES = 32;
const MAX_PLANKTON = 180;

// ============================================================================
// GLSL Shaders: Soft Studio Ghibli Bioluminescent Water Ripples
// Simulates an angel walking tiptoe on calm water:
// - Airy harmonic capillary wave packets with Gaussian crest damping
// - Luminous celestial cyan & electric turquoise bioluminescent water reaction
// - Lingering soft bioluminescent foot pool
// - Directional golden-peach sunset sheen along sun-facing crests
// ============================================================================

const rippleVertexShader = /* glsl */ `
  attribute float aProgress;
  attribute float aAlpha;

  varying vec2 vUv;
  varying float vProgress;
  varying float vAlpha;

  void main() {
    vUv = uv;
    vProgress = aProgress;
    vAlpha = aAlpha;

    vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const rippleFragmentShader = /* glsl */ `
  varying vec2 vUv;
  varying float vProgress;
  varying float vAlpha;

  // Bioluminescent Color Palette
  uniform vec3 uColorCore;    // Radiant celestial white-aqua: vec3(0.65, 0.95, 0.99)
  uniform vec3 uColorBio;     // Vibrant bioluminescent cyan: vec3(0.13, 0.83, 0.94)
  uniform vec3 uColorDeep;    // Deep marine twilight blue:  vec3(0.01, 0.52, 0.78)
  uniform vec3 uColorSunset;  // Golden-peach sunset gleam:  vec3(1.0, 0.84, 0.65)

  void main() {
    if (vAlpha <= 0.001) discard;

    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    // Outer edge soft Gaussian feathering (smoothly vanishes before geometry boundary)
    float feather = smoothstep(1.0, 0.70, r);

    // Wavefront expansion: non-linear ease-out to mimic water surface tension
    float pWave = clamp(vProgress, 0.0, 1.0);
    float frontR = mix(0.06, 0.94, pow(pWave, 0.64));

    // 1. Primary delicate angel tiptoe crest
    float d1 = abs(r - frontR);
    float crest1 = exp(-d1 * d1 * 95.0);

    // 2. Secondary harmonic capillary ripple trailing right behind
    float d2 = abs(r - frontR * 0.74);
    float crest2 = exp(-d2 * d2 * 75.0) * 0.52;

    // 3. Tertiary ultra-fine capillary wake
    float d3 = abs(r - frontR * 0.48);
    float crest3 = exp(-d3 * d3 * 60.0) * 0.28;

    float totalRipples = crest1 + crest2 + crest3;

    // 4. Soft bioluminescent foot contact pool (glowing water pool where the angel tiptoed)
    float footPool = exp(-r * r * 16.0) * smoothstep(0.85, 0.0, pWave) * 0.75;

    // 5. Bioluminescent Creature Color Blending:
    // Core is incandescent aqua, grading to electric cyan and deep azure
    vec3 bioColor = mix(uColorDeep, uColorBio, crest1 * 0.75 + footPool * 0.85);
    bioColor = mix(bioColor, uColorCore, pow(crest1, 1.8) * 0.7 + footPool * 0.6);

    // Delicate sunset golden peach sheen along ripple crests facing the 5pm sun (-X, -Z)
    vec2 radialDir = r > 0.001 ? normalize(p) : vec2(0.0, 1.0);
    vec2 sunAzimuth = normalize(vec2(-0.68, -0.73));
    float sunFacing = max(dot(radialDir, sunAzimuth), 0.0);
    vec3 sunsetGleam = uColorSunset * (crest1 * 0.35 + crest2 * 0.20) * (0.35 + 0.65 * sunFacing);

    vec3 finalColor = bioColor + sunsetGleam;

    // Final alpha calculation with organic feathering
    float waveAlpha = (totalRipples * 0.85 + footPool) * vAlpha * feather;

    gl_FragColor = vec4(finalColor, waveAlpha);
  }
`;

// ============================================================================
// GLSL Shaders: Micro-Bioluminescent Creatures (Plankton / Dinoflagellates)
// Awakened by the footstep pressure in the shallow water:
// - Soft Gaussian bioluminescent halo
// - Incandescent cellular nucleus
// - Additive light blending for magical underwater glow
// ============================================================================

const planktonVertexShader = /* glsl */ `
  attribute float aAlpha;
  attribute vec3 aColor;

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vUv = uv;
    vAlpha = aAlpha;
    vColor = aColor;

    vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const planktonFragmentShader = /* glsl */ `
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    if (vAlpha <= 0.001) discard;

    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    // Dual-lobe Gaussian emission: soft aura + bright core
    float glow = exp(-r * r * 4.5);
    float core = exp(-r * r * 24.0) * 1.6;

    vec3 col = vColor + vec3(0.5, 0.75, 0.9) * core;
    float alpha = (glow * 0.65 + core * 0.35) * vAlpha;

    gl_FragColor = vec4(col, alpha);
  }
`;

// Celestial bioluminescent color palette for floating plankton organisms
const BIO_COLORS = [
  new THREE.Color('#38bdf8'), // Radiant sky cyan
  new THREE.Color('#22d3ee'), // Electric turquoise
  new THREE.Color('#67e8f9'), // Luminous light aqua
  new THREE.Color('#80e9ff'), // Incandescent cyan
  new THREE.Color('#a5f3fc'), // Pale celestial angel blue
  new THREE.Color('#3b82f6'), // Deep ocean lapis
];

export default function WaterRipples({ playerPosRef, isMovingRef, isGroundedRef }) {
  const rippleMeshRef = useRef();
  const planktonMeshRef = useRef();
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // 1. Water Ripple Pool
  const ripplePool = useMemo(() => {
    return Array.from({ length: MAX_RIPPLES }, () => ({
      active: false,
      x: 0,
      z: 0,
      radius: 0.2,
      maxRadius: 1.4,
      progress: 0,
      opacity: 0,
      baseOpacity: 0.85,
      life: 0,
      maxLife: 1.8,
    }));
  }, []);

  // 2. Bioluminescent Plankton Organisms Pool
  const planktonPool = useMemo(() => {
    return Array.from({ length: MAX_PLANKTON }, () => ({
      active: false,
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      size: 0.045,
      currentSize: 0.045,
      life: 0,
      maxLife: 1.8,
      pulseRate: 8.0,
      pulseOffset: 0,
      color: new THREE.Color('#22d3ee'),
      alpha: 0,
    }));
  }, []);

  // Tracking state for walking footstep cadence
  const nextRippleIndex = useRef(0);
  const nextPlanktonIndex = useRef(0);
  const prevPos = useRef(new THREE.Vector3(0, 0, 0));
  const accumulatedDist = useRef(0);
  const footSide = useRef(1); // 1 = right foot, -1 = left foot
  const lastIdlePulseTime = useRef(0);
  const wasGrounded = useRef(true);

  // Initialize geometries and instanced buffer attributes
  const rippleGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1, 1, 1);
    const progressArr = new Float32Array(MAX_RIPPLES);
    const alphaArr = new Float32Array(MAX_RIPPLES);
    geo.setAttribute('aProgress', new THREE.InstancedBufferAttribute(progressArr, 1));
    geo.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(alphaArr, 1));
    return geo;
  }, []);

  const rippleMat = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: rippleVertexShader,
      fragmentShader: rippleFragmentShader,
      uniforms: {
        uColorCore: { value: new THREE.Color(0.65, 0.95, 0.99) },
        uColorBio: { value: new THREE.Color(0.13, 0.83, 0.94) },
        uColorDeep: { value: new THREE.Color(0.01, 0.52, 0.78) },
        uColorSunset: { value: new THREE.Color(1.0, 0.84, 0.65) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }, []);

  const planktonGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1, 1, 1);
    const alphaArr = new Float32Array(MAX_PLANKTON);
    const colorArr = new Float32Array(MAX_PLANKTON * 3);
    geo.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(alphaArr, 1));
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colorArr, 3));
    return geo;
  }, []);

  const planktonMat = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: planktonVertexShader,
      fragmentShader: planktonFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
  }, []);

  // Helper function to spawn a soft tiptoe ripple
  const spawnRipple = (x, z, intensity = 0.85, maxLife = 1.8, maxRadius = 1.4) => {
    const r = ripplePool[nextRippleIndex.current];
    r.active = true;
    r.x = x;
    r.z = z;
    r.radius = 0.12;
    r.maxRadius = maxRadius;
    r.progress = 0;
    r.life = 0;
    r.maxLife = maxLife;
    r.baseOpacity = intensity;
    r.opacity = intensity;
    nextRippleIndex.current = (nextRippleIndex.current + 1) % MAX_RIPPLES;
  };

  // Helper function to awaken bioluminescent plankton creatures in the water
  const spawnBioluminescentCreatures = (x, z, minCount = 7, maxCount = 11, spread = 0.16) => {
    const count = minCount + Math.floor(Math.random() * (maxCount - minCount + 1));
    for (let i = 0; i < count; i++) {
      const p = planktonPool[nextPlanktonIndex.current];
      p.active = true;
      // Slight radial scatter around footstep point
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.pow(Math.random(), 0.7) * spread;
      p.x = x + Math.cos(angle) * dist;
      p.z = z + Math.sin(angle) * dist;

      // Gentle water wake drift velocity
      const driftSpeed = 0.03 + Math.random() * 0.07;
      p.vx = Math.cos(angle) * driftSpeed;
      p.vz = Math.sin(angle) * driftSpeed;

      p.life = 0;
      p.maxLife = 1.3 + Math.random() * 1.1; // 1.3s - 2.4s lingering glow
      p.size = 0.035 + Math.random() * 0.045;
      p.currentSize = p.size;
      p.pulseRate = 6.0 + Math.random() * 7.0;
      p.pulseOffset = Math.random() * Math.PI * 2;
      p.color = BIO_COLORS[Math.floor(Math.random() * BIO_COLORS.length)];
      p.alpha = 0;

      nextPlanktonIndex.current = (nextPlanktonIndex.current + 1) % MAX_PLANKTON;
    }
  };

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const pPos = playerPosRef?.current;
    if (!pPos) return;

    const isMoving = isMovingRef?.current || false;
    const isGrounded = isGroundedRef?.current !== undefined ? isGroundedRef.current : pPos.y < 0.1;

    // Initialize previous position on first valid frame
    if (prevPos.current.lengthSq() === 0) {
      prevPos.current.copy(pPos);
    }

    // Measure character movement delta
    const dx = pPos.x - prevPos.current.x;
    const dz = pPos.z - prevPos.current.z;
    const moveDist = Math.hypot(dx, dz);

    let heading = 0;
    if (moveDist > 0.0005) {
      heading = Math.atan2(dx, dz);
    }

    // ========================================================================
    // 1. ANGELIC TIPTOE FOOTSTEP TRIGGER
    // ========================================================================
    if (isGrounded && isMoving) {
      accumulatedDist.current += moveDist;
      // Delicate tiptoe angel stride threshold (~0.34m)
      const stepThreshold = 0.34;
      if (accumulatedDist.current >= stepThreshold) {
        accumulatedDist.current %= stepThreshold;
        footSide.current = -footSide.current; // Alternate left and right tiptoes

        // Lateral foot displacement perpendicular to movement heading
        const lateralAngle = heading + Math.PI / 2;
        const footSpread = 0.12; // 12cm between left and right tiptoes
        const footX = pPos.x + Math.cos(lateralAngle) * (footSpread * footSide.current);
        const footZ = pPos.z - Math.sin(lateralAngle) * (footSpread * footSide.current);

        // Spawn soft Ghibli ripple & awaken bioluminescent plankton
        spawnRipple(footX, footZ, 0.88, 1.7, 1.45);
        spawnBioluminescentCreatures(footX, footZ, 8, 12, 0.18);
      }
    } else {
      accumulatedDist.current = 0;
    }

    // Idle Angel Breathing: delicate, faint bioluminescent micro-pulse when standing on water
    if (isGrounded && !isMoving) {
      if (t - lastIdlePulseTime.current > 2.4) {
        lastIdlePulseTime.current = t;
        spawnRipple(pPos.x, pPos.z, 0.42, 2.3, 1.15);
        spawnBioluminescentCreatures(pPos.x, pPos.z, 4, 6, 0.14);
      }
    }

    // Jump Landing: angel gently touches back down on the water surface
    if (!wasGrounded.current && isGrounded) {
      spawnRipple(pPos.x, pPos.z, 1.15, 2.0, 1.8);
      spawnBioluminescentCreatures(pPos.x, pPos.z, 14, 18, 0.32);
    }

    wasGrounded.current = isGrounded;
    prevPos.current.copy(pPos);

    // ========================================================================
    // 2. UPDATE & RENDER WATER RIPPLES
    // ========================================================================
    if (rippleMeshRef.current) {
      const progressAttr = rippleMeshRef.current.geometry.attributes.aProgress;
      const alphaAttr = rippleMeshRef.current.geometry.attributes.aAlpha;

      for (let i = 0; i < MAX_RIPPLES; i++) {
        const r = ripplePool[i];
        if (r.active) {
          r.life += dt;
          if (r.life >= r.maxLife) {
            r.active = false;
            dummy.position.set(0, -100, 0);
            dummy.scale.setScalar(0.001);
            dummy.updateMatrix();
            rippleMeshRef.current.setMatrixAt(i, dummy.matrix);
            progressAttr.setX(i, 1.0);
            alphaAttr.setX(i, 0.0);
          } else {
            const progress = r.life / r.maxLife;
            r.progress = progress;
            // Soft exponential expansion
            const currentRadius = THREE.MathUtils.lerp(0.15, r.maxRadius, Math.pow(progress, 0.65));
            // Organic fade-out: peaks softly near start, decays peacefully
            const fade = Math.pow(1.0 - progress, 1.25);
            r.opacity = r.baseOpacity * fade;

            dummy.position.set(r.x, 0.008, r.z);
            dummy.rotation.set(-Math.PI / 2, 0, 0);
            dummy.scale.set(currentRadius * 2, currentRadius * 2, 1);
            dummy.updateMatrix();
            rippleMeshRef.current.setMatrixAt(i, dummy.matrix);

            progressAttr.setX(i, r.progress);
            alphaAttr.setX(i, r.opacity);
          }
        } else {
          dummy.position.set(0, -100, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          rippleMeshRef.current.setMatrixAt(i, dummy.matrix);
          progressAttr.setX(i, 0.0);
          alphaAttr.setX(i, 0.0);
        }
      }

      rippleMeshRef.current.instanceMatrix.needsUpdate = true;
      progressAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;
    }

    // ========================================================================
    // 3. UPDATE & RENDER BIOLUMINESCENT PLANKTON CREATURES
    // ========================================================================
    if (planktonMeshRef.current) {
      const pAlphaAttr = planktonMeshRef.current.geometry.attributes.aAlpha;
      const pColorAttr = planktonMeshRef.current.geometry.attributes.aColor;

      for (let i = 0; i < MAX_PLANKTON; i++) {
        const p = planktonPool[i];
        if (p.active) {
          p.life += dt;
          if (p.life >= p.maxLife) {
            p.active = false;
            dummy.position.set(0, -100, 0);
            dummy.scale.setScalar(0.001);
            dummy.updateMatrix();
            planktonMeshRef.current.setMatrixAt(i, dummy.matrix);
            pAlphaAttr.setX(i, 0.0);
          } else {
            // Gentle water micro-current drift with fluid viscosity decay
            p.x += p.vx * dt;
            p.z += p.vz * dt;
            const waterDamping = Math.exp(-1.4 * dt);
            p.vx *= waterDamping;
            p.vz *= waterDamping;

            const progress = p.life / p.maxLife;
            // Smooth bell envelope for natural bio-glow ignition and extinction
            const envelope = Math.sin(progress * Math.PI);
            // Delicate organic twinkling pulse
            const twinkle = 0.8 + 0.2 * Math.sin(t * p.pulseRate + p.pulseOffset);
            p.alpha = envelope * twinkle * 0.95;
            p.currentSize = p.size * (0.85 + 0.35 * envelope);

            dummy.position.set(p.x, 0.009, p.z);
            dummy.rotation.set(-Math.PI / 2, 0, 0);
            dummy.scale.set(p.currentSize, p.currentSize, 1);
            dummy.updateMatrix();
            planktonMeshRef.current.setMatrixAt(i, dummy.matrix);

            pAlphaAttr.setX(i, p.alpha);
            pColorAttr.setXYZ(i, p.color.r, p.color.g, p.color.b);
          }
        } else {
          dummy.position.set(0, -100, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          planktonMeshRef.current.setMatrixAt(i, dummy.matrix);
          pAlphaAttr.setX(i, 0.0);
        }
      }

      planktonMeshRef.current.instanceMatrix.needsUpdate = true;
      pAlphaAttr.needsUpdate = true;
      pColorAttr.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* 1. Concentric Soft Ghibli Water Ripples with Custom GLSL Wave Packet */}
      <instancedMesh
        ref={rippleMeshRef}
        args={[rippleGeo, rippleMat, MAX_RIPPLES]}
        frustumCulled={false}
      />

      {/* 2. Micro-Bioluminescent Plankton Organisms awakened around footsteps */}
      <instancedMesh
        ref={planktonMeshRef}
        args={[planktonGeo, planktonMat, MAX_PLANKTON]}
        frustumCulled={false}
      />
    </group>
  );
}
