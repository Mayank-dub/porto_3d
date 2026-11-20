import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Float, Html } from '@react-three/drei';
import * as THREE from 'three';
import { SECTIONS, usePortfolioStore } from '../store/usePortfolioStore';
import { PondFlora, FloatingFireflies } from './PondFlora';
import { SubmergedSeabed } from './SubmergedSeabed';
import { GlowingFishSchools } from './GlowingFishSchools';
import { FlowerWord } from './FlowerWord';
import { SunsetWater } from './SunsetWater';
import WaterRipples from './WaterRipples';

// Stylized Japanese Stone Lantern / Shrine Landmark Beacon
function LandmarkShrine({ section, isActive }) {
  const ringRef = useRef();
  const innerRingRef = useRef();
  const lanternGlowRef = useRef();

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    if (ringRef.current) {
      const s = 1 + Math.sin(t * 2 + section.position[0]) * 0.05;
      ringRef.current.scale.set(s, s, 1);
    }
    if (innerRingRef.current) {
      innerRingRef.current.rotation.z = t * 0.4;
    }
    if (lanternGlowRef.current) {
      lanternGlowRef.current.intensity = 1.8 + Math.sin(t * 3.5 + section.position[0]) * 0.5;
    }
  });

  const [x, , z] = section.position;

  return (
    <group position={[x, 0, z]}>
      {/* Outer Water Glow Ring */}
      <mesh ref={ringRef} position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.0, 2.35, 48]} />
        <meshBasicMaterial
          color={section.color}
          transparent
          opacity={isActive ? 0.95 : 0.6}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Inner Accent Ring */}
      <mesh ref={innerRingRef} position={[0, 0.018, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.55, 1.7, 32]} />
        <meshBasicMaterial
          color="#ffd6a5"
          transparent
          opacity={isActive ? 0.85 : 0.4}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Ground Disc Light */}
      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[2.0, 32]} />
        <meshBasicMaterial
          color={section.color}
          transparent
          opacity={isActive ? 0.28 : 0.12}
        />
      </mesh>

      {/* 3D Stone Lantern Pillar Shrine */}
      <group position={[0, 0, 0]}>
        {/* Submerged Stone Foundation Column anchored to bed at y = -0.90 */}
        <mesh position={[0, -0.45, 0]}>
          <cylinderGeometry args={[0.62, 0.86, 0.90, 8]} />
          <meshStandardMaterial color="#443c34" roughness={0.9} />
        </mesh>

        {/* Stone Pedestal Base */}
        <mesh position={[0, 0.15, 0]}>
          <cylinderGeometry args={[0.5, 0.65, 0.3, 8]} />
          <meshStandardMaterial color="#554243" roughness={0.85} />
        </mesh>

        {/* Pillar Stem */}
        <mesh position={[0, 0.55, 0]}>
          <cylinderGeometry args={[0.22, 0.26, 0.5, 8]} />
          <meshStandardMaterial color="#5e494a" roughness={0.8} />
        </mesh>

        {/* Lantern Middle Platform */}
        <mesh position={[0, 0.85, 0]}>
          <cylinderGeometry args={[0.48, 0.35, 0.1, 8]} />
          <meshStandardMaterial color="#554243" roughness={0.85} />
        </mesh>

        {/* Glowing Firefly Chamber */}
        <mesh position={[0, 1.05, 0]}>
          <boxGeometry args={[0.34, 0.34, 0.34]} />
          <meshStandardMaterial
            color="#fff2db"
            emissive={section.color}
            emissiveIntensity={isActive ? 3.0 : 1.8}
            roughness={0.2}
          />
        </mesh>
        <pointLight
          ref={lanternGlowRef}
          position={[0, 1.05, 0]}
          color={section.color}
          distance={5.0}
          intensity={1.8}
        />

        {/* Pagoda Curved Roof Cap */}
        <mesh position={[0, 1.3, 0]}>
          <coneGeometry args={[0.7, 0.25, 8]} />
          <meshStandardMaterial color="#423132" roughness={0.75} />
        </mesh>
        <mesh position={[0, 1.45, 0]}>
          <sphereGeometry args={[0.08, 12, 12]} />
          <meshStandardMaterial color="#eab308" roughness={0.3} metalness={0.7} />
        </mesh>
      </group>

      {/* Sleek Floating HTML Landmark Label (Dark Frosted Glass with Glow) */}
      <Float speed={1.5} rotationIntensity={0} floatIntensity={0.25}>
        <Html center distanceFactor={14} position={[0, 1.95, 0]} style={{ pointerEvents: 'none' }}>
          <div style={{
            background: 'rgba(28, 18, 24, 0.88)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            border: `1.5px solid ${section.color}`,
            borderRadius: '9999px',
            padding: '5px 14px',
            color: '#ffffff',
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: '12.5px',
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            whiteSpace: 'nowrap',
            boxShadow: `0 4px 20px rgba(0, 0, 0, 0.5), 0 0 14px ${section.color}77`,
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <span style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: section.color,
              boxShadow: `0 0 8px ${section.color}`
            }} />
            {section.title}
          </div>
        </Html>
      </Float>
    </group>
  );
}

