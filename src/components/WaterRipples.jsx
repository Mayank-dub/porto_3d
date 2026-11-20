import React, { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const MAX_RIPPLES = 20;

export default function WaterRipples({ playerPosRef, isMovingRef, isGroundedRef }) {
  const meshRefs = useRef([]);
  const ripplePool = useMemo(() => {
    return Array.from({ length: MAX_RIPPLES }, () => ({
      active: false,
      x: 0,
      z: 0,
      scale: 0.2,
      opacity: 0,
      life: 0,
      maxLife: 1.8
    }));
  }, []);

  const lastSpawnTime = useRef(0);
  const nextPoolIndex = useRef(0);

  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime();

    // Spawn a new ripple periodically when player is moving and grounded
    if (playerPosRef?.current && isMovingRef?.current && isGroundedRef?.current) {
      if (t - lastSpawnTime.current > 0.16) {
        lastSpawnTime.current = t;
        const r = ripplePool[nextPoolIndex.current];
        r.active = true;
        r.x = playerPosRef.current.x;
        r.z = playerPosRef.current.z;
        r.scale = 0.25;
        r.opacity = 0.65;
        r.life = 0;
        r.maxLife = 1.6;

        nextPoolIndex.current = (nextPoolIndex.current + 1) % MAX_RIPPLES;
      }
    }

    // Update active ripples
    ripplePool.forEach((r, idx) => {
      const mesh = meshRefs.current[idx];
      if (!mesh) return;

      if (r.active) {
        r.life += delta;
        if (r.life >= r.maxLife) {
          r.active = false;
          mesh.visible = false;
        } else {
          mesh.visible = true;
          // Eased expansion
          const progress = r.life / r.maxLife;
          r.scale = 0.25 + Math.pow(progress, 0.7) * 1.8;
          r.opacity = (1 - progress) * 0.55;

          mesh.position.set(r.x, 0.008, r.z);
          mesh.scale.set(r.scale, r.scale, 1);
          if (mesh.material) {
            mesh.material.opacity = r.opacity;
          }
        }
      } else {
        mesh.visible = false;
      }
    });
  });

  return (
    <group>
      {ripplePool.map((_, idx) => (
        <mesh
          key={idx}
          ref={(el) => (meshRefs.current[idx] = el)}
          rotation={[-Math.PI / 2, 0, 0]}
          visible={false}
        >
          <ringGeometry args={[0.7, 0.85, 32]} />
          <meshBasicMaterial
            color="#ffe4c4"
            transparent
            opacity={0.5}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}
