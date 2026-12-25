import React, { useRef, useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SECTIONS, usePortfolioStore } from '../store/usePortfolioStore';

function lerpAngle(start, end, alpha) {
  let diff = (end - start) % (Math.PI * 2);
  if (diff < -Math.PI) diff += Math.PI * 2;
  if (diff > Math.PI) diff -= Math.PI * 2;
  return start + diff * alpha;
}

const PLAYER_SCALE = 1.45;
const HEAD_SCALE = 0.86;
const HEAD_Y = 0.51;

export default function Player({ posRef, isMovingRef, isGroundedRef }) {
  const { camera } = useThree();

  // Root and Shadow References
  const groupRef = useRef();
  const shadowRef = useRef();

  // Articulated Toddler Skeleton References
  const bodyGroupRef = useRef();
  const headGroupRef = useRef();
  const leftWingRef = useRef();
  const rightWingRef = useRef();
  const ahogeRef = useRef();
  const leftArmRef = useRef();
  const rightArmRef = useRef();
  const leftForearmRef = useRef();
  const rightForearmRef = useRef();
  const leftHandRef = useRef();
  const rightHandRef = useRef();
  const leftLegRef = useRef();
  const rightLegRef = useRef();
  const leftKneeRef = useRef();
  const rightKneeRef = useRef();
  const bagRef = useRef();
  const hairTuftLeftRef = useRef();
  const hairTuftRightRef = useRef();

  // Dynamic Inertia Springs
  const headLag = useRef(new THREE.Vector2(0, 0)); // { pitch, roll }
  const bagLag = useRef(0);

  // Position, Physics, and Velocity State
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
  const camLookAt = useRef(new THREE.Vector3(0, 0.42, 0));
  const hopDist = useRef(0);
  const idleTime = useRef(0);
  const waveBlendRef = useRef(0);
  const smileBlendRef = useRef(0);
  const wingPhaseRef = useRef(0);
  const blinkState = useRef({
    timer: 2.2,       // Countdown until next blink
    phase: 'open',    // 'open' | 'closing' | 'closed' | 'opening'
    elapsed: 0,       // Progress inside current blink phase
    lastDrawn: 0,     // Quantized blink amount currently painted on canvas
    lastSmile: 0,     // Quantized smile amount currently painted on canvas
    lastHappyEye: 0,  // Quantized happy closed-eye amount currently painted on canvas
    doubleQueued: false
  });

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
  const resolutionMode = usePortfolioStore((state) => state.resolutionMode);

  // Sculpted Butterfly Wing Geometries (Forewing & Hindwing)
  const wingGeometries = useMemo(() => {
    // Graceful upper forewing (hinged at origin, extends into +X/+Y)
    const foreShape = new THREE.Shape();
    foreShape.moveTo(0, 0.02);
    foreShape.bezierCurveTo(0.08, 0.22, 0.30, 0.42, 0.46, 0.34);
    foreShape.bezierCurveTo(0.55, 0.28, 0.50, 0.10, 0.38, 0.03);
    foreShape.bezierCurveTo(0.28, -0.02, 0.12, -0.01, 0, 0);

    // Delicate rounded lower hindwing
    const hindShape = new THREE.Shape();
    hindShape.moveTo(0, -0.01);
    hindShape.bezierCurveTo(0.14, 0.02, 0.34, -0.02, 0.36, -0.14);
    hindShape.bezierCurveTo(0.38, -0.26, 0.24, -0.34, 0.12, -0.26);
    hindShape.bezierCurveTo(0.05, -0.20, 0.02, -0.10, 0, -0.03);

    // Glowing outline curves for neon cyan wing veins/rims
    const forePoints = foreShape.getPoints(40);
    const hindPoints = hindShape.getPoints(32);

    const foreGeo = new THREE.ShapeGeometry(foreShape, 32);
    const hindGeo = new THREE.ShapeGeometry(hindShape, 28);
    const foreOutline = new THREE.BufferGeometry().setFromPoints(forePoints);
    const hindOutline = new THREE.BufferGeometry().setFromPoints(hindPoints);

    // Inner delicate wing veins fanning out from hinge
    const veinCoords = [
      new THREE.Vector3(0.02, 0.02, 0.002), new THREE.Vector3(0.36, 0.25, 0.002),
      new THREE.Vector3(0.02, 0.01, 0.002), new THREE.Vector3(0.41, 0.15, 0.002),
      new THREE.Vector3(0.02, 0.00, 0.002), new THREE.Vector3(0.30, 0.05, 0.002),
      new THREE.Vector3(0.02, -0.02, 0.002), new THREE.Vector3(0.28, -0.14, 0.002),
      new THREE.Vector3(0.02, -0.03, 0.002), new THREE.Vector3(0.18, -0.22, 0.002),
    ];
    const veinGeo = new THREE.BufferGeometry().setFromPoints(veinCoords);

    return { foreGeo, hindGeo, foreOutline, hindOutline, veinGeo };
  }, []);

  useEffect(() => {
    return () => {
      wingGeometries.foreGeo.dispose();
      wingGeometries.hindGeo.dispose();
      wingGeometries.foreOutline.dispose();
      wingGeometries.hindOutline.dispose();
      wingGeometries.veinGeo.dispose();
    };
  }, [wingGeometries]);

  // Soft Radial Electric-Blue Neon Bloom Texture behind the Butterfly Wings
  const wingGlowTexture = useMemo(() => {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(186, 230, 253, 0.85)');
    grad.addColorStop(0.28, 'rgba(0, 212, 255, 0.58)');
    grad.addColorStop(0.60, 'rgba(37, 99, 235, 0.24)');
    grad.addColorStop(1.0, 'rgba(37, 99, 235, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => {
    return () => {
      wingGlowTexture.dispose();
    };
  }, [wingGlowTexture]);

  // Sculpted Disney-Princess Diamond Head & Matching Curved Face Shell
  const headGeometries = useMemo(() => {
    const deformDiamondHead = (geo, baseRadius) => {
      const posAttr = geo.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        const z = posAttr.getZ(i);
        const ny = y / baseRadius;
        const nz = z / baseRadius;

        // Wide, soft rounded cheekbones tapering gracefully up to temples and down to a dainty chin
        let widthScale = 1.0;
        let depthScale = 1.0;
        let yOffset = 0;

        if (ny >= -0.04) {
          const t = (ny + 0.04) / 1.04;
          const cheekBump = Math.exp(-Math.pow((ny + 0.02) / 0.30, 2)) * 0.14;
          widthScale = 1.04 + cheekBump - Math.pow(t, 1.55) * 0.18;
          depthScale = 1.02 - Math.pow(t, 1.8) * 0.06;
        } else {
          const t = (-0.04 - ny) / 0.96;
          const cheekBump = Math.exp(-Math.pow((ny + 0.02) / 0.30, 2)) * 0.14;
          widthScale = 1.04 + cheekBump - Math.pow(t, 1.25) * 0.48;
          depthScale = 1.02 - Math.pow(t, 1.45) * 0.24;
          yOffset = -Math.pow(t, 1.7) * baseRadius * 0.12;
        }

        const cheekFullness = nz > 0
          ? Math.exp(-Math.pow((ny + 0.10) / 0.28, 2)) *
            Math.exp(-Math.pow(Math.abs(x / baseRadius) - 0.46, 2) / 0.12) * 0.011
          : 0;

        posAttr.setXYZ(
          i,
          x * widthScale,
          y * 1.02 + yOffset,
          z * depthScale + cheekFullness
        );
      }
      posAttr.needsUpdate = true;
      geo.computeVertexNormals();
      return geo;
    };

    const headGeo = deformDiamondHead(new THREE.SphereGeometry(0.185, 36, 28), 0.185);
    const faceGeo = deformDiamondHead(
      new THREE.SphereGeometry(0.1885, 36, 28, Math.PI * 0.5 - 0.88, 1.76, Math.PI * 0.5 - 0.72, 1.44),
      0.1885
    );
    return { headGeo, faceGeo };
  }, []);

  useEffect(() => {
    return () => {
      headGeometries.headGeo.dispose();
      headGeometries.faceGeo.dispose();
    };
  }, [headGeometries]);

  // High-Resolution Painted Kotaro Kashima Face Texture with Blink Support
  const { faceTexture, redrawFace } = useMemo(() => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    const drawFace = (blink = 0, smile = 0, happyEye = 0) => {
      ctx.clearRect(0, 0, size, size);

      // 1. Soft innocent rosy oval cheek blush (warms & lifts softly with smile)
      const blushBoost = smile * 0.22;
      const blushLift = smile * 10;
      const drawBlush = (cx, cy) => {
        const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 52);
        grad.addColorStop(0, `rgba(251, 133, 148, ${(0.56 + blushBoost).toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(253, 164, 175, ${(0.26 + blushBoost * 0.6).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(253, 164, 175, 0)');
        ctx.fillStyle = grad;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(1.25 + smile * 0.10, 0.72 + smile * 0.08);
        ctx.beginPath();
        ctx.arc(0, 0, 52, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };
      drawBlush(108, 336 - blushLift);
      drawBlush(404, 336 - blushLift);

      // 2. Signature Kotaro Kashima Huge Glossy Round Dark Eyes (with blink & happy smiling closed arc)
      const drawEye = (cx, cy) => {
        const closedCurveY = cy + 16;

        // Joyful closed crescent smiling eyes (◠ ◠) while waving!
        if (happyEye >= 0.42) {
          const arcBlend = Math.min(1, (happyEye - 0.42) / 0.58);
          const peakLift = 12 + arcBlend * 30; // Smoothly lifts from closed line into joyful upturned arch
          const eyeBaseY = closedCurveY - arcBlend * 2;
          ctx.strokeStyle = '#1f1410';
          ctx.lineWidth = 12.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(cx - 56, eyeBaseY + 6);
          ctx.quadraticCurveTo(cx, eyeBaseY - peakLift, cx + 56, eyeBaseY + 6);
          ctx.stroke();

          // Soft warm happy upper crease echo
          ctx.strokeStyle = `rgba(130, 82, 60, ${(0.22 * arcBlend).toFixed(3)})`;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(cx - 34, eyeBaseY - peakLift * 0.52 - 14);
          ctx.quadraticCurveTo(cx, eyeBaseY - peakLift - 16, cx + 34, eyeBaseY - peakLift * 0.52 - 14);
          ctx.stroke();

          // Subtle cute happy lower-cheek crinkle
          ctx.strokeStyle = `rgba(220, 118, 128, ${(0.34 * arcBlend).toFixed(3)})`;
          ctx.lineWidth = 4.0;
          ctx.beginPath();
          ctx.moveTo(cx - 26, eyeBaseY + 24);
          ctx.quadraticCurveTo(cx, eyeBaseY + 14, cx + 26, eyeBaseY + 24);
          ctx.stroke();
          return;
        }

        // Smoothly close lids as happyEye rises toward 0.42 (no abrupt snap!)
        const effBlink = Math.max(blink, Math.min(1, happyEye / 0.42));

        if (effBlink >= 0.88) {
          // Softly closed serene resting eyelash curve
          ctx.strokeStyle = '#1f1410';
          ctx.lineWidth = 11.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(cx - 56, closedCurveY - 4);
          ctx.quadraticCurveTo(cx, closedCurveY + 18, cx + 56, closedCurveY - 4);
          ctx.stroke();

          // Tiny delicate lower shadow fold
          ctx.strokeStyle = 'rgba(130, 82, 60, 0.28)';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(cx - 34, closedCurveY - 22);
          ctx.quadraticCurveTo(cx, closedCurveY - 30, cx + 34, closedCurveY - 22);
          ctx.stroke();
          return;
        }

        // Open/partial-blink vertical lid aperture (upper lid drops faster than lower rises)
        const lidTop = (cy - 67) + effBlink * 83;
        const lidBot = (cy + 67) - effBlink * 41;
        const midY = (lidTop + lidBot) * 0.5;
        const openHalfH = Math.max(2, (lidBot - lidTop) * 0.5);

        // Soft faint upper eyelid crease following lid drop
        if (effBlink < 0.6) {
          ctx.strokeStyle = 'rgba(130, 82, 60, 0.35)';
          ctx.lineWidth = 3.8;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(cx, cy - 7 + effBlink * 34, 67, Math.PI * 1.24, Math.PI * 1.76);
          ctx.stroke();
        }

        ctx.save();
        // Outer eye aperture clip
        ctx.beginPath();
        ctx.ellipse(cx, midY, 62, openHalfH, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#fffefe';
        ctx.fill();
        ctx.clip();

        // Huge dark obsidian/espresso marble iris filling almost the entire eye
        const irx = 55;
        const iry = 61;
        const irisGrad = ctx.createLinearGradient(cx, cy - iry, cx, cy + iry);
        irisGrad.addColorStop(0.0, '#0d0908');
        irisGrad.addColorStop(0.45, '#1d1310');
        irisGrad.addColorStop(0.76, '#3b261d');
        irisGrad.addColorStop(0.92, '#694536');
        irisGrad.addColorStop(1.0, '#855c4a');

        ctx.fillStyle = irisGrad;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 1, irx, iry, 0, 0, Math.PI * 2);
        ctx.fill();

        // Crisp dark outer rim for unmistakable Pixel Mode clarity
        ctx.strokeStyle = '#090605';
        ctx.lineWidth = 4.5;
        ctx.stroke();

        // Subtle warm chestnut bottom bounce light arc
        ctx.fillStyle = 'rgba(196, 148, 122, 0.30)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 33, 33, 15, 0, 0, Math.PI * 2);
        ctx.fill();

        // Soft darker center pupil for glassy marble depth
        ctx.fillStyle = '#060404';
        ctx.beginPath();
        ctx.ellipse(cx, cy, 29, 33, 0, 0, Math.PI * 2);
        ctx.fill();

        // Kotaro's signature BIG glossy upper-right round highlight
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(cx + 19, cy - 22, 18.5, 21, -0.18, 0, Math.PI * 2);
        ctx.fill();

        // Cute secondary lower-left tiny round sparkle
        ctx.beginPath();
        ctx.arc(cx - 20, cy + 22, 8.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();

        // Clean rounded dark upper eyelid line following the descending lid
        ctx.strokeStyle = '#1f1410';
        ctx.lineWidth = 11.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 58, midY + 4 - openHalfH * 0.25);
        ctx.quadraticCurveTo(cx, lidTop - (1 - effBlink) * 16 + effBlink * 10, cx + 58, midY + 4 - openHalfH * 0.25);
        ctx.stroke();

        // Very soft faint lower rim curve
        if (effBlink < 0.7) {
          ctx.strokeStyle = 'rgba(48, 30, 22, 0.35)';
          ctx.lineWidth = 3.8;
          ctx.beginPath();
          ctx.arc(cx, midY - 2, 60, Math.PI * 0.26, Math.PI * 0.74);
          ctx.stroke();
        }
      };
      drawEye(155, 256);
      drawEye(357, 256);

      // 3. Signature Short, Soft, Slightly High Kotaro Eyebrows (dip on blink, lift slightly on smile)
      const browDip = blink * 9 - smile * 6;
      const drawBrow = (cx, cy, isLeft) => {
        const s = isLeft ? 1 : -1;
        ctx.strokeStyle = '#362219';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - s * 22, cy + 3 + browDip);
        ctx.quadraticCurveTo(cx, cy - 8 + browDip, cx + s * 22, cy + 1 + browDip);
        ctx.stroke();
      };
      drawBrow(155, 158, true);
      drawBrow(357, 158, false);

      // 4. Tiny delicate toddler button-dot nose
      ctx.fillStyle = 'rgba(205, 130, 108, 0.45)';
      ctx.beginPath();
      ctx.ellipse(256, 330 - smile * 2, 4.8, 3.0, 0, 0, Math.PI * 2);
      ctx.fill();

      // 5. Mouth morphs smoothly from earnest Kotaro resting line into a warm joyful childlike smile
      const mxL = 238 - smile * 18;
      const mxR = 274 + smile * 18;
      const myTop = 370 - smile * 4;
      const myCurve = 381 + smile * 26;

      if (smile > 0.22) {
        const openAlpha = Math.min(1, (smile - 0.22) / 0.78);
        const mouthGrad = ctx.createLinearGradient(256, myTop, 256, myCurve - 2);
        mouthGrad.addColorStop(0, `rgba(210, 92, 106, ${(0.88 * openAlpha).toFixed(3)})`);
        mouthGrad.addColorStop(1, `rgba(244, 138, 148, ${(0.92 * openAlpha).toFixed(3)})`);
        ctx.fillStyle = mouthGrad;
        ctx.beginPath();
        ctx.moveTo(mxL + 2, myTop + 1);
        ctx.quadraticCurveTo(256, myCurve + 4 * openAlpha, mxR - 2, myTop + 1);
        ctx.quadraticCurveTo(256, myTop + 3 + smile * 3, mxL + 2, myTop + 1);
        ctx.closePath();
        ctx.fill();
      }

      ctx.strokeStyle = '#8b4248';
      ctx.lineWidth = 6 + smile * 0.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(mxL, myTop);
      ctx.quadraticCurveTo(256, myCurve, mxR, myTop);
      ctx.stroke();
    };

    drawFace(0, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;

    const redraw = (blinkAmount, smileAmount = 0, happyEyeAmount = 0) => {
      drawFace(blinkAmount, smileAmount, happyEyeAmount);
      tex.needsUpdate = true;
    };
    return { faceTexture: tex, redrawFace: redraw };
  }, []);

  useEffect(() => {
    return () => {
      faceTexture.dispose();
    };
  }, [faceTexture]);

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
            verticalVel.current = 6.2;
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

  // Touch Pinch-to-Zoom (Mobile) & Wheel Zoom (Desktop) — starts zoomed out by default
  const userZoom = useRef(1.42);
  const touchStartDist = useRef(0);
  const touchStartZoom = useRef(1.42);

  useEffect(() => {
    const handleWheel = (e) => {
      userZoom.current = THREE.MathUtils.clamp(
        userZoom.current + (e.deltaY > 0 ? 0.06 : -0.06),
        0.72,
        1.85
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
          1.85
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
    const t = state.clock.getElapsedTime();

    // 0. Natural Eye Blinking (Active in High Resolution Mode only)
    const bs = blinkState.current;
    let blinkAmt = 0;
    if (resolutionMode === 'high-res') {
      if (bs.phase === 'open') {
        bs.timer -= delta;
        if (bs.timer <= 0) {
          bs.phase = 'closing';
          bs.elapsed = 0;
        }
      } else if (bs.phase === 'closing') {
        bs.elapsed += delta;
        const p = Math.min(bs.elapsed / 0.075, 1);
        blinkAmt = p * p; // Crisp ease-in close
        if (p >= 1) {
          bs.phase = 'closed';
          bs.elapsed = 0;
        }
      } else if (bs.phase === 'closed') {
        bs.elapsed += delta;
        blinkAmt = 1;
        if (bs.elapsed >= 0.055) {
          bs.phase = 'opening';
          bs.elapsed = 0;
        }
      } else if (bs.phase === 'opening') {
        bs.elapsed += delta;
        const p = Math.min(bs.elapsed / 0.115, 1);
        blinkAmt = 1 - p * (2 - p); // Soft ease-out open
        if (p >= 1) {
          bs.phase = 'open';
          bs.elapsed = 0;
          if (bs.doubleQueued) {
            bs.doubleQueued = false;
            bs.timer = 0.22; // Quick cute second blink
          } else {
            bs.doubleQueued = Math.random() < 0.22;
            bs.timer = 2.6 + Math.random() * 2.8;
          }
        }
      }
    } else {
      bs.phase = 'open';
      bs.elapsed = 0;
      bs.timer = 1.6;
      bs.doubleQueued = false;
    }

    // 0b. Subtle idle smile & childlike wave envelope (triggers gently after 7s motionless)
    let waveTarget = 0;
    let smileTarget = 0;
    if (isGrounded.current && !isMoving.current && idleTime.current >= 7.0) {
      const cycleT = (idleTime.current - 7.0) % 7.6;
      if (cycleT < 0.85) {
        const p = cycleT / 0.85;
        const ease = p * p * (3 - 2 * p);
        waveTarget = ease;
        smileTarget = ease;
      } else if (cycleT < 3.45) {
        waveTarget = 1.0;
        smileTarget = 1.0;
      } else if (cycleT < 4.45) {
        const p = (cycleT - 3.45) / 1.0;
        const ease = 1 - p * p * (3 - 2 * p);
        waveTarget = ease;
        smileTarget = 0.28 + ease * 0.72; // Lingers as a soft warm smile between waves
      } else {
        waveTarget = 0.0;
        smileTarget = 0.28;
      }
    }
    const wRate = waveTarget > waveBlendRef.current ? 3.6 : 4.2;
    const sRate = smileTarget > smileBlendRef.current ? 3.2 : 3.8;
    waveBlendRef.current = THREE.MathUtils.lerp(waveBlendRef.current, waveTarget, 1 - Math.exp(-wRate * delta));
    smileBlendRef.current = THREE.MathUtils.lerp(smileBlendRef.current, smileTarget, 1 - Math.exp(-sRate * delta));

    const quantizedBlink = Math.round(blinkAmt * 25) / 25;
    const quantizedSmile = Math.round(smileBlendRef.current * 20) / 20;
    const quantizedHappyEye = Math.round(waveBlendRef.current * 25) / 25;
    if (
      quantizedBlink !== bs.lastDrawn ||
      quantizedSmile !== bs.lastSmile ||
      quantizedHappyEye !== bs.lastHappyEye
    ) {
      bs.lastDrawn = quantizedBlink;
      bs.lastSmile = quantizedSmile;
      bs.lastHappyEye = quantizedHappyEye;
      redrawFace(quantizedBlink, quantizedSmile, quantizedHappyEye);
    }

    // 1. Gather directional input
    let dirX = 0;
    let dirZ = 0;

    if (keys.current.forward) dirZ -= 1;
    if (keys.current.backward) dirZ += 1;
    if (keys.current.left) dirX -= 1;
    if (keys.current.right) dirX += 1;

    const hasKeyboardInput = dirX !== 0 || dirZ !== 0;
    const baseSpeed = keys.current.shift ? 7.6 : 4.8; // Wading speed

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

    // 5. Realistic Toddler Biomechanics & Ghibli Water-Hopping Dynamics
    if (groupRef.current) {
      groupRef.current.position.set(pos.current.x, pos.current.y, pos.current.z);
      groupRef.current.rotation.y = currentRotY.current;
      groupRef.current.rotation.x = 0;
      groupRef.current.rotation.z = 0;

      const hopStride = keys.current.shift ? 3.7 : 2.8;
      const hopPeakHeight = keys.current.shift ? 0.38 : 0.28;

      if (isGrounded.current && isMoving.current) {
        hopDist.current += currentSpeed * delta;
        const totalPhase = (hopDist.current / hopStride) * Math.PI; // Alternates side per stride
        const hopPhase = (hopDist.current % hopStride) / hopStride; // 0.0 to 1.0 within leap

        // Buoyant fairy arc with extended float at the apex
        const hopArc = Math.pow(Math.sin(hopPhase * Math.PI), 0.82);
        const hopY = hopArc * hopPeakHeight;
        groupRef.current.position.y += hopY;

        // Upright Toddler Posture & Cute Subtle Waddling (No forward tilt)
        const waddleRoll = Math.sin(totalPhase) * 0.08; // Delicate side-to-side torso tilt
        const waddleSway = Math.cos(totalPhase) * 0.022; // Subtle hip weight shift
        const subtleSpineLean = 0.015; // Keep toddler spine upright and proud

        if (bodyGroupRef.current) {
          bodyGroupRef.current.position.x = THREE.MathUtils.lerp(bodyGroupRef.current.position.x, waddleSway, 1 - Math.exp(-14 * delta));
          bodyGroupRef.current.rotation.z = THREE.MathUtils.lerp(bodyGroupRef.current.rotation.z, waddleRoll, 1 - Math.exp(-14 * delta));
          bodyGroupRef.current.rotation.x = THREE.MathUtils.lerp(bodyGroupRef.current.rotation.x, subtleSpineLean, 1 - Math.exp(-14 * delta));
        }

        // Leg Dynamics: Natural upright stride, high knee lifts & puddle splash tuck
        const stepCycle = Math.sin(totalPhase);
        const legSwing = stepCycle * 0.44;
        const kneeTuck = hopArc * 0.26;

        if (leftLegRef.current) {
          leftLegRef.current.rotation.x = -legSwing;
          leftLegRef.current.rotation.z = -0.06 - waddleRoll * 0.25; // Wide stable toddler stance
        }
        if (rightLegRef.current) {
          rightLegRef.current.rotation.x = legSwing;
          rightLegRef.current.rotation.z = 0.06 - waddleRoll * 0.25;
        }

        // Knees bend backward naturally on forward swing and tuck at apex
        const leftKneeX = Math.max(0.08, -legSwing * 0.70) + kneeTuck;
        const rightKneeX = Math.max(0.08, legSwing * 0.70) + kneeTuck;
        if (leftKneeRef.current) leftKneeRef.current.rotation.x = leftKneeX;
        if (rightKneeRef.current) rightKneeRef.current.rotation.x = rightKneeX;

        // Realistic Arm Swinging Dynamics (Shoulder -> Elbow -> Wrist Overlapping Action)
        // Driven by stride phase, contralateral leg opposition & buoyant hop inertia
        const sArm = 1 - Math.exp(-12 * delta);   // Shoulder leads crisply
        const sElbow = 1 - Math.exp(-9 * delta);  // Forearm follows with soft inertia
        const sWrist = 1 - Math.exp(-7 * delta);  // Hand/wrist trails organically

        // Phase-lagged lift so arms drift upward slightly *after* push-off and cushion on landing
        const delayedHopPhase = Math.max(0, Math.min(1, hopPhase - 0.10));
        const armLiftArc = Math.pow(Math.sin(delayedHopPhase * Math.PI), 0.85);
        const hopLiftVel = Math.cos(hopPhase * Math.PI); // +1 takeoff, 0 apex, -1 landing

        // Contralateral forward/back swing (left leg forward -> right arm forward via -X)
        const leftShoulderX = -0.18 + legSwing * 0.68;
        const rightShoulderX = -0.18 - legSwing * 0.68;

        // Smooth natural wave arc locked to hop cadence (no high-frequency buzzing)
        const subtleAsym = Math.sin(totalPhase) * 0.08;
        const leftWaveZ = -0.52 - armLiftArc * 0.78 - Math.max(0, -hopLiftVel) * 0.18 + subtleAsym;
        const rightWaveZ = 0.52 + armLiftArc * 0.78 + Math.max(0, -hopLiftVel) * 0.18 + subtleAsym;

        if (leftArmRef.current) {
          leftArmRef.current.rotation.x = THREE.MathUtils.lerp(leftArmRef.current.rotation.x, leftShoulderX, sArm);
          leftArmRef.current.rotation.z = THREE.MathUtils.lerp(leftArmRef.current.rotation.z, leftWaveZ, sArm);
          leftArmRef.current.rotation.y = THREE.MathUtils.lerp(leftArmRef.current.rotation.y, 0.14 - legSwing * 0.18, sArm);
        }
        if (rightArmRef.current) {
          rightArmRef.current.rotation.x = THREE.MathUtils.lerp(rightArmRef.current.rotation.x, rightShoulderX, sArm);
          rightArmRef.current.rotation.z = THREE.MathUtils.lerp(rightArmRef.current.rotation.z, rightWaveZ, sArm);
          rightArmRef.current.rotation.y = THREE.MathUtils.lerp(rightArmRef.current.rotation.y, -0.14 - legSwing * 0.18, sArm);
        }

        // Elbows ALWAYS bend naturally forward (negative X) — deeper bend on forward swing
        const leftElbowX = -0.58 - Math.max(0, -leftShoulderX) * 0.75;
        const rightElbowX = -0.58 - Math.max(0, -rightShoulderX) * 0.75;
        // Forearm lateral follow-through lags behind vertical body velocity
        const elbowLagZ = Math.sin(totalPhase * 2.0 - 0.85) * 0.28 * (0.45 + armLiftArc * 0.55);

        if (leftForearmRef.current) {
          leftForearmRef.current.rotation.x = THREE.MathUtils.lerp(leftForearmRef.current.rotation.x, leftElbowX, sElbow);
          leftForearmRef.current.rotation.z = THREE.MathUtils.lerp(leftForearmRef.current.rotation.z, -0.18 * armLiftArc + elbowLagZ, sElbow);
        }
        if (rightForearmRef.current) {
          rightForearmRef.current.rotation.x = THREE.MathUtils.lerp(rightForearmRef.current.rotation.x, rightElbowX, sElbow);
          rightForearmRef.current.rotation.z = THREE.MathUtils.lerp(rightForearmRef.current.rotation.z, 0.18 * armLiftArc - elbowLagZ, sElbow);
        }

        // Wrists/hands trail gracefully behind the forearm motion
        const wristLagZ = Math.sin(totalPhase * 2.0 - 1.45) * 0.34 * (0.45 + armLiftArc * 0.55);
        const wristLagX = hopLiftVel * 0.24;
        if (leftHandRef.current) {
          leftHandRef.current.rotation.x = THREE.MathUtils.lerp(leftHandRef.current.rotation.x, wristLagX, sWrist);
          leftHandRef.current.rotation.z = THREE.MathUtils.lerp(leftHandRef.current.rotation.z, wristLagZ, sWrist);
        }
        if (rightHandRef.current) {
          rightHandRef.current.rotation.x = THREE.MathUtils.lerp(rightHandRef.current.rotation.x, wristLagX, sWrist);
          rightHandRef.current.rotation.z = THREE.MathUtils.lerp(rightHandRef.current.rotation.z, -wristLagZ, sWrist);
        }

        // Head Dynamics: Smoothly returns to forward gaze & stays level on horizon
        idleTime.current = 0;
        if (headGroupRef.current) {
          headGroupRef.current.rotation.y = lerpAngle(headGroupRef.current.rotation.y, 0, 1 - Math.exp(-8 * delta));
          headGroupRef.current.rotation.z = THREE.MathUtils.lerp(headGroupRef.current.rotation.z, -waddleRoll * 0.5, 1 - Math.exp(-10 * delta));
          headGroupRef.current.rotation.x = THREE.MathUtils.lerp(headGroupRef.current.rotation.x, 0.02 + Math.sin(hopPhase * Math.PI) * 0.04, 1 - Math.exp(-8 * delta));
          headGroupRef.current.position.y = HEAD_Y;
        }

        // Hair Tuft & Satchel Dynamics (Secondary spring bounce)
        if (hairTuftLeftRef.current && hairTuftRightRef.current) {
          const bobSway = Math.sin(hopPhase * Math.PI * 2 - 0.6) * 0.055;
          hairTuftLeftRef.current.rotation.z = -0.06 + bobSway;
          hairTuftRightRef.current.rotation.z = 0.06 - bobSway;
          hairTuftLeftRef.current.rotation.x = 0.08 + hopArc * 0.05;
          hairTuftRightRef.current.rotation.x = 0.08 + hopArc * 0.05;
        }
        if (bagRef.current) {
          bagLag.current = THREE.MathUtils.lerp(bagLag.current, Math.sin(hopPhase * Math.PI * 2) * 0.025, 1 - Math.exp(-14 * delta));
          bagRef.current.position.y = 0.25 + bagLag.current;
          bagRef.current.rotation.z = Math.sin(totalPhase) * 0.18;
          bagRef.current.rotation.x = 0.02;
        }
        if (ahogeRef.current) {
          ahogeRef.current.rotation.z = 0.25 + Math.sin(totalPhase * 2.0 - 0.8) * 0.24;
          ahogeRef.current.rotation.x = Math.cos(hopPhase * Math.PI) * 0.16;
        }
        // Butterfly wings sweep dynamically with each buoyant fairy hop
        const hopWingAngle = 0.48 + Math.sin(hopPhase * Math.PI) * -0.22 + Math.sin(t * 10.5) * 0.28;
        if (leftWingRef.current && rightWingRef.current) {
          leftWingRef.current.rotation.y = THREE.MathUtils.lerp(leftWingRef.current.rotation.y, -hopWingAngle, 1 - Math.exp(-12 * delta));
          rightWingRef.current.rotation.y = THREE.MathUtils.lerp(rightWingRef.current.rotation.y, hopWingAngle, 1 - Math.exp(-12 * delta));
        }
      } else if (!isGrounded.current) {
        // Spacebar Jump Animation: Physics-driven overhead lift with natural air-drag lag
        const vyNorm = THREE.MathUtils.clamp(verticalVel.current / 6.2, -1.0, 1.0); // +1 takeoff, 0 apex, -1 landing
        const sArm = 1 - Math.exp(-11 * delta);
        const sElbow = 1 - Math.exp(-8 * delta);
        const sWrist = 1 - Math.exp(-6.5 * delta);

        // Smooth human-speed waving (~1.2 Hz) that intensifies while floating/falling
        const floatBlend = 1.0 - Math.abs(vyNorm) * 0.35;
        const jumpWave = Math.sin(t * 7.5) * 0.26 * floatBlend;
        const jumpForearmWave = Math.sin(t * 7.5 - 0.65) * 0.34 * floatBlend;
        const jumpWristWave = Math.sin(t * 7.5 - 1.25) * 0.38 * floatBlend;

        // Falling pulls arms higher via inertia; takeoff keeps them driving slightly forward
        const armRaiseZ = 1.48 + (1.0 - vyNorm) * 0.26; // ~1.48 takeoff -> ~1.74 apex -> ~2.00 descent
        const armPitchX = -0.32 + vyNorm * 0.14;
        const elbowBendX = -0.48 - (1.0 - vyNorm) * 0.18;

        if (bodyGroupRef.current) {
          bodyGroupRef.current.position.x = THREE.MathUtils.lerp(bodyGroupRef.current.position.x, 0, 1 - Math.exp(-10 * delta));
          bodyGroupRef.current.position.y = THREE.MathUtils.lerp(bodyGroupRef.current.position.y, 0, 1 - Math.exp(-10 * delta));
          bodyGroupRef.current.rotation.z = THREE.MathUtils.lerp(bodyGroupRef.current.rotation.z, 0, 1 - Math.exp(-10 * delta));
          bodyGroupRef.current.rotation.x = THREE.MathUtils.lerp(bodyGroupRef.current.rotation.x, 0.02, 1 - Math.exp(-10 * delta));
        }

        idleTime.current = 0;
        if (headGroupRef.current) {
          headGroupRef.current.rotation.y = lerpAngle(headGroupRef.current.rotation.y, 0, 1 - Math.exp(-8 * delta));
          headGroupRef.current.rotation.z = THREE.MathUtils.lerp(headGroupRef.current.rotation.z, 0, 1 - Math.exp(-10 * delta));
          headGroupRef.current.rotation.x = THREE.MathUtils.lerp(headGroupRef.current.rotation.x, 0.05 - vyNorm * 0.05, 1 - Math.exp(-10 * delta));
          headGroupRef.current.position.y = HEAD_Y;
        }

        if (leftArmRef.current) {
          leftArmRef.current.rotation.x = THREE.MathUtils.lerp(leftArmRef.current.rotation.x, armPitchX, sArm);
          leftArmRef.current.rotation.z = THREE.MathUtils.lerp(leftArmRef.current.rotation.z, -armRaiseZ + jumpWave, sArm);
          leftArmRef.current.rotation.y = THREE.MathUtils.lerp(leftArmRef.current.rotation.y, 0.15, sArm);
        }
        if (rightArmRef.current) {
          rightArmRef.current.rotation.x = THREE.MathUtils.lerp(rightArmRef.current.rotation.x, armPitchX, sArm);
          rightArmRef.current.rotation.z = THREE.MathUtils.lerp(rightArmRef.current.rotation.z, armRaiseZ - jumpWave, sArm);
          rightArmRef.current.rotation.y = THREE.MathUtils.lerp(rightArmRef.current.rotation.y, -0.15, sArm);
        }
        if (leftForearmRef.current) {
          leftForearmRef.current.rotation.x = THREE.MathUtils.lerp(leftForearmRef.current.rotation.x, elbowBendX, sElbow);
          leftForearmRef.current.rotation.z = THREE.MathUtils.lerp(leftForearmRef.current.rotation.z, jumpForearmWave, sElbow);
        }
        if (rightForearmRef.current) {
          rightForearmRef.current.rotation.x = THREE.MathUtils.lerp(rightForearmRef.current.rotation.x, elbowBendX, sElbow);
          rightForearmRef.current.rotation.z = THREE.MathUtils.lerp(rightForearmRef.current.rotation.z, -jumpForearmWave, sElbow);
        }
        if (leftHandRef.current) {
          leftHandRef.current.rotation.x = THREE.MathUtils.lerp(leftHandRef.current.rotation.x, vyNorm * 0.25, sWrist);
          leftHandRef.current.rotation.z = THREE.MathUtils.lerp(leftHandRef.current.rotation.z, jumpWristWave, sWrist);
        }
        if (rightHandRef.current) {
          rightHandRef.current.rotation.x = THREE.MathUtils.lerp(rightHandRef.current.rotation.x, vyNorm * 0.25, sWrist);
          rightHandRef.current.rotation.z = THREE.MathUtils.lerp(rightHandRef.current.rotation.z, -jumpWristWave, sWrist);
        }

        if (leftLegRef.current) {
          leftLegRef.current.rotation.x = THREE.MathUtils.lerp(leftLegRef.current.rotation.x, 0.22, 1 - Math.exp(-10 * delta));
          leftLegRef.current.rotation.z = -0.10;
        }
        if (rightLegRef.current) {
          rightLegRef.current.rotation.x = THREE.MathUtils.lerp(rightLegRef.current.rotation.x, -0.22, 1 - Math.exp(-10 * delta));
          rightLegRef.current.rotation.z = 0.10;
        }
        if (leftKneeRef.current) leftKneeRef.current.rotation.x = 0.52;
        if (rightKneeRef.current) rightKneeRef.current.rotation.x = 0.52;

        if (hairTuftLeftRef.current && hairTuftRightRef.current) {
          const bobFlare = 0.14 + Math.sin(t * 9.0) * 0.04;
          hairTuftLeftRef.current.rotation.z = -bobFlare;
          hairTuftRightRef.current.rotation.z = bobFlare;
          hairTuftLeftRef.current.rotation.x = 0.12;
          hairTuftRightRef.current.rotation.x = 0.12;
        }
        if (bagRef.current) {
          bagRef.current.rotation.z = THREE.MathUtils.lerp(bagRef.current.rotation.z, Math.sin(t * 14.0) * 0.20, 1 - Math.exp(-12 * delta));
        }
        if (ahogeRef.current) {
          ahogeRef.current.rotation.z = 0.28 + Math.sin(t * 14.0) * 0.28;
          ahogeRef.current.rotation.x = 0.12;
        }
        // Energetic shimmering butterfly wingbeats during Spacebar jump
        const jumpWingAngle = 0.56 + Math.sin(t * 18.0) * 0.42;
        if (leftWingRef.current && rightWingRef.current) {
          leftWingRef.current.rotation.y = THREE.MathUtils.lerp(leftWingRef.current.rotation.y, -jumpWingAngle, 1 - Math.exp(-16 * delta));
          rightWingRef.current.rotation.y = THREE.MathUtils.lerp(rightWingRef.current.rotation.y, jumpWingAngle, 1 - Math.exp(-16 * delta));
        }
      } else {
        // Idle Animation: Softly turns to look up at the viewer with curious Ghibli charm
        idleTime.current += delta;
        const breathe = Math.sin(t * 2.2);

        // Compute world yaw & pitch from her head to the camera
        const toCamX = camera.position.x - pos.current.x;
        const toCamY = camera.position.y - (pos.current.y + 0.64 * PLAYER_SCALE);
        const toCamZ = camera.position.z - pos.current.z;
        const horizDist = Math.max(Math.hypot(toCamX, toCamZ), 0.001);
        const worldCamYaw = Math.atan2(toCamX, toCamZ);

        // Shortest-arc relative yaw from body forward (+Z) to camera
        let relYaw = (worldCamYaw - currentRotY.current) % (Math.PI * 2);
        if (relYaw < -Math.PI) relYaw += Math.PI * 2;
        if (relYaw > Math.PI) relYaw -= Math.PI * 2;

        // Smooth ease-in blend after a brief natural pause (0.25s -> 1.15s)
        const rawBlend = THREE.MathUtils.clamp((idleTime.current - 0.25) / 0.90, 0, 1);
        const lookBlend = rawBlend * rawBlend * (3 - 2 * rawBlend); // Smoothstep

        // If facing away from camera while idle, gently pivot body toward viewer so eyes can meet comfortably
        if (Math.abs(relYaw) > 0.72 && idleTime.current > 0.40) {
          const desiredBodyYaw = lerpAngle(currentRotY.current, worldCamYaw, 1 - Math.exp(-2.6 * delta));
          currentRotY.current = desiredBodyYaw;
          targetRotY.current = desiredBodyYaw;
          groupRef.current.rotation.y = currentRotY.current;
          relYaw = (worldCamYaw - currentRotY.current) % (Math.PI * 2);
          if (relYaw < -Math.PI) relYaw += Math.PI * 2;
          if (relYaw > Math.PI) relYaw -= Math.PI * 2;
        }

        // Clamp natural toddler neck angles & tilt face gently upward to meet camera gaze
        const w = waveBlendRef.current;
        const wavePhase = (t - 7.0) * 6.4;
        const camYawTarget = THREE.MathUtils.clamp(relYaw, -1.05, 1.05);
        const camPitchTarget = THREE.MathUtils.clamp(-Math.atan2(toCamY, horizDist) * 0.72, -0.46, 0.18);
        const gentleTiltZ = (0.07 + Math.sin(t * 0.9) * 0.05) * lookBlend - 0.14 * w + Math.sin(wavePhase * 0.5) * 0.03 * w;

        const targetHeadY = camYawTarget * lookBlend;
        const targetHeadX = THREE.MathUtils.lerp(0.03 + Math.sin(t * 1.8) * 0.02, camPitchTarget + Math.sin(t * 1.5) * 0.015, lookBlend) - 0.04 * w;

        if (bodyGroupRef.current) {
          bodyGroupRef.current.position.x = THREE.MathUtils.lerp(bodyGroupRef.current.position.x, Math.sin(wavePhase) * 0.010 * w, 1 - Math.exp(-8 * delta));
          bodyGroupRef.current.rotation.z = Math.sin(t * 1.2) * 0.032 + Math.sin(wavePhase) * 0.028 * w; // Gentle weight shift + joyful wave sway
          bodyGroupRef.current.rotation.x = THREE.MathUtils.lerp(bodyGroupRef.current.rotation.x, -0.02 * w, 1 - Math.exp(-8 * delta));
          bodyGroupRef.current.position.y = breathe * 0.008 + Math.abs(Math.sin(wavePhase)) * 0.012 * w; // Breathing + happy little bounce
        }

        if (headGroupRef.current) {
          // Very soft, unhurried head turning from default gaze to looking at you
          const sHead = 1 - Math.exp(-3.2 * delta);
          headGroupRef.current.rotation.y = lerpAngle(headGroupRef.current.rotation.y, targetHeadY, sHead);
          headGroupRef.current.rotation.x = THREE.MathUtils.lerp(headGroupRef.current.rotation.x, targetHeadX, sHead);
          headGroupRef.current.rotation.z = THREE.MathUtils.lerp(headGroupRef.current.rotation.z, gentleTiltZ, sHead);
          headGroupRef.current.position.y = HEAD_Y;
        }

        // Relaxed arms blended subtly into an overlapping childlike right-hand wave (shoulder -> elbow -> wrist)
        const sArm = 1 - Math.exp(-5.8 * delta);
        const sElbow = 1 - Math.exp(-5.2 * delta);
        const sWrist = 1 - Math.exp(-4.8 * delta);

        const leftShoulderZ = -0.22 + breathe * 0.025 - 0.09 * w;
        const leftShoulderX = -0.04 - 0.06 * w;

        const rightShoulderX = THREE.MathUtils.lerp(-0.04, -0.32, w);
        const rightShoulderZ = THREE.MathUtils.lerp(0.22 - breathe * 0.025, 2.38 + Math.sin(wavePhase) * 0.16, w);
        const rightShoulderY = THREE.MathUtils.lerp(-0.06, -0.18, w);

        const rightElbowX = THREE.MathUtils.lerp(-0.26, -0.44, w);
        const rightElbowZ = (0.16 + Math.sin(wavePhase - 0.50) * 0.36) * w;

        const rightWristX = THREE.MathUtils.lerp(0.06 + breathe * 0.02, -0.06 + Math.cos(wavePhase - 0.50) * 0.09, w);
        const rightWristZ = Math.sin(wavePhase - 1.00) * 0.42 * w;

        if (leftArmRef.current) {
          leftArmRef.current.rotation.x = THREE.MathUtils.lerp(leftArmRef.current.rotation.x, leftShoulderX, sArm);
          leftArmRef.current.rotation.z = THREE.MathUtils.lerp(leftArmRef.current.rotation.z, leftShoulderZ, sArm);
          leftArmRef.current.rotation.y = THREE.MathUtils.lerp(leftArmRef.current.rotation.y, 0.06, sArm);
        }
        if (rightArmRef.current) {
          rightArmRef.current.rotation.x = THREE.MathUtils.lerp(rightArmRef.current.rotation.x, rightShoulderX, sArm);
          rightArmRef.current.rotation.z = THREE.MathUtils.lerp(rightArmRef.current.rotation.z, rightShoulderZ, sArm);
          rightArmRef.current.rotation.y = THREE.MathUtils.lerp(rightArmRef.current.rotation.y, rightShoulderY, sArm);
        }
        if (leftForearmRef.current) {
          leftForearmRef.current.rotation.x = THREE.MathUtils.lerp(leftForearmRef.current.rotation.x, -0.26, sElbow);
          leftForearmRef.current.rotation.z = THREE.MathUtils.lerp(leftForearmRef.current.rotation.z, 0, sElbow);
        }
        if (rightForearmRef.current) {
          rightForearmRef.current.rotation.x = THREE.MathUtils.lerp(rightForearmRef.current.rotation.x, rightElbowX, sElbow);
          rightForearmRef.current.rotation.z = THREE.MathUtils.lerp(rightForearmRef.current.rotation.z, rightElbowZ, sElbow);
        }
        if (leftHandRef.current) {
          leftHandRef.current.rotation.x = THREE.MathUtils.lerp(leftHandRef.current.rotation.x, 0.06 + breathe * 0.02, sWrist);
          leftHandRef.current.rotation.z = THREE.MathUtils.lerp(leftHandRef.current.rotation.z, 0, sWrist);
        }
        if (rightHandRef.current) {
          rightHandRef.current.rotation.x = THREE.MathUtils.lerp(rightHandRef.current.rotation.x, rightWristX, sWrist);
          rightHandRef.current.rotation.z = THREE.MathUtils.lerp(rightHandRef.current.rotation.z, rightWristZ, sWrist);
        }

        // Standing peacefully in the shallow pond
        if (leftLegRef.current) {
          leftLegRef.current.rotation.x = THREE.MathUtils.lerp(leftLegRef.current.rotation.x, 0.03, 1 - Math.exp(-8 * delta));
          leftLegRef.current.rotation.z = -0.06;
        }
        if (rightLegRef.current) {
          rightLegRef.current.rotation.x = THREE.MathUtils.lerp(rightLegRef.current.rotation.x, -0.03, 1 - Math.exp(-8 * delta));
          rightLegRef.current.rotation.z = 0.06;
        }
        if (leftKneeRef.current) leftKneeRef.current.rotation.x = 0.08;
        if (rightKneeRef.current) rightKneeRef.current.rotation.x = 0.08;

        if (bagRef.current) {
          bagRef.current.position.y = 0.25 + breathe * 0.005 + Math.abs(Math.sin(wavePhase)) * 0.008 * w;
          bagRef.current.rotation.z = THREE.MathUtils.lerp(bagRef.current.rotation.z, 0.04 + Math.sin(wavePhase - 0.7) * 0.05 * w, 1 - Math.exp(-8 * delta));
          bagRef.current.rotation.x = 0;
        }
        if (ahogeRef.current) {
          ahogeRef.current.rotation.z = 0.22 + Math.sin(t * 2.4) * 0.08 + Math.sin(wavePhase - 0.8) * 0.14 * w;
          ahogeRef.current.rotation.x = Math.sin(t * 1.6) * 0.05;
        }
        if (hairTuftLeftRef.current && hairTuftRightRef.current) {
          const sBob = 1 - Math.exp(-8 * delta);
          hairTuftLeftRef.current.rotation.z = THREE.MathUtils.lerp(hairTuftLeftRef.current.rotation.z, -0.06 + breathe * 0.015 - Math.sin(wavePhase - 0.4) * 0.04 * w, sBob);
          hairTuftRightRef.current.rotation.z = THREE.MathUtils.lerp(hairTuftRightRef.current.rotation.z, 0.06 - breathe * 0.015 - Math.sin(wavePhase - 0.4) * 0.04 * w, sBob);
          hairTuftLeftRef.current.rotation.x = THREE.MathUtils.lerp(hairTuftLeftRef.current.rotation.x, 0.05, sBob);
          hairTuftRightRef.current.rotation.x = THREE.MathUtils.lerp(hairTuftRightRef.current.rotation.x, 0.05, sBob);
        }
        // Smooth continuous butterfly phase: gentle breathing -> joyful rapid flutter while waving!
        wingPhaseRef.current += delta * (2.6 + w * 14.5);
        const wingCenter = 0.52 + w * 0.14;
        const wingAmp = 0.18 + w * 0.34;
        const idleWingAngle = wingCenter + Math.sin(wingPhaseRef.current) * wingAmp;
        const sWing = 1 - Math.exp(-(6 + w * 10) * delta);
        if (leftWingRef.current && rightWingRef.current) {
          leftWingRef.current.rotation.y = THREE.MathUtils.lerp(leftWingRef.current.rotation.y, -idleWingAngle, sWing);
          rightWingRef.current.rotation.y = THREE.MathUtils.lerp(rightWingRef.current.rotation.y, idleWingAngle, sWing);
        }
      }
    }

    // Crisp Angelic Tiptoe Contact Rings anchored to water surface
    if (shadowRef.current) {
      shadowRef.current.position.y = 0.010 - pos.current.y;

      let touchProximity = 1.0;
      if (isMoving.current) {
        const hopStride = keys.current.shift ? 3.7 : 2.8;
        const hopPhase = (hopDist.current % hopStride) / hopStride;
        const hopArc = Math.pow(Math.sin(hopPhase * Math.PI), 0.82);
        touchProximity = 1.0 - Math.min(hopArc * 1.35, 0.90);
      }

      const pulse = isMoving.current ? touchProximity : 1.0 + Math.sin(t * 2.0) * 0.03;
      const airFade = Math.max(0.0, 1.0 - pos.current.y * 0.45) * touchProximity;
      const shadowScale = Math.max(0.2, (1.0 - pos.current.y * 0.2)) * (0.85 + 0.25 * touchProximity);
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
    const mobileZoomFactor = aspect < 1.15 ? Math.min(1.0 + (1.15 - aspect) * 0.62, 1.42) : 1.0;
    const finalZoom = mobileZoomFactor * userZoom.current;

    const camTargetX = pos.current.x;
    const camTargetY = pos.current.y + 10.0 * finalZoom;
    const camTargetZ = pos.current.z + 9.5 * finalZoom;

    camera.position.x = THREE.MathUtils.lerp(camera.position.x, camTargetX, 1 - Math.exp(-6 * delta));
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, camTargetY, 1 - Math.exp(-6 * delta));
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, camTargetZ, 1 - Math.exp(-6 * delta));

    // Focus camera squarely on the toddler's upper body and cute face
    camLookAt.current.x = THREE.MathUtils.lerp(camLookAt.current.x, pos.current.x, 1 - Math.exp(-9 * delta));
    camLookAt.current.y = THREE.MathUtils.lerp(camLookAt.current.y, pos.current.y + 0.42 * PLAYER_SCALE, 1 - Math.exp(-9 * delta));
    camLookAt.current.z = THREE.MathUtils.lerp(camLookAt.current.z, pos.current.z, 1 - Math.exp(-9 * delta));

    camera.lookAt(camLookAt.current);
  });

  return (
    <group ref={groupRef} position={[0, 0, 0]}>
      {/* ==================================================================== */}
      {/* CUTE GHIBLI TODDLER AVATAR (Totoro / Ponyo Inspired Explorer)         */}
      {/* ==================================================================== */}
      <group ref={bodyGroupRef} position={[0, 0, 0]} scale={[PLAYER_SCALE, PLAYER_SCALE, PLAYER_SCALE]}>

        {/* 1. PELVIS & CHUBBY BLOOMER OVERALLS */}
        <group position={[0, 0.24, 0]}>
          {/* Main Bloomer Shorts (Chubby, bell-shaped toddler diaper/dungarees) */}
          <mesh position={[0, 0, 0]}>
            <cylinderGeometry args={[0.18, 0.22, 0.16, 20]} />
            <meshStandardMaterial color="#e11d48" roughness={0.65} />
          </mesh>
          {/* White Bloomer Undershorts Ruff Trim emerging at thighs */}
          <mesh position={[0, -0.065, 0]}>
            <cylinderGeometry args={[0.19, 0.20, 0.04, 20]} />
            <meshStandardMaterial color="#fefefe" roughness={0.70} />
          </mesh>
        </group>

        {/* 2. CHUBBY TUMMY & SUNNY YELLOW SHIRT */}
        <group position={[0, 0.36, 0]}>
          {/* Sunny Canary Yellow Inner T-Shirt */}
          <mesh position={[0, 0.04, 0]}>
            <cylinderGeometry args={[0.16, 0.185, 0.16, 20]} />
            <meshStandardMaterial color="#fde047" roughness={0.60} />
          </mesh>
          {/* Pinafore Bib / Front Apron Panel */}
          <mesh position={[0, 0.035, 0.015]}>
            <cylinderGeometry args={[0.165, 0.188, 0.15, 20]} />
            <meshStandardMaterial color="#e11d48" roughness={0.65} />
          </mesh>
          {/* Rounded Yellow Peter Pan Collar */}
          <mesh position={[0, 0.12, 0.05]} rotation={[0.4, 0, 0]}>
            <torusGeometry args={[0.075, 0.022, 10, 20, Math.PI]} />
            <meshStandardMaterial color="#fef08a" roughness={0.55} />
          </mesh>
          {/* Wooden Yellow Overall Buttons on Pinafore Straps */}
          <mesh position={[-0.08, 0.09, 0.15]} rotation={[0, 0, 0]}>
            <sphereGeometry args={[0.024, 12, 12]} />
            <meshStandardMaterial color="#facc15" roughness={0.4} />
          </mesh>
          <mesh position={[0.08, 0.09, 0.15]} rotation={[0, 0, 0]}>
            <sphereGeometry args={[0.024, 12, 12]} />
            <meshStandardMaterial color="#facc15" roughness={0.4} />
          </mesh>
        </group>

        {/* 3. CROSSBODY ADVENTURE SATCHEL / CANTEEN POUCH */}
        <group ref={bagRef} position={[0.14, 0.25, 0.06]}>
          {/* Caramel Leather Pouch */}
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.065, 0.065, 0.045, 16]} />
            <meshStandardMaterial color="#b45309" roughness={0.55} />
          </mesh>
          {/* Pouch Front Flap with Golden Clasp */}
          <mesh position={[0.025, 0.01, 0.02]} rotation={[0, 0.2, 0]}>
            <boxGeometry args={[0.04, 0.07, 0.03]} />
            <meshStandardMaterial color="#92400e" roughness={0.5} />
          </mesh>
          <mesh position={[0.046, 0.01, 0.025]}>
            <sphereGeometry args={[0.010, 8, 8]} />
            <meshStandardMaterial color="#fef08a" roughness={0.3} metalness={0.6} />
          </mesh>
        </group>
        {/* Leather Crossbody Strap going over Left Shoulder */}
        <mesh position={[-0.01, 0.38, 0.08]} rotation={[0.2, -0.15, -0.72]}>
          <cylinderGeometry args={[0.012, 0.012, 0.38, 8]} />
          <meshStandardMaterial color="#78350f" roughness={0.6} />
        </mesh>

        {/* 4. CHUBBY TODDLER LEGS (Jointed Hip -> Thigh -> Knee -> Calf & Feet) */}
        {/* Left Leg */}
        <group ref={leftLegRef} position={[-0.095, 0.22, 0]}>
          {/* Chubby Thigh */}
          <mesh position={[0, -0.06, 0]}>
            <cylinderGeometry args={[0.062, 0.052, 0.12, 16]} />
            <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
          </mesh>
          {/* Dimpled Knee & Lower Calf */}
          <group ref={leftKneeRef} position={[0, -0.11, 0]}>
            <mesh position={[0, -0.05, 0]}>
              <cylinderGeometry args={[0.050, 0.044, 0.11, 14]} />
              <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
            </mesh>
            {/* Cute Bare Foot / Water Sandal splashing in pond */}
            <group position={[0, -0.10, 0.03]}>
              <mesh>
                <boxGeometry args={[0.075, 0.042, 0.12]} />
                <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
              </mesh>
              {/* Soft Rounded Toes */}
              <mesh position={[0, -0.005, 0.055]}>
                <sphereGeometry args={[0.032, 12, 12]} />
                <meshStandardMaterial color="#fca5a5" roughness={0.60} />
              </mesh>
            </group>
          </group>
        </group>

        {/* Right Leg */}
        <group ref={rightLegRef} position={[0.095, 0.22, 0]}>
          {/* Chubby Thigh */}
          <mesh position={[0, -0.06, 0]}>
            <cylinderGeometry args={[0.062, 0.052, 0.12, 16]} />
            <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
          </mesh>
          {/* Dimpled Knee & Lower Calf */}
          <group ref={rightKneeRef} position={[0, -0.11, 0]}>
            <mesh position={[0, -0.05, 0]}>
              <cylinderGeometry args={[0.050, 0.044, 0.11, 14]} />
              <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
            </mesh>
            {/* Cute Bare Foot / Water Sandal splashing in pond */}
            <group position={[0, -0.10, 0.03]}>
              <mesh>
                <boxGeometry args={[0.075, 0.042, 0.12]} />
                <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
              </mesh>
              {/* Soft Rounded Toes */}
              <mesh position={[0, -0.005, 0.055]}>
                <sphereGeometry args={[0.032, 12, 12]} />
                <meshStandardMaterial color="#fca5a5" roughness={0.60} />
              </mesh>
            </group>
          </group>
        </group>

        {/* 5. CHUBBY ARMS (High-Guard Balance & Wing-Flapping Posing) */}
        {/* Left Arm */}
        <group ref={leftArmRef} position={[-0.185, 0.45, 0]}>
          {/* Puffy Yellow Shirt Sleeve */}
          <mesh position={[0, 0, 0]}>
            <sphereGeometry args={[0.062, 14, 14]} />
            <meshStandardMaterial color="#fde047" roughness={0.6} />
          </mesh>
          {/* Chubby Upper Arm */}
          <mesh position={[0, -0.05, 0]}>
            <cylinderGeometry args={[0.045, 0.040, 0.10, 12]} />
            <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
          </mesh>
          {/* Elbow Joint & Forearm */}
          <group ref={leftForearmRef} position={[0, -0.10, 0]}>
            {/* Rounded Elbow Joint */}
            <mesh position={[0, 0, 0]}>
              <sphereGeometry args={[0.039, 10, 10]} />
              <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
            </mesh>
            <mesh position={[0, -0.045, 0]}>
              <cylinderGeometry args={[0.039, 0.035, 0.09, 12]} />
              <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
            </mesh>
            {/* Articulated Wrist & Cute Toddler Hand with Thumb */}
            <group ref={leftHandRef} position={[0, -0.09, 0]}>
              <mesh>
                <sphereGeometry args={[0.038, 12, 12]} />
                <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
              </mesh>
              <mesh position={[0.022, 0.005, 0.015]}>
                <sphereGeometry args={[0.015, 8, 8]} />
                <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
              </mesh>
            </group>
          </group>
        </group>

        {/* Right Arm */}
        <group ref={rightArmRef} position={[0.185, 0.45, 0]}>
          {/* Puffy Yellow Shirt Sleeve */}
          <mesh position={[0, 0, 0]}>
            <sphereGeometry args={[0.062, 14, 14]} />
            <meshStandardMaterial color="#fde047" roughness={0.6} />
          </mesh>
          {/* Chubby Upper Arm */}
          <mesh position={[0, -0.05, 0]}>
            <cylinderGeometry args={[0.045, 0.040, 0.10, 12]} />
            <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
          </mesh>
          {/* Elbow Joint & Forearm */}
          <group ref={rightForearmRef} position={[0, -0.10, 0]}>
            {/* Rounded Elbow Joint */}
            <mesh position={[0, 0, 0]}>
              <sphereGeometry args={[0.039, 10, 10]} />
              <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
            </mesh>
            <mesh position={[0, -0.045, 0]}>
              <cylinderGeometry args={[0.039, 0.035, 0.09, 12]} />
              <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
            </mesh>
            {/* Articulated Wrist & Cute Toddler Hand with Thumb */}
            <group ref={rightHandRef} position={[0, -0.09, 0]}>
              <mesh>
                <sphereGeometry args={[0.038, 12, 12]} />
                <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
              </mesh>
              <mesh position={[-0.022, 0.005, 0.015]}>
                <sphereGeometry args={[0.015, 8, 8]} />
                <meshStandardMaterial color="#fcd3b8" roughness={0.55} />
              </mesh>
            </group>
          </group>
        </group>

        {/* 6. DISNEY-PRINCESS DIAMOND HEAD & HIGH-RES PAINTED FACE */}
        <group ref={headGroupRef} position={[0, HEAD_Y, 0]} scale={[HEAD_SCALE, HEAD_SCALE, HEAD_SCALE]}>
          {/* Sculpted Diamond-Shaped Head (Soft Cheekbones & Dainty Tapered Chin) */}
          <mesh position={[0, 0.12, 0]} geometry={headGeometries.headGeo}>
            <meshStandardMaterial color="#ffe2cf" emissive="#ffd1b8" emissiveIntensity={0.14} roughness={0.56} />
          </mesh>

          {/* Curved High-Res Painted Face Shell Hugging the Diamond Contour */}
          <mesh position={[0, 0.12, 0]} geometry={headGeometries.faceGeo}>
            <meshStandardMaterial
              map={faceTexture}
              emissiveMap={faceTexture}
              emissive="#fff6ef"
              emissiveIntensity={0.36}
              transparent
              roughness={0.50}
              depthWrite={false}
            />
          </mesh>

          {/* Tiny Subtle Kotaro Toddler Nose Bump */}
          <mesh position={[0, 0.088, 0.193]} scale={[0.68, 0.56, 0.42]}>
            <sphereGeometry args={[0.011, 10, 10]} />
            <meshStandardMaterial color="#fbd2bc" emissive="#f8c3a8" emissiveIntensity={0.1} roughness={0.56} />
          </mesh>

          {/* Fluffy, Voluminous Anime Kid Hairstyle (Plush Crown, Puffs & Clean Face Framing) */}
          <group position={[0, 0.14, 0]}>
            {/* Voluminous Base Crown Covering Top & Back (Behind Face Plane) */}
            <mesh position={[0, 0.08, -0.072]} scale={[1.22, 1.14, 1.10]}>
              <sphereGeometry args={[0.188, 28, 22]} />
              <meshStandardMaterial color="#3b2316" roughness={0.65} />
            </mesh>
            {/* Plush Top Volume Puffs (Gives airy anime hair silhouette) */}
            <mesh position={[0, 0.185, -0.035]} scale={[1.15, 0.85, 1.05]}>
              <sphereGeometry args={[0.138, 20, 16]} />
              <meshStandardMaterial color="#45291a" roughness={0.62} />
            </mesh>
            <mesh position={[-0.125, 0.155, -0.045]} scale={[1.05, 0.92, 1.02]}>
              <sphereGeometry args={[0.125, 18, 16]} />
              <meshStandardMaterial color="#3b2316" roughness={0.65} />
            </mesh>
            <mesh position={[0.125, 0.155, -0.045]} scale={[1.05, 0.92, 1.02]}>
              <sphereGeometry args={[0.125, 18, 16]} />
              <meshStandardMaterial color="#3b2316" roughness={0.65} />
            </mesh>
            <mesh position={[-0.175, 0.075, -0.055]} scale={[0.92, 1.05, 1.04]}>
              <sphereGeometry args={[0.118, 18, 16]} />
              <meshStandardMaterial color="#45291a" roughness={0.64} />
            </mesh>
            <mesh position={[0.175, 0.075, -0.055]} scale={[0.92, 1.05, 1.04]}>
              <sphereGeometry args={[0.118, 18, 16]} />
              <meshStandardMaterial color="#45291a" roughness={0.64} />
            </mesh>
            {/* Upper Hairline Cap framing top of forehead */}
            <mesh position={[0, 0.155, 0.032]} scale={[1.16, 0.72, 0.90]}>
              <sphereGeometry args={[0.168, 22, 16]} />
              <meshStandardMaterial color="#3b2316" roughness={0.64} />
            </mesh>
            {/* Glossy Anime Specular Halo Ring across Fluffy Crown */}
            <mesh position={[0, 0.200, -0.008]} rotation={[Math.PI * 0.42, 0, 0]} scale={[1.08, 0.92, 0.35]}>
              <torusGeometry args={[0.152, 0.017, 10, 28, Math.PI * 1.15]} />
              <meshStandardMaterial color="#8c5838" roughness={0.32} metalness={0.05} transparent opacity={0.72} />
            </mesh>

            {/* Fluffy Layered Forehead Bangs (Soft rounded tufts neatly above eyebrows) */}
            <mesh position={[0, 0.145, 0.148]} scale={[1.05, 0.95, 0.92]} rotation={[2.68, 0, 0]}>
              <coneGeometry args={[0.044, 0.092, 12]} />
              <meshStandardMaterial color="#45291a" roughness={0.62} />
            </mesh>
            <mesh position={[-0.074, 0.135, 0.142]} rotation={[2.75, -0.22, -0.34]}>
              <coneGeometry args={[0.052, 0.110, 12]} />
              <meshStandardMaterial color="#3b2316" roughness={0.62} />
            </mesh>
            <mesh position={[0.074, 0.135, 0.142]} rotation={[2.75, 0.22, 0.34]}>
              <coneGeometry args={[0.052, 0.110, 12]} />
              <meshStandardMaterial color="#3b2316" roughness={0.62} />
            </mesh>
            <mesh position={[-0.148, 0.112, 0.105]} rotation={[2.80, -0.45, -0.42]}>
              <coneGeometry args={[0.050, 0.125, 12]} />
              <meshStandardMaterial color="#45291a" roughness={0.62} />
            </mesh>
            <mesh position={[0.148, 0.112, 0.105]} rotation={[2.80, 0.45, 0.42]}>
              <coneGeometry args={[0.050, 0.125, 12]} />
              <meshStandardMaterial color="#45291a" roughness={0.62} />
            </mesh>

            {/* Fluffy Rounded Cheek-Framing Short Bob Sides (Softly swish when moving!) */}
            <group ref={hairTuftLeftRef} position={[-0.202, 0.048, 0.012]} rotation={[0.05, 0, -0.06]}>
              {/* Plush Outer Side Curtain */}
              <mesh position={[-0.018, -0.055, 0.012]} scale={[0.76, 1.28, 1.12]}>
                <sphereGeometry args={[0.098, 20, 16]} />
                <meshStandardMaterial color="#3b2316" roughness={0.64} />
              </mesh>
              {/* Soft Inward-Curled Bottom Bob Lip */}
              <mesh position={[0.004, -0.140, 0.032]} scale={[0.88, 0.68, 0.96]}>
                <sphereGeometry args={[0.072, 16, 14]} />
                <meshStandardMaterial color="#45291a" roughness={0.62} />
              </mesh>
              {/* Wispy Front Cheek-Frame Tip */}
              <mesh position={[0.015, -0.145, 0.078]} rotation={[2.95, 0.20, 0.22]}>
                <coneGeometry args={[0.038, 0.115, 10]} />
                <meshStandardMaterial color="#3b2316" roughness={0.64} />
              </mesh>
            </group>

            <group ref={hairTuftRightRef} position={[0.202, 0.048, 0.012]} rotation={[0.05, 0, 0.06]}>
              {/* Plush Outer Side Curtain */}
              <mesh position={[0.018, -0.055, 0.012]} scale={[0.76, 1.28, 1.12]}>
                <sphereGeometry args={[0.098, 20, 16]} />
                <meshStandardMaterial color="#3b2316" roughness={0.64} />
              </mesh>
              {/* Soft Inward-Curled Bottom Bob Lip */}
              <mesh position={[-0.004, -0.140, 0.032]} scale={[0.88, 0.68, 0.96]}>
                <sphereGeometry args={[0.072, 16, 14]} />
                <meshStandardMaterial color="#45291a" roughness={0.62} />
              </mesh>
              {/* Wispy Front Cheek-Frame Tip */}
              <mesh position={[-0.015, -0.145, 0.078]} rotation={[2.95, -0.20, -0.22]}>
                <coneGeometry args={[0.038, 0.115, 10]} />
                <meshStandardMaterial color="#3b2316" roughness={0.64} />
              </mesh>
            </group>

            {/* Fluffy Rounded Short Bob Back Shell & Tucked-In Nape Hem */}
            <mesh position={[0, -0.012, -0.125]} scale={[1.28, 1.06, 1.10]}>
              <sphereGeometry args={[0.172, 24, 20]} />
              <meshStandardMaterial color="#3b2316" roughness={0.65} />
            </mesh>
            {/* Plush Curled-Under Bob Rim at Back Nape */}
            <mesh position={[0, -0.105, -0.025]} rotation={[-Math.PI * 0.52, 0, 0]} scale={[1.22, 0.98, 0.80]}>
              <torusGeometry args={[0.158, 0.048, 14, 28, Math.PI]} />
              <meshStandardMaterial color="#45291a" roughness={0.63} />
            </mesh>
            {/* Soft Feathered Mini-Tips Along Back Bob Edge */}
            <mesh position={[-0.105, -0.115, -0.175]} rotation={[-2.42, 0.15, -0.32]}>
              <coneGeometry args={[0.050, 0.105, 12]} />
              <meshStandardMaterial color="#45291a" roughness={0.64} />
            </mesh>
            <mesh position={[0, -0.120, -0.195]} rotation={[-2.40, 0, 0]}>
              <coneGeometry args={[0.056, 0.112, 12]} />
              <meshStandardMaterial color="#3b2316" roughness={0.64} />
            </mesh>
            <mesh position={[0.105, -0.115, -0.175]} rotation={[-2.42, -0.15, 0.32]}>
              <coneGeometry args={[0.050, 0.105, 12]} />
              <meshStandardMaterial color="#45291a" roughness={0.64} />
            </mesh>

            {/* Bouncy Signature Anime Ahoge (Peeking above fluffy bob crown) */}
            <group ref={ahogeRef} position={[0.018, 0.258, 0.008]} rotation={[0, 0, 0.22]}>
              <mesh position={[0.025, 0.048, 0]} rotation={[0, 0, -0.55]}>
                <coneGeometry args={[0.024, 0.112, 12]} />
                <meshStandardMaterial color="#4a2b1a" roughness={0.55} />
              </mesh>
            </group>
          </group>
        </group>

        {/* 7. NEON BLUE GLOWING TRANSLUCENT BUTTERFLY WINGS (Mounted on Upper Back) */}
        <group position={[0, 0.43, -0.155]} rotation={[-0.16, 0, 0]}>
          {/* Soft Electric-Blue Neon Point Light (gentle rim glow on hair, back & water) */}
          <pointLight color="#00b4ff" intensity={0.90} distance={3.4} decay={2} position={[0, 0.05, -0.18]} />

          {/* Soft Volumetric Blue Neon Halo Sprite Behind Wings */}
          <mesh position={[0, 0.03, -0.06]}>
            <planeGeometry args={[1.18, 0.88]} />
            <meshBasicMaterial
              map={wingGlowTexture}
              transparent
              opacity={0.36}
              blending={THREE.AdditiveBlending}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>

          {/* Left Butterfly Wing (Mirrored) */}
          <group ref={leftWingRef} position={[-0.028, 0, 0]} rotation={[0, -0.52, 0]}>
            <group scale={[-1, 1, 1]}>
              {/* Soft Outer Electric-Blue Neon Bloom Aura */}
              <mesh geometry={wingGeometries.foreGeo} scale={[1.18, 1.18, 1]} position={[-0.02, -0.02, -0.008]}>
                <meshBasicMaterial color="#0284c7" transparent opacity={0.11} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
              <mesh geometry={wingGeometries.foreGeo} scale={[1.08, 1.08, 1]} position={[-0.01, -0.01, -0.004]}>
                <meshBasicMaterial color="#00d8ff" transparent opacity={0.18} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
              <mesh geometry={wingGeometries.hindGeo} scale={[1.16, 1.16, 1]} position={[-0.015, 0.01, -0.008]}>
                <meshBasicMaterial color="#0284c7" transparent opacity={0.11} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
              <mesh geometry={wingGeometries.hindGeo} scale={[1.07, 1.07, 1]} position={[-0.008, 0.005, -0.004]}>
                <meshBasicMaterial color="#00d8ff" transparent opacity={0.17} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
              {/* Translucent Neon Forewing Membrane */}
              <mesh geometry={wingGeometries.foreGeo}>
                <meshStandardMaterial
                  color="#38bdf8"
                  emissive="#00d8ff"
                  emissiveIntensity={1.55}
                  transparent
                  opacity={0.44}
                  roughness={0.16}
                  metalness={0.05}
                  side={THREE.DoubleSide}
                  depthWrite={false}
                />
              </mesh>
              {/* Additive Shimmer Core Layer */}
              <mesh geometry={wingGeometries.foreGeo} scale={[0.84, 0.84, 1]} position={[0.02, 0.02, 0.002]}>
                <meshBasicMaterial
                  color="#7dd3fc"
                  transparent
                  opacity={0.28}
                  blending={THREE.AdditiveBlending}
                  side={THREE.DoubleSide}
                  depthWrite={false}
                />
              </mesh>
              {/* Translucent Neon Hindwing Membrane */}
              <mesh geometry={wingGeometries.hindGeo}>
                <meshStandardMaterial
                  color="#0ea5e9"
                  emissive="#00b4ff"
                  emissiveIntensity={1.4}
                  transparent
                  opacity={0.42}
                  roughness={0.16}
                  metalness={0.05}
                  side={THREE.DoubleSide}
                  depthWrite={false}
                />
              </mesh>
              {/* Glowing Neon Wing Outlines & Veins */}
              <lineLoop geometry={wingGeometries.foreOutline}>
                <lineBasicMaterial color="#e0f7ff" transparent opacity={0.92} />
              </lineLoop>
              <lineLoop geometry={wingGeometries.hindOutline}>
                <lineBasicMaterial color="#7dd3fc" transparent opacity={0.86} />
              </lineLoop>
              <lineSegments geometry={wingGeometries.veinGeo}>
                <lineBasicMaterial color="#e0f7ff" transparent opacity={0.68} />
              </lineSegments>
              {/* Luminous Wing Eyespot Accents */}
              <mesh position={[0.31, 0.21, 0.004]} rotation={[0, 0, -0.45]} scale={[1.2, 0.85, 1]}>
                <circleGeometry args={[0.045, 18]} />
                <meshBasicMaterial color="#bae6fd" transparent opacity={0.60} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
              <mesh position={[0.21, -0.15, 0.004]} scale={[1.05, 0.85, 1]}>
                <circleGeometry args={[0.033, 16]} />
                <meshBasicMaterial color="#7dd3fc" transparent opacity={0.56} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
            </group>
          </group>

          {/* Right Butterfly Wing */}
          <group ref={rightWingRef} position={[0.028, 0, 0]} rotation={[0, 0.52, 0]}>
            {/* Soft Outer Electric-Blue Neon Bloom Aura */}
            <mesh geometry={wingGeometries.foreGeo} scale={[1.18, 1.18, 1]} position={[-0.02, -0.02, -0.008]}>
              <meshBasicMaterial color="#0284c7" transparent opacity={0.11} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
            <mesh geometry={wingGeometries.foreGeo} scale={[1.08, 1.08, 1]} position={[-0.01, -0.01, -0.004]}>
              <meshBasicMaterial color="#00d8ff" transparent opacity={0.18} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
            <mesh geometry={wingGeometries.hindGeo} scale={[1.16, 1.16, 1]} position={[-0.015, 0.01, -0.008]}>
              <meshBasicMaterial color="#0284c7" transparent opacity={0.11} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
            <mesh geometry={wingGeometries.hindGeo} scale={[1.07, 1.07, 1]} position={[-0.008, 0.005, -0.004]}>
              <meshBasicMaterial color="#00d8ff" transparent opacity={0.17} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
            {/* Translucent Neon Forewing Membrane */}
            <mesh geometry={wingGeometries.foreGeo}>
              <meshStandardMaterial
                color="#38bdf8"
                emissive="#00d8ff"
                emissiveIntensity={1.55}
                transparent
                opacity={0.44}
                roughness={0.16}
                metalness={0.05}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
            {/* Additive Shimmer Core Layer */}
            <mesh geometry={wingGeometries.foreGeo} scale={[0.84, 0.84, 1]} position={[0.02, 0.02, 0.002]}>
              <meshBasicMaterial
                color="#7dd3fc"
                transparent
                opacity={0.28}
                blending={THREE.AdditiveBlending}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
            {/* Translucent Neon Hindwing Membrane */}
            <mesh geometry={wingGeometries.hindGeo}>
              <meshStandardMaterial
                color="#0ea5e9"
                emissive="#00b4ff"
                emissiveIntensity={1.4}
                transparent
                opacity={0.42}
                roughness={0.16}
                metalness={0.05}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
            {/* Glowing Neon Wing Outlines & Veins */}
            <lineLoop geometry={wingGeometries.foreOutline}>
              <lineBasicMaterial color="#e0f7ff" transparent opacity={0.92} />
            </lineLoop>
            <lineLoop geometry={wingGeometries.hindOutline}>
              <lineBasicMaterial color="#7dd3fc" transparent opacity={0.86} />
            </lineLoop>
            <lineSegments geometry={wingGeometries.veinGeo}>
              <lineBasicMaterial color="#e0f7ff" transparent opacity={0.68} />
            </lineSegments>
            {/* Luminous Wing Eyespot Accents */}
            <mesh position={[0.31, 0.21, 0.004]} rotation={[0, 0, -0.45]} scale={[1.2, 0.85, 1]}>
              <circleGeometry args={[0.045, 18]} />
              <meshBasicMaterial color="#bae6fd" transparent opacity={0.60} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
            <mesh position={[0.21, -0.15, 0.004]} scale={[1.05, 0.85, 1]}>
              <circleGeometry args={[0.033, 16]} />
              <meshBasicMaterial color="#7dd3fc" transparent opacity={0.56} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
          </group>
        </group>
      </group>

      {/* 8. CRISP ANGELIC WATER CONTACT RINGS (Zero-filled thin tiptoe bloom) */}
      <group ref={shadowRef} position={[0, 0.010, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.18 * PLAYER_SCALE, 0.205 * PLAYER_SCALE, 36]} />
          <meshBasicMaterial
            color="#38bdf8"
            transparent
            opacity={0.88}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.09 * PLAYER_SCALE, 0.108 * PLAYER_SCALE, 28]} />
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
