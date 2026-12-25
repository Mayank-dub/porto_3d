import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import WakeScene from './WakeScene';
import { INITIAL_HEARTS, getDailySeedString, loadBestRun } from './wakeConstants';
import { wakeAudio } from './WakeAudio';

export default function WakeGame({ onExit }) {
  const exitingRef = useRef(false);
  const [phase, setPhase] = useState('playing'); // 'playing' | 'gameover'
  const [runId, setRunId] = useState(1);
  const [bestRun, setBestRun] = useState(() => loadBestRun());
  const [muted, setMuted] = useState(false);
  const [dpr, setDpr] = useState(() =>
    Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1.5 : 1.5, 1.5)
  );

  // Release all Web Audio nodes cleanly when unmounting back to the portfolio
  useEffect(() => {
    return () => {
      wakeAudio.dispose();
    };
  }, []);

  const [hud, setHud] = useState({
    score: 0,
    carried: 0,
    multiplier: 1,
    lives: INITIAL_HEARTS,
    comboPct: 0,
    dashPct: 100,
    inSafeZone: true,
    maxChain: 0,
    eventText: '',
    seed: getDailySeedString(),
  });

  const [finalStats, setFinalStats] = useState({
    score: 0,
    maxChain: 0,
    isNewBest: false,
  });

  const handleExit = useCallback(() => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    onExit?.();
  }, [onExit]);

  const handlePlayAgain = useCallback(() => {
    wakeAudio.unlock();
    setPhase('playing');
    setRunId((n) => n + 1);
  }, []);

  const handleGameOver = useCallback((stats) => {
    setFinalStats(stats);
    setBestRun(loadBestRun());
    setPhase('gameover');
  }, []);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    wakeAudio.setMuted(next);
    if (!next) wakeAudio.unlock();
  };

  // Global keyboard shortcuts: Esc -> Portfolio; R / Space on Game Over -> Play Again
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        handleExit();
        return;
      }
      if (phase === 'gameover' && (e.code === 'KeyR' || e.code === 'Space')) {
        e.preventDefault();
        handlePlayAgain();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, handleExit, handlePlayAgain]);

  const fontDisplay = "'Space Grotesk', sans-serif";
  const fontBody = "'Plus Jakarta Sans', sans-serif";

  return (
    <div style={{
      position: 'relative',
      width: '100vw',
      height: '100vh',
      overflow: 'hidden',
      background: '#2b2030',
      userSelect: 'none',
    }}>
      {/* Standalone WebGL Canvas with local adaptive DPR (never touches portfolio Canvas) */}
      <Canvas
        camera={{ position: [0, 16.5, 15.2], fov: 44, near: 0.1, far: 140 }}
        dpr={dpr}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
      >
        <PerformanceMonitor
          onIncline={() => setDpr(1.5)}
          onDecline={() => setDpr(1.0)}
          flipflops={3}
          onFallback={() => setDpr(1.0)}
        />
        <WakeScene
          phase={phase}
          runId={runId}
          bestRun={bestRun}
          onHudUpdate={setHud}
          onGameOver={handleGameOver}
        />
      </Canvas>

      {/* Live HUD Overlay */}
      <div style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '18px 22px',
      }}>
        {/* Top Row: Score, Lives, Carried/Multiplier, Actions */}
        <div style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}>
          {/* Left: Banked Score & Personal Best */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            background: 'rgba(20, 15, 26, 0.78)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            border: '1px solid rgba(253, 214, 165, 0.25)',
            borderRadius: '18px',
            padding: '10px 18px',
            boxShadow: '0 8px 28px rgba(0, 0, 0, 0.4)',
          }}>
            <div>
              <div style={{ fontFamily: fontDisplay, fontSize: '10px', letterSpacing: '0.16em', color: '#fde68a', textTransform: 'uppercase' }}>
                Wake • {hud.seed}
              </div>
              <div style={{ fontFamily: fontDisplay, fontSize: '26px', fontWeight: 700, color: '#fffbeb', lineHeight: 1.1 }}>
                {hud.score.toLocaleString()}
              </div>
            </div>
            <div style={{ width: '1px', height: '32px', background: 'rgba(255,255,255,0.14)' }} />
            <div>
              <div style={{ fontFamily: fontBody, fontSize: '10px', letterSpacing: '0.1em', color: 'rgba(226, 232, 240, 0.65)', textTransform: 'uppercase' }}>
                Best
              </div>
              <div style={{ fontFamily: fontDisplay, fontSize: '17px', fontWeight: 700, color: '#cbd5e1' }}>
                {bestRun.bestScore.toLocaleString()}
              </div>
            </div>
          </div>

          {/* Center: Carried Chain + Multiplier + Resonance Hearts */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
            background: 'rgba(20, 15, 26, 0.78)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            border: hud.carried > 0
              ? '1px solid rgba(253, 224, 71, 0.65)'
              : '1px solid rgba(255, 255, 255, 0.14)',
            borderRadius: '9999px',
            padding: '9px 20px',
            boxShadow: hud.carried >= 15
              ? '0 0 24px rgba(253, 224, 71, 0.45)'
              : '0 8px 24px rgba(0, 0, 0, 0.35)',
          }}>
            {/* 3 Resonance Hearts */}
            <div style={{ display: 'flex', gap: '5px', fontSize: '16px' }} title="Resonance Hearts">
              {Array.from({ length: INITIAL_HEARTS }, (_, i) => (
                <span
                  key={`heart-${i}`}
                  style={{
                    opacity: i < hud.lives ? 1 : 0.22,
                    filter: i < hud.lives ? 'drop-shadow(0 0 6px rgba(251, 113, 133, 0.75))' : 'none',
                  }}
                >
                  ♥
                </span>
              ))}
            </div>

            <div style={{ width: '1px', height: '20px', background: 'rgba(255,255,255,0.16)' }} />

            {/* Carried Orb Chain & Multiplier */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{
                fontFamily: fontDisplay,
                fontSize: '15px',
                fontWeight: 700,
                color: '#fde047',
              }}>
                {hud.carried} orb{hud.carried === 1 ? '' : 's'}
              </span>
              <span style={{
                fontFamily: fontDisplay,
                fontSize: '12px',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: '9999px',
                background: hud.multiplier >= 8 ? '#7dd3fc' : hud.multiplier >= 4 ? '#f59e0b' : 'rgba(253, 224, 71, 0.22)',
                color: hud.multiplier >= 4 ? '#1e1b29' : '#fef08a',
              }}>
                {hud.multiplier}×
              </span>
            </div>

            {/* Combo Bar */}
            {hud.carried > 0 && !hud.inSafeZone && (
              <div style={{ width: '56px', height: '5px', borderRadius: '9999px', background: 'rgba(255,255,255,0.15)', overflow: 'hidden' }}>
                <div style={{
                  width: `${hud.comboPct}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #f59e0b, #fef08a)',
                }} />
              </div>
            )}
          </div>

          {/* Right: Audio Toggle & Exit Button */}
          <div style={{ display: 'flex', gap: '8px', pointerEvents: 'auto' }}>
            <button
              onClick={toggleMute}
              title={muted ? 'Unmute audio' : 'Mute audio'}
              style={{
                padding: '9px 13px',
                borderRadius: '9999px',
                border: '1px solid rgba(255,255,255,0.18)',
                background: 'rgba(20, 15, 26, 0.80)',
                color: '#f8fafc',
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              {muted ? '🔇' : '🔊'}
            </button>
            <button
              onClick={handleExit}
              style={{
                padding: '9px 18px',
                borderRadius: '9999px',
                border: '1.5px solid rgba(253, 214, 165, 0.72)',
                background: 'rgba(20, 15, 26, 0.82)',
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
                color: '#fef3c7',
                fontFamily: fontDisplay,
                fontSize: '12.5px',
                fontWeight: 700,
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
                cursor: 'pointer',
              }}
            >
              Exit to Portfolio
            </button>
          </div>
        </div>

        {/* Floating Event Toast (Shockwave / Bank / Scattered) */}
        {hud.eventText && phase === 'playing' && (
          <div style={{
            alignSelf: 'center',
            padding: '8px 20px',
            borderRadius: '9999px',
            background: 'rgba(20, 15, 26, 0.84)',
            border: '1.5px solid rgba(253, 224, 71, 0.7)',
            color: '#fef3c7',
            fontFamily: fontDisplay,
            fontSize: '13.5px',
            fontWeight: 700,
            letterSpacing: '0.06em',
            boxShadow: '0 0 22px rgba(245, 158, 11, 0.35)',
          }}>
            {hud.eventText}
          </div>
        )}

        {/* Bottom Row: Safe Shrine Hint, Dash Meter & Controls */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}>
          <div style={{
            fontFamily: fontBody,
            fontSize: '12.5px',
            color: hud.inSafeZone ? '#fde68a' : 'rgba(241, 245, 249, 0.8)',
            background: 'rgba(20, 15, 26, 0.72)',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: '9999px',
            padding: '7px 14px',
          }}>
            {hud.inSafeZone
              ? '✦ Safe Shrine — Dash out to collect golden orbs'
              : hud.carried >= 15
                ? '✦ Return to Shrine for a Golden Shockwave!'
                : 'Return to center Shrine to bank orbs • Ripples alert shadows'}
          </div>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            background: 'rgba(20, 15, 26, 0.78)',
            border: '1px solid rgba(125, 211, 252, 0.35)',
            borderRadius: '9999px',
            padding: '7px 15px',
          }}>
            <span style={{ fontFamily: fontDisplay, fontSize: '11.5px', fontWeight: 700, color: '#bae6fd', letterSpacing: '0.06em' }}>
              DASH
            </span>
            <div style={{ width: '68px', height: '6px', borderRadius: '9999px', background: 'rgba(255,255,255,0.16)', overflow: 'hidden' }}>
              <div style={{
                width: `${hud.dashPct}%`,
                height: '100%',
                borderRadius: '9999px',
                background: hud.dashPct >= 100 ? '#7dd3fc' : '#38bdf8',
                boxShadow: hud.dashPct >= 100 ? '0 0 8px #38bdf8' : 'none',
              }} />
            </div>
            <span style={{ fontFamily: fontBody, fontSize: '11.5px', color: 'rgba(226, 232, 240, 0.72)' }}>
              WASD / Drag • Space Dash • Esc Exit
            </span>
          </div>
        </div>
      </div>

      {/* Game Over Overlay */}
      {phase === 'gameover' && (
        <div style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'rgba(15, 11, 22, 0.68)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          padding: '24px',
        }}>
          <div style={{
            width: '100%',
            maxWidth: '420px',
            background: 'rgba(24, 18, 34, 0.94)',
            border: '1.5px solid rgba(253, 214, 165, 0.45)',
            borderRadius: '26px',
            padding: '32px 28px',
            textAlign: 'center',
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65), 0 0 36px rgba(246, 173, 85, 0.2)',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
          }}>
            <div>
              {finalStats.isNewBest && (
                <div style={{
                  display: 'inline-block',
                  marginBottom: '8px',
                  padding: '3px 12px',
                  borderRadius: '9999px',
                  background: '#fde047',
                  color: '#1e1b29',
                  fontFamily: fontDisplay,
                  fontSize: '11px',
                  fontWeight: 700,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                }}>
                  New Personal Best!
                </div>
              )}
              <h2 style={{
                fontFamily: fontDisplay,
                fontSize: '30px',
                fontWeight: 700,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: '#fffbeb',
              }}>
                Run Ended
              </h2>
            </div>

            <div style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr 1fr',
              gap: '10px',
            }}>
              <div style={{ background: 'rgba(255,255,255,0.06)', borderRadius: '14px', padding: '12px 8px' }}>
                <div style={{ fontFamily: fontBody, fontSize: '10px', color: '#fde68a', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Final Score
                </div>
                <div style={{ fontFamily: fontDisplay, fontSize: '20px', fontWeight: 700, color: '#fffbeb', marginTop: '4px' }}>
                  {finalStats.score.toLocaleString()}
                </div>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.06)', borderRadius: '14px', padding: '12px 8px' }}>
                <div style={{ fontFamily: fontBody, fontSize: '10px', color: '#cbd5e1', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Best Score
                </div>
                <div style={{ fontFamily: fontDisplay, fontSize: '20px', fontWeight: 700, color: '#e2e8f0', marginTop: '4px' }}>
                  {bestRun.bestScore.toLocaleString()}
                </div>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.06)', borderRadius: '14px', padding: '12px 8px' }}>
                <div style={{ fontFamily: fontBody, fontSize: '10px', color: '#7dd3fc', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Max Chain
                </div>
                <div style={{ fontFamily: fontDisplay, fontSize: '20px', fontWeight: 700, color: '#bae6fd', marginTop: '4px' }}>
                  {finalStats.maxChain}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginTop: '4px' }}>
              <button
                onClick={handlePlayAgain}
                style={{
                  flex: 1,
                  padding: '12px 18px',
                  borderRadius: '9999px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #f59e0b, #fde047)',
                  color: '#1e1b29',
                  fontFamily: fontDisplay,
                  fontSize: '13.5px',
                  fontWeight: 700,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                  boxShadow: '0 6px 20px rgba(245, 158, 11, 0.35)',
                }}
              >
                Play Again (R)
              </button>
              <button
                onClick={handleExit}
                style={{
                  flex: 1,
                  padding: '12px 18px',
                  borderRadius: '9999px',
                  border: '1.5px solid rgba(253, 214, 165, 0.55)',
                  background: 'rgba(255,255,255,0.06)',
                  color: '#fef3c7',
                  fontFamily: fontDisplay,
                  fontSize: '13.5px',
                  fontWeight: 700,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                }}
              >
                Portfolio (Esc)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
