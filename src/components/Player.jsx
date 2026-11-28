import React, { useRef, useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SECTIONS, usePortfolioStore } from '../store/usePortfolioStore';

function lerpAngle(start, end, alpha) {
  let diff = (end - start) % (Math.PI * 2);
  if (diff < -Math.PI) diff += Math.PI * 2;
  if (diff > Math.PI) diff -= Math.PI * 2;
  return start + diff * alpha;
}

export default function Player({ posRef, isMovingRef, isGroundedRef }) {
  const { camera } = useThree();

  // Internal references
  const groupRef = useRef();
  const shadowRef = useRef();
  const leftArmRef = useRef();
  const rightArmRef = useRef();

  const internalPos = useRef(new THREE.Vector3(0, 0, 0));
  const pos = posRef || internalPos;
  const vel = useRef(new THREE.Vector2(0, 0));
  const verticalVel = useRef(0);
  const internalIsGrounded = useRef(true);
  const isGrounded = isGroundedRef || internalIsGrounded;
  const internalIsMoving = useRef(false);
  const isMoving = isMovingRef || internalIsMoving;

  const currentRotY = useRef(0);
  const targetRotY = useRef(0);
  const camLookAt = useRef(new THREE.Vector3(0, 0.3, 0));

  // Input states
  const keys = useRef({
    forward: false,
    backward: false,
    left: false,
    right: false,
    shift: false
  });

  const activeZone = usePortfolioStore((state) => state.activeZone);
  const setActiveZone = usePortfolioStore((state) => state.setActiveZone);
  const clickTarget = usePortfolioStore((state) => state.clickTarget);
  const clearClickTarget = usePortfolioStore((state) => state.clearClickTarget);
  const teleportTarget = usePortfolioStore((state) => state.teleportTarget);
  const clearTeleportTarget = usePortfolioStore((state) => state.clearTeleportTarget);

  // Keyboard Event Listeners
  useEffect(() => {
    const handleKeyDown = (e) => {
      let isMoveKey = false;
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          keys.current.forward = true;
          isMoveKey = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          keys.current.backward = true;
          isMoveKey = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          keys.current.left = true;
          isMoveKey = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          keys.current.right = true;
          isMoveKey = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          keys.current.shift = true;
          break;
        case 'Space':
          e.preventDefault();
          if (isGrounded.current) {
            verticalVel.current = 6.8;
            isGrounded.current = false;
          }
          break;
        default:
          break;
      }

      if (isMoveKey && usePortfolioStore.getState().clickTarget) {
        clearClickTarget();
      }
    };

    const handleKeyUp = (e) => {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          keys.current.forward = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          keys.current.backward = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          keys.current.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          keys.current.right = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          keys.current.shift = false;
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [clearClickTarget, isGrounded]);

  // Touch Pinch-to-Zoom (Mobile) & Wheel Zoom (Desktop)
  const userZoom = useRef(1.0);
  const touchStartDist = useRef(0);
  const touchStartZoom = useRef(1.0);

  useEffect(() => {
    const handleWheel = (e) => {
      userZoom.current = THREE.MathUtils.clamp(
        userZoom.current + (e.deltaY > 0 ? 0.06 : -0.06),
        0.72,
        1.50
      );
    };

    const handleTouchStart = (e) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        touchStartDist.current = Math.hypot(dx, dy);
        touchStartZoom.current = userZoom.current;
      }
    };

    const handleTouchMove = (e) => {
      if (e.touches.length === 2 && touchStartDist.current > 0) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const ratio = touchStartDist.current / Math.max(dist, 1);
        userZoom.current = THREE.MathUtils.clamp(
          touchStartZoom.current * ratio,
          0.70,
          1.50
        );
      }
    };

    const handleTouchEnd = () => {
      touchStartDist.current = 0;
    };

    window.addEventListener('wheel', handleWheel, { passive: true });
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, []);

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);

    // 1. Gather directional input
    let dirX = 0;
    let dirZ = 0;

    if (keys.current.forward) dirZ -= 1;
    if (keys.current.backward) dirZ += 1;
    if (keys.current.left) dirX -= 1;
    if (keys.current.right) dirX += 1;

    const hasKeyboardInput = dirX !== 0 || dirZ !== 0;
    const baseSpeed = keys.current.shift ? 7.8 : 4.8; // Wading speed

    if (hasKeyboardInput) {
      const len = Math.hypot(dirX, dirZ);
      dirX /= len;
      dirZ /= len;

      vel.current.x = THREE.MathUtils.lerp(vel.current.x, dirX * baseSpeed, 1 - Math.exp(-14 * delta));
      vel.current.y = THREE.MathUtils.lerp(vel.current.y, dirZ * baseSpeed, 1 - Math.exp(-14 * delta));
      targetRotY.current = Math.atan2(dirX, dirZ);
    } else if (clickTarget) {
      const dx = clickTarget.x - pos.current.x;
      const dz = clickTarget.z - pos.current.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 0.3) {
        clearClickTarget();
        if (teleportTarget) clearTeleportTarget();
        vel.current.x = THREE.MathUtils.lerp(vel.current.x, 0, 1 - Math.exp(-12 * delta));
        vel.current.y = THREE.MathUtils.lerp(vel.current.y, 0, 1 - Math.exp(-12 * delta));
      } else {
        const nx = dx / dist;
        const nz = dz / dist;
        vel.current.x = THREE.MathUtils.lerp(vel.current.x, nx * baseSpeed, 1 - Math.exp(-14 * delta));
        vel.current.y = THREE.MathUtils.lerp(vel.current.y, nz * baseSpeed, 1 - Math.exp(-14 * delta));
        targetRotY.current = Math.atan2(nx, nz);
      }
    } else {
      vel.current.x = THREE.MathUtils.lerp(vel.current.x, 0, 1 - Math.exp(-12 * delta));
      vel.current.y = THREE.MathUtils.lerp(vel.current.y, 0, 1 - Math.exp(-12 * delta));
    }

    const currentSpeed = Math.hypot(vel.current.x, vel.current.y);
    isMoving.current = currentSpeed > 0.15;

    // 2. Update Position
    pos.current.x += vel.current.x * delta;
    pos.current.z += vel.current.y * delta;

    // Constrain within pond boundaries (radius 24)
    const distFromOrigin = Math.hypot(pos.current.x, pos.current.z);
    if (distFromOrigin > 24) {
      const angle = Math.atan2(pos.current.z, pos.current.x);
      pos.current.x = Math.cos(angle) * 24;
      pos.current.z = Math.sin(angle) * 24;
    }

    // 3. Gravity and Jump Physics
    const gravity = -19.5;
    pos.current.y += verticalVel.current * delta;
    verticalVel.current += gravity * delta;

    if (pos.current.y <= 0) {
      pos.current.y = 0;
      verticalVel.current = 0;
      isGrounded.current = true;
    }

    // 4. Smooth Heading Rotation
    if (currentSpeed > 0.1) {
      currentRotY.current = lerpAngle(currentRotY.current, targetRotY.current, 1 - Math.exp(-16 * delta));
    }

    // 5. Update Mesh Transforms & Walking Animation
    if (groupRef.current) {
      groupRef.current.position.set(pos.current.x, pos.current.y, pos.current.z);
      groupRef.current.rotation.y = currentRotY.current;

      const t = state.clock.getElapsedTime();
      if (isGrounded.current && isMoving.current) {
        const freq = keys.current.shift ? 15 : 10;
        const bob = Math.abs(Math.sin(t * freq)) * 0.05;
        groupRef.current.position.y += bob;

        if (leftArmRef.current && rightArmRef.current) {
          const armSwing = Math.sin(t * freq) * 0.45;
          leftArmRef.current.rotation.x = armSwing;
          rightArmRef.current.rotation.x = -armSwing;
        }
      }
    }

    // Crisp Angelic Tiptoe Contact Rings anchored to water surface
    if (shadowRef.current) {
      shadowRef.current.position.y = 0.010 - pos.current.y;
      const t = state.clock.getElapsedTime();
      const pulse = isMoving.current ? 1.0 + Math.sin(t * 12.0) * 0.06 : 1.0 + Math.sin(t * 2.0) * 0.03;
      const airFade = Math.max(0.0, 1.0 - pos.current.y * 0.45);
      const shadowScale = Math.max(0.2, (1.0 - pos.current.y * 0.2)) * pulse;
      shadowRef.current.scale.set(shadowScale, shadowScale, 1);
      if (shadowRef.current.children[0]?.material) {
        shadowRef.current.children[0].material.opacity = 0.88 * airFade;
      }
      if (shadowRef.current.children[1]?.material) {
        shadowRef.current.children[1].material.opacity = 0.80 * airFade;
      }
    }

    // 6. Proximity Detection to Landmark Shrines
    const currentActive = usePortfolioStore.getState().activeZone;
    let closestZone = null;
    let minZoneDist = Infinity;

    for (const [id, section] of Object.entries(SECTIONS)) {
      const dist = Math.hypot(pos.current.x - section.position[0], pos.current.z - section.position[2]);
      if (dist < minZoneDist) {
        minZoneDist = dist;
        closestZone = id;
      }
    }

    if (minZoneDist < 2.6) {
      if (currentActive !== closestZone) {
        setActiveZone(closestZone);
      }
    } else if (minZoneDist > 3.8) {
      if (currentActive !== null) {
        setActiveZone(null);
      }
    }

    // 7. Isometric 45-Degree Golden-Hour Camera View with Responsive Aspect Ratio & User Zoom
    const aspect = camera.aspect || 1.0;
    // Mobile sweet spot: moderately expanded for portrait phones (~1.40x at aspect 0.5) instead of extreme 1.9x
    const mobileZoomFactor = aspect < 1.15 ? Math.min(1.0 + (1.15 - aspect) * 0.62, 1.42) : 1.0;
    const finalZoom = mobileZoomFactor * userZoom.current;

    const camTargetX = pos.current.x;
    const camTargetY = pos.current.y + 10.5 * finalZoom;
    const camTargetZ = pos.current.z + 10.0 * finalZoom;

    camera.position.x = THREE.MathUtils.lerp(camera.position.x, camTargetX, 1 - Math.exp(-6 * delta));
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, camTargetY, 1 - Math.exp(-6 * delta));
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, camTargetZ, 1 - Math.exp(-6 * delta));

    camLookAt.current.x = THREE.MathUtils.lerp(camLookAt.current.x, pos.current.x, 1 - Math.exp(-9 * delta));
    camLookAt.current.y = THREE.MathUtils.lerp(camLookAt.current.y, pos.current.y + 0.5, 1 - Math.exp(-9 * delta));
    camLookAt.current.z = THREE.MathUtils.lerp(camLookAt.current.z, pos.current.z, 1 - Math.exp(-9 * delta));

    camera.lookAt(camLookAt.current);
  });

  return (
    <group ref={groupRef} position={[0, 0, 0]}>
      {/* Stylized Wading Boy Character */}
      <group position={[0, 0.5, 0]}>
        {/* Torso & Denim/Indigo Tunic */}
        <mesh position={[0, 0.1, 0]}>
          <cylinderGeometry args={[0.22, 0.25, 0.38, 16]} />
          <meshStandardMaterial color="#32495d" roughness={0.6} />
        </mesh>

        {/* Khaki / Beige Rolled-up Shorts */}
        <mesh position={[0, -0.16, 0]}>
          <cylinderGeometry args={[0.24, 0.22, 0.18, 16]} />
          <meshStandardMaterial color="#94806a" roughness={0.7} />
        </mesh>

        {/* Wading Legs submerged into water */}
        <mesh position={[-0.1, -0.32, 0]}>
          <cylinderGeometry args={[0.07, 0.06, 0.24, 12]} />
          <meshStandardMaterial color="#dfb491" roughness={0.5} />
        </mesh>
        <mesh position={[0.1, -0.32, 0]}>
          <cylinderGeometry args={[0.07, 0.06, 0.24, 12]} />
          <meshStandardMaterial color="#dfb491" roughness={0.5} />
        </mesh>

        {/* Swinging Arms */}
        <mesh ref={leftArmRef} position={[-0.28, 0.12, 0]}>
          <cylinderGeometry args={[0.06, 0.05, 0.32, 8]} />
          <meshStandardMaterial color="#dfb491" roughness={0.5} />
        </mesh>
        <mesh ref={rightArmRef} position={[0.28, 0.12, 0]}>
          <cylinderGeometry args={[0.06, 0.05, 0.32, 8]} />
          <meshStandardMaterial color="#dfb491" roughness={0.5} />
        </mesh>

        {/* Head & Neck */}
        <mesh position={[0, 0.38, 0]}>
          <sphereGeometry args={[0.18, 16, 16]} />
          <meshStandardMaterial color="#dfb491" roughness={0.5} />
        </mesh>

        {/* Conical Bamboo Straw Sedge Hat (PlayLuma Style) */}
        <group position={[0, 0.46, 0]} rotation={[0.08, 0, 0]}>
          <mesh>
            <coneGeometry args={[0.55, 0.22, 28]} />
            <meshStandardMaterial
              color="#d9a85c"
              roughness={0.65}
              metalness={0.08}
            />
          </mesh>
          <mesh position={[0, 0.11, 0]}>
            <sphereGeometry args={[0.06, 12, 12]} />
            <meshStandardMaterial color="#b3823c" roughness={0.6} />
          </mesh>
        </group>
      </group>

      {/* Thin Crisp Angelic Water Contact Rings (Zero filled circles) */}
      <group ref={shadowRef} position={[0, 0.010, 0]}>
        {/* Primary thin crisp contact ring */}
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.22, 0.245, 36]} />
          <meshBasicMaterial
            color="#38bdf8"
            transparent
            opacity={0.88}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
        {/* Inner fine tiptoe hairline ring */}
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.12, 0.138, 28]} />
          <meshBasicMaterial
            color="#a5f3fc"
            transparent
            opacity={0.80}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      </group>
    </group>
  );
}