// Click-to-move visual target indicator on water
function ClickTargetIndicator() {
  const clickTarget = usePortfolioStore((state) => state.clickTarget);
  const ringRef = useRef();

  useFrame((state) => {
    if (ringRef.current && clickTarget) {
      const t = state.clock.getElapsedTime();
      const s = 0.9 + Math.sin(t * 8) * 0.15;
      ringRef.current.scale.set(s, s, 1);
    }
  });

  if (!clickTarget) return null;

  return (
    <group position={[clickTarget.x, 0.025, clickTarget.z]}>
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.35, 0.45, 32]} />
        <meshBasicMaterial
          color="#ffeed1"
          transparent
          opacity={0.85}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.15, 16]} />
        <meshBasicMaterial color="#ffdba4" transparent opacity={0.6} />
      </mesh>
    </group>
  );
}

export default function PondWorld({ playerPosRef, isMovingRef, isGroundedRef }) {
  const activeZone = usePortfolioStore((state) => state.activeZone);
  const setClickTarget = usePortfolioStore((state) => state.setClickTarget);
  const flowerWord = usePortfolioStore((state) => state.flowerWord);

  const handleWaterClick = (e) => {
    e.stopPropagation();
    setClickTarget({ x: e.point.x, z: e.point.z });
  };

  return (
    <>
      {/* Studio Ghibli 5pm Evening Sky & Fog Atmosphere (#df9c70 warm sunset horizon) */}
      <color attach="background" args={['#df9c70']} />
      <fog attach="fog" args={['#df9c70', 20, 56]} />

      {/* Warm Ambient 5pm Twilight Fill */}
      <ambientLight intensity={1.05} color="#faebd7" />

      {/* Softened 5pm Golden-Hour Sun with an Orange-Yellowish Glow */}
      <directionalLight
        position={[-22.0, 9.5, -23.7]}
        intensity={1.4}
        color="#f6a256"
        castShadow={false}
      />

      {/* Secondary Soft Amber-Rose Evening Fill Light */}
      <directionalLight
        position={[18, 14, 18]}
        intensity={0.65}
        color="#fda4af"
      />

      {/* Atmospheric Submerged Seabed at y = -0.90: Undulated Terrain, Caustics, River Stones, Fern Rosettes & Shadows */}
      <SubmergedSeabed playerRef={playerPosRef} />

      {/* 2-3 Independent Clouds of Luminous Ghibli Neonic Fish Swimming at y ≈ -0.45 */}
      <GlowingFishSchools />

      {/* Custom GLSL Sunset Water Surface with Fresnel Reflections at y = 0 */}
      <SunsetWater onWaterClick={handleWaterClick} />

      {/* Interactive Instanced Flora with Tethered Buoyancy, Neonic Glow & Touch Repulsion */}
      <PondFlora playerRef={playerPosRef} pondRadius={18} />

      {/* Centerpiece: PlayLuma Lotus Flower Word Spelled out in Water Lilies */}
      <FlowerWord word={flowerWord} center={[0, 0, -4.8]} scale={0.22} />

      {/* Floating Twilight Fireflies hovering over water */}
      <FloatingFireflies count={20} />

      {/* Natural Stepping River Stone Pillars Rooted on Bed (y = -0.90) & Emerging Just Above Water (y = 0.02) */}
      {[
        [-4.5, -4],
        [4.5, -4],
        [-4.5, 4],
        [4.5, 4],
        [0, 0],
        [-2.2, -2.0],
        [2.2, -2.0],
        [-2.2, 2.0],
        [2.2, 2.0],
      ].map(([sx, sz], idx) => (
        <group key={`step-${idx}`} position={[sx, -0.44, sz]}>
          <mesh rotation={[0, idx * 0.9, 0]}>
            <cylinderGeometry args={[0.66, 0.78, 0.92, 18]} />
            <meshStandardMaterial color="#443a32" roughness={0.88} />
          </mesh>
        </group>
      ))}

      {/* 4 Glowing Japanese Stone Shrine Landmarks */}
      {Object.values(SECTIONS).map((section) => (
        <LandmarkShrine
          key={section.id}
          section={section}
          isActive={activeZone === section.id}
        />
      ))}

      {/* Continuous Dynamic Water Ripples from Walking Character */}
      <WaterRipples
        playerPosRef={playerPosRef}
        isMovingRef={isMovingRef}
        isGroundedRef={isGroundedRef}
      />

      {/* Click-to-move visual target indicator on water */}
      <ClickTargetIndicator />
    </>
  );
}
