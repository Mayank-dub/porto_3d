import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { LotusFlower, LilyPad } from './PondFlora';
import { makeFlowerWordPoints } from '../utils/flowerWordPoints';

// 3D React Component: Renders a Word Spelled out in Floating Lotus Flowers & Lily Pads
export function FlowerWord({
  word = 'WELCOME',
  center = [0, 0, 0],
  scale = 0.22,
  palette = ['#ff7eb6', '#fffbeb', '#93c5fd', '#f472b6']
}) {
  const groupRef = useRef();

  // Generate water lily points once per word/center/scale change
  const flowerItems = useMemo(() => {
    const rawPoints = makeFlowerWordPoints(word);
    const variantKeys = ['pink', 'blue', 'yellow'];
    return rawPoints.map((pt, idx) => {
      const isCorner = pt.edgeBias >= 0.9;
      // Only corner/endpoint vertices have prominent blooming lotus flowers, with occasional accent blossoms
      const hasFlower = isCorner || idx % 10 === 0;
      const variant = variantKeys[idx % 3];
      const padRadius = (isCorner ? 0.245 : 0.175) * (scale / 0.22);
      const flowerScale = (isCorner ? 0.76 : 0.54) * (scale / 0.22);
      const rot = (idx * 1.37) % (Math.PI * 2);

      return {
        x: center[0] + pt.x * scale,
        z: center[2] + pt.z * scale,
        hasFlower,
        variant,
        padRadius,
        flowerScale,
        rot,
        phase: (idx * 0.45) % (Math.PI * 2)
      };
    });
  }, [word, center, scale]);

  // Subtle water bobbing
  useFrame((state) => {
    if (groupRef.current) {
      const t = state.clock.getElapsedTime();
      groupRef.current.position.y = Math.sin(t * 1.2) * 0.003;
    }
  });

  return (
    <group ref={groupRef}>
      {flowerItems.map((item, idx) => (
        <group key={`fword-${idx}`} position={[item.x, 0.012, item.z]}>
          {/* Flat notched dark-olive lily pad with contact shadow */}
          <LilyPad radius={item.padRadius} rotation={item.rot} />

          {/* Place blooming low-poly crown lotus flower with vertex color gradients */}
          {item.hasFlower && (
            <LotusFlower
              position={[0, 0.015, 0]}
              scale={item.flowerScale * 1.45}
              variant={item.variant}
              withPad={false}
            />
          )}
        </group>
      ))}
    </group>
  );
}

export default FlowerWord;
