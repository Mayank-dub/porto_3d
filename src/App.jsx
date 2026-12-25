import React, { Suspense, Component, useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import * as THREE from 'three';
import PondWorld from './components/PondWorld';
import Player from './components/Player';
import HUD from './components/HUD';
import WakePortal from './components/portal/WakePortal';
import WakeGame from './game/wake/WakeGame';
import { usePortfolioStore } from './store/usePortfolioStore';

// Dynamically synchronizes WebGL renderer pixel ratio on mode switch
function ResolutionController({ dpr }) {
  const { gl, setDpr } = useThree();
  useEffect(() => {
    setDpr(dpr);
    gl.setPixelRatio(dpr);
  }, [dpr, gl, setDpr]);
  return null;
}

class CanvasErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Canvas error caught by boundary:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          background: '#38242a',
          color: '#fdf2f8',
          zIndex: 50
        }}>
          <h2>3D Viewport Encountered an Error</h2>
          <pre style={{ background: 'rgba(0,0,0,0.5)', padding: '16px', borderRadius: '12px', marginTop: '12px', maxWidth: '800px', overflowX: 'auto', color: '#fda4af' }}>
            {this.state.error?.toString()}
          </pre>
          <button
            onClick={() => window.location.reload()}
            style={{
              marginTop: '16px',
              padding: '10px 20px',
              borderRadius: '9999px',
              background: '#f472b6',
              color: '#1a1015',
              border: 'none',
              cursor: 'pointer',
              fontWeight: 700
            }}
          >
            Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const playerPosRef = useRef(new THREE.Vector3(0, 0, 0));
  const isMovingRef = useRef(false);
  const isGroundedRef = useRef(true);

  // Read-only shared (x, z) ref exposed to the Wake portal without touching Player.jsx
  const readOnlyPlayerXZRef = useRef(
    Object.freeze({
      get x() { return playerPosRef.current.x; },
      get z() { return playerPosRef.current.z; },
    })
  );

  // Lightweight app-level mode state: 'portfolio' | 'transitioning' | 'game'
  const [mode, setMode] = useState('portfolio');
  const [activeWorld, setActiveWorld] = useState('portfolio');
  const [fadeOpacity, setFadeOpacity] = useState(0);
  const returnedFromGameRef = useRef(false);
  const transitionTimerRef = useRef(null);

  const transitionToWorld = useCallback((nextWorld) => {
    if (transitionTimerRef.current) return;
    setMode('transitioning');
    setFadeOpacity(1);

    transitionTimerRef.current = setTimeout(() => {
      if (nextWorld === 'portfolio') {
        returnedFromGameRef.current = true;
      }
      setActiveWorld(nextWorld);
      setMode(nextWorld);
      // Allow the newly mounted world a frame before fading the sunset overlay back out
      requestAnimationFrame(() => {
        setFadeOpacity(0);
      });
      transitionTimerRef.current = null;
    }, 450);
  }, []);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  const resolutionMode = usePortfolioStore((state) => state.resolutionMode);
  const toggleResolutionMode = usePortfolioStore((state) => state.toggleResolutionMode);

  // Detect touch/mobile devices so high-res mode stays crisp without crushing mid-range phone GPUs
  const isMobile = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(
      window.matchMedia?.('(pointer: coarse)').matches ||
      (navigator?.maxTouchPoints || 0) > 1
    );
  }, []);

  const maxHighResDpr = useMemo(() => {
    const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 2.0 : 2.0;
    return isMobile ? Math.min(deviceDpr, 1.35) : Math.min(deviceDpr, 2.0);
  }, [isMobile]);

  const [adaptiveCap, setAdaptiveCap] = useState(maxHighResDpr);
  useEffect(() => {
    setAdaptiveCap(maxHighResDpr);
  }, [maxHighResDpr, resolutionMode]);

  // Keyboard shortcut: Press 'R' to toggle between resolution modes (portfolio only)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (activeWorld !== 'portfolio') return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.key === 'r' || e.key === 'R') {
        toggleResolutionMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleResolutionMode, activeWorld]);

  // Two modes:
  // 1. High Resolution Mode (native up to 2.0x desktop; crisp adaptive up to 1.35x mobile)
  // 2. Slightly Increased Pixels Mode (0.88x DPR with soft stylized pixelation)
  const targetDpr = resolutionMode === 'high-res'
    ? Math.min(adaptiveCap, maxHighResDpr)
    : 0.88;

  return (
    <CanvasErrorBoundary>
      {activeWorld === 'portfolio' && (
        <div className={`canvas-container mode-${resolutionMode}`}>
          {/* 3D Canvas supporting High-Res & Slightly-Increased Pixel Modes */}
          <Canvas
            camera={{ position: [0, 14.2, 13.5], fov: 42, near: 0.1, far: 150 }}
            dpr={targetDpr}
            gl={{
              antialias: resolutionMode === 'high-res' && !isMobile,
              powerPreference: 'high-performance'
            }}
          >
            <ResolutionController dpr={targetDpr} />
            {resolutionMode === 'high-res' && isMobile && (
              <PerformanceMonitor
                onIncline={() => setAdaptiveCap(maxHighResDpr)}
                onDecline={() => setAdaptiveCap(1.0)}
                flipflops={3}
                onFallback={() => setAdaptiveCap(1.0)}
              />
            )}
            <Suspense fallback={null}>
              <PondWorld
                playerPosRef={playerPosRef}
                isMovingRef={isMovingRef}
                isGroundedRef={isGroundedRef}
              />
              <Player
                posRef={playerPosRef}
                isMovingRef={isMovingRef}
                isGroundedRef={isGroundedRef}
              />
              <WakePortal
                playerXZRef={readOnlyPlayerXZRef}
                onEnterWake={() => transitionToWorld('game')}
                returningFromGame={returnedFromGameRef.current}
              />
            </Suspense>
          </Canvas>

          {/* React Glassmorphism HUD Overlay */}
          <HUD />
        </div>
      )}

      {activeWorld === 'game' && (
        <WakeGame onExit={() => transitionToWorld('portfolio')} />
      )}

      {/* Smooth 0.45s Warm-Amber / Sunset Teleport Fade Overlay */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          pointerEvents: mode === 'transitioning' ? 'auto' : 'none',
          opacity: fadeOpacity,
          transition: 'opacity 450ms ease',
          background:
            'radial-gradient(circle at 50% 45%, #fde68a 0%, #f6a256 42%, #7c3f4a 100%)',
        }}
      />
    </CanvasErrorBoundary>
  );
}
