import React, { useMemo, useRef, useState, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import {
  PORTAL_POSITION,
  PORTAL_RADIUS,
  CHARGE_DURATION,
  EXIT_COOLDOWN,
  DECAY_DURATION,
} from './portalConfig';

// ============================================================================
// GLSL Shader: Inner Sunset-Compatible Water Portal Aura
// ============================================================================
const auraVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const auraFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uInside;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float angle = atan(p.y, p.x);

    // Subtle swirling rune ripples tuned to golden-hour / twilight hues
    float swirl = sin(angle * 6.0 - uTime * (0.9 + uProgress * 3.8) + r * 7.5) * 0.5 + 0.5;
    float ripple = sin(r * 16.0 - uTime * (1.8 + uProgress * 4.2)) * 0.5 + 0.5;

    // Soft radial aura strongest near rim and glowing brighter toward center as it charges
    float rimGlow = smoothstep(0.58, 0.96, r) * (1.0 - smoothstep(0.96, 1.0, r));
    float innerMist = (1.0 - smoothstep(0.0, 0.94, r)) * (0.14 + uProgress * 0.42);
    float coreBloom = (1.0 - smoothstep(0.0, 0.42, r)) * uProgress * 0.45;

    // Warm sunset amber -> pale peach-gold -> gentle cyan-white core near 100%
    vec3 amber = vec3(0.97, 0.67, 0.36);
    vec3 peach = vec3(1.0, 0.87, 0.68);
    vec3 wakeTint = vec3(0.68, 0.92, 1.0);

    vec3 col = mix(amber, peach, swirl * 0.55 + ripple * 0.25);
    col = mix(col, wakeTint, smoothstep(0.55, 1.0, uProgress) * 0.45 + coreBloom * 0.5);

    float intensity = rimGlow * (0.45 + uProgress * 0.55)
      + innerMist * (0.55 + swirl * 0.45)
      + coreBloom;

    float pulse = 1.0 + sin(uTime * (2.2 + uProgress * 9.0)) * (0.06 + uProgress * 0.14);
    float alpha = intensity * pulse * (0.38 + uInside * 0.14 + uProgress * 0.42);

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
  }
`;

// ============================================================================
// GLSL Shader: Diegetic Radial Progress Arc (0% -> 100% over 5.0 seconds)
// Sweeps cleanly clockwise from the front (+Z) around the stone ring.
// ============================================================================
const progressVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const progressFragmentShader = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    // Crisp arc ring sitting just inside the carved stone perimeter
    if (r < 0.78 || r > 0.99) discard;

    // Normalize angle to [0, 1] starting from +Y (maps to +Z on rotated plane)
    float angle = atan(p.x, p.y);
    float normAngle = fract(angle / 6.28318530718);

    // Subtle faint track showing full circle
    float edgeMask = smoothstep(0.78, 0.83, r) * (1.0 - smoothstep(0.94, 0.99, r));
    float trackAlpha = edgeMask * (uProgress > 0.005 ? 0.18 : 0.08);

    // Active charge arc with soft leading tip glow
    float filled = step(normAngle, uProgress);
    float tipDist = abs(normAngle - uProgress);
    float tipGlow = smoothstep(0.06, 0.0, tipDist) * step(0.008, uProgress);

    vec3 trackCol = vec3(0.96, 0.82, 0.65);
    vec3 fillStart = vec3(0.98, 0.72, 0.35);
    vec3 fillEnd = vec3(0.99, 0.95, 0.82);
    vec3 fillCol = mix(fillStart, fillEnd, smoothstep(0.2, 1.0, uProgress));
    vec3 finalCol = mix(trackCol, fillCol, max(filled, tipGlow));

    float pulse = 1.0 + sin(uTime * (3.0 + uProgress * 10.0)) * (0.08 * uProgress);
    float fillAlpha = edgeMask * (filled * 0.92 + tipGlow * 0.65) * pulse;
    float alpha = max(trackAlpha, fillAlpha);

    if (alpha < 0.01) discard;
    gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 1.0));
  }
`;

