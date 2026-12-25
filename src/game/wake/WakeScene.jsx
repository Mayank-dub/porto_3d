import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  ARENA_RADIUS,
  SAFE_SHRINE_RADIUS,
  MAX_RIPPLES,
  MAX_ORBS,
  MAX_TAIL,
  SHADOW_COUNT,
  PARTICLE_BURST_MAX,
  INITIAL_HEARTS,
  INVULN_DURATION,
  COMBO_DURATION,
  DASH_DURATION,
  DASH_COOLDOWN,
  DASH_ORB_CD_REDUCTION,
  DASH_MAGNET_RADIUS,
  DASH_KNOCKBACK_RADIUS,
  PRISM_BANK_THRESHOLD,
  ORB_BASE_VALUE,
  PRISM_ORB_VALUE,
  PICKUP_RADIUS,
  GHOST_SAMPLE_INTERVAL,
  GHOST_MAX_SAMPLES,
  getDailySeedString,
  hashSeedString,
  createSeededRng,
  getMultiplier,
  saveBestRun,
} from './wakeConstants';
import {
  wakeWaterVertexShader,
  wakeWaterFragmentShader,
  createWakeWaterUniforms,
} from './wakeWaterShader';
import { wakeAudio } from './WakeAudio';
import WakePerimeterLOD from './WakePerimeterLOD';

const RIPPLE_SPEED = 9.5; // Must match GLSL shader speed (maxR / 9.5)
const BASE_FOV = 44;
const DASH_FOV_KICK = 7.5; // +7.5° burst FOV while dashing

function lerpAngle(start, end, alpha) {
  let diff = (end - start) % (Math.PI * 2);
  if (diff < -Math.PI) diff += Math.PI * 2;
  if (diff > Math.PI) diff -= Math.PI * 2;
  return start + diff * alpha;
}

// Reusable scratch objects (zero per-frame allocations)
const _dummy = new THREE.Object3D();
const _colorGold = new THREE.Color('#fde047');
const _colorGoldBright = new THREE.Color('#fef3c7');
const _colorPrism = new THREE.Color('#7dd3fc');
const _colorSparkGold = new THREE.Color('#fcd34d');
const _colorSparkCyan = new THREE.Color('#bae6fd');
const _colorSparkRed = new THREE.Color('#fb7185');
const _skyAmber = new THREE.Color('#3b2530');
const _skyViolet = new THREE.Color('#171230');
const _skyCurrent = new THREE.Color('#3b2530');

function createInitialOrbs(seedStr) {
  const rng = createSeededRng(hashSeedString(seedStr));
  const orbs = [];
  for (let i = 0; i < MAX_ORBS; i++) {
    // Cluster orbs in scenic exploration rings outside the safe shrine
    const ringBand = i % 3;
    const minR = ringBand === 0 ? 8.5 : ringBand === 1 ? 18.0 : 28.5;
    const maxR = ringBand === 0 ? 15.5 : ringBand === 1 ? 26.0 : 39.5;
    const angle = (i / MAX_ORBS) * Math.PI * 2 * 3 + rng() * 0.45;
    const r = minR + rng() * (maxR - minR);
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    orbs.push({
      x,
      z,
      baseX: x,
      baseZ: z,
      vx: 0,
      vz: 0,
      active: true,
      respawnTimer: 0,
      isPrism: false,
      bobPhase: rng() * Math.PI * 2,
      scattered: false,
    });
  }
  return orbs;
}

function createInitialShadows() {
  return Array.from({ length: SHADOW_COUNT }, (_, i) => {
    const angle = (i / SHADOW_COUNT) * Math.PI * 2;
    const patrolR = 13.5 + (i % 3) * 8.5;
    return {
      x: Math.cos(angle) * patrolR,
      z: Math.sin(angle) * patrolR,
      vx: 0,
      vz: 0,
      yaw: angle + Math.PI / 2,
      state: 'patrol', // 'patrol' | 'surge' | 'stunned'
      targetX: 0,
      targetZ: 0,
      stateTimer: 0,
      patrolAngle: angle,
      patrolRadius: patrolR,
      patrolSpeed: (i % 2 === 0 ? 1 : -1) * (0.20 + (i % 3) * 0.05),
      lastRippleId: -1,
    };
  });
}

// Self-contained cute fairy runner avatar (decoupled copy matching portfolio spirit)
function WakeRunner({ groupRef, leftWingRef, rightWingRef, bodyMatRef }) {
  return (
    <group ref={groupRef}>
      {/* Soft warm contact ring */}
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.32, 0.40, 28]} />
        <meshBasicMaterial color="#fde68a" transparent opacity={0.72} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>

      {/* Body / Tunic */}
      <mesh position={[0, 0.42, 0]}>
        <cylinderGeometry args={[0.20, 0.28, 0.50, 16]} />
        <meshStandardMaterial ref={bodyMatRef} color="#e11d48" roughness={0.55} />
      </mesh>

      {/* Yellow Collar */}
      <mesh position={[0, 0.66, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.17, 0.045, 8, 18]} />
        <meshStandardMaterial color="#fde047" roughness={0.5} />
      </mesh>

      {/* Head */}
      <mesh position={[0, 0.88, 0]}>
        <sphereGeometry args={[0.24, 18, 16]} />
        <meshStandardMaterial color="#ffe2cf" emissive="#ffd1b8" emissiveIntensity={0.14} roughness={0.55} />
      </mesh>

      {/* Fluffy short bob hair */}
      <mesh position={[0, 0.96, -0.05]} scale={[1.15, 1.05, 1.08]}>
        <sphereGeometry args={[0.23, 18, 14]} />
        <meshStandardMaterial color="#3b2316" roughness={0.65} />
      </mesh>

      {/* Translucent Neon Light-Blue Fairy Wings */}
      <group ref={leftWingRef} position={[-0.05, 0.62, -0.18]} rotation={[0, -0.5, 0]}>
        <mesh position={[-0.24, 0.08, 0]} scale={[1.15, 0.72, 0.06]}>
          <sphereGeometry args={[0.24, 12, 10]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.62} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      </group>
      <group ref={rightWingRef} position={[0.05, 0.62, -0.18]} rotation={[0, 0.5, 0]}>
        <mesh position={[0.24, 0.08, 0]} scale={[1.15, 0.72, 0.06]}>
          <sphereGeometry args={[0.24, 12, 10]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.62} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

