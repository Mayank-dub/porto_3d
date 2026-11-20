import React, { Suspense, Component, useRef, useEffect } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import PondWorld from './components/PondWorld';
import Player from './components/Player';
import HUD from './components/HUD';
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

  const resolutionMode = usePortfolioStore((state) => state.resolutionMode);
  const toggleResolutionMode = usePortfolioStore((state) => state.toggleResolutionMode);

  // Keyboard shortcut: Press 'R' to toggle between resolution modes
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.key === 'r' || e.key === 'R') {
        toggleResolutionMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleResolutionMode]);

  // Two modes:
  // 1. High Resolution Mode (crisp native retina pixel count, up to 2.0x)
  // 2. Slightly Increased Pixels Mode (0.88x DPR with soft stylized pixelation)
  const targetDpr = resolutionMode === 'high-res'
    ? Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 2.0 : 2.0, 2.0)
    : 0.88;

  return (
    <CanvasErrorBoundary>
      <div className={`canvas-container mode-${resolutionMode}`}>
        {/* 3D Canvas supporting High-Res & Slightly-Increased Pixel Modes */}
        <Canvas
          camera={{ position: [0, 10.5, 10.0], fov: 42, near: 0.1, far: 150 }}
          dpr={targetDpr}
          gl={{
            antialias: resolutionMode === 'high-res',
            powerPreference: 'high-performance'
          }}
        >
          <ResolutionController dpr={targetDpr} />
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
          </Suspense>
        </Canvas>

        {/* React Glassmorphism HUD Overlay */}
        <HUD />
      </div>
    </CanvasErrorBoundary>
  );
}