const PARTICLE_COUNT = 42;

export default function WakePortal({
  playerXZRef,
  onEnterWake,
  returningFromGame = false,
}) {
  const [px, py, pz] = PORTAL_POSITION;

  // 3D animation refs (no React setState inside useFrame)
  const rootGroupRef = useRef();
  const runeRingRef = useRef();
  const innerGlyphRef = useRef();
  const pointLightRef = useRef();
  const particlesRef = useRef();

  // DOM refs for lightweight prompt updates without per-frame React re-renders
  const promptTextRef = useRef(null);
  const promptBarRef = useRef(null);
  const [showPrompt, setShowPrompt] = useState(false);

  // Charge & cooldown state stored strictly in refs
  const progressRef = useRef(0);
  const cooldownRef = useRef(returningFromGame ? EXIT_COOLDOWN : 0);
  const requireExitRef = useRef(returningFromGame);
  const isInsideRef = useRef(false);
  const triggeredRef = useRef(false);

  // Shader material uniforms
  const auraUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uInside: { value: 0 },
    }),
    []
  );

  const progressUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uProgress: { value: 0 },
    }),
    []
  );

  // Soft rising particle positions & per-particle seeds
  const particleData = useMemo(() => {
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    const seeds = new Float32Array(PARTICLE_COUNT * 3); // [angle, radiusRatio, phase]
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const a = Math.random() * Math.PI * 2;
      const rad = 0.55 + Math.random() * 0.45;
      const ph = Math.random();
      seeds[i * 3] = a;
      seeds[i * 3 + 1] = rad;
      seeds[i * 3 + 2] = ph;
      positions[i * 3] = Math.cos(a) * rad * PORTAL_RADIUS;
      positions[i * 3 + 1] = ph * 1.6;
      positions[i * 3 + 2] = Math.sin(a) * rad * PORTAL_RADIUS;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return { geo, positions, seeds };
  }, []);

  // Precomputed 12 stone/rune markers around the floating circular ring
  const runeStones = useMemo(() => {
    const count = 12;
    return Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2;
      const r = PORTAL_RADIUS + 0.02;
      return {
        x: Math.cos(angle) * r,
        z: Math.sin(angle) * r,
        rotY: -angle,
        tall: i % 3 === 0,
      };
    });
  }, []);

  // Soft glowing particle texture
  const particleTexture = useMemo(() => {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(255, 250, 235, 1.0)');
    grad.addColorStop(0.4, 'rgba(253, 196, 120, 0.72)');
    grad.addColorStop(1.0, 'rgba(253, 186, 116, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => {
    return () => {
      particleData.geo.dispose();
      particleTexture.dispose();
    };
  }, [particleData, particleTexture]);

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();

    // Read-only access to the player's current (x, z) coordinates
    const pRef = playerXZRef?.current;
    const dist = pRef ? Math.hypot(pRef.x - px, pRef.z - pz) : Infinity;
    const inside = dist <= PORTAL_RADIUS;

    // Exit cooldown & step-out re-arming so returning from Wake never re-triggers immediately
    if (cooldownRef.current > 0) {
      cooldownRef.current = Math.max(0, cooldownRef.current - delta);
    }
    if (requireExitRef.current && dist > PORTAL_RADIUS + 0.25) {
      requireExitRef.current = false;
    }

    const canCharge = inside && !requireExitRef.current && cooldownRef.current <= 0 && !triggeredRef.current;

    // Smooth 5.0s charge or graceful decay back to 0
    if (canCharge) {
      progressRef.current = Math.min(1.0, progressRef.current + delta / CHARGE_DURATION);
    } else if (!triggeredRef.current && progressRef.current > 0) {
      progressRef.current = Math.max(0.0, progressRef.current - delta / DECAY_DURATION);
    }

    const progress = progressRef.current;

    // Toggle floating prompt visibility only when crossing the portal boundary
    if (inside !== isInsideRef.current) {
      isInsideRef.current = inside;
      setShowPrompt(inside);
    }

    // Update prompt text & progress bar directly in DOM (zero React setState in useFrame)
    if (inside && promptTextRef.current) {
      if (requireExitRef.current || cooldownRef.current > 0) {
        promptTextRef.current.textContent = 'Step out to re-arm Wake';
      } else if (triggeredRef.current) {
        promptTextRef.current.textContent = 'Entering Wake…';
      } else {
        const remaining = Math.max(0, (1.0 - progress) * CHARGE_DURATION);
        promptTextRef.current.textContent = `Hold ${remaining.toFixed(1)}s → Enter Wake`;
      }
    }
    if (inside && promptBarRef.current) {
      promptBarRef.current.style.width = `${(progress * 100).toFixed(1)}%`;
    }

    // Update shader uniforms directly
    auraUniforms.uTime.value = t;
    auraUniforms.uProgress.value = progress;
    auraUniforms.uInside.value = THREE.MathUtils.lerp(auraUniforms.uInside.value, inside ? 1 : 0, 1 - Math.exp(-6 * delta));

    progressUniforms.uTime.value = t;
    progressUniforms.uProgress.value = progress;

    // Accelerate ring rotation & subtle pulsing as charge approaches 5 seconds
    const rotSpeed = 0.18 + progress * 2.1;
    if (runeRingRef.current) {
      runeRingRef.current.rotation.y += rotSpeed * delta;
      runeRingRef.current.position.y = Math.sin(t * 1.6) * 0.006;
    }
    if (innerGlyphRef.current) {
      innerGlyphRef.current.rotation.z -= (0.24 + progress * 2.6) * delta;
    }
    if (rootGroupRef.current) {
      const pulse = 1.0 + Math.sin(t * (2.6 + progress * 9.0)) * (progress * 0.032);
      rootGroupRef.current.scale.set(pulse, 1, pulse);
    }
    if (pointLightRef.current) {
      pointLightRef.current.intensity = 0.65 + progress * 2.4 + Math.sin(t * (3.0 + progress * 8.0)) * (0.12 + progress * 0.35);
    }

    // Animate subtle rising golden particles around the perimeter
    if (particlesRef.current) {
      const posAttr = particleData.geo.attributes.position;
      const seeds = particleData.seeds;
      const riseSpeed = 0.20 + progress * 0.85;
      const maxH = 1.45 + progress * 1.35;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        let ph = seeds[i * 3 + 2] + delta * (riseSpeed / maxH);
        if (ph > 1.0) ph -= 1.0;
        seeds[i * 3 + 2] = ph;

        const baseAngle = seeds[i * 3] + t * (0.16 + progress * 0.85);
        const rad = seeds[i * 3 + 1] * PORTAL_RADIUS * (1.0 - ph * 0.18 * progress);

        posAttr.setXYZ(
          i,
          Math.cos(baseAngle) * rad,
          0.06 + ph * maxH,
          Math.sin(baseAngle) * rad
        );
      }
      posAttr.needsUpdate = true;
    }

    // Fire teleport transition once at 5.0 seconds
    if (progress >= 1.0 && !triggeredRef.current) {
      triggeredRef.current = true;
      onEnterWake?.();
    }
  });

  return (
    <group position={[px, py, pz]}>
      <group ref={rootGroupRef}>
        {/* Flush Floating Stone Base Ring just above the water surface */}
        <mesh position={[0, 0.018, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[PORTAL_RADIUS, 0.125, 14, 64]} />
          <meshStandardMaterial
            color="#5a4942"
            roughness={0.86}
            metalness={0.05}
          />
        </mesh>

        {/* Inner Carved Rim Accent */}
        <mesh position={[0, 0.022, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[PORTAL_RADIUS - 0.19, PORTAL_RADIUS - 0.10, 64]} />
          <meshStandardMaterial
            color="#ffd6a5"
            emissive="#f59e0b"
            emissiveIntensity={0.65}
            roughness={0.4}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Rotating Ring of 12 Serene Stone Rune Markers */}
        <group ref={runeRingRef}>
          {runeStones.map((s, idx) => (
            <group key={`rune-${idx}`} position={[s.x, s.tall ? 0.085 : 0.055, s.z]} rotation={[0, s.rotY, 0]}>
              <mesh>
                <boxGeometry args={[0.16, s.tall ? 0.17 : 0.11, 0.24]} />
                <meshStandardMaterial color="#4e3f3a" roughness={0.82} />
              </mesh>
              {/* Soft inlaid amber glyph dot */}
              <mesh position={[-0.082, 0.01, 0]}>
                <boxGeometry args={[0.012, s.tall ? 0.075 : 0.045, 0.05]} />
                <meshStandardMaterial
                  color="#fff0d4"
                  emissive="#f6ad55"
                  emissiveIntensity={1.6}
                  roughness={0.2}
                />
              </mesh>
            </group>
          ))}
        </group>

        {/* Subtle Inner Rotating Geometric Seal */}
        <mesh ref={innerGlyphRef} position={[0, 0.020, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[PORTAL_RADIUS * 0.56, PORTAL_RADIUS * 0.585, 6]} />
          <meshBasicMaterial
            color="#ffe5be"
            transparent
            opacity={0.42}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>

        {/* Swirling Inner Aura Disc (ShaderMaterial) */}
        <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[PORTAL_RADIUS * 2.02, PORTAL_RADIUS * 2.02]} />
          <shaderMaterial
            vertexShader={auraVertexShader}
            fragmentShader={auraFragmentShader}
            uniforms={auraUniforms}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Diegetic Radial Progress Arc (0% -> 100% over 5.0s) */}
        <mesh position={[0, 0.028, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[PORTAL_RADIUS * 2.08, PORTAL_RADIUS * 2.08]} />
          <shaderMaterial
            vertexShader={progressVertexShader}
            fragmentShader={progressFragmentShader}
            uniforms={progressUniforms}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Subtle Rising Warm Firefly Particles */}
        <points ref={particlesRef} geometry={particleData.geo}>
          <pointsMaterial
            map={particleTexture}
            size={0.24}
            transparent
            opacity={0.78}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            sizeAttenuation
          />
        </points>

        {/* Gentle Golden Point Light pulsing with charge */}
        <pointLight
          ref={pointLightRef}
          position={[0, 0.75, 0]}
          color="#f6ad55"
          intensity={0.65}
          distance={6.5}
          decay={2}
        />
      </group>

      {/* Minimal Floating Prompt — rendered only while standing inside the portal */}
      {showPrompt && (
        <Html center distanceFactor={15} position={[0, 1.55, 0]} style={{ pointerEvents: 'none' }}>
          <div style={{
            background: 'rgba(28, 18, 24, 0.86)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            border: '1.5px solid rgba(246, 173, 85, 0.85)',
            borderRadius: '9999px',
            padding: '7px 16px 8px',
            color: '#fff7ed',
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: '12.5px',
            fontWeight: 700,
            letterSpacing: '0.06em',
            whiteSpace: 'nowrap',
            boxShadow: '0 6px 24px rgba(0, 0, 0, 0.45), 0 0 18px rgba(246, 173, 85, 0.35)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '5px',
            minWidth: '176px',
          }}>
            <span ref={promptTextRef}>Hold 5.0s → Enter Wake</span>
            <div style={{
              width: '100%',
              height: '4px',
              borderRadius: '9999px',
              background: 'rgba(255, 255, 255, 0.16)',
              overflow: 'hidden',
            }}>
              <div
                ref={promptBarRef}
                style={{
                  width: '0%',
                  height: '100%',
                  borderRadius: '9999px',
                  background: 'linear-gradient(90deg, #f59e0b, #fde68a, #bae6fd)',
                }}
              />
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}
