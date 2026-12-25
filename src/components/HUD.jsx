import React, { useState, useEffect, useRef } from 'react';
import { SECTIONS, usePortfolioStore } from '../store/usePortfolioStore';
import { PORTAL_POSITION } from './portal/portalConfig';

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
  const isInitialMount = useRef(true);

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

      {/* Top Floating Glassmorphism Bar */}
      <header className="top-nav-bar">
        <div className="branding">
          <div className="status-dot"></div>
          <span className="brand-name">Komorebi Pond</span>
          <span className="brand-sub">3D Portfolio</span>
        </div>

        {/* Quick-Jump Section Buttons */}
        <nav className="nav-buttons">
          {Object.values(SECTIONS).map((section) => {
            const isCurrent = activeZone === section.id;
            return (
              <button
                key={section.id}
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

        {/* PlayLuma Flower Word Selector */}
        <div className="flower-word-pill">
          <span className="flower-icon">🪷</span>
          <span className="flower-label">Flowers:</span>
          {['WELCOME', 'MAYANK', 'GHIBLI'].map((w) => (
            <button
              key={w}
              onClick={() => setFlowerWord(w)}
              className={`flower-word-btn ${flowerWord === w ? 'active' : ''}`}
              title={`Spell ${w} with floating lotus blossoms`}
            >
              {w}
            </button>
          ))}
        </div>

        {/* Two Resolution Modes Switcher */}
        <div className="resolution-pill">
          <span className="res-icon">🖥️</span>
          <span className="res-label">Mode:</span>
          <button
            onClick={() => setResolutionMode('high-res')}
            className={`res-btn ${resolutionMode === 'high-res' ? 'active' : ''}`}
            title="High Resolution Mode: Crisp native pixels and maximum definition"
          >
            High Res
          </button>
          <button
            onClick={() => setResolutionMode('slightly-increased')}
            className={`res-btn ${resolutionMode === 'slightly-increased' ? 'active' : ''}`}
            title="Slightly Increased Pixels Mode: Soft stylized pixel quantization (0.88x DPR)"
          >
            Pixel Mode
          </button>
        </div>

        {/* Controls Pill Hint */}
        <div className="controls-hint">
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
      </header>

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