export default function WakeScene({
  phase,
  runId,
  bestRun,
  onHudUpdate,
  onGameOver,
}) {
  const { camera } = useThree();
  const dailySeed = useMemo(() => getDailySeedString(), []);

  // Refs for meshes & shaders
  const waterUniforms = useMemo(() => createWakeWaterUniforms(), []);
  const playerGroupRef = useRef();
  const leftWingRef = useRef();
  const rightWingRef = useRef();
  const bodyMatRef = useRef();
  const ghostGroupRef = useRef();
  const orbMeshRef = useRef();
  const tailMeshRef = useRef();
  const burstMeshRef = useRef();
  const shadowGroupRefs = useRef([]);
  const shadowEyeMatRefs = useRef([]);
  const shrineRingRef = useRef();
  const shrineCoreRef = useRef();
  const bgColorRef = useRef();
  const fogExpRef = useRef();
  const camLookAt = useRef(new THREE.Vector3(0, 0, 0));

  // Input refs (keyboard + pointer/touch drag steering)
  const keysRef = useRef({ w: false, s: false, a: false, d: false });
  const dragVecRef = useRef({ active: false, startX: 0, startY: 0, dx: 0, dz: 0 });
  const dashPressedRef = useRef(false);

  // All high-frequency simulation state lives strictly inside simRef
  const simRef = useRef(null);

  const initSim = () => {
    simRef.current = {
      phase: 'playing',
      runTime: 0,
      player: {
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        yaw: Math.PI,
        roll: 0,
        hopPhase: 0,
        dashTimer: 0,
        dashCd: 0,
        dashDirX: 0,
        dashDirZ: 1,
        invulnTimer: 0,
        stepAccum: 0,
      },
      rippleHead: 0,
      rippleSeq: 1,
      ripples: Array.from({ length: MAX_RIPPLES }, () => ({
        id: 0,
        x: 0,
        z: 0,
        age: 99,
        maxRadius: 1,
        strength: 0,
      })),
      orbs: createInitialOrbs(dailySeed),
      tail: [], // [{ x, z, isPrism }]
      shadows: createInitialShadows(),
      bursts: Array.from({ length: PARTICLE_BURST_MAX }, () => ({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.6,
        scale: 0.1,
        colorType: 0, // 0 gold, 1 cyan, 2 red
      })),
      burstHead: 0,
      shockwave: { x: 0, z: 0, radius: 0, maxRadius: 1, alpha: 0 },
      score: 0,
      carried: 0,
      carriedBaseSum: 0,
      maxChain: 0,
      lives: INITIAL_HEARTS,
      comboTimer: 0,
      bankTimer: 0,
      bankSessionCount: 0,
      bankSessionPoints: 0,
      inSafeZone: true,
      sampleTimer: 0,
      currentPath: [[0, 0, 0]],
      bestPath: Array.isArray(bestRun?.path) ? bestRun.path : [],
      bestScoreAtStart: bestRun?.bestScore || 0,
      lastHud: {
        score: -1,
        carried: -1,
        multiplier: -1,
        lives: -1,
        comboPct: -1,
        dashPct: -1,
        inSafeZone: null,
        maxChain: -1,
        eventText: '',
      },
      eventTimer: 0,
      eventText: '',
      hitstopTimer: 0,
      shakeTimer: 0,
      shakeAmp: 0,
      currentFov: BASE_FOV,
      riskBlend: 0,
    };
  };

  if (!simRef.current) {
    initSim();
  }

  // Reinitialize simulation cleanly on Play Again (runId increments)
  useEffect(() => {
    if (phase === 'playing') {
      initSim();
      onHudUpdate?.({
        score: 0,
        carried: 0,
        multiplier: 1,
        lives: INITIAL_HEARTS,
        comboPct: 0,
        dashPct: 100,
        inSafeZone: true,
        maxChain: 0,
        eventText: '',
        seed: dailySeed,
      });
    } else if (simRef.current) {
      simRef.current.phase = phase;
    }
  }, [runId, phase]);

  // Keep bestPath fresh if updated
  useEffect(() => {
    if (simRef.current && Array.isArray(bestRun?.path)) {
      simRef.current.bestPath = bestRun.path;
    }
  }, [bestRun]);

  // Spawn helper: pushes into circular ripple sonar buffer (shared by shader & shadow AI)
  const emitRipple = (sim, x, z, maxRadius, strength) => {
    const slot = sim.ripples[sim.rippleHead];
    slot.id = sim.rippleSeq++;
    slot.x = x;
    slot.z = z;
    slot.age = 0;
    slot.maxRadius = maxRadius;
    slot.strength = strength;
    sim.rippleHead = (sim.rippleHead + 1) % MAX_RIPPLES;
  };

  const emitBurst = (sim, x, y, z, count, colorType = 0, speed = 4.2) => {
    for (let i = 0; i < count; i++) {
      const p = sim.bursts[sim.burstHead];
      const a = Math.random() * Math.PI * 2;
      const sp = (0.35 + Math.random() * 0.65) * speed;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(a) * sp;
      p.vy = 1.6 + Math.random() * 2.8;
      p.vz = Math.sin(a) * sp;
      p.age = 0;
      p.life = 0.42 + Math.random() * 0.36;
      p.scale = 0.11 + Math.random() * 0.09;
      p.colorType = colorType;
      sim.burstHead = (sim.burstHead + 1) % PARTICLE_BURST_MAX;
    }
  };

  const spawnPrismOrb = (sim) => {
    // Pick an inactive orb slot (or overwrite a far ordinary orb)
    let target = sim.orbs.find((o) => !o.active);
    if (!target) {
      target = sim.orbs[Math.floor(Math.random() * sim.orbs.length)];
    }
    const angle = Math.random() * Math.PI * 2;
    const dist = 12 + Math.random() * 14;
    target.x = Math.cos(angle) * dist;
    target.z = Math.sin(angle) * dist;
    target.baseX = target.x;
    target.baseZ = target.z;
    target.vx = 0;
    target.vz = 0;
    target.active = true;
    target.respawnTimer = 0;
    target.isPrism = true;
    target.scattered = false;
    emitBurst(sim, target.x, 0.5, target.z, 14, 1, 5.2);
  };

  // Keyboard & Pointer/Touch Drag Listeners
  useEffect(() => {
    const onKeyDown = (e) => {
      wakeAudio.unlock();
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          keysRef.current.w = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          keysRef.current.s = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          keysRef.current.a = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          keysRef.current.d = true;
          break;
        case 'Space':
        case 'ShiftLeft':
        case 'ShiftRight':
          if (simRef.current?.phase === 'playing') {
            e.preventDefault();
            dashPressedRef.current = true;
          }
          break;
        default:
          break;
      }
    };

    const onKeyUp = (e) => {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          keysRef.current.w = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          keysRef.current.s = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          keysRef.current.a = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          keysRef.current.d = false;
          break;
        default:
          break;
      }
    };

    const onPointerDown = (e) => {
      if (e.target.tagName === 'BUTTON') return;
      wakeAudio.unlock();
      dragVecRef.current.active = true;
      dragVecRef.current.startX = e.clientX;
      dragVecRef.current.startY = e.clientY;
      dragVecRef.current.dx = 0;
      dragVecRef.current.dz = 0;
    };

    const onPointerMove = (e) => {
      if (!dragVecRef.current.active) return;
      const dx = e.clientX - dragVecRef.current.startX;
      const dy = e.clientY - dragVecRef.current.startY;
      const len = Math.hypot(dx, dy);
      if (len > 10) {
        const strength = Math.min(len / 55, 1.0);
        dragVecRef.current.dx = (dx / len) * strength;
        dragVecRef.current.dz = (dy / len) * strength;
      } else {
        dragVecRef.current.dx = 0;
        dragVecRef.current.dz = 0;
      }
    };

    const onPointerUp = () => {
      dragVecRef.current.active = false;
      dragVecRef.current.dx = 0;
      dragVecRef.current.dz = 0;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  // Clean up simulation & audio tension hum on unmount
  useEffect(() => {
    return () => {
      wakeAudio.setTension(0, false);
    };
  }, []);

  // ============================================================================
  // MAIN 60 FPS SIMULATION LOOP (Pure 2D x/z math inside refs)
  // ============================================================================
  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const sim = simRef.current;
    if (!sim) return;

    const p = sim.player;
    const isPlaying = sim.phase === 'playing';

    // Hitstop freeze-frame (~60ms impact freeze on hit or golden shockwave)
    if (sim.hitstopTimer > 0) {
      sim.hitstopTimer = Math.max(0, sim.hitstopTimer - dt);
      if (sim.shakeTimer > 0) {
        sim.shakeTimer = Math.max(0, sim.shakeTimer - dt);
      }
      return;
    }

    if (sim.shakeTimer > 0) {
      sim.shakeTimer = Math.max(0, sim.shakeTimer - dt);
    }

    if (isPlaying) {
      sim.runTime += dt;

      // 1. Gather Movement Input (Keyboard + Touch/Pointer Drag)
      let inX = (keysRef.current.d ? 1 : 0) - (keysRef.current.a ? 1 : 0);
      let inZ = (keysRef.current.s ? 1 : 0) - (keysRef.current.w ? 1 : 0);
      if (inX === 0 && inZ === 0 && dragVecRef.current.active) {
        inX = dragVecRef.current.dx;
        inZ = dragVecRef.current.dz;
      }
      const inLen = Math.hypot(inX, inZ);
      if (inLen > 1) {
        inX /= inLen;
        inZ /= inLen;
      }

      // 2. Water-Skip Dash (Space / Shift)
      if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);
      if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
      if (sim.eventTimer > 0) {
        sim.eventTimer = Math.max(0, sim.eventTimer - dt);
        if (sim.eventTimer <= 0) sim.eventText = '';
      }

      if (dashPressedRef.current) {
        dashPressedRef.current = false;
        if (p.dashCd <= 0 && p.dashTimer <= 0) {
          p.dashTimer = DASH_DURATION;
          p.dashCd = DASH_COOLDOWN;
          const speedLen = Math.hypot(p.vx, p.vz);
          if (inLen > 0.1) {
            p.dashDirX = inX / inLen;
            p.dashDirZ = inZ / inLen;
          } else if (speedLen > 0.5) {
            p.dashDirX = p.vx / speedLen;
            p.dashDirZ = p.vz / speedLen;
          } else {
            p.dashDirX = Math.sin(p.yaw);
            p.dashDirZ = Math.cos(p.yaw);
          }

          // Wide dash shockwave ripple + visual blast
          emitRipple(sim, p.x, p.z, 17.5, 1.45);
          sim.shockwave.x = p.x;
          sim.shockwave.z = p.z;
          sim.shockwave.radius = 0.8;
          sim.shockwave.maxRadius = 11.5;
          sim.shockwave.alpha = 0.85;
          emitBurst(sim, p.x, 0.35, p.z, 16, 1, 5.8);
          sim.shakeTimer = 0.16;
          sim.shakeAmp = 0.24;
          wakeAudio.playDash();

          // Knock nearby shadows back
          for (let i = 0; i < sim.shadows.length; i++) {
            const s = sim.shadows[i];
            const dx = s.x - p.x;
            const dz = s.z - p.z;
            const d = Math.hypot(dx, dz);
            if (d < DASH_KNOCKBACK_RADIUS && d > 0.01) {
              const push = (1 - d / DASH_KNOCKBACK_RADIUS) * 14 + 6;
              s.vx += (dx / d) * push;
              s.vz += (dz / d) * push;
              s.state = 'stunned';
              s.stateTimer = 0.9;
            }
          }
        }
      }

      // Smooth responsive 2D movement with slight speed boost from carried orbs & subtle water drag
      const orbSpeedBoost = Math.min(sim.carried * 0.14, 2.2);
      const maxSpeed = 8.4 + orbSpeedBoost;

      if (p.dashTimer > 0) {
        p.dashTimer = Math.max(0, p.dashTimer - dt);
        const dashSpeed = 23.5;
        p.vx = p.dashDirX * dashSpeed;
        p.vz = p.dashDirZ * dashSpeed;

        // Dash magnet-pulls nearby orbs within ~6.2 units straight to the player
        for (let i = 0; i < sim.orbs.length; i++) {
          const o = sim.orbs[i];
          if (!o.active) continue;
          const dx = p.x - o.x;
          const dz = p.z - o.z;
          const d = Math.hypot(dx, dz);
          if (d < DASH_MAGNET_RADIUS && d > 0.05) {
            const pull = 21.0 * dt;
            o.x += (dx / d) * pull;
            o.z += (dz / d) * pull;
          }
        }
      } else {
        const accel = inLen > 0.05 ? 36.0 : 0.0;
        p.vx += inX * accel * dt;
        p.vz += inZ * accel * dt;
        const drag = Math.exp(-(inLen > 0.05 ? 3.8 : 6.2) * dt);
        p.vx *= drag;
        p.vz *= drag;
        const curSp = Math.hypot(p.vx, p.vz);
        if (curSp > maxSpeed) {
          p.vx = (p.vx / curSp) * maxSpeed;
          p.vz = (p.vz / curSp) * maxSpeed;
        }
      }

      p.x += p.vx * dt;
      p.z += p.vz * dt;

      // Keep inside circular basin
      const pDist = Math.hypot(p.x, p.z);
      if (pDist > ARENA_RADIUS - 1.2) {
        const inv = (ARENA_RADIUS - 1.2) / pDist;
        p.x *= inv;
        p.z *= inv;
        // Gently slide velocity inward
        const nx = p.x / (ARENA_RADIUS - 1.2);
        const nz = p.z / (ARENA_RADIUS - 1.2);
        const dot = p.vx * nx + p.vz * nz;
        if (dot > 0) {
          p.vx -= dot * nx * 1.1;
          p.vz -= dot * nz * 1.1;
        }
      }

      // Soft heading & turn banking
      const speed = Math.hypot(p.vx, p.vz);
      if (speed > 0.35) {
        const targetYaw = Math.atan2(p.vx, p.vz);
        const prevYaw = p.yaw;
        p.yaw = lerpAngle(p.yaw, targetYaw, 1 - Math.exp(-12 * dt));
        let turnDelta = (p.yaw - prevYaw) % (Math.PI * 2);
        if (turnDelta < -Math.PI) turnDelta += Math.PI * 2;
        if (turnDelta > Math.PI) turnDelta -= Math.PI * 2;
        const desiredRoll = THREE.MathUtils.clamp(-turnDelta * 5.5, -0.35, 0.35);
        p.roll = THREE.MathUtils.lerp(p.roll, desiredRoll, 1 - Math.exp(-10 * dt));
      } else {
        p.roll = THREE.MathUtils.lerp(p.roll, 0, 1 - Math.exp(-8 * dt));
      }

      // Footstep ripple emission (faster movement -> wider, stronger sonar ripples)
      if (speed > 0.8) {
        p.hopPhase += speed * dt * 1.3;
        p.stepAccum += speed * dt;
        const cadence = p.dashTimer > 0 ? 1.5 : 2.3;
        if (p.stepAccum >= cadence) {
          p.stepAccum %= cadence;
          const speedRatio = THREE.MathUtils.clamp(speed / 12.0, 0.25, 1.4);
          const maxR = 6.2 + speedRatio * 9.5;
          const strength = 0.55 + speedRatio * 0.72;
          emitRipple(sim, p.x, p.z, maxR, strength);
        }
      }

      // 3. Combo Timer
      if (sim.carried > 0 && !sim.inSafeZone) {
        sim.comboTimer = Math.max(0, sim.comboTimer - dt);
        if (sim.comboTimer <= 0) {
          // Combo decays gently by releasing one trailing multiplier window (refresh on next orb)
          sim.comboTimer = 0;
        }
      }

      // 4. Safe Shrine Banking vs Risk State
      const inSafe = Math.hypot(p.x, p.z) <= SAFE_SHRINE_RADIUS;
      if (inSafe && !sim.inSafeZone) {
        sim.bankTimer = 0.02;
        sim.bankSessionCount = 0;
        sim.bankSessionPoints = 0;
      }
      sim.inSafeZone = inSafe;

      if (inSafe && sim.carried > 0) {
        sim.bankTimer -= dt;
        if (sim.bankTimer <= 0) {
          sim.bankTimer = 0.068; // Rapid tactile orb drain into shrine
          const drained = sim.tail.pop();
          const mult = getMultiplier(sim.carried);
          const basePts = drained?.isPrism ? PRISM_ORB_VALUE : ORB_BASE_VALUE;
          const earned = basePts * mult;
          sim.score += earned;
          sim.carried -= 1;
          sim.carriedBaseSum = Math.max(0, sim.carriedBaseSum - basePts);
          sim.bankSessionCount += 1;
          sim.bankSessionPoints += earned;
          if (sim.bankSessionCount > sim.maxChain) {
            sim.maxChain = sim.bankSessionCount;
          }

          emitBurst(sim, 0, 0.85, 0, drained?.isPrism ? 14 : 6, drained?.isPrism ? 1 : 0, 4.4);
          wakeAudio.playBankTick(sim.bankSessionCount);

          // Banking 15+ at once -> MASSIVE golden shockwave + stun shadows + spawn Prism Orb!
          if (sim.bankSessionCount === PRISM_BANK_THRESHOLD) {
            sim.shockwave.x = 0;
            sim.shockwave.z = 0;
            sim.shockwave.radius = 1.2;
            sim.shockwave.maxRadius = 38.0;
            sim.shockwave.alpha = 1.0;
            emitRipple(sim, 0, 0, 34, 1.8);
            emitBurst(sim, 0, 1.1, 0, 28, 0, 9.5);
            sim.hitstopTimer = 0.064;
            sim.shakeTimer = 0.32;
            sim.shakeAmp = 0.55;
            wakeAudio.playShockwave();
            sim.eventText = 'Golden Shockwave! Prism Orb Spawned!';
            sim.eventTimer = 2.6;

            for (let i = 0; i < sim.shadows.length; i++) {
              sim.shadows[i].state = 'stunned';
              sim.shadows[i].stateTimer = 3.6;
            }
            spawnPrismOrb(sim);
          } else if (sim.carried === 0 && sim.bankSessionCount >= 4) {
            sim.eventText = `Banked ${sim.bankSessionCount} • +${sim.bankSessionPoints.toLocaleString()}`;
            sim.eventTimer = 1.9;
          }
        }
      }

      // 5. Orbs: Scatter motion, Respawn, Pickup & Curving Tail
      for (let i = 0; i < sim.orbs.length; i++) {
        const o = sim.orbs[i];
        if (!o.active) {
          o.respawnTimer -= dt;
          if (o.respawnTimer <= 0 && !o.isPrism) {
            o.x = o.baseX;
            o.z = o.baseZ;
            o.vx = 0;
            o.vz = 0;
            o.active = true;
            o.scattered = false;
          }
          continue;
        }

        // Apply scatter drift (from shadow hit)
        if (Math.hypot(o.vx, o.vz) > 0.05) {
          o.x += o.vx * dt;
          o.z += o.vz * dt;
          o.vx *= Math.exp(-3.2 * dt);
          o.vz *= Math.exp(-3.2 * dt);
          const od = Math.hypot(o.x, o.z);
          if (od > ARENA_RADIUS - 2.0) {
            o.x *= (ARENA_RADIUS - 2.0) / od;
            o.z *= (ARENA_RADIUS - 2.0) / od;
            o.vx *= -0.4;
            o.vz *= -0.4;
          }
          // Keep scattered orbs outside Safe Shrine so player has to swim out to recover them
          if (od < SAFE_SHRINE_RADIUS + 1.5 && od > 0.01) {
            o.x *= (SAFE_SHRINE_RADIUS + 1.5) / od;
            o.z *= (SAFE_SHRINE_RADIUS + 1.5) / od;
          }
        }

        // Pickup check
        const dist = Math.hypot(p.x - o.x, p.z - o.z);
        if (dist <= PICKUP_RADIUS) {
          o.active = false;
          o.respawnTimer = 16 + Math.random() * 8;
          sim.carried += 1;
          sim.carriedBaseSum += o.isPrism ? PRISM_ORB_VALUE : ORB_BASE_VALUE;
          sim.comboTimer = COMBO_DURATION;
          p.dashCd = Math.max(0, p.dashCd - DASH_ORB_CD_REDUCTION);

          if (sim.tail.length < MAX_TAIL) {
            const anchor = sim.tail.length > 0 ? sim.tail[sim.tail.length - 1] : p;
            sim.tail.push({ x: anchor.x, z: anchor.z, isPrism: o.isPrism });
          }

          emitBurst(sim, o.x, 0.55, o.z, o.isPrism ? 18 : 7, o.isPrism ? 1 : 0, 4.0);
          emitRipple(sim, o.x, o.z, o.isPrism ? 10.5 : 5.5, 0.72);
          wakeAudio.playPickup(sim.carried, o.isPrism);

          if (o.isPrism) {
            sim.eventText = 'Prism Orb Caught! Return to Shrine!';
            sim.eventTimer = 2.4;
            o.isPrism = false;
          }
        }
      }

      // Physicalized curving follow-distance tail chain behind player
      const segDist = 0.78;
      for (let i = 0; i < sim.tail.length; i++) {
        const seg = sim.tail[i];
        const leader = i === 0 ? p : sim.tail[i - 1];
        const dx = leader.x - seg.x;
        const dz = leader.z - seg.z;
        const d = Math.hypot(dx, dz);
        if (d > segDist) {
          const pull = (d - segDist) * (1 - Math.exp(-16 * dt));
          seg.x += (dx / d) * pull;
          seg.z += (dz / d) * pull;
        }
      }

      // 6. Advance Shared Circular Ripple Buffer
      for (let i = 0; i < MAX_RIPPLES; i++) {
        const rp = sim.ripples[i];
        if (rp.strength <= 0.005) continue;
        rp.age += dt;
        const maxLife = Math.max(rp.maxRadius / RIPPLE_SPEED, 0.25);
        if (rp.age >= maxLife) {
          rp.strength = 0;
          rp.age = 99;
        }
      }

      // Advance shockwave visual
      if (sim.shockwave.alpha > 0) {
        sim.shockwave.radius += dt * (sim.shockwave.maxRadius * 1.45);
        sim.shockwave.alpha = Math.max(0, sim.shockwave.alpha - dt * 1.25);
      }

      // 7. Shadow Wake Hunters AI (Driven by EXACT SAME ripple sonar buffer!)
      for (let i = 0; i < sim.shadows.length; i++) {
        const s = sim.shadows[i];

        if (s.state === 'stunned') {
          s.stateTimer -= dt;
          s.vx *= Math.exp(-3.0 * dt);
          s.vz *= Math.exp(-3.0 * dt);
          if (s.stateTimer <= 0) {
            s.state = 'patrol';
          }
        } else {
          // Ripple detection: check if an expanding ring front is crossing this shadow
          for (let rIdx = 0; rIdx < MAX_RIPPLES; rIdx++) {
            const rp = sim.ripples[rIdx];
            if (rp.strength < 0.45 || rp.id === s.lastRippleId) continue;
            const maxLife = Math.max(rp.maxRadius / RIPPLE_SPEED, 0.25);
            const life = rp.age / maxLife;
            if (life <= 0 || life >= 1) continue;
            const curR = 0.25 + (rp.maxRadius - 0.25) * life;
            const dToOrigin = Math.hypot(s.x - rp.x, s.z - rp.z);
            if (Math.abs(dToOrigin - curR) < 0.9) {
              s.lastRippleId = rp.id;
              s.targetX = rp.x;
              s.targetZ = rp.z;
              if (s.state !== 'surge') wakeAudio.playAlert();
              s.state = 'surge';
              s.stateTimer = 3.2;
              break;
            }
          }

          if (s.state === 'surge') {
            s.stateTimer -= dt;
            const dx = s.targetX - s.x;
            const dz = s.targetZ - s.z;
            const d = Math.hypot(dx, dz);
            if (d < 1.2 || s.stateTimer <= 0) {
              s.state = 'patrol';
            } else {
              const surgeSp = 7.4 + Math.min(sim.runTime * 0.015, 2.2);
              s.vx = THREE.MathUtils.lerp(s.vx, (dx / d) * surgeSp, 1 - Math.exp(-5 * dt));
              s.vz = THREE.MathUtils.lerp(s.vz, (dz / d) * surgeSp, 1 - Math.exp(-5 * dt));
            }
          } else {
            // Calm circular patrol around the shallow basin
            s.patrolAngle += s.patrolSpeed * dt;
            const tx = Math.cos(s.patrolAngle) * s.patrolRadius;
            const tz = Math.sin(s.patrolAngle) * s.patrolRadius;
            const dx = tx - s.x;
            const dz = tz - s.z;
            const d = Math.hypot(dx, dz) || 1;
            const patrolSp = 3.6;
            s.vx = THREE.MathUtils.lerp(s.vx, (dx / d) * patrolSp, 1 - Math.exp(-3 * dt));
            s.vz = THREE.MathUtils.lerp(s.vz, (dz / d) * patrolSp, 1 - Math.exp(-3 * dt));
          }
        }

        s.x += s.vx * dt;
        s.z += s.vz * dt;

        // Safe Shrine Barrier repels shadows cleanly
        const sDist = Math.hypot(s.x, s.z);
        const minSafe = SAFE_SHRINE_RADIUS + 0.85;
        if (sDist < minSafe && sDist > 0.01) {
          s.x = (s.x / sDist) * minSafe;
          s.z = (s.z / sDist) * minSafe;
          const nx = s.x / minSafe;
          const nz = s.z / minSafe;
          s.vx = nx * 4.5;
          s.vz = nz * 4.5;
          if (s.state === 'surge') s.state = 'patrol';
        }
        if (sDist > ARENA_RADIUS - 2.0) {
          s.x *= (ARENA_RADIUS - 2.0) / sDist;
          s.z *= (ARENA_RADIUS - 2.0) / sDist;
        }

        const sp = Math.hypot(s.vx, s.vz);
        if (sp > 0.2) {
          s.yaw = lerpAngle(s.yaw, Math.atan2(s.vx, s.vz), 1 - Math.exp(-9 * dt));
        }

        // Player collision check
        if (p.invulnTimer <= 0 && !sim.inSafeZone && s.state !== 'stunned') {
          const hitDist = Math.hypot(p.x - s.x, p.z - s.z);
          if (hitDist < 1.15) {
            sim.lives -= 1;
            p.invulnTimer = INVULN_DURATION;
            sim.hitstopTimer = 0.062;
            sim.shakeTimer = 0.28;
            sim.shakeAmp = 0.48;
            wakeAudio.playHit();
            emitBurst(sim, p.x, 0.55, p.z, 22, 2, 6.2);

            // Knock player slightly away
            const dx = p.x - s.x;
            const dz = p.z - s.z;
            const dl = Math.hypot(dx, dz) || 1;
            p.vx = (dx / dl) * 10.5;
            p.vz = (dz / dl) * 10.5;

            // Burst ALL unbanked trailing orbs scattered back into the water!
            if (sim.carried > 0) {
              const burstCount = sim.tail.length;
              for (let k = 0; k < burstCount; k++) {
                const seg = sim.tail[k];
                const slot = sim.orbs.find((o) => !o.active) || sim.orbs[k % sim.orbs.length];
                const a = (k / Math.max(burstCount, 1)) * Math.PI * 2 + Math.random() * 0.4;
                slot.x = p.x;
                slot.z = p.z;
                slot.vx = Math.cos(a) * (6.5 + Math.random() * 5.0);
                slot.vz = Math.sin(a) * (6.5 + Math.random() * 5.0);
                slot.active = true;
                slot.isPrism = seg.isPrism;
                slot.scattered = true;
              }
              sim.tail.length = 0;
              sim.carried = 0;
              sim.carriedBaseSum = 0;
              sim.comboTimer = 0;
              sim.eventText = 'Orbs Scattered!';
              sim.eventTimer = 1.6;
            }

            // Push shadow back & check game over
            s.state = 'stunned';
            s.stateTimer = 1.6;
            if (sim.lives <= 0) {
              sim.phase = 'gameover';
              const prevBest = bestRun?.bestScore || 0;
              const isNewBest = sim.score > prevBest;
              if (isNewBest) {
                const saved = {
                  bestScore: sim.score,
                  maxChain: Math.max(sim.maxChain, bestRun?.maxChain || 0),
                  path: sim.currentPath,
                };
                saveBestRun(saved);
              } else if (sim.maxChain > (bestRun?.maxChain || 0)) {
                saveBestRun({
                  bestScore: prevBest,
                  maxChain: sim.maxChain,
                  path: bestRun?.path || [],
                });
              }
              onGameOver?.({
                score: sim.score,
                maxChain: sim.maxChain,
                isNewBest,
                bestPath: isNewBest ? sim.currentPath : (bestRun?.path || []),
              });
            }
            break;
          }
        }
      }

      // 8. Sample compact best-run path [(time, x, z)] every 0.25s
      sim.sampleTimer += dt;
      if (sim.sampleTimer >= GHOST_SAMPLE_INTERVAL && sim.currentPath.length < GHOST_MAX_SAMPLES) {
        sim.sampleTimer -= GHOST_SAMPLE_INTERVAL;
        sim.currentPath.push([
          Number(sim.runTime.toFixed(2)),
          Number(p.x.toFixed(2)),
          Number(p.z.toFixed(2)),
        ]);
      }

      // 9. Throttled HUD Sync (ONLY calls React setState when integer/HUD values change!)
      const mult = getMultiplier(sim.carried);
      const comboPct = sim.carried > 0 ? Math.round((sim.comboTimer / COMBO_DURATION) * 100) : 0;
      const dashPct = Math.round(((DASH_COOLDOWN - p.dashCd) / DASH_COOLDOWN) * 100);
      const lh = sim.lastHud;
      if (
        sim.score !== lh.score ||
        sim.carried !== lh.carried ||
        mult !== lh.multiplier ||
        sim.lives !== lh.lives ||
        Math.abs(comboPct - lh.comboPct) >= 4 ||
        Math.abs(dashPct - lh.dashPct) >= 4 ||
        sim.inSafeZone !== lh.inSafeZone ||
        sim.maxChain !== lh.maxChain ||
        sim.eventText !== lh.eventText
      ) {
        lh.score = sim.score;
        lh.carried = sim.carried;
        lh.multiplier = mult;
        lh.lives = sim.lives;
        lh.comboPct = comboPct;
        lh.dashPct = dashPct;
        lh.inSafeZone = sim.inSafeZone;
        lh.maxChain = sim.maxChain;
        lh.eventText = sim.eventText;
        onHudUpdate?.({
          score: sim.score,
          carried: sim.carried,
          multiplier: mult,
          lives: sim.lives,
          comboPct,
          dashPct,
          inSafeZone: sim.inSafeZone,
          maxChain: sim.maxChain,
          eventText: sim.eventText,
          seed: dailySeed,
        });
      }
    }

    // 10. Update Burst Sparkles
    if (burstMeshRef.current) {
      let dirty = false;
      for (let i = 0; i < PARTICLE_BURST_MAX; i++) {
        const b = sim.bursts[i];
        if (!b.active) {
          _dummy.position.set(0, -100, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          burstMeshRef.current.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        b.age += dt;
        if (b.age >= b.life) {
          b.active = false;
          _dummy.position.set(0, -100, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          burstMeshRef.current.setMatrixAt(i, _dummy.matrix);
          dirty = true;
          continue;
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.vy -= 7.5 * dt;
        const lifeT = 1 - b.age / b.life;
        _dummy.position.set(b.x, Math.max(0.05, b.y), b.z);
        _dummy.scale.setScalar(b.scale * lifeT);
        _dummy.updateMatrix();
        burstMeshRef.current.setMatrixAt(i, _dummy.matrix);
        burstMeshRef.current.setColorAt(i, b.colorType === 1 ? _colorSparkCyan : b.colorType === 2 ? _colorSparkRed : _colorSparkGold);
        dirty = true;
      }
      burstMeshRef.current.instanceMatrix.needsUpdate = true;
      if (burstMeshRef.current.instanceColor) {
        burstMeshRef.current.instanceColor.needsUpdate = true;
      }
    }

    // 11. Sky/Fog Risk Drama (Warm Amber -> Deep Violet-Indigo as unbanked orbs rise) + Sub-bass Tension Hum
    const targetRisk = isPlaying && !sim.inSafeZone ? Math.min(sim.carried / 15, 1.0) : 0;
    sim.riskBlend = THREE.MathUtils.lerp(sim.riskBlend, targetRisk, 1 - Math.exp(-2.6 * dt));
    _skyCurrent.copy(_skyAmber).lerp(_skyViolet, sim.riskBlend);
    if (bgColorRef.current) bgColorRef.current.copy(_skyCurrent);
    if (fogExpRef.current) fogExpRef.current.color.copy(_skyCurrent);
    waterUniforms.uFogColor.value.copy(_skyCurrent);
    wakeAudio.setTension(sim.carried, isPlaying && !sim.inSafeZone);

    // Upload Shared Circular Ripple Buffer Uniforms into GLSL Water Shader
    waterUniforms.uTime.value = t;
    waterUniforms.uPlayerPos.value.set(p.x, p.z);
    waterUniforms.uShockwave.value.set(
      sim.shockwave.x,
      sim.shockwave.z,
      sim.shockwave.radius,
      sim.shockwave.alpha
    );
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const rp = sim.ripples[i];
      waterUniforms.uRipples.value[i].set(rp.x, rp.z, rp.age, rp.maxRadius);
      waterUniforms.uRippleStrength.value[i] = rp.strength;
    }

    // 12. Sync 3D Player Avatar
    if (playerGroupRef.current) {
      const sp = Math.hypot(p.vx, p.vz);
      const bob = sp > 0.5 ? Math.abs(Math.sin(p.hopPhase)) * 0.22 : Math.sin(t * 2.2) * 0.04;
      playerGroupRef.current.position.set(p.x, bob, p.z);
      playerGroupRef.current.rotation.y = p.yaw;
      playerGroupRef.current.rotation.z = p.roll;
      playerGroupRef.current.rotation.x = p.dashTimer > 0 ? 0.28 : Math.min(sp * 0.015, 0.14);

      // Invulnerability flash
      const flash = p.invulnTimer > 0 && Math.floor(p.invulnTimer * 14) % 2 === 0;
      playerGroupRef.current.visible = !flash;
    }
    if (leftWingRef.current && rightWingRef.current) {
      const wingAngle = 0.45 + Math.sin(t * (p.dashTimer > 0 ? 24 : 9)) * 0.28;
      leftWingRef.current.rotation.y = -wingAngle;
      rightWingRef.current.rotation.y = wingAngle;
    }

    // 13. Sync World Orbs InstancedMesh (Golden Lanterns + Prism Orb)
    if (orbMeshRef.current) {
      for (let i = 0; i < MAX_ORBS; i++) {
        const o = sim.orbs[i];
        if (!o.active) {
          _dummy.position.set(0, -100, 0);
          _dummy.scale.setScalar(0.001);
        } else {
          const y = 0.48 + Math.sin(t * 2.6 + o.bobPhase) * 0.14;
          const sc = o.isPrism ? 0.50 + Math.sin(t * 6) * 0.06 : 0.28 + Math.sin(t * 3 + o.bobPhase) * 0.03;
          _dummy.position.set(o.x, y, o.z);
          _dummy.scale.setScalar(sc);
        }
        _dummy.updateMatrix();
        orbMeshRef.current.setMatrixAt(i, _dummy.matrix);
        orbMeshRef.current.setColorAt(i, o.isPrism ? _colorPrism : (i % 4 === 0 ? _colorGoldBright : _colorGold));
      }
      orbMeshRef.current.instanceMatrix.needsUpdate = true;
      if (orbMeshRef.current.instanceColor) orbMeshRef.current.instanceColor.needsUpdate = true;
    }

    // 14. Sync Trailing Tail InstancedMesh
    if (tailMeshRef.current) {
      for (let i = 0; i < MAX_TAIL; i++) {
        const seg = sim.tail[i];
        if (!seg) {
          _dummy.position.set(0, -100, 0);
          _dummy.scale.setScalar(0.001);
        } else {
          const taper = Math.max(0.14, 0.24 - i * 0.004);
          _dummy.position.set(seg.x, 0.42 + Math.sin(t * 5 - i * 0.45) * 0.08, seg.z);
          _dummy.scale.setScalar(seg.isPrism ? taper * 1.45 : taper);
        }
        _dummy.updateMatrix();
        tailMeshRef.current.setMatrixAt(i, _dummy.matrix);
        tailMeshRef.current.setColorAt(i, seg?.isPrism ? _colorPrism : _colorGoldBright);
      }
      tailMeshRef.current.instanceMatrix.needsUpdate = true;
      if (tailMeshRef.current.instanceColor) tailMeshRef.current.instanceColor.needsUpdate = true;
    }

    // 15. Sync Shadow Wake Hunter Silhouettes
    for (let i = 0; i < SHADOW_COUNT; i++) {
      const grp = shadowGroupRefs.current[i];
      if (!grp) continue;
      const s = sim.shadows[i];
      const bob = Math.sin(t * (s.state === 'surge' ? 9 : 3) + i) * 0.04;
      grp.position.set(s.x, bob, s.z);
      grp.rotation.y = s.yaw;
      grp.scale.setScalar(s.state === 'stunned' ? 0.85 : s.state === 'surge' ? 1.12 : 1.0);

      const eyeMat = shadowEyeMatRefs.current[i];
      if (eyeMat) {
        if (s.state === 'surge') {
          eyeMat.color.set('#fb7185');
        } else if (s.state === 'stunned') {
          eyeMat.color.set('#fde68a');
        } else {
          eyeMat.color.set('#94a3b8');
        }
      }
    }

    // 16. Replay Personal Best Water-Ghost
    if (ghostGroupRef.current) {
      const path = sim.bestPath;
      if (isPlaying && path && path.length >= 2) {
        const gt = sim.runTime;
        let idx = 0;
        while (idx < path.length - 2 && path[idx + 1][0] < gt) idx++;
        const a = path[idx];
        const b = path[idx + 1];
        if (gt <= b[0] + 1.0) {
          const span = Math.max(b[0] - a[0], 0.001);
          const f = THREE.MathUtils.clamp((gt - a[0]) / span, 0, 1);
          ghostGroupRef.current.visible = true;
          ghostGroupRef.current.position.set(
            THREE.MathUtils.lerp(a[1], b[1], f),
            0.35 + Math.sin(t * 3) * 0.06,
            THREE.MathUtils.lerp(a[2], b[2], f)
          );
        } else {
          ghostGroupRef.current.visible = false;
        }
      } else {
        ghostGroupRef.current.visible = false;
      }
    }

    // 17. Shrine ambient rotation
    if (shrineRingRef.current) shrineRingRef.current.rotation.z += dt * (sim.carried > 0 ? 0.6 : 0.25);
    if (shrineCoreRef.current) {
      shrineCoreRef.current.rotation.y += dt * 0.7;
      shrineCoreRef.current.position.y = 1.4 + Math.sin(t * 2.0) * 0.14;
    }

    // 18. Smooth Isometric Follow Camera with Dash FOV Kick & Micro Screen-Shake
    const shakeScale = sim.shakeTimer > 0 ? sim.shakeAmp * (sim.shakeTimer / 0.30) : 0;
    const shakeX = shakeScale > 0 ? Math.sin(t * 78) * shakeScale : 0;
    const shakeY = shakeScale > 0 ? Math.cos(t * 67) * shakeScale * 0.65 : 0;

    const targetX = p.x + shakeX;
    const targetY = 16.5 + shakeY;
    const targetZ = p.z + 15.2;
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetX, 1 - Math.exp(-5.5 * dt));
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetY, 1 - Math.exp(-5.5 * dt));
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetZ, 1 - Math.exp(-5.5 * dt));

    const targetFov = BASE_FOV + (p.dashTimer > 0 ? DASH_FOV_KICK : 0);
    const nextFov = THREE.MathUtils.lerp(sim.currentFov, targetFov, 1 - Math.exp(-(p.dashTimer > 0 ? 14 : 6.5) * dt));
    if (Math.abs(nextFov - sim.currentFov) > 0.02) {
      sim.currentFov = nextFov;
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }

    camLookAt.current.x = THREE.MathUtils.lerp(camLookAt.current.x, p.x, 1 - Math.exp(-8 * dt));
    camLookAt.current.z = THREE.MathUtils.lerp(camLookAt.current.z, p.z, 1 - Math.exp(-8 * dt));
    camera.lookAt(camLookAt.current);
  });

  return (
    <>
      {/* Dynamic Sunset -> Violet-Indigo Sky & Exponential Horizon Fog */}
      <color ref={bgColorRef} attach="background" args={['#3b2530']} />
      <fogExp2 ref={fogExpRef} attach="fog" args={['#3b2530', 0.021]} />

      <ambientLight intensity={0.95} color="#fde6d0" />
      <directionalLight position={[-18, 18, -22]} intensity={1.35} color="#f6a256" />
      <directionalLight position={[14, 12, 16]} intensity={0.55} color="#93c5fd" />

      {/* Custom GLSL Shallow-Water Surface with Shared 24-Entry Ripple Sonar */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <circleGeometry args={[ARENA_RADIUS + 8, 96]} />
        <shaderMaterial
          vertexShader={wakeWaterVertexShader}
          fragmentShader={wakeWaterFragmentShader}
          uniforms={waterUniforms}
        />
      </mesh>

      {/* Central Safe Shrine Sanctuary */}
      <group position={[0, 0, 0]}>
        <mesh ref={shrineRingRef} position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[SAFE_SHRINE_RADIUS - 0.14, SAFE_SHRINE_RADIUS + 0.08, 64]} />
          <meshBasicMaterial color="#fde68a" transparent opacity={0.85} side={THREE.DoubleSide} />
        </mesh>
        {/* 4 small corner lantern posts on Safe Shrine rim */}
        {[0, 1, 2, 3].map((k) => {
          const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
          const x = Math.cos(a) * SAFE_SHRINE_RADIUS;
          const z = Math.sin(a) * SAFE_SHRINE_RADIUS;
          return (
            <group key={`spost-${k}`} position={[x, 0, z]}>
              <mesh position={[0, 0.38, 0]}>
                <cylinderGeometry args={[0.18, 0.24, 0.76, 8]} />
                <meshStandardMaterial color="#4e3f3a" roughness={0.85} />
              </mesh>
              <mesh position={[0, 0.88, 0]}>
                <boxGeometry args={[0.24, 0.24, 0.24]} />
                <meshStandardMaterial color="#fff7ed" emissive="#f59e0b" emissiveIntensity={1.6} />
              </mesh>
            </group>
          );
        })}
        {/* Floating Sanctuary Crystal */}
        <mesh ref={shrineCoreRef} position={[0, 1.4, 0]}>
          <octahedronGeometry args={[0.42, 0]} />
          <meshStandardMaterial color="#fef3c7" emissive="#f59e0b" emissiveIntensity={1.5} roughness={0.2} />
        </mesh>
        <pointLight position={[0, 1.6, 0]} color="#fbbf24" intensity={2.2} distance={13} decay={2} />
      </group>

      {/* Distance-Based THREE.LOD Perimeter Props + Instanced Reeds & Basin Pebbles */}
      <WakePerimeterLOD />

      {/* World Golden Lantern Orbs (Single Shared InstancedMesh) */}
      <instancedMesh ref={orbMeshRef} args={[null, null, MAX_ORBS]} frustumCulled={false}>
        <sphereGeometry args={[1, 14, 12]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>

      {/* Curving Trailing Tail Orbs (InstancedMesh) */}
      <instancedMesh ref={tailMeshRef} args={[null, null, MAX_TAIL]} frustumCulled={false}>
        <sphereGeometry args={[1, 12, 10]} />
        <meshBasicMaterial transparent opacity={0.92} toneMapped={false} />
      </instancedMesh>

      {/* Sparkle Burst Particles (InstancedMesh) */}
      <instancedMesh ref={burstMeshRef} args={[null, null, PARTICLE_BURST_MAX]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial transparent opacity={0.9} blending={THREE.AdditiveBlending} depthWrite={false} />
      </instancedMesh>

      {/* Shadow Wake Hunters (Sleek submerged fins/cones + wake lines) */}
      {Array.from({ length: SHADOW_COUNT }, (_, i) => (
        <group
          key={`shadow-${i}`}
          ref={(el) => { shadowGroupRefs.current[i] = el; }}
        >
          {/* Sleek submerged body silhouette */}
          <mesh position={[0, -0.05, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[0.72, 1.0, 0.45]}>
            <coneGeometry args={[0.75, 2.25, 10]} />
            <meshStandardMaterial color="#0f172a" roughness={0.35} metalness={0.2} />
          </mesh>
          {/* Sharp dorsal fin cutting surface */}
          <mesh position={[0, 0.28, -0.1]} rotation={[-0.28, 0, 0]}>
            <coneGeometry args={[0.24, 0.72, 5]} />
            <meshStandardMaterial color="#1e293b" roughness={0.4} />
          </mesh>
          {/* Subtle glowing eye dot (shifts slate -> crimson when locked on ripple!) */}
          <mesh position={[0, 0.14, 0.72]}>
            <sphereGeometry args={[0.10, 8, 8]} />
            <meshBasicMaterial ref={(el) => { shadowEyeMatRefs.current[i] = el; }} color="#94a3b8" />
          </mesh>
          {/* Subtle V-wake silhouette lines trailing behind */}
          <mesh position={[-0.55, 0.02, -1.25]} rotation={[-Math.PI / 2, 0, 0.35]}>
            <planeGeometry args={[0.10, 1.5]} />
            <meshBasicMaterial color="#94a3b8" transparent opacity={0.32} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          <mesh position={[0.55, 0.02, -1.25]} rotation={[-Math.PI / 2, 0, -0.35]}>
            <planeGeometry args={[0.10, 1.5]} />
            <meshBasicMaterial color="#94a3b8" transparent opacity={0.32} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        </group>
      ))}

      {/* Translucent Silver-Blue Water-Ghost (Best Run Replay) */}
      <group ref={ghostGroupRef} visible={false}>
        <mesh position={[0, 0.35, 0]}>
          <capsuleGeometry args={[0.20, 0.45, 6, 12]} />
          <meshBasicMaterial
            color="#cbd5e1"
            transparent
            opacity={0.30}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.32, 0.42, 24]} />
          <meshBasicMaterial
            color="#93c5fd"
            transparent
            opacity={0.42}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* Player Avatar */}
      <WakeRunner
        groupRef={playerGroupRef}
        leftWingRef={leftWingRef}
        rightWingRef={rightWingRef}
        bodyMatRef={bodyMatRef}
      />
    </>
  );
}
