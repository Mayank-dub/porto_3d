import React, { useState, useEffect, useRef } from 'react';
import { SECTIONS, usePortfolioStore } from '../store/usePortfolioStore';
import { PORTAL_POSITION } from './portal/portalConfig';
import { pondMusic } from '../utils/pondMusic';

export default function HUD() {
  const activeZone = usePortfolioStore((state) => state.activeZone);
  const setTeleportTarget = usePortfolioStore((state) => state.setTeleportTarget);
  const setActiveZone = usePortfolioStore((state) => state.setActiveZone);
  const closeModal = usePortfolioStore((state) => state.closeModal);
  const flowerWord = usePortfolioStore((state) => state.flowerWord);
  const setFlowerWord = usePortfolioStore((state) => state.setFlowerWord);
  const resolutionMode = usePortfolioStore((state) => state.resolutionMode);
  const setResolutionMode = usePortfolioStore((state) => state.setResolutionMode);

  const [toastMsg, setToastMsg] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const [customTrackName, setCustomTrackName] = useState(null);
  const [eightDOn, setEightDOn] = useState(true);
  const isInitialMount = useRef(true);
  const settingsRef = useRef(null);
  const fileInputRef = useRef(null);

  // Stop & clean up ambient pond music when HUD unmounts (e.g. entering Wake game)
  useEffect(() => {
    return () => {
      pondMusic.dispose();
    };
  }, []);

  const handleToggleMusic = () => {
    if (musicOn) {
      pondMusic.stop();
      setMusicOn(false);
    } else {
      const started = pondMusic.start();
      setMusicOn(started);
    }
  };

  const handleChooseTrack = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const name = pondMusic.loadCustomFile(file);
    if (name) {
      setCustomTrackName(name);
      setMusicOn(true);
    }
    e.target.value = '';
  };

  const handleResetTrack = () => {
    pondMusic.clearCustomFile();
    setCustomTrackName(null);
  };

  const handleToggleEightD = () => {
    setEightDOn((prev) => {
      const next = !prev;
      pondMusic.setEightD(next);
      return next;
    });
  };

  // Close settings popover on outside click or Escape
  useEffect(() => {
    if (!settingsOpen) return;
    const handleOutside = (e) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target)) {
        setSettingsOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [settingsOpen]);

  // Surface temporary notification toast when switching resolution modes
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    const msg = resolutionMode === 'high-res'
      ? '✨ High Resolution Mode: Maximum crisp pixel count (Native HD)'
      : '👾 Pixel Mode: Stylized soft pixel quantization (0.88x)';
    setToastMsg(msg);
    const timer = setTimeout(() => setToastMsg(null), 2400);
    return () => clearTimeout(timer);
  }, [resolutionMode]);

  const activeSection = activeZone ? SECTIONS[activeZone] : null;

  const handleNavClick = (sectionId) => {
    const section = SECTIONS[sectionId];
    if (section) {
      setTeleportTarget({
        x: section.position[0],
        z: section.position[2],
        zoneId: sectionId
      });
      // Also open card immediately so recruiter has instant feedback
      setActiveZone(sectionId);
    }
  };

  const handlePortalClick = () => {
    closeModal();
    setTeleportTarget({
      x: PORTAL_POSITION[0],
      z: PORTAL_POSITION[2]
    });
  };

  return (
    <div className="hud-overlay">
      {/* Toast Notification on Mode Toggle */}
      {toastMsg && (
        <div className="resolution-toast">
          {toastMsg}
        </div>
      )}

      {/* Vertically Stacked Navigation Buttons on the Left */}
      <nav className="left-nav-rail" aria-label="Portfolio sections">
        {Object.values(SECTIONS).map((section) => {
          const isCurrent = activeZone === section.id;
          return (
            <button
              key={section.id}
              type="button"
              onClick={() => handleNavClick(section.id)}
              className={`nav-btn ${isCurrent ? 'active' : ''}`}
              style={{
                '--accent-color': section.color
              }}
            >
              <span className="nav-btn-dot" style={{ backgroundColor: section.color }}></span>
              {section.title}
            </button>
          );
        })}
        <button
          type="button"
          onClick={handlePortalClick}
          className="nav-btn"
          style={{
            '--accent-color': '#f59e0b'
          }}
          title="Walk directly to the Wake teleport portal"
        >
          <span className="nav-btn-dot" style={{ backgroundColor: '#f59e0b' }}></span>
          Wake Portal
        </button>
      </nav>

      {/* Top-Right Hollow Outline Controls: Music & Settings Gear */}
      <div className="settings-wrapper" ref={settingsRef}>
        <div className="top-right-buttons">
          <button
            type="button"
            className={`music-toggle-btn ${musicOn ? 'playing' : ''}`}
            onClick={handleToggleMusic}
            aria-label={musicOn ? 'Mute ambient pond music' : 'Play ambient pond music'}
            aria-pressed={musicOn}
            title={musicOn ? 'Music On (click to mute)' : 'Music Off (click to play)'}
          >
            <svg
              className="music-note-svg"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M9 18V5l12-2v13" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="18" cy="16" r="3" />
              {!musicOn && <line x1="3" y1="3" x2="21" y2="21" />}
            </svg>
          </button>

          <button
            type="button"
            className={`settings-gear-btn ${settingsOpen ? 'open' : ''}`}
            onClick={() => setSettingsOpen((o) => !o)}
            aria-label="Settings"
            aria-expanded={settingsOpen}
            aria-controls="hud-settings-panel"
            title="Settings (Flowers & Display Mode)"
          >
            <svg
              className="settings-gear-svg"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3.2" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>

        {settingsOpen && (
          <div id="hud-settings-panel" className="settings-panel" role="region" aria-label="Display settings">
            {/* PlayLuma Flower Word Selector */}
            <div className="settings-group">
              <div className="settings-group-header">
                <span className="flower-icon" aria-hidden="true">🪷</span>
                <span className="flower-label">Flowers</span>
              </div>
              <div className="settings-options-row">
                {['WELCOME', 'MAYANK', 'GHIBLI'].map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setFlowerWord(w)}
                    className={`flower-word-btn ${flowerWord === w ? 'active' : ''}`}
                    title={`Spell ${w} with floating lotus blossoms`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-divider" />

            {/* Two Resolution Modes Switcher */}
            <div className="settings-group">
              <div className="settings-group-header">
                <span className="res-icon" aria-hidden="true">🖥️</span>
                <span className="res-label">Mode</span>
              </div>
              <div className="settings-options-row">
                <button
                  type="button"
                  onClick={() => setResolutionMode('high-res')}
                  className={`res-btn ${resolutionMode === 'high-res' ? 'active' : ''}`}
                  title="High Resolution Mode: Crisp native pixels and maximum definition"
                >
                  High Res
                </button>
                <button
                  type="button"
                  onClick={() => setResolutionMode('slightly-increased')}
                  className={`res-btn ${resolutionMode === 'slightly-increased' ? 'active' : ''}`}
                  title="Slightly Increased Pixels Mode: Soft stylized pixel quantization (0.88x DPR)"
                >
                  Pixel Mode
                </button>
              </div>
            </div>

            <div className="settings-divider" />

            {/* Custom BGM Track & 8D Spatial Audio */}
            <div className="settings-group">
              <div className="settings-group-header">
                <span className="res-icon" aria-hidden="true">🎧</span>
                <span className="res-label">BGM &amp; 8D Audio</span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                onChange={handleChooseTrack}
                style={{ display: 'none' }}
              />
              <div className="settings-options-row">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`res-btn ${customTrackName ? 'active' : ''}`}
                  title="Choose your own audio file (e.g. MP3/WAV) to play with 8D spatial audio"
                >
                  {customTrackName ? 'Change Song' : 'Load Audio'}
                </button>
                <button
                  type="button"
                  onClick={handleToggleEightD}
                  className={`res-btn ${eightDOn ? 'active' : ''}`}
                  title="Toggle 360° HRTF 8D orbiting audio (best with headphones)"
                >
                  8D: {eightDOn ? 'ON' : 'OFF'}
                </button>
                {customTrackName && (
                  <button
                    type="button"
                    onClick={handleResetTrack}
                    className="res-btn"
                    title="Switch back to built-in ambient pond soundscape"
                  >
                    Pond Ambience
                  </button>
                )}
              </div>
              {customTrackName && (
                <div className="track-name-hint" title={customTrackName}>
                  ♪ {customTrackName}
                </div>
              )}
            </div>

            {/* Controls Hint */}
            <div className="settings-controls-hint">
              <span className="key-badge">WASD</span>
              <span className="key-divider">/</span>
              <span className="key-badge">Click</span>
              <span className="hint-label">Move</span>
              <span className="hint-dot">•</span>
              <span className="key-badge">Shift</span>
              <span className="hint-label">Dash</span>
              <span className="hint-dot">•</span>
              <span className="key-badge">R</span>
              <span className="hint-label">Res</span>
            </div>
          </div>
        )}
      </div>

      {/* Proximity / Landmark Card (Bottom Sheet Glassmorphism) */}
      {activeSection && (
        <aside className="bottom-card-container">
          <div className="glass-card">
            {/* Header */}
            <div className="card-header">
              <div className="card-title-group">
                <span
                  className="card-indicator"
                  style={{ backgroundColor: activeSection.color, boxShadow: `0 0 14px ${activeSection.color}` }}
                ></span>
                <div>
                  <h2 className="card-title">{activeSection.title}</h2>
                  <p className="card-tagline">{activeSection.tagline}</p>
                </div>
              </div>
              <button
                onClick={closeModal}
                className="close-btn"
                aria-label="Close section card"
              >
                ✕
              </button>
            </div>

            {/* Dynamic Content Body */}
            <div className="card-body">
              {/* 1. ABOUT SECTION */}
              {activeSection.id === 'about' && (
                <div className="section-content about-content">
                  <p className="description-text">{activeSection.description}</p>
                  <div className="details-grid">
                    {activeSection.details.map((detail, idx) => (
                      <div key={idx} className="detail-item">
                        <span className="detail-label">{detail.label}</span>
                        <p className="detail-text">{detail.text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. PROJECTS SECTION */}
              {activeSection.id === 'projects' && (
                <div className="section-content projects-content">
                  <div className="projects-grid">
                    {activeSection.items.map((project, idx) => (
                      <div key={idx} className="project-card">
                        <h3 className="project-title">{project.title}</h3>
                        <p className="project-summary">{project.summary}</p>
                        <div className="project-tags">
                          {project.tags.map((tag, tIdx) => (
                            <span key={tIdx} className="tag-chip">
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. SKILLS & CP SECTION */}
              {activeSection.id === 'skills' && (
                <div className="section-content skills-content">
                  <div className="skills-grid">
                    {activeSection.groups.map((group, idx) => (
                      <div key={idx} className="skill-group">
                        <h4 className="skill-group-title">{group.category}</h4>
                        <div className="chips-wrapper">
                          {group.skills.map((skill, sIdx) => (
                            <span key={sIdx} className="skill-chip">
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. CONTACT SECTION */}
              {activeSection.id === 'contact' && (
                <div className="section-content contact-content">
                  <p className="description-text">{activeSection.description}</p>
                  <div className="contact-links-grid">
                    {activeSection.links.map((link, idx) => (
                      <a
                        key={idx}
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        className="contact-card"
                      >
                        <div className="contact-info">
                          <span className="contact-name">{link.name}</span>
                          <span className="contact-handle">{link.handle}</span>
                        </div>
                        <span className="arrow-icon">↗</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Zone Hint */}
            <div className="card-footer">
              <span className="zone-hint">
                📍 You are in the <strong>{activeSection.title}</strong> landmark. Walk away to minimize this drawer.
              </span>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
